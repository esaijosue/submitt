import {
  DEFAULT_API_BASE,
  ENDPOINTS,
  LIMITS,
  MSG_TYPES,
  PORTALS,
  STORAGE_KEYS
} from '../shared/constants.js';
import { SP_COPY } from '../shared/copy.es.js';
import { apiFetch } from '../shared/api.js';
import { evaluateJobLocalFilters, normalizeOfferUrl, normalizePortalSearchUrl } from '../shared/dom-utils.js';
import { abortableSleep, navigateTabAndWait, runAgentJobLoop } from '../shared/agent-core.js';
import {
  canApplySafely,
  computeStepCooldownMs,
  getSkippedUrlsSet,
  markUrlSkipped,
  recordAppliedEvent,
  triggerCircuitBreaker
} from '../shared/anti-ban.js';

export const AUTOPILOT_ALARM = 'submitt-autopilot-tick';
const MAX_SAVED_URLS = 10;
const MAX_PAGES_PER_SEARCH = 2;

const SCHEDULE_PRESETS = {
  interval_4h: { kind: 'interval', hours: 4 },
  interval_6h: { kind: 'interval', hours: 6 },
  interval_12h: { kind: 'interval', hours: 12 },
  interval_24h: { kind: 'interval', hours: 24 },
  daily_0900: { kind: 'daily', hour: 9, minute: 0 },
  daily_1900: { kind: 'daily', hour: 19, minute: 0 }
};

const DEFAULT_CONFIG = {
  enabled: false,
  schedulePreset: 'interval_6h',
  dailyGoal: 10,
  urls: []
};

const DEFAULT_STATE = {
  running: false,
  phase: 'idle',
  statusText: '',
  lastRunAt: null,
  nextRunAt: null,
  lastApplied: 0,
  lastSkipped: 0,
  lastError: ''
};

let activeAbortController = null;
let isCycleRunning = false;

function broadcastAutopilotUpdate(snapshot) {
  chrome.runtime.sendMessage({ type: MSG_TYPES.autopilotUpdated, ...snapshot }).catch(() => {});
}

function sanitizeConfig(raw = {}) {
  const schedulePreset = raw.schedulePreset in SCHEDULE_PRESETS ? raw.schedulePreset : DEFAULT_CONFIG.schedulePreset;
  const dailyGoalNum = Number(raw.dailyGoal);
  const dailyGoal = Number.isFinite(dailyGoalNum)
    ? Math.max(1, Math.min(50, Math.round(dailyGoalNum)))
    : DEFAULT_CONFIG.dailyGoal;

  const seenUrls = new Set();
  const urls = [];
  for (const item of Array.isArray(raw.urls) ? raw.urls : []) {
    const normalized = normalizePortalSearchUrl(item?.url);
    if (!normalized || seenUrls.has(normalized.url)) continue;
    seenUrls.add(normalized.url);
    urls.push({
      ...normalized,
      id: typeof item.id === 'string' && item.id ? item.id.slice(0, 40) : normalized.id,
      label: typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 60) : normalized.label,
      enabled: item.enabled !== false
    });
    if (urls.length >= MAX_SAVED_URLS) break;
  }

  return {
    enabled: Boolean(raw.enabled),
    schedulePreset,
    dailyGoal,
    urls
  };
}

export async function getAutopilotSnapshot() {
  const stored = await chrome.storage.local.get([STORAGE_KEYS.autopilotConfig, STORAGE_KEYS.autopilotState]);
  return {
    config: sanitizeConfig(stored[STORAGE_KEYS.autopilotConfig]),
    state: {
      ...DEFAULT_STATE,
      ...(stored[STORAGE_KEYS.autopilotState] || {}),
      running: isCycleRunning
    }
  };
}

async function updateAutopilotState(patch) {
  const current = await getAutopilotSnapshot();
  const nextState = { ...current.state, ...patch };
  await chrome.storage.local.set({ [STORAGE_KEYS.autopilotState]: nextState });
  broadcastAutopilotUpdate({ config: current.config, state: nextState });
  return nextState;
}

function computeNextScheduleMs(schedulePreset) {
  const spec = SCHEDULE_PRESETS[schedulePreset] || SCHEDULE_PRESETS.interval_6h;
  const jitterMs = Math.floor(Math.random() * 11) * 60_000;
  if (spec.kind === 'interval') {
    const periodMinutes = spec.hours * 60;
    return { when: Date.now() + periodMinutes * 60_000 + jitterMs, periodInMinutes: periodMinutes };
  }
  const target = new Date();
  target.setHours(spec.hour, spec.minute, 0, 0);
  if (target.getTime() <= Date.now() + 60_000) {
    target.setDate(target.getDate() + 1);
  }
  return { when: target.getTime() + jitterMs, periodInMinutes: 24 * 60 };
}

export async function checkCatchUpAutopilotOnStartup() {
  const { config, state } = await getAutopilotSnapshot();
  if (!config.enabled || !config.urls.some((u) => u.enabled)) return null;
  const dueAt = state.nextRunAt ? new Date(state.nextRunAt).getTime() : 0;
  if (dueAt > 0 && dueAt <= Date.now()) {
    const { periodInMinutes } = computeNextScheduleMs(config.schedulePreset);
    const catchUpAt = Date.now() + 45_000;
    await chrome.alarms.clear(AUTOPILOT_ALARM);
    await chrome.alarms.create(AUTOPILOT_ALARM, { when: catchUpAt, periodInMinutes });
    const iso = new Date(catchUpAt).toISOString();
    await updateAutopilotState({ nextRunAt: iso });
    return iso;
  }
  return syncAutopilotAlarm();
}

export async function syncAutopilotAlarm({ forceReset = false } = {}) {
  const { config } = await getAutopilotSnapshot();
  if (!config.enabled || !config.urls.some((u) => u.enabled)) {
    await chrome.alarms.clear(AUTOPILOT_ALARM);
    await updateAutopilotState({ nextRunAt: null });
    return null;
  }
  const { when, periodInMinutes } = computeNextScheduleMs(config.schedulePreset);
  const existing = await chrome.alarms.get(AUTOPILOT_ALARM);
  if (
    !forceReset &&
    existing &&
    Math.round(existing.periodInMinutes || 0) === Math.round(periodInMinutes || 0) &&
    existing.scheduledTime > Date.now() + 10_000
  ) {
    const existingIso = new Date(existing.scheduledTime).toISOString();
    await updateAutopilotState({ nextRunAt: existingIso });
    return existingIso;
  }
  await chrome.alarms.clear(AUTOPILOT_ALARM);
  await chrome.alarms.create(AUTOPILOT_ALARM, { when, periodInMinutes });
  const nextIso = new Date(when).toISOString();
  await updateAutopilotState({ nextRunAt: nextIso });
  return nextIso;
}

export async function saveAutopilotConfig(patch) {
  const current = await getAutopilotSnapshot();
  const merged = sanitizeConfig({ ...current.config, ...(patch || {}) });
  await chrome.storage.local.set({ [STORAGE_KEYS.autopilotConfig]: merged });
  const nextRunAt = await syncAutopilotAlarm({ forceReset: true });
  const updated = await getAutopilotSnapshot();
  updated.state.nextRunAt = nextRunAt;
  broadcastAutopilotUpdate(updated);
  return updated;
}

export async function stopAutopilotRun() {
  if (!isCycleRunning || !activeAbortController) {
    return getAutopilotSnapshot();
  }
  activeAbortController.abort();
  await updateAutopilotState({ running: false, phase: 'idle' });
  return getAutopilotSnapshot();
}

async function waitWithSwKeepalive(ms, signal) {
  const chunkMs = 10_000;
  let remaining = ms;
  while (remaining > 0 && !signal?.aborted) {
    const step = Math.min(chunkMs, remaining);
    await abortableSleep(step, signal);
    remaining -= step;
    if (remaining > 0 && !signal?.aborted) {
      await chrome.runtime.getPlatformInfo().catch(() => null);
    }
  }
}

async function openOrReuseWorkerTab(existingTabId, url) {
  if (existingTabId) {
    try {
      await chrome.tabs.get(existingTabId);
      await navigateTabAndWait(existingTabId, url, activeAbortController?.signal, 1300);
      return existingTabId;
    } catch {
      // Pestaña fue cerrada manualmente; creamos otra
    }
  }
  const tab = await chrome.tabs.create({ url, active: true });
  await navigateTabAndWait(tab.id, url, activeAbortController?.signal, 1400);
  return tab.id;
}

export async function runAutopilotCycle({ trigger = 'manual', sendToTabSafe, observeTabFn, actOnTabFn }) {
  if (isCycleRunning) {
    return { started: false, error: SP_COPY.autopilot.alreadyRunning };
  }

  const safetyGate = await canApplySafely();
  if (!safetyGate.ok) {
    const mins = Math.max(1, Math.ceil(safetyGate.waitMs / 60_000));
    const msg = safetyGate.reason === 'circuit_breaker'
      ? SP_COPY.autopilot.circuitBreakerPaused
      : SP_COPY.autopilot.hourlyCapPaused(mins);
    await updateAutopilotState({
      phase: safetyGate.reason === 'circuit_breaker' ? 'blocked' : 'done',
      statusText: msg
    });
    return { started: false, error: msg };
  }

  const snapshot = await getAutopilotSnapshot();
  const activeUrls = snapshot.config.urls.filter((u) => u.enabled);
  if (!activeUrls.length) {
    await updateAutopilotState({ phase: 'idle', statusText: SP_COPY.autopilot.noUrlsConfigured });
    return { started: false, error: SP_COPY.autopilot.noUrlsConfigured };
  }

  const stored = await chrome.storage.local.get([STORAGE_KEYS.authToken, STORAGE_KEYS.apiBase]);
  const token = stored[STORAGE_KEYS.authToken] || '';
  const apiBase = stored[STORAGE_KEYS.apiBase] || DEFAULT_API_BASE;
  if (!token) {
    await updateAutopilotState({ phase: 'idle', statusText: SP_COPY.autopilot.needAuthOrCv });
    return { started: false, error: SP_COPY.autopilot.needAuthOrCv };
  }

  let me;
  try {
    me = await apiFetch(apiBase, token, ENDPOINTS.me);
  } catch (err) {
    await updateAutopilotState({ phase: 'error', statusText: err?.message || SP_COPY.apply.actionFailedTitle });
    return { started: false, error: err?.message || SP_COPY.apply.actionFailedTitle };
  }

  if (!me?.profile) {
    await updateAutopilotState({ phase: 'idle', statusText: SP_COPY.autopilot.needAuthOrCv });
    return { started: false, error: SP_COPY.autopilot.needAuthOrCv };
  }

  const dailyLimit = Number(me.user?.dailyLimit ?? 0);
  const todayCount = Number(me.todayCount || 0);
  const creditsBalance = Number(me.user?.creditsBalance || 0);
  const remainingDaily = Math.max(0, dailyLimit - todayCount);
  const budget = Math.min(snapshot.config.dailyGoal, remainingDaily, creditsBalance);

  if (budget <= 0) {
    await updateAutopilotState({ phase: 'done', statusText: SP_COPY.autopilot.noQuotaOrCredits });
    return { started: false, error: SP_COPY.autopilot.noQuotaOrCredits };
  }

  isCycleRunning = true;
  activeAbortController = new AbortController();
  const signal = activeAbortController.signal;
  let appliedCount = 0;
  let skippedCount = 0;
  let workerTabId = null;
  let blockedReason = '';

  await updateAutopilotState({
    running: true,
    phase: 'running',
    lastError: '',
    statusText: SP_COPY.autopilot.openingSearch(activeUrls[0].label, 1, activeUrls.length)
  });

  try {
    for (let uIdx = 0; uIdx < activeUrls.length; uIdx++) {
      if (signal.aborted || appliedCount >= budget || blockedReason) break;
      const searchEntry = activeUrls[uIdx];
      let pageUrl = searchEntry.url;

      for (let pageNum = 1; pageNum <= MAX_PAGES_PER_SEARCH; pageNum++) {
        if (signal.aborted || appliedCount >= budget || blockedReason || !pageUrl) break;

        await updateAutopilotState({
          running: true,
          statusText: SP_COPY.autopilot.openingSearch(searchEntry.label, uIdx + 1, activeUrls.length)
        });
        workerTabId = await openOrReuseWorkerTab(workerTabId, pageUrl);
        if (signal.aborted) break;

        const [listRes, skippedSeenSet] = await Promise.all([
          sendToTabSafe(workerTabId, { type: MSG_TYPES.scanOfferLinks }).catch(() => null),
          getSkippedUrlsSet()
        ]);
        const visibleItems = listRes?.items || [];
        const filtered = visibleItems
          .filter((item) => !skippedSeenSet.has(normalizeOfferUrl(item.url)))
          .filter((item) => !evaluateJobLocalFilters(`${item.title} ${item.snippet}`, me.preferences).skip)
          .slice(0, LIMITS.maxBatchJobs);

        for (const item of filtered) {
          if (signal.aborted || appliedCount >= budget || blockedReason) break;

          const stepGate = await canApplySafely();
          if (!stepGate.ok) {
            const mins = Math.max(1, Math.ceil(stepGate.waitMs / 60_000));
            blockedReason = stepGate.reason === 'circuit_breaker'
              ? SP_COPY.autopilot.circuitBreakerPaused
              : SP_COPY.autopilot.hourlyCapPaused(mins);
            break;
          }

          await updateAutopilotState({
            running: true,
            statusText: SP_COPY.autopilot.evaluatingOffer(appliedCount, budget, item.title)
          });
          workerTabId = await openOrReuseWorkerTab(workerTabId, item.url);
          if (signal.aborted) break;

          const out = await runAgentJobLoop({
            tabId: workerTabId,
            portal: searchEntry.portal,
            apiBase,
            token,
            strictMatch: true,
            preferences: me.preferences,
            reviewBeforeSubmit: false,
            interactive: false,
            signal,
            observeTabFn,
            actOnTabFn,
            callbacks: {
              isAborted: () => signal.aborted,
              onApplied: () => {
                chrome.runtime.sendMessage({ type: MSG_TYPES.profileUpdated }).catch(() => {});
              }
            }
          });

          if (out.status === 'applied') {
            appliedCount += 1;
            await recordAppliedEvent();
          } else if (out.status === 'blocked') {
            await triggerCircuitBreaker();
            blockedReason = out.reason || SP_COPY.apply.loginRequiredBody;
            break;
          } else if (out.status === 'stopped') {
            break;
          } else {
            skippedCount += 1;
            await markUrlSkipped(item.url);
          }

          if (!signal.aborted && !blockedReason && appliedCount < budget) {
            const { ms: waitMs, isWaveRest } = computeStepCooldownMs(out.status === 'applied' ? appliedCount : 0);
            const mins = Math.max(1, Math.ceil(waitMs / 60_000));
            await updateAutopilotState({
              running: true,
              statusText: isWaveRest
                ? SP_COPY.autopilot.waveCooldownStep(appliedCount, budget, mins)
                : SP_COPY.autopilot.cooldownStep(appliedCount, budget)
            });
            await waitWithSwKeepalive(waitMs, signal);
          }
        }

        pageUrl = listRes?.nextPageUrl || '';
      }
    }

    const finalPhase = blockedReason ? 'blocked' : 'done';
    const finalText = signal.aborted
      ? SP_COPY.autopilot.stoppedSummary(appliedCount, skippedCount)
      : blockedReason
        ? SP_COPY.autopilot.blockedSummary(blockedReason)
        : SP_COPY.autopilot.doneSummary(appliedCount, skippedCount);

    await updateAutopilotState({
      running: false,
      phase: finalPhase,
      lastRunAt: new Date().toISOString(),
      lastApplied: appliedCount,
      lastSkipped: skippedCount,
      lastError: blockedReason || '',
      statusText: finalText
    });
    if (appliedCount > 0) {
      chrome.runtime.sendMessage({ type: MSG_TYPES.profileUpdated }).catch(() => {});
    }
    return { started: true, trigger, appliedCount, skippedCount, blockedReason };
  } catch (err) {
    await updateAutopilotState({
      running: false,
      phase: 'error',
      lastRunAt: new Date().toISOString(),
      lastApplied: appliedCount,
      lastSkipped: skippedCount,
      lastError: err?.message || SP_COPY.apply.actionFailedTitle,
      statusText: err?.message || SP_COPY.apply.actionFailedTitle
    });
    return { started: true, error: err?.message || SP_COPY.apply.actionFailedTitle };
  } finally {
    isCycleRunning = false;
    activeAbortController = null;
  }
}
