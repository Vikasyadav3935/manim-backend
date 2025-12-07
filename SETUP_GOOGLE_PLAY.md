# Google Play In-App Purchase Setup Guide

This guide will help you set up Google Play In-App Purchases (subscriptions) for your app.

## Prerequisites

- A Google Play Developer account
- Your app published on Google Play Console (at least in internal/closed testing)
- Access to Google Cloud Platform

## Step 1: Create Subscription Products in Google Play Console

1. Go to [Google Play Console](https://play.google.com/console)
2. Select your app
3. Navigate to **Monetize** > **Products** > **Subscriptions**
4. Click **Create subscription**
5. Fill in the details:
   - **Product ID**: e.g., `6qlzwmzm` (this must match your .env file)
   - **Name**: e.g., "Pro Subscription"
   - **Description**: Describe what the subscription includes
6. Click **Create**
7. Set up **Base plans**:
   - Click **Add base plan**
   - Choose billing period (e.g., Monthly)
   - Set the price
   - Set renewal type to **Auto-renewing**
   - Save the base plan
8. Activate the subscription product

## Step 2: Set Up Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select your existing project
3. Link it to your Google Play Console:
   - In Google Play Console, go to **Setup** > **API access**
   - Click **Link a Google Cloud project**
   - Select your project and link it

## Step 3: Enable Google Play Developer API

1. In Google Cloud Console, enable the **Google Play Developer API**:
   - Go to **APIs & Services** > **Library**
   - Search for "Google Play Developer API"
   - Click **Enable**

## Step 4: Create Service Account

1. In Google Cloud Console, go to **IAM & Admin** > **Service Accounts**
2. Click **Create Service Account**
3. Enter a name (e.g., "Play Billing Verification")
4. Click **Create and Continue**
5. Skip granting roles in Cloud (we'll do it in Play Console)
6. Click **Done**
7. Click on the service account you just created
8. Go to the **Keys** tab
9. Click **Add Key** > **Create new key**
10. Choose **JSON** format
11. Click **Create** - this will download a JSON file
12. **Keep this file secure!** It contains your private key

## Step 5: Grant Permissions in Google Play Console

1. Go back to Google Play Console
2. Navigate to **Setup** > **API access**
3. Find your service account in the list
4. Click **Grant Access**
5. Under **App permissions**, select your app
6. Under **Financial data**, check:
   - **View financial data**
   - **Manage orders and subscriptions**
7. Click **Invite user**
8. Confirm the invitation

## Step 6: Configure Backend Environment Variables

1. Open the JSON key file you downloaded
2. Copy the following values to your backend `.env` file:

```env
ANDROID_PACKAGE_NAME=com.yourapp.manimmobilebare
GP_SUB_PRO_ID=6qlzwmzm
EXPO_PUBLIC_ANDROID_SUB_PRO_ID=6qlzwmzm
GOOGLE_SERVICE_ACCOUNT_EMAIL=your-service-account@your-project.iam.gserviceaccount.com
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYour private key here\n-----END PRIVATE KEY-----\n"
```

**Important**: The private key must include the newline characters (`\n`). You can copy it directly from the JSON file.

## Step 7: Set Up Real-time Developer Notifications (Optional but Recommended)

This allows Google Play to notify your server when subscriptions are canceled, renewed, etc.

1. In Google Play Console, go to **Monetize** > **Monetization setup**
2. Scroll to **Real-time developer notifications**
3. Enter your webhook URL: `https://yourdomain.com/api/plans/google-play/webhook`
4. Click **Save**
5. Configure Pub/Sub topic in Google Cloud:
   - Go to Google Cloud Console > **Pub/Sub** > **Topics**
   - Create a new topic (or use the one Google Play created)
   - Grant the Play service account publish permissions

## Step 8: Testing

### Test with License Testers

1. In Google Play Console, go to **Setup** > **License testing**
2. Add test accounts (Gmail addresses)
3. These accounts can make test purchases without being charged
4. Test purchases will be automatically canceled after a short period

### Test the Flow

1. Build and install your app on a device
2. Sign in with a test account
3. Try to purchase a subscription
4. Verify the purchase is recorded in your backend
5. Check the Google Play Console for the test purchase

### Test Cancellation

1. Go to Google Play Store app
2. Tap **Menu** > **Subscriptions**
3. Select your test subscription
4. Tap **Cancel subscription**
5. Verify your backend webhook receives the cancellation event
6. Verify the user's subscription status is updated

## Troubleshooting

### "Item not available for purchase"
- Make sure the product is activated in Google Play Console
- Ensure your app is published (at least in testing track)
- Check that the product ID matches exactly

### "Purchase verification failed"
- Check your service account has the correct permissions
- Verify the private key in .env is correct (including `\n` characters)
- Check the Google Play Developer API is enabled

### "No active subscriptions found" when restoring
- Make sure you're using the same Google account that made the purchase
- Check that the subscription hasn't expired
- Verify the product ID mapping in your code

### Webhook not receiving notifications
- Verify the webhook URL is accessible from the internet
- Check that it accepts POST requests
- Ensure it returns a 200 status code
- Review logs in Google Cloud Pub/Sub

## Production Checklist

Before going to production:

- [ ] All subscription products are activated
- [ ] Service account has correct permissions
- [ ] Environment variables are set correctly
- [ ] Webhook endpoint is configured and tested
- [ ] App is published on at least the internal testing track
- [ ] Test the full purchase flow with a test account
- [ ] Test subscription cancellation
- [ ] Test subscription restoration
- [ ] Monitor the webhook logs for errors

## Important Notes

- **Never commit your service account JSON file or private key to version control**
- Keep your service account credentials secure
- Test thoroughly before launching to production
- Google Play may take 24-48 hours to propagate changes
- Users must cancel subscriptions through Google Play Store, not from your app
- When a user cancels, they retain access until the end of the billing period
