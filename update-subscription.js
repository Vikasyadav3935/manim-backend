require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  ssl: {
    rejectUnauthorized: false
  }
});

async function updateSubscription() {
  try {
    console.log('Connecting to database...');

    const email = 'airbender451@gmail.com';
    const subscriptionTier = 2; // Ultra tier
    const subscriptionStatus = 'active';

    // Update user subscription tier
    const result = await pool.query(
      `UPDATE users
       SET subscription_tier = $1,
           subscription_status = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE email = $3
       RETURNING id, email, name, subscription_tier, subscription_status`,
      [subscriptionTier, subscriptionStatus, email]
    );

    if (result.rows.length === 0) {
      console.log(`❌ User not found with email: ${email}`);
      process.exit(1);
    }

    const user = result.rows[0];
    console.log('✅ Subscription updated successfully!');
    console.log('User ID:', user.id);
    console.log('Email:', user.email);
    console.log('Name:', user.name);
    console.log('Subscription Tier:', user.subscription_tier, '(Ultra)');
    console.log('Subscription Status:', user.subscription_status);

    // Also create a subscription record
    await pool.query(
      `INSERT INTO subscriptions (user_id, plan, status, created_at, updated_at)
       VALUES ($1, 'ultra', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT DO NOTHING`,
      [user.id]
    );

    console.log('✅ Subscription record created!');

  } catch (error) {
    console.error('❌ Error updating subscription:', error.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

updateSubscription();
