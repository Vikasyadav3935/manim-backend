const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { normalizeTier } = require('../config/plans');

// Simple authentication middleware
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@manim.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

// Session store (in-memory for simplicity - use Redis in production)
const sessions = new Map();

// Authentication middleware for API endpoints
const requireAuth = (req, res, next) => {
  const sessionId = req.headers['x-session-id'] || req.query.sessionId;

  if (!sessionId || !sessions.has(sessionId)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  next();
};

// Authentication middleware for HTML pages (redirects to login)
const requireAuthPage = (req, res, next) => {
  const sessionId = req.query.sessionId;

  if (!sessionId || !sessions.has(sessionId)) {
    return res.redirect('/dashboard/login');
  }

  next();
};

// Login endpoint
router.post('/api/dashboard/login', (req, res) => {
  const { email, password } = req.body;

  if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
    const sessionId = Math.random().toString(36).substring(2) + Date.now().toString(36);
    sessions.set(sessionId, { email, loginTime: Date.now() });

    // Auto-expire session after 24 hours
    setTimeout(() => sessions.delete(sessionId), 24 * 60 * 60 * 1000);

    res.json({ sessionId, success: true });
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

// Logout endpoint
router.post('/api/dashboard/logout', (req, res) => {
  const sessionId = req.headers['x-session-id'] || req.body.sessionId;
  if (sessionId) {
    sessions.delete(sessionId);
  }
  res.json({ success: true });
});

// Get all database data for dashboard (now protected)
router.get('/api/dashboard/data', requireAuth, async (req, res) => {
  try {
    // Fetch data from all tables including content_reports
    const [users, usage, subscriptions, modelUsage, contentReports] = await Promise.all([
      pool.query('SELECT * FROM users ORDER BY created_at DESC'),
      pool.query('SELECT * FROM usage ORDER BY created_at DESC LIMIT 100'),
      pool.query('SELECT * FROM subscriptions ORDER BY created_at DESC'),
      pool.query('SELECT * FROM model_usage ORDER BY created_at DESC LIMIT 200'),
      pool.query('SELECT * FROM content_reports ORDER BY created_at DESC').catch(() => ({ rows: [] }))
    ]);

    res.json({
      users: users.rows,
      usage: usage.rows,
      subscriptions: mergeSubscriptions(subscriptions.rows, users.rows),
      modelUsage: modelUsage.rows,
      contentReports: contentReports.rows
    });
  } catch (error) {
    console.error('Error fetching dashboard data:', error);
    res.status(500).json({ error: 'Failed to fetch data' });
  }
});

const mergeSubscriptions = (subscriptionRows, userRows) => {
  const usersById = new Map(userRows.map(user => [user.id, user]));

  const normalizedSubscriptions = subscriptionRows.map(sub => {
    const user = usersById.get(sub.user_id);
    return {
      ...sub,
      email: user?.email || null,
      subscription_tier: user?.subscription_tier || sub.plan,
      source: 'record'
    };
  });

  const hasSubscription = new Set(
    normalizedSubscriptions.map(sub => sub.user_id)
  );

  const derivedSubscriptions = userRows
    .filter(user => {
      const tier = normalizeTier(user.subscription_tier);
      return !hasSubscription.has(user.id) && tier !== 'free';
    })
    .map(user => ({
      id: `user-${user.id}`,
      user_id: user.id,
      email: user.email,
      plan: user.subscription_tier,
      status: user.subscription_status || 'active',
      stripe_subscription_id: user.stripe_subscription_id || null,
      created_at: user.created_at,
      updated_at: user.updated_at,
      subscription_tier: user.subscription_tier,
      source: 'derived'
    }));

  return [...normalizedSubscriptions, ...derivedSubscriptions].sort((a, b) => {
    const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
    return bTime - aTime;
  });
};

// Serve the login page
router.get('/dashboard/login', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Dashboard Login</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            display: flex;
            justify-content: center;
            align-items: center;
        }

        .login-container {
            background: white;
            padding: 40px;
            border-radius: 10px;
            box-shadow: 0 10px 25px rgba(0,0,0,0.2);
            width: 100%;
            max-width: 400px;
        }

        h1 {
            color: #667eea;
            text-align: center;
            margin-bottom: 30px;
        }

        .form-group {
            margin-bottom: 20px;
        }

        label {
            display: block;
            color: #333;
            margin-bottom: 8px;
            font-weight: 500;
        }

        input {
            width: 100%;
            padding: 12px;
            border: 2px solid #ddd;
            border-radius: 5px;
            font-size: 16px;
            transition: border-color 0.3s;
        }

        input:focus {
            outline: none;
            border-color: #667eea;
        }

        button {
            width: 100%;
            padding: 12px;
            background: #667eea;
            color: white;
            border: none;
            border-radius: 5px;
            font-size: 16px;
            font-weight: bold;
            cursor: pointer;
            transition: background 0.3s;
        }

        button:hover {
            background: #5568d3;
        }

        .error {
            background: #ff4444;
            color: white;
            padding: 12px;
            border-radius: 5px;
            margin-bottom: 20px;
            text-align: center;
            display: none;
        }

        .error.show {
            display: block;
        }
    </style>
</head>
<body>
    <div class="login-container">
        <h1>Dashboard Login</h1>
        <div class="error" id="error"></div>
        <form id="loginForm">
            <div class="form-group">
                <label for="email">Email</label>
                <input type="email" id="email" name="email" required autocomplete="username">
            </div>
            <div class="form-group">
                <label for="password">Password</label>
                <input type="password" id="password" name="password" required autocomplete="current-password">
            </div>
            <button type="submit">Login</button>
        </form>
    </div>

    <script>
        document.getElementById('loginForm').addEventListener('submit', async (e) => {
            e.preventDefault();

            const email = document.getElementById('email').value;
            const password = document.getElementById('password').value;
            const errorDiv = document.getElementById('error');

            try {
                const response = await fetch('/api/dashboard/login', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ email, password })
                });

                const data = await response.json();

                if (response.ok && data.sessionId) {
                    localStorage.setItem('dashboardSessionId', data.sessionId);
                    window.location.href = '/dashboard?sessionId=' + data.sessionId;
                } else {
                    errorDiv.textContent = data.error || 'Invalid credentials';
                    errorDiv.classList.add('show');
                }
            } catch (error) {
                errorDiv.textContent = 'Login failed. Please try again.';
                errorDiv.classList.add('show');
            }
        });
    </script>
</body>
</html>
  `);
});

// Serve the dashboard HTML page
router.get('/dashboard', requireAuthPage, (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Database Dashboard</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            padding: 20px;
        }

        .container {
            max-width: 1400px;
            margin: 0 auto;
        }

        h1 {
            color: white;
            text-align: center;
            margin-bottom: 30px;
            font-size: 2.5em;
            text-shadow: 2px 2px 4px rgba(0,0,0,0.2);
        }

        .stats {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
            gap: 20px;
            margin-bottom: 30px;
        }

        .stat-card {
            background: white;
            padding: 20px;
            border-radius: 10px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
            text-align: center;
        }

        .stat-number {
            font-size: 3em;
            font-weight: bold;
            color: #667eea;
        }

        .stat-label {
            color: #666;
            margin-top: 10px;
            font-size: 1.1em;
        }

        .section {
            background: white;
            padding: 25px;
            border-radius: 10px;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
            margin-bottom: 20px;
        }

        .section h2 {
            color: #333;
            margin-bottom: 20px;
            padding-bottom: 10px;
            border-bottom: 2px solid #667eea;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            overflow-x: auto;
            display: block;
        }

        thead {
            background: #667eea;
            color: white;
        }

        th, td {
            padding: 12px;
            text-align: left;
            border-bottom: 1px solid #ddd;
        }

        tbody tr:hover {
            background-color: #f5f5f5;
        }

        .loading {
            text-align: center;
            padding: 40px;
            color: white;
            font-size: 1.5em;
        }

        .error {
            background: #ff4444;
            color: white;
            padding: 20px;
            border-radius: 10px;
            margin: 20px 0;
            text-align: center;
        }

        .refresh-btn {
            background: #667eea;
            color: white;
            border: none;
            padding: 12px 30px;
            border-radius: 5px;
            cursor: pointer;
            font-size: 1em;
            margin-bottom: 20px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.2);
            transition: all 0.3s ease;
        }

        .refresh-btn:hover {
            background: #5568d3;
            transform: translateY(-2px);
            box-shadow: 0 4px 8px rgba(0,0,0,0.3);
        }

        .badge {
            display: inline-block;
            padding: 4px 8px;
            border-radius: 4px;
            font-size: 0.85em;
            font-weight: bold;
        }

        .badge-active {
            background: #4caf50;
            color: white;
        }

        .badge-inactive {
            background: #f44336;
            color: white;
        }

        .badge-pro {
            background: #ff9800;
            color: white;
        }

        .badge-ultra {
            background: #9c27b0;
            color: white;
        }

        .badge-free {
            background: #2196f3;
            color: white;
        }

        .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 30px;
        }

        .logout-btn {
            background: #f44336;
            color: white;
            border: none;
            padding: 10px 20px;
            border-radius: 5px;
            cursor: pointer;
            font-size: 0.9em;
            box-shadow: 0 2px 4px rgba(0,0,0,0.2);
            transition: all 0.3s ease;
        }

        .logout-btn:hover {
            background: #d32f2f;
        }

        .badge-pending {
            background: #ff9800;
            color: white;
        }

        .badge-reviewed {
            background: #2196f3;
            color: white;
        }

        .badge-resolved {
            background: #4caf50;
            color: white;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>Database Dashboard</h1>
            <button class="logout-btn" onclick="logout()">Logout</button>
        </div>

        <button class="refresh-btn" onclick="loadData()">Refresh Data</button>

        <div class="stats" id="stats">
            <div class="stat-card">
                <div class="stat-number" id="totalUsers">0</div>
                <div class="stat-label">Total Users</div>
            </div>
            <div class="stat-card">
                <div class="stat-number" id="totalModelUsage">0</div>
                <div class="stat-label">Token Records</div>
            </div>
            <div class="stat-card">
                <div class="stat-number" id="totalUsage">0</div>
                <div class="stat-label">Usage Records</div>
            </div>
            <div class="stat-card">
                <div class="stat-number" id="totalSubscriptions">0</div>
                <div class="stat-label">Subscriptions</div>
            </div>
            <div class="stat-card">
                <div class="stat-number" id="totalReports">0</div>
                <div class="stat-label">Content Reports</div>
            </div>
        </div>

        <div class="section">
            <h2>Users</h2>
            <div id="usersTable"></div>
        </div>

        <div class="section">
            <h2>Subscriptions</h2>
            <div id="subscriptionsTable"></div>
        </div>

        <div class="section">
            <h2>Model Token Usage</h2>
            <div id="modelUsageTable"></div>
        </div>

        <div class="section">
            <h2>Recent Usage (Last 100)</h2>
            <div id="usageTable"></div>
        </div>

        <div class="section">
            <h2>Content Reports</h2>
            <div id="contentReportsTable"></div>
        </div>
    </div>

    <script>
        // Check authentication on load
        const urlParams = new URLSearchParams(window.location.search);
        let sessionId = urlParams.get('sessionId') || localStorage.getItem('dashboardSessionId');

        if (!sessionId) {
            window.location.href = '/dashboard/login';
        } else {
            // Store in localStorage for API calls
            localStorage.setItem('dashboardSessionId', sessionId);
        }

        function logout() {
            fetch('/api/dashboard/logout', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Session-Id': sessionId
                },
                body: JSON.stringify({ sessionId })
            }).finally(() => {
                localStorage.removeItem('dashboardSessionId');
                window.location.href = '/dashboard/login';
            });
        }

        function formatDate(dateString) {
            if (!dateString) return 'N/A';
            const date = new Date(dateString);
            return date.toLocaleString();
        }

        function createTable(data, columns) {
            if (!data || data.length === 0) {
                return '<p style="color: #999; text-align: center; padding: 20px;">No data available</p>';
            }

            let html = '<table><thead><tr>';
            columns.forEach(col => {
                html += \`<th>\${col.label}</th>\`;
            });
            html += '</tr></thead><tbody>';

            data.forEach(row => {
                html += '<tr>';
                columns.forEach(col => {
                    let value = row[col.key];

                    if (col.format === 'date') {
                        value = formatDate(value);
                    } else if (col.format === 'boolean') {
                        value = value ?
                            '<span class="badge badge-active">Active</span>' :
                            '<span class="badge badge-inactive">Inactive</span>';
                    } else if (col.format === 'plan') {
                        if (value === 'pro') {
                            value = '<span class="badge badge-pro">PRO</span>';
                        } else if (value === 'ultra') {
                            value = '<span class="badge badge-ultra">ULTRA</span>';
                        } else {
                            value = '<span class="badge badge-free">FREE</span>';
                        }
                    } else if (col.format === 'status') {
                        if (value === 'pending') {
                            value = '<span class="badge badge-pending">Pending</span>';
                        } else if (value === 'reviewed') {
                            value = '<span class="badge badge-reviewed">Reviewed</span>';
                        } else if (value === 'resolved') {
                            value = '<span class="badge badge-resolved">Resolved</span>';
                        } else {
                            value = value || 'N/A';
                        }
                    } else if (col.format === 'truncate') {
                        value = value ? value.substring(0, 50) + '...' : 'N/A';
                    } else if (value === null || value === undefined) {
                        value = 'N/A';
                    }

                    html += \`<td>\${value}</td>\`;
                });
                html += '</tr>';
            });

            html += '</tbody></table>';
            return html;
        }

        async function loadData() {
            try {
                const response = await fetch('/api/dashboard/data', {
                    headers: {
                        'X-Session-Id': sessionId
                    }
                });

                if (response.status === 401) {
                    localStorage.removeItem('dashboardSessionId');
                    window.location.href = '/dashboard/login';
                    return;
                }

                if (!response.ok) throw new Error('Failed to fetch data');

                const data = await response.json();
                const users = data.users || [];
                const modelUsage = data.modelUsage || [];
                const usage = data.usage || [];
                const subscriptions = data.subscriptions || [];
                const contentReports = data.contentReports || [];

                // Update stats
                document.getElementById('totalUsers').textContent = users.length;
                document.getElementById('totalModelUsage').textContent = modelUsage.length;
                document.getElementById('totalUsage').textContent = usage.length;
                document.getElementById('totalSubscriptions').textContent = subscriptions.length;
                document.getElementById('totalReports').textContent = contentReports.length;

                // Users table
                document.getElementById('usersTable').innerHTML = createTable(users, [
                    { key: 'id', label: 'ID' },
                    { key: 'email', label: 'Email' },
                    { key: 'name', label: 'Name' },
                    { key: 'subscription_tier', label: 'Subscription', format: 'plan' },
                    { key: 'subscription_status', label: 'Status' },
                    { key: 'created_at', label: 'Created At', format: 'date' }
                ]);

                // Subscriptions table
                document.getElementById('subscriptionsTable').innerHTML = createTable(subscriptions, [
                    { key: 'id', label: 'ID' },
                    { key: 'user_id', label: 'User ID' },
                    { key: 'email', label: 'Email' },
                    { key: 'plan', label: 'Plan', format: 'plan' },
                    { key: 'status', label: 'Status' },
                    { key: 'source', label: 'Source' },
                    { key: 'stripe_subscription_id', label: 'Stripe Sub ID', format: 'truncate' },
                    { key: 'created_at', label: 'Created', format: 'date' },
                    { key: 'updated_at', label: 'Updated', format: 'date' }
                ]);

                // Model usage table
                document.getElementById('modelUsageTable').innerHTML = createTable(modelUsage, [
                    { key: 'id', label: 'ID' },
                    { key: 'user_id', label: 'User ID' },
                    { key: 'session_id', label: 'Session', format: 'truncate' },
                    { key: 'model', label: 'Model' },
                    { key: 'prompt_tokens', label: 'Prompt Tokens' },
                    { key: 'completion_tokens', label: 'Completion Tokens' },
                    { key: 'total_tokens', label: 'Total Tokens' },
                    { key: 'created_at', label: 'Created At', format: 'date' }
                ]);

                // Usage table
                document.getElementById('usageTable').innerHTML = createTable(usage, [
                    { key: 'id', label: 'ID' },
                    { key: 'user_id', label: 'User ID' },
                    { key: 'session_id', label: 'Session', format: 'truncate' },
                    { key: 'prompt', label: 'Prompt', format: 'truncate' },
                    { key: 'status', label: 'Status' },
                    { key: 'quality', label: 'Quality' },
                    { key: 'created_at', label: 'Created At', format: 'date' }
                ]);

                // Content Reports table
                document.getElementById('contentReportsTable').innerHTML = createTable(contentReports, [
                    { key: 'id', label: 'ID' },
                    { key: 'user_id', label: 'User ID' },
                    { key: 'content_id', label: 'Content ID', format: 'truncate' },
                    { key: 'content_type', label: 'Type' },
                    { key: 'reason', label: 'Reason' },
                    { key: 'details', label: 'Details', format: 'truncate' },
                    { key: 'status', label: 'Status', format: 'status' },
                    { key: 'created_at', label: 'Reported At', format: 'date' },
                    { key: 'reviewed_at', label: 'Reviewed At', format: 'date' }
                ]);

            } catch (error) {
                console.error('Error loading data:', error);
                document.querySelector('.container').insertAdjacentHTML('afterbegin',
                    '<div class="error">Error loading data. Please try again.</div>');
            }
        }

        // Load data on page load
        loadData();
    </script>
</body>
</html>
  `);
});

module.exports = router;
