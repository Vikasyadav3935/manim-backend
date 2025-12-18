# Backend Fix: Always Use Database Subscription Tier

## Issue

The backend was accepting `substype` from the client request body, which allowed clients to override their subscription tier. This was a **security vulnerability**.

### Previous Behavior (Insecure)

```javascript
// BAD - Client could send any substype
const { substype } = req.body;

const effectiveSubtype = validSubtypes.includes((substype || '').toLowerCase())
  ? (substype || '').toLowerCase()  // ❌ Trusts client
  : subscriptionTier === 'pro'
    ? 'pro'
    : 'free';
```

**Problem**: A free user could send `substype: 'pro'` in the request and get Fargate compute!

## Fix

Now the backend **always uses the database subscription tier** and ignores any client-provided substype.

### New Behavior (Secure)

```javascript
// GOOD - Only uses database tier
// substype removed from request body destructuring

// Get user's subscription tier from database (authoritative source)
const planContext = await getUserPlanContext(req.user.userId);
const subscriptionTier = planContext.tier;  // 'free' or 'pro' from database

// Always use database subscription tier (never trust client-provided substype)
const effectiveSubtype = subscriptionTier === 'pro' ? 'pro' : 'free';
```

## Changes Made

### File: `src/routes/videos.js`

**1. Removed substype from request body** (Line 95)
```diff
  const {
    prompt,
    session_id,
    quality = '480p',
    model = 'claude-sonnet-4-5',
    mode = 'landscape',
-   substype,
+   // Note: substype removed - always use database tier for security
  } = req.body;
```

**2. Removed validation for client-provided substype** (Line 107)
```diff
  const selectedModel = ALL_VALID_MODELS.includes(model) ? model : 'claude-sonnet-4-5';
- const validSubtypes = ['free', 'pro'];

+ // Get user's subscription tier from database (authoritative source)
  const planContext = await getUserPlanContext(req.user.userId);
```

**3. Simplified substype calculation** (Line 280-281)
```diff
- const effectiveSubtype = validSubtypes.includes((substype || '').toLowerCase())
-   ? (substype || '').toLowerCase()
-   : subscriptionTier === 'pro'
-     ? 'pro'
-     : 'free';
+ // Always use database subscription tier (never trust client-provided substype)
+ const effectiveSubtype = subscriptionTier === 'pro' ? 'pro' : 'free';
```

## Impact

### Security
✅ **Fixed**: Clients can no longer override their subscription tier
✅ **Enforced**: Database is the single source of truth
✅ **Prevented**: Free users cannot access Pro features (Fargate compute)

### API Changes
⚠️ **Breaking Change**: Frontend/mobile apps should stop sending `substype` parameter (it will be ignored)

### Behavior
- **Free users**: Always get Lambda compute (as intended)
- **Pro users**: Always get Fargate compute (as intended)
- **Database tier**: Always authoritative

## Testing

### Before Fix (Vulnerable)
```bash
# Free user could bypass restrictions
curl -X POST https://api/videos/generate \
  -H "Authorization: Bearer FREE_USER_TOKEN" \
  -d '{"prompt": "test", "substype": "pro"}'  # ❌ Would get Fargate!
```

### After Fix (Secure)
```bash
# Free user correctly gets Lambda regardless of what they send
curl -X POST https://api/videos/generate \
  -H "Authorization: Bearer FREE_USER_TOKEN" \
  -d '{"prompt": "test", "substype": "pro"}'  # ✅ Ignored, gets Lambda

# Pro user correctly gets Fargate
curl -X POST https://api/videos/generate \
  -H "Authorization: Bearer PRO_USER_TOKEN" \
  -d '{"prompt": "test"}'  # ✅ Gets Fargate from database tier
```

## Deployment

### 1. Commit Changes
```bash
cd /Users/vikasyadav/Desktop/personal/manim-backend
git add src/routes/videos.js
git commit -m "Security fix: Always use database subscription tier, ignore client substype"
```

### 2. Deploy Backend
```bash
./deploy.sh
# Or your deployment process
```

### 3. Update Frontend (Optional)
Remove `substype` from API requests (it's ignored anyway):

```javascript
// Before
const response = await fetch('/videos/generate', {
  body: JSON.stringify({
    prompt: 'test',
    substype: 'free'  // ❌ Remove this
  })
});

// After
const response = await fetch('/videos/generate', {
  body: JSON.stringify({
    prompt: 'test'
    // ✅ substype removed - backend uses database tier
  })
});
```

## Verification

### Test Free User
```bash
# Get auth token for a free user
FREE_TOKEN="your-free-user-jwt"

# Make request (don't send substype)
curl -X POST https://your-backend-api/videos/generate \
  -H "Authorization: Bearer $FREE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"prompt": "rotating cube", "quality": "480p"}'

# Check Lambda logs - should see "Auto-assigned Lambda compute"
aws logs tail /aws/lambda/ManimGeneratorFunction --since 1m | grep "Auto-assigned Lambda"
```

### Test Pro User
```bash
# Get auth token for a pro user
PRO_TOKEN="your-pro-user-jwt"

# Make request (don't send substype)
curl -X POST https://your-backend-api/videos/generate \
  -H "Authorization: Bearer $PRO_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"prompt": "rotating sphere", "quality": "1080p"}'

# Check Lambda logs - should see "Auto-assigned Fargate compute"
aws logs tail /aws/lambda/ManimGeneratorFunction --since 1m | grep "Auto-assigned Fargate"

# Check Fargate logs - should see task starting
aws logs tail /aws/ecs/manim-fargate --since 1m
```

### Verify Database Query
```bash
# Backend should query database for each request
# Check backend logs for getUserPlanContext calls
```

## Flow Diagram (After Fix)

```
┌─────────────────────────────────────────────────┐
│ CLIENT REQUEST                                  │
│ { prompt, quality, model }                      │
│ (substype removed - ignored if sent)            │
└────────────────────┬────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────┐
│ BACKEND: getUserPlanContext(userId)             │
│ → Query database for user.subscription_tier     │
│ → Returns: { tier: 'free' or 'pro' }           │
└────────────────────┬────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────┐
│ BACKEND: Calculate effectiveSubtype             │
│ → If tier='pro' → substype='pro'                │
│ → Else → substype='free'                        │
│ → Send to Lambda                                │
└────────────────────┬────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────────┐
│ LAMBDA: Auto-route based on substype            │
│ → substype='free' → Lambda compute              │
│ → substype='pro' → Fargate compute              │
└─────────────────────────────────────────────────┘
```

## Security Best Practices

✅ **Never trust client input for authorization decisions**
✅ **Always use database as single source of truth**
✅ **Validate and sanitize all client inputs**
✅ **Server-side enforcement of subscription limits**

## Summary

**Problem**: Client could override subscription tier
**Solution**: Always use database subscription tier
**Status**: ✅ Fixed
**Impact**: Security vulnerability closed
**Action Required**: Deploy backend changes

The backend now correctly enforces subscription tiers and prevents unauthorized access to Pro features.
