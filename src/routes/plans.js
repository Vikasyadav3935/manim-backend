const express = require('express');
const auth = require('../middleware/auth');
const pool = require('../config/database');

const router = express.Router();

// Subscription plans configuration
const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: 0,
    priceLabel: 'Forever',
    renders: 10,
    rendersLabel: '10 renders/month',
    color: '#6B7280',
    icon: 'sparkles-outline',
    features: [
      '10 animation renders per month',
      '480p video quality',
      'Basic templates',
      'Community support',
      'Export to MP4',
    ],
    allowedQualities: ['480p'],
    allowedModels: ['claude-sonnet-4-5'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 15,
    priceLabel: 'per month',
    renders: 100,
    rendersLabel: '100 renders/month',
    color: '#007AFF',
    icon: 'rocket',
    popular: true,
    features: [
      '100 animation renders per month',
      'Up to 1080p Full HD quality',
      'Advanced templates',
      'Priority support',
      'Export to MP4 & GIF',
      'Custom branding',
      'API access',
    ],
    allowedQualities: ['480p', '720p', '1080p'],
    allowedModels: ['claude-sonnet-4-5', 'claude-opus-4-5', 'gemini-3-pro'],
  },
  {
    id: 'ultra',
    name: 'Ultra',
    price: 50,
    priceLabel: 'per month',
    renders: 500,
    rendersLabel: '500 renders/month',
    color: '#F59E0B',
    icon: 'flame',
    features: [
      '500 animation renders per month',
      'Up to 4K Ultra HD quality',
      'All templates & premium content',
      'Dedicated support line',
      'Export to all formats',
      'Custom branding & watermark removal',
      'Advanced API access',
      'Team collaboration (up to 5 members)',
      'Early access to new features',
    ],
    allowedQualities: ['480p', '720p', '1080p', '4k'],
    allowedModels: ['claude-sonnet-4-5', 'claude-opus-4-5', 'gemini-3-pro', 'gpt-5.1'],
  },
];

// Video quality options
const VIDEO_QUALITIES = [
  {
    value: '480p',
    label: '480p SD',
    icon: 'videocam-outline',
    requiredPlan: 'free',
  },
  {
    value: '720p',
    label: '720p HD',
    icon: 'videocam',
    requiredPlan: 'pro',
  },
  {
    value: '1080p',
    label: '1080p Full HD',
    icon: 'film-outline',
    requiredPlan: 'pro',
  },
  {
    value: '4k',
    label: '4K Ultra HD',
    icon: 'film',
    requiredPlan: 'ultra',
  },
];

// Model options
const MODELS = [
  {
    value: 'claude-sonnet-4-5',
    label: 'Claude Sonnet 4.5',
    description: 'Current',
    requiredPlan: 'free',
  },
  {
    value: 'claude-opus-4-5',
    label: 'Claude Opus 4.5',
    description: 'Current',
    requiredPlan: 'pro',
  },
  {
    value: 'gemini-3-pro',
    label: 'Gemini 3 Pro',
    description: 'Nov 18, 2025 ✅',
    apiModel: 'gemini-3-pro-latest',
    requiredPlan: 'pro',
  },
  {
    value: 'gpt-5.1',
    label: 'GPT-5.1',
    description: 'Nov 13, 2025 ✅',
    requiredPlan: 'ultra',
  },
];

// Map Google Play product IDs to plan IDs (set via environment for Play Console SKUs)
const GOOGLE_PLAY_PLAN_MAP = {
  [process.env.GP_SUB_PRO_ID || '']: 'pro',
  [process.env.GP_SUB_ULTRA_ID || '']: 'ultra',
};

// Helper function to get plan hierarchy level
const getPlanLevel = (planId) => {
  const levels = { free: 0, pro: 1, ultra: 2 };
  return levels[planId] || 0;
};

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
    if (!productId || !purchaseToken) {
      return res.status(400).json({ error: 'Missing productId or purchaseToken' });
    }

    const normalizedMap = Object.entries(GOOGLE_PLAY_PLAN_MAP).reduce((acc, [key, value]) => {
      if (key) acc[key] = value;
      return acc;
    }, {});

    const planId = normalizedMap[productId];
    if (!planId) {
      return res.status(400).json({ error: 'Unknown productId', productId });
    }

    // Update user subscription tier
    await pool.query(
      `UPDATE users
       SET subscription_tier = $1,
           subscription_status = 'active',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [planId, req.user.userId]
    );

    res.json({ success: true, plan: planId });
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

    const userPlan = result.rows[0]?.subscription_tier || 'free';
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

    const userPlan = result.rows[0]?.subscription_tier || 'free';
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

    const userPlan = result.rows[0]?.subscription_tier || 'free';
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
