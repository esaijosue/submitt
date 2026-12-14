export const DEFAULT_API_BASE = 'https://submittcv.com';

export const EXTENSION_REVIEW_URL = 'https://chromewebstore.google.com/detail/dcinjcbdnocoimebcfdcepoholcjblin/reviews';

export const WEB_APP_ORIGINS = [
  'https://submittcv.com',
  'https://www.submittcv.com',
  'http://localhost:6200',
  'http://127.0.0.1:6200'
];

export const WEB_TAB_URL_PATTERNS = WEB_APP_ORIGINS.map((origin) => `${origin}/*`);

export const STORAGE_KEYS = {
  apiBase: 'apiBase',
  authToken: 'authToken',
  theme: 'theme',
  portalConfigs: 'portalConfigs',
  portalConfigsFetchedAt: 'portalConfigsFetchedAt',
  manuallyOpenedTabs: 'manuallyOpenedTabs',
  autopilotConfig: 'autopilotConfig',
  autopilotState: 'autopilotState',
  antiBanState: 'antiBanState',
  appliedSuccessTotal: 'appliedSuccessTotal',
  reviewPromptDismissed: 'cwsReviewPromptDismissed'
};

export const WEB_STORAGE_KEYS = {
  token: 'submitt_token',
  theme: 'submitt_theme'
};

export const WEB_ROUTES = {
  home: '/',
  index: '/index.html',
  login: '/login',
  loginAlt: '/login.html',
  account: '/cuenta',
  accountAlt: '/account.html',
  admin: '/admin',
  adminAlt: '/admin.html',
  extAuthQuery: 'ext_auth=1',
  accountPdfViewQuery: 'tab=profile&view=pdf'
};

export const ENDPOINTS = {
  login: '/api/auth/login',
  register: '/api/auth/register',
  googleStart: '/api/auth/google/start',
  me: '/api/auth/me',
  events: '/api/events',
  eventsTicket: '/api/events/ticket',
  profile: '/api/profile',
  profileCv: '/api/profile/cv',
  profileMergePortal: '/api/profile/merge-portal',
  applyPrepare: '/api/apply/prepare',
  applyVisionStep: '/api/apply/vision-step',
  agentStep: '/api/agent/step',
  applyLog: '/api/apply/log',
  applyRefund: '/api/apply/refund',
  portalConfigs: '/api/portals/config',
  portalsTelemetry: '/api/portals/telemetry'
};

export const THEMES = ['system', 'light', 'dark'];

export const MSG_TYPES = {
  syncAuth: 'SYNC_AUTH',
  clearAuth: 'CLEAR_AUTH',
  authUpdated: 'AUTH_UPDATED',
  pullWebAuth: 'PULL_WEB_AUTH',
  webClearAuth: 'WEB_CLEAR_AUTH',
  profileUpdated: 'PROFILE_UPDATED',
  notifyWebProfileUpdated: 'NOTIFY_WEB_PROFILE_UPDATED',
  webRefreshProfile: 'WEB_REFRESH_PROFILE',
  syncTheme: 'SYNC_THEME',
  themeUpdated: 'THEME_UPDATED',
  notifyWebThemeUpdated: 'NOTIFY_WEB_THEME_UPDATED',
  webApplyTheme: 'WEB_APPLY_THEME',
  getPortalConfigs: 'GET_PORTAL_CONFIGS',
  tabCommand: 'TAB_COMMAND',
  portalDomChanged: 'PORTAL_DOM_CHANGED',
  getPageSnapshot: 'GET_PAGE_SNAPSHOT',
  scanOfferLinks: 'SCAN_OFFER_LINKS',
  paintSom: 'PAINT_SOM',
  clearSom: 'CLEAR_SOM',
  agentObserve: 'AGENT_OBSERVE',
  agentAct: 'AGENT_ACT',
  autopilotGetState: 'AUTOPILOT_GET_STATE',
  autopilotSaveConfig: 'AUTOPILOT_SAVE_CONFIG',
  autopilotRunNow: 'AUTOPILOT_RUN_NOW',
  autopilotStop: 'AUTOPILOT_STOP',
  autopilotUpdated: 'AUTOPILOT_UPDATED'
};

export const BRIDGE_EVENTS = {
  authSync: 'SUBMITT_AUTH_SYNC',
  authLogout: 'SUBMITT_AUTH_LOGOUT',
  profileUpdated: 'SUBMITT_PROFILE_UPDATED',
  themeSync: 'SUBMITT_THEME_SYNC',
  themeApplied: 'SUBMITT_THEME_APPLIED',
  webRefresh: 'SUBMITT_WEB_REFRESH'
};

export const PAGE_STATES = {
  CAPTCHA: 'CAPTCHA',
  LOGIN_REQUIRED: 'LOGIN_REQUIRED',
  JOB_CLOSED: 'JOB_CLOSED',
  SPLIT_VIEW: 'SPLIT_VIEW',
  JOB_DETAIL: 'JOB_DETAIL',
  APPLY_FORM: 'APPLY_FORM',
  APPLIED_CONFIRMATION: 'APPLIED_CONFIRMATION',
  SEARCH_LIST: 'SEARCH_LIST',
  PORTAL_DISABLED: 'PORTAL_DISABLED',
  OTHER: 'OTHER'
};

export const PORTALS = {
  computrabajo: {
    id: 'computrabajo',
    label: 'Computrabajo',
    hostRegex: /computrabajo\./i,
    iconPath: '../icons/portals/computrabajo.svg',
    defaultUrl: 'https://pe.computrabajo.com/empleos-en-lima'
  },
  bumeran: {
    id: 'bumeran',
    label: 'Bumeran',
    hostRegex: /bumeran\./i,
    iconPath: '../icons/portals/bumeran.svg',
    defaultUrl: 'https://www.bumeran.com.pe/empleos.html'
  }
};

export const LIMITS = {
  maxPdfBytes: 5 * 1024 * 1024,
  maxBatchJobs: 20,
  maxFeedCards: 3
};

export const TIMINGS = {
  portalConfigTtlMs: 60 * 60 * 1000,
  batchCooldownBaseMs: 14000,
  batchCooldownJitterMs: 12000,
  tabNavigationTimeoutMs: 10000,
  domWaitTimeoutMs: 1800
};
