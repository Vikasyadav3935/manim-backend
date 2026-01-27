const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();
const pool = require('./config/database');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const apikeyRoutes = require('./routes/apikeys');
const videoRoutes = require('./routes/videos');
const chatRoutes = require('./routes/chats');
const planRoutes = require('./routes/plans');
const dashboardRoutes = require('./routes/dashboard');
const reportRoutes = require('./routes/reports');

const app = express();
app.disable('x-powered-by');

if (process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

const normalizePublicPath = (value) => {
  if (!value) return '/media';
  const trimmed = value.startsWith('/') ? value : `/${value}`;
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
};

// Basic request hardening: quickly drop common scanner/probing paths
const BLOCKED_PATHS = [
  /\.git/i,
  /\.env/i,
  /info\.php/i,
  /server-status/i,
  /\/config(\.|\/|$)/i,
  /\/wp-/i,
  /\/magento/i,
  /\/cfide/i,
  /\/dana-/i,
  /\/owa\//i,
  /\/phpmyadmin/i,
];

app.use((req, res, next) => {
  const path = req.path.toLowerCase();
  if (BLOCKED_PATHS.some(pattern => pattern.test(path))) {
    return res.status(404).json({ error: 'Not Found' });
  }
  next();
});

const ensureSchema = async () => {
  if (process.env.SKIP_SCHEMA_INIT === 'true') {
    console.log('Skipping schema initialization');
    return;
  }

  try {
    console.log('Ensuring database schema exists...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password TEXT,
        name TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS avatar_url TEXT,
        ADD COLUMN IF NOT EXISTS subscription_tier TEXT DEFAULT 'free',
        ADD COLUMN IF NOT EXISTS subscription_status TEXT DEFAULT 'active',
        ADD COLUMN IF NOT EXISTS subscription_started_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS subscription_cancelled_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS subscription_product_id TEXT,
        ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT,
        ADD COLUMN IF NOT EXISTS oauth_provider TEXT,
        ADD COLUMN IF NOT EXISTS oauth_sub TEXT,
        ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS deletion_reason TEXT,
        ADD COLUMN IF NOT EXISTS deletion_details TEXT,
        ADD COLUMN IF NOT EXISTS deletion_scheduled_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS reactivated_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

      CREATE TABLE IF NOT EXISTS api_keys (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        key TEXT UNIQUE NOT NULL,
        name TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        last_used TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(user_id);
      CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys(key);

      CREATE TABLE IF NOT EXISTS usage (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        session_id TEXT,
        prompt TEXT,
        video_url TEXT,
        s3_key TEXT,
        quality TEXT,
        generated_code TEXT,
        status TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_usage_user_id_created_at ON usage(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_usage_user_id ON usage(user_id);
      ALTER TABLE usage
        ADD COLUMN IF NOT EXISTS session_id TEXT,
        ADD COLUMN IF NOT EXISTS prompt TEXT,
        ADD COLUMN IF NOT EXISTS video_url TEXT,
        ADD COLUMN IF NOT EXISTS s3_key TEXT,
        ADD COLUMN IF NOT EXISTS quality TEXT,
        ADD COLUMN IF NOT EXISTS generated_code TEXT,
        ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'completed';

      CREATE TABLE IF NOT EXISTS model_usage (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        session_id TEXT,
        model TEXT,
        prompt_tokens INTEGER,
        completion_tokens INTEGER,
        total_tokens INTEGER,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_model_usage_user_id_created_at ON model_usage(user_id, created_at);

      CREATE TABLE IF NOT EXISTS chat_sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        session_id TEXT UNIQUE NOT NULL,
        title TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        last_activity TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_id ON chat_sessions(user_id);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id SERIAL PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES chat_sessions(session_id) ON DELETE CASCADE,
        role TEXT,
        content TEXT,
        prompt TEXT,
        generated_code TEXT,
        video_url TEXT,
        s3_key TEXT,
        quality TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_chat_messages_session_id ON chat_messages(session_id);

      CREATE TABLE IF NOT EXISTS subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        plan TEXT,
        status TEXT,
        stripe_subscription_id TEXT,
        product_id TEXT,
        purchase_token TEXT,
        order_id TEXT,
        start_at TIMESTAMPTZ,
        expires_at TIMESTAMPTZ,
        canceled_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE subscriptions
        ADD COLUMN IF NOT EXISTS plan TEXT,
        ADD COLUMN IF NOT EXISTS status TEXT,
        ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT,
        ADD COLUMN IF NOT EXISTS product_id TEXT,
        ADD COLUMN IF NOT EXISTS purchase_token TEXT,
        ADD COLUMN IF NOT EXISTS order_id TEXT,
        ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS canceled_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
      CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON subscriptions(user_id);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_purchase_token ON subscriptions(purchase_token);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_order_id ON subscriptions(order_id);
      ALTER TABLE chat_sessions
        ADD COLUMN IF NOT EXISTS last_activity TIMESTAMPTZ DEFAULT NOW();

      ALTER TABLE chat_messages
        ADD COLUMN IF NOT EXISTS prompt TEXT,
        ADD COLUMN IF NOT EXISTS generated_code TEXT,
        ADD COLUMN IF NOT EXISTS video_url TEXT,
        ADD COLUMN IF NOT EXISTS s3_key TEXT,
        ADD COLUMN IF NOT EXISTS quality TEXT;
    `);
    console.log('✅ Database schema ensured');
  } catch (err) {
    console.error('❌ Failed to ensure database schema:', err.message);
    if (process.env.NODE_ENV !== 'production') {
      console.error(err);
    }
    throw err;
  }
};

// Middleware
app.use(cors());
app.use(express.json());

const mediaDir = process.env.VIDEO_STORAGE_DIR
  ? path.resolve(process.env.VIDEO_STORAGE_DIR)
  : path.join(__dirname, '../storage/videos');
fs.mkdirSync(mediaDir, { recursive: true });
const mediaPath = normalizePublicPath(process.env.VIDEO_PUBLIC_PATH || '/media');
app.use(mediaPath, express.static(mediaDir));


// Request logging
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

// Serve static files (CSS, etc.) from public directory
app.use(express.static(path.join(__dirname, '../public')));

// Legal pages routes
app.get('/privacy', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/privacy.html'));
});

app.get('/terms', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/terms.html'));
});

app.get('/delete-account', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/delete-account.html'));
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/apikeys', apikeyRoutes);
app.use('/api/videos', videoRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api', planRoutes);
app.use('/api', reportRoutes);
app.use('/', dashboardRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: `Cannot ${req.method} ${req.path}`
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

const PORT = process.env.PORT || 3000;

const start = async () => {
  try {
    await ensureSchema();
  } catch (err) {
    console.error('Startup aborted due to schema init failure');
    process.exit(1);
  }

  app.listen(PORT, () => {
    console.log(`\n${'='.repeat(50)}`);
    console.log(`Manim SaaS Backend Server`);
    console.log(`${'='.repeat(50)}`);
    console.log(`Server running on port ${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`Health check: http://localhost:${PORT}/health`);
    console.log(`API Base URL: http://localhost:${PORT}/api`);
    console.log(`Dashboard: http://localhost:${PORT}/dashboard`);
    console.log(`${'='.repeat(50)}\n`);
  });
};

start();

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully...');
  process.exit(0);
});
