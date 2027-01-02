import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  CreditCard,
  Gift,
  Globe,
  Image as ImageIcon,
  Megaphone,
  MessageSquare,
  Receipt,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Trophy,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { AdminAgentDepositManager } from '../components/AdminAgentDepositManager';
import { AdminBannerManager } from '../components/AdminBannerManager';
import { AdminQuickFilterManager } from '../components/AdminQuickFilterManager';
import { AdminCasinoManager } from '../components/AdminCasinoManager';
import { AdminMatchManager } from '../components/AdminMatchManager';
import { AdminMonitoringPanel } from '../components/AdminMonitoringPanel';
import { AdminTronManager } from '../components/AdminTronManager';
import { AdminWithdrawalManager } from '../components/AdminWithdrawalManager';
import { AdminSupportInbox, type SupportChatTicket } from '../components/ProfessionalSupportChat';
import { TronMark } from '../components/TronDepositPanel';
import { localEngine } from '../data/localEngine';
import { readServerToken, type StoredUserRecord } from '../data/storage';
import {
  CurrencyConverter,
  MoneyFormatter,
  SUPPORTED_CURRENCIES,
  TimeFormatter,
  getCountryByCode,
  getSportDisplay,
} from '../domain/businessLogic';
import { buildJackpotPools } from '../domain/jackpotAndPromos';
import {
  type AdminJackpotPoolConfig,
  type AdminOddsOverride,
  type BetLeg,
  type BonusCampaign,
  type StaffRole,
  isSessionAdmin,
  isSuperAdminSession,
} from '../domain/types';
import { useApp } from '../state/AppContext';
import { safeReadJson, safeReadJsonOrNull } from '../utils/safeFetch';

type AdminTabId = 'overview' | 'monitoring' | 'payment_agents' | 'withdrawals' | 'tron' | 'users' | 'betslips' | 'matches' | 'promos' | 'banners' | 'quick_filters' | 'casino' | 'support' | 'platform';

interface AdminAllBetRow {
  id: string;
  userId: string;
  userPhone: string;
  userCountry: string;
  userCurrency: string;
  betCode: string | null;
  verificationCode: string;
  holderLabel: string;
  status: string;
  betMode: string;
  systemK: number | null;
  stake: number;
  totalOdds: number;
  potentialPayout: number;
  finalPayout: number;
  payout: number;
  freeBetAmount: number;
  cashedOutAmount: number | null;
  placedAt: string;
  settledAt: string | null;
  legs: BetLeg[];
}

interface AdminBetsSummary {
  totalBets: number;
  filteredCount: number;
  pendingCount: number;
  wonCount: number;
  lostCount: number;
  voidCount: number;
  cashedOutCount: number;
  totalStakedUsd: number;
  totalPaidOutUsd: number;
  pendingLiabilityUsd: number;
}

interface CurrencyBreakdownRow {
  currency: string;
  users: number;
  depositsNative: number;
  stakedNative: number;
  pendingLiabilityNative: number;
}

interface AdminAuditLogItem {
  id: string;
  actorPhone: string;
  actorRoles: string[];
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

interface AdminInsights {
  reportingCurrency: string;
  totalLiabilityUsd: number;
  maxExposureMatchLabel: string;
  maxExposureUsd: number;
  topExposureNative: Record<string, number>;
  totalDepositsUsd: number;
  totalWithdrawalsUsd: number;
  totalStakedUsd: number;
  totalPaidOutUsd: number;
  pendingIntentsCount: number;
  completedIntentsCount: number;
  failedIntentsCount: number;
  pendingDepositsUsd: number;
  currencyBreakdown: CurrencyBreakdownRow[];
  fraudAlerts: Array<{ userId: string; reason: string; severity: 'high' | 'medium' }>;
  promoRoi: Array<{ code: string; redemptions: number; stakeVolumeUsd: number; depositsUsd: number }>;
  recentAudit: Array<{
    id: string;
    matchId: string;
    matchLabel: string;
    score: string;
    betsSettled: number;
    source: 'auto' | 'manual';
    settledAt: string;
  }>;
  adminAuditLog: AdminAuditLogItem[];
}

interface AdminServerUser {
  userId: string;
  phone: string;
  country: string;
  currency: string;
  balance: number;
  bonusBalance: number;
  activeVouchers: number;
  betsCount: number;
  totalDepositedNative: number;
  depositsCount: number;
  kycStatus: string;
  roles: string[];
  suspended: boolean;
  suspensionReason: string | null;
  createdAt: string;
}

interface AdminUserDetail {
  user: {
    userId: string;
    phone: string;
    country: string;
    currency: string;
    balance: number;
    bonusBalance: number;
    roles: string[];
    suspended: boolean;
    suspensionReason: string | null;
    kyc: Record<string, unknown>;
    createdAt: string;
  };
  bets: Array<{
    id: string;
    betCode?: string | null;
    stake: number;
    totalOdds: number;
    payout: number;
    status: string;
    placedAt: string;
    legs?: BetLeg[];
  }>;
  statements: Array<{
    id: string;
    type: string;
    amount: number;
    reference?: string | null;
    description?: string | null;
    createdAt: string;
  }>;
  vouchers: Array<{
    id: string;
    title: string;
    amount: number;
    used: boolean;
    expiresAt: string;
  }>;
  sessions: Array<{
    sessionId: string;
    deviceLabel: string;
    ipMask: string;
    lastActiveAt: string;
    revoked: boolean;
  }>;
  paymentIntents: AdminPaymentIntentRow[];
}

interface AdminPaymentIntentRow {
  txRef: string;
  userId: string;
  phone: string;
  amount: number;
  usdAmount?: number;
  currency: string;
  country?: string;
  method?: 'ussd' | 'card';
  gateway: string;
  network: string;
  status: 'pending' | 'completed' | 'failed';
  createdAt: string;
  completedAt: string | null;
}

interface AdminLedgerDepositRow {
  id: string;
  userId: string;
  phone: string;
  country: string;
  currency: string;
  amount: number;
  usdAmount: number;
  reference: string;
  description: string;
  createdAt: string;
}

interface AdminDepositsSummary {
  totalIntents: number;
  pendingCount: number;
  completedCount: number;
  failedCount: number;
  pendingUsd: number;
  completedUsd: number;
  ledgerCount: number;
}

interface AdminServerKycRow {
  userId: string;
  phone: string;
  country: string;
  docType: string;
  docNumber: string;
  frontUri?: string | null;
  backUri?: string | null;
  submittedAt: string;
  kycStatus: string;
}

interface FeedHealthRow {
  name: string;
  label: string;
  configured: boolean;
  status: 'ok' | 'error' | 'unconfigured' | 'idle';
  lastFetchedAt: string | null;
  latencyMs: number | null;
  itemCount: number;
  lastError: string | null;
}

interface JackpotSubmissionAdminRow {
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
}

interface AdminControls {
  frozenMatchIds: string[];
  frozenMarkets: string[];
  leagueMarginsPct: Record<string, number>;
  oddsOverrides: Record<string, AdminOddsOverride>;
  instantWithdrawLimitTzs: number;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  disabledCountries: string[];
  disabledPaymentMethods: Array<'ussd' | 'card'>;
  fxRatesOverride: Record<string, number>;
}

interface SupportTicketAdminRow {
  id: string;
  userPhone: string;
  subject: string;
  category: string;
  status: 'open' | 'answered' | 'closed';
  messages: Array<{ sender: 'user' | 'agent'; text: string; createdAt: string }>;
  createdAt: string;
}

const COUNTRY_TOGGLE_CODES = ['TZ', 'UG', 'KE', 'RW', 'NG', 'GH', 'ZA', 'US', 'GB', 'CA', 'DE', 'FR', 'IN', 'BR', 'AE'];
const FX_COMMON_CURRENCIES = ['USD', 'EUR', 'GBP', 'UGX', 'KES', 'RWF', 'NGN', 'GHS', 'ZAR'];
const GLOBAL_MARKET_CODES = ['1X2', 'O/U 2.5', 'GG/NG', 'DC'];
const STAFF_ROLE_LIST: StaffRole[] = ['admin', 'trader', 'finance', 'support'];

function normalizeAdminInsights(raw: unknown): AdminInsights | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const exposureArr = Array.isArray(obj.exposure) ? (obj.exposure as Array<Record<string, unknown>>) : [];
  const topExp = exposureArr[0];

  const totalLiabilityUsd = Number.isFinite(Number(obj.totalLiabilityUsd))
    ? Number(obj.totalLiabilityUsd)
    : Math.round(exposureArr.reduce((sum, e) => sum + (Number(e?.potentialLiabilityUsd ?? e?.potentialLiability) || 0), 0));

  const maxExposureMatchLabel =
    typeof obj.maxExposureMatchLabel === 'string' && obj.maxExposureMatchLabel
      ? obj.maxExposureMatchLabel
      : String(topExp?.matchLabel || 'No open match exposure');

  const maxExposureUsd = Number.isFinite(Number(obj.maxExposureUsd))
    ? Number(obj.maxExposureUsd)
    : Math.round(Number(topExp?.potentialLiabilityUsd ?? topExp?.potentialLiability) || 0);

  const topExposureNative =
    topExp?.nativeBreakdown && typeof topExp.nativeBreakdown === 'object'
      ? (topExp.nativeBreakdown as Record<string, number>)
      : {};

  const rawBreakdown = Array.isArray(obj.currencyBreakdown)
    ? (obj.currencyBreakdown as Array<Record<string, unknown>>)
    : [];
  const currencyBreakdown: CurrencyBreakdownRow[] = rawBreakdown.map((r) => ({
    currency: String(r?.currency || 'USD'),
    users: Number(r?.users || 0) || 0,
    depositsNative: Number(r?.depositsNative || 0) || 0,
    stakedNative: Number(r?.stakedNative || 0) || 0,
    pendingLiabilityNative: Number(r?.pendingLiabilityNative || 0) || 0,
  }));

  const rawFraud = Array.isArray(obj.fraudAlerts) ? (obj.fraudAlerts as Array<Record<string, unknown>>) : [];
  const fraudAlerts = rawFraud.map((fa) => ({
    userId: String(fa?.userId || fa?.userPhone || 'Unknown'),
    reason: String(fa?.reason || ''),
    severity: (fa?.severity === 'high' ? 'high' : 'medium') as 'high' | 'medium',
  }));

  const rawPromo = Array.isArray(obj.promoRoi)
    ? (obj.promoRoi as Array<Record<string, unknown>>)
    : Array.isArray(obj.promoAnalytics)
      ? (obj.promoAnalytics as Array<Record<string, unknown>>)
      : [];
  const promoRoi = rawPromo.map((p) => ({
    code: String(p?.code || ''),
    redemptions: Number(p?.redemptions ?? p?.users ?? 0) || 0,
    stakeVolumeUsd: Number(p?.stakeVolumeUsd ?? p?.stakeVolume ?? 0) || 0,
    depositsUsd: Number(p?.depositsUsd ?? 0) || 0,
  }));

  const rawAudit = Array.isArray(obj.recentAudit)
    ? (obj.recentAudit as Array<Record<string, unknown>>)
    : Array.isArray(obj.settlementAudit)
      ? (obj.settlementAudit as Array<Record<string, unknown>>)
      : [];
  const recentAudit = rawAudit.map((a) => ({
    id: String(a?.id || ''),
    matchId: String(a?.matchId || ''),
    matchLabel: String(a?.matchLabel || ''),
    score: String(a?.score || '0-0'),
    betsSettled: Number(a?.betsSettled || 0) || 0,
    source: (a?.source === 'manual' ? 'manual' : 'auto') as 'auto' | 'manual',
    settledAt: String(a?.settledAt || ''),
  }));

  const rawAdminAudit = Array.isArray(obj.adminAuditLog) ? (obj.adminAuditLog as Array<Record<string, unknown>>) : [];
  const adminAuditLog: AdminAuditLogItem[] = rawAdminAudit.map((a) => ({
    id: String(a?.id || ''),
    actorPhone: String(a?.actorPhone || ''),
    actorRoles: Array.isArray(a?.actorRoles) ? a.actorRoles.map(String) : [],
    action: String(a?.action || ''),
    target: String(a?.target || ''),
    detail: String(a?.detail || ''),
    createdAt: String(a?.createdAt || ''),
  }));

  return {
    reportingCurrency: String(obj.reportingCurrency || 'USD'),
    totalLiabilityUsd,
    maxExposureMatchLabel,
    maxExposureUsd,
    topExposureNative,
    totalDepositsUsd: Number(obj.totalDepositsUsd || 0) || 0,
    totalWithdrawalsUsd: Number(obj.totalWithdrawalsUsd || 0) || 0,
    totalStakedUsd: Number(obj.totalStakedUsd || 0) || 0,
    totalPaidOutUsd: Number(obj.totalPaidOutUsd || 0) || 0,
    pendingIntentsCount: Number(obj.pendingIntentsCount || 0) || 0,
    completedIntentsCount: Number(obj.completedIntentsCount || 0) || 0,
    failedIntentsCount: Number(obj.failedIntentsCount || 0) || 0,
    pendingDepositsUsd: Number(obj.pendingDepositsUsd || 0) || 0,
    currencyBreakdown,
    fraudAlerts,
    promoRoi,
    recentAudit,
    adminAuditLog,
  };
}

function normalizeAdminControls(raw: unknown): AdminControls {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    frozenMatchIds: Array.isArray(obj.frozenMatchIds) ? obj.frozenMatchIds.map(String) : [],
    frozenMarkets: Array.isArray(obj.frozenMarkets) ? obj.frozenMarkets.map(String) : [],
    leagueMarginsPct:
      obj.leagueMarginsPct && typeof obj.leagueMarginsPct === 'object'
        ? (obj.leagueMarginsPct as Record<string, number>)
        : {},
    oddsOverrides:
      obj.oddsOverrides && typeof obj.oddsOverrides === 'object'
        ? (obj.oddsOverrides as Record<string, AdminOddsOverride>)
        : {},
    instantWithdrawLimitTzs: Number(obj.instantWithdrawLimitTzs) || 50_000,
    maintenanceMode: Boolean(obj.maintenanceMode),
    maintenanceMessage: String(obj.maintenanceMessage || ''),
    disabledCountries: Array.isArray(obj.disabledCountries) ? obj.disabledCountries.map((c) => String(c).toUpperCase()) : [],
    disabledPaymentMethods: Array.isArray(obj.disabledPaymentMethods)
      ? obj.disabledPaymentMethods.filter((m): m is 'ussd' | 'card' => m === 'ussd' || m === 'card')
      : [],
    fxRatesOverride:
      obj.fxRatesOverride && typeof obj.fxRatesOverride === 'object'
        ? (obj.fxRatesOverride as Record<string, number>)
        : {},
  };
}

export const AdminScreen: React.FC = () => {
  const {
    session,
    leagues,
    matches,
    siteSettings,
    refreshAll,
    refreshSiteConfig,
    pullServerSnapshot,
    retryFeed,
    showToast,
  } = useApp();

  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [actorRoles, setActorRoles] = useState<string[]>(() => session?.roles ?? ['user']);
  const superAdmin = isSuperAdminSession(session) || actorRoles.includes('admin');
  const canFinance = superAdmin || actorRoles.includes('finance');
  const canTrader = superAdmin || actorRoles.includes('trader');
  const canSupport = superAdmin || actorRoles.includes('support');

  // Overview & Deposits state
  const [insights, setInsights] = useState<AdminInsights | null>(null);
  const [controls, setControls] = useState<AdminControls>(() => normalizeAdminControls(null));
  const [depositIntents, setDepositIntents] = useState<AdminPaymentIntentRow[]>([]);
  const [ledgerDeposits, setLedgerDeposits] = useState<AdminLedgerDepositRow[]>([]);
  const [depositSummary, setDepositSummary] = useState<AdminDepositsSummary | null>(null);
  const [depositViewMode, setDepositViewMode] = useState<'intents' | 'ledger'>('intents');
  const [depositStatusFilter, setDepositStatusFilter] = useState<'all' | 'pending' | 'completed' | 'failed'>('all');
  const [depositMethodFilter, setDepositMethodFilter] = useState<'all' | 'ussd' | 'card'>('all');
  const [depositSearch, setDepositSearch] = useState('');
  const [resolvingTxRef, setResolvingTxRef] = useState<string | null>(null);
  const [quickCreditUserId, setQuickCreditUserId] = useState<string>('');

  // KYC Queue
  const [serverKycQueue, setServerKycQueue] = useState<AdminServerKycRow[]>([]);
  const [kycRejectReasons, setKycRejectReasons] = useState<Record<string, string>>({});

  // Users & RBAC state
  const [serverUsers, setServerUsers] = useState<AdminServerUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'suspended' | 'staff'>('all');
  const [inspectedUserId, setInspectedUserId] = useState<string | null>(null);
  const [userDetail, setUserDetail] = useState<AdminUserDetail | null>(null);
  const [userDetailTab, setUserDetailTab] = useState<'bets' | 'statements' | 'vouchers' | 'intents' | 'sessions'>('bets');
  const [adjType, setAdjType] = useState<'credit' | 'debit'>('credit');
  const [adjAmount, setAdjAmount] = useState('10');
  const [adjReason, setAdjReason] = useState('Manual admin treasury adjustment');
  const [suspendReasonInput, setSuspendReasonInput] = useState('Policy / Risk review');
  const [roleDraft, setRoleDraft] = useState<string[]>(['user']);
  const [userActionBusy, setUserActionBusy] = useState(false);

  // All Users' Betslips state
  const [adminBets, setAdminBets] = useState<AdminAllBetRow[]>([]);
  const [betsSummary, setBetsSummary] = useState<AdminBetsSummary | null>(null);
  const [betsStatusFilter, setBetsStatusFilter] = useState<'all' | 'pending' | 'won' | 'lost' | 'void' | 'cashed_out'>('all');
  const [betsSearch, setBetsSearch] = useState('');
  const [expandedBetIds, setExpandedBetIds] = useState<Record<string, boolean>>({});

  // Bonus & Free Bet Studio state
  const [grantUserId, setGrantUserId] = useState('');
  const [grantPhone, setGrantPhone] = useState('');
  const [grantType, setGrantType] = useState<'freebet' | 'bonus_cash'>('freebet');
  const [grantAmt, setGrantAmt] = useState('5');
  const [grantCurrency, setGrantCurrency] = useState('USD');
  const [grantTitle, setGrantTitle] = useState('Official Welcome Free Bet');
  const [grantReason, setGrantReason] = useState('Admin promotional reward');
  const [grantMinOdds, setGrantMinOdds] = useState('1.40');
  const [grantMinLegs, setGrantMinLegs] = useState('2');
  const [grantRollover, setGrantRollover] = useState('5');
  const [grantValidDays, setGrantValidDays] = useState('7');
  const [grantBusy, setGrantBusy] = useState(false);

  // Matches, Odds & Feeds state
  const [feedsHealth, setFeedsHealth] = useState<FeedHealthRow[]>([]);
  const [feedCacheAge, setFeedCacheAge] = useState<number | null>(null);
  const [feedRefreshing, setFeedRefreshing] = useState(false);
  const [matchSearch, setMatchSearch] = useState('');
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, { home: string; away: string }>>({});
  const [oddsDrafts, setOddsDrafts] = useState<Record<string, { odd1: string; oddX: string; odd2: string }>>({});
  const [homeTeam, setHomeTeam] = useState('');
  const [awayTeam, setAwayTeam] = useState('');
  const [leagueId, setLeagueId] = useState(leagues[0]?.id || 'lg-tz-nbc');
  const [marginLeagueId, setMarginLeagueId] = useState(leagues[0]?.id || 'lg-tz-nbc');
  const [marginValue, setMarginValue] = useState('5');
  const [instantLimitTzsDraft, setInstantLimitTzsDraft] = useState('50000');

  // Promos & Jackpot state
  const [promosList, setPromosList] = useState<BonusCampaign[]>([]);
  const [promoEditId, setPromoEditId] = useState<string>('');
  const [promoCode, setPromoCode] = useState('');
  const [promoTitle, setPromoTitle] = useState('');
  const [promoDesc, setPromoDesc] = useState('');
  const [promoMatchPct, setPromoMatchPct] = useState('100');
  const [promoMaxBonus, setPromoMaxBonus] = useState('100000');
  const [promoMinDeposit, setPromoMinDeposit] = useState('2000');
  const [promoRollover, setPromoRollover] = useState('5');
  const [promoMinLegs, setPromoMinLegs] = useState('3');
  const [promoMinOdds, setPromoMinOdds] = useState('1.40');
  const [promoValidDays, setPromoValidDays] = useState('14');
  const [promoMaxRedemptions, setPromoMaxRedemptions] = useState('');
  const [promoActive, setPromoActive] = useState(true);
  const [promoBusy, setPromoBusy] = useState(false);

  const [jackpotConfigs, setJackpotConfigs] = useState<AdminJackpotPoolConfig[]>([]);
  const [jackpotSubmissions, setJackpotSubmissions] = useState<JackpotSubmissionAdminRow[]>([]);
  const [jackpotEdits, setJackpotEdits] = useState<Record<string, { titleSw: string; titleEn: string; prizeTzs: string; ticketPriceTzs: string; status: 'open' | 'locked' | 'settled' }>>({});
  const [jackpotSettlePoolId, setJackpotSettlePoolId] = useState('jp-13-midweek');
  const [jackpotResultsDraft, setJackpotResultsDraft] = useState<Record<string, '1' | 'X' | '2'>>({});

  // Platform & Maintenance state
  const [maintDraft, setMaintDraft] = useState(false);
  const [maintMsgDraft, setMaintMsgDraft] = useState('');
  const [fxDrafts, setFxDrafts] = useState<Record<string, string>>({});
  const [announcementDraft, setAnnouncementDraft] = useState(siteSettings.announcement);
  const [schedSw, setSchedSw] = useState('');
  const [schedEn, setSchedEn] = useState('');
  const [tickets, setTickets] = useState<SupportTicketAdminRow[]>([]);
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});
  const [pendingTronCount, setPendingTronCount] = useState(0);
  const [pendingTronUsd, setPendingTronUsd] = useState(0);
  const [pendingAgentCount, setPendingAgentCount] = useState(0);
  const [pendingAgentUsd, setPendingAgentUsd] = useState(0);

  const authHeaders = useCallback((): Record<string, string> => {
    const token = readServerToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  const loadUserDetail = useCallback(
    async (userId: string) => {
      try {
        const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/detail`, {
          headers: authHeaders(),
        });
        if (!res.ok) return;
        const json = await safeReadJson<AdminUserDetail & { ok?: boolean }>(res);
        if (json.user) {
          setUserDetail(json);
          setRoleDraft(Array.isArray(json.user.roles) ? json.user.roles : ['user']);
        }
      } catch {
        // ignore
      }
    },
    [authHeaders]
  );

  const loadAdminServerData = useCallback(async () => {
    try {
      const headers = authHeaders();
      const [insRes, usrRes, depRes, kycRes, feedRes, promoRes, jpRes, tktRes, betsRes, tronRes, agentRes] = await Promise.all([
        fetch('/api/admin/insights', { headers }),
        fetch('/api/admin/users', { headers }),
        fetch('/api/admin/deposits', { headers }),
        fetch('/api/admin/kyc-queue', { headers }),
        fetch('/api/admin/feeds/health', { headers }),
        fetch('/api/admin/promos', { headers }),
        fetch('/api/admin/jackpot', { headers }),
        fetch('/api/support/tickets?all=1', { headers }),
        fetch('/api/admin/bets?limit=500', { headers }),
        fetch('/api/admin/tron', { headers }),
        fetch('/api/admin/payment-agents', { headers }),
      ]);

      if (insRes.ok) {
        const data = await safeReadJson<{
          insights?: unknown;
          controls?: unknown;
          supportTickets?: SupportTicketAdminRow[];
          actorRoles?: string[];
        }>(insRes);
        if (Array.isArray(data.actorRoles)) setActorRoles(data.actorRoles);
        if (data.insights) setInsights(normalizeAdminInsights(data.insights));
        if (data.controls) {
          const norm = normalizeAdminControls(data.controls);
          setControls(norm);
          setInstantLimitTzsDraft(String(norm.instantWithdrawLimitTzs));
          setMaintDraft(norm.maintenanceMode);
          setMaintMsgDraft(norm.maintenanceMessage);
          const nextFx: Record<string, string> = {};
          for (const cur of FX_COMMON_CURRENCIES) {
            nextFx[cur] = norm.fxRatesOverride[cur] ? String(norm.fxRatesOverride[cur]) : '';
          }
          setFxDrafts(nextFx);
        }
        if (Array.isArray(data.supportTickets) && !tktRes.ok) setTickets(data.supportTickets);
      }

      if (usrRes.ok) {
        const uData = await safeReadJson<{ users?: AdminServerUser[] }>(usrRes);
        if (Array.isArray(uData.users)) {
          setServerUsers(uData.users);
          setGrantUserId((prev) => prev || uData.users![0]?.userId || '');
        }
      }

      if (depRes.ok) {
        const dData = await safeReadJson<{
          intents?: AdminPaymentIntentRow[];
          ledgerDeposits?: AdminLedgerDepositRow[];
          summary?: AdminDepositsSummary;
        }>(depRes);
        if (Array.isArray(dData.intents)) setDepositIntents(dData.intents);
        if (Array.isArray(dData.ledgerDeposits)) setLedgerDeposits(dData.ledgerDeposits);
        if (dData.summary) setDepositSummary(dData.summary);
      }

      if (kycRes.ok) {
        const kData = await safeReadJson<{ queue?: AdminServerKycRow[] }>(kycRes);
        if (Array.isArray(kData.queue)) setServerKycQueue(kData.queue);
      }

      if (feedRes.ok) {
        const fData = await safeReadJson<{
          feeds?: FeedHealthRow[];
          cacheAgeSec?: number | null;
        }>(feedRes);
        if (Array.isArray(fData.feeds)) setFeedsHealth(fData.feeds);
        setFeedCacheAge(fData.cacheAgeSec ?? null);
      }

      if (promoRes.ok) {
        const pData = await safeReadJson<{ promos?: BonusCampaign[] }>(promoRes);
        if (Array.isArray(pData.promos)) setPromosList(pData.promos);
      }

      if (jpRes.ok) {
        const jData = await safeReadJson<{
          configs?: AdminJackpotPoolConfig[];
          submissions?: JackpotSubmissionAdminRow[];
        }>(jpRes);
        if (Array.isArray(jData.configs)) {
          setJackpotConfigs(jData.configs);
          const editMap: Record<string, { titleSw: string; titleEn: string; prizeTzs: string; ticketPriceTzs: string; status: 'open' | 'locked' | 'settled' }> = {};
          for (const cfg of jData.configs) {
            editMap[cfg.id] = {
              titleSw: cfg.titleSw,
              titleEn: cfg.titleEn,
              prizeTzs: String(cfg.prizeTzs),
              ticketPriceTzs: String(cfg.ticketPriceTzs),
              status: cfg.status,
            };
          }
          setJackpotEdits(editMap);
        }
        if (Array.isArray(jData.submissions)) setJackpotSubmissions(jData.submissions);
      }

      if (tktRes.ok) {
        const tData = await safeReadJson<{ tickets?: SupportTicketAdminRow[] }>(tktRes);
        if (Array.isArray(tData.tickets)) setTickets(tData.tickets);
      }

      if (betsRes.ok) {
        const bData = await safeReadJson<{ bets?: AdminAllBetRow[]; summary?: AdminBetsSummary }>(betsRes);
        if (Array.isArray(bData.bets)) setAdminBets(bData.bets);
        if (bData.summary) setBetsSummary(bData.summary);
      }

      if (tronRes.ok) {
        const trData = await safeReadJson<{ summary?: { pendingCount?: number; pendingUsd?: number } }>(tronRes);
        setPendingTronCount(Number(trData.summary?.pendingCount || 0));
        setPendingTronUsd(Number(trData.summary?.pendingUsd || 0));
      }

      if (agentRes.ok) {
        const agData = await safeReadJson<{ summary?: { pendingCount?: number; pendingUsd?: number } }>(agentRes);
        setPendingAgentCount(Number(agData.summary?.pendingCount || 0));
        setPendingAgentUsd(Number(agData.summary?.pendingUsd || 0));
      }
    } catch {
      // ignore offline
    }
  }, [authHeaders]);

  useEffect(() => {
    if (isSessionAdmin(session)) {
      void loadAdminServerData();
    }
  }, [session, loadAdminServerData]);

  useEffect(() => {
    if (inspectedUserId) {
      void loadUserDetail(inspectedUserId);
    }
  }, [inspectedUserId, loadUserDetail]);

  const selectedServerUser = useMemo(
    () => serverUsers.find((u) => u.userId === grantUserId) ?? null,
    [serverUsers, grantUserId]
  );

  const previewTargetCurrency = selectedServerUser?.currency || 'USD';
  const previewConvertedAmount = useMemo(() => {
    const raw = Number(grantAmt || 0);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return CurrencyConverter.convert(raw, grantCurrency, previewTargetCurrency);
  }, [grantAmt, grantCurrency, previewTargetCurrency]);

  const filteredDepositIntents = useMemo(() => {
    const q = depositSearch.trim().toLowerCase();
    return depositIntents.filter((d) => {
      if (depositStatusFilter !== 'all' && d.status !== depositStatusFilter) return false;
      if (depositMethodFilter !== 'all' && (d.method || 'ussd') !== depositMethodFilter) return false;
      if (!q) return true;
      return (
        d.txRef.toLowerCase().includes(q) ||
        d.phone.toLowerCase().includes(q) ||
        d.network.toLowerCase().includes(q) ||
        d.currency.toLowerCase().includes(q)
      );
    });
  }, [depositIntents, depositStatusFilter, depositMethodFilter, depositSearch]);

  const filteredLedgerDeposits = useMemo(() => {
    const q = depositSearch.trim().toLowerCase();
    return ledgerDeposits.filter((d) => {
      if (!q) return true;
      return (
        d.phone.toLowerCase().includes(q) ||
        d.reference.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.currency.toLowerCase().includes(q)
      );
    });
  }, [ledgerDeposits, depositSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return serverUsers.filter((u) => {
      if (userFilter === 'suspended' && !u.suspended) return false;
      if (userFilter === 'staff' && !u.roles.some((r) => r !== 'user')) return false;
      if (!q) return true;
      return (
        u.phone.toLowerCase().includes(q) ||
        u.userId.toLowerCase().includes(q) ||
        u.country.toLowerCase().includes(q) ||
        u.currency.toLowerCase().includes(q)
      );
    });
  }, [serverUsers, userSearch, userFilter]);

  const filteredMatches = useMemo(() => {
    const q = matchSearch.trim().toLowerCase();
    return (matches ?? [])
      .filter((m) => m.status !== 'finished')
      .filter((m) => {
        if (!q) return true;
        return (
          m.home.name.toLowerCase().includes(q) ||
          m.away.name.toLowerCase().includes(q) ||
          m.league.name.toLowerCase().includes(q)
        );
      })
      .slice(0, 24);
  }, [matches, matchSearch]);

  const jackpotPoolsWithMatches = useMemo(() => buildJackpotPools(matches), [matches]);
  const selectedJackpotPool = useMemo(
    () => jackpotPoolsWithMatches.find((p) => p.id === jackpotSettlePoolId) ?? jackpotPoolsWithMatches[0],
    [jackpotPoolsWithMatches, jackpotSettlePoolId]
  );

  const isAdminUser = isSessionAdmin(session);
  const mergedKycQueue = useMemo(() => {
    if (!isAdminUser) return [];
    const localQueue = localEngine.adminKycQueue();
    const seen = new Set(serverKycQueue.map((k) => k.userId));
    const extras: AdminServerKycRow[] = localQueue
      .filter((k) => !seen.has(k.userId))
      .map((k) => ({
        userId: k.userId,
        phone: k.phone,
        country: session?.country || 'TZ',
        docType: k.docType,
        docNumber: k.docNumber,
        frontUri: k.frontUri,
        backUri: k.backUri,
        submittedAt: k.submittedAt,
        kycStatus: 'pending',
      }));
    return [...serverKycQueue, ...extras];
  }, [isAdminUser, serverKycQueue, session?.country]);

  if (!isAdminUser) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center space-y-3">
        <ShieldAlert className="mx-auto h-10 w-10 text-[#EF4444]" />
        <h1 className="text-lg font-black">Admin / Staff Access Required</h1>
        <p className="text-xs text-[var(--wp-muted)]">
          Sign in with an Admin, Trader, Finance, or Support role to access this console.
        </p>
      </div>
    );
  }

  const overview = localEngine.adminOverview();
  const withdrawals = localEngine.adminPendingWithdrawals();

  const saveControls = async (next: AdminControls, toastMsg: string) => {
    setControls(next);
    try {
      const res = await fetch('/api/admin/controls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(next),
      });
      const json = (await safeReadJsonOrNull<{ error?: string; controls?: unknown }>(res)) ?? {};
      if (res.ok) {
        if (json.controls) setControls(normalizeAdminControls(json.controls));
        await refreshSiteConfig();
        await loadAdminServerData();
        showToast(toastMsg);
      } else {
        showToast(json.error || 'Failed to save settings');
      }
    } catch {
      showToast('Failed to save server settings');
    }
  };

  const handleResolveDepositIntent = async (txRef: string, action: 'approve' | 'fail') => {
    setResolvingTxRef(txRef);
    try {
      const res = await fetch(`/api/admin/deposits/${encodeURIComponent(txRef)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ action }),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string; status?: string }>(res)) ?? {};
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to resolve transaction');
      }
      await pullServerSnapshot();
      refreshAll();
      await loadAdminServerData();
      showToast(action === 'approve' ? `Deposit ${txRef} approved & balance credited!` : `Transaction ${txRef} marked failed.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setResolvingTxRef(null);
    }
  };

  const handleServerKycReview = async (userId: string, approve: boolean) => {
    const reason = (kycRejectReasons[userId] || '').trim() || 'Documents are unclear';
    try {
      if (session?.userId === userId) {
        localEngine.adminReviewKyc(userId, approve, reason);
      }
      const res = await fetch(`/api/admin/kyc/${encodeURIComponent(userId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ approve, reason }),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string }>(res)) ?? {};
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'KYC review failed');
      }
      await pullServerSnapshot();
      refreshAll();
      await loadAdminServerData();
      showToast(approve ? 'KYC Verified!' : 'KYC Rejected!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed');
    }
  };

  const submitBalanceAdjustment = async (targetUserId: string) => {
    if (!targetUserId) {
      showToast('Select a user first');
      return;
    }
    const amt = Number(adjAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('Enter a valid amount (> 0)');
      return;
    }
    setUserActionBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(targetUserId)}/balance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          type: adjType,
          amount: amt,
          reason: adjReason.trim() || 'Admin balance credit',
        }),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string; balance?: number; currency?: string }>(res)) ?? {};
      if (!res.ok || !json.ok) throw new Error(json.error || 'Balance adjustment failed');
      if (session?.userId === targetUserId) {
        await pullServerSnapshot();
        refreshAll();
      }
      if (inspectedUserId === targetUserId) {
        await loadUserDetail(targetUserId);
      }
      await loadAdminServerData();
      setAdjAmount('');
      showToast(
        `${adjType === 'credit' ? 'Credited' : 'Debited'} successfully · New balance: ${MoneyFormatter.money(json.balance ?? 0, json.currency || 'USD')}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setUserActionBusy(false);
    }
  };

  const handleBalanceAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectedUserId) return;
    await submitBalanceAdjustment(inspectedUserId);
  };

  const handleToggleSuspendUser = async (userId: string, nextSuspended: boolean) => {
    setUserActionBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ suspended: nextSuspended, reason: suspendReasonInput }),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string }>(res)) ?? {};
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to update account status');
      await loadUserDetail(userId);
      await loadAdminServerData();
      showToast(nextSuspended ? 'Account suspended!' : 'Account reactivated!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setUserActionBusy(false);
    }
  };

  const handleSaveUserRoles = async (userId: string) => {
    setUserActionBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ roles: roleDraft }),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string; roles?: string[] }>(res)) ?? {};
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save staff roles');
      await loadUserDetail(userId);
      await loadAdminServerData();
      showToast(`Roles saved: ${(json.roles || []).join(', ')}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setUserActionBusy(false);
    }
  };

  const handleGrantBonusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(grantAmt);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('Enter a valid reward amount (> 0)');
      return;
    }
    if (!grantUserId && !grantPhone.trim()) {
      showToast('Select a player or enter a phone number.');
      return;
    }
    setGrantBusy(true);
    try {
      const res = await fetch('/api/admin/grant-bonus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          userId: grantUserId || undefined,
          phone: grantPhone.trim() || undefined,
          grantType,
          amount: amt,
          currency: grantCurrency,
          title: grantTitle.trim() || (grantType === 'freebet' ? 'Official Free Bet' : 'Official Bonus Cash'),
          reason: grantReason.trim() || 'Admin promotional reward',
          minOdds: Number(grantMinOdds) || 1.4,
          minLegs: Number(grantMinLegs) || 2,
          rolloverMultiple: Number(grantRollover) || 5,
          validDays: Number(grantValidDays) || 7,
        }),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        grantedAmount?: number;
        targetCurrency?: string;
        targetPhone?: string;
        targetUserId?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to send reward');
      }
      if (session && (data.targetUserId === session.userId || data.targetPhone === session.phone)) {
        await pullServerSnapshot();
      }
      refreshAll();
      await loadAdminServerData();
      showToast(
        `${grantType === 'freebet' ? 'Free Bet' : 'Bonus Cash'} ${MoneyFormatter.money(
          data.grantedAmount ?? amt,
          data.targetCurrency || grantCurrency
        )} sent to ${data.targetPhone || 'player'}!`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send reward');
    } finally {
      setGrantBusy(false);
    }
  };

  const handleForceRefreshFeeds = async () => {
    setFeedRefreshing(true);
    try {
      const res = await fetch('/api/admin/feeds/refresh', {
        method: 'POST',
        headers: authHeaders(),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; feeds?: FeedHealthRow[]; error?: string }>(res)) ?? {};
      if (!res.ok) throw new Error(json.error || 'Feed refresh failed');
      if (Array.isArray(json.feeds)) setFeedsHealth(json.feeds);
      await retryFeed();
      await loadAdminServerData();
      showToast('Live sports feeds refreshed!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to refresh feeds');
    } finally {
      setFeedRefreshing(false);
    }
  };

  const handleSaveOddsOverride = async (matchId: string, clear = false) => {
    const draft = oddsDrafts[matchId];
    try {
      const res = await fetch('/api/admin/controls/odds-override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(
          clear
            ? { matchId, clear: true }
            : {
                matchId,
                odd1: draft?.odd1 ? Number(draft.odd1) : undefined,
                oddX: draft?.oddX ? Number(draft.oddX) : undefined,
                odd2: draft?.odd2 ? Number(draft.odd2) : undefined,
              }
        ),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string }>(res)) ?? {};
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save odds override');
      await retryFeed();
      await refreshSiteConfig();
      await loadAdminServerData();
      showToast(clear ? 'Odds override cleared!' : 'Manual 1X2 odds saved!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleSettleOrVoidMatch = async (m: (typeof matches)[number], voidMatch: boolean) => {
    const sd = scoreDrafts[m.id];
    const hs = sd ? Math.max(0, Math.round(Number(sd.home))) : Math.max(0, m.homeScore);
    const as = sd ? Math.max(0, Math.round(Number(sd.away))) : Math.max(0, m.awayScore);
    try {
      if (voidMatch) {
        localEngine.adminVoidMatch(m.id);
      } else {
        localEngine.adminForceSettleMatch(m.id, hs, as);
      }
      const res = await fetch('/api/admin/matches/settle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          matchId: m.id,
          matchLabel: `${m.home.name} vs ${m.away.name}`,
          homeScore: hs,
          awayScore: as,
          voidMatch,
        }),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string; betsSettled?: number }>(res)) ?? {};
      if (!res.ok) throw new Error(json.error || 'Server settlement error');
      await pullServerSnapshot();
      refreshAll();
      await loadAdminServerData();
      showToast(
        voidMatch
          ? `Match voided: ${m.home.name} vs ${m.away.name}`
          : `Settled ${m.home.name} ${hs}-${as} ${m.away.name} (${json.betsSettled ?? 0} server bets)`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Settlement error');
    }
  };

  const toggleMatchFreeze = (matchId: string) => {
    const exists = controls.frozenMatchIds.includes(matchId);
    const nextIds = exists
      ? controls.frozenMatchIds.filter((id) => id !== matchId)
      : [...controls.frozenMatchIds, matchId];
    void saveControls(
      { ...controls, frozenMatchIds: nextIds },
      exists ? 'Match unfrozen' : 'Match frozen'
    );
  };

  const toggleGlobalMarketFreeze = (code: string) => {
    const exists = controls.frozenMarkets.includes(code);
    const next = exists ? controls.frozenMarkets.filter((c) => c !== code) : [...controls.frozenMarkets, code];
    void saveControls(
      { ...controls, frozenMarkets: next },
      exists ? `Market ${code} unfrozen` : `Market ${code} frozen globally`
    );
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoBusy(true);
    try {
      const res = await fetch('/api/admin/promos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          id: promoEditId || undefined,
          code: promoCode,
          title: promoTitle,
          description: promoDesc,
          matchPct: Number(promoMatchPct) || 0,
          maxBonus: Number(promoMaxBonus) || 0,
          minDeposit: Number(promoMinDeposit) || 0,
          rolloverMultiple: Number(promoRollover) || 5,
          minLegs: Number(promoMinLegs) || 3,
          minOdds: Number(promoMinOdds) || 1.4,
          validDays: Number(promoValidDays) || 14,
          maxRedemptions: promoMaxRedemptions ? Number(promoMaxRedemptions) : null,
          active: promoActive,
        }),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string; promos?: BonusCampaign[] }>(res)) ?? {};
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save promo campaign');
      if (Array.isArray(json.promos)) setPromosList(json.promos);
      setPromoEditId('');
      setPromoCode('');
      setPromoTitle('');
      setPromoDesc('');
      await refreshSiteConfig();
      await loadAdminServerData();
      showToast('Promo campaign saved!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setPromoBusy(false);
    }
  };

  const handleTogglePromoActive = async (p: BonusCampaign) => {
    try {
      const res = await fetch('/api/admin/promos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ ...p, active: p.active === false }),
      });
      if (res.ok) {
        await refreshSiteConfig();
        await loadAdminServerData();
        showToast(p.active === false ? `Promo ${p.code} enabled` : `Promo ${p.code} paused`);
      }
    } catch {
      showToast('Error');
    }
  };

  const handleDeletePromo = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/promos/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) {
        await refreshSiteConfig();
        await loadAdminServerData();
        showToast('Promo deleted');
      }
    } catch {
      showToast('Failed to delete promo');
    }
  };

  const handleSaveJackpotConfig = async (poolId: string) => {
    const ed = jackpotEdits[poolId];
    if (!ed) return;
    try {
      const res = await fetch('/api/admin/jackpot/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          id: poolId,
          titleSw: ed.titleSw,
          titleEn: ed.titleEn,
          prizeTzs: Number(ed.prizeTzs),
          ticketPriceTzs: Number(ed.ticketPriceTzs),
          status: ed.status,
        }),
      });
      const json = (await safeReadJsonOrNull<{ ok?: boolean; error?: string }>(res)) ?? {};
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save Jackpot config');
      await refreshSiteConfig();
      await loadAdminServerData();
      showToast(`Jackpot ${poolId} saved!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleSettleJackpotPool = async () => {
    if (!selectedJackpotPool) return;
    try {
      const res = await fetch('/api/admin/jackpot/settle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          poolId: selectedJackpotPool.id,
          results: jackpotResultsDraft,
        }),
      });
      const json = (await safeReadJsonOrNull<{
        ok?: boolean;
        error?: string;
        gradedCount?: number;
        winnersCount?: number;
      }>(res)) ?? {};
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to settle Jackpot pool');
      await refreshSiteConfig();
      await pullServerSnapshot();
      refreshAll();
      await loadAdminServerData();
      showToast(`Jackpot settled: ${json.gradedCount ?? 0} tickets, ${json.winnersCount ?? 0} winners`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error');
    }
  };

  const handlePublishScheduledAnnouncement = async () => {
    if (!schedSw.trim()) return;
    try {
      const res = await fetch('/api/admin/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ textSw: schedSw.trim(), textEn: schedEn.trim() || schedSw.trim() }),
      });
      if (res.ok) {
        setSchedSw('');
        setSchedEn('');
        showToast('Live announcement published!');
      }
    } catch {
      showToast('Failed to publish announcement');
    }
  };

  const handleReplySupportTicket = async (id: string, close = false) => {
    const text = (ticketReplies[id] || '').trim();
    if (!text) return;
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(id)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ message: text, asAgent: true, close }),
      });
      const data = await safeReadJson<{ ticket?: SupportTicketAdminRow }>(res);
      if (res.ok && data.ticket) {
        setTickets((prev) => prev.map((t) => (t.id === id ? data.ticket! : t)));
        setTicketReplies((prev) => ({ ...prev, [id]: '' }));
        showToast('Reply sent to player!');
      }
    } catch {
      showToast('Failed to send reply');
    }
  };

  const baseDepositsUsd = insights ? insights.totalDepositsUsd : overview.totalDepositsUsd;
  const baseWithdrawalsUsd = insights ? insights.totalWithdrawalsUsd : overview.totalWithdrawalsUsd;
  const baseStakedUsd = insights ? insights.totalStakedUsd : overview.totalStakedUsd;
  const basePaidOutUsd = insights ? insights.totalPaidOutUsd : overview.totalPaidOutUsd;

  const openTicketsCount = tickets.filter((t) => t.status === 'open').length;

  const navGroups: Array<{
    title: string;
    items: Array<{ id: AdminTabId; label: string; icon: React.ReactNode; badge?: number }>;
  }> = [
    {
      title: 'Operations',
      items: [
        { id: 'overview', label: 'Overview & Deposits', icon: <Coins className="h-4 w-4" /> },
        { id: 'payment_agents', label: 'Country Agents', icon: <UserCheck className="h-4 w-4" />, badge: pendingAgentCount },
        { id: 'withdrawals', label: 'Withdrawals & FX', icon: <Globe className="h-4 w-4" /> },
        { id: 'tron', label: 'TRON (TRC-20)', icon: <TronMark className="h-4 w-4" />, badge: pendingTronCount },
        { id: 'users', label: 'Users & RBAC', icon: <Users className="h-4 w-4" />, badge: serverUsers.length || undefined },
        { id: 'betslips', label: 'Betslips', icon: <Receipt className="h-4 w-4" /> },
      ],
    },
    {
      title: 'Sportsbook & Growth',
      items: [
        { id: 'matches', label: 'Matches & Odds', icon: <Activity className="h-4 w-4" /> },
        { id: 'promos', label: 'Promos & Jackpot', icon: <Trophy className="h-4 w-4" /> },
        { id: 'banners', label: 'Banner Management', icon: <ImageIcon className="h-4 w-4" /> },
        { id: 'quick_filters', label: 'Quick Filter Strip', icon: <Sliders className="h-4 w-4" /> },
        { id: 'casino', label: 'Casino Management', icon: <Coins className="h-4 w-4" /> },
      ],
    },
    {
      title: 'Support & System',
      items: [
        { id: 'support', label: 'Support Inbox', icon: <MessageSquare className="h-4 w-4" />, badge: openTicketsCount },
        { id: 'monitoring', label: 'Monitoring & Recovery', icon: <ShieldAlert className="h-4 w-4" /> },
        { id: 'platform', label: 'Platform Settings', icon: <Wrench className="h-4 w-4" /> },
      ],
    },
  ];

  const tabs = navGroups.flatMap((g) => g.items);
  const activeNavMeta = tabs.find((t) => t.id === activeTab) ?? tabs[0];

  const matchByIdMap = useMemo(() => {
    const map = new Map<string, (typeof matches)[number]>();
    for (const m of matches) map.set(m.id, m);
    return map;
  }, [matches]);

  const filteredAdminBets = useMemo(() => {
    const q = betsSearch.trim().toLowerCase();
    return adminBets.filter((b) => {
      if (betsStatusFilter !== 'all' && b.status !== betsStatusFilter) return false;
      if (!q) return true;
      const hay = [
        b.id,
        b.betCode || '',
        b.verificationCode || '',
        b.holderLabel || '',
        b.userPhone || '',
        b.userCountry || '',
        b.betMode || '',
        ...(b.legs || []).flatMap((l) => {
          const matched = matchByIdMap.get(l.matchId);
          return [
            l.matchLabel || '',
            l.marketName || '',
            l.selectionLabel || '',
            l.sportName || matched?.league.sport.name || matched?.league.sport.slug || '',
          ];
        }),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [adminBets, betsStatusFilter, betsSearch, matchByIdMap]);

  return (
    <div className="mx-auto max-w-[1440px] px-3 py-5 pb-24 sm:px-5">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* Desktop Executive Sidebar */}
        <aside className="wp-card hidden w-60 shrink-0 flex-col gap-5 rounded-2xl p-3.5 lg:sticky lg:top-20 lg:flex">
          <div className="border-b border-[var(--wp-border)] px-2 pb-3">
            <div className="text-sm font-bold tracking-tight text-[var(--wp-text)]">Admin Console</div>
            <div className="mt-0.5 text-[11px] text-[var(--wp-muted)]">
              {actorRoles.filter((r) => r !== 'user').join(' · ') || 'Staff'} · USD Base
            </div>
          </div>

          <nav className="space-y-4" aria-label="Admin sections">
            {navGroups.map((group) => (
              <div key={group.title} className="space-y-1">
                <div className="px-2 text-[11px] font-medium text-[var(--wp-muted)]">{group.title}</div>
                {group.items.map((item) => {
                  const isActive = activeTab === item.id;
                  const isAlertBadge =
                    (item.id === 'payment_agents' && pendingAgentCount > 0) ||
                    (item.id === 'tron' && pendingTronCount > 0) ||
                    (item.id === 'support' && openTicketsCount > 0);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${
                        isActive
                          ? 'bg-[var(--wp-primary)]/15 text-[var(--wp-primary)]'
                          : 'text-[var(--wp-muted)] hover:bg-[var(--wp-bg)] hover:text-[var(--wp-text)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="shrink-0">{item.icon}</span>
                        <span className="truncate whitespace-nowrap">{item.label}</span>
                      </span>
                      {item.badge != null && item.badge > 0 && (
                        <span
                          className={`shrink-0 text-[11px] font-bold tabular-nums ${
                            isAlertBadge ? 'text-amber-400' : 'text-[var(--wp-muted)]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        {/* Main Workspace */}
        <div className="min-w-0 flex-1 space-y-5">
          {/* Top Breadcrumb Workspace Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--wp-border)] pb-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--wp-muted)]">
                <span>Admin</span>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-[var(--wp-text)]">{activeNavMeta.label}</span>
                {controls.maintenanceMode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-rose-400">Maintenance Active</span>
                  </>
                )}
              </div>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-[var(--wp-text)]">
                {activeNavMeta.label}
              </h1>
            </div>

            <button
              type="button"
              onClick={() => void loadAdminServerData()}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3.5 text-xs font-semibold text-[var(--wp-text)] transition hover:border-[var(--wp-primary)] whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Data
            </button>
          </div>

          {/* Mobile Section Switcher */}
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition ${
                  activeTab === t.id
                    ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                    : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.badge != null && t.badge > 0 && (
                  <span className="tabular-nums opacity-85">({t.badge})</span>
                )}
              </button>
            ))}
          </div>

          {/* ==================== TAB: MONITORING & RECOVERY ==================== */}
          {activeTab === 'monitoring' && (
            <AdminMonitoringPanel authHeaders={authHeaders} onToast={showToast} />
          )}

          {/* ==================== TAB: COUNTRY PAYMENT AGENTS ==================== */}
          {activeTab === 'payment_agents' && (
            <AdminAgentDepositManager
              authHeaders={authHeaders}
              onToast={showToast}
              onDataChanged={() => void loadAdminServerData()}
            />
          )}

          {/* ==================== TAB: INTERNATIONAL WITHDRAWALS & FX ==================== */}
          {activeTab === 'withdrawals' && (
            <AdminWithdrawalManager
              authHeaders={authHeaders}
              onToast={showToast}
              onDataChanged={() => void loadAdminServerData()}
            />
          )}

          {/* ==================== TAB: TRON (TRC-20) ==================== */}
          {activeTab === 'tron' && (
            <AdminTronManager
              authHeaders={authHeaders}
              onToast={showToast}
              onDataChanged={() => void loadAdminServerData()}
            />
          )}

          {/* ==================== TAB: BANNER MANAGEMENT ==================== */}
          {activeTab === 'banners' && (
            <AdminBannerManager
              authHeaders={authHeaders}
              canManage={superAdmin || actorRoles.includes('admin')}
              onToast={showToast}
            />
          )}

          {/* ==================== TAB: QUICK FILTER STRIP ==================== */}
          {activeTab === 'quick_filters' && (
            <AdminQuickFilterManager
              authHeaders={authHeaders}
              canManage={superAdmin || actorRoles.includes('admin')}
              onToast={showToast}
            />
          )}

          {/* ==================== TAB: CASINO MANAGEMENT ==================== */}
          {activeTab === 'casino' && (
            <AdminCasinoManager
              authHeaders={authHeaders}
              canManage={superAdmin || actorRoles.includes('admin')}
              onToast={showToast}
            />
          )}

          {/* ==================== TAB: SUPPORT INBOX ==================== */}
          {activeTab === 'support' && (
            <AdminSupportInbox
              tickets={tickets as SupportChatTicket[]}
              authHeaders={authHeaders}
              onTicketUpdated={(updated) => {
                setTickets((prev) => prev.map((t) => (t.id === updated.id ? (updated as SupportTicketAdminRow) : t)));
              }}
              onToast={showToast}
            />
          )}

          {/* ==================== TAB 1: OVERVIEW & DEPOSITS ==================== */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {pendingAgentCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--wp-primary)]/40 bg-[var(--wp-primary)]/10 px-4 py-3 text-xs">
                  <div className="flex items-center gap-2.5 text-[var(--wp-text)]">
                    <UserCheck className="h-4 w-4 shrink-0 text-[var(--wp-primary)]" />
                    <span>
                      <strong className="tabular-nums">{pendingAgentCount}</strong> country agent deposit screenshot
                      {pendingAgentCount === 1 ? '' : 's'} waiting for review (
                      <strong className="tabular-nums">${pendingAgentUsd.toFixed(2)}</strong> USD).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('payment_agents')}
                    className="wp-btn-primary rounded-lg px-3.5 py-1.5 text-xs whitespace-nowrap"
                  >
                    Review Proofs
                  </button>
                </div>
              )}
              {pendingTronCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs">
                  <div className="flex items-center gap-2.5 text-amber-200">
                    <TronMark className="h-4 w-4 shrink-0 text-[#FF3B5C]" />
                    <span>
                      <strong className="tabular-nums">{pendingTronCount}</strong> TRON deposit screenshot
                      {pendingTronCount === 1 ? '' : 's'} waiting for review (
                      <strong className="tabular-nums">${pendingTronUsd.toFixed(2)}</strong> USD).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('tron')}
                    className="wp-btn-primary rounded-lg px-3.5 py-1.5 text-xs whitespace-nowrap"
                  >
                    Review Proofs
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              { k: 'Registered Users', v: String(Math.max(overview.totalUsers, serverUsers.length)) },
              {
                k: 'Pending Deposits',
                v: `${depositSummary?.pendingCount ?? insights?.pendingIntentsCount ?? 0} (${MoneyFormatter.money(
                  depositSummary?.pendingUsd ?? insights?.pendingDepositsUsd ?? 0,
                  'USD'
                )})`,
              },
              { k: 'Pending WD / KYC', v: `${overview.pendingWithdrawals} / ${mergedKycQueue.length}` },
              {
                k: 'Open Liability (USD)',
                v: MoneyFormatter.money(insights ? insights.totalLiabilityUsd : baseStakedUsd, 'USD'),
              },
            ].map((card) => (
              <div key={card.k} className="wp-card rounded-2xl p-4">
                <div className="text-[11px] font-medium text-[var(--wp-muted)]">{card.k}</div>
                <div className="wp-tabular mt-1 text-sm font-black text-[var(--wp-text)]">{card.v}</div>
              </div>
            ))}
          </div>

          {/* Quick Credit User Balance Card (usable on Sportsbook, Live, Virtuals & Casino) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitBalanceAdjustment(quickCreditUserId || serverUsers[0]?.userId || '');
            }}
            className="rounded-xl border border-[#EAB308]/40 bg-[var(--wp-surface)] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-black text-[#EAB308]">
                <Coins className="h-4 w-4" />
                Quick Credit / Debit User Balance
              </div>
              <span className="text-[11px] font-medium text-[var(--wp-muted)]">
                Usable immediately on Live, Prematch, Virtuals, Aviator & Casino
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <select
                value={quickCreditUserId || serverUsers[0]?.userId || ''}
                onChange={(e) => setQuickCreditUserId(e.target.value)}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold sm:col-span-2"
              >
                {serverUsers.length === 0 && <option value="">No registered users yet</option>}
                {serverUsers.map((u) => (
                  <option key={u.userId} value={u.userId}>
                    {u.phone} · {MoneyFormatter.money(u.balance, u.currency)} ({u.country})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setAdjType('credit')}
                  className={`rounded-lg py-2 text-xs font-black ${
                    adjType === 'credit'
                      ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                      : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                  }`}
                >
                  + Credit
                </button>
                <button
                  type="button"
                  onClick={() => setAdjType('debit')}
                  className={`rounded-lg py-2 text-xs font-black ${
                    adjType === 'debit'
                      ? 'bg-[#EF4444] text-white'
                      : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                  }`}
                >
                  - Debit
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
                placeholder="Amount"
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-black tabular-nums"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[1000, 5000, 10000, 50000, 100000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAdjAmount(String(preset))}
                  className="rounded-md border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1 text-[11px] font-bold hover:border-[#EAB308]"
                >
                  {preset.toLocaleString()}
                </button>
              ))}
              <input
                type="text"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Reason (e.g. Manual deposit credit)"
                className="min-w-[180px] flex-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={!canFinance || userActionBusy || serverUsers.length === 0}
                className="wp-btn-primary rounded-lg px-4 py-1.5 text-xs disabled:opacity-45"
              >
                {adjType === 'credit' ? 'Credit Balance' : 'Debit Balance'}
              </button>
            </div>
          </form>

          {/* Unified USD Base Treasury Summary */}
          <div className="rounded-2xl border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/10 p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-black text-[var(--wp-primary)]">
              <Coins className="h-4 w-4" />
              Global Treasury Summary (Unified USD Base)
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-6 text-xs">
              <div className="rounded-lg bg-[var(--wp-surface)] p-2.5">
                <div className="text-[10px] text-[var(--wp-muted)]">Total Deposits</div>
                <div className="font-black text-[#22C55E]">{MoneyFormatter.money(baseDepositsUsd, 'USD')}</div>
              </div>
              <div className="rounded-lg bg-[var(--wp-surface)] p-2.5">
                <div className="text-[10px] text-[var(--wp-muted)]">Pending Deposits</div>
                <div className="font-black text-[#EAB308]">
                  {MoneyFormatter.money(depositSummary?.pendingUsd ?? insights?.pendingDepositsUsd ?? 0, 'USD')}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--wp-surface)] p-2.5">
                <div className="text-[10px] text-[var(--wp-muted)]">Total Withdrawals</div>
                <div className="font-black">{MoneyFormatter.money(baseWithdrawalsUsd, 'USD')}</div>
              </div>
              <div className="rounded-lg bg-[var(--wp-surface)] p-2.5">
                <div className="text-[10px] text-[var(--wp-muted)]">Pending WD</div>
                <div className="font-black text-[#F59E0B]">{MoneyFormatter.money(overview.pendingWithdrawalsUsd, 'USD')}</div>
              </div>
              <div className="rounded-lg bg-[var(--wp-surface)] p-2.5">
                <div className="text-[10px] text-[var(--wp-muted)]">Sports Staked</div>
                <div className="font-black">{MoneyFormatter.money(baseStakedUsd, 'USD')}</div>
              </div>
              <div className="rounded-lg bg-[var(--wp-surface)] p-2.5">
                <div className="text-[10px] text-[var(--wp-muted)]">Sports Paid Out</div>
                <div className="font-black text-[#38BDF8]">{MoneyFormatter.money(basePaidOutUsd, 'USD')}</div>
              </div>
            </div>
          </div>

          {/* FULL DEPOSITS & ABLINER PAYMENT INTENTS LEDGER */}
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-[#22C55E]" />
                <h2 className="text-sm font-black">Deposits & Abliner Payment Intents</h2>
                <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold">
                  {depositSummary?.totalIntents ?? depositIntents.length} intents · {depositSummary?.ledgerCount ?? ledgerDeposits.length} credited
                </span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setDepositViewMode('intents')}
                  className={`rounded-lg px-3 py-1 text-xs font-black ${
                    depositViewMode === 'intents'
                      ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                      : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                  }`}
                >
                  Payment Intents ({depositIntents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDepositViewMode('ledger')}
                  className={`rounded-lg px-3 py-1 text-xs font-black ${
                    depositViewMode === 'ledger'
                      ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                      : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                  }`}
                >
                  Credited Ledger ({ledgerDeposits.length})
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--wp-muted)]" />
                <input
                  type="text"
                  value={depositSearch}
                  onChange={(e) => setDepositSearch(e.target.value)}
                  placeholder="Search phone, txRef, network, currency…"
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              {depositViewMode === 'intents' && (
                <>
                  <select
                    value={depositStatusFilter}
                    onChange={(e) => setDepositStatusFilter(e.target.value as 'all' | 'pending' | 'completed' | 'failed')}
                    className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="all">All Status</option>
                    <option value="pending">Pending ({depositSummary?.pendingCount ?? 0})</option>
                    <option value="completed">Completed ({depositSummary?.completedCount ?? 0})</option>
                    <option value="failed">Failed ({depositSummary?.failedCount ?? 0})</option>
                  </select>
                  <select
                    value={depositMethodFilter}
                    onChange={(e) => setDepositMethodFilter(e.target.value as 'all' | 'ussd' | 'card')}
                    className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="all">All Methods</option>
                    <option value="ussd">USSD Mobile Money</option>
                    <option value="card">Mastercard / Card</option>
                  </select>
                </>
              )}
            </div>

            {!canFinance ? (
              <p className="text-xs text-[var(--wp-muted)]">Admin or Finance role required to view or approve deposits.</p>
            ) : depositViewMode === 'intents' ? (
              filteredDepositIntents.length === 0 ? (
                <p className="text-xs text-[var(--wp-muted)]">No deposit transactions match this filter.</p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {filteredDepositIntents.slice(0, 60).map((d) => (
                    <div
                      key={d.txRef}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-black">
                          <span>{d.country ? getCountryByCode(d.country).flag : ''}</span>
                          <span>{d.phone}</span>
                          <span className="text-[var(--wp-gold)]">{d.txRef}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] uppercase ${
                              d.status === 'completed'
                                ? 'bg-[#16A34A]/20 text-[#22C55E]'
                                : d.status === 'failed'
                                  ? 'bg-[#EF4444]/20 text-[#EF4444]'
                                  : 'bg-[#EAB308]/20 text-[#EAB308]'
                            }`}
                          >
                            {d.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--wp-muted)]">
                          {(d.method || 'ussd').toUpperCase()} · {d.network} ({d.gateway}) · {TimeFormatter.statementDate(d.createdAt)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <div className="font-black text-[#22C55E]">{MoneyFormatter.money(d.amount, d.currency)}</div>
                          <div className="text-[10px] text-[var(--wp-muted)]">
                            ≈ {MoneyFormatter.money(d.usdAmount ?? CurrencyConverter.convert(d.amount, d.currency, 'USD'), 'USD')}
                          </div>
                        </div>
                        {d.status === 'pending' && (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              disabled={resolvingTxRef === d.txRef}
                              onClick={() => void handleResolveDepositIntent(d.txRef, 'approve')}
                              className="wp-btn-primary rounded px-2.5 py-1 text-[11px] disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={resolvingTxRef === d.txRef}
                              onClick={() => void handleResolveDepositIntent(d.txRef, 'fail')}
                              className="rounded bg-[#EF4444] px-2 py-1 text-[11px] font-black text-white disabled:opacity-50"
                            >
                              Fail
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : filteredLedgerDeposits.length === 0 ? (
              <p className="text-xs text-[var(--wp-muted)]">No completed deposit ledger records yet.</p>
            ) : (
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--wp-border)] text-[10px] uppercase text-[var(--wp-muted)]">
                      <th className="py-1.5 pr-3">Player</th>
                      <th className="py-1.5 pr-3">Ref</th>
                      <th className="py-1.5 pr-3">Description</th>
                      <th className="py-1.5 pr-3">Native</th>
                      <th className="py-1.5 pr-3">USD Eq</th>
                      <th className="py-1.5">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--wp-border)]">
                    {filteredLedgerDeposits.slice(0, 80).map((ld) => (
                      <tr key={ld.id}>
                        <td className="py-2 pr-3 font-bold">
                          {getCountryByCode(ld.country).flag} {ld.phone}
                        </td>
                        <td className="py-2 pr-3 font-mono text-[11px] text-[var(--wp-gold)]">{ld.reference || '-'}</td>
                        <td className="py-2 pr-3 text-[var(--wp-muted)]">{ld.description}</td>
                        <td className="py-2 pr-3 font-black text-[#22C55E]">{MoneyFormatter.money(ld.amount, ld.currency)}</td>
                        <td className="py-2 pr-3 font-bold">{MoneyFormatter.money(ld.usdAmount, 'USD')}</td>
                        <td className="py-2 text-[11px] text-[var(--wp-muted)]">{TimeFormatter.statementDate(ld.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {insights && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[#EAB308]/35 bg-[#EAB308]/10 p-3.5 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-black text-[#EAB308]">
                  <BarChart3 className="h-4 w-4" />
                  Top Single-Match Risk Liability
                </div>
                <div className="font-bold">{insights.maxExposureMatchLabel}</div>
                <div className="text-base font-black">{MoneyFormatter.money(insights.maxExposureUsd, 'USD')}</div>
                {Object.keys(insights.topExposureNative).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] text-[var(--wp-muted)]">
                    {Object.entries(insights.topExposureNative).map(([cur, amt]) => (
                      <span key={cur} className="rounded bg-black/25 px-1.5 py-0.5 font-bold">
                        {MoneyFormatter.money(amt, cur)}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3.5 text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-black">
                  <AlertTriangle className="h-4 w-4 text-[#F59E0B]" />
                  Fraud & Multi-Account Alerts ({(insights.fraudAlerts ?? []).length})
                </div>
                {(insights.fraudAlerts ?? []).length === 0 ? (
                  <div className="text-[var(--wp-muted)]">No fraud or multi-account alerts detected.</div>
                ) : (
                  (insights.fraudAlerts ?? []).slice(0, 4).map((fa, idx) => (
                    <div key={`${fa.userId}-${idx}`} className="flex items-center justify-between rounded bg-[var(--wp-bg)] px-2 py-1">
                      <span className="truncate font-bold">{fa.userId}: {fa.reason}</span>
                      <span className={`text-[10px] font-black uppercase ${fa.severity === 'high' ? 'text-[#EF4444]' : 'text-[#F59E0B]'}`}>
                        {fa.severity}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Multi-Currency Breakdown Table */}
          {insights && insights.currencyBreakdown.length > 0 && (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
              <h2 className="text-sm font-black">Multi-Currency Exposure & Volume Breakdown</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--wp-border)] text-[10px] uppercase text-[var(--wp-muted)]">
                      <th className="py-1.5 pr-3">Currency</th>
                      <th className="py-1.5 pr-3">Users</th>
                      <th className="py-1.5 pr-3">Deposits (Native)</th>
                      <th className="py-1.5 pr-3">Staked (Native)</th>
                      <th className="py-1.5 pr-3">Open Liability (Native)</th>
                      <th className="py-1.5">Liability (USD Base)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--wp-border)]">
                    {insights.currencyBreakdown.map((row) => {
                      const liabUsd =
                        row.pendingLiabilityNative > 0
                          ? CurrencyConverter.convert(row.pendingLiabilityNative, row.currency, 'USD')
                          : 0;
                      return (
                        <tr key={row.currency}>
                          <td className="py-2 pr-3 font-black text-[var(--wp-gold)]">{row.currency}</td>
                          <td className="py-2 pr-3 font-bold">{row.users}</td>
                          <td className="py-2 pr-3 tabular-nums">{MoneyFormatter.money(row.depositsNative, row.currency)}</td>
                          <td className="py-2 pr-3 tabular-nums">{MoneyFormatter.money(row.stakedNative, row.currency)}</td>
                          <td className="py-2 pr-3 tabular-nums font-bold">{MoneyFormatter.money(row.pendingLiabilityNative, row.currency)}</td>
                          <td className="py-2 tabular-nums font-black text-[#22C55E]">{MoneyFormatter.money(liabUsd, 'USD')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Pending Withdrawals & Server-Wide KYC Queue */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
              <h2 className="text-sm font-black">Pending Withdrawals ({withdrawals.length})</h2>
              {withdrawals.length === 0 ? (
                <p className="text-xs text-[var(--wp-muted)]">No pending withdrawal requests.</p>
              ) : (
                withdrawals.map((w) => {
                  const wCur = (w.currency || session?.currency || 'USD').toUpperCase();
                  const usdEq = CurrencyConverter.convert(w.amount, wCur, 'USD');
                  return (
                    <div key={w.id} className="flex items-center justify-between rounded-lg bg-[var(--wp-bg)] p-3 text-xs">
                      <div>
                        <div className="font-bold">
                          {w.country ? `${getCountryByCode(w.country).flag} ` : ''}{w.userPhone} · {w.network} ({w.accountNumber})
                        </div>
                        <div className="font-black text-[var(--wp-gold)]">
                          {MoneyFormatter.money(w.amount, wCur)}{' '}
                          <span className="font-semibold text-[var(--wp-muted)]">(≈ {MoneyFormatter.money(usdEq, 'USD')})</span>
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            localEngine.adminResolveWithdrawal(w.id, true);
                            refreshAll();
                            showToast('Withdrawal approved');
                          }}
                          className="wp-btn-primary rounded px-2.5 py-1"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            localEngine.adminResolveWithdrawal(w.id, false);
                            refreshAll();
                            showToast('Withdrawal rejected & refunded');
                          }}
                          className="rounded bg-[#EF4444] px-2.5 py-1 font-bold text-white"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
              <h2 className="flex items-center gap-1.5 text-sm font-black">
                <UserCheck className="h-4 w-4 text-[#38BDF8]" />
                Server KYC Review Queue ({mergedKycQueue.length})
              </h2>
              {mergedKycQueue.length === 0 ? (
                <p className="text-xs text-[var(--wp-muted)]">No pending KYC submissions.</p>
              ) : (
                mergedKycQueue.map((k) => (
                  <div key={k.userId} className="rounded-lg bg-[var(--wp-bg)] p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-bold">
                          {getCountryByCode(k.country).flag} {k.phone}
                        </div>
                        <div className="text-[var(--wp-muted)]">
                          {k.docType} · #{k.docNumber}
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleServerKycReview(k.userId, true)}
                          className="wp-btn-primary rounded px-2.5 py-1"
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleServerKycReview(k.userId, false)}
                          className="rounded bg-[#EF4444] px-2.5 py-1 font-bold text-white"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={kycRejectReasons[k.userId] || ''}
                      onChange={(e) => setKycRejectReasons((p) => ({ ...p, [k.userId]: e.target.value }))}
                      placeholder="Rejection reason (optional)…"
                      className="w-full rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1 text-[11px]"
                    />
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Admin Action Audit Log */}
          {insights && (insights.adminAuditLog ?? []).length > 0 && (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2">
              <h3 className="flex items-center gap-1.5 text-sm font-black">
                <ShieldCheck className="h-4 w-4 text-[#EAB308]" />
                Admin Action Audit Log ({insights.adminAuditLog.length})
              </h3>
              <div className="divide-y divide-[var(--wp-border)] text-xs max-h-64 overflow-y-auto">
                {insights.adminAuditLog.slice(0, 25).map((log) => (
                  <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <span className="rounded bg-[#EAB308]/15 px-1.5 py-0.5 text-[10px] font-black text-[#EAB308]">
                        {log.action}
                      </span>{' '}
                      <span className="font-bold">{log.target}</span>{' '}
                      <span className="text-[var(--wp-muted)]">· {log.detail}</span>
                    </div>
                    <span className="text-[11px] text-[var(--wp-muted)]">
                      {log.actorPhone} · {TimeFormatter.statementDate(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: USERS & RBAC (#3, #4) ==================== */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-black">
                <Users className="h-4 w-4 text-[#EAB308]" />
                Registered Server Users ({filteredUsers.length} / {serverUsers.length})
              </h2>
              <div className="flex gap-1.5">
                {(['all', 'suspended', 'staff'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setUserFilter(f)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-black uppercase ${
                      userFilter === f
                        ? 'bg-[#EAB308] text-[#2D1B06]'
                        : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--wp-muted)]" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search phone, userId, country or currency…"
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] py-2 pl-9 pr-3 text-xs"
              />
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {filteredUsers.map((u) => (
                <div
                  key={u.userId}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 text-xs ${
                    inspectedUserId === u.userId
                      ? 'border-[#EAB308] bg-[#EAB308]/10'
                      : 'border-[var(--wp-border)] bg-[var(--wp-bg)]'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 font-black">
                      <span>{getCountryByCode(u.country).flag}</span>
                      <span>{u.phone}</span>
                      {u.roles
                        .filter((r) => r !== 'user')
                        .map((r) => (
                          <span key={r} className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] uppercase text-sky-300">
                            {r}
                          </span>
                        ))}
                      {u.suspended && (
                        <span className="rounded bg-[#EF4444]/20 px-1.5 py-0.5 text-[9px] uppercase text-[#EF4444]">
                          SUSPENDED
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--wp-muted)]">
                      Bal: <strong className="text-[#22C55E]">{MoneyFormatter.money(u.balance, u.currency)}</strong> · Bonus:{' '}
                      {MoneyFormatter.money(u.bonusBalance, u.currency)} · Deposits: {u.depositsCount} (
                      {MoneyFormatter.money(u.totalDepositedNative, u.currency)}) · Bets: {u.betsCount} · KYC: {u.kycStatus}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjType('credit');
                        setInspectedUserId(u.userId);
                        setQuickCreditUserId(u.userId);
                        setGrantUserId(u.userId);
                        setGrantCurrency(u.currency);
                      }}
                      className="rounded-lg border border-[var(--wp-primary)]/40 bg-[var(--wp-primary)]/15 px-2.5 py-1.5 text-[11px] font-black text-[var(--wp-primary)] hover:bg-[var(--wp-primary)]/25"
                    >
                      + Credit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInspectedUserId(u.userId);
                        setGrantUserId(u.userId);
                        setGrantCurrency(u.currency);
                      }}
                      className="wp-btn-primary rounded-lg px-3 py-1.5 text-[11px]"
                    >
                      Inspect & Manage
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* User Inspector Panel */}
          {inspectedUserId && userDetail && (
            <div className="rounded-xl border border-[#EAB308]/45 bg-[var(--wp-surface)] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black">
                    {getCountryByCode(userDetail.user.country).flag} {userDetail.user.phone} ·{' '}
                    <span className="text-[#22C55E]">{MoneyFormatter.money(userDetail.user.balance, userDetail.user.currency)}</span>
                  </h3>
                  <div className="text-[11px] text-[var(--wp-muted)]">
                    ID: {userDetail.user.userId} · Bonus: {MoneyFormatter.money(userDetail.user.bonusBalance, userDetail.user.currency)} · Joined{' '}
                    {TimeFormatter.statementDate(userDetail.user.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInspectedUserId(null);
                    setUserDetail(null);
                  }}
                  className="rounded-lg border border-[var(--wp-border)] px-2.5 py-1 text-xs font-bold"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {/* Credit / Debit Balance */}
                <form onSubmit={handleBalanceAdjust} className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 space-y-2 text-xs">
                  <div className="font-black">Manual Balance Adjustment ({userDetail.user.currency})</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAdjType('credit')}
                      className={`rounded py-1 font-black ${
                        adjType === 'credit' ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]' : 'border border-[var(--wp-border)]'
                      }`}
                    >
                      + Credit
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjType('debit')}
                      className={`rounded py-1 font-black ${
                        adjType === 'debit' ? 'bg-[#EF4444] text-white' : 'border border-[var(--wp-border)]'
                      }`}
                    >
                      - Debit
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    placeholder="Amount"
                    className="w-full rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1.5 text-xs font-black"
                  />
                  <input
                    type="text"
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    placeholder="Audit reason"
                    className="w-full rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!canFinance || userActionBusy}
                    className="w-full rounded bg-[#EAB308] py-1.5 font-black text-[#2D1B06] disabled:opacity-45"
                  >
                    Apply {adjType === 'credit' ? 'Credit' : 'Debit'}
                  </button>
                </form>

                {/* Suspend / Unsuspend Account */}
                <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-black">
                    <Ban className="h-3.5 w-3.5 text-[#EF4444]" />
                    Account Status: {userDetail.user.suspended ? 'SUSPENDED' : 'ACTIVE'}
                  </div>
                  {userDetail.user.suspensionReason && (
                    <div className="text-[11px] text-[#EF4444]">Reason: {userDetail.user.suspensionReason}</div>
                  )}
                  <input
                    type="text"
                    value={suspendReasonInput}
                    onChange={(e) => setSuspendReasonInput(e.target.value)}
                    placeholder="Suspension reason…"
                    className="w-full rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={!canSupport || userActionBusy || userDetail.user.phone === '255626615508'}
                    onClick={() => void handleToggleSuspendUser(userDetail.user.userId, !userDetail.user.suspended)}
                    className={`w-full rounded py-1.5 font-black disabled:opacity-45 ${
                      userDetail.user.suspended
                        ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                        : 'bg-[#EF4444] text-white'
                    }`}
                  >
                    {userDetail.user.suspended ? 'Reactivate Account' : 'Suspend Account'}
                  </button>
                </div>

                {/* Staff RBAC Roles Matrix */}
                <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 space-y-2 text-xs">
                  <div className="font-black">Staff Roles (Super Admin RBAC)</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {STAFF_ROLE_LIST.map((r) => {
                      const checked = roleDraft.includes(r);
                      return (
                        <label key={r} className="flex cursor-pointer items-center gap-1.5 rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 py-1">
                          <input
                            type="checkbox"
                            disabled={!superAdmin}
                            checked={checked}
                            onChange={(e) => {
                              setRoleDraft((prev) =>
                                e.target.checked ? Array.from(new Set([...prev, r])) : prev.filter((x) => x !== r)
                              );
                            }}
                          />
                          <span className="font-bold uppercase text-[11px]">{r}</span>
                        </label>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={!superAdmin || userActionBusy}
                    onClick={() => void handleSaveUserRoles(userDetail.user.userId)}
                    className="wp-btn-primary w-full rounded py-1.5 disabled:opacity-45"
                  >
                    {superAdmin ? 'Save Staff Roles' : 'Super Admin Only'}
                  </button>
                </div>
              </div>

              {/* Detail sub-tabs */}
              <div className="flex flex-wrap gap-1.5">
                {(['bets', 'statements', 'vouchers', 'intents', 'sessions'] as const).map((dt) => (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => setUserDetailTab(dt)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-black uppercase ${
                      userDetailTab === dt ? 'bg-[var(--wp-gold)] text-[#2D1B06]' : 'bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                    }`}
                  >
                    {dt} ({userDetail[dt === 'intents' ? 'paymentIntents' : dt].length})
                  </button>
                ))}
              </div>

              <div className="max-h-56 overflow-y-auto rounded-lg bg-[var(--wp-bg)] p-2.5 text-xs space-y-1.5">
                {userDetailTab === 'bets' &&
                  (userDetail.bets.length === 0 ? (
                    <div className="text-[var(--wp-muted)]">No bets found.</div>
                  ) : (
                    userDetail.bets.map((b) => (
                      <div key={b.id} className="space-y-1 border-b border-[var(--wp-border)] pb-1.5">
                        <div className="flex flex-wrap justify-between gap-1">
                          <span className="font-bold">
                            #{b.betCode || b.id} · Stake {MoneyFormatter.money(b.stake, userDetail.user.currency)} @ {b.totalOdds}
                          </span>
                          <span className="font-black uppercase">{b.status} ({MoneyFormatter.money(b.payout, userDetail.user.currency)})</span>
                        </div>
                        {Array.isArray(b.legs) && b.legs.length > 0 && (
                          <div className="space-y-0.5 pl-2 text-[11px] text-[var(--wp-muted)]">
                            {b.legs.map((l) => {
                              const matched = matchByIdMap.get(l.matchId);
                              const sp = getSportDisplay(l.sportName || matched?.league.sport.slug || matched?.league.sport.name);
                              return (
                                <div key={l.id} className="flex flex-wrap items-center justify-between gap-1">
                                  <span className="truncate">
                                    {sp.icon} {sp.shortLabel} · <strong className="text-[var(--wp-text)]">{l.matchLabel}</strong> — {l.marketName}: {l.selectionLabel}
                                  </span>
                                  <span className="shrink-0 font-mono tabular-nums">@{Number(l.price || 0).toFixed(2)} ({l.result})</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))
                  ))}
                {userDetailTab === 'statements' &&
                  (userDetail.statements.length === 0 ? (
                    <div className="text-[var(--wp-muted)]">No statements.</div>
                  ) : (
                    userDetail.statements.map((s) => (
                      <div key={s.id} className="flex justify-between border-b border-[var(--wp-border)] pb-1">
                        <span>{s.type} · {s.description || s.reference || ''}</span>
                        <span className={s.amount >= 0 ? 'font-black text-[#22C55E]' : 'font-black text-[#EF4444]'}>
                          {MoneyFormatter.signedAmount(s.amount)}
                        </span>
                      </div>
                    ))
                  ))}
                {userDetailTab === 'vouchers' &&
                  (userDetail.vouchers.length === 0 ? (
                    <div className="text-[var(--wp-muted)]">No vouchers.</div>
                  ) : (
                    userDetail.vouchers.map((v) => (
                      <div key={v.id} className="flex justify-between border-b border-[var(--wp-border)] pb-1">
                        <span>{v.title}</span>
                        <span>{MoneyFormatter.money(v.amount, userDetail.user.currency)} · {v.used ? 'USED' : 'ACTIVE'}</span>
                      </div>
                    ))
                  ))}
                {userDetailTab === 'intents' &&
                  (userDetail.paymentIntents.length === 0 ? (
                    <div className="text-[var(--wp-muted)]">No payment intents.</div>
                  ) : (
                    userDetail.paymentIntents.map((pi) => (
                      <div key={pi.txRef} className="flex justify-between border-b border-[var(--wp-border)] pb-1">
                        <span>{pi.txRef} · {pi.network}</span>
                        <span className="font-bold uppercase">{MoneyFormatter.money(pi.amount, pi.currency)} · {pi.status}</span>
                      </div>
                    ))
                  ))}
                {userDetailTab === 'sessions' &&
                  (userDetail.sessions.length === 0 ? (
                    <div className="text-[var(--wp-muted)]">No active sessions.</div>
                  ) : (
                    userDetail.sessions.map((ss) => (
                      <div key={ss.sessionId} className="flex justify-between border-b border-[var(--wp-border)] pb-1">
                        <span>{ss.deviceLabel} · IP {ss.ipMask}</span>
                        <span className={ss.revoked ? 'text-[#EF4444]' : 'text-[#22C55E]'}>
                          {ss.revoked ? 'REVOKED' : 'ACTIVE'}
                        </span>
                      </div>
                    ))
                  ))}
              </div>
            </div>
          )}

          {/* Bonus & Free Bet Studio */}
          <form
            onSubmit={handleGrantBonusSubmit}
            className="rounded-xl border border-[#EAB308]/40 bg-[var(--wp-surface)] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-black">
                <Gift className="h-4 w-4 text-[#EAB308]" />
                Admin Bonus & Free Bet Studio
              </h2>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setGrantType('freebet');
                    setGrantTitle('Official Free Bet Voucher');
                  }}
                  className={`rounded-lg px-3 py-1 text-xs font-black ${
                    grantType === 'freebet'
                      ? 'bg-[#EAB308] text-[#2D1B06]'
                      : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                  }`}
                >
                  Free Bet Voucher
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGrantType('bonus_cash');
                    setGrantTitle('Official Bonus Cash Credit');
                  }}
                  className={`rounded-lg px-3 py-1 text-xs font-black ${
                    grantType === 'bonus_cash'
                      ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                      : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                  }`}
                >
                  Bonus Cash
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">
                  Select Registered Player ({serverUsers.length})
                </label>
                <select
                  value={grantUserId}
                  onChange={(e) => {
                    const uid = e.target.value;
                    setGrantUserId(uid);
                    const found = serverUsers.find((u) => u.userId === uid);
                    if (found) setGrantCurrency(found.currency);
                  }}
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold"
                >
                  <option value="">-- Use phone lookup below --</option>
                  {serverUsers.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {getCountryByCode(u.country).flag} {u.phone} ({u.currency} {MoneyFormatter.intComma(u.balance)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">Or Target Phone Number</label>
                <input
                  type="tel"
                  value={grantPhone}
                  onChange={(e) => setGrantPhone(e.target.value)}
                  placeholder="e.g. 255712345678"
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">Amount</label>
                <input
                  type="number"
                  step="0.01"
                  value={grantAmt}
                  onChange={(e) => setGrantAmt(e.target.value)}
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-black"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">Grant Currency</label>
                <select
                  value={grantCurrency}
                  onChange={(e) => setGrantCurrency(e.target.value)}
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-bold"
                >
                  {SUPPORTED_CURRENCIES.map((cur) => (
                    <option key={cur.code} value={cur.code}>{cur.code}</option>
                  ))}
                </select>
              </div>
              {grantType === 'freebet' ? (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">Min Odds</label>
                    <input type="number" step="0.05" value={grantMinOdds} onChange={(e) => setGrantMinOdds(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">Min Legs</label>
                    <input type="number" value={grantMinLegs} onChange={(e) => setGrantMinLegs(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs" />
                  </div>
                </>
              ) : (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">Rollover (x)</label>
                  <input type="number" value={grantRollover} onChange={(e) => setGrantRollover(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs" />
                </div>
              )}
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">Valid Days</label>
                <input type="number" value={grantValidDays} onChange={(e) => setGrantValidDays(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs" />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input type="text" value={grantTitle} onChange={(e) => setGrantTitle(e.target.value)} placeholder="Campaign / Reward Title" className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs" />
              <input type="text" value={grantReason} onChange={(e) => setGrantReason(e.target.value)} placeholder="Reason / Audit note" className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs" />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--wp-bg)] px-3 py-2 text-xs">
              <span className="text-[var(--wp-muted)]">
                {selectedServerUser
                  ? `Player will receive ${MoneyFormatter.money(previewConvertedAmount, previewTargetCurrency)} in ${previewTargetCurrency}`
                  : `Converted credit will match player's registered currency automatically`}
              </span>
              <button
                type="submit"
                disabled={grantBusy || !canFinance}
                className="rounded-lg bg-[#EAB308] px-4 py-2 text-xs font-black text-[#2D1B06] disabled:opacity-50"
              >
                {grantBusy ? 'SENDING…' : grantType === 'freebet' ? 'SEND FREE BET VOUCHER' : 'CREDIT BONUS CASH'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== TAB 2.5: ALL USERS' BETSLIPS ==================== */}
      {activeTab === 'betslips' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              { k: 'Total Betslips', v: String(betsSummary?.totalBets ?? adminBets.length) },
              { k: 'Pending / Open', v: String(betsSummary?.pendingCount ?? 0) },
              {
                k: 'Won / Lost / Void',
                v: `${betsSummary?.wonCount ?? 0} / ${betsSummary?.lostCount ?? 0} / ${betsSummary?.voidCount ?? 0}`,
              },
              {
                k: 'Pending Liability',
                v: MoneyFormatter.money(betsSummary?.pendingLiabilityUsd ?? 0, 'USD'),
              },
            ].map((card) => (
              <div
                key={card.k}
                className="wp-card rounded-2xl p-4"
              >
                <div className="text-[11px] font-semibold text-[var(--wp-muted)]">{card.k}</div>
                <div className="wp-tabular mt-0.5 text-base font-black text-[var(--wp-text)]">{card.v}</div>
              </div>
            ))}
          </div>

          <section className="wp-card space-y-3 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-black">
                  <Receipt className="h-4 w-4 text-[var(--wp-gold)]" />
                  All Users&apos; Betslips ({filteredAdminBets.length})
                </h2>
                <p className="text-[11px] text-[var(--wp-muted)]">
                  Staked: {MoneyFormatter.money(betsSummary?.totalStakedUsd ?? 0, 'USD')} · Paid out:{' '}
                  {MoneyFormatter.money(betsSummary?.totalPaidOutUsd ?? 0, 'USD')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAdminServerData()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-xs font-bold hover:border-[var(--wp-gold)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--wp-muted)]" />
                <input
                  type="text"
                  value={betsSearch}
                  onChange={(e) => setBetsSearch(e.target.value)}
                  placeholder="Search user phone, bet code, team, sport, or market…"
                  className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] pl-8 pr-3 text-xs focus:border-[var(--wp-primary)] focus:outline-none"
                />
              </div>
              <div className="no-scrollbar flex gap-1 overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: 'Pending' },
                    { id: 'won', label: 'Won' },
                    { id: 'lost', label: 'Lost' },
                    { id: 'void', label: 'Void' },
                    { id: 'cashed_out', label: 'Cashed Out' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setBetsStatusFilter(st.id)}
                    className={`h-9 shrink-0 rounded-lg px-3 text-xs font-bold transition ${
                      betsStatusFilter === st.id
                        ? 'bg-[var(--wp-gold)] text-[#2D1B06]'
                        : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredAdminBets.length === 0 ? (
              <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-6 text-center text-xs text-[var(--wp-muted)]">
                No user betslips match this filter yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredAdminBets.map((bet) => {
                  const isOpen = expandedBetIds[bet.id] ?? true;
                  const statusTone =
                    bet.status === 'won' || bet.status === 'cashed_out'
                      ? 'bg-[#16A34A]/15 text-[var(--wp-success-text)]'
                      : bet.status === 'lost'
                        ? 'bg-[#EF4444]/15 text-[var(--wp-error-text)]'
                        : bet.status === 'void'
                          ? 'bg-sky-500/15 text-sky-400'
                          : 'bg-[#EAB308]/15 text-[var(--wp-gold-text)]';
                  const legs = Array.isArray(bet.legs) ? bet.legs : [];

                  return (
                    <div
                      key={`${bet.userId}-${bet.id}`}
                      className="overflow-hidden rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-black text-[var(--wp-text)]">
                              #{bet.betCode || bet.id}
                            </span>
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase ${statusTone}`}>
                              {bet.status.replace('_', ' ')}
                            </span>
                            <span className="rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--wp-muted)]">
                              {bet.betMode}
                              {bet.betMode === 'system' && bet.systemK ? ` ${bet.systemK}/${legs.length}` : ''}
                            </span>
                            {bet.freeBetAmount > 0 && (
                              <span className="rounded bg-[#EAB308]/15 px-1.5 py-0.5 text-[10px] font-black text-[var(--wp-gold-text)]">
                                FREE BET
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--wp-muted)]">
                            <span className="font-bold text-[var(--wp-text)]">{bet.userPhone || bet.holderLabel || bet.userId}</span>
                            <span>· {bet.userCountry}</span>
                            <span>· {TimeFormatter.statementDate(bet.placedAt)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedUserId(bet.userId);
                                setUserDetailTab('bets');
                                setActiveTab('users');
                              }}
                              className="font-bold text-[var(--wp-success-text)] hover:underline"
                            >
                              Inspect User →
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 tabular-nums">
                          <div className="text-right text-[11px]">
                            <div className="text-[var(--wp-muted)]">
                              Stake: <strong className="text-[var(--wp-text)]">{MoneyFormatter.money(bet.stake, bet.userCurrency)}</strong> · @
                              <strong className="font-mono text-[var(--wp-gold-text)]">{bet.totalOdds.toFixed(2)}</strong>
                            </div>
                            <div>
                              {bet.status === 'won' || bet.status === 'cashed_out' ? (
                                <span className="font-black text-[var(--wp-success-text)]">
                                  Paid: {MoneyFormatter.money(bet.payout || bet.cashedOutAmount || 0, bet.userCurrency)}
                                </span>
                              ) : (
                                <span className="text-[var(--wp-muted)]">
                                  Est. Payout: <strong className="text-[var(--wp-text)]">{MoneyFormatter.money(bet.finalPayout || bet.potentialPayout, bet.userCurrency)}</strong>
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExpandedBetIds((prev) => ({ ...prev, [bet.id]: !isOpen }))}
                            aria-label={isOpen ? 'Collapse betslip legs' : 'Expand betslip legs'}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                          >
                            {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      {isOpen && legs.length > 0 && (
                        <div className="divide-y divide-[var(--wp-border)]/70 border-t border-[var(--wp-border)] bg-[var(--wp-surface)]/50">
                          {legs.map((leg) => {
                            const matched = matchByIdMap.get(leg.matchId);
                            const sp = getSportDisplay(leg.sportName || matched?.league.sport.slug || matched?.league.sport.name);
                            const legTone =
                              leg.result === 'won'
                                ? 'text-[var(--wp-success-text)]'
                                : leg.result === 'lost'
                                  ? 'text-[var(--wp-error-text)]'
                                  : leg.result === 'void'
                                    ? 'text-sky-400'
                                    : 'text-[var(--wp-gold-text)]';
                            return (
                              <div
                                key={leg.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--wp-text)]">
                                      <span aria-hidden="true">{sp.icon}</span>
                                      <span>{sp.shortLabel}</span>
                                    </span>
                                    <span className="font-bold text-[var(--wp-text)]">{leg.matchLabel}</span>
                                  </div>
                                  <div className="text-[11px] text-[var(--wp-muted)]">
                                    {leg.marketName}: <strong className="text-[var(--wp-text)]">{leg.selectionLabel}</strong>
                                    {leg.kickoff ? ` · ${TimeFormatter.statementDate(leg.kickoff)}` : ''}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                                  <span className="font-extrabold text-[var(--wp-gold-text)]">
                                    @{Number(leg.price || 0).toFixed(2)}
                                  </span>
                                  <span className={`font-sans text-[10px] font-black uppercase ${legTone}`}>
                                    {leg.result}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 3: MATCHES, ODDS & FEEDS (#5, #8) ==================== */}
      {activeTab === 'matches' && (
        <div className="space-y-4">
          {/* Live Feeds Health Monitor */}
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-black">
                  <Activity className="h-4 w-4 text-[#22C55E]" />
                  Live Sports Feeds Monitor
                </h2>
                <p className="text-[11px] text-[var(--wp-muted)]">
                  Bundle Cache Age: {feedCacheAge != null ? `${feedCacheAge}s / 20s` : 'Cold'}
                </p>
              </div>
              <button
                type="button"
                disabled={feedRefreshing || !canTrader}
                onClick={() => void handleForceRefreshFeeds()}
                className="wp-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${feedRefreshing ? 'animate-spin' : ''}`} />
                {feedRefreshing ? 'Refreshing…' : 'Force Refresh All Feeds'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {feedsHealth.map((f) => (
                <div key={f.name} className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-black">{f.label}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                        f.status === 'ok'
                          ? 'bg-[#16A34A]/20 text-[#22C55E]'
                          : f.status === 'error'
                            ? 'bg-[#EF4444]/20 text-[#EF4444]'
                            : 'bg-white/10 text-[var(--wp-muted)]'
                      }`}
                    >
                      {f.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--wp-muted)]">
                    Items: <strong className="text-[var(--wp-text)]">{f.itemCount}</strong> · Latency:{' '}
                    {f.latencyMs != null ? `${f.latencyMs}ms` : '-'}
                  </div>
                  {f.lastError && <div className="truncate text-[10px] text-[#EF4444]">{f.lastError}</div>}
                </div>
              ))}
            </div>
          </div>

          {/* Full-width League Margin, Market Freeze & Instant Limit */}
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <h3 className="flex items-center gap-1.5 text-sm font-black">
              <Sliders className="h-4 w-4 text-[#EAB308]" />
              League Margin, Market Freeze & Instant Limit
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex gap-2">
                <select
                  value={marginLeagueId}
                  onChange={(e) => setMarginLeagueId(e.target.value)}
                  className="flex-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs"
                >
                  {leagues.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
                <input
                  type="number"
                  value={marginValue}
                  onChange={(e) => setMarginValue(e.target.value)}
                  className="w-20 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2 py-2 text-xs font-bold"
                />
                <button
                  type="button"
                  disabled={!canTrader}
                  onClick={() =>
                    void saveControls(
                      {
                        ...controls,
                        leagueMarginsPct: {
                          ...controls.leagueMarginsPct,
                          [marginLeagueId]: Math.max(0, Math.min(20, Number(marginValue) || 5)),
                        },
                      },
                      'League margin updated'
                    )
                  }
                  className="wp-btn-primary rounded-lg px-3 py-2 text-xs disabled:opacity-45"
                >
                  Set %
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={instantLimitTzsDraft}
                  onChange={(e) => setInstantLimitTzsDraft(e.target.value)}
                  className="flex-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-bold"
                  placeholder="Instant Payout Limit (TZS)"
                />
                <button
                  type="button"
                  disabled={!canFinance}
                  onClick={() =>
                    void saveControls(
                      { ...controls, instantWithdrawLimitTzs: Math.max(0, Number(instantLimitTzsDraft) || 50_000) },
                      'Instant payout limit updated'
                    )
                  }
                  className="rounded-lg bg-[#EAB308] px-3 py-1.5 text-xs font-black text-[#2D1B06] disabled:opacity-45"
                >
                  Save Limit (TZS)
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--wp-muted)]">Global Market Freeze</div>
              <div className="flex flex-wrap gap-1.5">
                {GLOBAL_MARKET_CODES.map((code) => {
                  const isFrozen = controls.frozenMarkets.includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      disabled={!canTrader}
                      onClick={() => toggleGlobalMarketFreeze(code)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-black ${
                        isFrozen
                          ? 'bg-[#EF4444] text-white'
                          : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                      }`}
                    >
                      {isFrozen ? `Frozen: ${code}` : code}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Full Custom Match Manager (Sport, League, Country, Date, KO/2H/FT times, HT/FT scores, Goal Scorers) */}
          <AdminMatchManager
            leagues={leagues}
            canEdit={canTrader}
            authHeaders={authHeaders}
            onMatchesChanged={async () => {
              await retryFeed();
              refreshAll();
            }}
            showToast={showToast}
          />

          {/* Match Settlement, Void & Manual 1X2 Odds Override */}
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black">Match Controls: Exact Score Settle, Void & 1X2 Odds Override</h3>
              <input
                type="text"
                value={matchSearch}
                onChange={(e) => setMatchSearch(e.target.value)}
                placeholder="Filter matches / teams…"
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-1.5 text-xs"
              />
            </div>

            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              {filteredMatches.map((m) => {
                const frozen = (controls.frozenMatchIds ?? []).includes(m.id);
                const existingOv = controls.oddsOverrides?.[m.id];
                const mk1x2 = m.markets.find((mk) => {
                  const c = mk.code.toUpperCase();
                  return c === '1X2' || c === 'ML' || c === 'MONEYLINE';
                });
                const odd1Curr = mk1x2?.odds.find((o) => o.label === '1')?.price ?? '';
                const oddXCurr = mk1x2?.odds.find((o) => o.label === 'X')?.price ?? '';
                const odd2Curr = mk1x2?.odds.find((o) => o.label === '2')?.price ?? '';
                const sd = scoreDrafts[m.id] ?? { home: String(m.homeScore), away: String(m.awayScore) };
                const od = oddsDrafts[m.id] ?? {
                  odd1: existingOv?.odd1 ? String(existingOv.odd1) : String(odd1Curr),
                  oddX: existingOv?.oddX ? String(existingOv.oddX) : String(oddXCurr),
                  odd2: existingOv?.odd2 ? String(existingOv.odd2) : String(odd2Curr),
                };

                return (
                  <div key={m.id} className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="mr-1.5 inline-flex items-center gap-0.5 rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--wp-text)]">
                          <span aria-hidden="true">{getSportDisplay(m.league.sport.slug || m.league.sport.name).icon}</span>
                          <span>{getSportDisplay(m.league.sport.slug || m.league.sport.name).shortLabel}</span>
                        </span>
                        <span className="font-black">
                          {m.home.name} vs {m.away.name}
                        </span>{' '}
                        <span className="text-[11px] text-[var(--wp-muted)]">
                          · {m.league.name} · {m.status.toUpperCase()} ({m.homeScore}-{m.awayScore})
                        </span>
                        {existingOv && (
                          <span className="ml-2 rounded bg-[#EAB308]/20 px-1.5 py-0.5 text-[9px] font-black text-[#EAB308]">
                            OVERRIDE ACTIVE
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canTrader}
                          onClick={() => toggleMatchFreeze(m.id)}
                          className={`rounded px-2.5 py-1 font-bold ${
                            frozen ? 'bg-[#F59E0B] text-black' : 'border border-[var(--wp-border)] bg-[var(--wp-surface)]'
                          }`}
                        >
                          {frozen ? 'Unfreeze' : 'Freeze'}
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={sd.home}
                          onChange={(e) => setScoreDrafts((p) => ({ ...p, [m.id]: { ...sd, home: e.target.value } }))}
                          className="w-12 rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-1.5 py-1 text-center font-black"
                          title="Home Score"
                        />
                        <span>-</span>
                        <input
                          type="number"
                          min={0}
                          value={sd.away}
                          onChange={(e) => setScoreDrafts((p) => ({ ...p, [m.id]: { ...sd, away: e.target.value } }))}
                          className="w-12 rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-1.5 py-1 text-center font-black"
                          title="Away Score"
                        />
                        <button
                          type="button"
                          disabled={!canTrader}
                          onClick={() => void handleSettleOrVoidMatch(m, false)}
                          className="wp-btn-primary rounded px-2.5 py-1 disabled:opacity-45"
                        >
                          Settle Score
                        </button>
                        <button
                          type="button"
                          disabled={!canTrader}
                          onClick={() => void handleSettleOrVoidMatch(m, true)}
                          className="rounded bg-[#EF4444] px-2.5 py-1 font-bold text-white disabled:opacity-45"
                        >
                          Void
                        </button>
                      </div>
                    </div>

                    {/* Manual 1X2 Override Row */}
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--wp-border)] pt-2">
                      <span className="text-[11px] font-bold text-[var(--wp-muted)]">Manual 1X2 Odds:</span>
                      <label className="flex items-center gap-1">
                        <span className="text-[10px]">1:</span>
                        <input
                          type="number"
                          step="0.01"
                          value={od.odd1}
                          onChange={(e) => setOddsDrafts((p) => ({ ...p, [m.id]: { ...od, odd1: e.target.value } }))}
                          className="w-16 rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-1.5 py-1 text-xs font-bold"
                        />
                      </label>
                      <label className="flex items-center gap-1">
                        <span className="text-[10px]">X:</span>
                        <input
                          type="number"
                          step="0.01"
                          value={od.oddX}
                          onChange={(e) => setOddsDrafts((p) => ({ ...p, [m.id]: { ...od, oddX: e.target.value } }))}
                          className="w-16 rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-1.5 py-1 text-xs font-bold"
                        />
                      </label>
                      <label className="flex items-center gap-1">
                        <span className="text-[10px]">2:</span>
                        <input
                          type="number"
                          step="0.01"
                          value={od.odd2}
                          onChange={(e) => setOddsDrafts((p) => ({ ...p, [m.id]: { ...od, odd2: e.target.value } }))}
                          className="w-16 rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-1.5 py-1 text-xs font-bold"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={!canTrader}
                        onClick={() => void handleSaveOddsOverride(m.id, false)}
                        className="rounded bg-[#EAB308] px-2.5 py-1 text-[11px] font-black text-[#2D1B06] disabled:opacity-45"
                      >
                        Save Odds
                      </button>
                      {existingOv && (
                        <button
                          type="button"
                          disabled={!canTrader}
                          onClick={() => void handleSaveOddsOverride(m.id, true)}
                          className="rounded border border-[var(--wp-border)] px-2 py-1 text-[11px] font-bold text-[var(--wp-muted)]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Official Settlement Audit Log */}
          {insights && (insights.recentAudit ?? []).length > 0 && (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2">
              <h3 className="flex items-center gap-1.5 text-sm font-black">
                <CheckCircle2 className="h-4 w-4 text-[#22C55E]" />
                Official Settlement Audit Log
              </h3>
              <div className="divide-y divide-[var(--wp-border)] text-xs">
                {(insights.recentAudit ?? []).slice(0, 12).map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2">
                    <div>
                      <span className="font-bold">{a.matchLabel}</span>{' '}
                      <span className="text-[var(--wp-gold)] font-black">({a.score})</span>
                    </div>
                    <span className="text-[11px] text-[var(--wp-muted)]">
                      {a.source.toUpperCase()} · {a.betsSettled} bets · {TimeFormatter.statementDate(a.settledAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 4: PROMOS & JACKPOT (#9, #10) ==================== */}
      {activeTab === 'promos' && (
        <div className="space-y-4">
          {/* Promo Code & Campaign Builder */}
          <form onSubmit={handleSavePromo} className="rounded-xl border border-[#EAB308]/40 bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-black">
                <Gift className="h-4 w-4 text-[#EAB308]" />
                {promoEditId ? `Edit Promo Campaign (${promoCode})` : 'Create / Update Promo Code Campaign'}
              </h2>
              {promoEditId && (
                <button
                  type="button"
                  onClick={() => {
                    setPromoEditId('');
                    setPromoCode('');
                    setPromoTitle('');
                    setPromoDesc('');
                  }}
                  className="text-xs font-bold text-[var(--wp-muted)] underline"
                >
                  New Promo
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="Code e.g. KARIBU100"
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-black"
              />
              <input
                type="text"
                value={promoTitle}
                onChange={(e) => setPromoTitle(e.target.value)}
                placeholder="Campaign Title"
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold"
              />
              <input
                type="text"
                value={promoDesc}
                onChange={(e) => setPromoDesc(e.target.value)}
                placeholder="Description"
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[10px] font-bold text-[var(--wp-muted)]">Match %</label>
                <input type="number" value={promoMatchPct} onChange={(e) => setPromoMatchPct(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-bold" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-[var(--wp-muted)]">Max Bonus (TZS)</label>
                <input type="number" value={promoMaxBonus} onChange={(e) => setPromoMaxBonus(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-bold" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-[var(--wp-muted)]">Min Deposit (TZS)</label>
                <input type="number" value={promoMinDeposit} onChange={(e) => setPromoMinDeposit(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-bold" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-[var(--wp-muted)]">Rollover (x)</label>
                <input type="number" value={promoRollover} onChange={(e) => setPromoRollover(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-bold" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-[var(--wp-muted)]">Min Legs</label>
                <input type="number" value={promoMinLegs} onChange={(e) => setPromoMinLegs(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-[var(--wp-muted)]">Min Odds</label>
                <input type="number" step="0.05" value={promoMinOdds} onChange={(e) => setPromoMinOdds(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-[var(--wp-muted)]">Valid Days</label>
                <input type="number" value={promoValidDays} onChange={(e) => setPromoValidDays(e.target.value)} className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-[var(--wp-muted)]">Max Uses (optional)</label>
                <input type="number" value={promoMaxRedemptions} onChange={(e) => setPromoMaxRedemptions(e.target.value)} placeholder="Unlimited" className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs" />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
                <input type="checkbox" checked={promoActive} onChange={(e) => setPromoActive(e.target.checked)} />
                Active for player deposits
              </label>
              <button
                type="submit"
                disabled={promoBusy || !canFinance}
                className="rounded-lg bg-[#EAB308] px-4 py-2 text-xs font-black text-[#2D1B06] disabled:opacity-45"
              >
                {promoBusy ? 'Saving…' : 'Save Promo Campaign'}
              </button>
            </div>
          </form>

          {/* Active & Archived Promo Campaigns + Promo ROI */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
              <h3 className="text-sm font-black">Server Promo Campaigns ({promosList.length})</h3>
              {promosList.map((p) => (
                <div key={p.id} className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-[#EAB308]">
                      {p.code} · {p.matchPct}%
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!canFinance}
                        onClick={() => void handleTogglePromoActive(p)}
                        className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                          p.active === false ? 'bg-[#EF4444]/20 text-[#EF4444]' : 'bg-[#16A34A]/20 text-[#22C55E]'
                        }`}
                      >
                        {p.active === false ? 'Paused' : 'Active'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPromoEditId(p.id);
                          setPromoCode(p.code);
                          setPromoTitle(p.title);
                          setPromoDesc(p.description || '');
                          setPromoMatchPct(String(p.matchPct));
                          setPromoMaxBonus(String(p.maxBonus));
                          setPromoMinDeposit(String(p.minDeposit));
                          setPromoRollover(String(p.rolloverMultiple));
                          setPromoMinLegs(String(p.minLegs));
                          setPromoMinOdds(String(p.minOdds));
                          setPromoValidDays(String(p.validDays));
                          setPromoMaxRedemptions(p.maxRedemptions != null ? String(p.maxRedemptions) : '');
                          setPromoActive(p.active !== false);
                        }}
                        className="rounded border border-[var(--wp-border)] px-2 py-0.5 text-[10px] font-bold"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={!canFinance}
                        onClick={() => void handleDeletePromo(p.id)}
                        className="rounded bg-[#EF4444]/15 p-1 text-[#EF4444]"
                        title="Delete promo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="font-bold">{p.title}</div>
                  <div className="text-[11px] text-[var(--wp-muted)]">
                    Max TZS {MoneyFormatter.intComma(p.maxBonus)} · Rollover {p.rolloverMultiple}x · Uses: {p.redemptionsCount ?? 0}
                    {p.maxRedemptions ? `/${p.maxRedemptions}` : ''}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2">
              <h3 className="text-sm font-black">Promo Code ROI Analytics (USD)</h3>
              {!insights || (insights.promoRoi ?? []).length === 0 ? (
                <p className="text-xs text-[var(--wp-muted)]">No promo codes redeemed yet.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {(insights.promoRoi ?? []).map((p) => (
                    <div key={p.code} className="flex items-center justify-between rounded bg-[var(--wp-bg)] px-2.5 py-1.5">
                      <span className="font-black text-[#EAB308]">{p.code}</span>
                      <span>
                        {p.redemptions} users · {MoneyFormatter.money(p.stakeVolumeUsd, 'USD')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Super Jackpot Pool Manager (#10) */}
          <div className="rounded-xl border border-emerald-500/35 bg-[var(--wp-surface)] p-4 space-y-4">
            <h2 className="flex items-center gap-1.5 text-sm font-black">
              <Trophy className="h-4 w-4 text-[#22C55E]" />
              Super Jackpot Pool Manager
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {jackpotConfigs.map((cfg) => {
                const ed = jackpotEdits[cfg.id] ?? {
                  titleSw: cfg.titleSw,
                  titleEn: cfg.titleEn,
                  prizeTzs: String(cfg.prizeTzs),
                  ticketPriceTzs: String(cfg.ticketPriceTzs),
                  status: cfg.status,
                };
                return (
                  <div key={cfg.id} className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-[#EAB308]">{cfg.id} ({cfg.matchCount} matches)</span>
                      <select
                        value={ed.status}
                        onChange={(e) =>
                          setJackpotEdits((p) => ({
                            ...p,
                            [cfg.id]: { ...ed, status: e.target.value as 'open' | 'locked' | 'settled' },
                          }))
                        }
                        className="rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 py-1 text-[11px] font-black"
                      >
                        <option value="open">OPEN</option>
                        <option value="locked">LOCKED</option>
                        <option value="settled">SETTLED</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      value={ed.titleEn}
                      onChange={(e) => setJackpotEdits((p) => ({ ...p, [cfg.id]: { ...ed, titleEn: e.target.value } }))}
                      placeholder="English Title"
                      className="w-full rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1.5 text-xs font-bold"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-[var(--wp-muted)]">Prize Pool (TZS)</label>
                        <input
                          type="number"
                          value={ed.prizeTzs}
                          onChange={(e) => setJackpotEdits((p) => ({ ...p, [cfg.id]: { ...ed, prizeTzs: e.target.value } }))}
                          className="w-full rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 py-1 text-xs font-black"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[var(--wp-muted)]">Ticket Price (TZS)</label>
                        <input
                          type="number"
                          value={ed.ticketPriceTzs}
                          onChange={(e) => setJackpotEdits((p) => ({ ...p, [cfg.id]: { ...ed, ticketPriceTzs: e.target.value } }))}
                          className="w-full rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 py-1 text-xs font-black"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!canTrader}
                      onClick={() => void handleSaveJackpotConfig(cfg.id)}
                      className="wp-btn-primary w-full rounded py-1.5 disabled:opacity-45"
                    >
                      Save Pool Config
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Grade & Settle Jackpot Matches */}
            {selectedJackpotPool && (
              <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-black">Enter Official Outcomes & Grade Pool</div>
                  <select
                    value={jackpotSettlePoolId}
                    onChange={(e) => {
                      setJackpotSettlePoolId(e.target.value);
                      setJackpotResultsDraft({});
                    }}
                    className="rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1 text-xs font-bold"
                  >
                    {jackpotPoolsWithMatches.map((p) => (
                      <option key={p.id} value={p.id}>{p.titleEn}</option>
                    ))}
                  </select>
                </div>

                {selectedJackpotPool.matches.length === 0 ? (
                  <div className="text-[var(--wp-muted)]">No live football fixtures loaded yet for this pool.</div>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-60 overflow-y-auto pr-1">
                    {selectedJackpotPool.matches.map((m, idx) => (
                      <div key={m.id} className="flex items-center justify-between gap-2 rounded bg-[var(--wp-surface)] px-2.5 py-1.5">
                        <span className="truncate font-bold">
                          #{idx + 1} {m.home.name} vs {m.away.name}
                        </span>
                        <div className="flex gap-1 shrink-0">
                          {(['1', 'X', '2'] as const).map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setJackpotResultsDraft((p) => ({ ...p, [m.id]: opt }))}
                              className={`h-6 w-7 rounded text-[11px] font-black ${
                                jackpotResultsDraft[m.id] === opt
                                  ? 'bg-[#EAB308] text-[#2D1B06]'
                                  : 'border border-[var(--wp-border)] bg-[var(--wp-bg)]'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[var(--wp-muted)]">
                    Outcomes entered: {Object.keys(jackpotResultsDraft).length} / {selectedJackpotPool.matches.length} · Entries:{' '}
                    {jackpotSubmissions.filter((s) => s.poolId === selectedJackpotPool.id).length}
                  </span>
                  <button
                    type="button"
                    disabled={!canTrader || Object.keys(jackpotResultsDraft).length === 0}
                    onClick={() => void handleSettleJackpotPool()}
                    className="rounded-lg bg-[#EAB308] px-4 py-1.5 font-black text-[#2D1B06] disabled:opacity-45"
                  >
                    Grade & Settle Jackpot
                  </button>
                </div>
              </div>
            )}

            {jackpotSubmissions.length > 0 && (
              <div className="space-y-1 text-xs">
                <div className="font-bold text-[var(--wp-muted)]">Recent Pool Tickets ({jackpotSubmissions.length})</div>
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {jackpotSubmissions.slice(0, 15).map((s) => (
                    <div key={s.id} className="flex items-center justify-between rounded bg-[var(--wp-bg)] px-2.5 py-1.5">
                      <span>
                        <strong>#{s.id}</strong> · {s.phoneMask} · {s.poolId}
                      </span>
                      <span className="font-bold">
                        {s.status ? s.status.toUpperCase() : 'PENDING'}
                        {s.correctCount != null ? ` (${s.correctCount}/${s.totalMatches})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 5: PLATFORM & MAINTENANCE (#16) ==================== */}
      {activeTab === 'platform' && (
        <div className="space-y-4">
          {/* Maintenance Mode + Country & Payment Controls */}
          <div className="rounded-xl border border-[#EF4444]/40 bg-[var(--wp-surface)] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-black">
                  <Wrench className="h-4 w-4 text-[#EAB308]" />
                  Platform Maintenance, Country & Payment Controls
                </h2>
                <p className="text-[11px] text-[var(--wp-muted)]">
                  Super Admin only — enforced across deposits, sportsbook bets, Jackpot & user routing.
                </p>
              </div>
              <button
                type="button"
                disabled={!superAdmin}
                onClick={() => setMaintDraft((v) => !v)}
                className={`rounded-lg px-3 py-1.5 text-xs font-black disabled:opacity-45 ${
                  maintDraft ? 'bg-[#EF4444] text-white' : 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                }`}
              >
                {maintDraft ? 'MAINTENANCE: ON' : 'SITE STATUS: ONLINE'}
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[var(--wp-muted)]">Maintenance Banner Message</label>
              <input
                type="text"
                disabled={!superAdmin}
                value={maintMsgDraft}
                onChange={(e) => setMaintMsgDraft(e.target.value)}
                placeholder="Platform is undergoing brief scheduled maintenance…"
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs"
              />
            </div>

            {/* Payment Method Toggles */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-[var(--wp-muted)]">Deposit Payment Methods</div>
              <div className="flex flex-wrap gap-2">
                {(['ussd', 'card'] as const).map((method) => {
                  const blocked = controls.disabledPaymentMethods.includes(method);
                  return (
                    <button
                      key={method}
                      type="button"
                      disabled={!superAdmin}
                      onClick={() => {
                        const next = blocked
                          ? controls.disabledPaymentMethods.filter((m) => m !== method)
                          : [...controls.disabledPaymentMethods, method];
                        void saveControls(
                          { ...controls, disabledPaymentMethods: next },
                          `${method.toUpperCase()} ${blocked ? 'Enabled' : 'Disabled'}`
                        );
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-black disabled:opacity-45 ${
                        blocked ? 'bg-[#EF4444]/20 text-[#EF4444]' : 'bg-[#16A34A]/20 text-[#22C55E]'
                      }`}
                    >
                      {method === 'ussd' ? 'Mobile Money (USSD Push)' : 'Mastercard / Visa'}: {blocked ? 'DISABLED' : 'ENABLED'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Disabled Countries Grid */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--wp-muted)]">
                <Globe className="h-3.5 w-3.5" />
                Country Access Controls (Click to Block / Unblock)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {COUNTRY_TOGGLE_CODES.map((code) => {
                  const blocked = controls.disabledCountries.includes(code);
                  const spec = getCountryByCode(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      disabled={!superAdmin}
                      onClick={() => {
                        const next = blocked
                          ? controls.disabledCountries.filter((c) => c !== code)
                          : [...controls.disabledCountries, code];
                        void saveControls(
                          { ...controls, disabledCountries: next },
                          `${spec.countryName} ${blocked ? 'Unblocked' : 'Blocked'}`
                        );
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold disabled:opacity-45 ${
                        blocked
                          ? 'border border-[#EF4444] bg-[#EF4444]/20 text-[#EF4444]'
                          : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-text)]'
                      }`}
                    >
                      {spec.flag} {code} {blocked ? 'BLOCKED' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FX Rates Override */}
            <div className="space-y-2 border-t border-[var(--wp-border)] pt-3">
              <div className="text-xs font-black">FX Rate Overrides (Units per 1 TZS — leave empty for default)</div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {FX_COMMON_CURRENCIES.map((cur) => (
                  <div key={cur} className="rounded-lg bg-[var(--wp-bg)] p-2 text-xs">
                    <div className="text-[10px] font-bold text-[var(--wp-muted)]">
                      {cur} (def {CurrencyConverter.rateFromTzs(cur)})
                    </div>
                    <input
                      type="number"
                      step="any"
                      disabled={!superAdmin}
                      value={fxDrafts[cur] || ''}
                      onChange={(e) => setFxDrafts((p) => ({ ...p, [cur]: e.target.value }))}
                      placeholder="Default"
                      className="mt-1 w-full rounded border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 py-1 text-xs font-bold"
                    />
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={!superAdmin}
              onClick={() => {
                const fxNext: Record<string, number> = {};
                for (const [k, v] of Object.entries(fxDrafts)) {
                  const n = Number(v);
                  if (v.trim() && Number.isFinite(n) && n > 0) fxNext[k] = n;
                }
                void saveControls(
                  {
                    ...controls,
                    maintenanceMode: maintDraft,
                    maintenanceMessage: maintMsgDraft.trim(),
                    fxRatesOverride: fxNext,
                  },
                  'Platform maintenance & FX configuration saved!'
                );
              }}
              className="w-full rounded-xl bg-[#EAB308] py-2.5 text-xs font-black text-[#2D1B06] disabled:opacity-45"
            >
              {superAdmin ? 'SAVE MAINTENANCE, MESSAGE & FX CONFIG' : 'SUPER ADMIN ROLE REQUIRED'}
            </button>
          </div>

          {/* Announcements & Local Site Banner */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
              <h3 className="flex items-center gap-1.5 text-sm font-black">
                <Megaphone className="h-4 w-4 text-[#EAB308]" />
                Broadcast Live SSE Announcement
              </h3>
              <input type="text" value={schedSw} onChange={(e) => setSchedSw(e.target.value)} placeholder="Swahili announcement…" className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs" />
              <input type="text" value={schedEn} onChange={(e) => setSchedEn(e.target.value)} placeholder="English announcement…" className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs" />
              <button
                type="button"
                disabled={!canSupport}
                onClick={() => void handlePublishScheduledAnnouncement()}
                className="w-full rounded-lg bg-[#EAB308] py-2 text-xs font-black text-[#2D1B06] disabled:opacity-45"
              >
                Broadcast Announcement
              </button>
            </div>

            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
              <h3 className="text-sm font-black">Local Site Banner Text</h3>
              <input
                type="text"
                value={announcementDraft}
                onChange={(e) => setAnnouncementDraft(e.target.value)}
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  localEngine.adminUpdateSiteSettings({ announcement: announcementDraft });
                  refreshAll();
                  showToast('Announcement updated');
                }}
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] py-2 text-xs font-bold"
              >
                Update Local Banner
              </button>
            </div>
          </div>

          {/* Support queue moved to dedicated Support Inbox section */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4">
            <div className="flex items-center gap-2.5">
              <MessageSquare className="h-4 w-4 text-[var(--wp-primary)]" />
              <div>
                <div className="text-sm font-bold text-[var(--wp-text)]">Support Inbox ({tickets.length})</div>
                <div className="text-xs text-[var(--wp-muted)]">
                  Manage player conversations in the dedicated split-pane Support Inbox.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('support')}
              className="wp-btn-primary rounded-lg px-4 py-2 text-xs whitespace-nowrap"
            >
              Open Support Inbox
            </button>
          </div>
        </div>
      )}
        </div>
      </div>
    </div>
  );
};
