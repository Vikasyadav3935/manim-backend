# Dashboard Authentication Setup

## What Changed

Your dashboard is now protected with email/password authentication!

### Features Added:

1. **Login Page** at `/dashboard/login`
2. **Protected Dashboard** at `/dashboard` (requires login)
3. **Session Management** (24-hour auto-expire)
4. **Logout Button** on dashboard
5. **Content Reports Table** - displays all content reports from users
6. **Updated Stats Card** - shows total content reports count

---

## How to Use

### 1. Set Admin Credentials

Add these to your `.env` file on EC2:

```bash
ADMIN_EMAIL=your-email@example.com
ADMIN_PASSWORD=your-secure-password
```

**Default credentials (if not set):**
- Email: `admin@manim.com`
- Password: `admin123`

⚠️ **IMPORTANT:** Change these defaults in production!

### 2. Access Dashboard

1. Go to: `https://manim.speech-to-resume.com/dashboard/login`
2. Enter your email and password
3. Click "Login"
4. You'll be redirected to the authenticated dashboard

### 3. Dashboard Features

**Stats Overview:**
- Total Users
- Token Records
- Usage Records
- Subscriptions
- Content Reports (NEW!)

**Data Tables:**
1. Users
2. Subscriptions
3. Model Token Usage
4. Recent Usage (Last 100)
5. **Content Reports (NEW!)** - Shows:
   - Report ID
   - User ID
   - Content ID
   - Content Type (video/message/chat)
   - Reason (offensive, inappropriate, etc.)
   - Details
   - Status (Pending/Reviewed/Resolved)
   - Reported At timestamp
   - Reviewed At timestamp

**Actions:**
- Refresh Data button
- Logout button (top right)

---

## Security Features

1. **Session-based authentication** - sessions stored in memory
2. **Auto-expire** - sessions expire after 24 hours
3. **Protected endpoints** - all dashboard API endpoints require valid session
4. **Automatic redirect** - unauthenticated users redirected to login

---

## API Endpoints

### Login
```bash
POST /api/dashboard/login
Content-Type: application/json

{
  "email": "admin@manim.com",
  "password": "admin123"
}

Response:
{
  "sessionId": "abc123...",
  "success": true
}
```

### Logout
```bash
POST /api/dashboard/logout
X-Session-Id: abc123...

Response:
{
  "success": true
}
```

### Get Dashboard Data (Protected)
```bash
GET /api/dashboard/data
X-Session-Id: abc123...

Response:
{
  "users": [...],
  "usage": [...],
  "subscriptions": [...],
  "modelUsage": [...],
  "contentReports": [...]  // NEW!
}
```

---

## Deployment

### Update EC2 Environment Variables

```bash
# SSH into EC2
ssh -i /Users/vikasyadav/manimotion.pem ubuntu@47.129.34.212

# Edit .env file
cd /home/ubuntu/manim-backend
nano .env

# Add these lines:
ADMIN_EMAIL=your-email@example.com
ADMIN_PASSWORD=your-secure-password

# Save and exit (Ctrl+X, then Y, then Enter)

# Restart PM2
pm2 restart manim-backend
```

### Deploy with Script

```bash
cd /Users/vikasyadav/Desktop/personal/manim-backend

# Deploy authentication changes
./deploy.sh "Add dashboard authentication and content reports"
```

---

## Testing

### Test Login
1. Visit: `https://manim.speech-to-resume.com/dashboard/login`
2. Try with wrong password - should show error
3. Login with correct credentials - should redirect to dashboard

### Test Protected Access
1. Open new incognito window
2. Visit: `https://manim.speech-to-resume.com/dashboard`
3. Should redirect to login page (not accessible without auth)

### Test Content Reports
1. Login to dashboard
2. Scroll to "Content Reports" section
3. Should see all reports from users
4. Status badges should be colored:
   - **Pending**: Orange
   - **Reviewed**: Blue
   - **Resolved**: Green

### Test Logout
1. Click "Logout" button in top right
2. Should redirect to login page
3. Trying to access `/dashboard` should redirect to login

---

## Content Reports Table Schema

The dashboard now displays data from the `content_reports` table:

```sql
CREATE TABLE content_reports (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  content_id VARCHAR(255),
  content_type VARCHAR(50) NOT NULL,  -- 'video', 'message', 'chat'
  reason VARCHAR(50) NOT NULL,        -- 'offensive', 'inappropriate', etc.
  details TEXT,
  status VARCHAR(20) DEFAULT 'pending', -- 'pending', 'reviewed', 'resolved'
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMP,
  reviewed_by VARCHAR(255)
);
```

---

## Production Best Practices

### 1. Use Strong Password
```bash
# Generate a strong password
openssl rand -base64 32
```

### 2. Use Environment Variables
Never hardcode credentials in code - always use `.env`

### 3. HTTPS Only
Your domain already has SSL, so all login traffic is encrypted ✅

### 4. Session Security
- Sessions auto-expire after 24 hours
- Sessions stored in memory (cleared on server restart)
- For production at scale, consider Redis for session storage

### 5. Monitor Access
Check PM2 logs for login attempts:
```bash
ssh -i /Users/vikasyadav/manimotion.pem ubuntu@47.129.34.212
pm2 logs manim-backend | grep "dashboard"
```

---

## Troubleshooting

### Issue: Can't login with default credentials

**Solution:** Check if environment variables are set on EC2:
```bash
ssh -i /Users/vikasyadav/manimotion.pem ubuntu@47.129.34.212
cd /home/ubuntu/manim-backend
cat .env | grep ADMIN
```

### Issue: Session expired immediately

**Solution:** Clear browser localStorage and login again:
- Open DevTools (F12)
- Go to Application → Local Storage
- Delete `dashboardSessionId`
- Refresh and login

### Issue: "Unauthorized" error

**Solution:** Session may have expired. Logout and login again.

### Issue: Content Reports table shows "No data available"

**Possible reasons:**
1. No users have reported content yet
2. Table doesn't exist - report a message from the mobile app first
3. Database connection issue - check PM2 logs

---

## Next Steps

1. ✅ Deploy authentication changes
2. ✅ Update .env with your admin credentials
3. ✅ Test login at `/dashboard/login`
4. ✅ View content reports
5. Build and test mobile app with report feature
6. Submit to Google Play with content reporting compliance

---

## Files Modified

- `src/routes/dashboard.js` - Added authentication middleware, login/logout endpoints, content_reports table
- `.env.example` - Added ADMIN_EMAIL and ADMIN_PASSWORD

## Routes Added

- `GET /dashboard/login` - Login page
- `POST /api/dashboard/login` - Login endpoint
- `POST /api/dashboard/logout` - Logout endpoint
- `GET /dashboard` - Now requires authentication
- `GET /api/dashboard/data` - Now requires authentication

---

## Quick Start

```bash
# Deploy
cd /Users/vikasyadav/Desktop/personal/manim-backend
./deploy.sh "Add dashboard authentication"

# Set credentials on EC2
ssh -i /Users/vikasyadav/manimotion.pem ubuntu@47.129.34.212
echo 'ADMIN_EMAIL=your-email@example.com' >> /home/ubuntu/manim-backend/.env
echo 'ADMIN_PASSWORD=your-password' >> /home/ubuntu/manim-backend/.env
pm2 restart manim-backend

# Access dashboard
# Visit: https://manim.speech-to-resume.com/dashboard/login
```

🎉 Your dashboard is now secure!
