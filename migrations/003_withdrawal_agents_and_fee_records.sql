-- 003_withdrawal_agents_and_fee_records.sql
-- WinPari Complete Withdrawal Management, Agent System & Immutable Fee Records (PostgreSQL)
-- Builds on 001_financial_ledger.sql and 002_international_withdrawals.sql.
-- Uses row-level locking (SELECT ... FOR UPDATE) inside transactions for atomic reserve/release/payout.

BEGIN;

-- 1. Extend withdrawal_agents with network, private account info, agent fees & transaction caps
ALTER TABLE withdrawal_agents
  ADD COLUMN IF NOT EXISTS country_code          VARCHAR(8) DEFAULT 'TZ',
  ADD COLUMN IF NOT EXISTS network               VARCHAR(80),
  ADD COLUMN IF NOT EXISTS account_number        VARCHAR(160),
  ADD COLUMN IF NOT EXISTS agent_fee_percentage  NUMERIC(6, 4) NOT NULL DEFAULT 0 CHECK (agent_fee_percentage >= 0 AND agent_fee_percentage <= 25),
  ADD COLUMN IF NOT EXISTS agent_fixed_fee       NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (agent_fixed_fee >= 0),
  ADD COLUMN IF NOT EXISTS min_tx_amount         NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (min_tx_amount >= 0),
  ADD COLUMN IF NOT EXISTS max_tx_amount         NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (max_tx_amount >= min_tx_amount),
  ADD COLUMN IF NOT EXISTS total_agent_fees_earned NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_agent_fees_earned >= 0),
  ADD COLUMN IF NOT EXISTS total_transactions    INTEGER NOT NULL DEFAULT 0 CHECK (total_transactions >= 0);

-- 2. Extend international_payout_settings with agent-selection and explicit fee policy flags
ALTER TABLE international_payout_settings
  ADD COLUMN IF NOT EXISTS allow_customer_agent_selection BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS default_fee_policy             VARCHAR(40) NOT NULL DEFAULT 'absorb_agent_fee'
    CHECK (default_fee_policy IN ('absorb_agent_fee', 'pass_through_agent_fee'));

-- 3. Extend withdrawals with customer_name, human-readable reference, and explicit fee policy snapshot
ALTER TABLE withdrawals
  ADD COLUMN IF NOT EXISTS withdrawal_ref              VARCHAR(40),
  ADD COLUMN IF NOT EXISTS customer_name               VARCHAR(160),
  ADD COLUMN IF NOT EXISTS fee_policy                  VARCHAR(40) NOT NULL DEFAULT 'absorb_agent_fee'
    CHECK (fee_policy IN ('absorb_agent_fee', 'pass_through_agent_fee')),
  ADD COLUMN IF NOT EXISTS agent_fee_percentage_pct    NUMERIC(6, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS agent_fixed_fee_original    NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS agent_fee_original          NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS agent_fee_charged_to_customer BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_withdrawals_ref ON withdrawals(withdrawal_ref) WHERE withdrawal_ref IS NOT NULL;

-- 4. Canonical alias view matching withdrawal_methods naming convention
CREATE OR REPLACE VIEW withdrawal_methods AS
SELECT * FROM country_payment_methods;

-- 5. Immutable per-withdrawal fee records (never mutated when admin edits current fee settings)
CREATE TABLE IF NOT EXISTS withdrawal_fee_records (
  id                            VARCHAR(64) PRIMARY KEY,
  withdrawal_id                 VARCHAR(64) NOT NULL UNIQUE REFERENCES withdrawals(id) ON DELETE CASCADE,
  country_code                  VARCHAR(8) NOT NULL,
  method_id                     VARCHAR(64) NOT NULL,
  agent_id                      VARCHAR(64) REFERENCES withdrawal_agents(id) ON DELETE SET NULL,
  currency                      VARCHAR(8) NOT NULL,
  requested_amount              NUMERIC(18, 2) NOT NULL CHECK (requested_amount > 0),
  fee_policy                    VARCHAR(40) NOT NULL CHECK (fee_policy IN ('absorb_agent_fee', 'pass_through_agent_fee')),
  customer_fee_pct              NUMERIC(6, 4) NOT NULL DEFAULT 0,
  customer_fixed_fee            NUMERIC(18, 2) NOT NULL DEFAULT 0,
  customer_fee_total            NUMERIC(18, 2) NOT NULL DEFAULT 0,
  agent_fee_pct                 NUMERIC(6, 4) NOT NULL DEFAULT 0,
  agent_fixed_fee               NUMERIC(18, 2) NOT NULL DEFAULT 0,
  agent_fee_total               NUMERIC(18, 2) NOT NULL DEFAULT 0,
  agent_fee_charged_to_customer BOOLEAN NOT NULL DEFAULT FALSE,
  conversion_fee_pct            NUMERIC(6, 4) NOT NULL DEFAULT 0,
  conversion_fee_receiving      NUMERIC(18, 2) NOT NULL DEFAULT 0,
  receiving_currency            VARCHAR(8) NOT NULL,
  total_fees_charged_original   NUMERIC(18, 2) NOT NULL CHECK (total_fees_charged_original >= 0 AND total_fees_charged_original < requested_amount),
  net_payout_receiving          NUMERIC(18, 2) NOT NULL CHECK (net_payout_receiving > 0),
  created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Immutable agent payout records created when a withdrawal is marked paid
CREATE TABLE IF NOT EXISTS agent_payout_records (
  id                  VARCHAR(64) PRIMARY KEY,
  withdrawal_id       VARCHAR(64) NOT NULL UNIQUE REFERENCES withdrawals(id) ON DELETE RESTRICT,
  agent_id            VARCHAR(64) NOT NULL REFERENCES withdrawal_agents(id) ON DELETE RESTRICT,
  country_code        VARCHAR(8) NOT NULL,
  method_id           VARCHAR(64) NOT NULL,
  currency            VARCHAR(8) NOT NULL,
  gross_amount        NUMERIC(18, 2) NOT NULL CHECK (gross_amount > 0),
  agent_fee_earned    NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (agent_fee_earned >= 0),
  receiving_currency  VARCHAR(8) NOT NULL,
  net_sent_receiving  NUMERIC(18, 2) NOT NULL CHECK (net_sent_receiving > 0),
  payout_reference    VARCHAR(160) NOT NULL,
  confirmed_by        VARCHAR(80) NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_apr_agent ON agent_payout_records(agent_id, created_at DESC);

-- 7. Per-user saved recipient accounts (strictly scoped to user_id)
CREATE TABLE IF NOT EXISTS saved_recipient_accounts (
  id                  VARCHAR(64) PRIMARY KEY,
  user_id             VARCHAR(64) NOT NULL,
  label               VARCHAR(80) NOT NULL,
  country_code        VARCHAR(8) NOT NULL REFERENCES countries(code) ON DELETE RESTRICT,
  method_id           VARCHAR(64) NOT NULL REFERENCES country_payment_methods(id) ON DELETE RESTRICT,
  recipient_details   JSONB NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sra_user ON saved_recipient_accounts(user_id, created_at DESC);

-- 8. Row-level locking reference SQL for atomic submission (execute inside application transaction):
--   BEGIN;
--   SELECT balance, locked_balance FROM wallets WHERE user_id = $1 FOR UPDATE;
--   -- Verify balance >= $requested_amount, insert withdrawals(status='pending'),
--   -- insert withdrawal_fee_records, insert withdrawal_status_history(to_status='pending'),
--   -- UPDATE wallets SET balance = balance - $requested_amount,
--   --   locked_balance = locked_balance + $requested_amount WHERE user_id = $1;
--   COMMIT;
--
-- Row-level locking reference SQL for exact-once release on reject/cancel/failed-recovery:
--   BEGIN;
--   SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE;
--   -- Verify funds_reserved = TRUE AND funds_released = FALSE AND funds_paid_out = FALSE;
--   SELECT balance, locked_balance FROM wallets WHERE user_id = $user_id FOR UPDATE;
--   UPDATE wallets SET balance = balance + $amount,
--     locked_balance = GREATEST(0, locked_balance - $amount) WHERE user_id = $user_id;
--   UPDATE withdrawals SET status = $new_status, funds_reserved = FALSE, funds_released = TRUE WHERE id = $1;
--   COMMIT;

COMMIT;
