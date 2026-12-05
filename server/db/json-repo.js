import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { MESSAGES } from '../constants/messages.es.js';
import { httpError } from '../http/errors.js';
import { newId, makePasswordHash } from '../auth/password.js';
import { canonicalizeEmail } from '../auth/email-guard.js';
import {
  BOOTSTRAP_ADMIN_LIMITS,
  FIRST_USER_BOOTSTRAP_LIMITS,
  MAX_PREPARE_CACHE_ENTRIES,
  MAX_TELEMETRY_ALERTS,
  computeCycleExpiryIso,
  computeMetricsSummary,
  defaultPlans,
  defaultPortalConfigs,
  defaultSettings,
  mergePortalConfigDefaults,
  resolveExpiredCycle
} from './defaults.js';

export async function createLocalJsonRepo(config) {
  const dataDir = config.dataDir;
  const storePath = path.join(dataDir, 'store.json');

  async function buildInitialState() {
    const now = new Date().toISOString();
    const users = [];
    if (config.adminBootstrap.email && config.adminBootstrap.password) {
      users.push({
        id: newId('usr'),
        email: config.adminBootstrap.email,
        fullName: BOOTSTRAP_ADMIN_LIMITS.fullName,
        passwordHash: await makePasswordHash(config.adminBootstrap.password),
        role: BOOTSTRAP_ADMIN_LIMITS.role,
        planId: BOOTSTRAP_ADMIN_LIMITS.planId,
        creditsBalance: BOOTSTRAP_ADMIN_LIMITS.creditsBalance,
        dailyLimit: BOOTSTRAP_ADMIN_LIMITS.dailyLimit,
        status: 'active',
        createdAt: now
      });
    }
    return {
      settings: defaultSettings(config),
      plans: defaultPlans(),
      portalConfigs: defaultPortalConfigs(now),
      users,
      profiles: {},
      applications: [],
      payments: [],
      telemetryAlerts: [],
      prepareCache: {},
      jobSpecCache: {},
      creditReservations: {}
    };
  }

  let cache = null;
  let writeQueue = Promise.resolve();

  function persist() {
    const payload = JSON.stringify(cache, null, 2);
    const nextWrite = writeQueue
      .catch(() => {})
      .then(async () => {
        await fsp.mkdir(dataDir, { recursive: true });
        const tmp = `${storePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        await fsp.writeFile(tmp, payload, 'utf8');
        await fsp.rename(tmp, storePath);
      });
    writeQueue = nextWrite;
    return nextWrite;
  }

  async function load() {
    if (cache) return cache;
    await fsp.mkdir(dataDir, { recursive: true });
    if (!fs.existsSync(storePath)) {
      cache = await buildInitialState();
      await persist();
      return cache;
    }
    const raw = await fsp.readFile(storePath, 'utf8');
    cache = JSON.parse(raw);
    return cache;
  }

  await load();

  return {
    engine: 'local_json',
    async close() {
      await writeQueue.catch(() => {});
    },
    async getSettings() {
      return (await load()).settings;
    },
    async updateLlmSettings(llmPatch) {
      const s = await load();
      s.settings.llm = { ...s.settings.llm, ...llmPatch };
      await persist();
      return s.settings.llm;
    },
    async getPlans() {
      const s = await load();
      const freshPlans = defaultPlans();
      if (JSON.stringify(s.plans) !== JSON.stringify(freshPlans)) {
        s.plans = freshPlans;
        await persist();
      }
      return s.plans;
    },
    async getPortalConfigs() {
      const s = await load();
      const { merged, changed } = mergePortalConfigDefaults(s.portalConfigs);
      if (changed) {
        s.portalConfigs = merged;
        await persist();
      }
      return s.portalConfigs;
    },
    async updatePortalConfig(portal, { selectors, enabled }) {
      const s = await load();
      const cur = s.portalConfigs[portal];
      if (!cur) return null;
      cur.selectors = { ...cur.selectors, ...(selectors || {}) };
      if (typeof enabled === 'boolean') cur.enabled = enabled;
      cur.version += 1;
      cur.updatedAt = new Date().toISOString();
      await persist();
      return cur;
    },
    async findUserByEmail(email) {
      const s = await load();
      const user = s.users.find((u) => u.email === email) || null;
      if (!user) return null;
      const freePlan = s.plans.find((p) => p.id === 'free');
      const resetPatch = resolveExpiredCycle(user, freePlan);
      if (resetPatch) {
        Object.assign(user, resetPatch);
        await persist();
      }
      return user;
    },
    async findUserById(id) {
      const s = await load();
      const user = s.users.find((u) => u.id === id) || null;
      if (!user) return null;
      const freePlan = s.plans.find((p) => p.id === 'free');
      const resetPatch = resolveExpiredCycle(user, freePlan);
      if (resetPatch) {
        Object.assign(user, resetPatch);
        await persist();
      }
      return user;
    },
    async countUsers() {
      return (await load()).users.length;
    },
    async createUserWithBootstrap({ id, email, canonicalEmail, fullName, passwordHash, freePlan }) {
      const s = await load();
      const canon = canonicalEmail || canonicalizeEmail(email);
      if (s.users.some((u) => u.email === email || (u.canonicalEmail || canonicalizeEmail(u.email)) === canon)) {
        throw httpError.conflict(MESSAGES.auth.emailAlreadyRegistered);
      }
      const isFirstUser = s.users.length === 0;
      const user = {
        id,
        email,
        canonicalEmail: canon,
        fullName,
        passwordHash,
        googleSub: '',
        role: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.role : 'user',
        planId: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.planId : 'free',
        creditsBalance: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.creditsBalance : freePlan.credits,
        dailyLimit: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.dailyLimit : freePlan.dailyLimit,
        creditsExpiresAt: isFirstUser ? null : computeCycleExpiryIso(),
        status: 'active',
        createdAt: new Date().toISOString()
      };
      s.users.push(user);
      await persist();
      return user;
    },
    async findOrCreateGoogleUser({ id, email, canonicalEmail, fullName, passwordHash, freePlan, googleSub }) {
      const s = await load();
      const canon = canonicalEmail || canonicalizeEmail(email);
      let existing = s.users.find((u) => googleSub && u.googleSub === googleSub);
      if (!existing) {
        existing = s.users.find((u) => u.email === email || (u.canonicalEmail || canonicalizeEmail(u.email)) === canon);
      }
      if (existing) {
        let changed = false;
        if (googleSub && !existing.googleSub) {
          existing.googleSub = googleSub;
          changed = true;
        }
        if (fullName && !existing.fullName) {
          existing.fullName = fullName;
          changed = true;
        }
        if (!existing.canonicalEmail) {
          existing.canonicalEmail = canon;
          changed = true;
        }
        if (changed) await persist();
        return existing;
      }
      const isFirstUser = s.users.length === 0;
      const user = {
        id,
        email,
        canonicalEmail: canon,
        fullName,
        passwordHash,
        googleSub: googleSub || '',
        role: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.role : 'user',
        planId: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.planId : 'free',
        creditsBalance: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.creditsBalance : freePlan.credits,
        dailyLimit: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.dailyLimit : freePlan.dailyLimit,
        creditsExpiresAt: isFirstUser ? null : computeCycleExpiryIso(),
        status: 'active',
        createdAt: new Date().toISOString()
      };
      s.users.push(user);
      await persist();
      return user;
    },
    async deductOneCredit(userId) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u || u.creditsBalance <= 0) return null;
      u.creditsBalance -= 1;
      await persist();
      return u.creditsBalance;
    },
    async adjustUserCredits(userId, delta, { planId, status } = {}) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u) return null;
      u.creditsBalance = Math.max(0, u.creditsBalance + Math.trunc(delta));
      if (planId) u.planId = planId;
      if (status) u.status = status;
      await persist();
      return u;
    },
    async getProfile(userId) {
      return (await load()).profiles[userId] || null;
    },
    async getProfileSummary(userId) {
      const p = (await load()).profiles[userId];
      return p ? { ...p, rawText: '', pdfBase64: '' } : null;
    },
    async updateProfilePreferences(userId, preferences) {
      const s = await load();
      if (!s.profiles[userId]) return;
      s.profiles[userId] = {
        ...s.profiles[userId],
        preferences: preferences || {},
        updatedAt: new Date().toISOString()
      };
      await persist();
    },
    async upsertProfile(userId, profileData) {
      const s = await load();
      s.profiles[userId] = { ...profileData, updatedAt: new Date().toISOString() };
      await persist();
      return s.profiles[userId];
    },
    async countApplicationsToday(userId) {
      const s = await load();
      const todayUtc = new Date().toISOString().slice(0, 10);
      return s.applications.filter(
        (a) => a.userId === userId && String(a.appliedAt || '').startsWith(todayUtc) && a.status !== 'skipped'
      ).length;
    },
    async findAppliedByUrl(userId, jobUrl) {
      if (!jobUrl) return null;
      return (await load()).applications.find((a) => a.userId === userId && a.jobUrl === jobUrl && a.status !== 'skipped') || null;
    },
    async getPrepareCache(key) {
      return (await load()).prepareCache[key] || null;
    },
    async setPrepareCache(key, result) {
      const s = await load();
      s.prepareCache[key] = result;
      const keys = Object.keys(s.prepareCache);
      if (keys.length > MAX_PREPARE_CACHE_ENTRIES) {
        const toDelete = keys.slice(0, keys.length - MAX_PREPARE_CACHE_ENTRIES);
        for (const k of toDelete) delete s.prepareCache[k];
      }
      await persist();
    },
    async getJobSpecCache(urlHash) {
      return (await load()).jobSpecCache?.[urlHash] || null;
    },
    async setJobSpecCache(urlHash, spec) {
      const s = await load();
      if (!s.jobSpecCache) s.jobSpecCache = {};
      s.jobSpecCache[urlHash] = spec;
      const keys = Object.keys(s.jobSpecCache);
      if (keys.length > MAX_PREPARE_CACHE_ENTRIES) {
        const toDelete = keys.slice(0, keys.length - MAX_PREPARE_CACHE_ENTRIES);
        for (const k of toDelete) delete s.jobSpecCache[k];
      }
      await persist();
    },
    async createCreditReservation({ id, userId, jobUrl }) {
      const s = await load();
      if (!s.creditReservations) s.creditReservations = {};
      s.creditReservations[id] = {
        id,
        userId,
        jobUrl: String(jobUrl || ''),
        status: 'reserved',
        createdAt: new Date().toISOString()
      };
      const keys = Object.keys(s.creditReservations);
      if (keys.length > MAX_PREPARE_CACHE_ENTRIES * 2) {
        for (const k of keys) {
          if (Object.keys(s.creditReservations).length <= MAX_PREPARE_CACHE_ENTRIES * 2) break;
          if (s.creditReservations[k]?.status !== 'reserved') {
            delete s.creditReservations[k];
          }
        }
      }
      await persist();
      return s.creditReservations[id];
    },
    async consumeCreditReservation(id, userId) {
      if (!id) return false;
      const s = await load();
      const rsv = s.creditReservations?.[id];
      if (!rsv || rsv.userId !== userId || rsv.status !== 'reserved') return false;
      rsv.status = 'consumed';
      await persist();
      return true;
    },
    async hasActiveReservation(id, userId, jobUrl = '') {
      if (!id) return false;
      const rsv = (await load()).creditReservations?.[id];
      if (!rsv || rsv.userId !== userId || rsv.status !== 'reserved') return false;
      return Boolean(jobUrl && rsv.jobUrl) && rsv.jobUrl === jobUrl;
    },
    async countReservationAttemptsToday(userId) {
      const today = new Date().toISOString().slice(0, 10);
      return Object.values((await load()).creditReservations || {})
        .filter((r) => r.userId === userId && String(r.createdAt || '').startsWith(today))
        .length;
    },
    async countRefundsToday(userId) {
      const today = new Date().toISOString().slice(0, 10);
      return Object.values((await load()).creditReservations || {})
        .filter((r) => r.userId === userId && r.status === 'refunded' && String(r.createdAt || '').startsWith(today))
        .length;
    },
    async refundCreditReservation(id, userId) {
      if (!id) return { error: 'not_found' };
      const s = await load();
      const rsv = s.creditReservations?.[id];
      if (!rsv || rsv.userId !== userId) return { error: 'not_found' };
      if (rsv.status !== 'reserved') return { error: 'already_processed' };
      rsv.status = 'refunded';
      const u = s.users.find((x) => x.id === userId);
      if (u) u.creditsBalance += 1;
      await persist();
      return { ok: true, creditsBalance: u?.creditsBalance ?? 0 };
    },
    async createApplication(app) {
      const s = await load();
      s.applications.unshift(app);
      await persist();
      return app;
    },
    async listApplications(userId, limit = 200) {
      const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));
      const apps = (await load()).applications.filter((a) => a.userId === userId);
      return [...apps].sort((a, b) => String(b.appliedAt || '').localeCompare(String(a.appliedAt || ''))).slice(0, safeLimit);
    },
    async updateApplicationStatus(id, userId, status) {
      const s = await load();
      const item = s.applications.find((a) => a.id === id && a.userId === userId);
      if (!item) return null;
      item.status = status;
      await persist();
      return item;
    },
    async createPayment(p) {
      const s = await load();
      s.payments.unshift(p);
      await persist();
      return p;
    },
    async findPaymentById(id) {
      return (await load()).payments.find((p) => p.id === id) || null;
    },
    async updatePaymentReference(id, referenceCode) {
      const s = await load();
      const pay = s.payments.find((p) => p.id === id);
      if (!pay) return null;
      pay.referenceCode = String(referenceCode || '').slice(0, 100);
      await persist();
      return pay;
    },
    async reviewPayment(id, action, opts = {}) {
      if (action !== 'approve' && action !== 'reject' && action !== 'refund') {
        return { error: 'invalid_action' };
      }
      const s = await load();
      const pay = s.payments.find((p) => p.id === id);
      if (!pay) return { error: 'not_found' };
      if ((action === 'approve' || action === 'reject') && pay.status === 'approved') {
        return { error: 'already_approved' };
      }
      if (action === 'approve' && pay.status === 'refunded') {
        return { error: 'already_approved' };
      }
      if (action === 'refund' && pay.status === 'refunded') {
        return { error: 'already_refunded' };
      }
      const nextRef = opts.referenceCode ? String(opts.referenceCode).slice(0, 100) : pay.referenceCode;
      if (action === 'approve' && nextRef && s.payments.some((p) => p.id !== id && p.status === 'approved' && p.referenceCode === nextRef)) {
        return { error: 'already_approved' };
      }
      if (nextRef) {
        pay.referenceCode = nextRef;
      }
      const u = s.users.find((x) => x.id === pay.userId) || null;
      if (action === 'approve') {
        pay.status = 'approved';
        if (u) {
          const plan = s.plans.find((p) => p.id === pay.planId);
          u.creditsBalance = pay.creditsGranted;
          u.planId = pay.planId;
          if (plan?.dailyLimit) {
            u.dailyLimit = plan.dailyLimit;
          }
          if (u.role !== 'admin') {
            u.creditsExpiresAt = computeCycleExpiryIso();
          }
        }
      } else if (action === 'refund') {
        if (pay.status === 'approved' && u) {
          const freePlan = s.plans.find((p) => p.id === 'free');
          u.creditsBalance = Math.max(0, u.creditsBalance - pay.creditsGranted);
          u.planId = 'free';
          if (freePlan?.dailyLimit) u.dailyLimit = freePlan.dailyLimit;
        }
        pay.status = 'refunded';
      } else {
        pay.status = 'rejected';
      }
      await persist();
      return { payment: pay, user: u ? { ...u } : null };
    },
    async addTelemetryAlert(alert) {
      const s = await load();
      s.telemetryAlerts.unshift(alert);
      s.telemetryAlerts = s.telemetryAlerts.slice(0, MAX_TELEMETRY_ALERTS);
      await persist();
    },
    async getAdminOverview() {
      const s = await load();
      const usageStats = s.applications.reduce(
        (acc, a) => {
          acc.totalApplications += 1;
          acc.totalCostUsd += Number(a.usage?.costUsd || 0);
          acc.totalInputTokens += Number(a.usage?.inputTokens || 0);
          acc.totalOutputTokens += Number(a.usage?.outputTokens || 0);
          return acc;
        },
        { totalApplications: 0, totalCostUsd: 0, totalInputTokens: 0, totalOutputTokens: 0 }
      );
      const revenuePen = s.payments
        .filter((p) => p.status === 'approved')
        .reduce((acc, p) => acc + Number(p.amount || 0), 0);

      return {
        metrics: computeMetricsSummary(usageStats, revenuePen, s.users.length, s.settings.usdToPen),
        settings: s.settings,
        users: s.users,
        payments: s.payments,
        portalConfigs: s.portalConfigs,
        telemetryAlerts: s.telemetryAlerts
      };
    }
  };
}
