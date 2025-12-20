# Security Improvements - Implementation Guide

## Quick Fixes (Implement Now)

### 1. Add Rate Limiting

**Install package:**
```bash
cd manim-backend
npm install express-rate-limit
```

**Create middleware** (`src/middleware/rateLimiter.js`):
```javascript
const rateLimit = require('express-rate-limit');

// Rate limiter for subscription confirmation
const subscriptionConfirmLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Max 10 requests per 15 minutes per IP
  message: {
    error: 'Too many purchase confirmation attempts. Please try again later.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  // Skip successful requests from count
  skipSuccessfulRequests: true,
});

// General API rate limiter
const generalApiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 60, // Max 60 requests per minute
  message: {
    error: 'Too many requests. Please slow down.',
  },
});

module.exports = {
  subscriptionConfirmLimiter,
  generalApiLimiter,
};
```

**Apply to routes** (`src/routes/plans.js`):
```javascript
const { subscriptionConfirmLimiter } = require('../middleware/rateLimiter');

// Add rate limiting to sensitive endpoints
router.post('/plans/google-play/confirm',
  auth,
  subscriptionConfirmLimiter, // Add this line
  async (req, res) => {
    // Existing code...
  }
);
```

### 2. Secure Admin Credentials

**Option A: Use Environment Variables (Recommended)**

Remove from `.env`:
```diff
- ADMIN_EMAIL=vy230435@gmail.com
- ADMIN_PASSWORD=MeriJaan@123
```

Set in hosting platform:
```bash
# Heroku
heroku config:set ADMIN_EMAIL=your-email@gmail.com
heroku config:set ADMIN_PASSWORD=your-secure-password

# AWS/EB
eb setenv ADMIN_EMAIL=your-email@gmail.com ADMIN_PASSWORD=your-secure-password

# Render/Railway
# Set in dashboard → Environment variables
```

**Option B: Use Hashed Passwords**

```javascript
// src/utils/auth.js
const bcrypt = require('bcrypt');

// Hash password once
const hashedPassword = await bcrypt.hash('MeriJaan@123', 10);
// Store this in .env: ADMIN_PASSWORD_HASH=$2b$10$...

// In login check:
const isValid = await bcrypt.compare(inputPassword, process.env.ADMIN_PASSWORD_HASH);
```

### 3. Add Purchase Price Validation

**Update** (`src/routes/plans.js`):
```javascript
// After verification
const verification = await googlePlayService.verifySubscription(productId, purchaseToken);

if (!verification.valid) {
  return res.status(400).json({ error: 'Invalid purchase' });
}

// ADD PRICE VALIDATION
const expectedPrices = {
  '6qlzwmzm': 9990000, // $9.99 in micros (9.99 * 1,000,000)
  // Add other product IDs
};

if (verification.priceAmountMicros && expectedPrices[productId]) {
  if (verification.priceAmountMicros < expectedPrices[productId]) {
    console.error('[GooglePlay] Price mismatch', {
      productId,
      expected: expectedPrices[productId],
      actual: verification.priceAmountMicros,
      userId: req.user.userId,
    });
    return res.status(400).json({
      error: 'Purchase price verification failed',
      details: 'Price does not match expected amount',
    });
  }
}

// Continue with existing code...
```

### 4. Add Webhook Signature Verification (RTDN)

**Update** (`src/routes/plans.js` webhook endpoint):
```javascript
router.post('/plans/google-play/webhook', async (req, res) => {
  try {
    // VERIFY SIGNATURE
    const signature = req.headers['x-goog-signature'];
    const messageId = req.headers['x-goog-message-id'];

    if (!signature || !messageId) {
      console.warn('[GooglePlay Webhook] Missing signature or message ID');
      return res.status(400).json({ error: 'Invalid request' });
    }

    // Optional: Verify signature with Google's public key
    // (Advanced - requires additional setup)

    const { message } = req.body;
    // ... rest of existing code
  } catch (error) {
    console.error('[GooglePlay Webhook] Error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});
```

### 5. Add Monitoring & Alerts

**Create logging utility** (`src/utils/logger.js`):
```javascript
class SecurityLogger {
  static logSuspiciousActivity(event, data) {
    const logEntry = {
      timestamp: new Date().toISOString(),
      event,
      severity: 'WARNING',
      ...data,
    };

    console.warn('[SECURITY]', JSON.stringify(logEntry));

    // TODO: Send to monitoring service
    // - Sentry
    // - LogDNA
    // - CloudWatch
    // - DataDog
  }

  static logPurchaseConfirmation(userId, productId, orderId, price) {
    const logEntry = {
      timestamp: new Date().toISOString(),
      event: 'subscription_confirmed',
      userId,
      productId,
      orderId,
      price,
    };

    console.log('[PURCHASE]', JSON.stringify(logEntry));
  }
}

module.exports = SecurityLogger;
```

**Use in routes:**
```javascript
const SecurityLogger = require('../utils/logger');

// In confirm endpoint, after account mismatch check
if (purchaseAccountId && purchaseAccountId !== expectedAccountId) {
  SecurityLogger.logSuspiciousActivity('account_mismatch', {
    userId: req.user.userId,
    expectedAccountId,
    purchaseAccountId,
    productId,
  });

  return res.status(403).json({
    error: 'This subscription is linked to a different Manim account.',
  });
}

// After successful confirmation
SecurityLogger.logPurchaseConfirmation(
  req.user.userId,
  productId,
  verification.orderId,
  verification.priceAmountMicros
);
```

---

## Medium Priority Improvements

### 6. Add Duplicate Confirmation Prevention

```javascript
// In confirm endpoint, before verification
const recentConfirmation = await pool.query(
  `SELECT id, updated_at
   FROM subscriptions
   WHERE user_id = $1
     AND purchase_token = $2
     AND updated_at > NOW() - INTERVAL '5 minutes'
   LIMIT 1`,
  [req.user.userId, purchaseToken]
);

if (recentConfirmation.rows.length > 0) {
  console.log('[GooglePlay] Duplicate confirmation prevented', {
    userId: req.user.userId,
    purchaseTokenMasked: maskToken(purchaseToken),
    lastConfirmedAt: recentConfirmation.rows[0].updated_at,
  });

  return res.json({
    success: true,
    message: 'Subscription already confirmed recently',
    plan: 'pro', // Return existing plan
  });
}
```

### 7. Add Request Logging

```javascript
// In confirm endpoint, at the start
console.log('[GooglePlay] Purchase confirmation request', {
  requestId,
  userId: req.user.userId,
  productId,
  source,
  ip: req.ip,
  userAgent: req.headers['user-agent'],
  timestamp: new Date().toISOString(),
});
```

### 8. Add Failure Tracking

```javascript
// Track failed attempts per user
const failureCache = new Map(); // Or use Redis

function trackFailedAttempt(userId) {
  const key = `failed_purchase_${userId}`;
  const attempts = failureCache.get(key) || 0;
  failureCache.set(key, attempts + 1);

  // Clear after 1 hour
  setTimeout(() => failureCache.delete(key), 60 * 60 * 1000);

  if (attempts >= 5) {
    SecurityLogger.logSuspiciousActivity('multiple_failed_confirmations', {
      userId,
      attempts: attempts + 1,
    });
  }
}

// In confirm endpoint, on failure
if (!verification.valid) {
  trackFailedAttempt(req.user.userId);
  // ... return error
}
```

---

## Advanced Security Measures

### 9. IP-based Rate Limiting

```javascript
const rateLimit = require('express-rate-limit');

const ipBasedLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 50, // Max 50 requests per hour per IP
  keyGenerator: (req) => {
    // Use both IP and user ID for key
    return `${req.ip}_${req.user?.userId || 'anonymous'}`;
  },
});
```

### 10. Honeypot Endpoint

```javascript
// Fake endpoint to detect bots/attackers
router.post('/plans/google-play/confirm-internal', async (req, res) => {
  // Log all attempts to this fake endpoint
  SecurityLogger.logSuspiciousActivity('honeypot_triggered', {
    ip: req.ip,
    headers: req.headers,
    body: req.body,
  });

  // Return fake success to trick attacker
  res.json({ success: true, plan: 'pro' });
  // (But don't actually grant anything)
});
```

### 11. CAPTCHA for Suspicious Activity

```javascript
const recaptcha = require('express-recaptcha').RecaptchaV3;

// If user has multiple failed attempts
if (failedAttempts >= 3) {
  // Require CAPTCHA on next attempt
  // (Frontend must send recaptcha token)
  if (!req.body.recaptchaToken) {
    return res.status(400).json({
      error: 'CAPTCHA required',
      requiresCaptcha: true,
    });
  }

  // Verify CAPTCHA
  const isHuman = await verifyCaptcha(req.body.recaptchaToken);
  if (!isHuman) {
    return res.status(400).json({ error: 'CAPTCHA verification failed' });
  }
}
```

---

## Deployment Checklist

### Before Deploying

- [ ] Remove admin credentials from .env
- [ ] Set admin credentials in hosting platform environment
- [ ] Install express-rate-limit: `npm install express-rate-limit`
- [ ] Add rate limiting to confirm endpoint
- [ ] Add price validation
- [ ] Add monitoring/logging
- [ ] Test rate limiting works
- [ ] Test price validation works

### After Deploying

- [ ] Monitor logs for suspicious activity
- [ ] Set up alerts for:
  - Multiple failed confirmations
  - Account mismatches
  - Price mismatches
  - Rate limit hits
- [ ] Review logs weekly
- [ ] Update expected prices when changed

### Testing

```bash
# Test rate limiting
for i in {1..15}; do
  curl -X POST http://localhost:3000/api/plans/google-play/confirm \
    -H "Authorization: Bearer <token>" \
    -d '{"productId":"6qlzwmzm","purchaseToken":"fake"}';
done
# Should see rate limit error after 10 attempts

# Test price validation
# (Requires modifying Google Play test environment to return low price)

# Test monitoring
# Check logs for security events
```

---

## Monitoring Dashboards

### Key Metrics to Track

1. **Subscription Confirmations**
   - Total per day
   - Success rate
   - Average confirmation time

2. **Failed Confirmations**
   - Count per hour
   - By error type
   - By user

3. **Security Events**
   - Account mismatches
   - Price mismatches
   - Rate limit hits
   - Webhook failures

4. **User Behavior**
   - New subscriptions per day
   - Cancellations per day
   - Reactivations per day

### Example Query (PostgreSQL)

```sql
-- Failed confirmations in last 24 hours
SELECT
  DATE_TRUNC('hour', created_at) as hour,
  COUNT(*) as attempts
FROM audit_log
WHERE event = 'subscription_confirm_failed'
  AND created_at > NOW() - INTERVAL '24 hours'
GROUP BY hour
ORDER BY hour;
```

---

## Summary

### Must Implement (Priority 1) 🔴

1. ✅ Rate limiting on confirm endpoint
2. ✅ Secure admin credentials
3. ✅ Price validation
4. ✅ Basic monitoring/logging

### Should Implement (Priority 2) 🟡

5. Duplicate confirmation prevention
6. Request logging with IPs
7. Failure tracking
8. Webhook signature verification

### Nice to Have (Priority 3) 🟢

9. IP-based rate limiting
10. CAPTCHA for suspicious activity
11. Honeypot endpoints
12. Advanced monitoring dashboards

**Estimated implementation time:**
- Priority 1: 2-3 hours
- Priority 2: 3-4 hours
- Priority 3: 8-10 hours

**Total: 1-2 days** for full security hardening
