const express = require('express');
const auth = require('../middleware/auth');
const pool = require('../config/database');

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

// Confirm Google Play purchase (client provides purchase token + product id)
// NOTE: This is a lightweight placeholder. For production, validate the purchase token
// against Google Play Developer API and handle renewals/webhooks.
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

    const normalizedMap = Object.entries(GOOGLE_PLAY_PLAN_MAP).reduce((acc, [key, value]) => {
      if (key) acc[key] = value;
      return acc;
    }, {});

    const planId = normalizedMap[productId];
    const inferredPlan =
      planId ||
      (productId.toLowerCase().includes('pro') ? 'pro' : null) ||
      // Single paid tier fallback
      'pro';

    if (!planId) {
      console.warn('[GooglePlay] Unknown productId, defaulting to pro:', productId);
    }

    console.log('[GooglePlay] mapping resolved', { productId, planId, inferredPlan });

    // Update user subscription tier
    await pool.query(
      `UPDATE users
       SET subscription_tier = $1,
           subscription_status = 'active',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [inferredPlan, req.user.userId]
    );

    await pool.query(
      `INSERT INTO subscriptions (user_id, plan, status, stripe_subscription_id, updated_at)
       VALUES ($1, $2, 'active', $3, CURRENT_TIMESTAMP)`,
      [req.user.userId, inferredPlan, orderId || productId]
    );

    res.json({ success: true, plan: inferredPlan });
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

module.exports = router;
