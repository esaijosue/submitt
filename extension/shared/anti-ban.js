import { STORAGE_KEYS } from './constants.js';
import { normalizeOfferUrl } from './dom-utils.js';

export const ANTI_BAN_LIMITS = {
  maxAppliesPerHour: 12,
  waveSize: 5,
  waveRestMinMs: 120_000,
  waveRestMaxMs: 210_000,
  stepCooldownMinMs: 14_000,
  stepCooldownMaxMs: 26_000,
  circuitBreakerMs: 2 * 60 * 60 * 1000,
  skippedUrlTtlMs: 7 * 24 * 60 * 60 * 1000,
  maxSkippedEntries: 400
};

export function randomBetween(minMs, maxMs, rng = Math.random) {
  const low = Math.min(minMs, maxMs);
  const high = Math.max(minMs, maxMs);
  return Math.round(low + rng() * (high - low));
}

export function computeStepCooldownMs(appliedInRun, rng = Math.random) {
  const count = Number(appliedInRun || 0);
  if (count > 0 && count % ANTI_BAN_LIMITS.waveSize === 0) {
    return {
      ms: randomBetween(ANTI_BAN_LIMITS.waveRestMinMs, ANTI_BAN_LIMITS.waveRestMaxMs, rng),
      isWaveRest: true
    };
  }
  return {
    ms: randomBetween(ANTI_BAN_LIMITS.stepCooldownMinMs, ANTI_BAN_LIMITS.stepCooldownMaxMs, rng),
    isWaveRest: false
  };
}

export function pruneAppliedTimestamps(timestamps = [], now = Date.now()) {
  const cutoff = now - 60 * 60 * 1000;
  return (Array.isArray(timestamps) ? timestamps : [])
    .map(Number)
    .filter((ts) => Number.isFinite(ts) && ts >= cutoff && ts <= now + 60_000)
    .sort((a, b) => a - b);
}

export function pruneSkippedMap(rawMap = {}, now = Date.now()) {
  const entries = Object.entries(rawMap && typeof rawMap === 'object' ? rawMap : {})
    .filter(([url, ts]) => Boolean(url) && Number.isFinite(Number(ts)) && now - Number(ts) <= ANTI_BAN_LIMITS.skippedUrlTtlMs)
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, ANTI_BAN_LIMITS.maxSkippedEntries);
  return Object.fromEntries(entries);
}

export function evaluateSafetyGate(state = {}, now = Date.now()) {
  const blockedUntil = Number(state.blockedUntil || 0);
  if (blockedUntil > now) {
    return { ok: false, reason: 'circuit_breaker', waitMs: blockedUntil - now };
  }
  const recent = pruneAppliedTimestamps(state.appliedTimestamps, now);
  if (recent.length >= ANTI_BAN_LIMITS.maxAppliesPerHour) {
    const waitMs = Math.max(60_000, recent[0] + 60 * 60 * 1000 - now);
    return { ok: false, reason: 'hourly_cap', waitMs };
  }
  return {
    ok: true,
    waitMs: 0,
    remainingThisHour: ANTI_BAN_LIMITS.maxAppliesPerHour - recent.length
  };
}

async function readAntiBanState(now = Date.now()) {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return { appliedTimestamps: [], blockedUntil: 0, skippedUrls: {} };
  }
  const stored = await chrome.storage.local.get([STORAGE_KEYS.antiBanState]);
  const raw = stored?.[STORAGE_KEYS.antiBanState] || {};
  return {
    appliedTimestamps: pruneAppliedTimestamps(raw.appliedTimestamps, now),
    blockedUntil: Number(raw.blockedUntil || 0) > now ? Number(raw.blockedUntil) : 0,
    skippedUrls: pruneSkippedMap(raw.skippedUrls, now)
  };
}

async function writeAntiBanState(nextState) {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.set({ [STORAGE_KEYS.antiBanState]: nextState });
}

export async function canApplySafely() {
  const state = await readAntiBanState();
  return evaluateSafetyGate(state);
}

export async function recordAppliedEvent() {
  const now = Date.now();
  const state = await readAntiBanState(now);
  state.appliedTimestamps = pruneAppliedTimestamps([...state.appliedTimestamps, now], now);
  await writeAntiBanState(state);
  return state;
}

export async function triggerCircuitBreaker() {
  const now = Date.now();
  const state = await readAntiBanState(now);
  state.blockedUntil = now + ANTI_BAN_LIMITS.circuitBreakerMs;
  await writeAntiBanState(state);
  return state.blockedUntil;
}

export async function getSkippedUrlsSet() {
  const state = await readAntiBanState();
  return new Set(Object.keys(state.skippedUrls));
}

export async function markUrlSkipped(rawUrl) {
  const cleanUrl = normalizeOfferUrl(rawUrl);
  if (!cleanUrl) return;
  const now = Date.now();
  const state = await readAntiBanState(now);
  state.skippedUrls = pruneSkippedMap({ ...state.skippedUrls, [cleanUrl]: now }, now);
  await writeAntiBanState(state);
}
