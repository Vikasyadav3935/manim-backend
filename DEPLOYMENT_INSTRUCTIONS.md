# 🚀 Deployment Instructions - Google Play Acknowledgement Fix

## ⚠️ CRITICAL: Service Account Permissions MUST Be Fixed First

**Before deploying**, you MUST grant the service account proper permissions in Google Play Console, or acknowledgements will continue to fail.

### Step 1: Fix Service Account Permissions (5 minutes)

1. Go to **Google Play Console**: https://play.google.com/console
2. Select your app: **Manim Motion** (`com.manim.mobile`)
3. Navigate to **Users and permissions** (left sidebar)
4. Find or invite: `playconsolebilling@manim-motion.iam.gserviceaccount.com`
5. Click **Edit** or **Invite new user**
6. Grant these permissions:
   - ✅ **View app information and download bulk reports**
   - ✅ **View financial data** ⭐ **CRITICAL - Required for acknowledgement**
   - ✅ **Manage orders and subscriptions**
   - ✅ **Reply to reviews**
7. Click **Save** or **Send invite**
8. **Wait 5-10 minutes** for permissions to propagate

### Step 2: Deploy Backend Fix

```bash
# Navigate to backend directory
cd /Users/vikasyadav/Desktop/personal/manim-backend

# Deploy with the fix
./deploy.sh "Fix Google Play purchase acknowledgement - add retry logic and proper error handling"
```

### Step 3: Deploy Frontend Fix

```bash
# Navigate to frontend directory
cd /Users/vikasyadav/Desktop/personal/manimmobilebare

# Build and deploy Android app
# (Follow your normal app deployment process)
```

### Step 4: Verify the Fix

After deployment, test with a real purchase:

```bash
# SSH to your EC2 server
ssh -i ~/manimotion.pem ubuntu@47.129.34.212

# Monitor logs in real-time
pm2 logs manim-backend --lines 0

# In another terminal, trigger a test purchase from your app
# Watch for these log messages:

# ✅ SUCCESS:
#    [GooglePlay] Subscription acknowledged: 6qlzwmzm (attempt 1/3)
#    [GooglePlay] confirm request {...}

# ❌ FAILURE (needs attention):
#    [GooglePlay] CRITICAL: Acknowledgement failed
#    - Check the "troubleshooting.hint" in the error message
#    - Most common: Missing "View financial data" permission (see Step 1)
```

## 🔧 What Was Fixed

### Backend Changes

1. **plans.js** - Critical error handling
   - Acknowledgement failures now return HTTP 500 error
   - Added detailed troubleshooting information
   - No longer silently ignores failures

2. **googlePlayService.js** - Retry logic
   - 3 automatic retry attempts with exponential backoff
   - Better error messages with specific hints (403 = permissions, 401 = credentials)
   - Handles "already acknowledged" gracefully

3. **.env** - Configuration fix
   - Fixed `NODE_ENV=prodution` → `NODE_ENV=production`

### Frontend Changes

1. **UpgradePlanScreen.tsx** - User messaging
   - Detects acknowledgement-specific errors
   - Shows "Action Required" alert with "Try Restore Now" button
   - Warns about 3-day auto-refund window

## 🆘 Fixing Existing Unacknowledged Purchases

If users are currently seeing "Developer hasn't acknowledged your purchase":

### Option 1: User-Initiated (Recommended)
1. User opens app
2. Goes to "Upgrade Plan" screen
3. Clicks **"Restore purchases"**
4. With the fix deployed, this should now work

### Option 2: Support-Initiated
If you need to manually acknowledge:
1. Get the purchase token from backend logs
2. Use the backend API:
   ```bash
   curl -X POST https://manim.speech-to-resume.com/api/plans/google-play/confirm \
     -H "Authorization: Bearer USER_JWT_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{
       "productId": "6qlzwmzm",
       "purchaseToken": "PURCHASE_TOKEN_HERE",
       "source": "manual_fix"
     }'
   ```

## 📊 Monitoring After Deployment

### Check Logs Regularly

```bash
# SSH to EC2
ssh -i ~/manimotion.pem ubuntu@47.129.34.212

# Check for successful acknowledgements
pm2 logs manim-backend | grep "Subscription acknowledged"

# Check for failures
pm2 logs manim-backend | grep "CRITICAL"

# Check overall Google Play activity
pm2 logs manim-backend | grep "GooglePlay"
```

### Key Metrics to Watch

1. **Acknowledgement Success Rate**
   - Should see: `[GooglePlay] Subscription acknowledged: ...`
   - Target: 100% success rate

2. **Error Patterns**
   - 403 errors = Missing permissions (fix Step 1)
   - 401 errors = Invalid credentials (check .env)
   - 500 errors = Google API issues (retries should handle)

3. **User Reports**
   - Monitor for continued "Developer hasn't acknowledged" errors
   - Should drop to zero after fix

## 🐛 Troubleshooting Common Issues

### Issue: Still seeing 403 errors

**Solution:** Service account permissions not granted or not propagated yet
1. Double-check Google Play Console → Users and permissions
2. Ensure "View financial data" is checked
3. Wait 10-15 minutes for propagation
4. Try a test purchase again

### Issue: 401 authentication errors

**Solution:** Invalid service account credentials
1. Check `.env` file:
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL=playconsolebilling@manim-motion.iam.gserviceaccount.com`
   - `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...`
2. Verify private key is complete and properly escaped
3. Restart backend: `pm2 restart manim-backend`

### Issue: Package name mismatch

**Solution:** Verify package name matches
1. Check `.env`: `ANDROID_PACKAGE_NAME=com.manim.mobile`
2. Check Google Play Console → App details
3. Must match exactly (case-sensitive)

### Issue: Google Play Developer API not enabled

**Solution:** Enable the API
1. Go to Google Cloud Console
2. Search for "Google Play Android Developer API"
3. Click **Enable**
4. Wait 5 minutes, then retry

## 📚 Documentation References

- [GOOGLE_PLAY_ACKNOWLEDGEMENT_FIX.md](./GOOGLE_PLAY_ACKNOWLEDGEMENT_FIX.md) - Detailed technical explanation
- [Official Google Play API Docs](https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptions/acknowledge)

## ✅ Deployment Checklist

- [ ] Service account permissions granted in Google Play Console
- [ ] Waited 10 minutes for permissions to propagate
- [ ] Backend deployed via `./deploy.sh`
- [ ] Frontend built and deployed (if needed)
- [ ] Test purchase made and acknowledged successfully
- [ ] Logs checked for success messages
- [ ] No 403/401 errors in logs
- [ ] Users notified of fix (if needed)
- [ ] Monitoring set up for future purchases

---

**Created:** 2025-12-16
**Deployment Priority:** 🔴 **HIGH - Deploy ASAP to prevent more refunds**
**Estimated Downtime:** None (rolling restart via PM2)
