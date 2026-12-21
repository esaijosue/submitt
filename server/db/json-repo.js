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
  CREDIT_CYCLE_DAYS,
  FIRST_USER_BOOTSTRAP_LIMITS,
  MAX_PREPARE_CACHE_ENTRIES,
  MAX_TELEMETRY_ALERTS,
  USER_REFERRAL_BONUS_CREDITS,
  USER_REFERRAL_MAX_PER_MONTH,
  buildCvFingerprint,
  computeCycleExpiryIso,
  computeMetricsSummary,
  defaultMarketingConfig,
  defaultPlans,
  defaultPortalConfigs,
  defaultSettings,
  generateShortCode,
  mergePortalConfigDefaults,
  normalizeGrowthCode,
  normalizePhoneTail,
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
        marketingOptIn: true,
        marketingUnsubscribedAt: null,
        marketingBounced: false,
        unsubscribeToken: crypto.randomBytes(20).toString('hex'),
        status: 'active',
        createdAt: now
      });
    }
    return {
      settings: defaultSettings(config),
      marketingConfig: defaultMarketingConfig(config),
      plans: defaultPlans(),
      portalConfigs: defaultPortalConfigs(now),
      users,
      profiles: {},
      applications: [],
      payments: [],
      telemetryAlerts: [],
      prepareCache: {},
      jobSpecCache: {},
      creditReservations: {},
      emailCampaigns: [],
      emailCampaignLogs: [],
      affiliatePartners: [],
      vouchers: [],
      partnerInquiries: [],
      referralRewards: []
    };
  }

  function nextUniqueReferralCode(users) {
    let code = generateShortCode('SUB', 6);
    while (users.some((u) => u.referralCode === code)) {
      code = generateShortCode('SUB', 6);
    }
    return code;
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
    async updateSettingsConfig({ llmPatch, usdToPen } = {}) {
      const s = await load();
      if (llmPatch) {
        s.settings.llm = { ...s.settings.llm, ...llmPatch };
      }
      if (Number.isFinite(Number(usdToPen)) && Number(usdToPen) > 0) {
        s.settings.usdToPen = Number(Number(usdToPen).toFixed(3));
      }
      await persist();
      return s.settings;
    },
    async updateLlmSettings(llmPatch) {
      const updated = await this.updateSettingsConfig({ llmPatch });
      return updated.llm;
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
    async findExistingAuthUser({ email = '', googleSub = '' }) {
      const s = await load();
      const canon = canonicalizeEmail(email);
      return s.users.some(
        (u) => (googleSub && u.googleSub === googleSub) || u.email === email || (canon && (u.canonicalEmail || canonicalizeEmail(u.email)) === canon)
      );
    },
    async countUsers() {
      return (await load()).users.length;
    },
    async countRecentSignupsByNetwork(signupNetwork, sinceIso) {
      const cleanNet = String(signupNetwork || '').trim();
      if (!cleanNet) return 0;
      const cutoff = Date.parse(sinceIso) || 0;
      const s = await load();
      return s.users.filter(
        (u) => u.signupNetwork === cleanNet && (Date.parse(u.createdAt) || 0) >= cutoff
      ).length;
    },
    async createUserWithBootstrap({
      id,
      email,
      canonicalEmail,
      fullName,
      passwordHash,
      freePlan,
      referredBy = '',
      signupSource = '',
      signupLandingPath = '',
      signupReferrer = '',
      signupNetwork = '',
      emailVerified = true
    }) {
      const s = await load();
      const canon = canonicalEmail || canonicalizeEmail(email);
      if (s.users.some((u) => u.email === email || (u.canonicalEmail || canonicalizeEmail(u.email)) === canon)) {
        throw httpError.conflict(MESSAGES.auth.emailAlreadyRegistered);
      }
      const isFirstUser = s.users.length === 0;
      const verified = isFirstUser ? true : emailVerified !== false;
      const user = {
        id,
        email,
        canonicalEmail: canon,
        fullName,
        passwordHash,
        googleSub: '',
        role: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.role : 'user',
        planId: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.planId : 'free',
        creditsBalance: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.creditsBalance : (verified ? freePlan.credits : 0),
        dailyLimit: isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.dailyLimit : freePlan.dailyLimit,
        creditsExpiresAt: isFirstUser ? null : (verified ? computeCycleExpiryIso() : null),
        marketingOptIn: true,
        marketingUnsubscribedAt: null,
        marketingBounced: false,
        unsubscribeToken: crypto.randomBytes(20).toString('hex'),
        referralCode: nextUniqueReferralCode(s.users),
        referredBy: normalizeGrowthCode(referredBy),
        userReferralRewarded: false,
        signupSource: String(signupSource || '').slice(0, 60),
        signupLandingPath: String(signupLandingPath || '').slice(0, 120),
        signupReferrer: String(signupReferrer || '').slice(0, 200),
        signupNetwork: String(signupNetwork || '').slice(0, 32),
        emailVerified: verified,
        status: 'active',
        createdAt: new Date().toISOString()
      };
      s.users.push(user);
      await persist();
      return user;
    },
    async verifyUserEmail(userId, freePlan = { credits: 10 }) {
      const s = await load();
      const user = s.users.find((u) => u.id === userId);
      if (!user) return null;
      if (user.emailVerified !== false) {
        return { user, alreadyVerified: true, creditsGranted: 0 };
      }
      const grantCredits = user.planId === 'free' && user.role !== 'admin' ? Math.max(0, Number(freePlan?.credits || 0)) : 0;
      user.emailVerified = true;
      if (grantCredits > 0) {
        user.creditsBalance = Number(user.creditsBalance || 0) + grantCredits;
        if (!user.creditsExpiresAt) {
          user.creditsExpiresAt = computeCycleExpiryIso();
        }
      }
      await persist();
      return { user, alreadyVerified: false, creditsGranted: grantCredits };
    },
    async findOrCreateGoogleUser({
      id,
      email,
      canonicalEmail,
      fullName,
      passwordHash,
      freePlan,
      googleSub,
      referredBy = '',
      signupSource = '',
      signupLandingPath = '',
      signupReferrer = '',
      signupNetwork = ''
    }) {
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
        if (!existing.referralCode) {
          existing.referralCode = nextUniqueReferralCode(s.users);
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
        marketingOptIn: true,
        marketingUnsubscribedAt: null,
        marketingBounced: false,
        unsubscribeToken: crypto.randomBytes(20).toString('hex'),
        referralCode: nextUniqueReferralCode(s.users),
        referredBy: normalizeGrowthCode(referredBy),
        userReferralRewarded: false,
        signupSource: String(signupSource || '').slice(0, 60),
        signupLandingPath: String(signupLandingPath || '').slice(0, 120),
        signupReferrer: String(signupReferrer || '').slice(0, 200),
        signupNetwork: String(signupNetwork || '').slice(0, 32),
        status: 'active',
        createdAt: new Date().toISOString()
      };
      s.users.push(user);
      await persist();
      const out = { ...user };
      Object.defineProperty(out, '_isNewUser', { value: true, enumerable: false });
      return out;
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
    async assignUserPlan(userId, planId) {
      const s = await load();
      const plan = s.plans.find((p) => p.id === planId);
      if (!plan) return { error: 'invalid_plan' };
      const u = s.users.find((x) => x.id === userId);
      if (!u) return null;
      u.planId = plan.id;
      u.creditsBalance = Number(plan.credits || 0);
      u.dailyLimit = Number(plan.dailyLimit || 10);
      if (u.role !== 'admin') {
        u.creditsExpiresAt = computeCycleExpiryIso();
      }
      await persist();
      return { ...u };
    },
    async updateUserPassword(userId, passwordHash) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u) return null;
      u.passwordHash = passwordHash;
      await persist();
      return { ...u };
    },
    async setUserStatus(userId, status) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u) return null;
      u.status = status;
      await persist();
      return { ...u };
    },
    async deleteUser(userId) {
      const s = await load();
      const idx = s.users.findIndex((x) => x.id === userId);
      if (idx < 0) return false;
      s.users.splice(idx, 1);
      delete s.profiles[userId];
      s.applications = s.applications.filter((a) => a.userId !== userId);
      s.payments = s.payments.filter((p) => p.userId !== userId);
      if (Array.isArray(s.creditReservations)) {
        s.creditReservations = s.creditReservations.filter((r) => r.userId !== userId);
      }
      await persist();
      return true;
    },
    async deleteApplicationById(appId) {
      const s = await load();
      const before = s.applications.length;
      s.applications = s.applications.filter((a) => a.id !== appId);
      if (s.applications.length === before) return false;
      await persist();
      return true;
    },
    async deletePaymentById(paymentId) {
      const s = await load();
      const idx = s.payments.findIndex((p) => p.id === paymentId);
      if (idx < 0) return { error: 'not_found' };
      if (s.payments[idx].status === 'approved') return { error: 'already_approved' };
      s.payments.splice(idx, 1);
      await persist();
      return { ok: true };
    },
    async deleteCvEvalLead(leadId) {
      const s = await load();
      const list = s.cvEvalLeads || [];
      const before = list.length;
      s.cvEvalLeads = list.filter((l) => l.id !== leadId);
      if (s.cvEvalLeads.length === before) return false;
      await persist();
      return true;
    },
    async deleteTelemetryAlert(alertId) {
      const s = await load();
      const before = s.telemetryAlerts.length;
      if (!alertId) {
        s.telemetryAlerts = [];
        await persist();
        return before;
      }
      s.telemetryAlerts = s.telemetryAlerts.filter((a) => a.id !== alertId);
      const removed = before - s.telemetryAlerts.length;
      if (removed > 0) await persist();
      return removed;
    },
    async getAdminUserDetail(userId) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u) return null;
      const prof = s.profiles[userId] || null;
      return {
        user: { ...u },
        profile: prof
          ? {
              fileName: prof.fileName,
              extractionMethod: prof.extractionMethod,
              structured: prof.structured,
              preferences: prof.preferences,
              updatedAt: prof.updatedAt
            }
          : null,
        applications: s.applications.filter((a) => a.userId === userId).slice(0, 40),
        payments: s.payments.filter((p) => p.userId === userId).slice(0, 30)
      };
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
      const prevFp = s.profiles[userId]?.cvFingerprint || '';
      const cvFingerprint = profileData.cvFingerprint ?? (profileData.rawText ? buildCvFingerprint(profileData.rawText) : prevFp);
      s.profiles[userId] = { ...profileData, cvFingerprint, updatedAt: new Date().toISOString() };
      await persist();
      return s.profiles[userId];
    },
    async hasDuplicateTrialProfile({ excludeUserId, cvFingerprint = '', phoneTail = '' }) {
      const cleanFp = String(cvFingerprint || '').trim();
      const cleanPhone = String(phoneTail || '').trim();
      if (!cleanFp && !cleanPhone) return false;
      const s = await load();
      return Object.entries(s.profiles || {}).some(([uid, prof]) => {
        if (uid === excludeUserId || !prof) return false;
        const otherFp = prof.cvFingerprint || (prof.rawText ? buildCvFingerprint(prof.rawText) : '');
        if (cleanFp && otherFp && otherFp === cleanFp) return true;
        if (cleanPhone && normalizePhoneTail(prof.structured?.phone) === cleanPhone) return true;
        return false;
      });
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
      const row = {
        affiliateCode: '',
        commissionPen: 0,
        commissionPaid: false,
        durationDays: CREDIT_CYCLE_DAYS,
        ...p
      };
      s.payments.unshift(row);
      await persist();
      return row;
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
            u.creditsExpiresAt = computeCycleExpiryIso(Date.now(), Number(pay.durationDays || plan?.durationDays || CREDIT_CYCLE_DAYS));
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

      const userEmailById = new Map(s.users.map((u) => [u.id, u.email]));
      const dayAgoMs = Date.now() - 86_400_000;
      const leads = (s.cvEvalLeads || []).slice(0, 100);
      const appsByUser = new Map();
      for (const a of s.applications) {
        const entry = appsByUser.get(a.userId) || { count: 0, lastAt: null };
        entry.count += 1;
        if (!entry.lastAt || a.appliedAt > entry.lastAt) entry.lastAt = a.appliedAt;
        appsByUser.set(a.userId, entry);
      }

      const enrichedUsers = s.users
        .slice()
        .sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0))
        .slice(0, 250)
        .map((u) => {
          const prof = s.profiles?.[u.id];
          const appInfo = appsByUser.get(u.id);
          return {
            ...u,
            hasProfile: Boolean(prof),
            cvFileName: prof?.fileName || '',
            profilePhone: prof?.structured?.phone || '',
            appsCount: appInfo?.count || 0,
            lastAppliedAt: appInfo?.lastAt || null
          };
        });

      const sourceMap = new Map();
      for (const u of enrichedUsers) {
        const key = u.signupSource || (u.referredBy ? `ref:${u.referredBy}` : 'directo');
        sourceMap.set(key, (sourceMap.get(key) || 0) + 1);
      }
      const sourceBreakdown = Array.from(sourceMap.entries())
        .map(([source, count]) => ({ source, count }))
        .sort((a, b) => b.count - a.count);

      const baseMetrics = computeMetricsSummary(usageStats, revenuePen, s.users.length, s.settings.usdToPen);

      return {
        metrics: {
          ...baseMetrics,
          users24h: s.users.filter((u) => Date.parse(u.createdAt || 0) >= dayAgoMs).length,
          usersWithCv: Object.keys(s.profiles || {}).length,
          pendingPaymentsCount: s.payments.filter((p) => p.status === 'pending').length,
          cvEvalLeadsCount: leads.length
        },
        settings: s.settings,
        plans: s.plans,
        users: enrichedUsers,
        payments: s.payments,
        portalConfigs: s.portalConfigs,
        telemetryAlerts: s.telemetryAlerts,
        recentApplications: s.applications.slice(0, 60).map((a) => ({
          ...a,
          userEmail: userEmailById.get(a.userId) || ''
        })),
        cvEvalLeads: leads,
        sourceBreakdown
      };
    },
    async getMarketingConfig() {
      const s = await load();
      if (!s.marketingConfig) {
        s.marketingConfig = defaultMarketingConfig(config);
        await persist();
      }
      return { ...s.marketingConfig };
    },
    async updateMarketingConfig(patch) {
      const s = await load();
      const cur = s.marketingConfig || defaultMarketingConfig(config);
      s.marketingConfig = {
        ...cur,
        automationEnabled: typeof patch.automationEnabled === 'boolean' ? patch.automationEnabled : cur.automationEnabled,
        welcomeEmailEnabled: typeof patch.welcomeEmailEnabled === 'boolean' ? patch.welcomeEmailEnabled : cur.welcomeEmailEnabled,
        paymentEmailEnabled: typeof patch.paymentEmailEnabled === 'boolean' ? patch.paymentEmailEnabled : cur.paymentEmailEnabled,
        trackingEnabled: typeof patch.trackingEnabled === 'boolean' ? patch.trackingEnabled : cur.trackingEnabled,
        cooldownHours: Number.isFinite(Number(patch.cooldownHours)) ? Math.max(12, Math.min(336, Math.trunc(Number(patch.cooldownHours)))) : cur.cooldownHours,
        dailySendCap: Number.isFinite(Number(patch.dailySendCap)) ? Math.max(1, Math.min(5000, Math.trunc(Number(patch.dailySendCap)))) : cur.dailySendCap,
        senderName: typeof patch.senderName === 'string' && patch.senderName.trim() ? patch.senderName.trim().slice(0, 80) : cur.senderName,
        replyToEmail: typeof patch.replyToEmail === 'string' ? patch.replyToEmail.trim().slice(0, 140) : cur.replyToEmail,
        updatedAt: new Date().toISOString()
      };
      await persist();
      return { ...s.marketingConfig };
    },
    async ensureUserUnsubscribeToken(userId) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u) return '';
      if (!u.unsubscribeToken) {
        u.unsubscribeToken = crypto.randomBytes(20).toString('hex');
        await persist();
      }
      return u.unsubscribeToken;
    },
    async findUserByUnsubscribeToken(token) {
      if (!token) return null;
      const s = await load();
      const u = s.users.find((x) => x.unsubscribeToken === token);
      if (u) {
        return {
          id: u.id,
          email: u.email,
          fullName: u.fullName || '',
          marketingOptIn: u.marketingOptIn !== false,
          marketingBounced: Boolean(u.marketingBounced)
        };
      }
      const lead = (s.cvEvalLeads || []).find((x) => x.unsubscribeToken === token);
      if (!lead) return null;
      return {
        id: lead.id,
        email: lead.email,
        fullName: lead.email.split('@')[0],
        marketingOptIn: lead.marketingOptIn !== false,
        marketingBounced: Boolean(lead.marketingBounced)
      };
    },
    async setUserMarketingOptIn(userId, optIn) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u) return null;
      u.marketingOptIn = Boolean(optIn);
      u.marketingUnsubscribedAt = optIn ? null : new Date().toISOString();
      await persist();
      return { ...u };
    },
    async setUserUnsubscribeByToken(token, optIn) {
      if (!token) return { found: false, email: null, subscribed: false };
      const s = await load();
      const u = s.users.find((x) => x.unsubscribeToken === token);
      if (u) {
        u.marketingOptIn = Boolean(optIn);
        u.marketingUnsubscribedAt = optIn ? null : new Date().toISOString();
        await persist();
        return { found: true, email: u.email, subscribed: u.marketingOptIn !== false };
      }
      const lead = (s.cvEvalLeads || []).find((x) => x.unsubscribeToken === token);
      if (!lead) return { found: false, email: null, subscribed: false };
      lead.marketingOptIn = Boolean(optIn);
      lead.updatedAt = new Date().toISOString();
      await persist();
      return { found: true, email: lead.email, subscribed: lead.marketingOptIn !== false };
    },
    async markEmailBounced(email) {
      const clean = String(email || '').trim().toLowerCase();
      if (!clean) return;
      const s = await load();
      let changed = false;
      for (const u of s.users) {
        if (String(u.email || '').toLowerCase() === clean) {
          u.marketingBounced = true;
          changed = true;
        }
      }
      for (const lead of s.cvEvalLeads || []) {
        if (String(lead.email || '').toLowerCase() === clean) {
          lead.marketingBounced = true;
          changed = true;
        }
      }
      if (changed) await persist();
    },
    async listUsersForMarketing() {
      const s = await load();
      return s.users
        .filter((u) => u.status === 'active')
        .map((u) => {
          const userApps = s.applications.filter((a) => a.userId === u.id && a.status !== 'skipped');
          const lastApp = userApps.reduce((max, a) => {
            const t = a.appliedAt || '';
            return t > max ? t : max;
          }, '');
          const paidPays = s.payments.filter((p) => p.userId === u.id && p.status === 'approved');
          const lastPaid = paidPays.reduce((max, p) => {
            const t = p.createdAt || '';
            return t > max ? t : max;
          }, '');
          return {
            id: u.id,
            email: u.email,
            fullName: u.fullName || '',
            role: u.role,
            planId: u.planId,
            creditsBalance: Number(u.creditsBalance || 0),
            dailyLimit: Number(u.dailyLimit || 0),
            status: u.status,
            creditsExpiresAt: u.creditsExpiresAt || null,
            createdAt: u.createdAt,
            marketingOptIn: u.marketingOptIn !== false,
            marketingUnsubscribedAt: u.marketingUnsubscribedAt || null,
            marketingBounced: Boolean(u.marketingBounced),
            unsubscribeToken: u.unsubscribeToken || '',
            hasCv: Boolean(s.profiles[u.id]),
            applicationsCount: userApps.length,
            lastApplicationAt: lastApp || null,
            approvedPaymentsCount: paidPays.length,
            lastApprovedPaymentAt: lastPaid || null
          };
        })
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    },
    async listMarketingSentLogs() {
      const logs = (await load()).emailCampaignLogs || [];
      return logs
        .filter((l) => l.status === 'SENT')
        .map((l) => ({
          id: l.id,
          userId: l.userId,
          recipientEmail: l.recipientEmail,
          lifecycleState: l.lifecycleState,
          sequenceStep: Number(l.sequenceStep || 0),
          sentAt: l.sentAt
        }));
    },
    async countMarketingSentLast24h(nowMs = Date.now()) {
      const sinceMs = nowMs - 24 * 60 * 60 * 1000;
      const logs = (await load()).emailCampaignLogs || [];
      return logs.filter((l) => l.status === 'SENT' && Date.parse(l.sentAt) >= sinceMs).length;
    },
    async getMarketingEngagementStats(days = 30) {
      const sinceMs = Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000;
      const logs = ((await load()).emailCampaignLogs || []).filter((l) => Date.parse(l.sentAt) >= sinceMs);
      return {
        totalSent30d: logs.filter((l) => l.status === 'SENT').length,
        totalFailed30d: logs.filter((l) => l.status === 'FAILED').length,
        totalBounced30d: logs.filter((l) => l.status === 'BOUNCED').length,
        totalOpened30d: logs.filter((l) => l.status === 'SENT' && Number(l.openCount || 0) > 0).length,
        totalClicked30d: logs.filter((l) => l.status === 'SENT' && Number(l.clickCount || 0) > 0).length
      };
    },
    async createEmailCampaign(c) {
      const s = await load();
      if (!Array.isArray(s.emailCampaigns)) s.emailCampaigns = [];
      const row = {
        id: c.id,
        kind: c.kind || 'broadcast',
        name: String(c.name || '').slice(0, 140),
        subject: String(c.subject || '').slice(0, 240),
        segmentFilter: c.segmentFilter || {},
        totalRecipients: Number(c.totalRecipients || 0),
        sentCount: Number(c.sentCount || 0),
        failedCount: Number(c.failedCount || 0),
        createdBy: String(c.createdBy || '').slice(0, 120),
        createdAt: c.createdAt || new Date().toISOString()
      };
      s.emailCampaigns.unshift(row);
      s.emailCampaigns = s.emailCampaigns.slice(0, 200);
      await persist();
      return row;
    },
    async updateEmailCampaignCounts(id, { sentCount, failedCount }) {
      const s = await load();
      const row = (s.emailCampaigns || []).find((c) => c.id === id);
      if (!row) return null;
      row.sentCount = Number(sentCount || 0);
      row.failedCount = Number(failedCount || 0);
      await persist();
      return { ...row };
    },
    async listEmailCampaigns(limit = 30) {
      const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
      return ((await load()).emailCampaigns || []).slice(0, safeLimit);
    },
    async createMarketingLog(log) {
      const s = await load();
      if (!Array.isArray(s.emailCampaignLogs)) s.emailCampaignLogs = [];
      const row = {
        id: log.id,
        campaignId: log.campaignId || '',
        userId: log.userId || null,
        recipientEmail: log.recipientEmail,
        lifecycleState: log.lifecycleState,
        sequenceStep: Number(log.sequenceStep || 0),
        templateKey: log.templateKey,
        subject: String(log.subject || '').slice(0, 300),
        status: log.status || 'SENT',
        provider: String(log.provider || '').slice(0, 40),
        messageId: String(log.messageId || '').slice(0, 200),
        errorMessage: String(log.errorMessage || '').slice(0, 500),
        openCount: 0,
        clickCount: 0,
        openedAt: null,
        clickedAt: null,
        sentAt: log.sentAt || new Date().toISOString()
      };
      s.emailCampaignLogs.unshift(row);
      s.emailCampaignLogs = s.emailCampaignLogs.slice(0, 2000);
      await persist();
      return row;
    },
    async listMarketingLogs({ status = 'ALL', search = '', campaignId = '', limit = 100 } = {}) {
      const safeLimit = Math.max(1, Math.min(300, Number(limit) || 100));
      const logs = (await load()).emailCampaignLogs || [];
      const q = String(search || '').trim().toLowerCase();
      return logs
        .filter((l) => {
          if (status && status !== 'ALL') {
            if (status === 'OPENED' && Number(l.openCount || 0) <= 0) return false;
            else if (status === 'CLICKED' && Number(l.clickCount || 0) <= 0) return false;
            else if (status !== 'OPENED' && status !== 'CLICKED' && l.status !== status) return false;
          }
          if (campaignId && l.campaignId !== campaignId) return false;
          if (q) {
            const hay = `${l.recipientEmail} ${l.subject} ${l.templateKey}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .slice(0, safeLimit);
    },
    async recordMarketingTrackingEvent(logId, kind) {
      if (!logId) return null;
      const s = await load();
      const row = (s.emailCampaignLogs || []).find((l) => l.id === logId);
      if (!row) return null;
      const nowIso = new Date().toISOString();
      if (kind === 'open') {
        row.openCount = Number(row.openCount || 0) + 1;
        if (!row.openedAt) row.openedAt = nowIso;
        await persist();
        return { id: row.id };
      }
      if (kind === 'click') {
        row.clickCount = Number(row.clickCount || 0) + 1;
        if (!row.clickedAt) row.clickedAt = nowIso;
        if (!row.openCount) row.openCount = 1;
        if (!row.openedAt) row.openedAt = nowIso;
        await persist();
        return { id: row.id };
      }
      return null;
    },
    async ensureUserReferralCode(userId) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u) return '';
      if (!u.referralCode) {
        u.referralCode = nextUniqueReferralCode(s.users);
        await persist();
      }
      return u.referralCode;
    },
    async getUserReferralSummary(userId) {
      const s = await load();
      const u = s.users.find((x) => x.id === userId);
      if (!u) return null;
      if (!u.referralCode) {
        u.referralCode = nextUniqueReferralCode(s.users);
        await persist();
      }
      const code = u.referralCode;
      const invitedCount = s.users.filter((x) => x.id !== userId && x.referredBy === code).length;
      const rewards = (s.referralRewards || []).filter((r) => r.inviterUserId === userId);
      return {
        referralCode: code,
        invitedCount,
        rewardedCount: rewards.length,
        creditsEarnedTotal: rewards.reduce((acc, r) => acc + Number(r.creditsAwarded || 0), 0)
      };
    },
    async grantReferralRewardIfEligible({ inviteeUserId }) {
      const s = await load();
      if (!Array.isArray(s.referralRewards)) s.referralRewards = [];
      const invitee = s.users.find((u) => u.id === inviteeUserId);
      if (!invitee || !invitee.referredBy || invitee.userReferralRewarded) {
        return { rewarded: false };
      }
      const inviter = s.users.find((u) => u.referralCode === invitee.referredBy && u.id !== invitee.id && u.status === 'active');
      if (!inviter) return { rewarded: false };
      if ((inviter.canonicalEmail || canonicalizeEmail(inviter.email)) === (invitee.canonicalEmail || canonicalizeEmail(invitee.email))) {
        return { rewarded: false };
      }
      const inviterFp = s.profiles?.[inviter.id]?.cvFingerprint || '';
      const inviteeFp = s.profiles?.[invitee.id]?.cvFingerprint || '';
      if (inviterFp && inviteeFp && inviterFp === inviteeFp) {
        return { rewarded: false };
      }
      if (s.referralRewards.some((r) => r.inviteeUserId === invitee.id)) {
        return { rewarded: false };
      }
      const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const recentCount = s.referralRewards.filter((r) => r.inviterUserId === inviter.id && Date.parse(r.createdAt) >= monthAgo).length;
      if (recentCount >= USER_REFERRAL_MAX_PER_MONTH) {
        return { rewarded: false };
      }
      invitee.userReferralRewarded = true;
      inviter.creditsBalance += USER_REFERRAL_BONUS_CREDITS;
      s.referralRewards.unshift({
        id: newId('ref'),
        inviterUserId: inviter.id,
        inviteeUserId: invitee.id,
        creditsAwarded: USER_REFERRAL_BONUS_CREDITS,
        createdAt: new Date().toISOString()
      });
      await persist();
      return { rewarded: true, inviterId: inviter.id, creditsAwarded: USER_REFERRAL_BONUS_CREDITS };
    },
    async getAffiliatePartnerByCode(rawCode) {
      const code = normalizeGrowthCode(rawCode);
      if (!code) return null;
      return ((await load()).affiliatePartners || []).find((a) => a.code === code) || null;
    },
    async upsertAffiliatePartner({ code, partnerName, partnerEmail = '', partnerPhone = '', commissionPct = 30, buyerBonusCredits = 10, active = true }) {
      const s = await load();
      if (!Array.isArray(s.affiliatePartners)) s.affiliatePartners = [];
      const cleanCode = normalizeGrowthCode(code);
      const nowIso = new Date().toISOString();
      const existing = s.affiliatePartners.find((a) => a.code === cleanCode);
      if (existing) {
        existing.partnerName = String(partnerName || existing.partnerName).slice(0, 120);
        existing.partnerEmail = String(partnerEmail ?? existing.partnerEmail).trim().toLowerCase().slice(0, 200);
        existing.partnerPhone = String(partnerPhone ?? existing.partnerPhone).trim().slice(0, 40);
        existing.commissionPct = Number(commissionPct);
        existing.buyerBonusCredits = Math.max(0, Math.min(50, Math.trunc(Number(buyerBonusCredits ?? 10))));
        existing.active = Boolean(active);
        await persist();
        return existing;
      }
      const row = {
        id: newId('aff'),
        code: cleanCode,
        partnerName: String(partnerName || cleanCode).slice(0, 120),
        partnerEmail: String(partnerEmail || '').trim().toLowerCase().slice(0, 200),
        partnerPhone: String(partnerPhone || '').trim().slice(0, 40),
        commissionPct: Number(commissionPct),
        buyerBonusCredits: Math.max(0, Math.min(50, Math.trunc(Number(buyerBonusCredits ?? 10)))),
        active: Boolean(active),
        createdAt: nowIso
      };
      s.affiliatePartners.unshift(row);
      await persist();
      return row;
    },
    async listAffiliatePartnersWithStats() {
      const s = await load();
      const partners = s.affiliatePartners || [];
      const approvedPays = (s.payments || []).filter((p) => p.status === 'approved' && p.affiliateCode);
      return partners.map((partner) => {
        const matched = approvedPays.filter((p) => p.affiliateCode === partner.code);
        const unpaid = matched.filter((p) => !p.commissionPaid);
        return {
          ...partner,
          salesCount: matched.length,
          grossPen: Number(matched.reduce((acc, p) => acc + Number(p.amount || 0), 0).toFixed(2)),
          commissionPen: Number(matched.reduce((acc, p) => acc + Number(p.commissionPen || 0), 0).toFixed(2)),
          unpaidSalesCount: unpaid.length,
          unpaidCommissionPen: Number(unpaid.reduce((acc, p) => acc + Number(p.commissionPen || 0), 0).toFixed(2))
        };
      });
    },
    async markAffiliateCommissionsPaid(rawCode) {
      const code = normalizeGrowthCode(rawCode);
      const s = await load();
      let updatedCount = 0;
      for (const p of s.payments || []) {
        if (p.affiliateCode === code && p.status === 'approved' && !p.commissionPaid) {
          p.commissionPaid = true;
          updatedCount += 1;
        }
      }
      await persist();
      return { ok: true, updatedCount };
    },
    async createVoucherBatch({ batchName, partnerOrg = '', planId = 'plus_90', creditsAmount = 120, dailyLimit = 20, durationDays = 30, count = 1, codePrefix = 'B2B' }) {
      const s = await load();
      if (!Array.isArray(s.vouchers)) s.vouchers = [];
      const existingCodes = new Set(s.vouchers.map((v) => v.code));
      const nowIso = new Date().toISOString();
      const created = [];
      for (let i = 0; i < count; i++) {
        let code = generateShortCode(codePrefix, 6);
        while (existingCodes.has(code)) {
          code = generateShortCode(codePrefix, 6);
        }
        existingCodes.add(code);
        const row = {
          code,
          batchName: String(batchName).trim().slice(0, 120),
          partnerOrg: String(partnerOrg || '').trim().slice(0, 120),
          planId,
          creditsAmount,
          dailyLimit,
          durationDays,
          redeemedByUserId: null,
          redeemedByEmail: '',
          redeemedAt: null,
          createdAt: nowIso
        };
        s.vouchers.unshift(row);
        created.push(row);
      }
      await persist();
      return created;
    },
    async listVoucherBatches() {
      const s = await load();
      const map = new Map();
      for (const v of s.vouchers || []) {
        if (!map.has(v.batchName)) {
          map.set(v.batchName, {
            batchName: v.batchName,
            partnerOrg: v.partnerOrg,
            planId: v.planId,
            creditsAmount: v.creditsAmount,
            durationDays: v.durationDays,
            totalCount: 0,
            redeemedCount: 0,
            createdAt: v.createdAt
          });
        }
        const entry = map.get(v.batchName);
        entry.totalCount += 1;
        if (v.redeemedAt) entry.redeemedCount += 1;
      }
      return [...map.values()];
    },
    async listVouchersByBatch(batchName) {
      const s = await load();
      return (s.vouchers || []).filter((v) => v.batchName === batchName);
    },
    async redeemVoucher({ code, userId }) {
      const cleanCode = normalizeGrowthCode(code);
      if (!cleanCode) return { error: 'not_found' };
      const s = await load();
      const v = (s.vouchers || []).find((item) => item.code === cleanCode);
      if (!v) return { error: 'not_found' };
      if (v.redeemedAt) return { error: 'already_redeemed' };
      if ((s.vouchers || []).some((item) => item.batchName === v.batchName && item.redeemedByUserId === userId)) {
        return { error: 'batch_duplicate' };
      }
      const u = s.users.find((x) => x.id === userId);
      if (!u) return { error: 'not_found' };
      const nowIso = new Date().toISOString();
      v.redeemedByUserId = userId;
      v.redeemedByEmail = u.email;
      v.redeemedAt = nowIso;
      u.planId = v.planId;
      u.creditsBalance = Math.max(0, Number(u.creditsBalance || 0)) + Number(v.creditsAmount || 0);
      u.dailyLimit = Math.max(Number(u.dailyLimit || 10), Number(v.dailyLimit || 20));
      if (u.role !== 'admin') {
        const baseMs = Math.max(Date.now(), u.creditsExpiresAt ? Date.parse(u.creditsExpiresAt) || Date.now() : Date.now());
        u.creditsExpiresAt = computeCycleExpiryIso(baseMs, v.durationDays || 30);
      }
      await persist();
      return { ok: true, voucher: { ...v }, user: { ...u } };
    },
    async createPartnerInquiry({ type = 'b2b', name, email, phone = '', orgName = '', volume = '', message = '' }) {
      const s = await load();
      if (!Array.isArray(s.partnerInquiries)) s.partnerInquiries = [];
      const row = {
        id: newId('inq'),
        type: String(type || 'b2b').slice(0, 30),
        name: String(name || '').trim().slice(0, 120),
        email: String(email || '').trim().toLowerCase().slice(0, 200),
        phone: String(phone || '').trim().slice(0, 40),
        orgName: String(orgName || '').trim().slice(0, 120),
        volume: String(volume || '').trim().slice(0, 60),
        message: String(message || '').trim().slice(0, 1000),
        createdAt: new Date().toISOString()
      };
      s.partnerInquiries.unshift(row);
      s.partnerInquiries = s.partnerInquiries.slice(0, 300);
      await persist();
      return row;
    },
    async listPartnerInquiries(limit = 60) {
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 60));
      return ((await load()).partnerInquiries || []).slice(0, safeLimit);
    },
    async upsertCvEvalLead({ email, canonicalEmail = '', targetRole = '', targetCountry = 'PE', score = 0, summary = '', issues = [], missingKeywords = [] }) {
      const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 200);
      const canon = canonicalEmail || canonicalizeEmail(cleanEmail);
      const s = await load();
      if (!Array.isArray(s.cvEvalLeads)) s.cvEvalLeads = [];
      const nowIso = new Date().toISOString();
      let row = s.cvEvalLeads.find((x) => x.email === cleanEmail || (canon && x.canonicalEmail === canon));
      if (!row) {
        row = {
          id: newId('cvl'),
          email: cleanEmail,
          canonicalEmail: canon,
          targetRole: String(targetRole || '').trim().slice(0, 120),
          targetCountry: String(targetCountry || 'PE').slice(0, 8),
          score: Number(score || 0),
          summary: String(summary || '').slice(0, 500),
          issues: Array.isArray(issues) ? issues.slice(0, 6) : [],
          missingKeywords: Array.isArray(missingKeywords) ? missingKeywords.slice(0, 8) : [],
          marketingOptIn: true,
          marketingBounced: false,
          unsubscribeToken: crypto.randomBytes(20).toString('hex'),
          createdAt: nowIso,
          updatedAt: nowIso
        };
        s.cvEvalLeads.unshift(row);
        s.cvEvalLeads = s.cvEvalLeads.slice(0, 1000);
      } else {
        row.targetRole = String(targetRole || row.targetRole || '').trim().slice(0, 120);
        row.targetCountry = String(targetCountry || row.targetCountry || 'PE').slice(0, 8);
        row.score = Number(score || row.score || 0);
        row.summary = String(summary || row.summary || '').slice(0, 500);
        if (Array.isArray(issues) && issues.length) row.issues = issues.slice(0, 6);
        if (Array.isArray(missingKeywords) && missingKeywords.length) row.missingKeywords = missingKeywords.slice(0, 8);
        row.updatedAt = nowIso;
      }
      await persist();
      return { ...row };
    },
    async listCvEvalLeads(limit = 200) {
      const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));
      return ((await load()).cvEvalLeads || []).slice(0, safeLimit);
    }
  };
}
