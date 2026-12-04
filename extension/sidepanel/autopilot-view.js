import { MSG_TYPES } from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { escapeHtml, normalizePortalSearchUrl } from '../shared/dom-utils.js';
import { els, state } from './state.js';

let currentSnapshot = {
  config: { enabled: false, schedulePreset: 'interval_6h', dailyGoal: 10, urls: [] },
  state: { running: false, phase: 'idle', statusText: '', nextRunAt: null }
};

function formatNextRun(iso) {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function renderAutopilotCard() {
  if (!els.autopilotCard) return;
  const { config, state: apState } = currentSnapshot;
  const isRunning = Boolean(apState.running);

  if (els.autopilotStatusPill) {
    if (isRunning) {
      els.autopilotStatusPill.textContent = SP_COPY.autopilot.statusRunning;
      els.autopilotStatusPill.className = 'pill pill-accent';
    } else if (apState.phase === 'blocked') {
      els.autopilotStatusPill.textContent = SP_COPY.autopilot.statusBlocked;
      els.autopilotStatusPill.className = 'pill pill-warn';
    } else if (config.enabled && config.urls.some((u) => u.enabled)) {
      els.autopilotStatusPill.textContent = SP_COPY.autopilot.statusActive;
      els.autopilotStatusPill.className = 'pill pill-ok';
    } else {
      els.autopilotStatusPill.textContent = SP_COPY.autopilot.statusPaused;
      els.autopilotStatusPill.className = 'pill pill-neutral';
    }
  }

  if (els.autopilotStatusLine) {
    const nextStr = config.enabled && !isRunning ? formatNextRun(apState.nextRunAt) : '';
    const line = apState.statusText
      || (nextStr ? SP_COPY.autopilot.nextRunPrefix(nextStr) : SP_COPY.autopilot.statusOffHint);
    els.autopilotStatusLine.textContent = line;
  }

  if (els.autopilotEnabledCheck && document.activeElement !== els.autopilotEnabledCheck) {
    els.autopilotEnabledCheck.checked = Boolean(config.enabled);
  }
  if (els.autopilotDailyGoal && document.activeElement !== els.autopilotDailyGoal) {
    els.autopilotDailyGoal.value = String(config.dailyGoal || 10);
  }
  if (els.autopilotScheduleSelect && document.activeElement !== els.autopilotScheduleSelect) {
    els.autopilotScheduleSelect.value = config.schedulePreset || 'interval_6h';
  }

  if (els.autopilotUrlsList) {
    if (!config.urls.length) {
      els.autopilotUrlsList.innerHTML = `<p class="muted small">${escapeHtml(SP_COPY.autopilot.emptyUrlsHint)}</p>`;
    } else {
      els.autopilotUrlsList.innerHTML = config.urls
        .map((item, idx) => `
          <div class="autopilot-url-row">
            <label class="autopilot-url-check">
              <input type="checkbox" class="autopilot-url-toggle" data-url-idx="${idx}" ${item.enabled ? 'checked' : ''} />
              <span class="autopilot-url-label" title="${escapeHtml(item.url)}">${escapeHtml(item.label)}</span>
            </label>
            <button type="button" class="learned-fact-del autopilot-url-del" data-url-idx="${idx}" title="${escapeHtml(SP_COPY.autopilot.removeUrlTitle)}" aria-label="${escapeHtml(SP_COPY.autopilot.removeUrlTitle)}">×</button>
          </div>
        `)
        .join('');
    }
  }

  if (els.autopilotRunNowBtn && els.autopilotStopBtn) {
    els.autopilotRunNowBtn.classList.toggle('hidden', isRunning);
    els.autopilotStopBtn.classList.toggle('hidden', !isRunning);
    els.autopilotRunNowBtn.disabled = state.isRunning || !config.urls.some((u) => u.enabled);
  }
}

async function saveConfigPatch(patch) {
  const res = await chrome.runtime.sendMessage({
    type: MSG_TYPES.autopilotSaveConfig,
    config: { ...currentSnapshot.config, ...patch }
  });
  if (res?.ok) {
    currentSnapshot = { config: res.config, state: res.state };
    renderAutopilotCard();
  }
}

export async function refreshAutopilotView() {
  const res = await chrome.runtime.sendMessage({ type: MSG_TYPES.autopilotGetState }).catch(() => null);
  if (res?.ok) {
    currentSnapshot = { config: res.config, state: res.state };
    renderAutopilotCard();
  }
}

export function bindAutopilotEvents() {
  els.autopilotToggleBodyBtn?.addEventListener('click', () => {
    const isCollapsed = els.autopilotBody?.classList.contains('hidden');
    els.autopilotBody?.classList.toggle('hidden', !isCollapsed);
    els.autopilotToggleBodyBtn.textContent = isCollapsed
      ? SP_COPY.autopilot.toggleCloseBtn
      : SP_COPY.autopilot.toggleOpenBtn;
  });

  els.autopilotAddCurrentBtn?.addEventListener('click', async () => {
    els.autopilotError?.classList.add('hidden');
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const parsed = normalizePortalSearchUrl(activeTab?.url || '');
    if (!parsed) {
      if (els.autopilotError) {
        els.autopilotError.textContent = SP_COPY.autopilot.invalidPortalUrl;
        els.autopilotError.classList.remove('hidden');
      }
      return;
    }
    if (currentSnapshot.config.urls.length >= 10) {
      if (els.autopilotError) {
        els.autopilotError.textContent = SP_COPY.autopilot.maxUrlsReached;
        els.autopilotError.classList.remove('hidden');
      }
      return;
    }
    const urls = [...currentSnapshot.config.urls.filter((u) => u.url !== parsed.url), parsed];
    await saveConfigPatch({ urls });
  });

  els.autopilotAddUrlBtn?.addEventListener('click', async () => {
    els.autopilotError?.classList.add('hidden');
    if (currentSnapshot.config.urls.length >= 10) {
      if (els.autopilotError) {
        els.autopilotError.textContent = SP_COPY.autopilot.maxUrlsReached;
        els.autopilotError.classList.remove('hidden');
      }
      return;
    }
    const parsed = normalizePortalSearchUrl(els.autopilotManualUrl?.value || '');
    if (!parsed) {
      if (els.autopilotError) {
        els.autopilotError.textContent = SP_COPY.autopilot.invalidPortalUrl;
        els.autopilotError.classList.remove('hidden');
      }
      return;
    }
    if (els.autopilotManualUrl) els.autopilotManualUrl.value = '';
    const urls = [...currentSnapshot.config.urls.filter((u) => u.url !== parsed.url), parsed];
    await saveConfigPatch({ urls });
  });

  els.autopilotUrlsList?.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('.autopilot-url-del');
    if (delBtn) {
      const idx = Number(delBtn.dataset.urlIdx);
      const urls = currentSnapshot.config.urls.filter((_, i) => i !== idx);
      await saveConfigPatch({ urls });
      return;
    }
    const toggle = e.target.closest('.autopilot-url-toggle');
    if (toggle) {
      const idx = Number(toggle.dataset.urlIdx);
      const urls = currentSnapshot.config.urls.map((u, i) => (i === idx ? { ...u, enabled: toggle.checked } : u));
      await saveConfigPatch({ urls });
    }
  });

  const saveControls = () => saveConfigPatch({
    enabled: Boolean(els.autopilotEnabledCheck?.checked),
    dailyGoal: Number(els.autopilotDailyGoal?.value || 10),
    schedulePreset: els.autopilotScheduleSelect?.value || 'interval_6h'
  });

  els.autopilotEnabledCheck?.addEventListener('change', saveControls);
  els.autopilotDailyGoal?.addEventListener('change', saveControls);
  els.autopilotScheduleSelect?.addEventListener('change', saveControls);

  els.autopilotRunNowBtn?.addEventListener('click', async () => {
    els.autopilotError?.classList.add('hidden');
    await saveControls();
    await chrome.runtime.sendMessage({ type: MSG_TYPES.autopilotRunNow }).catch(() => {});
  });

  els.autopilotStopBtn?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: MSG_TYPES.autopilotStop }).catch(() => {});
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === MSG_TYPES.autopilotUpdated) {
      currentSnapshot = { config: msg.config, state: msg.state };
      renderAutopilotCard();
    }
  });

  refreshAutopilotView();
}
