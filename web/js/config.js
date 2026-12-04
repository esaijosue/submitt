export const STORAGE_KEYS = {
  theme: 'submitt_theme',
  sidebarCollapsed: 'submitt_sidebar_collapsed',
  token: 'submitt_token'
};

export const THEMES = ['system', 'light', 'dark'];

export const ROUTES = {
  home: '/',
  login: '/login',
  account: '/cuenta',
  admin: '/admin',
  privacy: '/privacidad',
  terms: '/terminos',
  cookies: '/cookies',
  contact: '/contacto'
};

export const ENDPOINTS = {
  login: '/api/auth/login',
  register: '/api/auth/register',
  googleStart: '/api/auth/google/start',
  providers: '/api/auth/providers',
  me: '/api/auth/me',
  events: '/api/events',
  eventsTicket: '/api/events/ticket',
  profile: '/api/profile',
  profileCv: '/api/profile/cv',
  profileCvFile: '/api/profile/cv/file',
  applications: '/api/applications',
  applicationStatus: (id) => `/api/applications/${encodeURIComponent(id)}`,
  billingPlans: '/api/billing/plans',
  billingCheckout: '/api/billing/checkout',
  adminOverview: '/api/admin/overview',
  adminUserCredits: (id) => `/api/admin/users/${encodeURIComponent(id)}/credits`,
  adminPaymentReview: (id) => `/api/admin/payments/${encodeURIComponent(id)}/review`,
  adminLlm: '/api/admin/llm',
  adminPortal: (portal) => `/api/admin/portals/${encodeURIComponent(portal)}`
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
