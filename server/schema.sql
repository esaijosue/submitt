CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_pen NUMERIC(10, 2) NOT NULL DEFAULT 0,
  price_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
  credits INT NOT NULL DEFAULT 0,
  daily_limit INT NOT NULL DEFAULT 10,
  billing_type TEXT NOT NULL DEFAULT 'one_time',
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS portal_configs (
  portal TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  version INT NOT NULL DEFAULT 1,
  selectors JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  google_sub TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user',
  plan_id TEXT NOT NULL DEFAULT 'free',
  credits_balance INT NOT NULL DEFAULT 10,
  daily_limit INT NOT NULL DEFAULT 10,
  status TEXT NOT NULL DEFAULT 'active',
  canonical_email TEXT NOT NULL DEFAULT '',
  credits_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS canonical_email TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS credits_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_opt_in BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_unsubscribed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_bounced BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS unsubscribe_token TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS user_referral_rewarded BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_source TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_landing_path TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_referrer TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_network TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE;
UPDATE users SET credits_expires_at = created_at + INTERVAL '30 days' WHERE role <> 'admin' AND credits_expires_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub <> '';
CREATE INDEX IF NOT EXISTS idx_users_canonical_email ON users(canonical_email) WHERE canonical_email <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_unsubscribe_token ON users(unsubscribe_token) WHERE unsubscribe_token <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code ON users(referral_code) WHERE referral_code <> '';

CREATE TABLE IF NOT EXISTS candidate_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL DEFAULT '',
  extraction_method TEXT NOT NULL DEFAULT 'text',
  raw_text TEXT NOT NULL DEFAULT '',
  pdf_base64 TEXT NOT NULL DEFAULT '',
  cv_fingerprint TEXT NOT NULL DEFAULT '',
  structured JSONB NOT NULL,
  preferences JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE candidate_profiles ADD COLUMN IF NOT EXISTS pdf_base64 TEXT NOT NULL DEFAULT '';
ALTER TABLE candidate_profiles ADD COLUMN IF NOT EXISTS cv_fingerprint TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_profiles_cv_fingerprint ON candidate_profiles(cv_fingerprint) WHERE cv_fingerprint <> '';

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  portal TEXT NOT NULL,
  job_url TEXT NOT NULL,
  job_title TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  match_score INT NOT NULL DEFAULT 0,
  answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'applied',
  usage JSONB NOT NULL DEFAULT '{}'::jsonb,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_applications_user_url ON applications(user_id, job_url);
CREATE INDEX IF NOT EXISTS idx_applications_user_date ON applications(user_id, applied_at DESC);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  method TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'PEN',
  amount NUMERIC(10, 2) NOT NULL,
  credits_granted INT NOT NULL,
  reference_code TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_user_date ON payments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_status_date ON payments(status, created_at DESC);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS affiliate_code TEXT NOT NULL DEFAULT '';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS commission_pen NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS commission_paid BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS duration_days INT NOT NULL DEFAULT 30;
CREATE INDEX IF NOT EXISTS idx_payments_affiliate_code ON payments(affiliate_code) WHERE affiliate_code <> '';

CREATE TABLE IF NOT EXISTS prepare_cache (
  cache_key TEXT PRIMARY KEY,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prepare_cache_created ON prepare_cache(created_at);

CREATE TABLE IF NOT EXISTS telemetry_alerts (
  id TEXT PRIMARY KEY,
  portal TEXT NOT NULL,
  issue TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_telemetry_alerts_created ON telemetry_alerts(created_at DESC);

CREATE TABLE IF NOT EXISTS job_spec_cache (
  url_hash TEXT PRIMARY KEY,
  spec JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_spec_cache_created ON job_spec_cache(created_at);

CREATE TABLE IF NOT EXISTS credit_reservations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'reserved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_reservations_user ON credit_reservations(user_id, status);
CREATE INDEX IF NOT EXISTS idx_credit_reservations_created ON credit_reservations(created_at);
CREATE INDEX IF NOT EXISTS idx_credit_reservations_user_date ON credit_reservations(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS marketing_config (
  id TEXT PRIMARY KEY,
  automation_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  welcome_email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  payment_email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  tracking_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  cooldown_hours INT NOT NULL DEFAULT 72,
  daily_send_cap INT NOT NULL DEFAULT 100,
  sender_name TEXT NOT NULL DEFAULT 'Josué de Submitt',
  reply_to_email TEXT NOT NULL DEFAULT 'hola@submittcv.com',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_campaigns (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'broadcast',
  name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  segment_filter JSONB NOT NULL DEFAULT '{}'::jsonb,
  total_recipients INT NOT NULL DEFAULT 0,
  sent_count INT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_campaigns_created ON email_campaigns(created_at DESC);

CREATE TABLE IF NOT EXISTS email_campaign_logs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL DEFAULT '',
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  lifecycle_state TEXT NOT NULL,
  sequence_step INT NOT NULL DEFAULT 0,
  template_key TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SENT',
  provider TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  open_count INT NOT NULL DEFAULT 0,
  click_count INT NOT NULL DEFAULT 0,
  opened_at TIMESTAMPTZ,
  clicked_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_logs_sent_at ON email_campaign_logs(sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_logs_recipient ON email_campaign_logs(LOWER(recipient_email));
CREATE INDEX IF NOT EXISTS idx_email_logs_user_state ON email_campaign_logs(user_id, lifecycle_state);
CREATE INDEX IF NOT EXISTS idx_email_logs_campaign ON email_campaign_logs(campaign_id) WHERE campaign_id <> '';

CREATE TABLE IF NOT EXISTS affiliate_partners (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  partner_name TEXT NOT NULL,
  partner_email TEXT NOT NULL DEFAULT '',
  partner_phone TEXT NOT NULL DEFAULT '',
  commission_pct NUMERIC(5, 2) NOT NULL DEFAULT 30.00,
  buyer_bonus_credits INT NOT NULL DEFAULT 10,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vouchers (
  code TEXT PRIMARY KEY,
  batch_name TEXT NOT NULL,
  partner_org TEXT NOT NULL DEFAULT '',
  plan_id TEXT NOT NULL DEFAULT 'plus_90',
  credits_amount INT NOT NULL DEFAULT 120,
  daily_limit INT NOT NULL DEFAULT 20,
  duration_days INT NOT NULL DEFAULT 30,
  redeemed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  redeemed_by_email TEXT NOT NULL DEFAULT '',
  redeemed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vouchers_batch ON vouchers(batch_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_vouchers_redeemed_user ON vouchers(redeemed_by_user_id) WHERE redeemed_by_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS partner_inquiries (
  id TEXT PRIMARY KEY,
  inquiry_type TEXT NOT NULL DEFAULT 'b2b',
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  org_name TEXT NOT NULL DEFAULT '',
  volume TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS referral_rewards (
  id TEXT PRIMARY KEY,
  inviter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credits_awarded INT NOT NULL DEFAULT 15,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_referral_rewards_inviter ON referral_rewards(inviter_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cv_eval_leads (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  canonical_email TEXT NOT NULL DEFAULT '',
  target_role TEXT NOT NULL DEFAULT '',
  target_country TEXT NOT NULL DEFAULT 'PE',
  score INT NOT NULL DEFAULT 0,
  summary TEXT NOT NULL DEFAULT '',
  issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
  marketing_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  marketing_bounced BOOLEAN NOT NULL DEFAULT FALSE,
  unsubscribe_token TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cv_eval_leads_updated ON cv_eval_leads(updated_at DESC);
