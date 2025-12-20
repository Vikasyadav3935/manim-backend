const express = require('express');
const auth = require('../middleware/auth');
const pool = require('../config/database');
const googlePlayService = require('../services/googlePlayService');
const { getUserPlanContext } = require('../services/subscriptionService');

const router = express.Router();
const {
  PLANS,
  VIDEO_QUALITIES,
  MODELS,
  GOOGLE_PLAY_PLAN_MAP,
  getPlanLevel,
  normalizeTier,
} = require('../config/plans');

const createRequestId = () =>
  `gp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const maskToken = token => {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  if (trimmed.length <= 10) return `${trimmed.slice(0, 2)}…${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
};

const serializeGoogleApiError = error => {
  const response = error?.response;
  const data = response?.data;
  const apiError = data?.error || data;

  return {
    message: error?.message,
    code: error?.code,
    status: response?.status,
    apiError,
  };
};

const toGooglePlayObfuscatedAccountId = userId => `user:${userId}`;

const extractUserIdFromGooglePlayObfuscatedAccountId = accountId => {
  if (!accountId || typeof accountId !== 'string') return null;
  const match = accountId.trim().match(/^user:(\d+)$/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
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

// Billing notice/config for the app upgrade screen (controlled via backend env vars).
router.get('/plans/billing-notice', auth, (req, res) => {
  const enabled = process.env.BILLING_NOTICE_ENABLED === 'true';
  const rawMessage = (process.env.BILLING_NOTICE_MESSAGE || '').trim();
  const title = (process.env.BILLING_NOTICE_TITLE || 'Notice').trim();
  const severity = (process.env.BILLING_NOTICE_SEVERITY || 'warning').toString().toLowerCase();
  const blockPurchases = process.env.BILLING_BLOCK_PURCHASES === 'true';
  const message =
    rawMessage ||
    (blockPurchases
      ? 'Payments are temporarily unavailable. Please try again later.'
      : '');

  res.json({
    enabled: (enabled && Boolean(message)) || blockPurchases,
    title,
    message,
    severity,
    blockPurchases,
    updatedAt: new Date().toISOString(),
  });
});

// Confirm Google Play purchase with proper verification
router.post('/plans/google-play/confirm', auth, async (req, res) => {
  const requestId = createRequestId();
  try {
    const { productId, purchaseToken, orderId, source } = req.body;
    console.log('[GooglePlay] confirm request', {
      requestId,
      productId,
      purchaseTokenPresent: !!purchaseToken,
      purchaseTokenMasked: maskToken(purchaseToken),
      orderId,
      source,
      userId: req.user.userId,
    });

    if (!productId || !purchaseToken) {
      return res.status(400).json({ error: 'Missing productId or purchaseToken' });
    }

    // Verify the purchase with Google Play
    const verification = await googlePlayService.verifySubscription(productId, purchaseToken);

    if (!verification.valid) {
      console.warn('[GooglePlay] Invalid purchase', {
        requestId,
        error: verification.error,
        productId,
        orderId,
        purchaseTokenMasked: maskToken(purchaseToken),
        userId: req.user.userId,
      });
      return res.status(400).json({
        error: 'Invalid purchase',
        details: verification.error,
        requestId,
      });
    }

    // Check if subscription is canceled
    if (verification.isCanceled) {
      console.log('[GooglePlay] Subscription canceled (will expire later)', {
        requestId,
        expiresAt: verification.expiryTimeMillis,
        productId,
        userId: req.user.userId,
      });
    }

    const expectedAccountId = toGooglePlayObfuscatedAccountId(req.user.userId);
    const purchaseAccountId = verification.obfuscatedExternalAccountId;
    const isDevMode = verification.devMode === true;

    // Prevent a valid Play Store subscription on this device from being applied to the wrong Manim account.
    if (!isDevMode) {
      if (purchaseAccountId && purchaseAccountId !== expectedAccountId) {
        console.warn('[GooglePlay] Account mismatch for purchaseToken', {
          requestId,
          userId: req.user.userId,
          expectedAccountId,
          purchaseAccountId,
          productId,
          purchaseTokenMasked: maskToken(purchaseToken),
          source,
        });
        return res.status(403).json({
          error: 'This subscription is linked to a different Manim account.',
          requestId,
        });
      }

      // If we cannot read the obfuscated account id from Google, only allow confirming a token that is
      // already linked to this user (prevents cross-account upgrades).
      if (!purchaseAccountId) {
        try {
          const tokenOwner = await pool.query(
            `SELECT user_id
             FROM subscriptions
             WHERE purchase_token = $1
             ORDER BY created_at DESC
             LIMIT 1`,
            [purchaseToken]
          );
          const ownerUserId = tokenOwner.rows[0]?.user_id ?? null;

          if (!ownerUserId) {
            console.warn('[GooglePlay] Missing obfuscated account id; refusing to link new token', {
              requestId,
              userId: req.user.userId,
              productId,
              purchaseTokenMasked: maskToken(purchaseToken),
              source,
            });
            return res.status(403).json({
              error: 'Unable to verify purchase ownership for this account. Please contact support.',
              requestId,
            });
          }

          if (Number(ownerUserId) !== Number(req.user.userId)) {
            return res.status(409).json({
              error: 'This subscription is already linked to another Manim account.',
              requestId,
            });
          }
        } catch (lookupError) {
          console.warn('[GooglePlay] Could not check token ownership:', lookupError?.message || lookupError);
        }
      }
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
      console.warn('[GooglePlay] Unknown productId, defaulting to pro', { requestId, productId });
    }

    console.log('[GooglePlay] mapping resolved', { requestId, productId, planId, inferredPlan });

    // Determine subscription status
    const subscriptionStatus = verification.isCanceled ? 'canceled' : 'active';
    const expiresAt = verification.expiryTimeMillis ? new Date(Number(verification.expiryTimeMillis)) : null;
    const startedAt = verification.startTimeMillis ? new Date(Number(verification.startTimeMillis)) : new Date();
    const canceledAt = verification.userCancellationTimeMillis
      ? new Date(Number(verification.userCancellationTimeMillis))
      : null;
    const stripeSubscriptionId = verification.orderId || orderId || productId;

    // If a buggy client previously linked this token to multiple users, re-assign all rows for this
    // purchase token to the verified owner so webhooks and renewals map correctly.
    if (!isDevMode && purchaseAccountId === expectedAccountId) {
      try {
        await pool.query(
          `UPDATE subscriptions
           SET user_id = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE purchase_token = $2
             AND user_id <> $1`,
          [req.user.userId, purchaseToken]
        );
      } catch (reassignError) {
        console.warn('[GooglePlay] Failed to reassign subscriptions for token:', reassignError?.message || reassignError);
      }
    }

    // Update user subscription
    await pool.query(
      `UPDATE users
       SET subscription_tier = $1,
           subscription_status = $2,
           subscription_started_at = $3,
           subscription_expires_at = $4,
           subscription_cancelled_at = $5,
           subscription_product_id = $6,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $7`,
      [
        inferredPlan,
        subscriptionStatus,
        startedAt,
        expiresAt,
        canceledAt,
        productId,
        req.user.userId,
      ]
    );

    // Check if subscription already exists
    const existingSub = await pool.query(
      `SELECT id FROM subscriptions
       WHERE purchase_token = $1
       LIMIT 1`,
      [purchaseToken]
    );

    if (existingSub.rows.length > 0) {
      // Update existing subscription
      await pool.query(
        `UPDATE subscriptions
         SET status = $1,
             plan = $2,
             stripe_subscription_id = $3,
             product_id = $4,
             purchase_token = $5,
             order_id = $6,
             start_at = $7,
             expires_at = $8,
             canceled_at = $9,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $10`,
        [
          subscriptionStatus,
          inferredPlan,
          stripeSubscriptionId,
          productId,
          purchaseToken || null,
          verification.orderId || orderId || null,
          startedAt,
          expiresAt,
          canceledAt,
          existingSub.rows[0].id,
        ]
      );
    } else {
      // Insert new subscription
      await pool.query(
        `INSERT INTO subscriptions (
           user_id,
           plan,
           status,
           stripe_subscription_id,
           product_id,
           purchase_token,
           order_id,
           start_at,
           expires_at,
           canceled_at,
           updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP)`,
        [
          req.user.userId,
          inferredPlan,
          subscriptionStatus,
          stripeSubscriptionId,
          productId,
          purchaseToken || null,
          verification.orderId || orderId || null,
          startedAt,
          expiresAt,
          canceledAt,
        ]
      );
    }

    // Acknowledge the purchase if not in dev mode
    // CRITICAL: If acknowledgment fails, Google will refund after 3 days
    let acknowledgment = { attempted: false, success: false };
    if (!verification.devMode) {
      acknowledgment.attempted = true;
      try {
        const ackResult = await googlePlayService.acknowledgeSubscription(productId, purchaseToken);
        acknowledgment.success = true;
        acknowledgment.alreadyAcknowledged = ackResult.alreadyAcknowledged || false;

        console.log('[GooglePlay] Subscription acknowledged successfully', {
          requestId,
          userId: req.user.userId,
          productId,
          purchaseTokenMasked: maskToken(purchaseToken),
          alreadyAcknowledged: acknowledgment.alreadyAcknowledged,
        });
      } catch (ackError) {
        // IMPORTANT: Acknowledgment failure is critical - without it, Google refunds after 3 days
        console.error('[GooglePlay] CRITICAL: Acknowledgement failed', {
          requestId,
          userId: req.user.userId,
          productId,
          purchaseTokenMasked: maskToken(purchaseToken),
          error: serializeGoogleApiError(ackError),
          message: 'Purchase will be auto-refunded by Google in 3 days if not acknowledged!',
        });

        // Return error to client so they know acknowledgment failed
        return res.status(500).json({
          error: 'Purchase received but acknowledgement failed',
          details: 'The purchase was verified but could not be acknowledged with Google Play. Please contact support.',
          requestId,
          acknowledgment: {
            attempted: true,
            success: false,
            error: ackError.message,
          },
          troubleshooting: {
            possibleCauses: [
              'Service account may lack "View financial data" permission in Google Play Console',
              'Service account credentials may be invalid or expired',
              'Google Play API may be experiencing issues',
            ],
          },
        });
      }
    }

    res.json({
      success: true,
      plan: inferredPlan,
      status: subscriptionStatus,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      autoRenewing: verification.autoRenewing,
      isCanceled: verification.isCanceled,
      acknowledgment,
      requestId,
    });
  } catch (error) {
    console.error('[GooglePlay] confirm error', {
      requestId,
      userId: req.user?.userId,
      error: serializeGoogleApiError(error),
    });
    res.status(500).json({
      error: 'Failed to confirm purchase',
      details: error?.message,
      requestId,
    });
  }
});

// Get video quality options (with user's plan status)
router.get('/video-qualities', auth, async (req, res) => {
  try {
    const planContext = await getUserPlanContext(req.user.userId);
    const userPlan = planContext?.tier || 'free';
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
    const planContext = await getUserPlanContext(req.user.userId);
    const userPlan = planContext?.tier || 'free';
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
    const planContext = await getUserPlanContext(req.user.userId);
    const userPlan = planContext?.tier || 'free';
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
    const planContext = await getUserPlanContext(req.user.userId);
    if (!planContext) {
      return res.json({ hasSubscription: false, tier: 'free', status: 'none' });
    }

    const user = planContext.user;

    // Try to get subscription record (if subscriptions table exists)
    let subscriptionData = null;
    try {
      const subResult = await pool.query(
        `SELECT stripe_subscription_id, status, created_at, updated_at, expires_at, start_at, canceled_at, product_id, purchase_token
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

    const hasActiveSubscription = planContext.tier !== 'free';
    const expiresAt = planContext.expiresAt || subscriptionData?.expires_at || null;
    const startedAt = planContext.startedAt || subscriptionData?.start_at || null;
    const canceledAt = user.subscription_cancelled_at || subscriptionData?.canceled_at || null;
    const currentStatus = user.subscription_status || subscriptionData?.status || 'none';

    // Determine if subscription will auto-renew
    // A subscription will NOT renew if it's canceled or expired
    const willAutoRenew = hasActiveSubscription && currentStatus === 'active' && !canceledAt;

    // Check if we have an active Google Play subscription with verification
    let autoRenewing = null;
    if (subscriptionData?.product_id && subscriptionData?.purchase_token) {
      try {
        const verification = await googlePlayService.verifySubscription(
          subscriptionData.product_id,
          subscriptionData.purchase_token
        );
        if (verification.valid) {
          autoRenewing = verification.autoRenewing;
        }
      } catch (verifyError) {
        console.warn('[Subscription Status] Could not verify with Google Play:', verifyError.message);
      }
    }

    const productId = user.subscription_product_id || subscriptionData?.product_id || null;
    const packageName = process.env.ANDROID_PACKAGE_NAME || 'com.manim.mobile';

    res.json({
      hasSubscription: hasActiveSubscription,
      tier: planContext.tier,
      status: currentStatus,
      subscriptionId: subscriptionData?.stripe_subscription_id || null,
      productId, // Google Play subscription product ID
      packageName, // Android package name
      updatedAt: subscriptionData?.updated_at || null,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      startedAt: startedAt ? new Date(startedAt).toISOString() : null,
      canceledAt: canceledAt ? new Date(canceledAt).toISOString() : null,
      willAutoRenew,
      autoRenewing, // From Google Play API (null if not available)
      isCanceled: currentStatus === 'canceled' || !!canceledAt,
      isExpired: currentStatus === 'expired',
      manageUrl: productId
        ? `https://play.google.com/store/account/subscriptions?sku=${productId}&package=${packageName}`
        : 'https://play.google.com/store/account/subscriptions',
    });
  } catch (error) {
    console.error('Get subscription status error:', error);
    res.status(500).json({ error: 'Server error', details: error.message });
  }
});

// Cancel subscription (directs user to Google Play)
router.post('/plans/subscription/cancel', auth, async (req, res) => {
  try {
    const planContext = await getUserPlanContext(req.user.userId);
    if (!planContext) {
      return res.status(404).json({ error: 'User not found' });
    }

    const hasActiveSubscription =
      planContext.tier !== 'free' && planContext.user.subscription_status === 'active';

    if (!hasActiveSubscription) {
      return res.status(404).json({ error: 'No active subscription found' });
    }

    const user = planContext.user;
    const productId = user.subscription_product_id || null;
    const packageName = process.env.ANDROID_PACKAGE_NAME || 'com.manim.mobile';

    // Users must cancel through Google Play Store
    // We can't cancel server-side, but we can provide the specific subscription link
    const manageUrl = productId
      ? `https://play.google.com/store/account/subscriptions?sku=${productId}&package=${packageName}`
      : 'https://play.google.com/store/account/subscriptions';

    res.json({
      success: false,
      message: 'To cancel your subscription, please visit Google Play Store.',
      manageUrl,
      productId,
      packageName,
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

    let verification = null;
    try {
      // Verify the subscription (best-effort; some notification types may still be handled without it)
      verification = await googlePlayService.verifySubscription(subscriptionId, purchaseToken);
    } catch (verifyError) {
      console.error('[GooglePlay Webhook] Verification failed:', verifyError.message);
    }

    const userIdFromAccountId = extractUserIdFromGooglePlayObfuscatedAccountId(
      verification?.obfuscatedExternalAccountId
    );

    const lookupByToken = async () => {
      try {
        const byToken = await pool.query(
          `SELECT user_id
           FROM subscriptions
           WHERE purchase_token = $1
           ORDER BY created_at DESC
           LIMIT 1`,
          [purchaseToken]
        );
        return byToken.rows[0]?.user_id || null;
      } catch (error) {
        return null;
      }
    };

    const lookupByOrderId = async (orderId) => {
      if (!orderId) return null;
      const base = orderId.split('..')[0] || orderId;
      try {
        const byOrder = await pool.query(
          `SELECT user_id
           FROM subscriptions
           WHERE order_id = $1
              OR stripe_subscription_id = $1
              OR stripe_subscription_id LIKE $2
           ORDER BY created_at DESC
           LIMIT 1`,
          [orderId, `%${base}%`]
        );
        return byOrder.rows[0]?.user_id || null;
      } catch (error) {
        return null;
      }
    };

    // Find user for this subscription notification.
    let userId = userIdFromAccountId || (await lookupByToken());
    if (!userId && verification?.orderId) {
      userId = await lookupByOrderId(verification.orderId);
    }

    if (!userId) {
      console.warn('[GooglePlay Webhook] User not found for purchaseToken:', purchaseToken);
      return res.status(200).json({ success: true }); // Still acknowledge
    }

    const expiresAt = verification?.expiryTimeMillis
      ? new Date(Number(verification.expiryTimeMillis))
      : null;
    const startedAt = verification?.startTimeMillis
      ? new Date(Number(verification.startTimeMillis))
      : null;
    const canceledAt = verification?.userCancellationTimeMillis
      ? new Date(Number(verification.userCancellationTimeMillis))
      : null;

    const updateSubscriptionRecord = async (status) => {
      try {
        const updated = await pool.query(
          `UPDATE subscriptions
           SET status = $1,
               product_id = COALESCE(product_id, $2),
               order_id = COALESCE(order_id, $3),
               start_at = COALESCE(start_at, $4),
               expires_at = COALESCE($5, expires_at),
               canceled_at = COALESCE($6, canceled_at),
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $7
             AND purchase_token = $8`,
          [
            status,
            subscriptionId,
            verification?.orderId || null,
            startedAt,
            expiresAt,
            canceledAt,
            userId,
            purchaseToken,
          ]
        );

        if (updated.rowCount > 0) return;

        await pool.query(
          `INSERT INTO subscriptions (
             user_id,
             plan,
             status,
             stripe_subscription_id,
             product_id,
             purchase_token,
             order_id,
             start_at,
             expires_at,
             canceled_at,
             updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP)`,
          [
            userId,
            'pro',
            status,
            verification?.orderId || subscriptionId,
            subscriptionId,
            purchaseToken,
            verification?.orderId || null,
            startedAt,
            expiresAt,
            canceledAt,
          ]
        );
      } catch (error) {
        console.error('[GooglePlay Webhook] Failed to update subscriptions table:', error.message);
      }
    };

    // Handle different notification types
    switch (notificationType) {
      case 3: // SUBSCRIPTION_CANCELED
        console.log('[GooglePlay Webhook] Subscription canceled for user:', userId);
        await pool.query(
          `UPDATE users
           SET subscription_status = 'canceled',
               subscription_expires_at = COALESCE($2, subscription_expires_at),
               subscription_cancelled_at = COALESCE($3, subscription_cancelled_at),
               subscription_product_id = COALESCE($4, subscription_product_id),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [userId, expiresAt, canceledAt, subscriptionId]
        );
        await updateSubscriptionRecord('canceled');
        break;

      case 13: // SUBSCRIPTION_EXPIRED
        console.log('[GooglePlay Webhook] Subscription expired for user:', userId);
        await pool.query(
          `UPDATE users
           SET subscription_tier = 'free',
               subscription_status = 'expired',
               subscription_expires_at = COALESCE($2, subscription_expires_at),
               subscription_product_id = COALESCE($3, subscription_product_id),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [userId, expiresAt, subscriptionId]
        );
        await updateSubscriptionRecord('expired');
        break;

      case 2: // SUBSCRIPTION_RENEWED
      case 1: // SUBSCRIPTION_RECOVERED
      case 7: // SUBSCRIPTION_RESTARTED
      case 4: // SUBSCRIPTION_PURCHASED
        console.log('[GooglePlay Webhook] Subscription active for user:', userId);
        await pool.query(
          `UPDATE users
           SET subscription_tier = 'pro',
               subscription_status = 'active',
               subscription_started_at = COALESCE($2, subscription_started_at),
               subscription_expires_at = COALESCE($3, subscription_expires_at),
               subscription_cancelled_at = $4,
               subscription_product_id = COALESCE($5, subscription_product_id),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [userId, startedAt, expiresAt, canceledAt, subscriptionId]
        );
        await updateSubscriptionRecord('active');
        break;

      case 12: // SUBSCRIPTION_REVOKED
        console.log('[GooglePlay Webhook] Subscription revoked for user:', userId);
        await pool.query(
          `UPDATE users
           SET subscription_tier = 'free',
               subscription_status = 'revoked',
               subscription_product_id = COALESCE($2, subscription_product_id),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [userId, subscriptionId]
        );
        await updateSubscriptionRecord('revoked');
        break;

      default:
        console.log('[GooglePlay Webhook] Unhandled notification type:', notificationType);
        if (expiresAt) {
          await pool.query(
            `UPDATE users
             SET subscription_expires_at = COALESCE($2, subscription_expires_at),
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [userId, expiresAt]
          );
        }
        await updateSubscriptionRecord(verification?.isCanceled ? 'canceled' : 'active');
    }

    res.status(200).json({ success: true });
  } catch (error) {
    console.error('[GooglePlay Webhook] Error:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

module.exports = router;
