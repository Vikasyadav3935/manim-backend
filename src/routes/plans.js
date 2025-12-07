const express = require('express');
const auth = require('../middleware/auth');
const pool = require('../config/database');
const googlePlayService = require('../services/googlePlayService');

const router = express.Router();
const {
  PLANS,
  VIDEO_QUALITIES,
  MODELS,
  GOOGLE_PLAY_PLAN_MAP,
  getPlanLevel,
  normalizeTier,
} = require('../config/plans');

// Get all subscription plans
router.get('/plans', async (req, res) => {
  try {
    res.json({ plans: PLANS });
  } catch (error) {
    console.error('Get plans error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Confirm Google Play purchase with proper verification
router.post('/plans/google-play/confirm', auth, async (req, res) => {
  try {
    const { productId, purchaseToken, orderId } = req.body;
    console.log('[GooglePlay] confirm request', {
      productId,
      purchaseTokenPresent: !!purchaseToken,
      orderId,
      userId: req.user.userId,
    });

    if (!productId || !purchaseToken) {
      return res.status(400).json({ error: 'Missing productId or purchaseToken' });
    }

    // Verify the purchase with Google Play
    const verification = await googlePlayService.verifySubscription(productId, purchaseToken);

    if (!verification.valid) {
      console.warn('[GooglePlay] Invalid purchase:', verification.error);
      return res.status(400).json({
        error: 'Invalid purchase',
        details: verification.error,
      });
    }

    // Check if subscription is canceled
    if (verification.isCanceled) {
      console.log('[GooglePlay] Subscription is canceled, will expire at:', new Date(verification.expiryTimeMillis));
    }

    // Map product ID to plan
    const normalizedMap = Object.entries(GOOGLE_PLAY_PLAN_MAP).reduce((acc, [key, value]) => {
      if (key) acc[key] = value;
      return acc;
    }, {});

    const planId = normalizedMap[productId];
    const inferredPlan =
      planId ||
      (productId.toLowerCase().includes('pro') ? 'pro' : null) ||
      'pro';

    if (!planId) {
      console.warn('[GooglePlay] Unknown productId, defaulting to pro:', productId);
    }

    console.log('[GooglePlay] mapping resolved', { productId, planId, inferredPlan });

    // Determine subscription status
    const subscriptionStatus = verification.isCanceled ? 'canceled' : 'active';
    const expiresAt = new Date(verification.expiryTimeMillis);

    // Update user subscription
    await pool.query(
      `UPDATE users
       SET subscription_tier = $1,
           subscription_status = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [inferredPlan, subscriptionStatus, req.user.userId]
    );

    // Check if subscription already exists
    const existingSub = await pool.query(
      `SELECT id FROM subscriptions
       WHERE user_id = $1 AND stripe_subscription_id = $2`,
      [req.user.userId, verification.orderId || orderId || productId]
    );

    if (existingSub.rows.length > 0) {
      // Update existing subscription
      await pool.query(
        `UPDATE subscriptions
         SET status = $1,
             plan = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3`,
        [subscriptionStatus, inferredPlan, existingSub.rows[0].id]
      );
    } else {
      // Insert new subscription
      await pool.query(
        `INSERT INTO subscriptions (user_id, plan, status, stripe_subscription_id, updated_at)
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
        [req.user.userId, inferredPlan, subscriptionStatus, verification.orderId || orderId || productId]
      );
    }

    // Acknowledge the purchase if not in dev mode
    if (!verification.devMode) {
      await googlePlayService.acknowledgeSubscription(productId, purchaseToken);
    }

    res.json({
      success: true,
      plan: inferredPlan,
      status: subscriptionStatus,
      expiresAt: expiresAt.toISOString(),
      autoRenewing: verification.autoRenewing,
      isCanceled: verification.isCanceled,
    });
  } catch (error) {
    console.error('Google Play confirm error:', error);
    res.status(500).json({ error: 'Failed to confirm purchase' });
  }
});

// Get video quality options (with user's plan status)
router.get('/video-qualities', auth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT subscription_tier FROM users WHERE id = $1',
      [req.user.userId]
    );

    const userPlan = normalizeTier(result.rows[0]?.subscription_tier);
    const userPlanLevel = getPlanLevel(userPlan);

    const qualitiesWithAccess = VIDEO_QUALITIES.map(quality => {
      const requiredLevel = getPlanLevel(quality.requiredPlan);
      const hasAccess = userPlanLevel >= requiredLevel;

      return {
        ...quality,
        hasAccess,
        locked: !hasAccess,
        upgradeRequired: !hasAccess ? quality.requiredPlan : null,
      };
    });

    res.json({
      qualities: qualitiesWithAccess,
      currentPlan: userPlan,
    });
  } catch (error) {
    console.error('Get video qualities error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get model options (with user's plan status)
router.get('/models', auth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT subscription_tier FROM users WHERE id = $1',
      [req.user.userId]
    );

    const userPlan = normalizeTier(result.rows[0]?.subscription_tier);
    const userPlanLevel = getPlanLevel(userPlan);

    const modelsWithAccess = MODELS.map(model => {
      const requiredLevel = getPlanLevel(model.requiredPlan);
      const hasAccess = userPlanLevel >= requiredLevel;

      return {
        ...model,
        hasAccess,
        locked: !hasAccess,
        upgradeRequired: !hasAccess ? model.requiredPlan : null,
      };
    });

    res.json({
      models: modelsWithAccess,
      currentPlan: userPlan,
    });
  } catch (error) {
    console.error('Get models error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get user's current plan with limits
router.get('/current-plan', auth, async (req, res) => {
  try {
    const pool = require('../config/database');
    const result = await pool.query(
      'SELECT subscription_tier FROM users WHERE id = $1',
      [req.user.userId]
    );

    const userPlan = normalizeTier(result.rows[0]?.subscription_tier);
    const planDetails = PLANS.find(p => p.id === userPlan) || PLANS[0];

    res.json({
      currentPlan: userPlan,
      planDetails,
    });
  } catch (error) {
    console.error('Get current plan error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get subscription status
router.get('/plans/subscription/status', auth, async (req, res) => {
  try {
    // First check if user exists
    const userResult = await pool.query(
      `SELECT subscription_tier, subscription_status FROM users WHERE id = $1`,
      [req.user.userId]
    );

    if (userResult.rows.length === 0) {
      return res.json({
        hasSubscription: false,
        tier: 'free',
        status: 'none',
      });
    }

    const user = userResult.rows[0];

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

    const hasActiveSubscription = user.subscription_tier && user.subscription_tier !== 'free';

    res.json({
      hasSubscription: hasActiveSubscription,
      tier: normalizeTier(user.subscription_tier),
      status: user.subscription_status || subscriptionData?.status || 'none',
      subscriptionId: subscriptionData?.stripe_subscription_id || null,
      updatedAt: subscriptionData?.updated_at || null,
      manageUrl: 'https://play.google.com/store/account/subscriptions',
    });
  } catch (error) {
    console.error('Get subscription status error:', error);
    res.status(500).json({ error: 'Server error', details: error.message });
  }
});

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

// Webhook endpoint for Google Play Real-time Developer Notifications
router.post('/plans/google-play/webhook', async (req, res) => {
  try {
    const { message } = req.body;

    if (!message || !message.data) {
      console.warn('[GooglePlay Webhook] Invalid payload');
      return res.status(400).json({ error: 'Invalid payload' });
    }

    // Decode the base64 message
    const data = JSON.parse(Buffer.from(message.data, 'base64').toString('utf-8'));
    console.log('[GooglePlay Webhook] Received notification:', data);

    const { subscriptionNotification, testNotification } = data;

    // Handle test notifications
    if (testNotification) {
      console.log('[GooglePlay Webhook] Test notification received');
      return res.status(200).json({ success: true });
    }

    if (!subscriptionNotification) {
      console.warn('[GooglePlay Webhook] No subscription notification');
      return res.status(400).json({ error: 'No subscription notification' });
    }

    const {
      subscriptionId,
      purchaseToken,
      notificationType,
    } = subscriptionNotification;

    // Notification types:
    // 1: SUBSCRIPTION_RECOVERED
    // 2: SUBSCRIPTION_RENEWED
    // 3: SUBSCRIPTION_CANCELED
    // 4: SUBSCRIPTION_PURCHASED
    // 5: SUBSCRIPTION_ON_HOLD
    // 6: SUBSCRIPTION_IN_GRACE_PERIOD
    // 7: SUBSCRIPTION_RESTARTED
    // 8: SUBSCRIPTION_PRICE_CHANGE_CONFIRMED
    // 9: SUBSCRIPTION_DEFERRED
    // 10: SUBSCRIPTION_PAUSED
    // 11: SUBSCRIPTION_PAUSE_SCHEDULE_CHANGED
    // 12: SUBSCRIPTION_REVOKED
    // 13: SUBSCRIPTION_EXPIRED

    console.log('[GooglePlay Webhook] Notification type:', notificationType);

    // Verify the subscription
    const verification = await googlePlayService.verifySubscription(subscriptionId, purchaseToken);

    // Find the user with this subscription
    const userResult = await pool.query(
      `SELECT user_id FROM subscriptions WHERE stripe_subscription_id LIKE $1 LIMIT 1`,
      [`%${verification.orderId}%`]
    );

    if (userResult.rows.length === 0) {
      console.warn('[GooglePlay Webhook] User not found for orderId:', verification.orderId);
      return res.status(200).json({ success: true }); // Still acknowledge
    }

    const userId = userResult.rows[0].user_id;

    // Handle different notification types
    switch (notificationType) {
      case 3: // SUBSCRIPTION_CANCELED
        console.log('[GooglePlay Webhook] Subscription canceled for user:', userId);
        await pool.query(
          `UPDATE users SET subscription_status = 'canceled' WHERE id = $1`,
          [userId]
        );
        await pool.query(
          `UPDATE subscriptions SET status = 'canceled' WHERE user_id = $1`,
          [userId]
        );
        break;

      case 13: // SUBSCRIPTION_EXPIRED
        console.log('[GooglePlay Webhook] Subscription expired for user:', userId);
        await pool.query(
          `UPDATE users SET subscription_tier = 'free', subscription_status = 'expired' WHERE id = $1`,
          [userId]
        );
        await pool.query(
          `UPDATE subscriptions SET status = 'expired' WHERE user_id = $1`,
          [userId]
        );
        break;

      case 2: // SUBSCRIPTION_RENEWED
      case 1: // SUBSCRIPTION_RECOVERED
      case 7: // SUBSCRIPTION_RESTARTED
        console.log('[GooglePlay Webhook] Subscription renewed/recovered for user:', userId);
        await pool.query(
          `UPDATE users SET subscription_status = 'active' WHERE id = $1`,
          [userId]
        );
        await pool.query(
          `UPDATE subscriptions SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE user_id = $1`,
          [userId]
        );
        break;

      case 12: // SUBSCRIPTION_REVOKED
        console.log('[GooglePlay Webhook] Subscription revoked for user:', userId);
        await pool.query(
          `UPDATE users SET subscription_tier = 'free', subscription_status = 'revoked' WHERE id = $1`,
          [userId]
        );
        await pool.query(
          `UPDATE subscriptions SET status = 'revoked' WHERE user_id = $1`,
          [userId]
        );
        break;

      default:
        console.log('[GooglePlay Webhook] Unhandled notification type:', notificationType);
    }

    res.status(200).json({ success: true });
  } catch (error) {
    console.error('[GooglePlay Webhook] Error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

module.exports = router;
