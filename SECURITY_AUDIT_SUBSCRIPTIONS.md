# Security Audit: Subscription Bypass Prevention

## Question
**Can someone send fake purchase data to backend and get Pro subscription without paying?**

## TL;DR Answer

✅ **NO - Your backend is SECURE against subscription bypass!**

However, there are some **security improvements recommended** below.

---

## Attack Vectors Analysis

### ❌ Attack 1: Send Fake Purchase Token

**What attacker tries:**
```bash
curl -X POST https://api.manim.com/api/plans/google-play/confirm \
  -H "Authorization: Bearer <their-token>" \
  -d '{
    "productId": "6qlzwmzm",
    "purchaseToken": "FAKE_TOKEN_12345",
    "orderId": "fake-order"
  }'
```

**What happens:**
1. Backend receives request (Line 84-100 in plans.js)
2. Calls `googlePlayService.verifySubscription()` (Line 103)
3. Google Play API called with token (Line 111-115 in googlePlayService.js)
4. **Google returns 404: "Subscription not found"** (Line 155-160)
5. Backend returns error: `"Invalid purchase"` (Line 114-119 in plans.js)
6. **User does NOT get Pro** ❌

**Result**: ✅ **BLOCKED**

---

### ❌ Attack 2: Steal Someone Else's Valid Purchase Token

**What attacker tries:**
- Somehow obtains a valid `purchaseToken` from another user
- Sends it to backend trying to apply it to their own account

**What happens:**
1. Backend receives valid token from User A
2. Calls Google Play API - token is VALID ✓
3. Google returns `obfuscatedExternalAccountId: "user:456"` (the real owner)
4. Backend checks: Expected `"user:123"` (attacker), Got `"user:456"` (Line 137-151)
5. **Account mismatch detected!**
6. Backend returns: `"This subscription is linked to a different Manim account"` (Line 147-150)
7. **User does NOT get Pro** ❌

**Result**: ✅ **BLOCKED**

---

### ❌ Attack 3: Reuse Expired Purchase Token

**What attacker tries:**
- Use an old token that was once valid but expired

**What happens:**
1. Google API returns subscription data
2. `expiryTimeMillis: 1609459200000` (Jan 1, 2021 - expired)
3. Backend checks: `isActive = expiryTime > now` (Line 123 in googlePlayService.js)
4. Result: `isActive = false`
5. Returns `valid: false` (Line 127)
6. Backend rejects: `"Invalid purchase"` (Line 114-119 in plans.js)
7. **User does NOT get Pro** ❌

**Result**: ✅ **BLOCKED**

---

### ⚠️ Attack 4: Exploit Dev Mode

**What attacker tries:**
- Somehow enable `ALLOW_PLAY_DEV_MODE=true`

**Current state:**
- Line 43 in .env: `ALLOW_PLAY_DEV_MODE=false` ✅

**What dev mode does** (if enabled):
- Skips Google Play API verification (Line 91-101 in googlePlayService.js)
- Accepts ANY token as valid
- Gives 30 days Pro access
- **DANGEROUS!**

**Can attacker enable it?**
- .env file is **server-side only**
- Not accessible from client/frontend
- Would need **server access** to change

**If attacker has server access:**
- They can do much worse (modify database directly)
- Game over anyway

**Result**: ✅ **BLOCKED** (assuming server is secure)

**Recommendation**:
```diff
- ALLOW_PLAY_DEV_MODE=false
+ # ALLOW_PLAY_DEV_MODE=false  # NEVER enable in production!
```

---

### ⚠️ Attack 5: Missing Account ID Edge Case

**Scenario:**
- What if Google Play doesn't return `obfuscatedExternalAccountId`?
- This can happen if:
  - Purchase made before obfuscated IDs were implemented
  - Google Play API issue
  - Subscription from different app config

**Current protection** (Line 155-190 in plans.js):
```javascript
if (!purchaseAccountId) {
  // Check if token already exists in database
  const tokenOwner = await pool.query(
    `SELECT user_id FROM subscriptions WHERE purchase_token = $1`
  );

  if (!ownerUserId) {
    // NEW token with no account ID → REJECT
    return res.status(403).json({
      error: 'Unable to verify purchase ownership'
    });
  }

  if (ownerUserId !== currentUserId) {
    // Token owned by different user → REJECT
    return res.status(409).json({
      error: 'Subscription already linked to another account'
    });
  }

  // Token already owned by this user → ALLOW
}
```

**Result**: ✅ **MOSTLY BLOCKED**

**Potential edge case:**
- If attacker makes first request before real owner
- AND Google doesn't provide account ID
- Token would be linked to attacker

**Likelihood**: Very low (requires race condition)

**Recommendation**: See "Security Improvements" below

---

## Security Strengths ✅

1. **Google Play API Verification**
   - Every purchase verified with official Google API
   - Can't fake Google's response

2. **Account Ownership Matching**
   - Uses `obfuscatedExternalAccountId` from Google
   - Prevents cross-account subscription theft

3. **Token Ownership Tracking**
   - Database tracks who owns each token
   - Prevents token reuse across accounts

4. **Authentication Required**
   - Must be logged in to call endpoint
   - Can't upgrade without user account

5. **Dev Mode Disabled**
   - Production has verification enabled
   - No bypass for testing

6. **Expiry Checking**
   - Validates subscription hasn't expired
   - Can't reuse old subscriptions

7. **Request ID Logging**
   - Every request logged with unique ID
   - Easy to audit suspicious activity

---

## Security Weaknesses ⚠️

### 1. Admin Credentials in .env (CRITICAL)

**File**: `manim-backend/.env` lines 41-42

```env
ADMIN_EMAIL=vy230435@gmail.com
ADMIN_PASSWORD=MeriJaan@123
```

**Issues:**
- Plain text password in version control
- If .env leaks, admin account compromised
- Could be used to manually upgrade users via admin panel

**Recommendation:**
```bash
# Remove from .env
# Use environment variables set by hosting platform
# Or use bcrypt hashed password
```

### 2. No Rate Limiting

**Issue:**
- Attacker could brute-force trying different tokens
- Though unlikely to succeed, wastes resources

**Recommendation:**
```javascript
// Add rate limiting middleware
const rateLimit = require('express-rate-limit');

const purchaseConfirmLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 requests per 15 minutes
  message: 'Too many purchase confirmation attempts',
});

router.post('/plans/google-play/confirm',
  auth,
  purchaseConfirmLimiter,  // Add this
  async (req, res) => { ... }
);
```

### 3. Missing Account ID Fallback Could Be Improved

**Current**: Rejects if no account ID and token is new

**Better**: Add additional verification

```javascript
if (!purchaseAccountId) {
  // Current code...

  // ADDITIONAL: Verify token really belongs to this user
  // by checking if they have access to the Google account
  // that made the purchase (via Google Sign-In)

  console.warn('[GooglePlay] Purchase without account ID', {
    userId: req.user.userId,
    productId,
    purchaseTokenMasked: maskToken(purchaseToken),
  });

  // Could require additional verification step
}
```

### 4. No Purchase Amount Verification

**Issue:**
- Backend doesn't verify the purchase amount
- If Google Play is compromised, could accept $0 purchases

**Current behavior:**
- Line 135-136 in googlePlayService.js returns `priceAmountMicros`
- But backend doesn't validate it

**Recommendation:**
```javascript
// Add price validation
const expectedPriceMap = {
  '6qlzwmzm': 9990000, // $9.99 in micros
};

if (verification.priceAmountMicros < expectedPriceMap[productId]) {
  console.error('[GooglePlay] Price mismatch', {
    expected: expectedPriceMap[productId],
    actual: verification.priceAmountMicros,
  });
  return res.status(400).json({
    error: 'Price verification failed',
  });
}
```

### 5. No Duplicate Purchase Prevention

**Issue:**
- Same user could theoretically confirm same purchase multiple times
- Wastes database records and processing

**Current**: Updates existing subscription by token

**Better**: Add check
```javascript
// Before confirming
const recentConfirmations = await pool.query(
  `SELECT COUNT(*) FROM subscriptions
   WHERE user_id = $1 AND purchase_token = $2
   AND updated_at > NOW() - INTERVAL '5 minutes'`,
  [userId, purchaseToken]
);

if (recentConfirmations.rows[0].count > 0) {
  return res.json({
    success: true,
    message: 'Already confirmed recently',
  });
}
```

---

## Recommended Security Improvements

### Priority 1: CRITICAL 🔴

1. **Remove admin credentials from .env**
   ```bash
   # Use environment variables or secrets manager
   unset ADMIN_EMAIL ADMIN_PASSWORD from .env
   ```

2. **Add rate limiting**
   ```bash
   npm install express-rate-limit
   ```

3. **Ensure dev mode stays disabled**
   ```env
   # NEVER enable in production
   # ALLOW_PLAY_DEV_MODE=false
   ```

### Priority 2: HIGH 🟠

4. **Add purchase price validation**
   - Verify purchase amount matches expected price
   - Prevents $0 or discounted purchases

5. **Add monitoring & alerts**
   ```javascript
   // Log all successful purchases
   if (verification.valid && !verification.devMode) {
     logToMonitoring({
       event: 'subscription_confirmed',
       userId: req.user.userId,
       productId,
       price: verification.priceAmountMicros,
       orderId: verification.orderId,
     });
   }
   ```

### Priority 3: MEDIUM 🟡

6. **Add webhook signature verification**
   - Verify RTDN webhooks are from Google
   - Prevents fake webhook attacks

7. **Add duplicate confirmation prevention**
   - Prevent confirming same purchase multiple times

8. **Add account verification for missing obfuscatedId**
   - Require Google Sign-In verification
   - Extra check when account ID missing

---

## Security Checklist

- [x] ✅ Google Play API verification enabled
- [x] ✅ Dev mode disabled in production
- [x] ✅ Account ownership matching
- [x] ✅ Expiry time checking
- [x] ✅ Authentication required
- [x] ✅ Token ownership tracking
- [ ] ⚠️ Rate limiting (add)
- [ ] ⚠️ Admin credentials secured (fix)
- [ ] ⚠️ Price validation (add)
- [ ] ⚠️ Webhook signature verification (add)
- [ ] ⚠️ Monitoring/alerting (add)

---

## Testing Attack Scenarios

### Test 1: Fake Token
```bash
# Should fail with "Invalid purchase"
curl -X POST http://localhost:3000/api/plans/google-play/confirm \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "productId": "6qlzwmzm",
    "purchaseToken": "COMPLETELY_FAKE_TOKEN"
  }'
```

Expected: ❌ 400 Bad Request - "Invalid purchase"

### Test 2: Valid Token, Wrong Account
```bash
# Use a real token from User A, try to apply to User B
# Should fail with account mismatch
```

Expected: ❌ 403 Forbidden - "Subscription linked to different account"

### Test 3: Expired Token
```bash
# Use a token from expired subscription
# Should fail validation
```

Expected: ❌ 400 Bad Request - "Invalid purchase"

---

## Monitoring Recommendations

**Watch for:**
1. Multiple failed confirmation attempts from same user
2. Same purchase token used across different accounts
3. Purchases without obfuscated account IDs
4. Mismatched prices
5. Suspiciously rapid confirmations

**Alert on:**
- More than 5 failed confirmations in 1 hour
- Same token attempted by 2+ users
- Price mismatch detected
- Dev mode accidentally enabled

---

## Summary

### Current Security: 8/10 ⭐⭐⭐⭐⭐⭐⭐⭐

**Strengths:**
- ✅ Google Play verification prevents fake purchases
- ✅ Account matching prevents token theft
- ✅ Expiry checking prevents reuse
- ✅ Dev mode disabled

**Weaknesses:**
- ⚠️ Admin credentials in plain text (fix immediately)
- ⚠️ No rate limiting (easy to add)
- ⚠️ No price validation (should add)
- ⚠️ Missing monitoring/alerts

**Verdict:**
Your backend is **secure against subscription bypass attacks**, but should implement the recommended improvements for production hardening.

**Bottom line**: ✅ Attacker **CANNOT** get Pro subscription without actually paying Google Play.
