const { google } = require('googleapis');

class GooglePlayService {
  constructor() {
    this.androidPublisher = null;
    this.packageName = process.env.ANDROID_PACKAGE_NAME || 'com.yourapp.manimmobilebare';
  }

  async initialize() {
    try {
      // Check if service account credentials are configured
      if (!process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
        console.warn('[GooglePlay] Service account credentials not configured. Skipping real verification.');
        return false;
      }

      const auth = new google.auth.GoogleAuth({
        credentials: {
          client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
          private_key: process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g, '\n'),
        },
        scopes: ['https://www.googleapis.com/auth/androidpublisher'],
      });

      this.androidPublisher = google.androidpublisher({
        version: 'v3',
        auth,
      });

      console.log('[GooglePlay] Service initialized successfully');
      return true;
    } catch (error) {
      console.error('[GooglePlay] Initialization error:', error.message);
      return false;
    }
  }

  async verifySubscription(productId, purchaseToken) {
    try {
      if (!this.androidPublisher) {
        const initialized = await this.initialize();
        if (!initialized) {
          // If not configured, accept the purchase (dev mode)
          console.warn('[GooglePlay] Running in development mode - accepting purchase without verification');
          return {
            valid: true,
            expiryTimeMillis: Date.now() + 30 * 24 * 60 * 60 * 1000, // 30 days from now
            autoRenewing: true,
            devMode: true,
          };
        }
      }

      const response = await this.androidPublisher.purchases.subscriptions.get({
        packageName: this.packageName,
        subscriptionId: productId,
        token: purchaseToken,
      });

      const purchase = response.data;

      // Check if subscription is valid
      const now = Date.now();
      const expiryTime = parseInt(purchase.expiryTimeMillis);
      const isActive = expiryTime > now;
      const isCanceled = purchase.cancelReason !== undefined && purchase.cancelReason !== null;

      return {
        valid: isActive,
        orderId: purchase.orderId,
        purchaseState: purchase.paymentState, // 0: Payment pending, 1: Payment received
        expiryTimeMillis: expiryTime,
        autoRenewing: purchase.autoRenewing === true,
        cancelReason: purchase.cancelReason,
        userCancellationTimeMillis: purchase.userCancellationTimeMillis,
        priceAmountMicros: purchase.priceAmountMicros,
        priceCurrencyCode: purchase.priceCurrencyCode,
        countryCode: purchase.countryCode,
        isCanceled,
        isExpired: !isActive,
      };
    } catch (error) {
      console.error('[GooglePlay] Verification error:', error.message);

      // If it's a 404, the subscription doesn't exist or token is invalid
      if (error.code === 404) {
        return {
          valid: false,
          error: 'Subscription not found',
        };
      }

      throw error;
    }
  }

  async cancelSubscription(productId, purchaseToken) {
    try {
      if (!this.androidPublisher) {
        await this.initialize();
      }

      // Note: You cannot cancel a subscription from the server side.
      // Users must cancel from Google Play Store.
      // This method is here to check cancellation status.

      const verification = await this.verifySubscription(productId, purchaseToken);

      if (verification.isCanceled) {
        return {
          success: true,
          message: 'Subscription is already canceled',
          willExpireAt: new Date(verification.expiryTimeMillis),
        };
      }

      return {
        success: false,
        message: 'Subscription cannot be canceled from server. User must cancel from Google Play Store.',
        manageUrl: 'https://play.google.com/store/account/subscriptions',
      };
    } catch (error) {
      console.error('[GooglePlay] Cancel check error:', error.message);
      throw error;
    }
  }

  async acknowledgeSubscription(productId, purchaseToken) {
    try {
      if (!this.androidPublisher) {
        const initialized = await this.initialize();
        if (!initialized) {
          console.warn('[GooglePlay] Running in dev mode - skipping acknowledgment');
          return { success: true, devMode: true };
        }
      }

      await this.androidPublisher.purchases.subscriptions.acknowledge({
        packageName: this.packageName,
        subscriptionId: productId,
        token: purchaseToken,
      });

      console.log('[GooglePlay] Subscription acknowledged:', productId);
      return { success: true };
    } catch (error) {
      // If already acknowledged, that's fine
      if (error.code === 400 && error.message.includes('already acknowledged')) {
        console.log('[GooglePlay] Subscription already acknowledged');
        return { success: true, alreadyAcknowledged: true };
      }

      console.error('[GooglePlay] Acknowledgment error:', error.message);
      throw error;
    }
  }
}

module.exports = new GooglePlayService();
