import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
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
  resolveExpiredCycle,
  resolvePlanDurationDays
} from './defaults.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.resolve(__dirname, '../schema.sql');

const mapUser = (r) => r && ({
  id: r.id,
  email: r.email,
  canonicalEmail: r.canonical_email || '',
  fullName: r.full_name,
  passwordHash: r.password_hash,
  googleSub: r.google_sub || '',
  role: r.role,
  planId: r.plan_id,
  creditsBalance: r.credits_balance,
  dailyLimit: r.daily_limit,
  status: r.status,
  creditsExpiresAt: r.credits_expires_at instanceof Date ? r.credits_expires_at.toISOString() : (r.credits_expires_at || null),
  marketingOptIn: r.marketing_opt_in !== false,
  marketingUnsubscribedAt: r.marketing_unsubscribed_at instanceof Date ? r.marketing_unsubscribed_at.toISOString() : (r.marketing_unsubscribed_at || null),
  marketingBounced: Boolean(r.marketing_bounced),
  unsubscribeToken: r.unsubscribe_token || '',
  referralCode: r.referral_code || '',
  referredBy: r.referred_by || '',
  userReferralRewarded: Boolean(r.user_referral_rewarded),
  signupSource: r.signup_source || '',
  signupLandingPath: r.signup_landing_path || '',
  signupReferrer: r.signup_referrer || '',
  signupNetwork: r.signup_network || '',
  emailVerified: r.email_verified !== false,
  createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
});

const mapMarketingConfig = (r) => r && ({
  id: r.id,
  automationEnabled: Boolean(r.automation_enabled),
  welcomeEmailEnabled: r.welcome_email_enabled !== false,
  paymentEmailEnabled: r.payment_email_enabled !== false,
  trackingEnabled: r.tracking_enabled !== false,
  cooldownHours: Number(r.cooldown_hours || 72),
  dailySendCap: Number(r.daily_send_cap || 100),
  senderName: r.sender_name || 'Josué de Submitt',
  replyToEmail: r.reply_to_email || '',
  updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : (r.updated_at || new Date().toISOString())
});

const mapEmailCampaign = (r) => r && ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  subject: r.subject,
  segmentFilter: r.segment_filter || {},
  totalRecipients: Number(r.total_recipients || 0),
  sentCount: Number(r.sent_count || 0),
  failedCount: Number(r.failed_count || 0),
  createdBy: r.created_by || '',
  createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
});

const mapMarketingLog = (r) => r && ({
  id: r.id,
  campaignId: r.campaign_id || '',
  userId: r.user_id || null,
  recipientEmail: r.recipient_email,
  lifecycleState: r.lifecycle_state,
  sequenceStep: Number(r.sequence_step || 0),
  templateKey: r.template_key,
  subject: r.subject,
  status: r.status,
  provider: r.provider || '',
  messageId: r.message_id || '',
  errorMessage: r.error_message || '',
  openCount: Number(r.open_count || 0),
  clickCount: Number(r.click_count || 0),
  openedAt: r.opened_at instanceof Date ? r.opened_at.toISOString() : (r.opened_at || null),
  clickedAt: r.clicked_at instanceof Date ? r.clicked_at.toISOString() : (r.clicked_at || null),
  sentAt: r.sent_at instanceof Date ? r.sent_at.toISOString() : r.sent_at
});

const mapProfile = (r) => r && ({
  fileName: r.file_name,
  extractionMethod: r.extraction_method,
  rawText: r.raw_text,
  pdfBase64: r.pdf_base64 || '',
  structured: r.structured,
  preferences: r.preferences,
  updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at
});

const mapApp = (r) => ({
  id: r.id,
  userId: r.user_id,
  portal: r.portal,
  jobUrl: r.job_url,
  jobTitle: r.job_title,
  companyName: r.company_name,
  matchScore: r.match_score,
  answers: r.answers,
  status: r.status,
  usage: r.usage,
  appliedAt: r.applied_at instanceof Date ? r.applied_at.toISOString() : r.applied_at
});

const mapPayment = (r) => ({
  id: r.id,
  userId: r.user_id,
  userEmail: r.user_email,
  planId: r.plan_id,
  planName: r.plan_name,
  method: r.method,
  currency: r.currency,
  amount: Number(r.amount),
  creditsGranted: r.credits_granted,
  referenceCode: r.reference_code,
  affiliateCode: r.affiliate_code || '',
  commissionPen: Number(r.commission_pen || 0),
  commissionPaid: Boolean(r.commission_paid),
  durationDays: Number(r.duration_days || 30),
  status: r.status,
  creditsExpiresAt: r.credits_expires_at instanceof Date ? r.credits_expires_at.toISOString() : (r.credits_expires_at || null),
  createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
});

const mapAlert = (r) => ({
  id: r.id,
  portal: r.portal,
  issue: r.issue,
  url: r.url,
  createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
});

const mapPortalConfig = (r) => r && ({
  portal: r.portal,
  label: r.label,
  enabled: r.enabled,
  version: r.version,
  selectors: r.selectors,
  updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at
});

export async function createPostgresRepo(config) {
  const { Pool } = pg;
  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: config.pgPoolMax || 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    statement_timeout: 8000
  });
  pool.on('error', (err) => {
    console.error('[submitt:pg-pool]', err.message);
  });

  const schemaSql = await fsp.readFile(SCHEMA_PATH, 'utf8');
  await pool.query(schemaSql);

  const now = new Date().toISOString();
  const defaults = defaultSettings(config);
  const mktDefaults = defaultMarketingConfig(config);

  await Promise.all([
    pool.query(
      `INSERT INTO settings (key, value) VALUES ('app', $1::jsonb) ON CONFLICT (key) DO NOTHING`,
      [JSON.stringify(defaults)]
    ),
    pool.query(
      `INSERT INTO marketing_config (id, automation_enabled, welcome_email_enabled, payment_email_enabled, tracking_enabled, cooldown_hours, daily_send_cap, sender_name, reply_to_email)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING`,
      [
        mktDefaults.id,
        mktDefaults.automationEnabled,
        mktDefaults.welcomeEmailEnabled,
        mktDefaults.paymentEmailEnabled,
        mktDefaults.trackingEnabled,
        mktDefaults.cooldownHours,
        mktDefaults.dailySendCap,
        mktDefaults.senderName,
        mktDefaults.replyToEmail
      ]
    ),
    ...defaultPlans().map((p) =>
      pool.query(
        `INSERT INTO plans (id, name, price_pen, price_usd, credits, daily_limit, billing_type, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           price_pen = EXCLUDED.price_pen,
           price_usd = EXCLUDED.price_usd,
           credits = EXCLUDED.credits,
           daily_limit = EXCLUDED.daily_limit,
           billing_type = EXCLUDED.billing_type,
           description = EXCLUDED.description`,
        [p.id, p.name, p.pricePen, p.priceUsd, p.credits, p.dailyLimit, p.billingType, p.description]
      )
    ),
    ...Object.values(defaultPortalConfigs(now)).map((cfg) =>
      pool.query(
        `INSERT INTO portal_configs (portal, label, enabled, version, selectors, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6) ON CONFLICT (portal) DO NOTHING`,
        [cfg.portal, cfg.label, cfg.enabled, cfg.version, JSON.stringify(cfg.selectors), cfg.updatedAt]
      )
    )
  ]);

  if (config.adminBootstrap.email && config.adminBootstrap.password) {
    const hash = await makePasswordHash(config.adminBootstrap.password);
    await pool.query(
      `INSERT INTO users (id, email, full_name, password_hash, role, plan_id, credits_balance, daily_limit, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
       ON CONFLICT (email) DO NOTHING`,
      [
        newId('usr'),
        config.adminBootstrap.email,
        BOOTSTRAP_ADMIN_LIMITS.fullName,
        hash,
        BOOTSTRAP_ADMIN_LIMITS.role,
        BOOTSTRAP_ADMIN_LIMITS.planId,
        BOOTSTRAP_ADMIN_LIMITS.creditsBalance,
        BOOTSTRAP_ADMIN_LIMITS.dailyLimit
      ]
    );
  }

  return {
    engine: 'postgres',
    async close() {
      await pool.end();
    },
    async getSettings() {
      const { rows } = await pool.query(`SELECT value FROM settings WHERE key = 'app'`);
      return rows[0]?.value || defaultSettings(config);
    },
    async updateSettingsConfig({ llmPatch, usdToPen } = {}) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query(`SELECT value FROM settings WHERE key = 'app' FOR UPDATE`);
        const current = rows[0]?.value || defaultSettings(config);
        if (llmPatch) {
          current.llm = { ...current.llm, ...llmPatch };
        }
        if (Number.isFinite(Number(usdToPen)) && Number(usdToPen) > 0) {
          current.usdToPen = Number(Number(usdToPen).toFixed(3));
        }
        await client.query(
          `INSERT INTO settings (key, value, updated_at) VALUES ('app', $1::jsonb, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
          [JSON.stringify(current)]
        );
        await client.query('COMMIT');
        return current;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async updateLlmSettings(llmPatch) {
      const updated = await this.updateSettingsConfig({ llmPatch });
      return updated.llm;
    },
    async getPlans() {
      const { rows } = await pool.query(`SELECT * FROM plans ORDER BY price_pen ASC`);
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        pricePen: Number(r.price_pen),
        priceUsd: Number(r.price_usd),
        credits: r.credits,
        dailyLimit: r.daily_limit,
        durationDays: resolvePlanDurationDays({ id: r.id, durationDays: r.duration_days }),
        billingType: r.billing_type,
        description: r.description
      }));
    },
    async getPortalConfigs() {
      const { rows } = await pool.query(`SELECT * FROM portal_configs`);
      const out = {};
      for (const r of rows) out[r.portal] = mapPortalConfig(r);
      const { merged, changed } = mergePortalConfigDefaults(out);
      if (changed) {
        await Promise.all(
          Object.values(merged).map((cfg) =>
            pool.query(
              `UPDATE portal_configs SET label = $1, version = $2, selectors = $3::jsonb, updated_at = NOW() WHERE portal = $4`,
              [cfg.label, cfg.version, JSON.stringify(cfg.selectors), cfg.portal]
            )
          )
        ).catch(() => {});
      }
      return merged;
    },
    async updatePortalConfig(portal, { selectors, enabled }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: curRows } = await client.query(
          `SELECT * FROM portal_configs WHERE portal = $1 FOR UPDATE`,
          [portal]
        );
        const cur = curRows[0];
        if (!cur) {
          await client.query('ROLLBACK');
          return null;
        }
        const nextSelectors = { ...cur.selectors, ...(selectors || {}) };
        const nextEnabled = typeof enabled === 'boolean' ? enabled : cur.enabled;
        const { rows } = await client.query(
          `UPDATE portal_configs SET selectors = $1::jsonb, enabled = $2, version = version + 1, updated_at = NOW()
           WHERE portal = $3 RETURNING *`,
          [JSON.stringify(nextSelectors), nextEnabled, portal]
        );
        await client.query('COMMIT');
        return mapPortalConfig(rows[0]);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async findUserByEmail(email) {
      const { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [email]);
      const user = mapUser(rows[0]);
      if (!user) return null;
      const freeRows = await pool.query(`SELECT credits, daily_limit FROM plans WHERE id = 'free' LIMIT 1`);
      const freePlan = freeRows.rows[0] ? { credits: freeRows.rows[0].credits, dailyLimit: freeRows.rows[0].daily_limit } : null;
      const resetPatch = resolveExpiredCycle(user, freePlan);
      if (!resetPatch) return user;
      const { rows: upd } = await pool.query(
        `UPDATE users SET plan_id = $1, credits_balance = $2, daily_limit = $3, credits_expires_at = $4 WHERE id = $5 RETURNING *`,
        [resetPatch.planId, resetPatch.creditsBalance, resetPatch.dailyLimit, resetPatch.creditsExpiresAt, user.id]
      );
      return mapUser(upd[0]);
    },
    async findUserById(id) {
      const { rows } = await pool.query(`SELECT * FROM users WHERE id = $1`, [id]);
      const user = mapUser(rows[0]);
      if (!user) return null;
      const freeRows = await pool.query(`SELECT credits, daily_limit FROM plans WHERE id = 'free' LIMIT 1`);
      const freePlan = freeRows.rows[0] ? { credits: freeRows.rows[0].credits, dailyLimit: freeRows.rows[0].daily_limit } : null;
      const resetPatch = resolveExpiredCycle(user, freePlan);
      if (!resetPatch) return user;
      const { rows: upd } = await pool.query(
        `UPDATE users SET plan_id = $1, credits_balance = $2, daily_limit = $3, credits_expires_at = $4 WHERE id = $5 RETURNING *`,
        [resetPatch.planId, resetPatch.creditsBalance, resetPatch.dailyLimit, resetPatch.creditsExpiresAt, user.id]
      );
      return mapUser(upd[0]);
    },
    async findExistingAuthUser({ email = '', googleSub = '' }) {
      const canon = canonicalizeEmail(email);
      if (googleSub) {
        const bySub = await pool.query(`SELECT id FROM users WHERE google_sub = $1 AND google_sub <> '' LIMIT 1`, [googleSub]);
        if (bySub.rows[0]) return true;
      }
      if (email || canon) {
        const byEmail = await pool.query(
          `SELECT id FROM users WHERE email = $1 OR ($2 <> '' AND canonical_email = $2) LIMIT 1`,
          [email, canon]
        );
        if (byEmail.rows[0]) return true;
      }
      return false;
    },
    async countUsers() {
      const { rows } = await pool.query(`SELECT COUNT(*)::int AS c FROM users`);
      return rows[0].c;
    },
    async countRecentSignupsByNetwork(signupNetwork, sinceIso) {
      const cleanNet = String(signupNetwork || '').trim();
      if (!cleanNet) return 0;
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS c FROM users WHERE signup_network = $1 AND created_at >= $2`,
        [cleanNet, sinceIso]
      );
      return Number(rows[0]?.c || 0);
    },
    async createUserWithBootstrap({
      id,
      email,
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
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SELECT pg_advisory_xact_lock(90421001)`);
        const canonicalEmail = canonicalizeEmail(email);
        const existing = await client.query(
          `SELECT 1 FROM users WHERE email = $1 OR (canonical_email <> '' AND canonical_email = $2)`,
          [email, canonicalEmail]
        );
        if (existing.rows.length) {
          await client.query('ROLLBACK');
          throw httpError.conflict(MESSAGES.auth.emailAlreadyRegistered);
        }
        const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS c FROM users`);
        const isFirstUser = countRows[0].c === 0;
        const verified = isFirstUser ? true : emailVerified !== false;
        const initialCredits = isFirstUser
          ? FIRST_USER_BOOTSTRAP_LIMITS.creditsBalance
          : (verified ? freePlan.credits : 0);
        const unsubToken = crypto.randomBytes(20).toString('hex');
        const referralCode = generateShortCode('SUB', 6);
        const cleanRefBy = normalizeGrowthCode(referredBy);
        const { rows } = await client.query(
          `INSERT INTO users (id, email, canonical_email, full_name, password_hash, google_sub, role, plan_id, credits_balance, daily_limit, credits_expires_at, marketing_opt_in, unsubscribe_token, referral_code, referred_by, signup_source, signup_landing_path, signup_referrer, signup_network, email_verified, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE, $12, $13, $14, $15, $16, $17, $18, $19, 'active') RETURNING *`,
          [
            id,
            email,
            canonicalEmail,
            fullName,
            passwordHash,
            '',
            isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.role : 'user',
            isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.planId : 'free',
            initialCredits,
            isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.dailyLimit : freePlan.dailyLimit,
            isFirstUser ? null : (verified ? computeCycleExpiryIso() : null),
            unsubToken,
            referralCode,
            cleanRefBy,
            String(signupSource || '').slice(0, 60),
            String(signupLandingPath || '').slice(0, 120),
            String(signupReferrer || '').slice(0, 200),
            String(signupNetwork || '').slice(0, 32),
            verified
          ]
        );
        await client.query('COMMIT');
        return mapUser(rows[0]);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        if (err.code === '23505') {
          throw httpError.conflict(MESSAGES.auth.emailAlreadyRegistered);
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async verifyUserEmail(userId, freePlan = { credits: 10 }) {
      const grantCredits = Math.max(0, Number(freePlan?.credits || 0));
      const { rows } = await pool.query(
        `UPDATE users
            SET email_verified = TRUE,
                credits_balance = CASE WHEN plan_id = 'free' AND role <> 'admin' THEN credits_balance + $2 ELSE credits_balance END,
                credits_expires_at = CASE WHEN plan_id = 'free' AND role <> 'admin' AND credits_expires_at IS NULL THEN $3 ELSE credits_expires_at END
          WHERE id = $1 AND email_verified = FALSE
          RETURNING *`,
        [userId, grantCredits, computeCycleExpiryIso()]
      );
      if (rows[0]) {
        return { user: mapUser(rows[0]), alreadyVerified: false, creditsGranted: grantCredits };
      }
      const existing = await pool.query(`SELECT * FROM users WHERE id = $1`, [userId]);
      if (!existing.rows[0]) return null;
      return { user: mapUser(existing.rows[0]), alreadyVerified: true, creditsGranted: 0 };
    },
    async findOrCreateGoogleUser({
      id,
      email,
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
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SELECT pg_advisory_xact_lock(90421001)`);
        const canonicalEmail = canonicalizeEmail(email);
        let existing = await client.query(`SELECT * FROM users WHERE google_sub = $1 AND google_sub <> '' LIMIT 1 FOR UPDATE`, [googleSub]);
        if (!existing.rows.length) {
          existing = await client.query(
            `SELECT * FROM users WHERE email = $1 OR (canonical_email <> '' AND canonical_email = $2) LIMIT 1 FOR UPDATE`,
            [email, canonicalEmail]
          );
        }
        if (existing.rows.length) {
          const u = existing.rows[0];
          const nextName = u.full_name || fullName || '';
          const nextSub = u.google_sub || googleSub || '';
          const nextCanon = u.canonical_email || canonicalEmail || '';
          const nextRefCode = u.referral_code || generateShortCode('SUB', 6);
          const { rows: updated } = await client.query(
            `UPDATE users SET google_sub = $1, full_name = $2, canonical_email = $3, referral_code = $4 WHERE id = $5 RETURNING *`,
            [nextSub, nextName, nextCanon, nextRefCode, u.id]
          );
          await client.query('COMMIT');
          return mapUser(updated[0]);
        }
        const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS c FROM users`);
        const isFirstUser = countRows[0].c === 0;
        const unsubToken = crypto.randomBytes(20).toString('hex');
        const referralCode = generateShortCode('SUB', 6);
        const cleanRefBy = normalizeGrowthCode(referredBy);
        const { rows } = await client.query(
          `INSERT INTO users (id, email, canonical_email, full_name, password_hash, google_sub, role, plan_id, credits_balance, daily_limit, credits_expires_at, marketing_opt_in, unsubscribe_token, referral_code, referred_by, signup_source, signup_landing_path, signup_referrer, signup_network, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE, $12, $13, $14, $15, $16, $17, $18, 'active') RETURNING *`,
          [
            id,
            email,
            canonicalEmail,
            fullName,
            passwordHash,
            googleSub,
            isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.role : 'user',
            isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.planId : 'free',
            isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.creditsBalance : freePlan.credits,
            isFirstUser ? FIRST_USER_BOOTSTRAP_LIMITS.dailyLimit : freePlan.dailyLimit,
            isFirstUser ? null : computeCycleExpiryIso(),
            unsubToken,
            referralCode,
            cleanRefBy,
            String(signupSource || '').slice(0, 60),
            String(signupLandingPath || '').slice(0, 120),
            String(signupReferrer || '').slice(0, 200),
            String(signupNetwork || '').slice(0, 32)
          ]
        );
        await client.query('COMMIT');
        const mapped = mapUser(rows[0]);
        Object.defineProperty(mapped, '_isNewUser', { value: true, enumerable: false });
        return mapped;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async deductOneCredit(userId) {
      const { rows } = await pool.query(
        `UPDATE users SET credits_balance = credits_balance - 1
         WHERE id = $1 AND credits_balance > 0 AND (credits_expires_at IS NULL OR credits_expires_at > NOW()) RETURNING credits_balance`,
        [userId]
      );
      return rows[0] ? rows[0].credits_balance : null;
    },
    async adjustUserCredits(userId, delta, { planId, status } = {}) {
      const { rows } = await pool.query(
        `UPDATE users
         SET credits_balance = GREATEST(0, credits_balance + $1),
             plan_id = COALESCE($2, plan_id),
             status = COALESCE($3, status)
         WHERE id = $4 RETURNING *`,
        [Math.trunc(delta), planId || null, status || null, userId]
      );
      return mapUser(rows[0]);
    },
    async assignUserPlan(userId, planId) {
      const { rows: planRows } = await pool.query(`SELECT * FROM plans WHERE id = $1 LIMIT 1`, [planId]);
      const plan = planRows[0];
      if (!plan) return { error: 'invalid_plan' };
      const nextExpiresAt = computeCycleExpiryIso();
      const { rows } = await pool.query(
        `UPDATE users
         SET plan_id = $1,
             credits_balance = $2,
             daily_limit = $3,
             credits_expires_at = CASE WHEN role = 'admin' THEN NULL ELSE $4::timestamptz END
         WHERE id = $5 RETURNING *`,
        [plan.id, plan.credits, plan.daily_limit, nextExpiresAt, userId]
      );
      return rows[0] ? mapUser(rows[0]) : null;
    },
    async updateUserPassword(userId, passwordHash) {
      const { rows } = await pool.query(
        `UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING *`,
        [passwordHash, userId]
      );
      return rows[0] ? mapUser(rows[0]) : null;
    },
    async setUserStatus(userId, status) {
      const { rows } = await pool.query(
        `UPDATE users SET status = $1 WHERE id = $2 RETURNING *`,
        [status, userId]
      );
      return rows[0] ? mapUser(rows[0]) : null;
    },
    async deleteUser(userId) {
      const { rows } = await pool.query(`DELETE FROM users WHERE id = $1 RETURNING id`, [userId]);
      return Boolean(rows[0]);
    },
    async deleteApplicationById(appId) {
      const { rows } = await pool.query(`DELETE FROM applications WHERE id = $1 RETURNING id`, [appId]);
      return Boolean(rows[0]);
    },
    async deletePaymentById(paymentId) {
      const cur = await this.findPaymentById(paymentId);
      if (!cur) return { error: 'not_found' };
      if (cur.status === 'approved') return { error: 'already_approved' };
      await pool.query(`DELETE FROM payments WHERE id = $1`, [paymentId]);
      return { ok: true };
    },
    async deleteCvEvalLead(leadId) {
      const { rows } = await pool.query(`DELETE FROM cv_eval_leads WHERE id = $1 RETURNING id`, [leadId]);
      return Boolean(rows[0]);
    },
    async deleteTelemetryAlert(alertId) {
      if (!alertId) {
        const { rowCount } = await pool.query(`DELETE FROM telemetry_alerts`);
        return rowCount;
      }
      const { rows } = await pool.query(`DELETE FROM telemetry_alerts WHERE id = $1 RETURNING id`, [alertId]);
      return rows.length;
    },
    async getAdminUserDetail(userId) {
      const user = await this.findUserById(userId);
      if (!user) return null;
      const [profileRes, appsRes, paysRes] = await Promise.all([
        pool.query(
          `SELECT file_name, extraction_method, structured, preferences, updated_at FROM candidate_profiles WHERE user_id = $1`,
          [userId]
        ),
        pool.query(`SELECT * FROM applications WHERE user_id = $1 ORDER BY applied_at DESC LIMIT 40`, [userId]),
        pool.query(`SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`, [userId])
      ]);
      const p = profileRes.rows[0];
      return {
        user,
        profile: p
          ? {
              fileName: p.file_name,
              extractionMethod: p.extraction_method,
              structured: p.structured,
              preferences: p.preferences,
              updatedAt: p.updated_at instanceof Date ? p.updated_at.toISOString() : p.updated_at
            }
          : null,
        applications: appsRes.rows.map(mapApp),
        payments: paysRes.rows.map(mapPayment)
      };
    },
    async getProfile(userId) {
      const { rows } = await pool.query(`SELECT * FROM candidate_profiles WHERE user_id = $1`, [userId]);
      return mapProfile(rows[0]);
    },
    async getProfileSummary(userId) {
      const { rows } = await pool.query(
        `SELECT file_name, extraction_method, structured, preferences, updated_at
         FROM candidate_profiles WHERE user_id = $1`,
        [userId]
      );
      if (!rows[0]) return null;
      return {
        fileName: rows[0].file_name,
        extractionMethod: rows[0].extraction_method,
        rawText: '',
        pdfBase64: '',
        structured: rows[0].structured,
        preferences: rows[0].preferences,
        updatedAt: rows[0].updated_at instanceof Date ? rows[0].updated_at.toISOString() : rows[0].updated_at
      };
    },
    async upsertProfile(userId, profileData) {
      const cvFingerprint = profileData.cvFingerprint ?? (profileData.rawText ? buildCvFingerprint(profileData.rawText) : '');
      const { rows } = await pool.query(
        `INSERT INTO candidate_profiles (user_id, file_name, extraction_method, raw_text, pdf_base64, cv_fingerprint, structured, preferences, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           file_name = EXCLUDED.file_name,
           extraction_method = EXCLUDED.extraction_method,
           raw_text = EXCLUDED.raw_text,
           pdf_base64 = EXCLUDED.pdf_base64,
           cv_fingerprint = COALESCE(NULLIF(EXCLUDED.cv_fingerprint, ''), candidate_profiles.cv_fingerprint),
           structured = EXCLUDED.structured,
           preferences = EXCLUDED.preferences,
           updated_at = NOW()
         RETURNING *`,
        [
          userId,
          profileData.fileName || MESSAGES.profile.defaultFileName,
          profileData.extractionMethod || 'text',
          profileData.rawText || '',
          profileData.pdfBase64 || '',
          cvFingerprint,
          JSON.stringify(profileData.structured || {}),
          JSON.stringify(profileData.preferences || {})
        ]
      );
      return mapProfile(rows[0]);
    },
    async hasDuplicateTrialProfile({ excludeUserId, cvFingerprint = '', phoneTail = '' }) {
      const cleanFp = String(cvFingerprint || '').trim();
      const cleanPhone = String(phoneTail || '').trim();
      if (!cleanFp && !cleanPhone) return false;
      const { rows } = await pool.query(
        `SELECT 1 FROM candidate_profiles
         WHERE user_id <> $1
           AND (
             ($2 <> '' AND cv_fingerprint = $2)
             OR (
               $3 <> ''
               AND LENGTH(regexp_replace(COALESCE(structured->>'phone', ''), '[^0-9]', '', 'g')) >= 7
               AND RIGHT(regexp_replace(COALESCE(structured->>'phone', ''), '[^0-9]', '', 'g'), 9) = $3
             )
           )
         LIMIT 1`,
        [excludeUserId, cleanFp, cleanPhone]
      );
      return rows.length > 0;
    },
    async updateProfilePreferences(userId, preferences) {
      await pool.query(
        `UPDATE candidate_profiles SET preferences = $1::jsonb, updated_at = NOW() WHERE user_id = $2`,
        [JSON.stringify(preferences || {}), userId]
      );
    },
    async countApplicationsToday(userId) {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS c FROM applications
         WHERE user_id = $1
           AND applied_at >= (date_trunc('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
           AND status <> 'skipped'`,
        [userId]
      );
      return rows[0].c;
    },
    async findAppliedByUrl(userId, jobUrl) {
      if (!jobUrl) return null;
      const { rows } = await pool.query(
        `SELECT * FROM applications WHERE user_id = $1 AND job_url = $2 AND status <> 'skipped' LIMIT 1`,
        [userId, jobUrl]
      );
      return rows[0] ? mapApp(rows[0]) : null;
    },
    async getPrepareCache(key) {
      const { rows } = await pool.query(`SELECT result FROM prepare_cache WHERE cache_key = $1`, [key]);
      return rows[0]?.result || null;
    },
    async setPrepareCache(key, result) {
      await pool.query(
        `INSERT INTO prepare_cache (cache_key, result, created_at) VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (cache_key) DO UPDATE SET result = EXCLUDED.result, created_at = NOW()`,
        [key, JSON.stringify(result)]
      );
      if (Math.random() < 0.02) {
        await pool.query(
          `DELETE FROM prepare_cache WHERE cache_key IN (
             SELECT cache_key FROM prepare_cache ORDER BY created_at DESC OFFSET $1
           )`,
          [MAX_PREPARE_CACHE_ENTRIES]
        );
      }
    },
    async getJobSpecCache(urlHash) {
      const { rows } = await pool.query(`SELECT spec FROM job_spec_cache WHERE url_hash = $1`, [urlHash]);
      return rows[0]?.spec || null;
    },
    async setJobSpecCache(urlHash, spec) {
      await pool.query(
        `INSERT INTO job_spec_cache (url_hash, spec, created_at) VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (url_hash) DO UPDATE SET spec = EXCLUDED.spec, created_at = NOW()`,
        [urlHash, JSON.stringify(spec)]
      );
      if (Math.random() < 0.02) {
        await pool.query(
          `DELETE FROM job_spec_cache WHERE url_hash IN (
             SELECT url_hash FROM job_spec_cache ORDER BY created_at DESC OFFSET $1
           )`,
          [MAX_PREPARE_CACHE_ENTRIES]
        );
      }
    },
    async createCreditReservation({ id, userId, jobUrl }) {
      const { rows } = await pool.query(
        `INSERT INTO credit_reservations (id, user_id, job_url, status)
         VALUES ($1, $2, $3, 'reserved') RETURNING *`,
        [id, userId, String(jobUrl || '')]
      );
      if (Math.random() < 0.02) {
        await pool.query(
          `DELETE FROM credit_reservations
           WHERE status <> 'reserved' AND created_at < NOW() - INTERVAL '14 days'`
        ).catch(() => {});
      }
      return rows[0];
    },
    async consumeCreditReservation(id, userId) {
      if (!id) return false;
      const { rowCount } = await pool.query(
        `UPDATE credit_reservations SET status = 'consumed'
         WHERE id = $1 AND user_id = $2 AND status = 'reserved'`,
        [id, userId]
      );
      return rowCount > 0;
    },
    async hasActiveReservation(id, userId, jobUrl = '') {
      if (!id) return false;
      const { rows } = await pool.query(
        `SELECT job_url FROM credit_reservations WHERE id = $1 AND user_id = $2 AND status = 'reserved'`,
        [id, userId]
      );
      if (!rows[0]) return false;
      return Boolean(jobUrl && rows[0].job_url) && rows[0].job_url === jobUrl;
    },
    async countReservationAttemptsToday(userId) {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS c FROM credit_reservations
         WHERE user_id = $1 AND (created_at AT TIME ZONE 'UTC')::date = (NOW() AT TIME ZONE 'UTC')::date`,
        [userId]
      );
      return rows[0].c;
    },
    async countRefundsToday(userId) {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS c FROM credit_reservations
         WHERE user_id = $1 AND status = 'refunded' AND (created_at AT TIME ZONE 'UTC')::date = (NOW() AT TIME ZONE 'UTC')::date`,
        [userId]
      );
      return rows[0].c;
    },
    async refundCreditReservation(id, userId) {
      if (!id) return { error: 'not_found' };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: curRows } = await client.query(
          `SELECT status FROM credit_reservations WHERE id = $1 AND user_id = $2 FOR UPDATE`,
          [id, userId]
        );
        const cur = curRows[0];
        if (!cur) {
          await client.query('ROLLBACK');
          return { error: 'not_found' };
        }
        if (cur.status !== 'reserved') {
          await client.query('ROLLBACK');
          return { error: 'already_processed' };
        }
        await client.query(
          `UPDATE credit_reservations SET status = 'refunded' WHERE id = $1`,
          [id]
        );
        const { rows: userRows } = await client.query(
          `UPDATE users SET credits_balance = credits_balance + 1 WHERE id = $1 RETURNING credits_balance`,
          [userId]
        );
        await client.query('COMMIT');
        return { ok: true, creditsBalance: userRows[0]?.credits_balance ?? 0 };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async createApplication(app) {
      const { rows } = await pool.query(
        `INSERT INTO applications (id, user_id, portal, job_url, job_title, company_name, match_score, answers, status, usage)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10::jsonb) RETURNING *`,
        [app.id, app.userId, app.portal, app.jobUrl, app.jobTitle, app.companyName, app.matchScore, JSON.stringify(app.answers), app.status, JSON.stringify(app.usage)]
      );
      return mapApp(rows[0]);
    },
    async listApplications(userId, limit = 200) {
      const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));
      const { rows } = await pool.query(
        `SELECT * FROM applications WHERE user_id = $1 ORDER BY applied_at DESC LIMIT $2`,
        [userId, safeLimit]
      );
      return rows.map(mapApp);
    },
    async updateApplicationStatus(id, userId, status) {
      const { rows } = await pool.query(
        `UPDATE applications SET status = $1 WHERE id = $2 AND user_id = $3 RETURNING *`,
        [status, id, userId]
      );
      return rows[0] ? mapApp(rows[0]) : null;
    },
    async createPayment(p) {
      const { rows } = await pool.query(
        `INSERT INTO payments (id, user_id, user_email, plan_id, plan_name, method, currency, amount, credits_granted, reference_code, affiliate_code, commission_pen, commission_paid, duration_days, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, FALSE, $13, $14) RETURNING *`,
        [
          p.id,
          p.userId,
          p.userEmail,
          p.planId,
          p.planName,
          p.method,
          p.currency,
          p.amount,
          p.creditsGranted,
          p.referenceCode,
          p.affiliateCode || '',
          Number(p.commissionPen || 0),
          Number(p.durationDays || CREDIT_CYCLE_DAYS),
          p.status
        ]
      );
      return mapPayment(rows[0]);
    },
    async findPaymentById(id) {
      const { rows } = await pool.query(`SELECT * FROM payments WHERE id = $1`, [id]);
      return rows[0] ? mapPayment(rows[0]) : null;
    },
    async updatePaymentReference(id, referenceCode) {
      const { rows } = await pool.query(
        `UPDATE payments SET reference_code = $1 WHERE id = $2 RETURNING *`,
        [String(referenceCode || '').slice(0, 100), id]
      );
      return rows[0] ? mapPayment(rows[0]) : null;
    },
    async reviewPayment(id, action, opts = {}) {
      if (action !== 'approve' && action !== 'reject' && action !== 'refund') {
        return { error: 'invalid_action' };
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: payRows } = await client.query(`SELECT * FROM payments WHERE id = $1 FOR UPDATE`, [id]);
        const pay = payRows[0];
        if (!pay) { await client.query('ROLLBACK'); return { error: 'not_found' }; }
        if (action === 'approve' && (pay.status === 'approved' || pay.status === 'refunded')) {
          await client.query('ROLLBACK');
          return { error: 'already_approved' };
        }
        if (action === 'reject' && pay.status === 'approved') {
          await client.query('ROLLBACK');
          return { error: 'already_approved' };
        }
        if (action === 'refund' && pay.status === 'refunded') {
          await client.query('ROLLBACK');
          return { error: 'already_refunded' };
        }

        const nextStatus = action === 'approve' ? 'approved' : (action === 'refund' ? 'refunded' : 'rejected');
        const nextRef = opts.referenceCode ? String(opts.referenceCode).slice(0, 100) : pay.reference_code;
        if (action === 'approve' && nextRef) {
          const { rows: dupRows } = await client.query(
            `SELECT id FROM payments WHERE reference_code = $1 AND status = 'approved' AND id <> $2 LIMIT 1`,
            [nextRef, id]
          );
          if (dupRows[0]) {
            await client.query('ROLLBACK');
            return { error: 'already_approved' };
          }
        }
        const { rows: updRows } = await client.query(
          `UPDATE payments SET status = $1, reference_code = $2 WHERE id = $3 RETURNING *`,
          [nextStatus, nextRef, id]
        );
        let updatedUser = null;
        if (action === 'approve') {
          const { rows: planRows } = await client.query(`SELECT daily_limit FROM plans WHERE id = $1`, [pay.plan_id]);
          const planDailyLimit = planRows[0]?.daily_limit ?? null;
          const nextExpiresAt = computeCycleExpiryIso(
            Date.now(),
            resolvePlanDurationDays({ id: pay.plan_id, durationDays: pay.duration_days })
          );
          const { rows: userRows } = await client.query(
            `UPDATE users
             SET credits_balance = $1,
                 plan_id = $2,
                 daily_limit = COALESCE($3, daily_limit),
                 credits_expires_at = CASE WHEN role = 'admin' THEN NULL ELSE $4::timestamptz END
             WHERE id = $5 RETURNING *`,
            [pay.credits_granted, pay.plan_id, planDailyLimit, nextExpiresAt, pay.user_id]
          );
          updatedUser = userRows[0] ? mapUser(userRows[0]) : null;
        } else if (action === 'refund' && pay.status === 'approved') {
          const { rows: freeRows } = await client.query(`SELECT daily_limit FROM plans WHERE id = 'free' LIMIT 1`);
          const freeDailyLimit = freeRows[0]?.daily_limit ?? 5;
          const { rows: userRows } = await client.query(
            `UPDATE users
             SET credits_balance = GREATEST(0, credits_balance - $1),
                 plan_id = 'free',
                 daily_limit = $2
             WHERE id = $3 RETURNING *`,
            [pay.credits_granted, freeDailyLimit, pay.user_id]
          );
          updatedUser = userRows[0] ? mapUser(userRows[0]) : null;
        }
        await client.query('COMMIT');
        return { payment: mapPayment(updRows[0]), user: updatedUser };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async addTelemetryAlert(alert) {
      await pool.query(
        `INSERT INTO telemetry_alerts (id, portal, issue, url) VALUES ($1, $2, $3, $4)`,
        [alert.id, alert.portal, alert.issue, alert.url]
      );
      await pool.query(
        `DELETE FROM telemetry_alerts WHERE id IN (
           SELECT id FROM telemetry_alerts ORDER BY created_at DESC OFFSET $1
         )`,
        [MAX_TELEMETRY_ALERTS]
      );
    },
    async getAdminOverview() {
      const [
        settings,
        plans,
        usersRes,
        userCountRes,
        appAggRes,
        payAggRes,
        paysRes,
        portalConfigs,
        alertsRes,
        recentAppsRes,
        leadsRes
      ] = await Promise.all([
        this.getSettings(),
        this.getPlans(),
        pool.query(`
          SELECT
            u.*,
            (cp.user_id IS NOT NULL) AS has_profile,
            COALESCE(cp.file_name, '') AS cv_file_name,
            COALESCE(cp.structured->>'phone', '') AS profile_phone,
            COALESCE(app_counts.apps_count, 0)::int AS apps_count,
            app_counts.last_applied_at AS last_applied_at
          FROM users u
          LEFT JOIN candidate_profiles cp ON cp.user_id = u.id
          LEFT JOIN (
            SELECT user_id, COUNT(*)::int AS apps_count, MAX(applied_at) AS last_applied_at
            FROM applications
            GROUP BY user_id
          ) app_counts ON app_counts.user_id = u.id
          ORDER BY u.created_at DESC
          LIMIT 250
        `),
        pool.query(`
          SELECT
            COUNT(*)::int AS total_users,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS users_24h,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM candidate_profiles cp WHERE cp.user_id = users.id))::int AS users_with_cv
          FROM users
        `),
        pool.query(`
          SELECT
            COUNT(*)::int AS total_applications,
            COALESCE(SUM(CASE WHEN (usage->>'inputTokens') ~ '^[0-9]+$' THEN (usage->>'inputTokens')::bigint ELSE 0 END), 0)::bigint AS total_input_tokens,
            COALESCE(SUM(CASE WHEN (usage->>'outputTokens') ~ '^[0-9]+$' THEN (usage->>'outputTokens')::bigint ELSE 0 END), 0)::bigint AS total_output_tokens,
            COALESCE(SUM(CASE WHEN (usage->>'costUsd') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (usage->>'costUsd')::double precision ELSE 0 END), 0)::double precision AS total_cost_usd
          FROM applications
        `),
        pool.query(`
          SELECT
            COALESCE(SUM(amount) FILTER (WHERE status = 'approved'), 0)::double precision AS revenue_pen,
            COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_payments_count
          FROM payments
        `),
        pool.query(`SELECT * FROM payments ORDER BY created_at DESC LIMIT 200`),
        this.getPortalConfigs(),
        pool.query(`SELECT * FROM telemetry_alerts ORDER BY created_at DESC LIMIT $1`, [MAX_TELEMETRY_ALERTS]),
        pool.query(`
          SELECT a.*, u.email AS user_email
          FROM applications a
          JOIN users u ON u.id = a.user_id
          ORDER BY a.applied_at DESC
          LIMIT 60
        `),
        this.listCvEvalLeads(100)
      ]);

      const agg = appAggRes.rows[0] || {};
      const uStats = userCountRes.rows[0] || {};
      const pStats = payAggRes.rows[0] || {};
      const baseMetrics = computeMetricsSummary(
        {
          totalApplications: agg.total_applications,
          totalInputTokens: agg.total_input_tokens,
          totalOutputTokens: agg.total_output_tokens,
          totalCostUsd: agg.total_cost_usd
        },
        pStats.revenue_pen || 0,
        uStats.total_users || 0,
        settings.usdToPen
      );

      const mappedUsers = usersRes.rows.map((r) => ({
        ...mapUser(r),
        hasProfile: Boolean(r.has_profile),
        cvFileName: r.cv_file_name || '',
        profilePhone: r.profile_phone || '',
        appsCount: Number(r.apps_count || 0),
        lastAppliedAt: r.last_applied_at instanceof Date ? r.last_applied_at.toISOString() : (r.last_applied_at || null)
      }));

      const sourceMap = new Map();
      for (const u of mappedUsers) {
        const key = u.signupSource || (u.referredBy ? `ref:${u.referredBy}` : 'directo');
        sourceMap.set(key, (sourceMap.get(key) || 0) + 1);
      }
      const sourceBreakdown = Array.from(sourceMap.entries())
        .map(([source, count]) => ({ source, count }))
        .sort((a, b) => b.count - a.count);

      return {
        metrics: {
          ...baseMetrics,
          users24h: Number(uStats.users_24h || 0),
          usersWithCv: Number(uStats.users_with_cv || 0),
          pendingPaymentsCount: Number(pStats.pending_payments_count || 0),
          cvEvalLeadsCount: leadsRes.length
        },
        settings,
        plans,
        users: mappedUsers,
        payments: paysRes.rows.map(mapPayment),
        portalConfigs,
        telemetryAlerts: alertsRes.rows.map(mapAlert),
        recentApplications: recentAppsRes.rows.map((r) => ({
          ...mapApp(r),
          userEmail: r.user_email || ''
        })),
        cvEvalLeads: leadsRes,
        sourceBreakdown
      };
    },
    async getMarketingConfig() {
      const { rows } = await pool.query(`SELECT * FROM marketing_config WHERE id = 'default' LIMIT 1`);
      if (rows[0]) return mapMarketingConfig(rows[0]);
      const def = defaultMarketingConfig(config);
      await pool.query(
        `INSERT INTO marketing_config (id, automation_enabled, welcome_email_enabled, payment_email_enabled, tracking_enabled, cooldown_hours, daily_send_cap, sender_name, reply_to_email)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING`,
        [def.id, def.automationEnabled, def.welcomeEmailEnabled, def.paymentEmailEnabled, def.trackingEnabled, def.cooldownHours, def.dailySendCap, def.senderName, def.replyToEmail]
      );
      return def;
    },
    async updateMarketingConfig(patch) {
      const cur = await this.getMarketingConfig();
      const next = {
        automationEnabled: typeof patch.automationEnabled === 'boolean' ? patch.automationEnabled : cur.automationEnabled,
        welcomeEmailEnabled: typeof patch.welcomeEmailEnabled === 'boolean' ? patch.welcomeEmailEnabled : cur.welcomeEmailEnabled,
        paymentEmailEnabled: typeof patch.paymentEmailEnabled === 'boolean' ? patch.paymentEmailEnabled : cur.paymentEmailEnabled,
        trackingEnabled: typeof patch.trackingEnabled === 'boolean' ? patch.trackingEnabled : cur.trackingEnabled,
        cooldownHours: Number.isFinite(Number(patch.cooldownHours)) ? Math.max(12, Math.min(336, Math.trunc(Number(patch.cooldownHours)))) : cur.cooldownHours,
        dailySendCap: Number.isFinite(Number(patch.dailySendCap)) ? Math.max(1, Math.min(5000, Math.trunc(Number(patch.dailySendCap)))) : cur.dailySendCap,
        senderName: typeof patch.senderName === 'string' && patch.senderName.trim() ? patch.senderName.trim().slice(0, 80) : cur.senderName,
        replyToEmail: typeof patch.replyToEmail === 'string' ? patch.replyToEmail.trim().slice(0, 140) : cur.replyToEmail
      };
      const { rows } = await pool.query(
        `INSERT INTO marketing_config (id, automation_enabled, welcome_email_enabled, payment_email_enabled, tracking_enabled, cooldown_hours, daily_send_cap, sender_name, reply_to_email, updated_at)
         VALUES ('default', $1, $2, $3, $4, $5, $6, $7, $8, NOW())
         ON CONFLICT (id) DO UPDATE SET
           automation_enabled = EXCLUDED.automation_enabled,
           welcome_email_enabled = EXCLUDED.welcome_email_enabled,
           payment_email_enabled = EXCLUDED.payment_email_enabled,
           tracking_enabled = EXCLUDED.tracking_enabled,
           cooldown_hours = EXCLUDED.cooldown_hours,
           daily_send_cap = EXCLUDED.daily_send_cap,
           sender_name = EXCLUDED.sender_name,
           reply_to_email = EXCLUDED.reply_to_email,
           updated_at = NOW()
         RETURNING *`,
        [next.automationEnabled, next.welcomeEmailEnabled, next.paymentEmailEnabled, next.trackingEnabled, next.cooldownHours, next.dailySendCap, next.senderName, next.replyToEmail]
      );
      return mapMarketingConfig(rows[0]);
    },
    async ensureUserUnsubscribeToken(userId) {
      const { rows } = await pool.query(`SELECT unsubscribe_token FROM users WHERE id = $1`, [userId]);
      if (rows[0]?.unsubscribe_token) return rows[0].unsubscribe_token;
      const token = crypto.randomBytes(20).toString('hex');
      const { rows: upd } = await pool.query(
        `UPDATE users SET unsubscribe_token = CASE WHEN unsubscribe_token = '' THEN $1 ELSE unsubscribe_token END WHERE id = $2 RETURNING unsubscribe_token`,
        [token, userId]
      );
      return upd[0]?.unsubscribe_token || token;
    },
    async findUserByUnsubscribeToken(token) {
      if (!token) return null;
      const { rows } = await pool.query(
        `SELECT id, email, full_name, marketing_opt_in, marketing_bounced FROM users WHERE unsubscribe_token = $1 LIMIT 1`,
        [token]
      );
      if (rows[0]) {
        return {
          id: rows[0].id,
          email: rows[0].email,
          fullName: rows[0].full_name,
          marketingOptIn: rows[0].marketing_opt_in !== false,
          marketingBounced: Boolean(rows[0].marketing_bounced)
        };
      }
      const { rows: leadRows } = await pool.query(
        `SELECT id, email, marketing_opt_in, marketing_bounced FROM cv_eval_leads WHERE unsubscribe_token = $1 LIMIT 1`,
        [token]
      );
      if (!leadRows[0]) return null;
      return {
        id: leadRows[0].id,
        email: leadRows[0].email,
        fullName: leadRows[0].email.split('@')[0],
        marketingOptIn: leadRows[0].marketing_opt_in !== false,
        marketingBounced: Boolean(leadRows[0].marketing_bounced)
      };
    },
    async setUserMarketingOptIn(userId, optIn) {
      const { rows } = await pool.query(
        `UPDATE users
         SET marketing_opt_in = $1,
             marketing_unsubscribed_at = CASE WHEN $1 THEN NULL ELSE NOW() END
         WHERE id = $2 RETURNING *`,
        [Boolean(optIn), userId]
      );
      return mapUser(rows[0]);
    },
    async setUserUnsubscribeByToken(token, optIn) {
      if (!token) return { found: false, email: null, subscribed: false };
      const { rows } = await pool.query(
        `UPDATE users
         SET marketing_opt_in = $1,
             marketing_unsubscribed_at = CASE WHEN $1 THEN NULL ELSE NOW() END
         WHERE unsubscribe_token = $2
         RETURNING email, marketing_opt_in`,
        [Boolean(optIn), token]
      );
      if (rows[0]) {
        return { found: true, email: rows[0].email, subscribed: rows[0].marketing_opt_in !== false };
      }
      const { rows: leadRows } = await pool.query(
        `UPDATE cv_eval_leads
         SET marketing_opt_in = $1,
             updated_at = NOW()
         WHERE unsubscribe_token = $2
         RETURNING email, marketing_opt_in`,
        [Boolean(optIn), token]
      );
      if (!leadRows[0]) return { found: false, email: null, subscribed: false };
      return { found: true, email: leadRows[0].email, subscribed: leadRows[0].marketing_opt_in !== false };
    },
    async markEmailBounced(email) {
      const clean = String(email || '').trim().toLowerCase();
      if (!clean) return;
      await pool.query(`UPDATE users SET marketing_bounced = TRUE WHERE LOWER(email) = $1`, [clean]);
      await pool.query(`UPDATE cv_eval_leads SET marketing_bounced = TRUE WHERE LOWER(email) = $1`, [clean]);
    },
    async listUsersForMarketing() {
      const { rows } = await pool.query(`
        SELECT
          u.id, u.email, u.full_name, u.role, u.plan_id, u.credits_balance, u.daily_limit,
          u.status, u.credits_expires_at, u.created_at,
          u.marketing_opt_in, u.marketing_unsubscribed_at, u.marketing_bounced, u.unsubscribe_token,
          EXISTS (SELECT 1 FROM candidate_profiles cp WHERE cp.user_id = u.id) AS has_cv,
          COALESCE(app_agg.apps_count, 0)::int AS applications_count,
          app_agg.last_app_at,
          COALESCE(pay_agg.paid_count, 0)::int AS approved_payments_count,
          pay_agg.last_paid_at
        FROM users u
        LEFT JOIN (
          SELECT user_id, COUNT(*) AS apps_count, MAX(applied_at) AS last_app_at
          FROM applications WHERE status <> 'skipped'
          GROUP BY user_id
        ) app_agg ON app_agg.user_id = u.id
        LEFT JOIN (
          SELECT user_id, COUNT(*) AS paid_count, MAX(created_at) AS last_paid_at
          FROM payments WHERE status = 'approved'
          GROUP BY user_id
        ) pay_agg ON pay_agg.user_id = u.id
        WHERE u.status = 'active'
        ORDER BY u.created_at DESC
      `);
      return rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name || '',
        role: r.role,
        planId: r.plan_id,
        creditsBalance: Number(r.credits_balance || 0),
        dailyLimit: Number(r.daily_limit || 0),
        status: r.status,
        creditsExpiresAt: r.credits_expires_at instanceof Date ? r.credits_expires_at.toISOString() : (r.credits_expires_at || null),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
        marketingOptIn: r.marketing_opt_in !== false,
        marketingUnsubscribedAt: r.marketing_unsubscribed_at instanceof Date ? r.marketing_unsubscribed_at.toISOString() : (r.marketing_unsubscribed_at || null),
        marketingBounced: Boolean(r.marketing_bounced),
        unsubscribeToken: r.unsubscribe_token || '',
        hasCv: Boolean(r.has_cv),
        applicationsCount: Number(r.applications_count || 0),
        lastApplicationAt: r.last_app_at instanceof Date ? r.last_app_at.toISOString() : (r.last_app_at || null),
        approvedPaymentsCount: Number(r.approved_payments_count || 0),
        lastApprovedPaymentAt: r.last_paid_at instanceof Date ? r.last_paid_at.toISOString() : (r.last_paid_at || null)
      }));
    },
    async listMarketingSentLogs() {
      const { rows } = await pool.query(`
        SELECT id, user_id, recipient_email, lifecycle_state, sequence_step, sent_at
        FROM email_campaign_logs
        WHERE status = 'SENT'
        ORDER BY sent_at DESC
      `);
      return rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        recipientEmail: r.recipient_email,
        lifecycleState: r.lifecycle_state,
        sequenceStep: Number(r.sequence_step || 0),
        sentAt: r.sent_at instanceof Date ? r.sent_at.toISOString() : r.sent_at
      }));
    },
    async countMarketingSentLast24h(nowMs = Date.now()) {
      const since = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS c FROM email_campaign_logs WHERE status = 'SENT' AND sent_at >= $1::timestamptz`,
        [since]
      );
      return rows[0]?.c || 0;
    },
    async getMarketingEngagementStats(days = 30) {
      const since = new Date(Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000).toISOString();
      const { rows } = await pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'SENT')::int AS sent,
           COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
           COUNT(*) FILTER (WHERE status = 'BOUNCED')::int AS bounced,
           COUNT(*) FILTER (WHERE status = 'SENT' AND open_count > 0)::int AS opened,
           COUNT(*) FILTER (WHERE status = 'SENT' AND click_count > 0)::int AS clicked
         FROM email_campaign_logs
         WHERE sent_at >= $1::timestamptz`,
        [since]
      );
      const r = rows[0] || {};
      return {
        totalSent30d: Number(r.sent || 0),
        totalFailed30d: Number(r.failed || 0),
        totalBounced30d: Number(r.bounced || 0),
        totalOpened30d: Number(r.opened || 0),
        totalClicked30d: Number(r.clicked || 0)
      };
    },
    async createEmailCampaign(c) {
      const { rows } = await pool.query(
        `INSERT INTO email_campaigns (id, kind, name, subject, segment_filter, total_recipients, sent_count, failed_count, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10::timestamptz) RETURNING *`,
        [
          c.id,
          c.kind || 'broadcast',
          String(c.name || '').slice(0, 140),
          String(c.subject || '').slice(0, 240),
          JSON.stringify(c.segmentFilter || {}),
          Number(c.totalRecipients || 0),
          Number(c.sentCount || 0),
          Number(c.failedCount || 0),
          String(c.createdBy || '').slice(0, 120),
          c.createdAt || new Date().toISOString()
        ]
      );
      return mapEmailCampaign(rows[0]);
    },
    async updateEmailCampaignCounts(id, { sentCount, failedCount }) {
      const { rows } = await pool.query(
        `UPDATE email_campaigns SET sent_count = $1, failed_count = $2 WHERE id = $3 RETURNING *`,
        [Number(sentCount || 0), Number(failedCount || 0), id]
      );
      return mapEmailCampaign(rows[0]);
    },
    async listEmailCampaigns(limit = 30) {
      const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
      const { rows } = await pool.query(
        `SELECT * FROM email_campaigns ORDER BY created_at DESC LIMIT $1`,
        [safeLimit]
      );
      return rows.map(mapEmailCampaign);
    },
    async createMarketingLog(log) {
      const { rows } = await pool.query(
        `INSERT INTO email_campaign_logs (id, campaign_id, user_id, recipient_email, lifecycle_state, sequence_step, template_key, subject, status, provider, message_id, error_message, sent_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz) RETURNING *`,
        [
          log.id,
          log.campaignId || '',
          log.userId || null,
          log.recipientEmail,
          log.lifecycleState,
          Number(log.sequenceStep || 0),
          log.templateKey,
          String(log.subject || '').slice(0, 300),
          log.status || 'SENT',
          String(log.provider || '').slice(0, 40),
          String(log.messageId || '').slice(0, 200),
          String(log.errorMessage || '').slice(0, 500),
          log.sentAt || new Date().toISOString()
        ]
      );
      return mapMarketingLog(rows[0]);
    },
    async listMarketingLogs({ status = 'ALL', search = '', campaignId = '', limit = 100 } = {}) {
      const safeLimit = Math.max(1, Math.min(300, Number(limit) || 100));
      const clauses = [];
      const params = [];
      if (status && status !== 'ALL') {
        if (status === 'OPENED') {
          clauses.push(`open_count > 0`);
        } else if (status === 'CLICKED') {
          clauses.push(`click_count > 0`);
        } else {
          params.push(status);
          clauses.push(`status = $${params.length}`);
        }
      }
      if (campaignId) {
        params.push(campaignId);
        clauses.push(`campaign_id = $${params.length}`);
      }
      if (search && search.trim()) {
        params.push(`%${search.trim().toLowerCase()}%`);
        clauses.push(`(LOWER(recipient_email) LIKE $${params.length} OR LOWER(subject) LIKE $${params.length} OR LOWER(template_key) LIKE $${params.length})`);
      }
      params.push(safeLimit);
      const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const { rows } = await pool.query(
        `SELECT * FROM email_campaign_logs ${whereSql} ORDER BY sent_at DESC LIMIT $${params.length}`,
        params
      );
      return rows.map(mapMarketingLog);
    },
    async recordMarketingTrackingEvent(logId, kind) {
      if (!logId) return null;
      if (kind === 'open') {
        const { rows } = await pool.query(
          `UPDATE email_campaign_logs
           SET open_count = open_count + 1,
               opened_at = COALESCE(opened_at, NOW())
           WHERE id = $1 RETURNING id`,
          [logId]
        );
        return rows[0] || null;
      }
      if (kind === 'click') {
        const { rows } = await pool.query(
          `UPDATE email_campaign_logs
           SET click_count = click_count + 1,
               clicked_at = COALESCE(clicked_at, NOW()),
               open_count = GREATEST(open_count, 1),
               opened_at = COALESCE(opened_at, NOW())
           WHERE id = $1 RETURNING id`,
          [logId]
        );
        return rows[0] || null;
      }
      return null;
    },
    async ensureUserReferralCode(userId) {
      const { rows } = await pool.query(`SELECT referral_code FROM users WHERE id = $1`, [userId]);
      if (!rows[0]) return '';
      if (rows[0].referral_code) return rows[0].referral_code;
      const code = generateShortCode('SUB', 6);
      const { rows: upd } = await pool.query(
        `UPDATE users SET referral_code = $1 WHERE id = $2 AND referral_code = '' RETURNING referral_code`,
        [code, userId]
      );
      return upd[0]?.referral_code || code;
    },
    async getUserReferralSummary(userId) {
      const code = await this.ensureUserReferralCode(userId);
      if (!code) return null;
      const [{ rows: invRows }, { rows: rewRows }] = await Promise.all([
        pool.query(`SELECT COUNT(*)::int AS c FROM users WHERE referred_by = $1 AND id <> $2`, [code, userId]),
        pool.query(
          `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(credits_awarded), 0)::int AS total FROM referral_rewards WHERE inviter_user_id = $1`,
          [userId]
        )
      ]);
      return {
        referralCode: code,
        invitedCount: Number(invRows[0]?.c || 0),
        rewardedCount: Number(rewRows[0]?.cnt || 0),
        creditsEarnedTotal: Number(rewRows[0]?.total || 0)
      };
    },
    async grantReferralRewardIfEligible({ inviteeUserId }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: invRes } = await client.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [inviteeUserId]);
        const invitee = invRes[0];
        if (!invitee || !invitee.referred_by || invitee.user_referral_rewarded) {
          await client.query('ROLLBACK');
          return { rewarded: false };
        }
        const { rows: inviterRows } = await client.query(
          `SELECT * FROM users WHERE referral_code = $1 AND id <> $2 AND status = 'active' LIMIT 1 FOR UPDATE`,
          [invitee.referred_by, invitee.id]
        );
        const inviter = inviterRows[0];
        if (!inviter || (inviter.canonical_email && invitee.canonical_email && inviter.canonical_email === invitee.canonical_email)) {
          await client.query('ROLLBACK');
          return { rewarded: false };
        }
        const { rows: fpRows } = await client.query(
          `SELECT user_id, cv_fingerprint FROM candidate_profiles WHERE user_id = ANY($1::text[])`,
          [[inviter.id, invitee.id]]
        );
        const fpByUser = Object.fromEntries(fpRows.map((r) => [r.user_id, r.cv_fingerprint]));
        if (fpByUser[inviter.id] && fpByUser[invitee.id] && fpByUser[inviter.id] === fpByUser[invitee.id]) {
          await client.query('ROLLBACK');
          return { rewarded: false };
        }
        const { rows: dupRew } = await client.query(`SELECT 1 FROM referral_rewards WHERE invitee_user_id = $1`, [invitee.id]);
        if (dupRew.length) {
          await client.query('ROLLBACK');
          return { rewarded: false };
        }
        const { rows: recentRows } = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM referral_rewards WHERE inviter_user_id = $1 AND created_at >= NOW() - INTERVAL '30 days'`,
          [inviter.id]
        );
        if (Number(recentRows[0]?.cnt || 0) >= USER_REFERRAL_MAX_PER_MONTH) {
          await client.query('ROLLBACK');
          return { rewarded: false };
        }
        await client.query(`UPDATE users SET user_referral_rewarded = TRUE WHERE id = $1`, [invitee.id]);
        await client.query(`UPDATE users SET credits_balance = credits_balance + $1 WHERE id = $2`, [USER_REFERRAL_BONUS_CREDITS, inviter.id]);
        await client.query(
          `INSERT INTO referral_rewards (id, inviter_user_id, invitee_user_id, credits_awarded) VALUES ($1, $2, $3, $4)`,
          [newId('ref'), inviter.id, invitee.id, USER_REFERRAL_BONUS_CREDITS]
        );
        await client.query('COMMIT');
        return { rewarded: true, inviterId: inviter.id, creditsAwarded: USER_REFERRAL_BONUS_CREDITS };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async getAffiliatePartnerByCode(rawCode) {
      const code = normalizeGrowthCode(rawCode);
      if (!code) return null;
      const { rows } = await pool.query(`SELECT * FROM affiliate_partners WHERE code = $1 LIMIT 1`, [code]);
      const r = rows[0];
      return r ? {
        id: r.id,
        code: r.code,
        partnerName: r.partner_name,
        partnerEmail: r.partner_email,
        partnerPhone: r.partner_phone,
        commissionPct: Number(r.commission_pct),
        buyerBonusCredits: Number(r.buyer_bonus_credits),
        active: Boolean(r.active),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
      } : null;
    },
    async upsertAffiliatePartner({ code, partnerName, partnerEmail = '', partnerPhone = '', commissionPct = 30, buyerBonusCredits = 10, active = true }) {
      const cleanCode = normalizeGrowthCode(code);
      const safePct = Number(commissionPct);
      const safeBonus = Math.max(0, Math.min(50, Math.trunc(Number(buyerBonusCredits ?? 10))));
      const { rows } = await pool.query(
        `INSERT INTO affiliate_partners (id, code, partner_name, partner_email, partner_phone, commission_pct, buyer_bonus_credits, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (code) DO UPDATE SET
           partner_name = EXCLUDED.partner_name,
           partner_email = EXCLUDED.partner_email,
           partner_phone = EXCLUDED.partner_phone,
           commission_pct = EXCLUDED.commission_pct,
           buyer_bonus_credits = EXCLUDED.buyer_bonus_credits,
           active = EXCLUDED.active
         RETURNING *`,
        [
          newId('aff'),
          cleanCode,
          String(partnerName || cleanCode).slice(0, 120),
          String(partnerEmail || '').trim().toLowerCase().slice(0, 200),
          String(partnerPhone || '').trim().slice(0, 40),
          safePct,
          safeBonus,
          Boolean(active)
        ]
      );
      const r = rows[0];
      return {
        id: r.id,
        code: r.code,
        partnerName: r.partner_name,
        partnerEmail: r.partner_email,
        partnerPhone: r.partner_phone,
        commissionPct: Number(r.commission_pct),
        buyerBonusCredits: Number(r.buyer_bonus_credits),
        active: Boolean(r.active),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
      };
    },
    async listAffiliatePartnersWithStats() {
      const { rows } = await pool.query(`
        SELECT a.*,
          COUNT(p.id) FILTER (WHERE p.status = 'approved')::int AS sales_count,
          COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'approved'), 0)::double precision AS gross_pen,
          COALESCE(SUM(p.commission_pen) FILTER (WHERE p.status = 'approved'), 0)::double precision AS commission_pen,
          COUNT(p.id) FILTER (WHERE p.status = 'approved' AND p.commission_paid = FALSE)::int AS unpaid_sales_count,
          COALESCE(SUM(p.commission_pen) FILTER (WHERE p.status = 'approved' AND p.commission_paid = FALSE), 0)::double precision AS unpaid_commission_pen
        FROM affiliate_partners a
        LEFT JOIN payments p ON p.affiliate_code = a.code
        GROUP BY a.id
        ORDER BY a.created_at DESC
      `);
      return rows.map((r) => ({
        id: r.id,
        code: r.code,
        partnerName: r.partner_name,
        partnerEmail: r.partner_email,
        partnerPhone: r.partner_phone,
        commissionPct: Number(r.commission_pct),
        buyerBonusCredits: Number(r.buyer_bonus_credits),
        active: Boolean(r.active),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
        salesCount: Number(r.sales_count || 0),
        grossPen: Number(Number(r.gross_pen || 0).toFixed(2)),
        commissionPen: Number(Number(r.commission_pen || 0).toFixed(2)),
        unpaidSalesCount: Number(r.unpaid_sales_count || 0),
        unpaidCommissionPen: Number(Number(r.unpaid_commission_pen || 0).toFixed(2))
      }));
    },
    async markAffiliateCommissionsPaid(rawCode) {
      const code = normalizeGrowthCode(rawCode);
      const res = await pool.query(
        `UPDATE payments SET commission_paid = TRUE WHERE affiliate_code = $1 AND status = 'approved' AND commission_paid = FALSE`,
        [code]
      );
      return { ok: true, updatedCount: Number(res.rowCount || 0) };
    },
    async createVoucherBatch({ batchName, partnerOrg = '', planId = 'plus_90', creditsAmount = 120, dailyLimit = 20, durationDays = 30, count = 1, codePrefix = 'B2B' }) {
      const cleanBatch = String(batchName).trim().slice(0, 120);
      const cleanOrg = String(partnerOrg || '').trim().slice(0, 120);
      const created = [];
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (let i = 0; i < count; i++) {
          let inserted = null;
          for (let attempt = 0; attempt < 5 && !inserted; attempt++) {
            const code = generateShortCode(codePrefix, 6);
            const { rows } = await client.query(
              `INSERT INTO vouchers (code, batch_name, partner_org, plan_id, credits_amount, daily_limit, duration_days)
               VALUES ($1, $2, $3, $4, $5, $6, $7)
               ON CONFLICT (code) DO NOTHING RETURNING *`,
              [code, cleanBatch, cleanOrg, planId, creditsAmount, dailyLimit, durationDays]
            );
            inserted = rows[0] || null;
          }
          if (inserted) {
            created.push({
              code: inserted.code,
              batchName: inserted.batch_name,
              partnerOrg: inserted.partner_org,
              planId: inserted.plan_id,
              creditsAmount: inserted.credits_amount,
              dailyLimit: inserted.daily_limit,
              durationDays: inserted.duration_days,
              redeemedAt: null,
              createdAt: inserted.created_at instanceof Date ? inserted.created_at.toISOString() : inserted.created_at
            });
          }
        }
        await client.query('COMMIT');
        return created;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async listVoucherBatches() {
      const { rows } = await pool.query(`
        SELECT batch_name,
               MAX(partner_org) AS partner_org,
               MAX(plan_id) AS plan_id,
               MAX(credits_amount)::int AS credits_amount,
               MAX(duration_days)::int AS duration_days,
               COUNT(*)::int AS total_count,
               COUNT(*) FILTER (WHERE redeemed_at IS NOT NULL)::int AS redeemed_count,
               MAX(created_at) AS created_at
        FROM vouchers
        GROUP BY batch_name
        ORDER BY MAX(created_at) DESC
      `);
      return rows.map((r) => ({
        batchName: r.batch_name,
        partnerOrg: r.partner_org || '',
        planId: r.plan_id,
        creditsAmount: Number(r.credits_amount || 0),
        durationDays: Number(r.duration_days || 30),
        totalCount: Number(r.total_count || 0),
        redeemedCount: Number(r.redeemed_count || 0),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
      }));
    },
    async listVouchersByBatch(batchName) {
      const { rows } = await pool.query(`SELECT * FROM vouchers WHERE batch_name = $1 ORDER BY redeemed_at IS NULL DESC, code ASC`, [batchName]);
      return rows.map((r) => ({
        code: r.code,
        batchName: r.batch_name,
        partnerOrg: r.partner_org || '',
        planId: r.plan_id,
        creditsAmount: r.credits_amount,
        dailyLimit: r.daily_limit,
        durationDays: r.duration_days,
        redeemedByUserId: r.redeemed_by_user_id || null,
        redeemedByEmail: r.redeemed_by_email || '',
        redeemedAt: r.redeemed_at instanceof Date ? r.redeemed_at.toISOString() : (r.redeemed_at || null),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
      }));
    },
    async redeemVoucher({ code, userId }) {
      const cleanCode = normalizeGrowthCode(code);
      if (!cleanCode) return { error: 'not_found' };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: vRows } = await client.query(`SELECT * FROM vouchers WHERE code = $1 FOR UPDATE`, [cleanCode]);
        const v = vRows[0];
        if (!v) { await client.query('ROLLBACK'); return { error: 'not_found' }; }
        if (v.redeemed_at) { await client.query('ROLLBACK'); return { error: 'already_redeemed' }; }
        const { rows: dupBatch } = await client.query(
          `SELECT 1 FROM vouchers WHERE batch_name = $1 AND redeemed_by_user_id = $2 LIMIT 1`,
          [v.batch_name, userId]
        );
        if (dupBatch.length) { await client.query('ROLLBACK'); return { error: 'batch_duplicate' }; }
        const { rows: uRows } = await client.query(`SELECT * FROM users WHERE id = $1 FOR UPDATE`, [userId]);
        const u = uRows[0];
        if (!u) { await client.query('ROLLBACK'); return { error: 'not_found' }; }
        const nextCredits = Math.max(0, Number(u.credits_balance || 0)) + Number(v.credits_amount || 0);
        const nextDaily = Math.max(Number(u.daily_limit || 10), Number(v.daily_limit || 20));
        const baseMs = Math.max(Date.now(), u.credits_expires_at ? Date.parse(u.credits_expires_at) || Date.now() : Date.now());
        const nextExp = u.role === 'admin' ? null : computeCycleExpiryIso(baseMs, v.duration_days || 30);
        const { rows: updV } = await client.query(
          `UPDATE vouchers SET redeemed_by_user_id = $1, redeemed_by_email = $2, redeemed_at = NOW() WHERE code = $3 RETURNING *`,
          [userId, u.email, cleanCode]
        );
        const { rows: updU } = await client.query(
          `UPDATE users SET plan_id = $1, credits_balance = $2, daily_limit = $3, credits_expires_at = $4 WHERE id = $5 RETURNING *`,
          [v.plan_id, nextCredits, nextDaily, nextExp, userId]
        );
        await client.query('COMMIT');
        return {
          ok: true,
          voucher: {
            code: updV[0].code,
            batchName: updV[0].batch_name,
            creditsAmount: updV[0].credits_amount,
            durationDays: updV[0].duration_days
          },
          user: mapUser(updU[0])
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async createPartnerInquiry({ type = 'b2b', name, email, phone = '', orgName = '', volume = '', message = '' }) {
      const id = newId('inq');
      const { rows } = await pool.query(
        `INSERT INTO partner_inquiries (id, inquiry_type, name, email, phone, org_name, volume, message)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [
          id,
          String(type || 'b2b').slice(0, 30),
          String(name || '').trim().slice(0, 120),
          String(email || '').trim().toLowerCase().slice(0, 200),
          String(phone || '').trim().slice(0, 40),
          String(orgName || '').trim().slice(0, 120),
          String(volume || '').trim().slice(0, 60),
          String(message || '').trim().slice(0, 1000)
        ]
      );
      const r = rows[0];
      return {
        id: r.id,
        type: r.inquiry_type,
        name: r.name,
        email: r.email,
        phone: r.phone,
        orgName: r.org_name,
        volume: r.volume,
        message: r.message,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
      };
    },
    async listPartnerInquiries(limit = 60) {
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 60));
      const { rows } = await pool.query(`SELECT * FROM partner_inquiries ORDER BY created_at DESC LIMIT $1`, [safeLimit]);
      return rows.map((r) => ({
        id: r.id,
        type: r.inquiry_type,
        name: r.name,
        email: r.email,
        phone: r.phone,
        orgName: r.org_name,
        volume: r.volume,
        message: r.message,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at
      }));
    },
    async upsertCvEvalLead({ email, canonicalEmail = '', targetRole = '', targetCountry = 'PE', score = 0, summary = '', issues = [], missingKeywords = [] }) {
      const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 200);
      const canon = canonicalEmail || canonicalizeEmail(cleanEmail);
      const id = newId('cvl');
      const unsubToken = crypto.randomBytes(20).toString('hex');
      const { rows } = await pool.query(
        `INSERT INTO cv_eval_leads (id, email, canonical_email, target_role, target_country, score, summary, issues, missing_keywords, unsubscribe_token)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)
         ON CONFLICT (email) DO UPDATE SET
           target_role = CASE WHEN EXCLUDED.target_role <> '' THEN EXCLUDED.target_role ELSE cv_eval_leads.target_role END,
           target_country = EXCLUDED.target_country,
           score = EXCLUDED.score,
           summary = EXCLUDED.summary,
           issues = EXCLUDED.issues,
           missing_keywords = EXCLUDED.missing_keywords,
           updated_at = NOW()
         RETURNING *`,
        [
          id,
          cleanEmail,
          canon,
          String(targetRole || '').trim().slice(0, 120),
          String(targetCountry || 'PE').slice(0, 8),
          Math.trunc(Number(score || 0)),
          String(summary || '').slice(0, 500),
          JSON.stringify(Array.isArray(issues) ? issues.slice(0, 6) : []),
          JSON.stringify(Array.isArray(missingKeywords) ? missingKeywords.slice(0, 8) : []),
          unsubToken
        ]
      );
      const r = rows[0];
      return {
        id: r.id,
        email: r.email,
        canonicalEmail: r.canonical_email,
        targetRole: r.target_role,
        targetCountry: r.target_country,
        score: Number(r.score || 0),
        summary: r.summary,
        issues: r.issues || [],
        missingKeywords: r.missing_keywords || [],
        marketingOptIn: r.marketing_opt_in !== false,
        marketingBounced: Boolean(r.marketing_bounced),
        unsubscribeToken: r.unsubscribe_token,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
        updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at
      };
    },
    async listCvEvalLeads(limit = 200) {
      const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));
      const { rows } = await pool.query(`SELECT * FROM cv_eval_leads ORDER BY updated_at DESC LIMIT $1`, [safeLimit]);
      return rows.map((r) => ({
        id: r.id,
        email: r.email,
        canonicalEmail: r.canonical_email,
        targetRole: r.target_role,
        targetCountry: r.target_country,
        score: Number(r.score || 0),
        summary: r.summary,
        issues: r.issues || [],
        missingKeywords: r.missing_keywords || [],
        marketingOptIn: r.marketing_opt_in !== false,
        marketingBounced: Boolean(r.marketing_bounced),
        unsubscribeToken: r.unsubscribe_token,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
        updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at
      }));
    }
  };
}
