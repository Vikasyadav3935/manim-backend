const { google } = require('googleapis');

const DEV_MODE_ALLOWED = process.env.ALLOW_PLAY_DEV_MODE === 'true' || process.env.NODE_ENV === 'development';

const normalizePrivateKey = raw => {
  if (!raw) return null;
  const cleaned = raw.trim();
  const withNewlines = cleaned.replace(/\\n/g, '\n');

  // If it already looks like a PEM, return it.
  if (withNewlines.includes('BEGIN PRIVATE KEY')) {
    return withNewlines;
  }

  // Try base64-decoded content (some hosts require base64 env storage).
  try {
    const decoded = Buffer.from(cleaned, 'base64').toString('utf8');
    if (decoded.includes('BEGIN PRIVATE KEY')) {
      return decoded;
    }
  } catch (err) {
    // Ignore and fall through
  }

  return withNewlines;
};

class GooglePlayService {
  constructor() {
    this.androidPublisher = null;
    this.packageName = process.env.ANDROID_PACKAGE_NAME || '';
  }

  async initialize() {
    try {
      if (!this.packageName) {
        const message = '[GooglePlay] ANDROID_PACKAGE_NAME is not configured.';
        if (DEV_MODE_ALLOWED) {
          console.warn(`${message} Running in dev mode, skipping real verification.`);
          return false;
        }
        throw new Error(`${message} Set ANDROID_PACKAGE_NAME or ALLOW_PLAY_DEV_MODE=true for local dev.`);
      }

      // Check if service account credentials are configured
      if (!process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
        const message = '[GooglePlay] Service account credentials not configured.';
        if (DEV_MODE_ALLOWED) {
          console.warn(`${message} Running in dev mode, skipping real verification.`);
          return false;
        }
        throw new Error(`${message} Set GOOGLE_SERVICE_ACCOUNT_EMAIL/GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY or ALLOW_PLAY_DEV_MODE=true for local dev.`);
      }

      const privateKey = normalizePrivateKey(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY);
      if (!privateKey.includes('BEGIN PRIVATE KEY')) {
        throw new Error('[GooglePlay] Service account private key is invalid or not PEM formatted.');
      }

      const auth = new google.auth.GoogleAuth({
        credentials: {
          client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
          private_key: privateKey,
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
      if (error.code === 'ERR_OSSL_UNSUPPORTED' || /DECODER routines::unsupported/i.test(error.message)) {
        console.error(
          '[GooglePlay] Private key could not be parsed. Ensure the env value is PEM-formatted with \\n escapes, or provide a base64-encoded key.'
        );
      }
      return false;
    }
  }

  async verifySubscription(productId, purchaseToken) {
    try {
      if (!this.androidPublisher) {
        const initialized = await this.initialize();
        if (!initialized) {
          if (DEV_MODE_ALLOWED) {
            // If not configured and dev mode allowed, accept the purchase (dev mode)
            console.warn('[GooglePlay] Running in development mode - accepting purchase without verification');
            return {
              valid: true,
              expiryTimeMillis: Date.now() + 30 * 24 * 60 * 60 * 1000, // 30 days from now
              autoRenewing: true,
              devMode: true,
              obfuscatedExternalAccountId: null,
              obfuscatedExternalProfileId: null,
            };
          }

          return {
            valid: false,
            error: 'Google Play verification is not configured on the server.',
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
      const startTime = purchase.startTimeMillis ? parseInt(purchase.startTimeMillis) : null;
      const isActive = expiryTime > now;
      const isCanceled = purchase.cancelReason !== undefined && purchase.cancelReason !== null;

      return {
        valid: isActive,
        orderId: purchase.orderId,
        purchaseState: purchase.paymentState, // 0: Payment pending, 1: Payment received
        startTimeMillis: startTime,
        expiryTimeMillis: expiryTime,
        autoRenewing: purchase.autoRenewing === true,
        cancelReason: purchase.cancelReason,
        userCancellationTimeMillis: purchase.userCancellationTimeMillis,
        priceAmountMicros: purchase.priceAmountMicros,
        priceCurrencyCode: purchase.priceCurrencyCode,
        countryCode: purchase.countryCode,
        isCanceled,
        isExpired: !isActive,
        obfuscatedExternalAccountId: purchase.obfuscatedExternalAccountId || purchase.externalAccountId || null,
        obfuscatedExternalProfileId: purchase.obfuscatedExternalProfileId || null,
      };
    } catch (error) {
      const apiError = error?.response?.data?.error || error?.response?.data;
      const apiErrors = apiError?.errors || error?.errors;
      console.error('[GooglePlay] Verification error:', {
        message: error?.message,
        code: error?.code,
        status: error?.response?.status,
        apiError,
        apiErrors,
      });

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

  async acknowledgeSubscription(productId, purchaseToken, retries = 3) {
    try {
      if (!this.androidPublisher) {
        const initialized = await this.initialize();
        if (!initialized) {
          if (DEV_MODE_ALLOWED) {
            console.warn('[GooglePlay] Running in dev mode - skipping acknowledgment');
            return { success: true, devMode: true };
          }
          throw new Error('[GooglePlay] Google Play service is not configured on the server.');
        }
      }

      // Attempt acknowledgment with retry logic
      let lastError = null;
      for (let attempt = 1; attempt <= retries; attempt++) {
        try {
          await this.androidPublisher.purchases.subscriptions.acknowledge({
            packageName: this.packageName,
            subscriptionId: productId,
            token: purchaseToken,
          });

          console.log('[GooglePlay] Subscription acknowledged:', productId, `(attempt ${attempt}/${retries})`);
          return { success: true, attempt };
        } catch (attemptError) {
          lastError = attemptError;

          // If already acknowledged, that's a success
          const apiMessage =
            attemptError?.response?.data?.error?.message ||
            attemptError?.response?.data?.message ||
            '';
          const apiReason = attemptError?.response?.data?.error?.errors?.[0]?.reason || '';

          const isAlreadyAcknowledged =
            (attemptError.code === 400 || attemptError.response?.status === 400) &&
            (apiReason === 'alreadyAcknowledged' ||
              /already acknowledged/i.test(attemptError.message || '') ||
              /already acknowledged/i.test(apiMessage));

          if (isAlreadyAcknowledged) {
            console.log('[GooglePlay] Subscription already acknowledged');
            return { success: true, alreadyAcknowledged: true };
          }

          // Check if error is retryable (transient errors like 500, 502, 503)
          const isRetryable =
            attemptError.code === 'ECONNRESET' ||
            attemptError.code === 'ETIMEDOUT' ||
            attemptError.response?.status >= 500;

          if (isRetryable && attempt < retries) {
            const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000); // Exponential backoff
            console.warn(`[GooglePlay] Acknowledgment attempt ${attempt}/${retries} failed, retrying in ${delay}ms...`, {
              error: attemptError.message,
              code: attemptError.code,
              status: attemptError.response?.status,
            });
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
          }

          // Non-retryable error or max retries reached
          break;
        }
      }

      // All retries exhausted
      const apiError = lastError?.response?.data?.error || lastError?.response?.data;
      const apiErrors = apiError?.errors || lastError?.errors;

      console.error('[GooglePlay] Acknowledgment failed after retries:', {
        message: lastError?.message,
        code: lastError?.code,
        status: lastError?.response?.status,
        apiError,
        apiErrors,
        retries,
        troubleshooting: {
          hint: lastError?.response?.status === 403
            ? 'Check service account has "View financial data, orders, and cancellation survey responses" permission in Google Play Console'
            : lastError?.response?.status === 401
            ? 'Service account authentication failed - check credentials'
            : 'Unknown error - check Google Play Console API access',
        },
      });

      throw lastError;
    } catch (error) {
      throw error;
    }
  }
}

module.exports = new GooglePlayService();
