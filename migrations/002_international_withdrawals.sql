-- 002_international_withdrawals.sql
-- WinPari International Country-Based Withdrawal System Schema (PostgreSQL)
-- Preserves 001_financial_ledger.sql and enforces strict FX/fee snapshotting,
-- state-machine integrity, agent scope restrictions, and duplicate-payout protection.

BEGIN;

CREATE TABLE IF NOT EXISTS countries (
  code                  VARCHAR(8) PRIMARY KEY, -- ISO 3166-1 alpha-2 or 'INTL'
  name                  VARCHAR(100) NOT NULL,
  flag                  VARCHAR(16) NOT NULL,
  currency              VARCHAR(8) NOT NULL,
  enabled               BOOLEAN NOT NULL DEFAULT FALSE,
  international_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  legal_restricted      BOOLEAN NOT NULL DEFAULT FALSE,
  restriction_note      TEXT,
  default_processing_eta VARCHAR(80) NOT NULL DEFAULT '15 min - 24 hrs',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS country_payment_methods (
  id                  VARCHAR(64) PRIMARY KEY,
  country_code        VARCHAR(8) NOT NULL REFERENCES countries(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  code                VARCHAR(48) NOT NULL,
  name                VARCHAR(120) NOT NULL,
  provider_name       VARCHAR(120) NOT NULL,
  category            VARCHAR(32) NOT NULL CHECK (category IN ('mobile_money', 'bank_transfer', 'international_bank', 'international_wallet', 'local_provider')),
  is_international    BOOLEAN NOT NULL DEFAULT FALSE,
  receiving_currency  VARCHAR(8) NOT NULL,
  active              BOOLEAN NOT NULL DEFAULT FALSE,
  provider_verified   BOOLEAN NOT NULL DEFAULT FALSE,
  percentage_fee      NUMERIC(6, 4) NOT NULL DEFAULT 0 CHECK (percentage_fee >= 0 AND percentage_fee <= 25),
  fixed_fee           NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (fixed_fee >= 0),
  min_amount          NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (min_amount >= 0),
  max_amount          NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (max_amount >= min_amount),
  daily_limit         NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (daily_limit >= 0),
  processing_eta      VARCHAR(80) NOT NULL DEFAULT '15 min - 2 hrs',
  instructions        TEXT NOT NULL DEFAULT '',
  required_fields     JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (country_code, code)
);

CREATE INDEX IF NOT EXISTS idx_cpm_country_active ON country_payment_methods(country_code, active);

CREATE TABLE IF NOT EXISTS withdrawal_agents (
  id                     VARCHAR(64) PRIMARY KEY,
  name                   VARCHAR(120) NOT NULL,
  user_id                VARCHAR(64),
  phone                  VARCHAR(40),
  email                  VARCHAR(160),
  authorized_countries   JSONB NOT NULL DEFAULT '[]'::jsonb,
  authorized_method_ids  JSONB NOT NULL DEFAULT '[]'::jsonb,
  percentage_fee_override NUMERIC(6, 4) CHECK (percentage_fee_override IS NULL OR (percentage_fee_override >= 0 AND percentage_fee_override <= 25)),
  fixed_fee_override     NUMERIC(18, 2) CHECK (fixed_fee_override IS NULL OR fixed_fee_override >= 0),
  daily_payout_limit     NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (daily_payout_limit >= 0),
  daily_paid_out         NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (daily_paid_out >= 0),
  active                 BOOLEAN NOT NULL DEFAULT TRUE,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS withdrawal_fee_settings (
  id                  VARCHAR(64) PRIMARY KEY,
  country_code        VARCHAR(8) NOT NULL REFERENCES countries(code) ON UPDATE CASCADE ON DELETE CASCADE,
  method_id           VARCHAR(64) REFERENCES country_payment_methods(id) ON UPDATE CASCADE ON DELETE CASCADE,
  percentage_fee      NUMERIC(6, 4) NOT NULL DEFAULT 0 CHECK (percentage_fee >= 0 AND percentage_fee <= 25),
  fixed_fee           NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (fixed_fee >= 0),
  conversion_fee_pct  NUMERIC(6, 4) NOT NULL DEFAULT 0 CHECK (conversion_fee_pct >= 0 AND conversion_fee_pct <= 15),
  min_amount          NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (min_amount >= 0),
  max_amount          NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (max_amount >= min_amount),
  daily_limit         NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (daily_limit >= 0),
  updated_by          VARCHAR(80) NOT NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS international_payout_settings (
  id                        VARCHAR(32) PRIMARY KEY DEFAULT 'default',
  enabled                   BOOLEAN NOT NULL DEFAULT TRUE,
  default_conversion_fee_pct NUMERIC(6, 4) NOT NULL DEFAULT 1.50 CHECK (default_conversion_fee_pct >= 0 AND default_conversion_fee_pct <= 15),
  min_usd_equivalent        NUMERIC(18, 2) NOT NULL DEFAULT 10.00 CHECK (min_usd_equivalent >= 0),
  max_usd_equivalent        NUMERIC(18, 2) NOT NULL DEFAULT 10000.00 CHECK (max_usd_equivalent >= min_usd_equivalent),
  fx_source                 VARCHAR(64) NOT NULL DEFAULT 'admin_config',
  supported_currencies      JSONB NOT NULL DEFAULT '["USD","EUR","GBP","TZS","KES","UGX","NGN","GHS","ZAR","CAD","INR","PKR","BDT"]'::jsonb,
  updated_by                VARCHAR(80) NOT NULL DEFAULT 'system',
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Append-only FX rate history; withdrawals snapshot the exact rate_used at submission time
CREATE TABLE IF NOT EXISTS exchange_rate_records (
  id              VARCHAR(64) PRIMARY KEY,
  base_currency   VARCHAR(8) NOT NULL,
  quote_currency  VARCHAR(8) NOT NULL,
  rate            NUMERIC(18, 6) NOT NULL CHECK (rate > 0),
  source          VARCHAR(64) NOT NULL CHECK (source IN ('admin_config', 'verified_feed')),
  set_by          VARCHAR(80) NOT NULL,
  effective_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fx_pair_effective ON exchange_rate_records(base_currency, quote_currency, effective_at DESC);

CREATE TABLE IF NOT EXISTS withdrawals (
  id                        VARCHAR(64) PRIMARY KEY,
  idempotency_key           VARCHAR(128) NOT NULL UNIQUE,
  user_id                   VARCHAR(64) NOT NULL,
  user_phone                VARCHAR(40) NOT NULL,
  country_code              VARCHAR(8) NOT NULL REFERENCES countries(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  method_id                 VARCHAR(64) NOT NULL REFERENCES country_payment_methods(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  method_name               VARCHAR(120) NOT NULL,
  is_international          BOOLEAN NOT NULL DEFAULT FALSE,
  status                    VARCHAR(24) NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'approved', 'processing', 'paid', 'rejected', 'cancelled', 'failed')),
  -- Immutable financial & FX snapshot locked at submission time
  original_currency         VARCHAR(8) NOT NULL,
  original_amount           NUMERIC(18, 2) NOT NULL CHECK (original_amount > 0),
  receiving_currency        VARCHAR(8) NOT NULL,
  exchange_rate_record_id   VARCHAR(64) REFERENCES exchange_rate_records(id) ON DELETE SET NULL,
  exchange_rate_used        NUMERIC(18, 6) NOT NULL CHECK (exchange_rate_used > 0),
  conversion_fee_pct        NUMERIC(6, 4) NOT NULL DEFAULT 0,
  conversion_fee_receiving  NUMERIC(18, 2) NOT NULL DEFAULT 0,
  percentage_fee_pct        NUMERIC(6, 4) NOT NULL DEFAULT 0,
  fixed_fee_original        NUMERIC(18, 2) NOT NULL DEFAULT 0,
  withdrawal_fee_original   NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_debited_original    NUMERIC(18, 2) NOT NULL CHECK (total_debited_original > 0),
  net_amount_received       NUMERIC(18, 2) NOT NULL CHECK (net_amount_received > 0),
  processing_eta            VARCHAR(80) NOT NULL,
  recipient_details         JSONB NOT NULL,
  assigned_agent_id         VARCHAR(64) REFERENCES withdrawal_agents(id) ON DELETE SET NULL,
  funds_reserved            BOOLEAN NOT NULL DEFAULT TRUE,
  funds_released            BOOLEAN NOT NULL DEFAULT FALSE,
  funds_paid_out            BOOLEAN NOT NULL DEFAULT FALSE,
  payout_reference          VARCHAR(160),
  payout_evidence           TEXT,
  rejection_reason          TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at                   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status, country_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_agent ON withdrawals(assigned_agent_id, status);

CREATE TABLE IF NOT EXISTS withdrawal_status_history (
  id              VARCHAR(64) PRIMARY KEY,
  withdrawal_id   VARCHAR(64) NOT NULL REFERENCES withdrawals(id) ON DELETE CASCADE,
  from_status     VARCHAR(24),
  to_status       VARCHAR(24) NOT NULL
                  CHECK (to_status IN ('pending', 'approved', 'processing', 'paid', 'rejected', 'cancelled', 'failed')),
  actor_phone     VARCHAR(64) NOT NULL,
  actor_role      VARCHAR(32) NOT NULL,
  note            TEXT NOT NULL DEFAULT '',
  evidence_ref    VARCHAR(160),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wsh_withdrawal ON withdrawal_status_history(withdrawal_id, created_at ASC);

CREATE TABLE IF NOT EXISTS agent_assignments (
  id              VARCHAR(64) PRIMARY KEY,
  withdrawal_id   VARCHAR(64) NOT NULL REFERENCES withdrawals(id) ON DELETE CASCADE,
  agent_id        VARCHAR(64) NOT NULL REFERENCES withdrawal_agents(id) ON DELETE RESTRICT,
  country_code    VARCHAR(8) NOT NULL REFERENCES countries(code) ON DELETE RESTRICT,
  method_id       VARCHAR(64) NOT NULL REFERENCES country_payment_methods(id) ON DELETE RESTRICT,
  assigned_by     VARCHAR(64) NOT NULL,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_assignments_active_wd
  ON agent_assignments(withdrawal_id)
  WHERE active = TRUE;

COMMIT;
