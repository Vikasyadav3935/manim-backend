const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const crypto = require('crypto');
const pool = require('../config/database');
const admin = require('../config/firebase');
const { getUserPlanContext } = require('../services/subscriptionService');
const auth = require('../middleware/auth');

const router = express.Router();
const GOOGLE_TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

const buildAuthResponse = (user, token) => ({
  user: {
    id: user.id,
    email: user.email,
    name: user.name,
    subscription_tier: user.subscription_tier,
    avatar_url: user.avatar_url,
  },
  token,
});

const DELETE_REASONS = new Set([
  'not_useful',
  'too_expensive',
  'technical_issues',
  'privacy_concerns',
  'switching_service',
  'other',
]);

const reactivateUser = async (userId) => {
  const result = await pool.query(
    `UPDATE users
     SET deleted_at = NULL,
         deletion_reason = NULL,
         deletion_details = NULL,
         deletion_scheduled_at = NULL,
         reactivated_at = NOW(),
         updated_at = NOW()
     WHERE id = $1
     RETURNING id, email, name, subscription_tier, avatar_url`,
    [userId]
  );
  return result.rows[0];
};

const issueJwt = (user) =>
  jwt.sign(
    { userId: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );

const ensureDefaultApiKey = async (userId) => {
  const existing = await pool.query(
    'SELECT id FROM api_keys WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1',
    [userId]
  );

  if (existing.rows.length === 0) {
    const key = 'sk_' + crypto.randomBytes(32).toString('hex');
    await pool.query(
      'INSERT INTO api_keys (user_id, key, name) VALUES ($1, $2, $3)',
      [userId, key, 'Default Key']
    );
    return key;
  }

  const keyResult = await pool.query(
    'SELECT key FROM api_keys WHERE id = $1',
    [existing.rows[0].id]
  );

  return keyResult.rows[0]?.key;
};

// Register
router.post('/register', async (req, res) => {
  try {
    const { email, password, name } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    // Check if user exists
    const userExists = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (userExists.rows.length > 0) {
      return res.status(400).json({ error: 'User already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const result = await pool.query(
      `INSERT INTO users (email, password, name)
       VALUES ($1, $2, $3)
       RETURNING id, email, name, subscription_tier, avatar_url`,
      [email, hashedPassword, name]
    );

    const user = result.rows[0];

    const apiKey = await ensureDefaultApiKey(user.id);
    const token = issueJwt(user);

    res.status(201).json({
      ...buildAuthResponse(user, token),
      apiKey,
      message: 'Registration successful'
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Server error during registration' });
  }
});

// Login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    // Find user
    const result = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }

    let user = result.rows[0];

    // Check password
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(400).json({ error: 'Invalid credentials' });
    }

    if (user.deleted_at) {
      const reactivated = await reactivateUser(user.id);
      if (reactivated) {
        user = reactivated;
      }
    }

    const token = issueJwt(user);

    res.json(buildAuthResponse(user, token));
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error during login' });
  }
});

// Get current user
router.get('/me', async (req, res) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Ensure subscription state is up to date (auto-expire if past expiry date).
    await getUserPlanContext(decoded.userId);

    const result = await pool.query(
      'SELECT id, email, name, subscription_tier, subscription_status, avatar_url FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: result.rows[0] });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Soft delete account (deactivate + schedule deletion)
router.post('/delete', auth, async (req, res) => {
  try {
    const { reason, details } = req.body || {};
    const userId = req.user.userId;

    if (!reason || !DELETE_REASONS.has(reason)) {
      return res.status(400).json({ error: 'Valid deletion reason is required' });
    }

    const normalizedDetails =
      typeof details === 'string' && details.trim().length > 0 ? details.trim() : null;

    const result = await pool.query(
      `UPDATE users
       SET deleted_at = NOW(),
           deletion_reason = $2,
           deletion_details = $3,
           deletion_scheduled_at = NOW() + INTERVAL '30 days',
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, email, deleted_at, deletion_scheduled_at`,
      [userId, reason, normalizedDetails]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      success: true,
      deletedAt: result.rows[0].deleted_at,
      scheduledFor: result.rows[0].deletion_scheduled_at,
    });
  } catch (error) {
    console.error('Delete account error:', error);
    res.status(500).json({ error: 'Server error during account deletion' });
  }
});

// Firebase Google OAuth sign-in
router.post('/oauth/google', async (req, res) => {
  try {
    console.log('=== FIREBASE AUTH REQUEST ===');
    const { idToken } = req.body;

    if (!idToken) {
      console.error('✗ No idToken provided');
      return res.status(400).json({ error: 'idToken is required' });
    }

    console.log('✓ Firebase ID Token received (first 50 chars):', idToken.substring(0, 50) + '...');
    console.log('1. Verifying Firebase token...');

    // Verify Firebase ID token
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    console.log('✓ Firebase token verified');
    console.log('   User ID:', decodedToken.uid);
    console.log('   Email:', decodedToken.email);

    const email = decodedToken.email;
    const sub = decodedToken.uid;
    const name = decodedToken.name || decodedToken.email?.split('@')[0] || 'New User';
    const avatar = decodedToken.picture;

    let userResult = await pool.query(
      `SELECT id,
              email,
              name,
              subscription_tier,
              avatar_url,
              oauth_provider,
              oauth_sub,
              deleted_at,
              deletion_scheduled_at
       FROM users
       WHERE oauth_provider = $1 AND oauth_sub = $2`,
      ['google', sub]
    );

    if (userResult.rows.length === 0) {
      userResult = await pool.query(
        `SELECT id,
                email,
                name,
                subscription_tier,
                avatar_url,
                oauth_provider,
                oauth_sub,
                deleted_at,
                deletion_scheduled_at
         FROM users
         WHERE email = $1`,
        [email]
      );
    }

    let user;
    if (userResult.rows.length === 0) {
      const hashedPassword = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
      const insertResult = await pool.query(
        `INSERT INTO users (email, password, name, avatar_url, oauth_provider, oauth_sub)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, email, name, subscription_tier, avatar_url`,
        [email, hashedPassword, name, avatar, 'google', sub]
      );
      user = insertResult.rows[0];
      await ensureDefaultApiKey(user.id);
    } else {
      const shouldUpdateProfile =
        userResult.rows[0].name !== name || userResult.rows[0].avatar_url !== avatar;

      if (shouldUpdateProfile) {
        await pool.query(
          'UPDATE users SET name = $1, avatar_url = $2, updated_at = NOW(), oauth_provider = $3, oauth_sub = $4 WHERE id = $5',
          [name, avatar, 'google', sub, userResult.rows[0].id]
        );
      }

      const refreshed = await pool.query(
        `SELECT id,
                email,
                name,
                subscription_tier,
                avatar_url,
                deleted_at,
                deletion_scheduled_at
         FROM users
         WHERE id = $1`,
        [userResult.rows[0].id]
      );
      user = refreshed.rows[0];
    }

    if (user.deleted_at) {
      const reactivated = await reactivateUser(user.id);
      if (reactivated) {
        user = reactivated;
      }
    }

    const token = issueJwt(user);

    console.log('✓ User authenticated:', user.email);
    console.log('✓ JWT issued');
    console.log('============================');

    res.json(buildAuthResponse(user, token));
  } catch (error) {
    console.error('=== FIREBASE AUTH ERROR ===');
    console.error('Error name:', error.name);
    console.error('Error message:', error.message);
    console.error('Error code:', error.code);
    console.error('Full error:', error);
    console.error('============================');

    if (error.code === 'auth/id-token-expired') {
      return res.status(401).json({ error: 'Token expired', details: error.message });
    }
    if (error.code === 'auth/argument-error') {
      return res.status(400).json({ error: 'Invalid token format', details: error.message });
    }

    res.status(500).json({ error: 'Firebase authentication failed', details: error.message });
  }
});

module.exports = router;
