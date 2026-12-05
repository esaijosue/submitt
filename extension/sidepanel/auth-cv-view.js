import {
  DEFAULT_API_BASE,
  ENDPOINTS,
  MSG_TYPES,
  STORAGE_KEYS,
  WEB_ROUTES
} from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { ApiError, apiFetch } from '../shared/api.js';
import { escapeHtml, readFileAsBase64, validatePdfFile } from '../shared/dom-utils.js';
import { els, resetSessionState, sendTabCommand, showView, state } from './state.js';
import { appendFeedCard } from './feed-renderer.js';

function setInputIfIdle(inputEl, nextVal) {
  if (!inputEl || document.activeElement === inputEl) return;
  inputEl.value = nextVal;
}

function hydratePrefsUI() {
  const p = state.preferences || {};
  setInputIfIdle(els.prefSalary, p.expectedSalaryPen ?? '');
  if (els.prefPhone) setInputIfIdle(els.prefPhone, state.profile?.phone || '');
  if (els.prefRequireSalary && document.activeElement !== els.prefRequireSalary) {
    els.prefRequireSalary.checked = Boolean(p.requirePublishedSalary);
  }
  setInputIfIdle(els.prefDistrict, p.district || '');
  setInputIfIdle(els.prefAvailability, p.availability || SP_COPY.common.defaultAvailability);
  setInputIfIdle(els.prefMinMatch, p.minMatchScore ?? 55);
  if (els.prefRequired) setInputIfIdle(els.prefRequired, (p.requiredKeywords || []).join(', '));
  setInputIfIdle(els.prefExcluded, (p.excludedKeywords || []).join(', '));
  els.profileSummaryTag.textContent = state.profile?.fullName || state.user?.fullName || SP_COPY.common.profileTitle;

  const pdfLabel = state.hasPdf ? SP_COPY.cv.viewPdf : SP_COPY.cv.viewCv;
  const skills = (state.profile?.skills || []).slice(0, 4).join(', ');
  els.spCvFileName.textContent = state.cvFileName || SP_COPY.cv.loadedLabel;
  els.spCvSummary.textContent = state.profile?.headline || (skills ? SP_COPY.cv.skillsSummary(skills) : SP_COPY.cv.profileReady);
  els.spViewPdfBtn.classList.toggle('hidden', !state.hasPdf);
  els.spViewPdfBtn.textContent = pdfLabel;

  if (els.learnedFactsBlock && els.learnedFactsList) {
    const facts = Array.isArray(p.learnedFacts) ? p.learnedFacts : [];
    els.learnedFactsBlock.classList.toggle('hidden', facts.length === 0);
    els.learnedFactsList.innerHTML = facts
      .map((fact, idx) => `
        <div class="learned-fact-row">
          <span class="learned-fact-text">${escapeHtml(fact)}</span>
          <button type="button" class="learned-fact-del" data-fact-idx="${idx}" title="${escapeHtml(SP_COPY.prefs.learnedFactDeleteTitle)}" aria-label="${escapeHtml(SP_COPY.prefs.learnedFactDeleteTitle)}">×</button>
        </div>
      `)
      .join('');
  }
}

function setCvUploadingState(loading, message = '', tone = 'loading') {
  els.cvFileInput.disabled = loading;
  els.cvDropIcon?.classList.toggle('hidden', loading);
  els.cvDropSpinner?.classList.toggle('hidden', !loading);
  els.cvDropTitle.textContent = loading ? SP_COPY.cv.uploadingTitle : SP_COPY.cv.idleTitle;
  els.cvDropSub.textContent = loading ? SP_COPY.cv.uploadingSub : SP_COPY.cv.idleSub;
  if (message) {
    els.cvStatus.textContent = message;
    els.cvStatus.className = `status-banner ${tone}`;
    els.cvStatus.classList.remove('hidden');
  } else {
    els.cvStatus.classList.add('hidden');
  }
}

export function createSessionController({ onRefreshTabState }) {
  let spAuthMode = 'login';
  let cvReloadTimer = null;
  let prefsMsgTimer = null;
  let sseSource = null;
  let sseKey = '';
  let sseRetryTimer = null;
  let sseRetryAttempt = 0;

  function closeRealtimeStream() {
    if (sseRetryTimer) {
      clearTimeout(sseRetryTimer);
      sseRetryTimer = null;
    }
    if (sseSource) {
      sseSource.close();
      sseSource = null;
    }
    sseKey = '';
  }

  async function connectRealtimeStream() {
    if (!state.token || !state.apiBase || typeof EventSource !== 'function') {
      closeRealtimeStream();
      return;
    }
    const nextKey = `${state.apiBase}|${state.token}`;
    if (sseSource && sseKey === nextKey && sseSource.readyState !== 2) return;
    closeRealtimeStream();
    sseKey = nextKey;
    try {
      const { ticket } = await apiFetch(state.apiBase, state.token, ENDPOINTS.eventsTicket, { method: 'POST' });
      if (sseKey !== nextKey || !ticket) return;
      const streamUrl = `${state.apiBase.replace(/\/$/, '')}${ENDPOINTS.events}?ticket=${encodeURIComponent(ticket)}`;
      sseSource = new EventSource(streamUrl);
      sseSource.addEventListener('open', () => {
        sseRetryAttempt = 0;
      });
      sseSource.addEventListener('sync', () => {
        if (!state.isRunning) {
          loadSession({ skipWebPull: true, preserveView: true });
        }
      });
      sseSource.addEventListener('error', () => {
        // Tickets are single-use; close and fetch a fresh ticket with backoff instead of letting EventSource spin on a dead ticket.
        if (sseSource) {
          sseSource.close();
          sseSource = null;
        }
        sseKey = '';
        if (state.token && !sseRetryTimer) {
          const delayMs = Math.min(30_000, 2000 * Math.pow(2, sseRetryAttempt));
          sseRetryAttempt = Math.min(4, sseRetryAttempt + 1);
          sseRetryTimer = setTimeout(() => {
            sseRetryTimer = null;
            connectRealtimeStream();
          }, delayMs);
        }
      });
    } catch {
      if (sseKey === nextKey) sseKey = '';
    }
  }

  function setSpAuthMode(mode) {
    spAuthMode = mode;
    els.spTabLogin?.classList.toggle('active', mode === 'login');
    els.registerBtn?.classList.toggle('active', mode === 'register');
    els.spAuthTitle.textContent = mode === 'login' ? SP_COPY.auth.loginHeading : SP_COPY.auth.registerHeading;
  }

  async function loadSession({ skipWebPull = false, preserveView = false } = {}) {
    const mySeq = ++state.sessionSeq;
    const stored = await chrome.storage.local.get([STORAGE_KEYS.authToken, STORAGE_KEYS.apiBase]);
    if (mySeq !== state.sessionSeq) return;

    state.apiBase = stored[STORAGE_KEYS.apiBase] || DEFAULT_API_BASE;
    state.token = stored[STORAGE_KEYS.authToken] || null;

    if (!state.token && !skipWebPull) {
      const pulled = await chrome.runtime.sendMessage({ type: MSG_TYPES.pullWebAuth }).catch(() => null);
      if (mySeq !== state.sessionSeq) return;
      if (pulled?.ok && pulled.token) {
        state.token = pulled.token;
      }
    }

    if (!state.token) {
      closeRealtimeStream();
      resetSessionState();
      showView('auth');
      return;
    }

    try {
      const me = await apiFetch(state.apiBase, state.token, ENDPOINTS.me);
      if (mySeq !== state.sessionSeq) return;

      state.user = me.user;
      state.profile = me.profile;
      state.preferences = me.preferences;
      state.cvFileName = me.cvFileName;
      state.hasPdf = Boolean(me.hasPdf);
      state.todayCount = Number(me.todayCount || 0);
      state.dailyLimit = Number(me.user?.dailyLimit || 0);

      els.creditsPill.textContent = SP_COPY.common.creditsSuffix(me.user.creditsBalance);
      els.creditsPill.classList.remove('hidden');

      connectRealtimeStream();

      if (!state.profile) {
        showView('onboarding');
        return;
      }

      hydratePrefsUI();
      const inSettings = !els.settingsView.classList.contains('hidden');
      if (!preserveView || (!inSettings && els.workspaceView.classList.contains('hidden'))) {
        showView('workspace');
      }
      if (!inSettings) {
        await onRefreshTabState();
      }
    } catch (err) {
      if (mySeq !== state.sessionSeq) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await chrome.storage.local.remove([STORAGE_KEYS.authToken]);
        resetSessionState();
        showView('auth');
        return;
      }
      if (!(err instanceof ApiError) || err.status >= 500) {
        els.creditsPill.classList.add('hidden');
        if (els.offlineDesc) {
          els.offlineDesc.textContent = err instanceof ApiError ? err.message : SP_COPY.offline.body(state.apiBase);
        }
        showView('offline');
        return;
      }
      showView('auth');
      els.authError.textContent = err.message;
      els.authError.classList.remove('hidden');
    }
  }

  async function performLogout() {
    state.sessionSeq += 1;
    closeRealtimeStream();
    await chrome.runtime.sendMessage({ type: MSG_TYPES.clearAuth, propagateWeb: true }).catch(() => {});
    await chrome.storage.local.remove([STORAGE_KEYS.authToken]);
    resetSessionState();
    showView('auth');
  }

  async function submitAuth(endpoint) {
    els.authError.classList.add('hidden');
    try {
      const data = await apiFetch(state.apiBase, null, endpoint, {
        method: 'POST',
        body: JSON.stringify({
          email: els.authEmail.value.trim(),
          password: els.authPassword.value
        })
      });
      await chrome.storage.local.set({ [STORAGE_KEYS.authToken]: data.token });
      await loadSession({ skipWebPull: true });
    } catch (err) {
      els.authError.textContent = err instanceof ApiError ? err.message : SP_COPY.offline.body(state.apiBase);
      els.authError.classList.remove('hidden');
    }
  }

  function bindAuthAndProfileEvents() {
    els.spTabLogin?.addEventListener('click', () => setSpAuthMode('login'));
    els.registerBtn.addEventListener('click', () => setSpAuthMode('register'));

    els.authForm.addEventListener('submit', (e) => {
      e.preventDefault();
      submitAuth(spAuthMode === 'login' ? ENDPOINTS.login : ENDPOINTS.register);
    });

    els.webSyncBtn.addEventListener('click', async () => {
      const pulled = await chrome.runtime.sendMessage({ type: MSG_TYPES.pullWebAuth }).catch(() => null);
      if (pulled?.ok) {
        await loadSession({ skipWebPull: true });
        return;
      }
      chrome.tabs.create({ url: `${state.apiBase}${WEB_ROUTES.login}?${WEB_ROUTES.extAuthQuery}` });
    });

    els.spGoogleBtn?.addEventListener('click', () => {
      chrome.tabs.create({ url: `${state.apiBase}${ENDPOINTS.googleStart}?${WEB_ROUTES.extAuthQuery}` });
    });

    els.openWebBtn.addEventListener('click', () => {
      const target = state.token
        ? `${state.apiBase}${WEB_ROUTES.account}#ext_token=${encodeURIComponent(state.token)}`
        : `${state.apiBase}${WEB_ROUTES.login}`;
      chrome.tabs.create({ url: target });
    });

    const openCvViewerInWeb = () => {
      if (!state.token) return;
      chrome.tabs.create({
        url: `${state.apiBase}${WEB_ROUTES.account}?${WEB_ROUTES.accountPdfViewQuery}#ext_token=${encodeURIComponent(state.token)}`
      });
    };

    els.spViewPdfBtn.addEventListener('click', openCvViewerInWeb);

    els.toggleSettingsBtn.addEventListener('click', () => {
      const inSettings = !els.settingsView.classList.contains('hidden');
      showView(inSettings ? 'workspace' : 'settings');
      if (!inSettings && state.token && !state.isRunning) {
        loadSession({ skipWebPull: true, preserveView: true });
      }
    });

    els.closeSettingsBtn.addEventListener('click', () => showView('workspace'));
    els.reuploadCvBtn.addEventListener('click', () => showView('onboarding'));
    els.cancelOnboardingBtn?.addEventListener('click', () => showView('workspace'));

    async function handlePortalProfileSync(statusBanner) {
      const targetTab = state.activeTab?.id ? state.activeTab : (await chrome.tabs.query({ active: true, currentWindow: true }))?.[0];
      const url = targetTab?.url || '';
      const portalName = /computrabajo/i.test(url) ? 'computrabajo' : (/bumeran/i.test(url) ? 'bumeran' : '');
      if (!targetTab?.id || !portalName) {
        if (statusBanner) {
          statusBanner.textContent = SP_COPY.apply.syncPortalNeedPage;
          statusBanner.className = 'status-banner err';
          statusBanner.classList.remove('hidden');
        }
        return;
      }

      if (statusBanner) {
        statusBanner.textContent = SP_COPY.apply.syncPortalRunning;
        statusBanner.className = 'status-banner loading';
        statusBanner.classList.remove('hidden');
      }
      try {
        const snap = await sendTabCommand(targetTab.id, { type: MSG_TYPES.getPageSnapshot, includeFullText: true });
        const portalText = `${snap?.digest?.title || ''}\n${snap?.digest?.fullText || snap?.digest?.textDigest || ''}`.trim();
        const res = await apiFetch(state.apiBase, state.token, ENDPOINTS.profileMergePortal, {
          method: 'POST',
          body: JSON.stringify({ portalName, portalText })
        });
        state.profile = res.profile;
        state.preferences = res.preferences;
        hydratePrefsUI();
        const doneText = res.syncNote
          ? `${SP_COPY.apply.syncPortalDone} ${res.syncNote}`
          : SP_COPY.apply.syncPortalDone;
        if (statusBanner) {
          statusBanner.textContent = doneText;
          statusBanner.className = 'status-banner ok';
        }
        setTimeout(() => {
          if (statusBanner) {
            showView('workspace');
            onRefreshTabState();
          }
        }, 900);
        return res;
      } catch (err) {
        if (statusBanner) {
          statusBanner.textContent = err.message;
          statusBanner.className = 'status-banner err';
        } else {
          throw err;
        }
      }
    }

    els.syncPortalOnboardingBtn?.addEventListener('click', () => handlePortalProfileSync(els.cvStatus));
    els.syncPortalSettingsBtn?.addEventListener('click', () => handlePortalProfileSync(els.syncPortalSettingsMsg));
    els.contextSyncBtn?.addEventListener('click', async () => {
      if (els.contextSyncBtn.disabled) return;
      els.contextSyncBtn.disabled = true;
      els.contextSyncBtn.textContent = SP_COPY.apply.syncPortalRunning;
      try {
        const res = await handlePortalProfileSync(null);
        const syncMsg = res?.syncNote || SP_COPY.tabState.portalSyncDoneBody;
        appendFeedCard({
          title: SP_COPY.tabState.portalSyncDoneTitle,
          bodyHtml: `<p class="small">${escapeHtml(syncMsg)}</p>`,
          tone: 'ok'
        });
      } catch (err) {
        appendFeedCard({
          title: SP_COPY.apply.actionFailedTitle,
          bodyHtml: `<p class="small">${escapeHtml(err?.message || SP_COPY.apply.readError)}</p>`,
          tone: 'error'
        });
      } finally {
        els.contextSyncBtn.disabled = false;
        els.contextSyncBtn.textContent = SP_COPY.tabState.portalSyncBtn;
      }
    });

    els.spLogoutBtn.addEventListener('click', performLogout);
    els.offlineLogoutBtn?.addEventListener('click', performLogout);

    els.offlineRetryBtn?.addEventListener('click', async () => {
      if (els.offlineRetryBtn.disabled) return;
      els.offlineRetryBtn.disabled = true;
      els.offlineRetryBtn.textContent = SP_COPY.offline.retrying;
      try {
        await loadSession({ skipWebPull: true });
      } finally {
        els.offlineRetryBtn.disabled = false;
        els.offlineRetryBtn.textContent = SP_COPY.offline.retryBtn;
      }
    });

    els.cvFileInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const check = validatePdfFile(file);
      if (!check.ok) {
        setCvUploadingState(false, check.error, 'err');
        e.target.value = '';
        return;
      }

      clearTimeout(cvReloadTimer);
      setCvUploadingState(true, SP_COPY.cv.processingFile(file.name), 'loading');
      try {
        const pdfBase64 = await readFileAsBase64(file);
        await apiFetch(state.apiBase, state.token, ENDPOINTS.profileCv, {
          method: 'POST',
          body: JSON.stringify({ fileName: file.name, pdfBase64 })
        });
        setCvUploadingState(false, SP_COPY.cv.uploadDone, 'ok');
        chrome.runtime.sendMessage({ type: MSG_TYPES.notifyWebProfileUpdated }).catch(() => {});
        const uploadedName = file.name;
        cvReloadTimer = setTimeout(async () => {
          await loadSession({ skipWebPull: true });
          appendFeedCard({
            title: SP_COPY.cv.feedDoneTitle,
            bodyHtml: `<p class="small">${SP_COPY.cv.feedDoneBody(escapeHtml(uploadedName))}</p>`,
            tone: 'ok'
          });
        }, 650);
      } catch (err) {
        setCvUploadingState(false, err.message, 'err');
      } finally {
        e.target.value = '';
      }
    });

    els.savePrefsBtn.addEventListener('click', async () => {
      const excludedKeywords = els.prefExcluded.value
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const requiredKeywords = (els.prefRequired?.value || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      clearTimeout(prefsMsgTimer);
      try {
        const res = await apiFetch(state.apiBase, state.token, ENDPOINTS.profile, {
          method: 'PUT',
          body: JSON.stringify({
            profile: {
              phone: els.prefPhone?.value.trim() || ''
            },
            preferences: {
              expectedSalaryPen: els.prefSalary.value ? Number(els.prefSalary.value) : null,
              requirePublishedSalary: Boolean(els.prefRequireSalary?.checked),
              district: els.prefDistrict.value.trim(),
              availability: els.prefAvailability.value.trim() || SP_COPY.common.defaultAvailability,
              minMatchScore: Number(els.prefMinMatch.value || 55),
              excludedKeywords,
              requiredKeywords
            }
          })
        });
        state.profile = res.profile;
        state.preferences = res.preferences;
        chrome.runtime.sendMessage({ type: MSG_TYPES.notifyWebProfileUpdated }).catch(() => {});
        els.prefsMsg.textContent = SP_COPY.common.saved;
        els.prefsMsg.classList.remove('hidden');
        prefsMsgTimer = setTimeout(() => els.prefsMsg.classList.add('hidden'), 2000);
      } catch (err) {
        els.prefsMsg.textContent = err.message;
        els.prefsMsg.classList.remove('hidden');
      }
    });

    els.learnedFactsList?.addEventListener('click', async (e) => {
      const btn = e.target.closest('.learned-fact-del');
      if (!btn || btn.disabled) return;
      const idx = Number(btn.dataset.factIdx);
      const current = Array.isArray(state.preferences?.learnedFacts) ? state.preferences.learnedFacts : [];
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return;

      btn.disabled = true;
      const nextFacts = current.filter((_, i) => i !== idx);
      try {
        const res = await apiFetch(state.apiBase, state.token, ENDPOINTS.profile, {
          method: 'PUT',
          body: JSON.stringify({ preferences: { learnedFacts: nextFacts } })
        });
        state.preferences = res.preferences;
        hydratePrefsUI();
        chrome.runtime.sendMessage({ type: MSG_TYPES.notifyWebProfileUpdated }).catch(() => {});
      } catch (err) {
        btn.disabled = false;
        els.prefsMsg.textContent = err.message;
        els.prefsMsg.classList.remove('hidden');
      }
    });
  }

  return { loadSession, bindAuthAndProfileEvents };
}
