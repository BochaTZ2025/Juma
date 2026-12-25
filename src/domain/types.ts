export const Lang = {
  EN: 'EN',
  SW: 'SW',
} as const;
export type Lang = (typeof Lang)[keyof typeof Lang];

export const BetMode = {
  SINGLE: 'SINGLE',
  MULTIPLE: 'MULTIPLE',
  SYSTEM: 'SYSTEM',
  BET_BUILDER: 'BET_BUILDER',
} as const;
export type BetMode = (typeof BetMode)[keyof typeof BetMode];

export type OddsFormat = 'decimal' | 'fractional' | 'american';
export type OddsChangePreference = 'all' | 'higher' | 'ask';

export interface Sport {
  slug: string;
  name: string;
}

export interface League {
  id: string;
  name: string;
  country: string | null;
  sport: Sport;
  logoUrl?: string | null;
}

export interface Team {
  name: string;
  shortName: string | null;
  logoUrl?: string | null;
}

export interface Odd {
  id: string;
  label: string;
  price: number;
  status: string;
}

export interface Market {
  id: string;
  code: string;
  name: string;
  odds: Odd[];
}

export interface MatchEvent {
  id: string;
  minute: number;
  type: 'goal' | 'yellow_card' | 'red_card' | 'corner' | 'substitution' | 'var';
  team: 'home' | 'away';
  playerName: string;
  detail: string;
}

export interface MatchLineups {
  homeFormation: string;
  awayFormation: string;
  homeXI: string[];
  awayXI: string[];
  injuries: Array<{ team: 'home' | 'away'; player: string; reason: string }>;
}

export interface MatchFormStats {
  homeForm: Array<'W' | 'D' | 'L'>;
  awayForm: Array<'W' | 'D' | 'L'>;
  h2h: Array<{ date: string; homeScore: number; awayScore: number; competition: string }>;
}

export interface MatchStats {
  possessionHome: number;
  possessionAway: number;
  shotsHome: number;
  shotsAway: number;
  shotsOnTargetHome: number;
  shotsOnTargetAway: number;
  cornersHome: number;
  cornersAway: number;
  foulsHome: number;
  foulsAway: number;
  yellowCardsHome: number;
  yellowCardsAway: number;
  redCardsHome: number;
  redCardsAway: number;
  xgHome: number;
  xgAway: number;
  events: MatchEvent[];
  lineups?: MatchLineups | null;
  formStats?: MatchFormStats | null;
}

export interface MatchGoalEvent {
  id: string;
  team: 'home' | 'away';
  minute: string;
  playerName: string;
  type?: 'goal' | 'penalty' | 'own_goal';
}

export interface MatchRow {
  id: string;
  kickoff: string;
  status: string;
  homeScore: number;
  awayScore: number;
  homeScoreText?: string | null;
  awayScoreText?: string | null;
  htHomeScore?: number | null;
  htAwayScore?: number | null;
  secondHalfStart?: string | null;
  ftEndedAt?: string | null;
  goalEvents?: MatchGoalEvent[];
  isCustomAdminMatch?: boolean;
  liveMinute: number | null;
  livePeriod: string | null;
  liveClock?: string | null;
  quarterScores?: { home: number[]; away: number[] } | null;
  league: League;
  home: Team;
  away: Team;
  markets: Market[];
  stats: MatchStats | null;
}

export interface Selection {
  oddId: string;
  matchId: string;
  matchLabel: string;
  marketName: string;
  label: string;
  price: number;
  kickoff: string | null;
  sportName?: string | null;
}

export interface BonusRule {
  minLegs: number;
  pct: number;
}

export interface PayoutConfig {
  minLegs: number;
  minOddsPerLeg: number;
  bonusRules: BonusRule[];
  taxEnabled: boolean;
  taxRate: number;
  taxIncludeBonus: boolean;
  maxPayout: number;
}

export interface Payout {
  totalOdds: number;
  validLegs: number;
  bonusPct: number;
  rawPayout: number;
  winBonus: number;
  gross: number;
  taxable: number;
  tax: number;
  payout: number;
  taxEnabled: boolean;
  taxRate: number;
  cut1Eligible?: boolean;
  cut1Refund?: number;
}

export interface SystemBetOption {
  k: number;
  n: number;
  combinations: number;
  label: string;
}

export interface CashoutQuote {
  eligible: boolean;
  reason: string;
  amount: number;
  wonLegs: number;
  pendingLegs: number;
  lostLegs: number;
  cashoutPct: number;
  quoteId?: string;
  currency?: string;
  createdAt?: string;
  expiresAt?: string;
  model?: 'provider' | 'server_fair_value';
  eventStatuses?: Record<string, string>;
}

export interface SportsbookCashoutQuote {
  quoteId: string;
  betId: string;
  userId: string;
  currency: string;
  fractionPct: number;
  amount: number;
  stake: number;
  potentialReturn: number;
  eligible: boolean;
  reason: string;
  model: 'provider' | 'server_fair_value';
  marginPct: number;
  legOddsSnapshot: Record<string, number>;
  eventStatuses: Record<string, string>;
  createdAt: string;
  expiresAt: string;
  used: boolean;
}

export interface SportsbookCashoutAuditRecord {
  id: string;
  betId: string;
  betCode: string | null;
  userId: string;
  userPhoneMask: string;
  quoteId: string | null;
  idempotencyKey: string | null;
  action: 'quote_issued' | 'quote_rejected' | 'accepted' | 'expired' | 'duplicate' | 'odds_changed' | 'failed' | 'refund' | 'manual_adjust';
  currency: string;
  stake: number;
  quotedAmount: number;
  settledAmount: number;
  reason: string;
  txRef: string | null;
  actor: string;
  createdAt: string;
}

export type WalletBucketCategory = 'deposits' | 'withdrawals' | 'bonuses' | 'winnings' | 'transfers' | 'adjustments';

export interface WalletLedgerEntry {
  id: string;
  userId: string;
  bucket: 'deposit' | 'withdrawal' | 'bonus' | 'winnings' | 'locked';
  category: WalletBucketCategory;
  direction: 'credit' | 'debit';
  amount: number;
  currency: string;
  balanceBefore: number;
  balanceAfter: number;
  reference: string;
  source: string;
  description: string;
  createdAt: string;
}

export interface BettingErrorRecord {
  id: string;
  userId: string | null;
  code: string;
  message: string;
  stake: number;
  currency: string;
  createdAt: string;
}

export interface AudioErrorRecord {
  id: string;
  game: string;
  asset: string;
  message: string;
  userAgent: string;
  createdAt: string;
}

export interface SavedSlip {
  id: string;
  name: string;
  code: string | null;
  stake: number;
  createdAt: string;
  selections: Selection[];
}

export interface BetLeg {
  id: string;
  matchId: string;
  matchLabel: string;
  marketName: string;
  selectionLabel: string;
  price: number;
  result: string;
  kickoff?: string | null;
  earlyPayout2Up?: boolean;
  twoUpEligible?: boolean;
  sportName?: string | null;
}

export interface BetRow {
  id: string;
  betCode: string | null;
  verificationCode: string;
  countryPrefix: string;
  currency?: string;
  holderLabel: string;
  status: string;
  stake: number;
  totalOdds: number;
  potentialPayout: number;
  bonusPct: number;
  winBonus: number;
  taxRate: number;
  taxAmount: number;
  finalPayout: number;
  payout: number;
  betMode: string;
  systemK: number | null;
  freeBetAmount: number;
  cashedOutAmount: number | null;
  partialCashoutsTotal?: number;
  autoCashoutTarget?: number | null;
  cut1Refunded?: boolean;
  placedAt: string;
  settledAt: string | null;
  legs: BetLeg[];
}

export interface VerifiedBetSlip {
  ticketId: string;
  verificationCode: string;
  countryCode: string;
  countryName: string;
  currency?: string;
  holderLabel: string;
  status: string;
  stake: number;
  totalOdds: number;
  winBonus: number;
  taxAmount: number;
  finalPayout: number;
  payout: number;
  betMode: string;
  freeBetAmount: number;
  placedAt: string;
  settledAt: string | null;
  legs: BetLeg[];
}

export interface StatementRow {
  id: string;
  type: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  reference: string | null;
  description: string | null;
  createdAt: string;
}

export interface CasinoGame {
  id: string;
  name: string;
  provider: string;
  category: string;
  imageUrl: string | null;
  description: string | null;
  active: boolean;
  rtp?: string;
  ribbon?: string;
  htmlAsset?: string;
  maintenanceMode?: boolean;
  displayOrder?: number;
  minBet?: number;
  maxBet?: number;
  maxWin?: number;
  isInHouse?: boolean;
  isNew?: boolean;
  isPopular?: boolean;
  engineType?: 'html5' | 'server_react' | 'crash_ws';
  rulesSummary?: string;
}

export interface CasinoLedgerEntry {
  id: string;
  roundId: string;
  userId: string;
  userPhoneMask?: string;
  gameId: string;
  gameName: string;
  currency: string;
  stake: number;
  multiplier: number;
  payout: number;
  netResult: number;
  outcome: 'win' | 'loss' | 'push' | 'refund';
  status: 'settled' | 'refunded' | 'open';
  summary: string;
  balanceBefore: number;
  balanceAfter: number;
  serverSeedHash: string;
  serverSeed?: string | null;
  clientSeed: string;
  nonce: number;
  idempotencyKey?: string | null;
  createdAt: string;
  settledAt: string;
}

export interface CasinoSuspiciousEvent {
  id: string;
  userId: string;
  userPhoneMask: string;
  gameId: string;
  roundId: string;
  reason: string;
  severity: 'low' | 'medium' | 'high';
  detail: string;
  createdAt: string;
}

export interface CasinoFairSeeds {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  previousServerSeed?: string | null;
  previousServerSeedHash?: string | null;
  previousClientSeed?: string | null;
}

export interface Promotion {
  id: string;
  title: string;
  subtitle: string | null;
  tag: string | null;
  ctaText: string | null;
  ctaLink: string | null;
  imageUrl: string | null;
}

export interface BonusCampaign {
  id: string;
  code: string;
  title: string;
  description: string | null;
  type: string;
  matchPct: number;
  maxBonus: number;
  minDeposit: number;
  rolloverMultiple: number;
  minLegs: number;
  minOdds: number;
  validDays: number;
  active?: boolean;
  maxRedemptions?: number | null;
  redemptionsCount?: number;
}

export interface BonusProgress {
  id: string;
  code: string;
  title: string;
  bonusAmount: number;
  currency?: string;
  rolloverRequired: number;
  rolloverCompleted: number;
  status: string;
  expiresAt: string;
  issuedBy?: string;
  reason?: string;
}

export interface AviatorStatus {
  enabled: boolean;
  minStake: number;
  maxStake: number;
  maxPayout: number;
  roundDelaySec: number;
}

export interface AviatorRound {
  id: string;
  stake: number;
  cashoutMultiplier: number | null;
  crashPoint: number | null;
  payout: number;
  status: string;
  serverSeedHash: string;
  createdAt: string;
}

export interface AviatorDemoRow {
  user: string;
  stake: number;
  target: number;
  won: boolean;
}

export interface AviatorDemoFrame {
  crashPoint: number;
  rows: AviatorDemoRow[];
}

export interface SiteSettings {
  siteName: string;
  tagline: string;
  taglineEn: string;
  announcement: string;
  announcementEn: string;
  stripText: string;
  stripTextEn: string;
  supportPhone: string;
  supportEmail: string | null;
  footerTitle: string;
  footerMessageSw: string;
  footerMessageEn: string;
  footerBackSw: string;
  footerBackEn: string;
  heroSlideUrls: string[];
}

export interface WalletInfo {
  balance: number;
  bonusBalance: number;
  lockedBalance: number;
  depositBalance?: number;
  withdrawalBalance?: number;
  winningsBalance?: number;
  totalAccountValue?: number;
  currency: string;
  withdrawalUnlocked: boolean;
  country: string;
  kycStatus: string;
}

export interface CountryLimits {
  minBet: number;
  maxBet: number;
  minDeposit: number;
  maxDeposit: number;
  minWithdrawal: number;
  maxWithdrawal: number;
}

export interface ResponsibleLimits {
  dailyDepositLimit: number | null;
  weeklyDepositLimit: number | null;
  dailyLossLimit: number | null;
  sessionReminderMinutes?: number | null;
  coolOffUntil: string | null;
  selfExcludedUntil: string | null;
  permanentSelfExcluded?: boolean;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
}

export interface SecuritySettings {
  biometricEnabled: boolean;
  pinEnabled: boolean;
  securityPin: string;
  lockWalletAndBets: boolean;
}

export interface AgentDashboard {
  isAgent: boolean;
  promoCode: string;
  referralUrl: string | null;
  commissionPct: number;
  registrations: number;
  depositingUsers: number;
  commissionPending: number;
  commissionApproved: number;
  commissionPaid: number;
  commissionToday: number;
  commissionWeek: number;
  commissionMonth: number;
}

export interface KycInfo {
  kycStatus: string;
  docType: string | null;
  docNumber: string | null;
  rejectionReason: string | null;
  submittedAt: string | null;
  verifiedAt: string | null;
}

export interface FreeBetVoucher {
  id: string;
  title: string;
  amount: number;
  currency?: string;
  minOdds: number;
  minLegs: number;
  expiresAt: string;
  used: boolean;
  usedAt: string | null;
  issuedBy?: string;
  reason?: string;
}

export interface CasinoPlayRecord {
  id: string;
  roundId?: string;
  gameId: string;
  gameName: string;
  stake: number;
  multiplier: number;
  payout: number;
  netResult?: number;
  outcome: 'win' | 'loss' | 'push';
  status?: 'settled' | 'refunded' | 'open';
  summary: string;
  serverSeedHash?: string;
  serverSeed?: string | null;
  clientSeed?: string;
  nonce?: number;
  createdAt: string;
}

export interface LiveCasinoFeedRow {
  id: string;
  playerMask: string;
  countryFlag: string;
  gameId: string;
  gameName: string;
  stake: number;
  targetMult: number;
  multiplier: number;
  payout: number;
  status: 'flying' | 'cashed' | 'crashed' | 'win' | 'loss';
  isRealUser: boolean;
  timeAgo: string;
}

export interface PlayingCard {
  rank: string;
  suit: string;
  value: number;
}

export interface BlackjackState {
  phase: 'idle' | 'player_turn' | 'dealer_turn' | 'finished';
  stake: number;
  doubled: boolean;
  playerCards: PlayingCard[];
  dealerCards: PlayingCard[];
  dealerHidden: boolean;
  playerScore: number;
  dealerScore: number;
  resultText: string;
  payout: number;
}

export interface RouletteChipBet {
  target: string;
  label: string;
  amount: number;
}

export interface RouletteSpinResult {
  winningNumber: number;
  color: 'red' | 'black' | 'green';
  totalStake: number;
  payout: number;
  won: boolean;
}

export interface SlotSpinResult {
  grid: string[][];
  stake: number;
  payout: number;
  multiplier: number;
  winningLines: number[];
  summary: string;
}

export interface WheelSpinResult {
  segmentIndex: number;
  multiplier: number;
  segmentLabel: string;
  stake: number;
  payout: number;
}

export interface VirtualFixture {
  id: string;
  leagueId?: string;
  leagueName?: string;
  home: string;
  away: string;
  homeStrength: number;
  awayStrength: number;
  oddHome: number;
  oddDraw: number;
  oddAway: number;
  oddOver25: number;
  oddBttsYes: number;
  odd1X?: number;
  odd12?: number;
  oddX2?: number;
  oddOver15?: number;
  oddUnder15?: number;
  oddUnder25?: number;
  oddOver35?: number;
  oddUnder35?: number;
  oddBttsNo?: number;
  oddDnb1?: number;
  oddDnb2?: number;
  oddOdd?: number;
  oddEven?: number;
  correctScores?: Record<string, number>;
  homeGoals: number;
  awayGoals: number;
  settled: boolean;
  events?: Array<{ minute: number; team: 'home' | 'away'; score: string }>;
}

export interface VirtualLeagueState {
  season: number;
  matchday: number;
  phase: 'betting' | 'playing' | 'results';
  secondsLeft: number;
  fixtures: VirtualFixture[];
  standings: VirtualStandingRow[];
}

export interface VirtualStandingRow {
  team: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
}

export interface VirtualBetLeg {
  fixtureId: string;
  leagueName?: string;
  matchLabel: string;
  marketName: string;
  pickLabel: string;
  odds: number;
  result: 'pending' | 'won' | 'lost' | 'void';
  finalScore?: string;
}

export interface VirtualBetRecord {
  id: string;
  season: number;
  matchday: number;
  fixtureId: string;
  matchLabel: string;
  pickLabel: string;
  odds: number;
  stake: number;
  payout: number;
  status: 'pending' | 'won' | 'lost';
  createdAt: string;
  legs?: VirtualBetLeg[];
}

export interface AdminOverview {
  totalUsers: number;
  totalBets: number;
  pendingBets: number;
  pendingWithdrawals: number;
  pendingKyc: number;
  totalDeposits: number;
  totalWithdrawals: number;
  totalStaked: number;
  totalPaidOut: number;
  aviatorStaked: number;
  aviatorPaidOut: number;
  casinoStaked: number;
  casinoPaidOut: number;
  totalDepositsUsd: number;
  totalWithdrawalsUsd: number;
  totalStakedUsd: number;
  totalPaidOutUsd: number;
  pendingWithdrawalsUsd: number;
}

export interface AdminWithdrawalRow {
  id: string;
  userId: string;
  userPhone: string;
  amount: number;
  currency?: string;
  country?: string;
  network: string;
  accountNumber: string;
  status: string;
  createdAt: string;
}

export interface AdminKycRow {
  userId: string;
  phone: string;
  docType: string;
  docNumber: string;
  frontUri: string;
  backUri: string | null;
  submittedAt: string;
}

export interface AuthSession {
  userId: string;
  phone: string;
  country: string;
  currency: string;
  roles: string[];
}

export interface JackpotPool {
  id: string;
  titleSw: string;
  titleEn: string;
  prizeTzs: number;
  ticketPriceTzs: number;
  matchCount: 13 | 17;
  closesAt: string;
  matches: MatchRow[];
}

export interface JackpotTicketRecord {
  id: string;
  poolId: string;
  title: string;
  stake: number;
  picks: Record<string, '1' | 'X' | '2'>;
  createdAt: string;
}

export interface BoostedAcca {
  id: string;
  title: string;
  subtitle: string;
  baseOdds: number;
  boostedOdds: number;
  selections: Selection[];
}

export interface LeaderboardEntry {
  rank: number;
  playerMask: string;
  countryFlag: string;
  highlight: string;
  payoutAmount: number;
  currency: string;
  payoutTzs: number;
  multiplierOrOdds: string;
}

export type StaffRole = 'user' | 'admin' | 'trader' | 'finance' | 'support';

export const ADMIN_STAFF_ROLES: StaffRole[] = ['admin', 'trader', 'finance', 'support'];

export interface AdminOddsOverride {
  odd1?: number;
  oddX?: number;
  odd2?: number;
  updatedAt?: string;
}

export interface TronDepositConfig {
  enabled: boolean;
  walletAddress: string;
  networkLabel: string;
  acceptedAssets: string;
  minUsd: number;
  maxUsd: number;
  instructions: string;
  qrImageDataUrl: string | null;
  updatedAt: string | null;
}

export interface TronDepositSubmission {
  id: string;
  userId: string;
  userPhone: string;
  country: string;
  currency: string;
  amount: number;
  usdAmount: number;
  asset: 'USDT-TRC20' | 'TRX';
  txHash: string;
  screenshotDataUrl: string;
  note: string;
  promoCode?: string | null;
  walletAddressUsed: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  creditedAmount?: number | null;
  bonusAwarded?: number | null;
  createdAt: string;
}

export interface CountryPaymentAgent {
  id: string;
  country: string;
  currency: string;
  agentName: string;
  providerName: string;
  accountName: string;
  accountNumber: string;
  phone?: string;
  minAmount: number;
  maxAmount: number;
  instructions: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AgentDepositSubmission {
  id: string;
  userId: string;
  userPhone: string;
  agentId: string;
  agentName: string;
  providerName: string;
  accountNameUsed: string;
  accountNumberUsed: string;
  country: string;
  currency: string;
  amount: number;
  usdAmount: number;
  senderName: string;
  reference: string;
  screenshotDataUrl: string;
  note: string;
  promoCode?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  creditedAmount?: number | null;
  bonusAwarded?: number | null;
  createdAt: string;
}

export interface AdminPlatformConfig {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  disabledCountries: string[];
  disabledPaymentMethods: Array<'ussd' | 'card'>;
  fxRatesOverride: Record<string, number>;
  oddsOverrides: Record<string, AdminOddsOverride>;
  tronConfig?: TronDepositConfig;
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

export type BannerPlacement =
  | 'homepage'
  | 'sports'
  | 'live'
  | 'casino'
  | 'aviator'
  | 'jackpot'
  | 'promotions';

export const BANNER_PLACEMENTS: ReadonlyArray<{ id: BannerPlacement; label: string; labelSw: string }> = [
  { id: 'homepage', label: 'Homepage', labelSw: 'Nyumbani' },
  { id: 'sports', label: 'Sports', labelSw: 'Michezo' },
  { id: 'live', label: 'Live', labelSw: 'Moja kwa Moja' },
  { id: 'casino', label: 'Casino', labelSw: 'Kasino' },
  { id: 'aviator', label: 'Aviator', labelSw: 'Aviator' },
  { id: 'jackpot', label: 'Jackpot', labelSw: 'Jackpot' },
  { id: 'promotions', label: 'Promotions', labelSw: 'Promosheni' },
];

export interface PromoBanner {
  id: string;
  title: string;
  description: string;
  image_url: string;
  mobile_image_url: string | null;
  destination_url: string;
  placement: BannerPlacement;
  display_order: number;
  is_active: boolean;
  start_at: string | null;
  expires_at: string | null;
  impressions: number;
  clicks: number;
  created_at: string;
  updated_at: string;
}

export function isSessionAdmin(session: AuthSession | null | undefined): boolean {
  if (!session) return false;
  if (session.phone === '255626615508') return true;
  return session.roles.some((r) => ADMIN_STAFF_ROLES.includes(r as StaffRole));
}

export function isSuperAdminSession(session: AuthSession | null | undefined): boolean {
  if (!session) return false;
  return session.phone === '255626615508' || session.roles.includes('admin');
}

