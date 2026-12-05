import { DEFAULT_API_BASE, MSG_TYPES } from '../shared/constants.js';

export const els = {
  authView: document.getElementById('authView'),
  offlineView: document.getElementById('offlineView'),
  onboardingView: document.getElementById('onboardingView'),
  settingsView: document.getElementById('settingsView'),
  workspaceView: document.getElementById('workspaceView'),

  offlineDesc: document.getElementById('offlineDesc'),
  offlineRetryBtn: document.getElementById('offlineRetryBtn'),
  offlineLogoutBtn: document.getElementById('offlineLogoutBtn'),

  portalBadge: document.getElementById('portalBadge'),
  portalLogoImg: document.getElementById('portalLogoImg'),
  portalPill: document.getElementById('portalPill'),
  creditsPill: document.getElementById('creditsPill'),
  refreshTabBtn: document.getElementById('refreshTabBtn'),
  toggleSettingsBtn: document.getElementById('toggleSettingsBtn'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  openWebBtn: document.getElementById('openWebBtn'),

  authForm: document.getElementById('authForm'),
  authEmail: document.getElementById('authEmail'),
  authPassword: document.getElementById('authPassword'),
  spTabLogin: document.getElementById('spTabLogin'),
  spAuthTitle: document.getElementById('spAuthTitle'),
  registerBtn: document.getElementById('registerBtn'),
  spGoogleBtn: document.getElementById('spGoogleBtn'),
  webSyncBtn: document.getElementById('webSyncBtn'),
  authError: document.getElementById('authError'),

  cvFileInput: document.getElementById('cvFileInput'),
  cvDropIcon: document.getElementById('cvDropIcon'),
  cvDropSpinner: document.getElementById('cvDropSpinner'),
  cvDropTitle: document.getElementById('cvDropTitle'),
  cvDropSub: document.getElementById('cvDropSub'),
  cvStatus: document.getElementById('cvStatus'),
  cancelOnboardingBtn: document.getElementById('cancelOnboardingBtn'),

  noPortalState: document.getElementById('noPortalState'),
  jobCard: document.getElementById('jobCard'),
  batchCard: document.getElementById('batchCard'),
  batchTitle: document.getElementById('batchTitle'),
  reviewCheckRow: document.getElementById('reviewCheckRow'),
  batchAutoSendCheck: document.getElementById('batchAutoSendCheck'),

  contextStateLabel: document.getElementById('contextStateLabel'),
  contextTitle: document.getElementById('contextTitle'),
  contextSub: document.getElementById('contextSub'),
  matchBadge: document.getElementById('matchBadge'),
  contextSyncBtn: document.getElementById('contextSyncBtn'),
  applyCurrentBtn: document.getElementById('applyCurrentBtn'),
  runControlsRow: document.getElementById('runControlsRow'),
  pauseRunBtn: document.getElementById('pauseRunBtn'),
  cancelRunBtn: document.getElementById('cancelRunBtn'),
  runListBtn: document.getElementById('runListBtn'),
  stopRunBtn: document.getElementById('stopRunBtn'),

  autopilotCard: document.getElementById('autopilotCard'),
  autopilotStatusLine: document.getElementById('autopilotStatusLine'),
  autopilotStatusPill: document.getElementById('autopilotStatusPill'),
  autopilotToggleBodyBtn: document.getElementById('autopilotToggleBodyBtn'),
  autopilotBody: document.getElementById('autopilotBody'),
  autopilotAddCurrentBtn: document.getElementById('autopilotAddCurrentBtn'),
  autopilotManualUrl: document.getElementById('autopilotManualUrl'),
  autopilotAddUrlBtn: document.getElementById('autopilotAddUrlBtn'),
  autopilotUrlsList: document.getElementById('autopilotUrlsList'),
  autopilotDailyGoal: document.getElementById('autopilotDailyGoal'),
  autopilotScheduleSelect: document.getElementById('autopilotScheduleSelect'),
  autopilotEnabledCheck: document.getElementById('autopilotEnabledCheck'),
  autopilotError: document.getElementById('autopilotError'),
  autopilotRunNowBtn: document.getElementById('autopilotRunNowBtn'),
  autopilotStopBtn: document.getElementById('autopilotStopBtn'),

  prefSalary: document.getElementById('prefSalary'),
  prefPhone: document.getElementById('prefPhone'),
  prefRequireSalary: document.getElementById('prefRequireSalary'),
  prefDistrict: document.getElementById('prefDistrict'),
  prefAvailability: document.getElementById('prefAvailability'),
  prefMinMatch: document.getElementById('prefMinMatch'),
  prefRequired: document.getElementById('prefRequired'),
  prefExcluded: document.getElementById('prefExcluded'),
  learnedFactsBlock: document.getElementById('learnedFactsBlock'),
  learnedFactsList: document.getElementById('learnedFactsList'),
  savePrefsBtn: document.getElementById('savePrefsBtn'),
  reuploadCvBtn: document.getElementById('reuploadCvBtn'),
  syncPortalOnboardingBtn: document.getElementById('syncPortalOnboardingBtn'),
  syncPortalSettingsBtn: document.getElementById('syncPortalSettingsBtn'),
  syncPortalSettingsMsg: document.getElementById('syncPortalSettingsMsg'),
  spCvFileName: document.getElementById('spCvFileName'),
  spCvSummary: document.getElementById('spCvSummary'),
  spViewPdfBtn: document.getElementById('spViewPdfBtn'),
  prefsMsg: document.getElementById('prefsMsg'),
  profileSummaryTag: document.getElementById('profileSummaryTag'),
  spLogoutBtn: document.getElementById('spLogoutBtn'),

  feedContainer: document.getElementById('feedContainer')
};

export const state = {
  apiBase: DEFAULT_API_BASE,
  token: null,
  user: null,
  profile: null,
  preferences: null,
  cvFileName: null,
  hasPdf: false,
  todayCount: 0,
  dailyLimit: 0,
  activeTab: null,
  tabInfo: null,
  lastContextUrl: '',
  isRunning: false,
  abortBatch: false,
  refreshSeq: 0,
  sessionSeq: 0,
  batchResolveWaiter: null,
  batchAbortController: null,
  activeRunController: null
};

export function showView(name) {
  els.authView.classList.toggle('hidden', name !== 'auth');
  els.offlineView?.classList.toggle('hidden', name !== 'offline');
  els.onboardingView.classList.toggle('hidden', name !== 'onboarding');
  els.settingsView.classList.toggle('hidden', name !== 'settings');
  els.workspaceView.classList.toggle('hidden', name !== 'workspace');

  if (els.cancelOnboardingBtn) {
    els.cancelOnboardingBtn.classList.toggle('hidden', !(name === 'onboarding' && state.profile));
  }

  const loggedIn = Boolean(state.user) && (name === 'workspace' || name === 'settings' || (name === 'onboarding' && state.profile));
  els.refreshTabBtn.classList.toggle('hidden', name !== 'workspace');
  els.toggleSettingsBtn.classList.toggle('hidden', !loggedIn);
}

export async function sendTabCommand(tabId, payload) {
  return chrome.runtime.sendMessage({
    type: MSG_TYPES.tabCommand,
    tabId,
    payload
  });
}

export async function agentObserveTab(tabId) {
  return chrome.runtime.sendMessage({
    type: MSG_TYPES.agentObserve,
    tabId
  });
}

export async function agentActOnTab(tabId, actions, refs) {
  return chrome.runtime.sendMessage({
    type: MSG_TYPES.agentAct,
    tabId,
    actions,
    refs
  });
}

export function resetSessionState() {
  state.token = null;
  state.user = null;
  state.profile = null;
  state.preferences = null;
  state.cvFileName = null;
  state.hasPdf = false;
  state.todayCount = 0;
  state.dailyLimit = 0;
  state.tabInfo = null;
  state.lastContextUrl = '';
  els.creditsPill.classList.add('hidden');
  els.creditsPill.textContent = '0';
  els.feedContainer.innerHTML = '';
}
