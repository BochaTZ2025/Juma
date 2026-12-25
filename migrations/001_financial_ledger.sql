-- WinPari Production Transactional Financial Ledger Migration (PostgreSQL)
-- IMPORTANT: The current development runtime persists state in .winpari-data.json.
-- Before accepting concurrent real-money wagers, deposits, or cash-outs in production,
-- provision PostgreSQL and migrate wallet & cash-out operations to atomic transactions
-- using SELECT ... FOR UPDATE row locking on wallets and bets.

BEGIN;

CREATE TABLE IF NOT EXISTS wallets (
  user_id            TEXT PRIMARY KEY,
  currency           CHAR(3) NOT NULL DEFAULT 'TZS',
  deposit_minor      BIGINT NOT NULL DEFAULT 0 CHECK (deposit_minor >= 0),
  withdrawal_minor   BIGINT NOT NULL DEFAULT 0 CHECK (withdrawal_minor >= 0),
  bonus_minor        BIGINT NOT NULL DEFAULT 0 CHECK (bonus_minor >= 0),
  winnings_minor     BIGINT NOT NULL DEFAULT 0 CHECK (winnings_minor >= 0),
  locked_minor       BIGINT NOT NULL DEFAULT 0 CHECK (locked_minor >= 0),
  version            INTEGER NOT NULL DEFAULT 1,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_ledger (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES wallets(user_id),
  bucket             TEXT NOT NULL CHECK (bucket IN ('deposit', 'withdrawal', 'bonus', 'winnings', 'locked')),
  category           TEXT NOT NULL CHECK (category IN ('deposits', 'withdrawals', 'bonuses', 'winnings', 'transfers', 'adjustments')),
  direction          TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_minor       BIGINT NOT NULL CHECK (amount_minor > 0),
  currency           CHAR(3) NOT NULL,
  balance_before     BIGINT NOT NULL,
  balance_after      BIGINT NOT NULL,
  reference          TEXT NOT NULL,
  source             TEXT NOT NULL,
  description        TEXT NOT NULL,
  idempotency_key    TEXT UNIQUE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_created ON wallet_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_ref ON wallet_ledger (reference);

CREATE TABLE IF NOT EXISTS cashout_quotes (
  quote_id           TEXT PRIMARY KEY,
  bet_id             TEXT NOT NULL,
  user_id            TEXT NOT NULL,
  currency           CHAR(3) NOT NULL,
  fraction_pct       SMALLINT NOT NULL CHECK (fraction_pct BETWEEN 10 AND 100),
  amount_minor       BIGINT NOT NULL CHECK (amount_minor >= 0),
  stake_minor        BIGINT NOT NULL CHECK (stake_minor > 0),
  potential_minor    BIGINT NOT NULL CHECK (potential_minor > 0),
  eligible           BOOLEAN NOT NULL,
  reason             TEXT NOT NULL DEFAULT '',
  model              TEXT NOT NULL CHECK (model IN ('provider', 'server_fair_value')),
  margin_pct         NUMERIC(5,4) NOT NULL,
  leg_odds_snapshot  JSONB NOT NULL DEFAULT '{}'::jsonb,
  event_statuses     JSONB NOT NULL DEFAULT '{}'::jsonb,
  used               BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at         TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cashout_quotes_bet ON cashout_quotes (bet_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS cashout_audit (
  id                 TEXT PRIMARY KEY,
  bet_id             TEXT NOT NULL,
  bet_code           TEXT,
  user_id            TEXT NOT NULL,
  quote_id           TEXT,
  idempotency_key    TEXT,
  action             TEXT NOT NULL CHECK (action IN ('quote_issued','quote_rejected','accepted','expired','duplicate','odds_changed','failed','refund','manual_adjust')),
  currency           CHAR(3) NOT NULL,
  stake_minor        BIGINT NOT NULL DEFAULT 0,
  quoted_minor       BIGINT NOT NULL DEFAULT 0,
  settled_minor      BIGINT NOT NULL DEFAULT 0,
  reason             TEXT NOT NULL DEFAULT '',
  tx_ref             TEXT,
  actor              TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cashout_accept_idem
  ON cashout_audit (idempotency_key)
  WHERE action = 'accepted' AND idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cashout_audit_created ON cashout_audit (created_at DESC);

CREATE TABLE IF NOT EXISTS payment_recovery_intents (
  tx_ref                 TEXT PRIMARY KEY,
  user_id                TEXT NOT NULL,
  provider_ref           TEXT UNIQUE,
  idempotency_key        TEXT UNIQUE,
  method                 TEXT NOT NULL,
  currency               CHAR(3) NOT NULL,
  amount_minor           BIGINT NOT NULL CHECK (amount_minor > 0),
  status                 TEXT NOT NULL CHECK (status IN ('pending','processing','completed','failed','expired','reversed','under_review')),
  recovery_attempts      INTEGER NOT NULL DEFAULT 0,
  next_retry_at          TIMESTAMPTZ,
  last_provider_response TEXT,
  review_evidence        TEXT,
  reviewed_by            TEXT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_payment_recovery_status ON payment_recovery_intents (status, next_retry_at);

COMMIT;
