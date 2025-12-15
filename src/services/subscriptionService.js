const pool = require('../config/database');
const { normalizeTier } = require('../config/plans');

const toDateOrNull = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const daysInUtcMonth = (year, monthIndexZeroBased) =>
  new Date(Date.UTC(year, monthIndexZeroBased + 1, 0)).getUTCDate();

const addMonthsUtc = (date, months) => {
  const source = toDateOrNull(date);
  if (!source) return null;

  const sourceYear = source.getUTCFullYear();
  const sourceMonth = source.getUTCMonth();
  const sourceDay = source.getUTCDate();
  const sourceHours = source.getUTCHours();
  const sourceMinutes = source.getUTCMinutes();
  const sourceSeconds = source.getUTCSeconds();
  const sourceMs = source.getUTCMilliseconds();

  const totalMonths = sourceMonth + months;
  const targetYear = sourceYear + Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;

  const targetDay = Math.min(
    sourceDay,
    daysInUtcMonth(targetYear, targetMonth)
  );

  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      targetDay,
      sourceHours,
      sourceMinutes,
      sourceSeconds,
      sourceMs
    )
  );
};

const getMonthlyCycleWindowUtc = (anchorDate, now = new Date()) => {
  const anchor = toDateOrNull(anchorDate);
  const current = toDateOrNull(now) || new Date();

  if (!anchor) {
    return { start: null, end: null };
  }

  if (current.getTime() <= anchor.getTime()) {
    const end = addMonthsUtc(anchor, 1);
    return { start: anchor, end };
  }

  let monthsDiff =
    (current.getUTCFullYear() - anchor.getUTCFullYear()) * 12 +
    (current.getUTCMonth() - anchor.getUTCMonth());

  if (monthsDiff < 0) monthsDiff = 0;

  let start = addMonthsUtc(anchor, monthsDiff);
  while (start && start.getTime() > current.getTime() && monthsDiff > 0) {
    monthsDiff -= 1;
    start = addMonthsUtc(anchor, monthsDiff);
  }

  const end = addMonthsUtc(anchor, monthsDiff + 1);
  return { start, end };
};

const expireUserSubscription = async (userId) => {
  await pool.query(
    `UPDATE users
     SET subscription_tier = 'free',
         subscription_status = 'expired',
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [userId]
  );

  await pool.query(
    `UPDATE subscriptions
     SET status = 'expired',
         updated_at = CURRENT_TIMESTAMP
     WHERE user_id = $1
       AND status IS NOT NULL
       AND status NOT IN ('expired', 'revoked')`,
    [userId]
  );
};

const loadLatestSubscriptionRecord = async (userId) => {
  try {
    const result = await pool.query(
      `SELECT product_id,
              purchase_token,
              order_id,
              start_at,
              expires_at,
              canceled_at,
              status
       FROM subscriptions
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId]
    );
    return result.rows[0] || null;
  } catch (error) {
    return null;
  }
};

const hydrateUserSubscriptionDates = async (userId, user, subscriptionRecord) => {
  if (!subscriptionRecord) return user;

  const startedAt = toDateOrNull(user.subscription_started_at) || toDateOrNull(subscriptionRecord.start_at);
  const expiresAt = toDateOrNull(user.subscription_expires_at) || toDateOrNull(subscriptionRecord.expires_at);
  const canceledAt = toDateOrNull(user.subscription_cancelled_at) || toDateOrNull(subscriptionRecord.canceled_at);

  if (!startedAt && !expiresAt && !canceledAt) return user;

  // Best-effort cache back to users table so subsequent requests don't need to hit subscriptions table.
  try {
    await pool.query(
      `UPDATE users
       SET subscription_started_at = COALESCE(subscription_started_at, $2),
           subscription_expires_at = COALESCE(subscription_expires_at, $3),
           subscription_cancelled_at = COALESCE(subscription_cancelled_at, $4),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [userId, startedAt, expiresAt, canceledAt]
    );
  } catch (error) {
    // Ignore cache failures
  }

  return {
    ...user,
    subscription_started_at: startedAt || user.subscription_started_at,
    subscription_expires_at: expiresAt || user.subscription_expires_at,
    subscription_cancelled_at: canceledAt || user.subscription_cancelled_at,
  };
};

const getUserPlanContext = async (userId, now = new Date()) => {
  const result = await pool.query(
    `SELECT id,
            created_at,
            subscription_tier,
            subscription_status,
            subscription_started_at,
            subscription_expires_at,
            subscription_cancelled_at,
            subscription_product_id
     FROM users
     WHERE id = $1`,
    [userId]
  );

  if (result.rows.length === 0) return null;

  let user = result.rows[0];

  const normalizedTier = normalizeTier(user.subscription_tier);

  // If we have a paid tier but missing key dates, try to hydrate from subscriptions table.
  if (normalizedTier !== 'free' && (!user.subscription_started_at || !user.subscription_expires_at)) {
    const subscriptionRecord = await loadLatestSubscriptionRecord(userId);
    user = await hydrateUserSubscriptionDates(userId, user, subscriptionRecord);
  }

  const expiresAt = toDateOrNull(user.subscription_expires_at);
  const startedAt = toDateOrNull(user.subscription_started_at);

  const isPaidTier = normalizedTier !== 'free';
  const isExpired = isPaidTier && expiresAt && expiresAt.getTime() <= now.getTime();

  if (isExpired) {
    await expireUserSubscription(userId);
    user = {
      ...user,
      subscription_tier: 'free',
      subscription_status: 'expired',
    };
  }

  const effectiveTier = normalizeTier(user.subscription_tier);
  const anchor =
    effectiveTier === 'free'
      ? toDateOrNull(user.created_at)
      : startedAt || toDateOrNull(user.created_at);

  const { start: cycleStart, end: cycleEnd } = getMonthlyCycleWindowUtc(anchor, now);

  return {
    user,
    tier: effectiveTier,
    cycleStart,
    cycleEnd,
    expiresAt,
    startedAt,
  };
};

module.exports = {
  addMonthsUtc,
  getMonthlyCycleWindowUtc,
  getUserPlanContext,
};

