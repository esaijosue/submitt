export const DEFAULT_API_BASE = 'http://localhost:6200';

export const STORAGE_KEYS = {
  apiBase: 'apiBase',
  authToken: 'authToken',
  theme: 'theme',
  portalConfigs: 'portalConfigs',
  portalConfigsFetchedAt: 'portalConfigsFetchedAt',
  manuallyOpenedTabs: 'manuallyOpenedTabs'
};

export const WEB_STORAGE_KEYS = {
  token: 'submitt_token',
  theme: 'submitt_theme'
};

export const WEB_ROUTES = {
  home: '/',
  index: '/index.html',
  account: '/account.html',
  extAuthQuery: 'ext_auth=1',
  accountPdfViewQuery: 'tab=profile&view=pdf'
};

export const ENDPOINTS = {
  login: '/api/auth/login',
  register: '/api/auth/register',
  me: '/api/auth/me',
  profile: '/api/profile',
  profileCv: '/api/profile/cv',
  applyPrepare: '/api/apply/prepare',
  applyVisionStep: '/api/apply/vision-step',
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
  pingPortal: 'PING_PORTAL',
  extractSearchList: 'EXTRACT_SEARCH_LIST',
  selectJobInList: 'SELECT_JOB_IN_LIST',
  extractJobAndForm: 'EXTRACT_JOB_AND_FORM',
  clickApply: 'CLICK_APPLY',
  fillForm: 'FILL_FORM',
  submitForm: 'SUBMIT_FORM',
  mountSom: 'MOUNT_SOM',
  unmountSom: 'UNMOUNT_SOM',
  executeSom: 'EXECUTE_SOM',
  captureTabSom: 'CAPTURE_TAB_SOM',
  resolveActionTargets: 'RESOLVE_ACTION_TARGETS',
  waitSettleEvidence: 'WAIT_SETTLE_EVIDENCE',
  cdpExecuteActions: 'CDP_EXECUTE_ACTIONS'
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
  maxFeedCards: 40
};

export const TIMINGS = {
  portalConfigTtlMs: 60 * 60 * 1000,
  batchCooldownBaseMs: 12000,
  batchCooldownJitterMs: 10000,
  tabNavigationTimeoutMs: 10000,
  domWaitTimeoutMs: 1800
};
