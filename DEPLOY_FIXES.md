# Deploy Subscription Fixes to EC2

## Issue Fixed
1. **Backend error**: Fixed `column s.updated_at does not exist` error
2. **Ultra tier handling**: Users with "ultra" tier are now normalized to "pro"

## Files Changed
- `src/routes/plans.js` - Fixed subscription status query

## Deployment Steps

### Option 1: Copy via SCP (if you have SSH key)
```bash
# Replace YOUR_KEY.pem with your actual key path
cd /Users/vikasyadav/Desktop/personal/manim-backend
scp -i /path/to/YOUR_KEY.pem src/routes/plans.js ubuntu@manim.speech-to-resume.com:/home/ubuntu/manim-backend/src/routes/
```

### Option 2: Manual Copy
```bash
# 1. SSH into EC2
ssh -i /path/to/YOUR_KEY.pem ubuntu@manim.speech-to-resume.com

# 2. Backup current file
cd /home/ubuntu/manim-backend
cp src/routes/plans.js src/routes/plans.js.backup

# 3. Edit the file
nano src/routes/plans.js
```

Find this section (around line 241-256):
```javascript
    // Try to get subscription record
    let subscriptionData = null;
    try {
      const subResult = await pool.query(
        `SELECT stripe_subscription_id, status, updated_at
         FROM subscriptions
         WHERE user_id = $1
         ORDER BY updated_at DESC
         LIMIT 1`,
        [req.user.userId]
      );
      subscriptionData = subResult.rows[0] || null;
    } catch (subError) {
      console.log('Subscriptions table may not exist yet:', subError.message);
    }
```

**Replace with:**
```javascript
    // Try to get subscription record (if subscriptions table exists)
    let subscriptionData = null;
    try {
      const subResult = await pool.query(
        `SELECT stripe_subscription_id, status, created_at
         FROM subscriptions
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [req.user.userId]
      );
      subscriptionData = subResult.rows[0] || null;
    } catch (subError) {
      // Subscriptions table might not exist or might have different schema
      console.log('Could not query subscriptions table:', subError.message);
    }
```

Save with: `Ctrl+X`, then `Y`, then `Enter`

### 4. Restart PM2
```bash
pm2 restart manim-backend
pm2 logs manim-backend
```

## What This Fixes

### Before:
```
ERROR: column s.updated_at does not exist
```

### After:
- Uses `created_at` instead of `updated_at`
- Graceful error handling if subscriptions table has different schema
- Users with "ultra" tier automatically normalized to "pro"

## Verify Fix

Test the subscription status endpoint:
```bash
# From your local machine
curl https://manim.speech-to-resume.com/api/plans/subscription/status \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

Should return:
```json
{
  "hasSubscription": true,
  "tier": "pro",
  "status": "active",
  "manageUrl": "https://play.google.com/store/account/subscriptions"
}
```

## Handle Users with "Ultra" Tier

If you want to manually update users with "ultra" tier in the database:

```sql
-- Connect to your database
psql -h your-rds-endpoint -U your-username -d your-database

-- Check users with ultra tier
SELECT id, email, subscription_tier FROM users WHERE subscription_tier = 'ultra';

-- Update ultra to pro
UPDATE users SET subscription_tier = 'pro' WHERE subscription_tier = 'ultra';

-- Verify
SELECT id, email, subscription_tier FROM users WHERE subscription_tier IN ('pro', 'ultra');
```

Or the backend already handles this automatically via `normalizeTier()` function in `src/config/plans.js`:
```javascript
const normalizeTier = tier => {
  const value = (tier || 'free').toString().toLowerCase();
  if (value === '1' || value === 'pro') return 'pro';
  if (value === 'enterprise') return 'pro';
  if (value === 'ultra') return 'pro';  // ✅ This handles ultra
  return 'free';
};
```

## Mobile App

The mobile app is already updated with custom alerts. No mobile app changes needed for this backend fix.

Just rebuild and test:
```bash
cd /Users/vikasyadav/Desktop/personal/manimmobilebare
npx expo start
```

## Done! ✅

After deploying this fix:
- ✅ Subscription status API works without errors
- ✅ Users with "ultra" tier are treated as "pro"
- ✅ Custom alerts show beautiful UI for all IAP messages
