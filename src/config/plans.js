const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: 0,
    priceLabel: 'Forever',
    renders: 2,
    rendersLabel: '2 renders/month',
    color: '#6B7280',
    icon: 'sparkles-outline',
    features: [
      '2 animation renders per month',
      '480p video quality',
      'Basic templates',
      'Export to MP4',
    ],
    allowedQualities: ['480p'],
    allowedModels: ['gemini-3-pro-preview'],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 15,
    priceLabel: 'per month',
    renders: 200,
    rendersLabel: '200 renders/month',
    color: '#007AFF',
    icon: 'rocket',
    popular: true,
    features: [
      '200 animation renders per month',
      'Up to 4K Ultra HD quality',
      'Priority support',
      'Export to MP4 & GIF',
    ],
    allowedQualities: ['480p', '720p', '1080p', '4k'],
    allowedModels: [
      'claude-sonnet-4-5',
      'claude-opus-4-5',
      // Gemini (accept both legacy and current IDs)
      'gemini-3-pro',
      'gemini-3-pro-preview',
      // OpenAI (accept both legacy and current IDs)
      'gpt-5.1',
      'gpt-5.1-chat-latest',
      'gpt-5.2-pro',
    ],
  },
];

const VIDEO_QUALITIES = [
  {
    value: '480p',
    label: '480p SD',
    icon: 'videocam-outline',
    requiredPlan: 'free',
  },
  {
    value: '720p',
    label: '720p HD',
    icon: 'videocam',
    requiredPlan: 'pro',
  },
  {
    value: '1080p',
    label: '1080p Full HD',
    icon: 'film-outline',
    requiredPlan: 'pro',
  },
  {
    value: '4k',
    label: '4K Ultra HD',
    icon: 'film',
    requiredPlan: 'pro',
  },
];

const MODELS = [
  {
    value: 'gemini-3-pro-preview',
    label: 'Gemini 3 Pro Preview',
    description: 'Current',
    requiredPlan: 'free',
  },
  {
    value: 'claude-sonnet-4-5',
    label: 'Claude Sonnet 4.5',
    description: 'Current',
    requiredPlan: 'pro',
  },
  {
    value: 'claude-opus-4-5',
    label: 'Claude Opus 4.5',
    description: 'Current',
    requiredPlan: 'pro',
  },
  {
    value: 'gpt-5.2-pro',
    label: 'GPT-5.2 Pro',
    description: 'Current',
    requiredPlan: 'pro',
  },
];

const PLAN_LIMITS = {
  free: 2,
  pro: 200,
  enterprise: 10000,
};

const GOOGLE_PLAY_PLAN_MAP = Object.fromEntries(
  [
    [process.env.GP_SUB_PRO_ID || '', 'pro'],
    [process.env.EXPO_PUBLIC_ANDROID_SUB_PRO_ID || '', 'pro'],
  ].filter(([key]) => key)
);

const getPlanLevel = planId => {
  const levels = { free: 0, pro: 1 };
  return levels[planId] || 0;
};

const normalizeTier = tier => {
  const value = (tier || 'free').toString().toLowerCase();
  if (value === '1' || value === 'pro') return 'pro';
  if (value === 'enterprise') return 'pro';
  if (value === 'ultra') return 'pro';
  return 'free';
};

module.exports = {
  PLANS,
  VIDEO_QUALITIES,
  MODELS,
  PLAN_LIMITS,
  GOOGLE_PLAY_PLAN_MAP,
  getPlanLevel,
  normalizeTier,
};
