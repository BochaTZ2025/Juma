export type WithdrawalStatus =
  | 'pending'
  | 'approved'
  | 'processing'
  | 'paid'
  | 'rejected'
  | 'cancelled'
  | 'failed';

export type FeePolicy = 'absorb_agent_fee' | 'pass_through_agent_fee';

export type WithdrawalMethodCategory =
  | 'mobile_money'
  | 'bank_transfer'
  | 'international_bank'
  | 'international_wallet'
  | 'local_provider';

export type RecipientFieldKey =
  | 'accountName'
  | 'phone'
  | 'bankName'
  | 'accountNumber'
  | 'iban'
  | 'swiftBic'
  | 'routingNumber'
  | 'sortCode'
  | 'walletEmail'
  | 'bankCountry';

export interface WithdrawalCountry {
  code: string;
  name: string;
  flag: string;
  currency: string;
  enabled: boolean;
  internationalEnabled: boolean;
  legalRestricted: boolean;
  restrictionNote?: string;
  defaultProcessingEta: string;
  updatedAt: string;
}

export interface CountryPaymentMethod {
  id: string;
  countryCode: string;
  code: string;
  name: string;
  providerName: string;
  category: WithdrawalMethodCategory;
  isInternational: boolean;
  receivingCurrency: string;
  active: boolean;
  providerVerified: boolean;
  percentageFee: number;
  fixedFee: number;
  minAmount: number;
  maxAmount: number;
  dailyLimit: number;
  processingEta: string;
  instructions: string;
  requiredFields: RecipientFieldKey[];
  updatedAt: string;
}

export interface WithdrawalAgent {
  id: string;
  name: string;
  userId?: string;
  country?: string;
  network?: string;
  phone: string;
  accountNumber?: string; // PRIVATE — never exposed to unauthorized/public endpoints
  email?: string;
  authorizedCountries: string[];
  authorizedMethodIds: string[];
  // Agent handling fee (separate from customer fee; policy decides whether absorbed or passed through)
  agentFeePercentage?: number;
  agentFixedFee?: number;
  // Optional overrides kept for backwards compatibility with existing records
  percentageFeeOverride?: number | null;
  fixedFeeOverride?: number | null;
  minTxAmount?: number;
  maxTxAmount?: number;
  dailyPayoutLimit: number;
  dailyPaidOut: number;
  totalAgentFeesEarned?: number;
  totalTransactions?: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WithdrawalFeeSetting {
  id: string;
  countryCode: string;
  methodId?: string | null;
  percentageFee: number;
  fixedFee: number;
  conversionFeePct: number;
  minAmount: number;
  maxAmount: number;
  dailyLimit: number;
  updatedBy: string;
  updatedAt: string;
}

export interface InternationalPayoutSetting {
  id: 'default';
  enabled: boolean;
  allowCustomerAgentSelection: boolean;
  defaultFeePolicy: FeePolicy;
  defaultConversionFeePct: number;
  minUsdEquivalent: number;
  maxUsdEquivalent: number;
  fxSource: 'admin_config' | 'verified_feed';
  supportedCurrencies: string[];
  updatedBy: string;
  updatedAt: string;
}

export interface WithdrawalFeeRecord {
  id: string;
  withdrawalId: string;
  countryCode: string;
  methodId: string;
  agentId: string | null;
  currency: string;
  requestedAmount: number;
  feePolicy: FeePolicy;
  customerFeePct: number;
  customerFixedFee: number;
  customerFeeTotal: number;
  agentFeePct: number;
  agentFixedFee: number;
  agentFeeTotal: number;
  agentFeeChargedToCustomer: boolean;
  conversionFeePct: number;
  conversionFeeReceiving: number;
  receivingCurrency: string;
  totalFeesChargedOriginal: number;
  netPayoutReceiving: number;
  createdAt: string;
}

export interface AgentPayoutRecord {
  id: string;
  withdrawalId: string;
  agentId: string;
  agentName: string;
  countryCode: string;
  methodId: string;
  currency: string;
  grossAmount: number;
  agentFeeEarned: number;
  receivingCurrency: string;
  netSentReceiving: number;
  payoutReference: string;
  confirmedBy: string;
  createdAt: string;
}

export interface SavedRecipientAccount {
  id: string;
  userId: string;
  label: string;
  countryCode: string;
  methodId: string;
  recipientDetails: Record<string, string>;
  createdAt: string;
}

export interface ExchangeRateRecord {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  rate: number;
  source: 'admin_config' | 'verified_feed';
  setBy: string;
  effectiveAt: string;
}

export interface WithdrawalStatusHistoryEntry {
  id: string;
  withdrawalId: string;
  fromStatus: WithdrawalStatus | null;
  toStatus: WithdrawalStatus;
  actorPhone: string;
  actorRole: string;
  note: string;
  evidenceRef?: string | null;
  createdAt: string;
}

export interface AgentAssignment {
  id: string;
  withdrawalId: string;
  agentId: string;
  countryCode: string;
  methodId: string;
  assignedBy: string;
  active: boolean;
  createdAt: string;
}

export interface WithdrawalRecord {
  id: string;
  withdrawalRef?: string;
  idempotencyKey: string;
  userId: string;
  customerName?: string;
  userPhone: string;
  countryCode: string;
  countryName: string;
  countryFlag: string;
  methodId: string;
  methodName: string;
  providerName: string;
  isInternational: boolean;
  status: WithdrawalStatus;
  // Immutable FX & fee snapshot locked at submission
  originalCurrency: string;
  originalAmount: number;
  receivingCurrency: string;
  exchangeRateRecordId: string | null;
  exchangeRateUsed: number;
  exchangeRateSource: string;
  conversionFeePct: number;
  conversionFeeReceiving: number;
  percentageFeePct: number;
  fixedFeeOriginal: number;
  withdrawalFeeOriginal: number;
  feePolicy?: FeePolicy;
  agentFeePercentagePct?: number;
  agentFixedFeeOriginal?: number;
  agentFeeOriginal?: number;
  agentFeeChargedToCustomer?: boolean;
  totalDebitedOriginal: number;
  netAmountReceived: number;
  processingEta: string;
  recipientDetails: Record<string, string>;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  fundsReserved: boolean;
  fundsReleased: boolean;
  fundsPaidOut: boolean;
  payoutReference?: string | null;
  payoutEvidence?: string | null;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt?: string | null;
}

export interface WithdrawalQuoteResult {
  countryCode: string;
  methodId: string;
  methodName: string;
  isInternational: boolean;
  originalCurrency: string;
  originalAmount: number;
  receivingCurrency: string;
  exchangeRateRecordId: string | null;
  exchangeRateUsed: number;
  exchangeRateSource: string;
  feePolicy: FeePolicy;
  percentageFeePct: number;
  fixedFeeOriginal: number;
  withdrawalFeeOriginal: number; // customer method fee
  agentFeePercentagePct: number;
  agentFixedFeeOriginal: number;
  agentFeeOriginal: number;
  agentFeeChargedToCustomer: boolean;
  totalFeesChargedOriginal: number; // customer fee + (agent fee ONLY when policy is pass_through_agent_fee)
  conversionFeePct: number;
  conversionFeeReceiving: number;
  grossConvertedReceiving: number;
  netAmountReceived: number;
  totalDebitedOriginal: number;
  processingEta: string;
}

export const ALLOWED_WITHDRAWAL_TRANSITIONS: Record<WithdrawalStatus, WithdrawalStatus[]> = {
  pending: ['approved', 'rejected'],
  approved: ['processing', 'cancelled'],
  processing: ['paid', 'failed'],
  paid: [],
  rejected: [],
  cancelled: [],
  failed: [],
};

export function canTransitionWithdrawal(from: WithdrawalStatus, to: WithdrawalStatus): boolean {
  return ALLOWED_WITHDRAWAL_TRANSITIONS[from]?.includes(to) ?? false;
}

export function roundMoney(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function isAgentAuthorizedFor(
  agent: Pick<WithdrawalAgent, 'active' | 'authorizedCountries' | 'authorizedMethodIds'>,
  countryCode: string,
  methodId: string
): boolean {
  if (!agent.active) return false;
  const cc = countryCode.toUpperCase();
  const countryOk = agent.authorizedCountries.includes(cc) || agent.authorizedCountries.includes('*');
  if (!countryOk) return false;
  if (agent.authorizedMethodIds.length === 0) return false;
  return agent.authorizedMethodIds.includes(methodId) || agent.authorizedMethodIds.includes('*');
}

export function resolveLatestRate(
  records: ExchangeRateRecord[],
  baseCurrency: string,
  quoteCurrency: string
): { rate: number; recordId: string | null; source: string } | null {
  const base = baseCurrency.toUpperCase();
  const quote = quoteCurrency.toUpperCase();
  if (base === quote) {
    return { rate: 1, recordId: null, source: 'identity' };
  }
  const direct = records
    .filter((r) => r.baseCurrency.toUpperCase() === base && r.quoteCurrency.toUpperCase() === quote && r.rate > 0)
    .sort((a, b) => Date.parse(b.effectiveAt) - Date.parse(a.effectiveAt))[0];
  if (direct) {
    return { rate: direct.rate, recordId: direct.id, source: direct.source };
  }
  const inverse = records
    .filter((r) => r.baseCurrency.toUpperCase() === quote && r.quoteCurrency.toUpperCase() === base && r.rate > 0)
    .sort((a, b) => Date.parse(b.effectiveAt) - Date.parse(a.effectiveAt))[0];
  if (inverse) {
    return { rate: Math.round((1 / inverse.rate) * 1_000_000) / 1_000_000, recordId: inverse.id, source: inverse.source };
  }
  // Cross via USD when both pairs have authoritative records
  if (base !== 'USD' && quote !== 'USD') {
    const toUsd = resolveLatestRate(records, base, 'USD');
    const fromUsd = resolveLatestRate(records, 'USD', quote);
    if (toUsd && fromUsd) {
      return {
        rate: Math.round(toUsd.rate * fromUsd.rate * 1_000_000) / 1_000_000,
        recordId: fromUsd.recordId || toUsd.recordId,
        source: toUsd.source === 'verified_feed' && fromUsd.source === 'verified_feed' ? 'verified_feed' : 'admin_config',
      };
    }
  }
  return null;
}

export function computeWithdrawalQuote(input: {
  country: WithdrawalCountry;
  method: CountryPaymentMethod;
  originalCurrency: string;
  originalAmount: number;
  rates: ExchangeRateRecord[];
  intlSettings: InternationalPayoutSetting;
  agent?: WithdrawalAgent | null;
}): { ok: true; quote: WithdrawalQuoteResult } | { ok: false; error: string } {
  const { country, method, originalCurrency, rates, intlSettings, agent } = input;
  const amount = roundMoney(input.originalAmount);

  if (!country.enabled || country.legalRestricted) {
    return {
      ok: false,
      error: country.restrictionNote || `Withdrawals are currently unavailable for ${country.name}.`,
    };
  }
  if (!method.active) {
    return { ok: false, error: `${method.name} is currently unavailable.` };
  }
  if (method.isInternational && (!intlSettings.enabled || !country.internationalEnabled)) {
    return { ok: false, error: `International withdrawals are not enabled for ${country.name}.` };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Withdrawal amount must be greater than zero.' };
  }
  if (amount < method.minAmount || (method.maxAmount > 0 && amount > method.maxAmount)) {
    return {
      ok: false,
      error: `Amount must be between ${originalCurrency} ${method.minAmount.toLocaleString()} and ${originalCurrency} ${method.maxAmount.toLocaleString()}.`,
    };
  }

  if (agent) {
    if (typeof agent.minTxAmount === 'number' && agent.minTxAmount > 0 && amount < agent.minTxAmount) {
      return {
        ok: false,
        error: `Selected agent requires a minimum withdrawal of ${originalCurrency} ${agent.minTxAmount.toLocaleString()}.`,
      };
    }
    if (typeof agent.maxTxAmount === 'number' && agent.maxTxAmount > 0 && amount > agent.maxTxAmount) {
      return {
        ok: false,
        error: `Selected agent supports up to ${originalCurrency} ${agent.maxTxAmount.toLocaleString()} per transaction.`,
      };
    }
  }

  const feePolicy: FeePolicy =
    intlSettings.defaultFeePolicy === 'pass_through_agent_fee' ? 'pass_through_agent_fee' : 'absorb_agent_fee';

  // Customer method fee (if legacy percentageFeeOverride/fixedFeeOverride set, honor them; otherwise method fee)
  const pctFee =
    agent && typeof agent.percentageFeeOverride === 'number' ? agent.percentageFeeOverride : method.percentageFee;
  const fixedFee =
    agent && typeof agent.fixedFeeOverride === 'number' ? agent.fixedFeeOverride : method.fixedFee;

  const pctAmountOriginal = roundMoney((amount * pctFee) / 100);
  const withdrawalFeeOriginal = roundMoney(pctAmountOriginal + fixedFee);

  // Separate agent handling fee (explicit policy prevents double-charging)
  const agentFeePercentagePct = agent && typeof agent.agentFeePercentage === 'number' ? Math.max(0, agent.agentFeePercentage) : 0;
  const agentFixedFeeOriginal = agent && typeof agent.agentFixedFee === 'number' ? Math.max(0, agent.agentFixedFee) : 0;
  const agentFeeOriginal = agent ? roundMoney(roundMoney((amount * agentFeePercentagePct) / 100) + agentFixedFeeOriginal) : 0;
  const agentFeeChargedToCustomer = Boolean(agent && agentFeeOriginal > 0 && feePolicy === 'pass_through_agent_fee');

  const totalFeesChargedOriginal = roundMoney(
    withdrawalFeeOriginal + (agentFeeChargedToCustomer ? agentFeeOriginal : 0)
  );
  const afterLocalFeeOriginal = roundMoney(amount - totalFeesChargedOriginal);

  if (totalFeesChargedOriginal >= amount || afterLocalFeeOriginal <= 0) {
    return { ok: false, error: 'Total withdrawal fees cannot exceed or equal the requested withdrawal amount.' };
  }

  const resolvedRate = resolveLatestRate(rates, originalCurrency, method.receivingCurrency);
  if (!resolvedRate) {
    return {
      ok: false,
      error: `No verified exchange rate available for ${originalCurrency} to ${method.receivingCurrency}.`,
    };
  }

  const isFx = originalCurrency.toUpperCase() !== method.receivingCurrency.toUpperCase();
  const conversionFeePct = isFx ? Math.max(0, intlSettings.defaultConversionFeePct) : 0;
  const grossConvertedReceiving = roundMoney(afterLocalFeeOriginal * resolvedRate.rate);
  const conversionFeeReceiving = isFx ? roundMoney((grossConvertedReceiving * conversionFeePct) / 100) : 0;
  const netAmountReceived = Math.floor(Math.max(0, grossConvertedReceiving - conversionFeeReceiving) * 100) / 100;

  if (netAmountReceived <= 0) {
    return { ok: false, error: 'Net payout after conversion fees must be greater than zero.' };
  }

  return {
    ok: true,
    quote: {
      countryCode: country.code,
      methodId: method.id,
      methodName: method.name,
      isInternational: method.isInternational,
      originalCurrency: originalCurrency.toUpperCase(),
      originalAmount: amount,
      receivingCurrency: method.receivingCurrency.toUpperCase(),
      exchangeRateRecordId: resolvedRate.recordId,
      exchangeRateUsed: resolvedRate.rate,
      exchangeRateSource: resolvedRate.source,
      feePolicy,
      percentageFeePct: pctFee,
      fixedFeeOriginal: fixedFee,
      withdrawalFeeOriginal,
      agentFeePercentagePct,
      agentFixedFeeOriginal,
      agentFeeOriginal,
      agentFeeChargedToCustomer,
      totalFeesChargedOriginal,
      conversionFeePct,
      conversionFeeReceiving,
      grossConvertedReceiving,
      netAmountReceived,
      totalDebitedOriginal: amount,
      processingEta: method.processingEta,
    },
  };
}

export const RECIPIENT_FIELD_LABELS: Record<RecipientFieldKey, { label: string; placeholder: string }> = {
  accountName: { label: 'Recipient Full Name', placeholder: 'e.g. Juma Mwamba' },
  phone: { label: 'Mobile Wallet Phone', placeholder: 'e.g. +2557XXXXXXXX' },
  bankName: { label: 'Bank Name', placeholder: 'e.g. CRDB / Equity / Barclays' },
  accountNumber: { label: 'Account Number', placeholder: 'Enter account number' },
  iban: { label: 'IBAN / Account Number', placeholder: 'e.g. GB29NWBK60161331926819' },
  swiftBic: { label: 'SWIFT / BIC Code', placeholder: 'e.g. CORUTZTZ' },
  routingNumber: { label: 'Routing / ABA Number', placeholder: '9-digit routing number' },
  sortCode: { label: 'Sort Code', placeholder: 'e.g. 20-00-00' },
  walletEmail: { label: 'Wallet Email / Account ID', placeholder: 'name@example.com' },
  bankCountry: { label: 'Beneficiary Bank Country', placeholder: 'e.g. United Kingdom' },
};

export function validateRecipientDetails(
  method: CountryPaymentMethod,
  rawDetails: Record<string, unknown>
): { ok: true; clean: Record<string, string> } | { ok: false; error: string } {
  const clean: Record<string, string> = {};
  for (const field of method.requiredFields) {
    const val = String(rawDetails[field] ?? '')
      .replace(/[<>]/g, '')
      .trim()
      .slice(0, 140);
    if (!val || val.length < 2) {
      return { ok: false, error: `${RECIPIENT_FIELD_LABELS[field]?.label || field} is required.` };
    }
    if (field === 'phone' && !/^[+\d][\d\s-]{6,18}$/.test(val)) {
      return { ok: false, error: 'Enter a valid mobile wallet phone number.' };
    }
    if (field === 'walletEmail' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val) && val.length < 5) {
      return { ok: false, error: 'Enter a valid wallet email or account ID.' };
    }
    clean[field] = val;
  }
  return { ok: true, clean };
}

// ---------------------------------------------------------------------------
// Initial Configurable Seed Data (admin-controlled, no fake API integrations)
// ---------------------------------------------------------------------------

const NOW = () => new Date().toISOString();

export function createSeedWithdrawalCountries(): WithdrawalCountry[] {
  const ts = NOW();
  return [
    { code: 'TZ', name: 'Tanzania', flag: '🇹🇿', currency: 'TZS', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '10–30 min', updatedAt: ts },
    { code: 'KE', name: 'Kenya', flag: '🇰🇪', currency: 'KES', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '15–45 min', updatedAt: ts },
    { code: 'UG', name: 'Uganda', flag: '🇺🇬', currency: 'UGX', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '15–45 min', updatedAt: ts },
    { code: 'NG', name: 'Nigeria', flag: '🇳🇬', currency: 'NGN', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '30 min – 2 hrs', updatedAt: ts },
    { code: 'GH', name: 'Ghana', flag: '🇬🇭', currency: 'GHS', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '15–60 min', updatedAt: ts },
    { code: 'ZA', name: 'South Africa', flag: '🇿🇦', currency: 'ZAR', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '1–4 hrs', updatedAt: ts },
    { code: 'RW', name: 'Rwanda', flag: '🇷🇼', currency: 'RWF', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '15–60 min', updatedAt: ts },
    { code: 'ZM', name: 'Zambia', flag: '🇿🇲', currency: 'ZMW', enabled: true, internationalEnabled: false, legalRestricted: false, defaultProcessingEta: '30 min – 2 hrs', updatedAt: ts },
    { code: 'MW', name: 'Malawi', flag: '🇲🇼', currency: 'MWK', enabled: true, internationalEnabled: false, legalRestricted: false, defaultProcessingEta: '30 min – 2 hrs', updatedAt: ts },
    { code: 'US', name: 'United States', flag: '🇺🇸', currency: 'USD', enabled: false, internationalEnabled: true, legalRestricted: true, restrictionNote: 'Requires admin enablement & verified US payout partner.', defaultProcessingEta: '1–3 business days', updatedAt: ts },
    { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', currency: 'GBP', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '1–2 business days', updatedAt: ts },
    { code: 'CA', name: 'Canada', flag: '🇨🇦', currency: 'CAD', enabled: true, internationalEnabled: true, legalRestricted: false, defaultProcessingEta: '1–2 business days', updatedAt: ts },
    { code: 'IN', name: 'India', flag: '🇮🇳', currency: 'INR', enabled: false, internationalEnabled: false, legalRestricted: true, restrictionNote: 'Pending regional compliance & verified payout provider.', defaultProcessingEta: '1–3 business days', updatedAt: ts },
    { code: 'PK', name: 'Pakistan', flag: '🇵🇰', currency: 'PKR', enabled: false, internationalEnabled: false, legalRestricted: true, restrictionNote: 'Disabled by default until verified payout partner is configured.', defaultProcessingEta: '1–3 business days', updatedAt: ts },
    { code: 'BD', name: 'Bangladesh', flag: '🇧🇩', currency: 'BDT', enabled: false, internationalEnabled: false, legalRestricted: true, restrictionNote: 'Disabled by default until verified payout partner is configured.', defaultProcessingEta: '1–3 business days', updatedAt: ts },
  ];
}

export function createSeedWithdrawalMethods(): CountryPaymentMethod[] {
  const ts = NOW();
  const m = (
    id: string,
    countryCode: string,
    code: string,
    name: string,
    providerName: string,
    category: WithdrawalMethodCategory,
    receivingCurrency: string,
    opts: Partial<CountryPaymentMethod>
  ): CountryPaymentMethod => ({
    id,
    countryCode,
    code,
    name,
    providerName,
    category,
    isInternational: Boolean(opts.isInternational),
    receivingCurrency,
    active: opts.active ?? true,
    providerVerified: opts.providerVerified ?? false,
    percentageFee: opts.percentageFee ?? 1.0,
    fixedFee: opts.fixedFee ?? 0,
    minAmount: opts.minAmount ?? 1000,
    maxAmount: opts.maxAmount ?? 5_000_000,
    dailyLimit: opts.dailyLimit ?? 10_000_000,
    processingEta: opts.processingEta ?? '15–60 min',
    instructions: opts.instructions ?? 'Funds are released after agent verification and confirmation.',
    requiredFields: opts.requiredFields ?? ['accountName', 'phone'],
    updatedAt: ts,
  });

  return [
    // Tanzania
    m('wd-tz-mpesa', 'TZ', 'mpesa', 'M-Pesa', 'Vodacom Tanzania', 'mobile_money', 'TZS', { providerVerified: true, percentageFee: 1.0, fixedFee: 500, minAmount: 2000, maxAmount: 3_000_000, dailyLimit: 5_000_000, processingEta: '5–20 min' }),
    m('wd-tz-airtel', 'TZ', 'airtel_money', 'Airtel Money', 'Airtel Tanzania', 'mobile_money', 'TZS', { providerVerified: true, percentageFee: 1.0, fixedFee: 500, minAmount: 2000, maxAmount: 3_000_000, dailyLimit: 5_000_000, processingEta: '5–20 min' }),
    m('wd-tz-mixx', 'TZ', 'mixx_yas', 'Mixx by Yas', 'Yas Tanzania', 'mobile_money', 'TZS', { providerVerified: true, percentageFee: 1.0, fixedFee: 500, minAmount: 2000, maxAmount: 3_000_000, dailyLimit: 5_000_000, processingEta: '5–25 min' }),
    m('wd-tz-halopesa', 'TZ', 'halopesa', 'HaloPesa', 'Halotel Tanzania', 'mobile_money', 'TZS', { providerVerified: true, percentageFee: 1.0, fixedFee: 400, minAmount: 2000, maxAmount: 2_000_000, dailyLimit: 4_000_000, processingEta: '10–30 min' }),
    m('wd-tz-bank', 'TZ', 'bank_transfer', 'Bank Transfer', 'Tanzania Commercial Banks', 'bank_transfer', 'TZS', { providerVerified: true, percentageFee: 1.25, fixedFee: 1500, minAmount: 10000, maxAmount: 20_000_000, dailyLimit: 50_000_000, processingEta: '2–24 hrs', requiredFields: ['bankName', 'accountName', 'accountNumber'] }),
    // Kenya
    m('wd-ke-mpesa', 'KE', 'mpesa', 'M-Pesa', 'Safaricom', 'mobile_money', 'KES', { providerVerified: true, percentageFee: 1.0, fixedFee: 30, minAmount: 100, maxAmount: 150_000, dailyLimit: 300_000, processingEta: '5–20 min' }),
    m('wd-ke-airtel', 'KE', 'airtel_money', 'Airtel Money', 'Airtel Kenya', 'mobile_money', 'KES', { providerVerified: true, percentageFee: 1.0, fixedFee: 25, minAmount: 100, maxAmount: 150_000, dailyLimit: 300_000, processingEta: '10–30 min' }),
    m('wd-ke-bank', 'KE', 'bank_transfer', 'Bank Transfer', 'PesaLink / Local Bank', 'bank_transfer', 'KES', { providerVerified: true, percentageFee: 1.2, fixedFee: 100, minAmount: 500, maxAmount: 1_000_000, dailyLimit: 2_500_000, processingEta: '1–24 hrs', requiredFields: ['bankName', 'accountName', 'accountNumber'] }),
    // Uganda
    m('wd-ug-mtn', 'UG', 'mtn_momo', 'MTN Mobile Money', 'MTN Uganda', 'mobile_money', 'UGX', { providerVerified: true, percentageFee: 1.0, fixedFee: 700, minAmount: 3000, maxAmount: 4_000_000, dailyLimit: 8_000_000, processingEta: '10–30 min' }),
    m('wd-ug-airtel', 'UG', 'airtel_money', 'Airtel Money', 'Airtel Uganda', 'mobile_money', 'UGX', { providerVerified: true, percentageFee: 1.0, fixedFee: 700, minAmount: 3000, maxAmount: 4_000_000, dailyLimit: 8_000_000, processingEta: '10–30 min' }),
    m('wd-ug-bank', 'UG', 'bank_transfer', 'Bank Transfer', 'Uganda Local Banks', 'bank_transfer', 'UGX', { providerVerified: true, percentageFee: 1.25, fixedFee: 2500, minAmount: 20000, maxAmount: 20_000_000, dailyLimit: 40_000_000, processingEta: '2–24 hrs', requiredFields: ['bankName', 'accountName', 'accountNumber'] }),
    // Nigeria
    m('wd-ng-bank', 'NG', 'bank_transfer', 'Nigerian Bank Transfer', 'Verified Local Bank Partner', 'bank_transfer', 'NGN', { providerVerified: true, percentageFee: 1.0, fixedFee: 150, minAmount: 1000, maxAmount: 2_000_000, dailyLimit: 5_000_000, processingEta: '15–60 min', requiredFields: ['bankName', 'accountName', 'accountNumber'] }),
    m('wd-ng-local', 'NG', 'local_provider', 'Local Payout Provider', 'Admin Configured', 'local_provider', 'NGN', { active: false, providerVerified: false, percentageFee: 1.2, fixedFee: 100, minAmount: 1000, maxAmount: 1_000_000, dailyLimit: 2_000_000, requiredFields: ['bankName', 'accountName', 'accountNumber'] }),
    // Ghana
    m('wd-gh-mtn', 'GH', 'mtn_momo', 'MTN Mobile Money', 'MTN Ghana', 'mobile_money', 'GHS', { providerVerified: true, percentageFee: 1.0, fixedFee: 2, minAmount: 20, maxAmount: 15_000, dailyLimit: 30_000, processingEta: '10–30 min' }),
    m('wd-gh-telecel', 'GH', 'telecel_cash', 'Telecel Cash', 'Telecel Ghana', 'mobile_money', 'GHS', { providerVerified: true, percentageFee: 1.0, fixedFee: 2, minAmount: 20, maxAmount: 10_000, dailyLimit: 20_000, processingEta: '15–45 min' }),
    m('wd-gh-airteltigo', 'GH', 'airteltigo', 'AirtelTigo Money', 'AT Ghana', 'mobile_money', 'GHS', { providerVerified: true, percentageFee: 1.0, fixedFee: 2, minAmount: 20, maxAmount: 10_000, dailyLimit: 20_000, processingEta: '15–45 min' }),
    m('wd-gh-bank', 'GH', 'bank_transfer', 'Bank Transfer', 'Ghana Local Banks', 'bank_transfer', 'GHS', { providerVerified: true, percentageFee: 1.5, fixedFee: 10, minAmount: 100, maxAmount: 50_000, dailyLimit: 100_000, processingEta: '2–24 hrs', requiredFields: ['bankName', 'accountName', 'accountNumber'] }),
    // South Africa
    m('wd-za-bank', 'ZA', 'bank_transfer', 'EFT Bank Transfer', 'South Africa Banks', 'bank_transfer', 'ZAR', { providerVerified: true, percentageFee: 1.2, fixedFee: 15, minAmount: 100, maxAmount: 50_000, dailyLimit: 100_000, processingEta: '1–4 hrs', requiredFields: ['bankName', 'accountName', 'accountNumber'] }),
    // Rwanda / Zambia / Malawi
    m('wd-rw-mtn', 'RW', 'mtn_momo', 'MTN Mobile Money', 'MTN Rwanda', 'mobile_money', 'RWF', { providerVerified: true, percentageFee: 1.0, fixedFee: 300, minAmount: 1000, maxAmount: 2_000_000, dailyLimit: 4_000_000, processingEta: '10–30 min' }),
    m('wd-zm-mtn', 'ZM', 'mtn_momo', 'MTN Mobile Money', 'MTN Zambia', 'mobile_money', 'ZMW', { providerVerified: true, percentageFee: 1.2, fixedFee: 5, minAmount: 50, maxAmount: 25_000, dailyLimit: 50_000, processingEta: '15–60 min' }),
    m('wd-mw-airtel', 'MW', 'airtel_money', 'Airtel Money', 'Airtel Malawi', 'mobile_money', 'MWK', { providerVerified: true, percentageFee: 1.2, fixedFee: 500, minAmount: 2000, maxAmount: 1_500_000, dailyLimit: 3_000_000, processingEta: '15–60 min' }),
    // UK / Canada / US
    m('wd-gb-bank', 'GB', 'bank_transfer', 'UK Bank Transfer (Faster Payments)', 'UK Clearing Banks', 'bank_transfer', 'GBP', { providerVerified: true, percentageFee: 1.0, fixedFee: 2, minAmount: 20, maxAmount: 10_000, dailyLimit: 25_000, processingEta: '1–24 hrs', requiredFields: ['bankName', 'accountName', 'accountNumber', 'sortCode'] }),
    m('wd-ca-bank', 'CA', 'bank_transfer', 'Bank Transfer', 'Canadian Banks', 'bank_transfer', 'CAD', { providerVerified: true, percentageFee: 1.0, fixedFee: 3, minAmount: 25, maxAmount: 10_000, dailyLimit: 25_000, processingEta: '1–2 business days', requiredFields: ['bankName', 'accountName', 'accountNumber'] }),
    m('wd-us-bank', 'US', 'ach_bank', 'Eligible US Bank Payout', 'Requires Verified Partner', 'bank_transfer', 'USD', { active: false, providerVerified: false, percentageFee: 1.5, fixedFee: 5, minAmount: 50, maxAmount: 10_000, dailyLimit: 25_000, processingEta: '1–3 business days', requiredFields: ['bankName', 'accountName', 'accountNumber', 'routingNumber'] }),
    // International Withdrawals (shown only where country.internationalEnabled === true)
    m('wd-intl-swift-usd', 'TZ', 'intl_swift_usd', 'International Bank Wire (USD)', 'SWIFT Cross-Border', 'international_bank', 'USD', { isInternational: true, providerVerified: true, percentageFee: 1.5, fixedFee: 0, minAmount: 50, maxAmount: 25_000_000, dailyLimit: 50_000_000, processingEta: '1–3 business days', instructions: 'Double-check SWIFT/BIC and IBAN before submission. FX rate is locked at submission.', requiredFields: ['accountName', 'bankName', 'iban', 'swiftBic', 'bankCountry'] }),
    m('wd-intl-wallet-usd', 'TZ', 'intl_wallet_usd', 'Cross-Border Wallet (USD)', 'Verified International Wallet', 'international_wallet', 'USD', { isInternational: true, providerVerified: true, percentageFee: 1.25, fixedFee: 0, minAmount: 20, maxAmount: 10_000_000, dailyLimit: 20_000_000, processingEta: '1–6 hrs', instructions: 'Enter your verified international wallet email or account ID.', requiredFields: ['accountName', 'walletEmail'] }),
    m('wd-intl-swift-eur', 'GB', 'intl_swift_eur', 'International Bank Wire (EUR)', 'SEPA / SWIFT Cross-Border', 'international_bank', 'EUR', { isInternational: true, providerVerified: true, percentageFee: 1.25, fixedFee: 0, minAmount: 20, maxAmount: 15_000, dailyLimit: 30_000, processingEta: '1–2 business days', instructions: 'Enter beneficiary IBAN and SWIFT/BIC for EUR wire settlement.', requiredFields: ['accountName', 'bankName', 'iban', 'swiftBic', 'bankCountry'] }),
  ];
}

export function createSeedExchangeRates(): ExchangeRateRecord[] {
  const ts = NOW();
  const pairs: Array<[string, string, number]> = [
    ['TZS', 'USD', 0.000385],
    ['USD', 'TZS', 2600],
    ['KES', 'USD', 0.0077],
    ['USD', 'KES', 129.5],
    ['UGX', 'USD', 0.00027],
    ['USD', 'UGX', 3700],
    ['NGN', 'USD', 0.00063],
    ['USD', 'NGN', 1580],
    ['GHS', 'USD', 0.065],
    ['USD', 'GHS', 15.4],
    ['ZAR', 'USD', 0.055],
    ['USD', 'ZAR', 18.2],
    ['RWF', 'USD', 0.00074],
    ['USD', 'RWF', 1350],
    ['ZMW', 'USD', 0.037],
    ['USD', 'ZMW', 27.0],
    ['MWK', 'USD', 0.00057],
    ['USD', 'MWK', 1750],
    ['GBP', 'USD', 1.27],
    ['USD', 'GBP', 0.79],
    ['EUR', 'USD', 1.09],
    ['USD', 'EUR', 0.92],
    ['CAD', 'USD', 0.72],
    ['USD', 'CAD', 1.38],
    ['INR', 'USD', 0.012],
    ['PKR', 'USD', 0.0036],
    ['BDT', 'USD', 0.0084],
  ];
  return pairs.map(([baseCurrency, quoteCurrency, rate], i) => ({
    id: `fx-seed-${i + 1}`,
    baseCurrency,
    quoteCurrency,
    rate,
    source: 'admin_config',
    setBy: 'system-seed',
    effectiveAt: ts,
  }));
}

export function createSeedInternationalSettings(): InternationalPayoutSetting {
  return {
    id: 'default',
    enabled: true,
    allowCustomerAgentSelection: true,
    defaultFeePolicy: 'absorb_agent_fee',
    defaultConversionFeePct: 1.5,
    minUsdEquivalent: 10,
    maxUsdEquivalent: 10000,
    fxSource: 'admin_config',
    supportedCurrencies: ['USD', 'EUR', 'GBP', 'TZS', 'KES', 'UGX', 'NGN', 'GHS', 'ZAR', 'CAD', 'INR', 'PKR', 'BDT'],
    updatedBy: 'system-seed',
    updatedAt: NOW(),
  };
}
