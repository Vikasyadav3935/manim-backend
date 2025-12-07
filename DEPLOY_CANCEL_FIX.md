# Deploy Cancel Subscription Fix

## Issue
```
Cancel subscription error: error: column s.plan does not exist
```

## Root Cause
The cancel subscription endpoint was querying the `subscriptions` table for columns that don't exist:
- `s.plan` - doesn't exist
- `s.updated_at` - doesn't exist

## Fix
Changed to query the `users` table instead, which has all the needed information:
- `subscription_tier` - the user's plan
- `subscription_status` - whether subscription is active

## Deploy to EC2

### Quick Deploy (Copy-Paste Method)

```bash
# SSH into EC2
ssh -i manimotion.pem ubuntu@47.129.34.212

# Backup current file
cd /home/ubuntu/manim-backend
cp src/routes/plans.js src/routes/plans.js.backup-$(date +%s)

# Edit the file
nano src/routes/plans.js
```

**Find this section (around line 274-308):**

```javascript
// Cancel subscription (directs user to Google Play)
router.post('/plans/subscription/cancel', auth, async (req, res) => {
  try {
    // Get user's current subscription
    const result = await pool.query(
      `SELECT s.stripe_subscription_id, s.plan
       FROM subscriptions s
       WHERE s.user_id = $1 AND s.status = 'active'
       ORDER BY s.updated_at DESC
       LIMIT 1`,
      [req.user.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'No active subscription found' });
    }

    // Users must cancel through Google Play Store
    // We can't cancel server-side, but we can provide the link
    res.json({
      success: false,
      message: 'To cancel your subscription, please visit Google Play Store.',
      manageUrl: 'https://play.google.com/store/account/subscriptions',
      instructions: [
        '1. Open Google Play Store app',
        '2. Tap Menu > Subscriptions',
        '3. Select this subscription',
        '4. Tap Cancel subscription',
      ],
    });
  } catch (error) {
    console.error('Cancel subscription error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});
```

**Replace with:**

```javascript
// Cancel subscription (directs user to Google Play)
router.post('/plans/subscription/cancel', auth, async (req, res) => {
  try {
    // Check if user has an active subscription
    const userResult = await pool.query(
      `SELECT subscription_tier, subscription_status FROM users WHERE id = $1`,
      [req.user.userId]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = userResult.rows[0];
    const hasActiveSubscription = user.subscription_tier &&
                                   user.subscription_tier !== 'free' &&
                                   user.subscription_status === 'active';

    if (!hasActiveSubscription) {
      return res.status(404).json({ error: 'No active subscription found' });
    }

    // Users must cancel through Google Play Store
    // We can't cancel server-side, but we can provide the link
    res.json({
      success: false,
      message: 'To cancel your subscription, please visit Google Play Store.',
      manageUrl: 'https://play.google.com/store/account/subscriptions',
      instructions: [
        '1. Open Google Play Store app',
        '2. Tap Menu > Subscriptions',
        '3. Select this subscription',
        '4. Tap Cancel subscription',
      ],
    });
  } catch (error) {
    console.error('Cancel subscription error:', error);
    res.status(500).json({ error: 'Server error', details: error.message });
  }
});
```

**Save:** `Ctrl+X`, then `Y`, then `Enter`

**Restart PM2:**
```bash
pm2 restart manim-backend
pm2 logs manim-backend --lines 20
```

### Alternative: SCP Method

```bash
# From your local machine
cd /Users/vikasyadav/Desktop/personal/manim-backend
scp -i /path/to/manimotion.pem src/routes/plans.js ubuntu@47.129.34.212:/home/ubuntu/manim-backend/src/routes/

# Then SSH and restart
ssh -i /path/to/manimotion.pem ubuntu@47.129.34.212
pm2 restart manim-backend
```

## What Changed

### Before:
❌ Queried `subscriptions` table for non-existent columns
```sql
SELECT s.stripe_subscription_id, s.plan
FROM subscriptions s
WHERE s.user_id = $1 AND s.status = 'active'
ORDER BY s.updated_at DESC
```

### After:
✅ Queries `users` table for existing columns
```sql
SELECT subscription_tier, subscription_status
FROM users
WHERE id = $1
```

## Verify Fix

After deploying, test the cancel subscription:

```bash
# Test with your JWT token
curl -X POST https://manim.speech-to-resume.com/api/plans/subscription/cancel \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

Expected response:
```json
{
  "success": false,
  "message": "To cancel your subscription, please visit Google Play Store.",
  "manageUrl": "https://play.google.com/store/account/subscriptions",
  "instructions": [
    "1. Open Google Play Store app",
    "2. Tap Menu > Subscriptions",
    "3. Select this subscription",
    "4. Tap Cancel subscription"
  ]
}
```

## In the Mobile App

After this fix, when users tap "Cancel Subscription", they will see a beautiful custom alert that says:
- **Title:** "Manage Subscription"
- **Message:** "Please manage your subscription in Google Play Store."
- **Button:** "Open Google Play" - opens the Play Store subscription page

No more errors! ✅
