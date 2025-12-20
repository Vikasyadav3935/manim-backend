# Google Play Account Selection Fix

## Problem

When user has multiple Google accounts on their device and tries to manage their subscription:
1. App redirects to Google Play Store
2. **Wrong account is selected** (default account, not the one with subscription)
3. User sees "No subscriptions found"
4. User must manually switch accounts

## Why This Happens

The previous implementation used a generic URL:
```
https://play.google.com/store/account/subscriptions
```

This URL:
- Opens in a web browser (not the Play Store app)
- Doesn't specify which app or subscription
- Doesn't pass any account information
- Google Play defaults to the primary/first account

## The Fix

### Backend Changes

**File**: `manim-backend/src/routes/plans.js`

#### 1. Subscription Status Endpoint (Line 528-549)
```javascript
const productId = user.subscription_product_id || subscriptionData?.product_id || null;
const packageName = process.env.ANDROID_PACKAGE_NAME || 'com.manim.mobile';

res.json({
  ...
  productId, // Google Play subscription product ID
  packageName, // Android package name
  manageUrl: productId
    ? `https://play.google.com/store/account/subscriptions?sku=${productId}&package=${packageName}`
    : 'https://play.google.com/store/account/subscriptions',
});
```

**Now returns:**
- `productId`: "6qlzwmzm" (your subscription ID)
- `packageName`: "com.manim.mobile"
- `manageUrl`: Specific URL with subscription details

#### 2. Cancel Subscription Endpoint (Line 571-593)
```javascript
const productId = user.subscription_product_id || null;
const packageName = process.env.ANDROID_PACKAGE_NAME || 'com.manim.mobile';

const manageUrl = productId
  ? `https://play.google.com/store/account/subscriptions?sku=${productId}&package=${packageName}`
  : 'https://play.google.com/store/account/subscriptions';

res.json({
  ...
  manageUrl,
  productId,
  packageName,
});
```

### Frontend Changes

**File**: `manimmobilebare/src/screens/UpgradePlanScreen.tsx` (Line 520-546)

#### Before
```typescript
onPress: () => {
  Linking.openURL(response.manageUrl);
}
```

**Problem**: Opens in browser, doesn't specify account

#### After
```typescript
onPress: async () => {
  if (Platform.OS === 'android') {
    // Open Play Store app directly (respects signed-in account)
    const packageName = response.packageName || 'com.manim.mobile';
    const playStoreUrl = `market://details?id=${packageName}`;

    const canOpen = await Linking.canOpenURL(playStoreUrl);
    if (canOpen) {
      await Linking.openURL(playStoreUrl);
    } else {
      // Fallback to web URL
      await Linking.openURL(response.manageUrl);
    }
  } else {
    // iOS: use web URL
    await Linking.openURL(response.manageUrl);
  }
}
```

**Benefits**:
1. Opens **Play Store app** (not browser)
2. Uses `market://` deep link
3. Play Store app **respects currently signed-in account**
4. Falls back to web URL if Play Store app not available

## How It Works Now

### User Flow (Fixed)

```
1. User taps "Manage Subscription"
   ↓
2. App gets subscription info from backend:
   - productId: "6qlzwmzm"
   - packageName: "com.manim.mobile"
   ↓
3. App opens Play Store app with:
   market://details?id=com.manim.mobile
   ↓
4. Play Store opens with CURRENT signed-in account
   ↓
5. User sees "Manim Motion" app page
   ↓
6. User can manage subscription
```

### Alternative Flow (Specific Subscription URL)

The backend also provides a specific subscription URL:
```
https://play.google.com/store/account/subscriptions?sku=6qlzwmzm&package=com.manim.mobile
```

This URL:
- Takes user directly to the subscription
- Shows which app and subscription
- Still has account selection issue in browser
- Used as fallback if Play Store app unavailable

## Deep Link URI Schemes

### market:// Scheme (Android)

**Format**: `market://details?id=PACKAGE_NAME`

**Example**: `market://details?id=com.manim.mobile`

**Behavior**:
- Opens Google Play Store **app**
- Shows the app's page
- Respects **currently signed-in account** in Play Store app
- User can navigate to Subscriptions from there

**Benefits**:
- ✅ Opens in app (not browser)
- ✅ Uses correct account
- ✅ Better UX

### https:// Scheme (Fallback)

**Format**: `https://play.google.com/store/account/subscriptions?sku=SKU&package=PACKAGE`

**Example**:
```
https://play.google.com/store/account/subscriptions?sku=6qlzwmzm&package=com.manim.mobile
```

**Behavior**:
- Opens in **web browser**
- May open with default Google account
- User might need to switch accounts

**When Used**:
- Play Store app not installed (rare on Android)
- `market://` URL fails to open
- iOS devices

## Testing

### Test Scenario 1: Single Account (Should Work)
1. Device has only one Google account
2. Tap "Manage Subscription"
3. ✅ Opens Play Store app
4. ✅ Shows Manim Motion app

### Test Scenario 2: Multiple Accounts (This is the fix!)
1. Device has accounts: account-A@gmail.com, account-B@gmail.com
2. Subscription purchased with account-B@gmail.com
3. Play Store currently signed in with account-B@gmail.com
4. Tap "Manage Subscription"
5. ✅ Opens Play Store app
6. ✅ Shows with account-B (correct account!)
7. ✅ Shows Manim Motion app and subscription

### Test Scenario 3: Wrong Account Currently Selected
**Important Note**: The fix ensures it opens the Play Store app, which will use whichever account is **currently active** in the Play Store app.

If user has:
- Subscription on account-B
- But Play Store app is currently showing account-A

Then:
1. App opens Play Store app (account-A is shown)
2. User sees Manim Motion app page
3. User can tap account switcher in Play Store
4. Switch to account-B
5. See subscription

**This is expected behavior** - we can't programmatically switch accounts, but opening in the app (vs browser) makes it much easier for users.

## Account Switching in Play Store App

Users can switch accounts in Play Store:
1. Play Store opens
2. Tap profile icon (top right)
3. See list of accounts
4. Tap the account with subscription
5. Subscription is now visible

This is **much easier** than switching accounts in a web browser!

## Why We Can't Force a Specific Account

Google Play doesn't provide a way to:
- Programmatically switch to a specific account
- Pass account information in deep links
- Force the app to open with a specific account

The best we can do:
1. ✅ Open Play Store **app** (not browser) - DONE
2. ✅ Provide specific subscription details - DONE
3. ⚠️ User must manually switch if needed - User action required

## Comparison

### Before Fix
```
User taps "Manage Subscription"
  ↓
Opens in Chrome/Samsung Internet
  ↓
Google account: user-A@gmail.com (default)
  ↓
"No subscriptions found"
  ❌ Hard to switch accounts in browser
  ❌ Confusing UX
```

### After Fix
```
User taps "Manage Subscription"
  ↓
Opens Play Store app
  ↓
Current account: user-A@gmail.com
  ↓
Shows Manim Motion app page
  ↓
User taps profile icon → switches to user-B
  ↓
Subscription visible!
  ✅ Easy to switch accounts
  ✅ Better UX
```

## Additional Improvements

### Future Enhancement: Show Account Email

You could show which Google account has the subscription:

**Backend**: Return obfuscatedAccountId from subscription record
```javascript
const accountId = verification?.obfuscatedExternalAccountId; // "user:123"
```

**Frontend**: Parse and show hint
```javascript
// Extract from "user:123" format if available
const userId = accountId?.replace('user:', '');
alert(`Subscription is on Google account ending with ID: ${userId}`);
```

**However**: This doesn't give you the actual email address (privacy/security).

### Alternative: Use In-App Account Picker

For advanced implementation, you could use Google Sign-In to:
1. Show user which account they're signed in with in your app
2. Compare with subscription account
3. Show warning: "Your subscription is on a different Google account"

But this requires additional Google Sign-In integration.

## Environment Variables

Make sure `.env` has:
```env
ANDROID_PACKAGE_NAME=com.manim.mobile
```

This is used by the backend to construct the proper subscription URL.

## Deployment

### Backend
```bash
cd manim-backend
git add src/routes/plans.js
git commit -m "Add packageName and productId to subscription endpoints for account-specific deep linking"
git push
# Deploy to production
```

### Frontend
```bash
cd manimmobilebare
git add src/screens/UpgradePlanScreen.tsx
git commit -m "Use Play Store app deep link to open subscriptions with correct account"
# Build and release new version
```

## Summary

✅ **Backend**: Returns `productId` and `packageName` for specific deep linking
✅ **Frontend**: Uses `market://` deep link to open Play Store app (respects current account)
✅ **Better UX**: Opens in app (not browser), easier account switching
⚠️ **Note**: User may still need to manually switch accounts in Play Store app if signed in with wrong account

**This is the best solution possible** without requiring additional Google account management permissions or APIs.
