const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { normalizeTier } = require('../config/plans');

// Get all database data for dashboard
router.get('/api/dashboard/data', async (req, res) => {
  try {
    // Fetch data from all tables
    const [users, usage, subscriptions, modelUsage] = await Promise.all([
      pool.query('SELECT * FROM users ORDER BY created_at DESC'),
      pool.query('SELECT * FROM usage ORDER BY created_at DESC LIMIT 100'),
      pool.query('SELECT * FROM subscriptions ORDER BY created_at DESC'),
      pool.query('SELECT * FROM model_usage ORDER BY created_at DESC LIMIT 200')
    ]);

    res.json({
      users: users.rows,
      usage: usage.rows,
      subscriptions: mergeSubscriptions(subscriptions.rows, users.rows),
      modelUsage: modelUsage.rows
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

// Serve the dashboard HTML page
router.get('/dashboard', (req, res) => {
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
    </style>
</head>
<body>
    <div class="container">
        <h1>Database Dashboard</h1>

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
    </div>

    <script>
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
                const response = await fetch('/api/dashboard/data');
                if (!response.ok) throw new Error('Failed to fetch data');

                const data = await response.json();
                const users = data.users || [];
                const modelUsage = data.modelUsage || [];
                const usage = data.usage || [];
                const subscriptions = data.subscriptions || [];

                // Update stats
                document.getElementById('totalUsers').textContent = users.length;
                document.getElementById('totalModelUsage').textContent = modelUsage.length;
                document.getElementById('totalUsage').textContent = usage.length;
                document.getElementById('totalSubscriptions').textContent = subscriptions.length;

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
