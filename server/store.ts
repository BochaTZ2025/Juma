import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CurrencyConverter, TicketCodeHelper, getCountryByCode } from '../src/domain/businessLogic.ts';
import { SEEDED_BONUS_CAMPAIGNS } from '../src/data/seeder.ts';
import type {
  AdminOddsOverride,
  AgentDepositSubmission,
  AudioErrorRecord,
  BettingErrorRecord,
  BonusCampaign,
  CasinoGame,
  CasinoLedgerEntry,
  CasinoSuspiciousEvent,
  CountryPaymentAgent,
  LeaderboardEntry,
  MatchRow,
  PromoBanner,
  SportsbookCashoutAuditRecord,
  SportsbookCashoutQuote,
  TronDepositConfig,
  TronDepositSubmission,
  WalletLedgerEntry,
} from '../src/domain/types.ts';
import {
  createDefaultQuickFilterStripConfig,
  normalizeStoredQuickFilterStrip,
  type QuickFilterStripConfig,
} from '../src/domain/quickFilterStrip.ts';
import { DEFAULT_CASINO_CATALOG } from './casinoEngine.ts';
import type {
  AgentAssignment,
  AgentPayoutRecord,
  CountryPaymentMethod,
  ExchangeRateRecord,
  InternationalPayoutSetting,
  SavedRecipientAccount,
  WithdrawalAgent,
  WithdrawalCountry,
  WithdrawalFeeRecord,
  WithdrawalFeeSetting,
  WithdrawalRecord,
  WithdrawalStatusHistoryEntry,
} from '../src/domain/withdrawalTypes.ts';

export interface ServerSessionRecord {
  sessionId: string;
  userId: string;
  deviceLabel: string;
  ipMask: string;
  createdAt: string;
  lastActiveAt: string;
  revoked: boolean;
}

export interface ServerOtpRecord {
  phone: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  previewHint?: string;
}

export type PaymentFailureCode =
  | 'insufficient_funds'
  | 'declined'
  | 'cancelled'
  | 'expired'
  | 'invalid_card'
  | 'timeout'
  | 'gateway_error';

export interface PaymentIntentRecord {
  txRef: string;
  userId: string;
  phone: string;
  amount: number;
  currency: string;
  gatewayAmount?: number;
  gatewayCurrency?: string;
  promoCode?: string | null;
  country?: string;
  method?: 'ussd' | 'card';
  cardBrand?: string | null;
  cardLast4?: string | null;
  gateway: string;
  network: string;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'expired' | 'reversed' | 'under_review';
  failureCode?: PaymentFailureCode | null;
  failureReason?: string | null;
  paymentUrl?: string | null;
  providerRef?: string | null;
  providerStatus?: string | null;
  idempotencyKey?: string | null;
  recoveryAttempts?: number;
  nextRetryAt?: string | null;
  lastProviderResponse?: string | null;
  reviewEvidence?: string | null;
  reviewedBy?: string | null;
  createdAt: string;
  updatedAt?: string | null;
  completedAt: string | null;
}

export interface SupportTicketRecord {
  id: string;
  userId: string;
  userPhone: string;
  subject: string;
  category: string;
  status: 'open' | 'answered' | 'closed';
  messages: Array<{ sender: 'user' | 'agent'; text: string; createdAt: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduledAnnouncement {
  id: string;
  textSw: string;
  textEn: string;
  startsAt: string;
  endsAt: string;
  active: boolean;
}

export interface SettlementAuditEntry {
  id: string;
  matchId: string;
  matchLabel: string;
  score: string;
  betsSettled: number;
  source: 'auto' | 'manual';
  settledAt: string;
}

export interface AdminAuditLogEntry {
  id: string;
  actorPhone: string;
  actorRoles: string[];
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

export interface AdminJackpotPoolConfig {
  id: string;
  titleSw: string;
  titleEn: string;
  prizeTzs: number;
  ticketPriceTzs: number;
  matchCount: 13 | 17;
  status: 'open' | 'locked' | 'settled';
  closesAt: string;
  matchIds: string[];
  results: Record<string, '1' | 'X' | '2'>;
  settledAt?: string | null;
}

export interface AdminSportsControls {
  frozenMatchIds: string[];
  frozenMarkets: string[];
  leagueMarginsPct: Record<string, number>;
  oddsOverrides: Record<string, AdminOddsOverride>;
  autoCashoutMaxTzs: number;
  instantWithdrawLimitTzs: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  disabledCountries: string[];
  disabledPaymentMethods: Array<'ussd' | 'card'>;
  fxRatesOverride: Record<string, number>;
}

export interface ActiveCasinoRound {
  roundId: string;
  userId: string;
  gameId: string;
  gameName: string;
  currency: string;
  stake: number;
  status: 'open' | 'settled' | 'refunded';
  engine: 'frame' | 'mines' | 'poker' | 'blackjack';
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  crashPoint?: number;
  startedAt: string;
  settledAt?: string | null;
  idempotencyKey?: string | null;
  state: Record<string, unknown>;
}

export interface UserSeedState {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  previousServerSeed: string | null;
  previousServerSeedHash: string | null;
  previousClientSeed: string | null;
}

export interface ServerPersistState {
  sessionSecret?: string;
  userSnapshots: Record<string, Record<string, unknown>>;
  phoneToUserId: Record<string, string>;
  pinHashes: Record<string, string>;
  sessions: ServerSessionRecord[];
  paymentIntents: PaymentIntentRecord[];
  claimedRefs: Record<string, { userId: string; amount: number; claimedAt: string }>;
  supportTickets: SupportTicketRecord[];
  announcements: ScheduledAnnouncement[];
  settlementAudit: SettlementAuditEntry[];
  adminAuditLog: AdminAuditLogEntry[];
  controls: AdminSportsControls;
  promoCampaigns: BonusCampaign[];
  jackpotConfigs: AdminJackpotPoolConfig[];
  customMatches?: MatchRow[];
  bookingCodes?: Record<string, { code: string; stake: number; selections: unknown[]; createdAt: string }>;
  jackpotSubmissions: Array<{
    id: string;
    userId: string;
    phoneMask: string;
    poolId: string;
    picks: Record<string, string>;
    stake: number;
    status?: 'pending' | 'won' | 'lost';
    correctCount?: number;
    totalMatches?: number;
    payoutAwarded?: number;
    createdAt: string;
  }>;
  tronConfig: TronDepositConfig;
  tronDeposits: TronDepositSubmission[];
  paymentAgents: CountryPaymentAgent[];
  agentDeposits: AgentDepositSubmission[];
  banners: PromoBanner[];
  quickFilterStrip: QuickFilterStripConfig;
  casinoCatalog: CasinoGame[];
  casinoLedger: CasinoLedgerEntry[];
  casinoActiveRounds: Record<string, ActiveCasinoRound>;
  casinoSuspiciousEvents: CasinoSuspiciousEvent[];
  userSeeds: Record<string, UserSeedState>;
  casinoIdempotency: Record<string, { roundId: string; response: unknown; createdAt: string }>;
  cashoutQuotes: Record<string, SportsbookCashoutQuote>;
  cashoutAudit: SportsbookCashoutAuditRecord[];
  cashoutIdempotency: Record<string, { betId: string; response: unknown; createdAt: string }>;
  walletLedger: WalletLedgerEntry[];
  bettingErrors: BettingErrorRecord[];
  audioErrors: AudioErrorRecord[];
  withdrawalCountries?: WithdrawalCountry[];
  withdrawalMethods?: CountryPaymentMethod[];
  withdrawalAgents?: WithdrawalAgent[];
  withdrawalFeeSettings?: WithdrawalFeeSetting[];
  internationalPayoutSettings?: InternationalPayoutSetting;
  exchangeRateRecords?: ExchangeRateRecord[];
  withdrawals?: WithdrawalRecord[];
  withdrawalStatusHistory?: WithdrawalStatusHistoryEntry[];
  withdrawalFeeRecords?: WithdrawalFeeRecord[];
  agentPayoutRecords?: AgentPayoutRecord[];
  savedRecipientAccounts?: SavedRecipientAccount[];
  agentAssignments?: AgentAssignment[];
}

const IS_VERCEL = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const DATA_FILE = IS_VERCEL
  ? path.join(os.tmpdir(), '.winpari-data.json')
  : path.resolve(process.cwd(), '.winpari-data.json');

const DEFAULT_JACKPOT_CONFIGS: AdminJackpotPoolConfig[] = [
  {
    id: 'jp-13-midweek',
    titleSw: 'WinPari Midweek Super Jackpot 13',
    titleEn: 'WinPari Midweek Super Jackpot 13',
    prizeTzs: 25_000_000,
    ticketPriceTzs: 1_000,
    matchCount: 13,
    status: 'open',
    closesAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    matchIds: [],
    results: {},
    settledAt: null,
  },
  {
    id: 'jp-17-mega',
    titleSw: 'WinPari Mega Weekend Jackpot 17',
    titleEn: 'WinPari Mega Weekend Jackpot 17',
    prizeTzs: 100_000_000,
    ticketPriceTzs: 2_000,
    matchCount: 17,
    status: 'open',
    closesAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    matchIds: [],
    results: {},
    settledAt: null,
  },
];

const DEFAULT_STATE: ServerPersistState = {
  userSnapshots: {},
  phoneToUserId: {},
  pinHashes: {},
  sessions: [],
  paymentIntents: [],
  claimedRefs: {},
  supportTickets: [],
  announcements: [
    {
      id: 'ann-karibu',
      textSw: '100% WELCOME BONUS on your first deposit + Weekly Super Jackpot in your local currency!',
      textEn: '100% WELCOME BONUS on your first deposit + Weekly Super Jackpot in your local currency!',
      startsAt: new Date(Date.now() - 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 90 * 86_400_000).toISOString(),
      active: true,
    },
  ],
  settlementAudit: [],
  adminAuditLog: [],
  controls: {
    frozenMatchIds: [],
    frozenMarkets: [],
    leagueMarginsPct: {},
    oddsOverrides: {},
    autoCashoutMaxTzs: 2_500_000,
    instantWithdrawLimitTzs: 50_000,
    maintenanceMode: false,
    maintenanceMessage: 'The platform is undergoing brief scheduled maintenance. We will be back shortly.',
    disabledCountries: [],
    disabledPaymentMethods: [],
    fxRatesOverride: {},
  },
  promoCampaigns: SEEDED_BONUS_CAMPAIGNS.map((c) => ({ ...c, active: true, maxRedemptions: null, redemptionsCount: 0 })),
  jackpotConfigs: DEFAULT_JACKPOT_CONFIGS,
  customMatches: [],
  bookingCodes: {},
  jackpotSubmissions: [],
  tronConfig: {
    enabled: true,
    walletAddress: '',
    networkLabel: 'TRON (TRC-20)',
    acceptedAssets: 'USDT (TRC-20) & TRX',
    minUsd: 5,
    maxUsd: 50000,
    instructions:
      'Send exact USDT (TRC-20) or TRX to the TRON address above, take a clear screenshot of the completed transfer, and submit it below for fast approval.',
    qrImageDataUrl: null,
    updatedAt: null,
  },
  tronDeposits: [],
  paymentAgents: [],
  agentDeposits: [],
  banners: [],
  quickFilterStrip: createDefaultQuickFilterStripConfig(),
  casinoCatalog: DEFAULT_CASINO_CATALOG.map((g) => ({ ...g })),
  casinoLedger: [],
  casinoActiveRounds: {},
  casinoSuspiciousEvents: [],
  userSeeds: {},
  casinoIdempotency: {},
  cashoutQuotes: {},
  cashoutAudit: [],
  cashoutIdempotency: {},
  walletLedger: [],
  bettingErrors: [],
  audioErrors: [],
};

let stateCache: ServerPersistState | null = null;
const otpStore = new Map<string, ServerOtpRecord>();

export function loadServerState(): ServerPersistState {
  if (stateCache) return stateCache;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) as Partial<ServerPersistState>;
      const existingCatalog = Array.isArray(parsed.casinoCatalog) ? parsed.casinoCatalog : [];
      const existingById = new Map(existingCatalog.map((g) => [g.id, g]));
      const LEGACY_REUSED_IMAGES: Record<string, string> = {
        'cg-mines': '/assets/img_casino_golden7.jpg',
        'cg-plinko': '/assets/img_casino_wheel.jpg',
        'cg-baccarat': '/assets/img_casino_blackjack.jpg',
        'cg-sicbo': '/assets/img_casino_roulette.jpg',
        'cg-keno': '/assets/img_casino_fruits.jpg',
        'cg-poker': '/assets/img_casino_blackjack.jpg',
      };
      const mergedCatalog: CasinoGame[] = DEFAULT_CASINO_CATALOG.map((def) => {
        const saved = existingById.get(def.id);
        if (!saved) return { ...def };
        const merged = { ...def, ...saved, isInHouse: true };
        if (LEGACY_REUSED_IMAGES[def.id] && saved.imageUrl === LEGACY_REUSED_IMAGES[def.id]) {
          merged.imageUrl = def.imageUrl;
        }
        return merged;
      });
      for (const saved of existingCatalog) {
        if (!DEFAULT_CASINO_CATALOG.some((d) => d.id === saved.id)) {
          mergedCatalog.push(saved);
        }
      }
      stateCache = {
        ...DEFAULT_STATE,
        ...parsed,
        adminAuditLog: Array.isArray(parsed.adminAuditLog) ? parsed.adminAuditLog : [],
        promoCampaigns:
          Array.isArray(parsed.promoCampaigns) && parsed.promoCampaigns.length > 0
            ? parsed.promoCampaigns
            : structuredClone(DEFAULT_STATE.promoCampaigns),
        jackpotConfigs:
          Array.isArray(parsed.jackpotConfigs) && parsed.jackpotConfigs.length > 0
            ? parsed.jackpotConfigs
            : structuredClone(DEFAULT_JACKPOT_CONFIGS),
        customMatches: Array.isArray(parsed.customMatches) ? parsed.customMatches : [],
        controls: {
          ...DEFAULT_STATE.controls,
          ...(parsed.controls || {}),
          oddsOverrides: { ...(parsed.controls?.oddsOverrides || {}) },
          fxRatesOverride: { ...(parsed.controls?.fxRatesOverride || {}) },
          disabledCountries: Array.isArray(parsed.controls?.disabledCountries) ? parsed.controls.disabledCountries : [],
          disabledPaymentMethods: Array.isArray(parsed.controls?.disabledPaymentMethods)
            ? parsed.controls.disabledPaymentMethods
            : [],
        },
        tronConfig: {
          ...DEFAULT_STATE.tronConfig,
          ...(parsed.tronConfig && typeof parsed.tronConfig === 'object' ? parsed.tronConfig : {}),
        },
        tronDeposits: Array.isArray(parsed.tronDeposits) ? parsed.tronDeposits : [],
        paymentAgents: Array.isArray(parsed.paymentAgents) ? parsed.paymentAgents : [],
        agentDeposits: Array.isArray(parsed.agentDeposits) ? parsed.agentDeposits : [],
        banners: Array.isArray(parsed.banners) ? parsed.banners : [],
        quickFilterStrip: normalizeStoredQuickFilterStrip(parsed.quickFilterStrip),
        casinoCatalog: mergedCatalog.sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99)),
        casinoLedger: Array.isArray(parsed.casinoLedger) ? parsed.casinoLedger : [],
        casinoActiveRounds:
          parsed.casinoActiveRounds && typeof parsed.casinoActiveRounds === 'object' ? parsed.casinoActiveRounds : {},
        casinoSuspiciousEvents: Array.isArray(parsed.casinoSuspiciousEvents) ? parsed.casinoSuspiciousEvents : [],
        userSeeds: parsed.userSeeds && typeof parsed.userSeeds === 'object' ? parsed.userSeeds : {},
        casinoIdempotency:
          parsed.casinoIdempotency && typeof parsed.casinoIdempotency === 'object' ? parsed.casinoIdempotency : {},
        cashoutQuotes: parsed.cashoutQuotes && typeof parsed.cashoutQuotes === 'object' ? parsed.cashoutQuotes : {},
        cashoutAudit: Array.isArray(parsed.cashoutAudit) ? parsed.cashoutAudit : [],
        cashoutIdempotency:
          parsed.cashoutIdempotency && typeof parsed.cashoutIdempotency === 'object' ? parsed.cashoutIdempotency : {},
        walletLedger: Array.isArray(parsed.walletLedger) ? parsed.walletLedger : [],
        bettingErrors: Array.isArray(parsed.bettingErrors) ? parsed.bettingErrors : [],
        audioErrors: Array.isArray(parsed.audioErrors) ? parsed.audioErrors : [],
      };
      if (!stateCache.sessionSecret || stateCache.sessionSecret.length < 32) {
        stateCache.sessionSecret = crypto.randomBytes(32).toString('hex');
        saveServerState();
      }
      return stateCache;
    }
  } catch {
    // fallback to default state
  }
  stateCache = structuredClone(DEFAULT_STATE);
  stateCache.sessionSecret = crypto.randomBytes(32).toString('hex');
  return stateCache;
}

function getSessionSecret(st?: ServerPersistState): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) return envSecret;
  const state = st ?? loadServerState();
  if (!state.sessionSecret || state.sessionSecret.length < 32) {
    state.sessionSecret = crypto.randomBytes(32).toString('hex');
    saveServerState();
  }
  return state.sessionSecret;
}

let loggedWriteError = false;

export function saveServerState(): void {
  const st = loadServerState();
  const tmpFile = `${DATA_FILE}.tmp.${process.pid}`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(st, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    if (!loggedWriteError) {
      loggedWriteError = true;
      console.warn(
        '[WinPari store] Failed to write state file:',
        DATA_FILE,
        err instanceof Error ? err.message : String(err)
      );
    }
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup
    }
  }
}

export function hashPinServer(pin: string, userId: string): string {
  const salt = crypto.createHash('sha256').update(`winpari-salt:${userId}`).digest('hex').slice(0, 16);
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPinServer(pin: string, userId: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hex] = parts;
  const derived = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function issueSessionToken(userId: string, sessionId: string, phone: string, roles: string[]): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, sid: sessionId, phone, roles, iat: Date.now() })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): {
  uid: string;
  sid: string;
  phone: string;
  roles: string[];
} | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const st = loadServerState();
  const expectedSig = crypto.createHmac('sha256', getSessionSecret(st)).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid: string;
      sid: string;
      phone: string;
      roles: string[];
    };
    const st = loadServerState();
    const sess = st.sessions.find((s) => s.sessionId === data.sid && s.userId === data.uid);
    if (sess?.revoked) return null;
    if (sess) sess.lastActiveAt = new Date().toISOString();
    return data;
  } catch {
    return null;
  }
}

export function maskIp(ip: string | undefined): string {
  if (!ip) return '127.0.*.*';
  const clean = ip.replace('::ffff:', '');
  const parts = clean.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
  return `${clean.slice(0, 8)}***`;
}

export function createOtpForPhone(phone: string): { otp: string; expiresInSec: number } {
  const clean = phone.replace(/\D/g, '');
  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = crypto.createHash('sha256').update(`${clean}:${code}`).digest('hex');
  otpStore.set(clean, {
    phone: clean,
    codeHash,
    expiresAt: Date.now() + 5 * 60_000,
    attempts: 0,
  });
  return { otp: code, expiresInSec: 300 };
}

export function verifyOtpForPhone(phone: string, code: string): boolean {
  const clean = phone.replace(/\D/g, '');
  const rec = otpStore.get(clean);
  if (!rec) return false;
  if (Date.now() > rec.expiresAt || rec.attempts >= 5) {
    otpStore.delete(clean);
    return false;
  }
  rec.attempts += 1;
  const attemptHash = crypto.createHash('sha256').update(`${clean}:${code.trim()}`).digest('hex');
  if (attemptHash === rec.codeHash) {
    otpStore.delete(clean);
    return true;
  }
  return false;
}

export function computeAdminInsights() {
  const st = loadServerState();
  const users = Object.values(st.userSnapshots);
  const matchExposure = new Map<
    string,
    {
      matchId: string;
      matchLabel: string;
      stakeUsd: number;
      potentialLiabilityUsd: number;
      nativeBreakdown: Record<string, number>;
      betCount: number;
    }
  >();
  const deviceToUsers = new Map<string, Set<string>>();
  const fraudAlerts: Array<{ id: string; severity: 'high' | 'medium'; reason: string; userPhone: string; detectedAt: string }> = [];
  const promoStats = new Map<string, { code: string; users: number; depositsUsd: number; stakeVolumeUsd: number }>();
  const currencyBreakdown = new Map<
    string,
    { currency: string; users: number; depositsNative: number; stakedNative: number; pendingLiabilityNative: number }
  >();

  let totalDepositsUsd = 0;
  let totalWithdrawalsUsd = 0;
  let totalStakedUsd = 0;
  let totalPaidOutUsd = 0;

  for (const s of st.sessions) {
    const key = `${s.ipMask}|${s.deviceLabel.slice(0, 24)}`;
    const set = deviceToUsers.get(key) ?? new Set<string>();
    set.add(s.userId);
    deviceToUsers.set(key, set);
  }

  for (const [key, uids] of deviceToUsers.entries()) {
    if (uids.size >= 3) {
      fraudAlerts.push({
        id: `fr-dev-${key.slice(0, 8)}`,
        severity: 'high',
        reason: `${uids.size} accounts sharing device/IP cluster (${key})`,
        userPhone: `${uids.size} accounts`,
        detectedAt: new Date().toISOString(),
      });
    }
  }

  for (const snap of users) {
    const phone = String(snap.phone || 'Unknown');
    const userCurr = String(snap.currency || (snap.wallet as Record<string, unknown> | undefined)?.currency || 'USD').toUpperCase();
    const bets = Array.isArray(snap.bets) ? (snap.bets as Array<Record<string, unknown>>) : [];
    const statements = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
    const referredBy = typeof snap.referredByPromo === 'string' && snap.referredByPromo ? snap.referredByPromo : null;

    const cb = currencyBreakdown.get(userCurr) ?? {
      currency: userCurr,
      users: 0,
      depositsNative: 0,
      stakedNative: 0,
      pendingLiabilityNative: 0,
    };
    cb.users += 1;

    const userDepositsNative = statements
      .filter((x) => x.type === 'deposit')
      .reduce((a, b) => a + Math.abs(Number(b.amount || 0)), 0);
    const userWithdrawalsNative = statements
      .filter((x) => x.type === 'withdrawal')
      .reduce((a, b) => a + Math.abs(Number(b.amount || 0)), 0);
    const userStakedNative = bets.reduce((a, b) => a + Number(b.stake || 0), 0);
    const userPaidOutNative = bets.reduce((a, b) => a + Number(b.payout || 0), 0);

    cb.depositsNative += userDepositsNative;
    cb.stakedNative += userStakedNative;

    const userDepositsUsd = userDepositsNative > 0 ? CurrencyConverter.convert(userDepositsNative, userCurr, 'USD') : 0;
    const userWithdrawalsUsd = userWithdrawalsNative > 0 ? CurrencyConverter.convert(userWithdrawalsNative, userCurr, 'USD') : 0;
    const userStakedUsd = userStakedNative > 0 ? CurrencyConverter.convert(userStakedNative, userCurr, 'USD') : 0;
    const userPaidOutUsd = userPaidOutNative > 0 ? CurrencyConverter.convert(userPaidOutNative, userCurr, 'USD') : 0;

    totalDepositsUsd += userDepositsUsd;
    totalWithdrawalsUsd += userWithdrawalsUsd;
    totalStakedUsd += userStakedUsd;
    totalPaidOutUsd += userPaidOutUsd;

    if (referredBy) {
      const existing = promoStats.get(referredBy) ?? { code: referredBy, users: 0, depositsUsd: 0, stakeVolumeUsd: 0 };
      existing.users += 1;
      existing.depositsUsd += userDepositsUsd;
      existing.stakeVolumeUsd += userStakedUsd;
      promoStats.set(referredBy, existing);
    }

    let pendingHighCount = 0;
    for (const b of bets) {
      if (b.status === 'pending') {
        pendingHighCount += 1;
        const legs = Array.isArray(b.legs) ? (b.legs as Array<Record<string, unknown>>) : [];
        const betCurr = String(b.currency || userCurr).toUpperCase();
        const stakeNative = Number(b.stake || 0);
        const finalPayoutNative = Number(b.finalPayout || 0);
        cb.pendingLiabilityNative += finalPayoutNative;

        const stakeUsd = stakeNative > 0 ? CurrencyConverter.convert(stakeNative, betCurr, 'USD') : 0;
        const liabilityUsd = finalPayoutNative > 0 ? CurrencyConverter.convert(finalPayoutNative, betCurr, 'USD') : 0;

        for (const leg of legs) {
          const mid = String(leg.matchId || 'unknown');
          const cur = matchExposure.get(mid) ?? {
            matchId: mid,
            matchLabel: String(leg.matchLabel || mid),
            stakeUsd: 0,
            potentialLiabilityUsd: 0,
            nativeBreakdown: {},
            betCount: 0,
          };
          cur.stakeUsd += stakeUsd;
          const legLiabilityUsd = liabilityUsd / Math.max(1, legs.length);
          cur.potentialLiabilityUsd += legLiabilityUsd;
          cur.nativeBreakdown[betCurr] = Math.round((cur.nativeBreakdown[betCurr] || 0) + finalPayoutNative / Math.max(1, legs.length));
          cur.betCount += 1;
          matchExposure.set(mid, cur);
        }
      }
    }

    currencyBreakdown.set(userCurr, cb);

    if (pendingHighCount >= 12) {
      fraudAlerts.push({
        id: `fr-vel-${phone}`,
        severity: 'medium',
        reason: `High rapid ticket velocity (${pendingHighCount} open tickets)`,
        userPhone: phone,
        detectedAt: new Date().toISOString(),
      });
    }
  }

  const allExposure = Array.from(matchExposure.values()).sort(
    (a, b) => b.potentialLiabilityUsd - a.potentialLiabilityUsd
  );
  const exposure = allExposure.slice(0, 15).map((e) => ({
    matchId: e.matchId,
    matchLabel: e.matchLabel,
    stakeUsd: Math.round(e.stakeUsd),
    potentialLiabilityUsd: Math.round(e.potentialLiabilityUsd),
    potentialLiability: Math.round(e.potentialLiabilityUsd),
    nativeBreakdown: e.nativeBreakdown,
    betCount: e.betCount,
  }));
  const totalLiabilityUsd = Math.round(
    allExposure.reduce((sum, item) => sum + (Number(item.potentialLiabilityUsd) || 0), 0)
  );
  const topExposure = exposure[0];
  const maxExposureUsd = Math.round(topExposure?.potentialLiabilityUsd || 0);
  const promoAnalytics = Array.from(promoStats.values()).sort((a, b) => b.stakeVolumeUsd - a.stakeVolumeUsd);
  const recentAudit = st.settlementAudit.slice(0, 30);

  const pendingIntentsCount = st.paymentIntents.filter((p) => p.status === 'pending').length;
  const completedIntentsCount = st.paymentIntents.filter((p) => p.status === 'completed').length;
  const failedIntentsCount = st.paymentIntents.filter((p) => p.status === 'failed').length;
  const pendingDepositsUsd = Math.round(
    st.paymentIntents
      .filter((p) => p.status === 'pending')
      .reduce((sum, p) => sum + CurrencyConverter.convert(p.amount, p.currency || 'USD', 'USD'), 0)
  );

  return {
    reportingCurrency: 'USD',
    totalLiabilityUsd,
    maxExposureUsd,
    totalDepositsUsd: Math.round(totalDepositsUsd),
    totalWithdrawalsUsd: Math.round(totalWithdrawalsUsd),
    totalStakedUsd: Math.round(totalStakedUsd),
    totalPaidOutUsd: Math.round(totalPaidOutUsd),
    totalLiabilityTzs: CurrencyConverter.convert(totalLiabilityUsd, 'USD', 'TZS'),
    maxExposureMatchLabel: topExposure?.matchLabel || 'No open exposure',
    maxExposureTzs: CurrencyConverter.convert(maxExposureUsd, 'USD', 'TZS'),
    currencyBreakdown: Array.from(currencyBreakdown.values()).sort((a, b) => b.users - a.users),
    exposure,
    fraudAlerts: fraudAlerts.slice(0, 20).map((fa) => ({
      ...fa,
      userId: fa.userPhone,
    })),
    promoAnalytics,
    promoRoi: promoAnalytics.map((p) => ({
      code: p.code,
      redemptions: p.users,
      stakeVolumeUsd: Math.round(p.stakeVolumeUsd),
      depositsUsd: Math.round(p.depositsUsd),
    })),
    settlementAudit: recentAudit,
    recentAudit,
    adminAuditLog: st.adminAuditLog.slice(0, 40),
    activeSessionsCount: st.sessions.filter((s) => !s.revoked).length,
    openTicketsCount: st.supportTickets.filter((t) => t.status === 'open').length,
    pendingIntentsCount,
    completedIntentsCount,
    failedIntentsCount,
    pendingDepositsUsd,
  };
}

export function computeRealLeaderboard(): LeaderboardEntry[] {
  const st = loadServerState();
  const entries: LeaderboardEntry[] = [];

  for (const snap of Object.values(st.userSnapshots)) {
    const phone = String(snap.phone || '');
    const country = String(snap.country || 'US');
    const currency = String(snap.currency || 'USD').toUpperCase();
    const flag = getCountryByCode(country).flag;
    const mask = TicketCodeHelper.maskPhone(phone);

    const bets = Array.isArray(snap.bets) ? (snap.bets as Array<Record<string, unknown>>) : [];
    for (const b of bets) {
      const payout = Number(b.payout || 0);
      if ((b.status === 'won' || b.status === 'cashed_out') && payout > 0) {
        const betCurr = String(b.currency || currency).toUpperCase();
        const legs = Array.isArray(b.legs) ? b.legs.length : 1;
        entries.push({
          rank: 0,
          playerMask: mask,
          countryFlag: flag,
          highlight: legs > 1 ? `${legs}-Leg Sportsbook` : 'Single Sportsbook',
          payoutAmount: Math.round(payout * 100) / 100,
          currency: betCurr,
          payoutTzs: CurrencyConverter.convert(payout, betCurr, 'TZS'),
          multiplierOrOdds: `${Number(b.totalOdds || 1).toFixed(2)}x`,
        });
      }
    }

    const rounds = Array.isArray(snap.aviatorRounds) ? (snap.aviatorRounds as Array<Record<string, unknown>>) : [];
    for (const r of rounds) {
      const payout = Number(r.payout || 0);
      if (r.status === 'cashed' && payout > 0) {
        entries.push({
          rank: 0,
          playerMask: mask,
          countryFlag: flag,
          highlight: 'Aviator Cashout',
          payoutAmount: Math.round(payout * 100) / 100,
          currency,
          payoutTzs: CurrencyConverter.convert(payout, currency, 'TZS'),
          multiplierOrOdds: `${Number(r.cashoutMultiplier || 1).toFixed(2)}x`,
        });
      }
    }

    const plays = Array.isArray(snap.casinoPlays) ? (snap.casinoPlays as Array<Record<string, unknown>>) : [];
    for (const c of plays) {
      const payout = Number(c.payout || 0);
      if (c.outcome === 'win' && payout > 0) {
        entries.push({
          rank: 0,
          playerMask: mask,
          countryFlag: flag,
          highlight: String(c.gameName || 'Casino'),
          payoutAmount: Math.round(payout * 100) / 100,
          currency,
          payoutTzs: CurrencyConverter.convert(payout, currency, 'TZS'),
          multiplierOrOdds: `${Number(c.multiplier || 1).toFixed(2)}x`,
        });
      }
    }
  }

  return entries
    .sort((a, b) => b.payoutTzs - a.payoutTzs)
    .slice(0, 15)
    .map((e, idx) => ({ ...e, rank: idx + 1 }));
}
