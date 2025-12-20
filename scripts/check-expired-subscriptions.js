#!/usr/bin/env node

/**
 * Subscription Expiry Check Cron Job
 *
 * This script checks for expired subscriptions and downgrades users to free tier.
 *
 * Usage:
 *   node scripts/check-expired-subscriptions.js
 *
 * Recommended Cron Schedule:
 *   Every 15 minutes: `*\/15 * * * *`
 *   Every hour (recommended): `0 * * * *`
 *   Once daily at midnight: `0 0 * * *`
 */

require('dotenv').config();
const pool = require('../src/config/database');

async function checkAndExpireSubscriptions() {
  const startTime = Date.now();
  console.log('[Expiry Check] Starting subscription expiry check at', new Date().toISOString());

  try {
    // Find all users with paid subscriptions that have expired
    const result = await pool.query(
      `SELECT id, email, subscription_tier, subscription_status, subscription_expires_at
       FROM users
       WHERE subscription_tier != 'free'
         AND subscription_tier IS NOT NULL
         AND subscription_expires_at IS NOT NULL
         AND subscription_expires_at <= CURRENT_TIMESTAMP
         AND subscription_status NOT IN ('expired', 'revoked')`,
    );

    const expiredUsers = result.rows;

    if (expiredUsers.length === 0) {
      console.log('[Expiry Check] No expired subscriptions found');
      return { expired: 0, failed: 0 };
    }

    console.log(`[Expiry Check] Found ${expiredUsers.length} expired subscription(s)`);

    let expiredCount = 0;
    let failedCount = 0;

    for (const user of expiredUsers) {
      try {
        // Update user to free tier
        await pool.query(
          `UPDATE users
           SET subscription_tier = 'free',
               subscription_status = 'expired',
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [user.id]
        );

        // Update subscriptions table
        await pool.query(
          `UPDATE subscriptions
           SET status = 'expired',
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $1
             AND status IS NOT NULL
             AND status NOT IN ('expired', 'revoked')`,
          [user.id]
        );

        expiredCount++;
        console.log(`[Expiry Check] ✓ Expired subscription for user ${user.id} (${user.email})`);
        console.log(`  Previous tier: ${user.subscription_tier}, Expired at: ${user.subscription_expires_at}`);
      } catch (error) {
        failedCount++;
        console.error(`[Expiry Check] ✗ Failed to expire subscription for user ${user.id}:`, error.message);
      }
    }

    const duration = Date.now() - startTime;
    console.log('[Expiry Check] Completed in', duration, 'ms');
    console.log(`[Expiry Check] Results: ${expiredCount} expired, ${failedCount} failed`);

    return { expired: expiredCount, failed: failedCount };
  } catch (error) {
    console.error('[Expiry Check] Fatal error:', error);
    throw error;
  }
}

// Run the check
checkAndExpireSubscriptions()
  .then(result => {
    console.log('[Expiry Check] Job finished successfully:', result);
    process.exit(0);
  })
  .catch(error => {
    console.error('[Expiry Check] Job failed:', error);
    process.exit(1);
  });
