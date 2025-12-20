# Google Play Real-time Developer Notifications (RTDN) Setup Guide

## What is RTDN?

Real-time Developer Notifications (RTDN) is Google Play's webhook system that sends instant notifications to your backend when subscription events occur (purchases, renewals, cancellations, expirations, etc.).

**Benefits:**
- Instant notification when users cancel subscriptions
- Automatic handling of renewals and expirations
- No need to poll Google Play API
- More accurate subscription state management

## Prerequisites

- Google Cloud Project (same one used for your service account)
- Backend server with public HTTPS endpoint
- Google Play Console access

## Step 1: Create Google Cloud Pub/Sub Topic

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Select your project (the same one where your service account was created)
3. Navigate to **Pub/Sub** → **Topics**
4. Click **CREATE TOPIC**
5. Enter a topic ID (e.g., `manim-play-notifications`)
6. Leave default settings and click **CREATE**
7. **Copy the full topic name** (format: `projects/YOUR_PROJECT_ID/topics/manim-play-notifications`)

## Step 2: Grant Google Play Access to Pub/Sub Topic

1. In the Pub/Sub Topics list, click on your newly created topic
2. Click **PERMISSIONS** tab
3. Click **ADD PRINCIPAL**
4. In the "New principals" field, add:
   ```
   google-play-developer-notifications@system.gserviceaccount.com
   ```
5. In the "Role" dropdown, select: **Pub/Sub Publisher**
6. Click **SAVE**

## Step 3: Create Pub/Sub Subscription (Push)

1. In your topic details, go to the **SUBSCRIPTIONS** tab
2. Click **CREATE SUBSCRIPTION**
3. Enter subscription ID (e.g., `manim-play-notifications-push`)
4. **Delivery type**: Select **Push**
5. **Endpoint URL**: Enter your backend webhook URL:
   ```
   https://YOUR_BACKEND_DOMAIN/api/plans/google-play/webhook
   ```
   Example: `https://api.manim.com/api/plans/google-play/webhook`

6. **Enable authentication**: Recommended for production
   - If enabled, you'll need to configure authentication in your backend
   - For now, you can leave it disabled for testing

7. **Subscription expiration**: Leave as "Never expire"
8. **Acknowledgment deadline**: 10 seconds (default)
9. **Retry policy**: Default settings
10. Click **CREATE**

## Step 4: Configure Google Play Console

1. Go to [Google Play Console](https://play.google.com/console)
2. Select your app
3. Navigate to **Monetization** → **Monetization setup**
4. Scroll to **Real-time developer notifications** section
5. Check **Enable real-time notifications**
6. In the **Topic name** field, paste the full topic name from Step 1:
   ```
   projects/YOUR_PROJECT_ID/topics/manim-play-notifications
   ```
7. Click **SAVE CHANGES**

## Step 5: Test the Webhook

1. In Google Play Console, find the **Send test notification** button in the RTDN section
2. Click it to send a test notification
3. Check your backend logs for:
   ```
   [GooglePlay Webhook] Test notification received
   ```

## Step 6: Verify Webhook Endpoint

Your webhook endpoint is already implemented at:
```
POST /api/plans/google-play/webhook
```

The endpoint handles these notification types:
- `SUBSCRIPTION_PURCHASED` (4) - New subscription
- `SUBSCRIPTION_RENEWED` (2) - Auto-renewal
- `SUBSCRIPTION_CANCELED` (3) - User canceled (keeps access until expiry)
- `SUBSCRIPTION_EXPIRED` (13) - Subscription expired (downgrade to free)
- `SUBSCRIPTION_REVOKED` (12) - Refund/revoked
- `SUBSCRIPTION_RECOVERED` (1) - Recovered from billing issue
- `SUBSCRIPTION_RESTARTED` (7) - User reactivated
- And more...

## Notification Flow

```
User Action → Google Play → Pub/Sub Topic → Push to Your Webhook → Update Database
```

Example: When a user cancels:
1. User clicks "Cancel" in Google Play Store
2. Google sends notification type 3 (SUBSCRIPTION_CANCELED) to Pub/Sub
3. Pub/Sub pushes to your webhook
4. Your webhook:
   - Sets `subscription_status = 'canceled'`
   - Sets `subscription_cancelled_at = NOW()`
   - Keeps `subscription_tier = 'pro'` (user keeps access until expiry)
   - Sets `subscription_expires_at` to end of billing period
5. When expiry date passes, cron job downgrades to 'free'

## Monitoring

### Check Pub/Sub Metrics
1. Go to Google Cloud Console → Pub/Sub → Subscriptions
2. Click on your subscription
3. View metrics:
   - **Oldest unacked message age**: Should be near 0 (messages are being processed)
   - **Unacked message count**: Should be 0 or very low
   - **Push request latencies**: Should be under 1-2 seconds

### Check Backend Logs
Look for these log entries:
```
[GooglePlay Webhook] Received notification: { ... }
[GooglePlay Webhook] Notification type: 3
[GooglePlay Webhook] Subscription canceled for user: 123
```

## Troubleshooting

### Webhook Returns 404
- Check that your backend is deployed
- Verify the endpoint URL in Pub/Sub subscription
- Ensure the route is `/api/plans/google-play/webhook`

### Messages Not Being Delivered
- Check Pub/Sub subscription status
- Verify Google Play has Publisher permission on topic
- Check backend server is publicly accessible via HTTPS
- Review Pub/Sub dead letter queue

### Authentication Errors
- If you enabled authentication in Pub/Sub push, configure it in your backend
- Consider using Google Cloud's built-in service account authentication

## Security Considerations

1. **Verify Message Origin**: In production, verify that messages come from Google
   ```javascript
   // TODO: Implement message verification
   // Check JWT token in Authorization header
   ```

2. **Use HTTPS**: Always use HTTPS for webhook endpoint

3. **Rate Limiting**: Implement rate limiting to prevent abuse

4. **Idempotency**: Handle duplicate notifications gracefully

## Cron Job for Expired Subscriptions

Even with RTDN, run a cron job to catch any missed expirations:

```bash
# Add to crontab (run every hour)
0 * * * * cd /path/to/manim-backend && node scripts/check-expired-subscriptions.js >> /var/log/subscription-expiry.log 2>&1
```

Or use a service like AWS CloudWatch Events, Google Cloud Scheduler, or Heroku Scheduler.

## References

- [Real-time Developer Notifications Reference](https://developer.android.com/google/play/billing/rtdn-reference)
- [Getting Ready for RTDN](https://developer.android.com/google/play/billing/getting-ready)
- [Google Cloud Pub/Sub Documentation](https://cloud.google.com/pubsub/docs)

## Summary

With RTDN properly configured:
- ✅ Instant notifications when users cancel subscriptions
- ✅ Automatic handling of renewals and expirations
- ✅ Accurate subscription state without polling
- ✅ Better user experience
- ✅ Reduced Google Play API quota usage
