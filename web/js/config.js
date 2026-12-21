export const STORAGE_KEYS = {
  theme: 'submitt_theme',
  sidebarCollapsed: 'submitt_sidebar_collapsed',
  token: 'submitt_token',
  refCode: 'submitt_ref_code',
  attribution: 'submitt_attribution'
};

export const THEMES = ['system', 'light', 'dark'];

export const ROUTES = {
  home: '/',
  login: '/login',
  account: '/cuenta',
  admin: '/admin',
  evaluateCv: '/evaluar-cv',
  alliances: '/alianzas',
  privacy: '/privacidad',
  terms: '/terminos',
  cookies: '/cookies',
  contact: '/contacto',
  unsubscribe: '/desuscribirse'
};

export const ENDPOINTS = {
  login: '/api/auth/login',
  register: '/api/auth/register',
  forgotPassword: '/api/auth/forgot-password',
  resetPassword: '/api/auth/reset-password',
  verifyEmail: '/api/auth/verify-email',
  resendVerification: '/api/auth/resend-verification',
  googleStart: '/api/auth/google/start',
  providers: '/api/auth/providers',
  me: '/api/auth/me',
  events: '/api/events',
  eventsTicket: '/api/events/ticket',
  profile: '/api/profile',
  profileCv: '/api/profile/cv',
  profileCvFile: '/api/profile/cv/file',
  profileAtsCv: '/api/profile/ats-cv',
  publicEvaluateCv: '/api/public/evaluate-cv',
  publicEvaluateCvLead: '/api/public/evaluate-cv/lead',
  applications: '/api/applications',
  applicationStatus: (id) => `/api/applications/${encodeURIComponent(id)}`,
  billingPlans: '/api/billing/plans',
  billingCheckout: '/api/billing/checkout',
  billingRedeemVoucher: '/api/billing/redeem-voucher',
  growthCode: '/api/growth/code',
  growthInquiry: '/api/growth/inquiry',
  growthReferralSummary: '/api/growth/referral-summary',
  adminOverview: '/api/admin/overview',
  adminGrowthOverview: '/api/admin/growth/overview',
  adminGrowthAffiliates: '/api/admin/growth/affiliates',
  adminGrowthAffiliatePaid: (code) => `/api/admin/growth/affiliates/${encodeURIComponent(code)}/mark-paid`,
  adminGrowthVouchers: '/api/admin/growth/vouchers',
  adminGrowthVoucherBatch: (batch) => `/api/admin/growth/vouchers/${encodeURIComponent(batch)}`,
  adminUserCredits: (id) => `/api/admin/users/${encodeURIComponent(id)}/credits`,
  adminUserDetail: (id) => `/api/admin/users/${encodeURIComponent(id)}`,
  adminUserStatus: (id) => `/api/admin/users/${encodeURIComponent(id)}/status`,
  adminUserPlan: (id) => `/api/admin/users/${encodeURIComponent(id)}/plan`,
  adminUserPasswordReset: (id) => `/api/admin/users/${encodeURIComponent(id)}/password-reset`,
  adminUserDelete: (id) => `/api/admin/users/${encodeURIComponent(id)}`,
  adminApplicationDelete: (id) => `/api/admin/applications/${encodeURIComponent(id)}`,
  adminPaymentDelete: (id) => `/api/admin/payments/${encodeURIComponent(id)}`,
  adminLeadDelete: (id) => `/api/admin/leads/${encodeURIComponent(id)}`,
  adminTelemetryClear: (id = '') => (id ? `/api/admin/telemetry/${encodeURIComponent(id)}` : '/api/admin/telemetry'),
  adminPaymentReview: (id) => `/api/admin/payments/${encodeURIComponent(id)}/review`,
  adminLlm: '/api/admin/llm',
  adminPortal: (portal) => `/api/admin/portals/${encodeURIComponent(portal)}`,
  profileMarketing: '/api/profile/marketing',
  marketingUnsubscribe: '/api/marketing/unsubscribe',
  adminMarketingOverview: '/api/admin/marketing/overview',
  adminMarketingConfig: '/api/admin/marketing/config',
  adminMarketingVerify: '/api/admin/marketing/verify-transport',
  adminMarketingPreview: '/api/admin/marketing/preview',
  adminMarketingDispatch: '/api/admin/marketing/dispatch',
  adminMarketingRecipients: '/api/admin/marketing/recipients',
  adminMarketingBroadcast: '/api/admin/marketing/broadcast',
  adminMarketingLogs: '/api/admin/marketing/logs'
};

export const MSG_TYPES = {
  themeSync: 'SUBMITT_THEME_SYNC',
  themeApplied: 'SUBMITT_THEME_APPLIED',
  authSync: 'SUBMITT_AUTH_SYNC',
  authLogout: 'SUBMITT_AUTH_LOGOUT',
  profileUpdated: 'SUBMITT_PROFILE_UPDATED',
  webRefresh: 'SUBMITT_WEB_REFRESH'
};

export const PORTAL_LOGOS = {
  bumeran: '/public/bumeran.62951b60.svg',
  computrabajo: '/public/logoct.svg'
};

export const APP_STATUS_OPTIONS = [
  'applied',
  'viewed',
  'interview',
  'rejected',
  'skipped'
];

export const PDF_LIMITS = {
  maxBytes: 5 * 1024 * 1024,
  targetRenderWidth: 780,
  minRenderWidth: 320,
  viewportMargin: 64
};

export const PDFJS_PATHS = {
  module: '/vendor/pdfjs/pdf.min.mjs',
  worker: '/vendor/pdfjs/pdf.worker.min.mjs'
};

export const ADMIN_CREDIT_DELTAS = [
  { delta: 30, label: '+30', variant: 'btn-secondary' },
  { delta: -5, label: '-5', variant: 'btn-ghost' }
];

export const SUPPORT_EMAIL = 'hola@submittcv.com';

export const EXTENSION_STORE_URL = 'https://chromewebstore.google.com/detail/dcinjcbdnocoimebcfdcepoholcjblin';

export const PORTAL_ENTRY_URLS = {
  computrabajo: 'https://www.computrabajo.com/',
  bumeran: 'https://www.bumeran.com.pe/'
};
