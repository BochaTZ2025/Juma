import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Printer,
  RefreshCw,
  Shield,
  Smartphone,
  Sparkles,
  Tag,
  UserCheck,
  Wallet as WalletIcon,
  XCircle,
} from 'lucide-react';
import { localEngine } from '../data/localEngine';
import { readServerToken, type StoredUserRecord } from '../data/storage';
import {
  CountryHelper,
  CurrencyConverter,
  type DepositMethodType,
  MoneyFormatter,
  PaymentRouting,
  SUPPORTED_CURRENCIES,
  StatementHelper,
  TimeFormatter,
  getCountryByCode,
} from '../domain/businessLogic';
import { Lang } from '../domain/types';
import { useApp } from '../state/AppContext';
import { safeReadJson } from '../utils/safeFetch';
import { AgentDepositPanel } from '../components/AgentDepositPanel';
import { PaymentLogoBadge } from '../components/PaymentLogoBadge';
import { TronDepositPanel, TronMark } from '../components/TronDepositPanel';
import { WalletBucketsCard } from '../components/WalletBucketsCard';

type PaymentFailureCode =
  | 'insufficient_funds'
  | 'declined'
  | 'cancelled'
  | 'expired'
  | 'invalid_card'
  | 'timeout'
  | 'gateway_error';

type DepositFeedbackState = {
  tone: 'success' | 'insufficient_funds' | 'error' | 'pending';
  title: string;
  message: string;
  txRef?: string;
  amount?: number;
  currency?: string;
  bonusAwarded?: number;
  failureCode?: PaymentFailureCode | null;
};

function detectCardBrand(digits: string): 'Mastercard' | 'Visa' | 'Verve' | 'Card' {
  if (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d{2}|27[01]\d|2720)/.test(digits)) return 'Mastercard';
  if (/^4/.test(digits)) return 'Visa';
  if (/^(506|6500)/.test(digits)) return 'Verve';
  return 'Card';
}

function formatCardNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(.{4})/g, '$1 ').trim();
}

function formatExpiry(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function getFailureHeadline(code?: PaymentFailureCode | null): string {
  switch (code) {
    case 'insufficient_funds':
      return 'Insufficient Funds on Account';
    case 'cancelled':
      return 'Deposit Cancelled';
    case 'declined':
      return 'Transaction Declined';
    case 'invalid_card':
      return 'Card Details Rejected';
    case 'timeout':
    case 'expired':
      return 'Payment Timed Out';
    default:
      return 'Deposit Failed';
  }
}

export const WalletScreen: React.FC<{ initialTab?: string }> = ({ initialTab = 'deposit' }) => {
  const {
    session,
    wallet,
    kycInfo,
    statements,
    bonusProgress,
    limits,
    platformConfig,
    lang,
    navigate,
    refreshAll,
    pullServerSnapshot,
    showToast,
  } = useApp();
  const sw = lang === Lang.SW;

  const [tab, setTab] = useState<'deposit' | 'withdraw' | 'history' | 'limits'>(
    initialTab === 'withdraw'
      ? 'withdraw'
      : initialTab === 'history'
        ? 'history'
        : initialTab === 'limits'
          ? 'limits'
          : 'deposit'
  );
  const [depAmount, setDepAmount] = useState('5000');
  const [depPromo, setDepPromo] = useState('');
  const [depBusy, setDepBusy] = useState(false);

  const country = getCountryByCode(session?.country);
  const activeCurrency = session?.currency || country.currency;
  const countryLimits = localEngine.getCountryLimits(session?.country, activeCurrency);
  const disabledMethods = platformConfig.disabledPaymentMethods || [];
  const countryBlocked = (platformConfig.disabledCountries || []).includes(country.code.toUpperCase());
  const ussdBlocked = disabledMethods.includes('ussd');
  const cardBlocked = disabledMethods.includes('card');
  const supportsUssd = PaymentRouting.supportsUssdPush(country.code) && !ussdBlocked;
  const [depositMethod, setDepositMethod] = useState<DepositMethodType>(supportsUssd ? 'ussd' : 'card');
  const [useTronDeposit, setUseTronDeposit] = useState(false);
  const [useAgentDeposit, setUseAgentDeposit] = useState(false);
  const [ussdPhone, setUssdPhone] = useState(session ? CountryHelper.formatDisplayPhone(session.phone) : '');

  useEffect(() => {
    setDepositMethod(supportsUssd ? 'ussd' : 'card');
  }, [supportsUssd, country.code]);

  useEffect(() => {
    if (session?.phone) {
      setUssdPhone(CountryHelper.formatDisplayPhone(session.phone));
    }
  }, [session?.phone]);

  // Mastercard / Card checkout form state (kept strictly in memory, never persisted)
  const [cardHolder, setCardHolder] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [showCvv, setShowCvv] = useState(false);
  const [cardErrors, setCardErrors] = useState<{
    holder?: string;
    number?: string;
    expiry?: string;
    cvv?: string;
  }>({});

  // Persistent deposit feedback banner (success, insufficient funds, failed, pending)
  const [depositFeedback, setDepositFeedback] = useState<DepositFeedbackState | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);

  // Abliner live payment tracking (USSD Push & Mastercard)
  const [stkIntent, setStkIntent] = useState<{
    txRef: string;
    amount: number;
    currency: string;
    network: string;
    method: DepositMethodType;
    paymentUrl?: string | null;
    promoCode?: string | null;
    status: 'pending' | 'completed' | 'failed';
    failureCode?: PaymentFailureCode | null;
    failureReason?: string | null;
    cardBrand?: string | null;
    cardLast4?: string | null;
    liveGateway: boolean;
  } | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const stkCreditedRef = useRef<Set<string>>(new Set());

  const showFeedback = useCallback((next: DepositFeedbackState) => {
    setDepositFeedback(next);
    window.setTimeout(() => {
      feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  }, []);

  const [wdAmount, setWdAmount] = useState('5000');
  const [wdNetwork, setWdNetwork] = useState(supportsUssd ? 'M-Pesa' : 'Mastercard / Bank Card');
  const [wdAccount, setWdAccount] = useState(session ? CountryHelper.formatDisplayPhone(session.phone) : '');
  const [dailyLimit, setDailyLimit] = useState(limits.dailyDepositLimit ? String(limits.dailyDepositLimit) : '');
  const [weeklyLimit, setWeeklyLimit] = useState(limits.weeklyDepositLimit ? String(limits.weeklyDepositLimit) : '');
  const [dailyLossLimit, setDailyLossLimit] = useState(limits.dailyLossLimit ? String(limits.dailyLossLimit) : '');
  const [sessionReminder, setSessionReminder] = useState<string>(
    limits.sessionReminderMinutes ? String(limits.sessionReminderMinutes) : ''
  );
  const [confirmPermanentExclusion, setConfirmPermanentExclusion] = useState(false);

  useEffect(() => {
    if (session?.phone) {
      setWdAccount(CountryHelper.formatDisplayPhone(session.phone));
    }
  }, [session?.phone]);

  useEffect(() => {
    setWdNetwork(supportsUssd ? (country.code === 'UG' ? 'MTN MoMo' : 'M-Pesa') : 'Mastercard / Bank Card');
  }, [supportsUssd, country.code]);

  useEffect(() => {
    setDailyLimit(limits.dailyDepositLimit ? String(limits.dailyDepositLimit) : '');
    setWeeklyLimit(limits.weeklyDepositLimit ? String(limits.weeklyDepositLimit) : '');
    setDailyLossLimit(limits.dailyLossLimit ? String(limits.dailyLossLimit) : '');
    setSessionReminder(limits.sessionReminderMinutes ? String(limits.sessionReminderMinutes) : '');
  }, [
    limits.dailyDepositLimit,
    limits.weeklyDepositLimit,
    limits.dailyLossLimit,
    limits.sessionReminderMinutes,
  ]);

  const pollIntentStatus = useCallback(
    async (
      intentSnapshot: {
        txRef: string;
        amount: number;
        currency: string;
        network: string;
        method: DepositMethodType;
        promoCode?: string | null;
      },
      manual = false
    ) => {
      if (manual) setCheckingStatus(true);
      try {
        const token = readServerToken();
        const res = await fetch(`/api/payments/status/${encodeURIComponent(intentSnapshot.txRef)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) {
          if (manual) {
            const errData = await safeReadJson<{ error?: string }>(res).catch(() => ({ error: undefined }));
            showToast(errData.error || (sw ? 'Imeshindikana kukagua hali ya malipo.' : 'Could not check payment status.'));
          }
          return;
        }
        const data = await safeReadJson<{
          intent?: {
            status: 'pending' | 'completed' | 'failed';
            paymentUrl?: string | null;
            failureCode?: PaymentFailureCode | null;
            failureReason?: string | null;
          };
          creditedOnServer?: boolean;
          bonusAwarded?: number;
          snapshot?: (Partial<StoredUserRecord> & { id: string; phone: string }) | null;
        }>(res);
        const nextStatus = data.intent?.status;
        if (!nextStatus) return;

        if (nextStatus !== 'pending') {
          const failureCode = data.intent?.failureCode ?? null;
          const failureReason = data.intent?.failureReason ?? null;
          setStkIntent((prev) =>
            prev && prev.txRef === intentSnapshot.txRef
              ? {
                  ...prev,
                  status: nextStatus,
                  paymentUrl: data.intent?.paymentUrl ?? prev.paymentUrl,
                  failureCode,
                  failureReason,
                }
              : prev
          );
          if (nextStatus === 'completed' && !stkCreditedRef.current.has(intentSnapshot.txRef)) {
            stkCreditedRef.current.add(intentSnapshot.txRef);
            try {
              let bonusAwarded = Number(data.bonusAwarded || 0);
              if (data.creditedOnServer) {
                if (data.snapshot?.id && data.snapshot?.phone) {
                  localEngine.hydrateServerUser(data.snapshot);
                  refreshAll();
                } else {
                  await pullServerSnapshot();
                }
              } else {
                const depLabel =
                  intentSnapshot.method === 'card'
                    ? 'Card Deposit'
                    : `Mobile Money Deposit (${intentSnapshot.network})`;
                const localRes = localEngine.deposit(
                  intentSnapshot.amount,
                  intentSnapshot.promoCode ?? depPromo,
                  depLabel,
                  intentSnapshot.txRef
                );
                bonusAwarded = localRes.bonusAwarded;
                refreshAll();
              }
              const displayCurrency = session?.currency || intentSnapshot.currency;
              const successMsg =
                bonusAwarded > 0
                  ? `${displayCurrency} ${intentSnapshot.amount.toLocaleString()} plus ${displayCurrency} ${bonusAwarded.toLocaleString()} bonus has been credited to your wallet.`
                  : `${displayCurrency} ${intentSnapshot.amount.toLocaleString()} has been credited to your wallet and is ready to play.`;
              showFeedback({
                tone: 'success',
                title: 'Deposit Successful',
                message: successMsg,
                txRef: intentSnapshot.txRef,
                amount: intentSnapshot.amount,
                currency: displayCurrency,
                bonusAwarded,
              });
              showToast(
                bonusAwarded > 0
                  ? `Deposit ${displayCurrency} ${intentSnapshot.amount.toLocaleString()} + Bonus ${bonusAwarded.toLocaleString()} credited!`
                  : `Deposit ${displayCurrency} ${intentSnapshot.amount.toLocaleString()} confirmed!`
              );
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : 'Failed to credit balance';
              showFeedback({
                tone: 'error',
                title: 'Credit Error',
                message: errMsg,
                txRef: intentSnapshot.txRef,
              });
              showToast(errMsg);
            }
          } else if (nextStatus === 'failed') {
            const resolvedReason =
              failureReason || 'Payment failed or was cancelled. No funds were added to your account.';
            const headline = getFailureHeadline(failureCode);
            showFeedback({
              tone: failureCode === 'insufficient_funds' ? 'insufficient_funds' : 'error',
              title: headline,
              message: resolvedReason,
              txRef: intentSnapshot.txRef,
              amount: intentSnapshot.amount,
              currency: intentSnapshot.currency,
              failureCode,
            });
            showToast(`${headline}: ${resolvedReason}`);
          }
        } else if (manual) {
          showToast('Payment is still pending confirmation.');
        }
      } catch {
        if (manual) {
          showToast('Unable to reach payment server. Please check your connection and retry.');
        }
      } finally {
        if (manual) setCheckingStatus(false);
      }
    },
    [depPromo, pullServerSnapshot, refreshAll, session?.currency, showFeedback, showToast, sw]
  );

  // Poll Abliner status when pending
  useEffect(() => {
    if (!stkIntent || stkIntent.status !== 'pending') return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      if (!cancelled) {
        void pollIntentStatus(stkIntent, false);
      }
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [stkIntent, pollIntentStatus]);

  const effectivePhone = depositMethod === 'ussd' ? ussdPhone || session?.phone || '' : session?.phone || '';
  const routing = useMemo(
    () => PaymentRouting.resolveDepositRouting(effectivePhone, country, depositMethod),
    [effectivePhone, country, depositMethod]
  );

  const quickDepositAmounts = useMemo(() => {
    const rate = CurrencyConverter.rateFromTzs(activeCurrency);
    if (rate < 0.002) return [5, 25, 50, 200];
    if (rate < 0.015) return [10, 25, 50, 200];
    if (rate < 0.1) return [100, 500, 2000, 10000];
    return [1000, 5000, 10000, 50000];
  }, [activeCurrency]);

  useEffect(() => {
    setDepAmount(String(quickDepositAmounts[1] ?? countryLimits.minDeposit));
    setWdAmount(String(Math.max(countryLimits.minWithdrawal, quickDepositAmounts[1] ?? countryLimits.minWithdrawal)));
  }, [activeCurrency, country.code, countryLimits.minDeposit, countryLimits.minWithdrawal, quickDepositAmounts]);

  if (!session) {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="wp-card rounded-2xl p-6 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--wp-primary)]/25 bg-[var(--wp-primary)]/10">
            <WalletIcon className="h-7 w-7 text-[var(--wp-primary)]" />
          </div>
          <h1 className="text-xl font-black text-[var(--wp-text)]">{sw ? 'Pochi ya WinPari' : 'WinPari Wallet'}</h1>
          <p className="text-sm text-[var(--wp-muted)]">
            {sw ? 'Ingia kwenye akaunti kuweka na kutoa pesa papo hapo.' : 'Sign in to deposit and withdraw funds instantly.'}
          </p>
          <button
            type="button"
            onClick={() => navigate('auth?mode=login')}
            className="wp-btn-primary inline-flex min-h-[44px] items-center justify-center rounded-xl px-7 text-sm"
          >
            {sw ? 'INGIA SASA' : 'LOG IN'}
          </button>
        </div>
      </div>
    );
  }

  const cashbackQuote = localEngine.getWeeklyCashbackQuote();
  const isKycVerified = kycInfo.kycStatus === 'verified';
  const instantLimitLocal = CurrencyConverter.convertFromTzs(
    isKycVerified ? 250_000 : 25_000,
    session.currency
  );

  const nowMs = Date.now();
  const activeCoolOff = Boolean(limits.coolOffUntil && Date.parse(limits.coolOffUntil) > nowMs);
  const activeSelfExclusion = Boolean(
    limits.permanentSelfExcluded || (limits.selfExcludedUntil && Date.parse(limits.selfExcludedUntil) > nowMs)
  );

  const validateCardInputs = (): { ok: boolean; brand: string; last4: string } => {
    const digits = cardNumber.replace(/\D/g, '');
    const holder = cardHolder.trim();
    const expDigits = cardExpiry.replace(/\D/g, '');
    const cvvDigits = cardCvv.replace(/\D/g, '');
    const nextErrs: { holder?: string; number?: string; expiry?: string; cvv?: string } = {};

    if (holder.length < 3 || !/^[a-zA-Z\s.'-]+$/.test(holder)) {
      nextErrs.holder = 'Enter the full name printed on your card.';
    }
    if (digits.length < 13 || digits.length > 16 || !passesLuhn(digits)) {
      nextErrs.number = 'Enter a valid 16-digit Mastercard or Visa card number.';
    }
    if (expDigits.length !== 4) {
      nextErrs.expiry = 'Use MM/YY format.';
    } else {
      const mm = Number(expDigits.slice(0, 2));
      const yy = Number(expDigits.slice(2, 4));
      const now = new Date();
      const curYy = now.getFullYear() % 100;
      const curMm = now.getMonth() + 1;
      if (mm < 1 || mm > 12) {
        nextErrs.expiry = 'Month must be between 01 and 12.';
      } else if (yy < curYy || (yy === curYy && mm < curMm)) {
        nextErrs.expiry = 'This card has expired.';
      }
    }
    if (cvvDigits.length < 3 || cvvDigits.length > 4) {
      nextErrs.cvv = 'Enter the 3 or 4 digit security code.';
    }

    setCardErrors(nextErrs);
    const hasErr = Object.keys(nextErrs).length > 0;
    return { ok: !hasErr, brand: detectCardBrand(digits), last4: digits.slice(-4) };
  };

  const handleAblinerDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeSelfExclusion || activeCoolOff) {
      const msg = 'Account is currently in a cool-off or self-exclusion period.';
      showFeedback({ tone: 'error', title: 'Deposit Unavailable', message: msg });
      showToast(msg);
      return;
    }
    const amt = Math.round(Number(depAmount));
    if (!Number.isFinite(amt) || amt < countryLimits.minDeposit || amt > countryLimits.maxDeposit) {
      const msg = `Deposit amount must be between ${activeCurrency} ${countryLimits.minDeposit.toLocaleString()} and ${countryLimits.maxDeposit.toLocaleString()}.`;
      showFeedback({ tone: 'error', title: 'Invalid Deposit Amount', message: msg });
      showToast(msg);
      return;
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const weekAgo = Date.now() - 7 * 86_400_000;
    const todayDeps = statements
      .filter((s) => s.type === 'deposit' && s.createdAt.startsWith(todayStr))
      .reduce((acc, s) => acc + Math.abs(s.amount), 0);
    if (limits.dailyDepositLimit != null && todayDeps + amt > limits.dailyDepositLimit) {
      const msg = `Daily deposit limit exceeded (${activeCurrency} ${limits.dailyDepositLimit.toLocaleString()}).`;
      showFeedback({ tone: 'error', title: 'Deposit Limit Reached', message: msg });
      showToast(msg);
      return;
    }
    const weekDeps = statements
      .filter((s) => s.type === 'deposit' && Date.parse(s.createdAt) >= weekAgo)
      .reduce((acc, s) => acc + Math.abs(s.amount), 0);
    if (limits.weeklyDepositLimit != null && weekDeps + amt > limits.weeklyDepositLimit) {
      const msg = `Weekly deposit limit exceeded (${activeCurrency} ${limits.weeklyDepositLimit.toLocaleString()}).`;
      showFeedback({ tone: 'error', title: 'Deposit Limit Reached', message: msg });
      showToast(msg);
      return;
    }

    const chosenMethod: DepositMethodType = supportsUssd ? depositMethod : 'card';
    if (countryBlocked) {
      const msg = `Deposits for ${country.countryName} are temporarily disabled.`;
      showFeedback({ tone: 'error', title: 'Deposits Paused', message: msg });
      showToast(msg);
      return;
    }
    if (disabledMethods.includes(chosenMethod)) {
      const msg = 'This payment method is currently disabled by administrator.';
      showFeedback({ tone: 'error', title: 'Method Disabled', message: msg });
      showToast(msg);
      return;
    }

    const normalizedUssdPhone =
      chosenMethod === 'ussd'
        ? CountryHelper.normalizePhoneForCountry(ussdPhone || session.phone, country)
        : session.phone;

    if (chosenMethod === 'ussd' && !normalizedUssdPhone) {
      const msg = `Enter a valid ${country.countryName} phone number (${country.placeholder}).`;
      showFeedback({ tone: 'error', title: 'Invalid Phone Number', message: msg });
      showToast(msg);
      return;
    }

    let cardBrand: string | undefined;
    let cardLast4: string | undefined;
    if (chosenMethod === 'card') {
      const check = validateCardInputs();
      if (!check.ok) {
        const msg = 'Please review the highlighted Mastercard / card details before continuing.';
        showFeedback({ tone: 'error', title: 'Check Your Card Details', message: msg });
        showToast(msg);
        return;
      }
      cardBrand = check.brand;
      cardLast4 = check.last4;
    }

    const cleanPromo = depPromo.trim().toUpperCase() || null;

    setDepBusy(true);
    setDepositFeedback(null);
    try {
      const token = readServerToken();
      const res = await fetch('/api/payments/deposit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          userId: session.userId,
          phone: normalizedUssdPhone || session.phone,
          amount: amt,
          currency: activeCurrency,
          country: country.code,
          method: chosenMethod,
          network:
            chosenMethod === 'card'
              ? `${cardBrand || 'Card'} •••• ${cardLast4 || ''}`
              : routing.network.wallet,
          cardBrand: chosenMethod === 'card' ? cardBrand : undefined,
          cardLast4: chosenMethod === 'card' ? cardLast4 : undefined,
          promoCode: cleanPromo,
        }),
      });
      const data = await safeReadJson<{
        intent?: {
          txRef: string;
          status: 'pending' | 'completed' | 'failed';
          paymentUrl?: string | null;
          failureCode?: PaymentFailureCode | null;
          failureReason?: string | null;
          cardBrand?: string | null;
          cardLast4?: string | null;
        };
        liveGateway?: boolean;
        message?: string;
        error?: string;
        failureCode?: PaymentFailureCode | null;
        failureReason?: string | null;
      }>(res);

      if (!res.ok || !data.intent) {
        const fCode = data.failureCode ?? (res.status === 402 ? 'insufficient_funds' : null);
        const fReason = data.failureReason || data.error || 'Failed to initiate deposit. Please try again.';
        if (data.intent) {
          setStkIntent({
            txRef: data.intent.txRef,
            amount: amt,
            currency: activeCurrency,
            network: chosenMethod === 'card' ? `${cardBrand || 'Card'} •••• ${cardLast4 || ''}` : routing.network.wallet,
            method: chosenMethod,
            paymentUrl: null,
            promoCode: cleanPromo,
            status: 'failed',
            failureCode: fCode,
            failureReason: fReason,
            cardBrand: data.intent.cardBrand ?? cardBrand ?? null,
            cardLast4: data.intent.cardLast4 ?? cardLast4 ?? null,
            liveGateway: Boolean(data.liveGateway),
          });
        }
        showFeedback({
          tone: fCode === 'insufficient_funds' ? 'insufficient_funds' : 'error',
          title: getFailureHeadline(fCode),
          message: fReason,
          txRef: data.intent?.txRef,
          amount: amt,
          currency: activeCurrency,
          failureCode: fCode,
        });
        showToast(`${getFailureHeadline(fCode)}: ${fReason}`);
        return;
      }

      // Immediately clear raw card details from memory once submitted
      if (chosenMethod === 'card') {
        setCardNumber('');
        setCardCvv('');
        setCardExpiry('');
        setCardErrors({});
      }

      setStkIntent({
        txRef: data.intent.txRef,
        amount: amt,
        currency: activeCurrency,
        network:
          chosenMethod === 'card'
            ? `${data.intent.cardBrand || cardBrand || 'Card'} •••• ${data.intent.cardLast4 || cardLast4 || ''}`
            : routing.network.wallet,
        method: chosenMethod,
        paymentUrl: data.intent.paymentUrl ?? null,
        promoCode: cleanPromo,
        status: data.intent.status,
        failureCode: data.intent.failureCode ?? null,
        failureReason: data.intent.failureReason ?? null,
        cardBrand: data.intent.cardBrand ?? cardBrand ?? null,
        cardLast4: data.intent.cardLast4 ?? cardLast4 ?? null,
        liveGateway: Boolean(data.liveGateway),
      });

      const pendingMessage =
        data.message ||
        (chosenMethod === 'card'
          ? data.intent.paymentUrl
            ? `Card checkout started for ${activeCurrency} ${amt.toLocaleString()}. Complete 3D-Secure verification to finish.`
            : `Card payment submitted for ${activeCurrency} ${amt.toLocaleString()}. Awaiting bank confirmation.`
          : `USSD Push sent to ${normalizedUssdPhone || session.phone}. Enter your Mobile Money PIN to confirm.`);

      showFeedback({
        tone: 'pending',
        title: chosenMethod === 'card' ? 'Card Checkout Started' : 'Awaiting Mobile Money PIN',
        message: pendingMessage,
        txRef: data.intent.txRef,
        amount: amt,
        currency: activeCurrency,
      });
      showToast(pendingMessage);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach payment gateway. Please try again.';
      const isNoFunds = /insufficient|no\s*fund|low\s*balance/i.test(msg);
      showFeedback({
        tone: isNoFunds ? 'insufficient_funds' : 'error',
        title: isNoFunds ? 'Insufficient Funds on Account' : 'Deposit Failed',
        message: msg,
        amount: amt,
        currency: activeCurrency,
        failureCode: isNoFunds ? 'insufficient_funds' : 'gateway_error',
      });
      showToast(msg);
    } finally {
      setDepBusy(false);
    }
  };

  const handleSimulateWebhookOutcome = async (
    outcome: 'completed' | 'insufficient_funds' | 'failed'
  ) => {
    if (!stkIntent || stkIntent.liveGateway || !import.meta.env.DEV) return;
    try {
      const payload =
        outcome === 'completed'
          ? { txRef: stkIntent.txRef, status: 'completed' }
          : outcome === 'insufficient_funds'
            ? {
                txRef: stkIntent.txRef,
                status: 'insufficient_funds',
                reason: 'Insufficient funds on your account. Please top up and try again.',
              }
            : {
                txRef: stkIntent.txRef,
                status: 'declined',
                reason: 'Transaction was declined by your bank or mobile provider.',
              };
      const res = await fetch('/api/payments/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeReadJson<{ error?: string }>(res).catch(() => ({ error: undefined }));
      if (!res.ok) throw new Error(data.error || 'Webhook failed');
      await pollIntentStatus(stkIntent, false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Confirmation failed');
    }
  };

  const handleWithdraw = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const amt = Number(wdAmount);
      localEngine.withdraw(amt, wdNetwork, wdAccount);
      refreshAll();
      showToast(
        amt <= instantLimitLocal
          ? sw
            ? `Pesa ${session.currency} ${amt.toLocaleString()} imetumwa papo hapo (Instant Payout)!`
            : `${session.currency} ${amt.toLocaleString()} sent via Instant Payout!`
          : sw
            ? `Ombi la kutoa ${session.currency} ${amt.toLocaleString()} limepokelewa!`
            : `Withdrawal request of ${session.currency} ${amt.toLocaleString()} received!`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Withdrawal failed');
    }
  };

  const handleSwitchCurrency = (targetCurrency: string) => {
    try {
      localEngine.switchUserCurrency(targetCurrency, session.country);
      setStkIntent(null);
      refreshAll();
      showToast(sw ? `Sarafu imebadilishwa kuwa ${targetCurrency}` : `Account currency switched to ${targetCurrency}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : sw ? 'Imeshindikana kubadili sarafu' : 'Failed to switch currency');
    }
  };

  const handleClaimCashback = () => {
    try {
      const amt = localEngine.claimWeeklyCashback();
      refreshAll();
      showToast(
        sw
          ? `Hongera! Cashback ${session.currency} ${amt.toLocaleString()} imewekwa!`
          : `Cashback ${session.currency} ${amt.toLocaleString()} credited!`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : sw ? 'Cashback haipatikani bado' : 'Cashback not available yet');
    }
  };

  const handleApplyCoolOff = (days: number) => {
    try {
      const until = new Date(Date.now() + days * 86_400_000).toISOString();
      localEngine.saveResponsibleLimits({
        ...limits,
        coolOffUntil: until,
      });
      refreshAll();
      showToast(
        sw
          ? `Mapumziko ya siku ${days} yamewashwa hadi ${TimeFormatter.statementDate(until)}.`
          : `Cool-off activated for ${days} day(s) until ${TimeFormatter.statementDate(until)}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Failed');
    }
  };

  const handleApplySelfExclusion = (days: number | 'permanent') => {
    try {
      if (days === 'permanent') {
        if (!confirmPermanentExclusion) {
          showToast(sw ? 'Thibitisha kwanza kisanduku cha uamuzi wa kudumu.' : 'Please confirm the permanent self-exclusion checkbox first.');
          return;
        }
        localEngine.saveResponsibleLimits({
          ...limits,
          permanentSelfExcluded: true,
          selfExcludedUntil: null,
        });
        setConfirmPermanentExclusion(false);
        refreshAll();
        showToast(sw ? 'Self-Exclusion ya kudumu imewashwa.' : 'Permanent self-exclusion has been activated.');
        return;
      }
      const until = new Date(Date.now() + days * 86_400_000).toISOString();
      localEngine.saveResponsibleLimits({
        ...limits,
        selfExcludedUntil: until,
      });
      refreshAll();
      showToast(
        sw
          ? `Kujizuia (Self-Exclusion) kumeamilishwa hadi ${TimeFormatter.statementDate(until)}.`
          : `Self-exclusion activated until ${TimeFormatter.statementDate(until)}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Failed');
    }
  };

  const exportCsv = () => {
    const csv = StatementHelper.toCsv(statements);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `winpari_statement_${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const parsedDepAmount = Number(depAmount);
  const hasValidDepAmount =
    Number.isFinite(parsedDepAmount) &&
    Math.round(parsedDepAmount) >= countryLimits.minDeposit &&
    Math.round(parsedDepAmount) <= countryLimits.maxDeposit;
  const roundedDepAmount = Number.isFinite(parsedDepAmount) ? Math.max(0, Math.round(parsedDepAmount)) : 0;
  const depOutOfBoundsMessage =
    depAmount.trim() !== '' && !hasValidDepAmount
      ? sw
        ? `Kiasi kiwe kati ya ${activeCurrency} ${MoneyFormatter.intComma(countryLimits.minDeposit)} na ${MoneyFormatter.intComma(countryLimits.maxDeposit)}.`
        : `Enter between ${activeCurrency} ${MoneyFormatter.intComma(countryLimits.minDeposit)} and ${MoneyFormatter.intComma(countryLimits.maxDeposit)}.`
      : null;

  const carrierCatalog = useMemo(
    () =>
      country.code === 'UG'
        ? [
            { name: 'MTN MoMo', hint: '077 / 078 / 076' },
            { name: 'Airtel Money', hint: '070 / 075 / 074' },
          ]
        : [
            { name: 'M-Pesa', hint: '074 / 075 / 076' },
            { name: 'Mixx by Yas', hint: '071 / 065 / 067' },
            { name: 'Airtel Money', hint: '078 / 068 / 069' },
            { name: 'HaloPesa', hint: '062' },
          ],
    [country.code]
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-3 py-4 pb-28 sm:px-5 lg:pb-10">
      {/* Balance Hero + Multi-Currency Switcher */}
      <section className="wp-card relative overflow-hidden rounded-2xl border-[var(--wp-primary)]/20 bg-gradient-to-br from-[#00D982]/14 via-[var(--wp-card)] to-[var(--wp-surface)] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
              {sw ? 'Salio Halisi' : 'Available Balance'}
            </div>
            <div className="mt-1 text-3xl font-black tracking-tight text-[var(--wp-success)] tabular-nums">
              {MoneyFormatter.money(wallet?.balance ?? 0, session.currency)}
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--wp-text)]">
              <span>{country.flag}</span>
              <span>{country.countryName}</span>
            </span>
            <span className="text-[var(--wp-border)]">·</span>
            <select
              aria-label="Account Currency"
              value={session.currency}
              onChange={(e) => handleSwitchCurrency(e.target.value)}
              className="min-h-[36px] rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-extrabold text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
            >
              {SUPPORTED_CURRENCIES.map((cur) => (
                <option key={cur.code} value={cur.code}>
                  {cur.code} · {cur.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[var(--wp-border)]/70 pt-3 text-xs text-[var(--wp-muted)] tabular-nums">
          <span>
            {sw ? 'Salio la Bonus:' : 'Bonus Balance:'}{' '}
            <strong className="text-[var(--wp-gold)]">
              {MoneyFormatter.money(wallet?.bonusBalance ?? 0, session.currency)}
            </strong>
          </span>
          <span className="text-[var(--wp-border)]">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span>{sw ? 'Njia Kuu:' : 'Primary Method:'}</span>
            <PaymentLogoBadge provider={routing.network.wallet} size="xs" />
            <strong className="text-[var(--wp-text)]">{routing.network.wallet}</strong>
          </span>
          <span className="text-[var(--wp-border)]">·</span>
          <span>
            {sw ? 'Ukomo wa Papo Hapo:' : 'Instant Limit:'}{' '}
            <strong className="text-[var(--wp-success)]">
              {isKycVerified ? 'KYC Verified' : 'Standard'} ({MoneyFormatter.money(instantLimitLocal, session.currency)})
            </strong>
          </span>
        </div>

        {/* Weekly Cashback Claim Strip */}
        <div className="no-print mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--wp-border)]/70 pt-3 text-xs">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0 text-[#EAB308]" />
            <div>
              <span className="font-bold text-[var(--wp-text)]">Weekly Cashback ({cashbackQuote.pct}%)</span>
              <span className="mx-1.5 text-[var(--wp-muted)]">·</span>
              <span className="text-[var(--wp-muted)]">
                {cashbackQuote.alreadyClaimed
                  ? sw ? 'Tayari umedai wiki hii' : 'Already claimed this week'
                  : cashbackQuote.eligible
                    ? `${sw ? 'Inapatikana:' : 'Available:'} ${MoneyFormatter.money(cashbackQuote.cashbackAmount, session.currency)}`
                    : sw ? 'Cheza mechi zaidi kupata marejesho' : 'Place settled bets to unlock weekly net-loss cashback'}
              </span>
            </div>
          </div>
          {cashbackQuote.eligible && (
            <button
              type="button"
              onClick={handleClaimCashback}
              className="shrink-0 rounded-lg bg-[#EAB308] px-3 py-1.5 text-xs font-extrabold text-[#2D1B06] transition hover:brightness-105"
            >
              {sw ? 'Dai Sasa' : 'Claim Now'}
            </button>
          )}
        </div>
      </section>

      {/* Tabs */}
      <nav className="no-print grid grid-cols-4 gap-1.5 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-1" aria-label="Wallet sections">
        {[
          { id: 'deposit' as const, label: sw ? 'Weka' : 'Deposit' },
          { id: 'withdraw' as const, label: sw ? 'Toa' : 'Withdraw' },
          { id: 'history' as const, label: sw ? 'Taarifa' : 'History' },
          { id: 'limits' as const, label: sw ? 'Vikomo' : 'Limits' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[42px] whitespace-nowrap rounded-lg text-xs font-extrabold transition ${
              tab === t.id
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)] shadow-sm'
                : 'text-[var(--wp-muted)] hover:bg-[var(--wp-surface-variant)]/50 hover:text-[var(--wp-text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <WalletBucketsCard onTransferred={() => void pullServerSnapshot?.()} />

      {tab === 'deposit' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Column: Cashier Deposit Panel */}
          <div className="wp-card lg:col-span-7 rounded-2xl p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--wp-border)] pb-3.5">
              <div>
                <h1 className="text-base font-extrabold tracking-tight text-[var(--wp-text)]">
                  {sw ? 'Weka Pesa Kwenye Akaunti' : 'Fund Your Account'}
                </h1>
                <p className="mt-0.5 text-xs text-[var(--wp-muted)]">
                  {country.flag} {country.countryName} · {supportsUssd ? 'Mobile Money, Card, Agent & TRON' : 'Card, Country Agent & TRON (TRC-20)'}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-success)]">
                <Lock className="h-3.5 w-3.5" />
                {sw ? 'Salama' : 'SSL Secured'}
              </span>
            </div>

            {/* Step 1: Payment Method */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                {sw ? '1. Njia ya Malipo' : '1. Payment Method'}
              </div>

              {supportsUssd ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUseTronDeposit(false);
                      setUseAgentDeposit(false);
                      setDepositMethod('ussd');
                    }}
                    aria-pressed={!useTronDeposit && !useAgentDeposit && depositMethod === 'ussd'}
                    className={`flex min-h-[62px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      !useTronDeposit && !useAgentDeposit && depositMethod === 'ussd'
                        ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/12 text-[var(--wp-text)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-surface-2)]/70 text-[var(--wp-muted)] hover:border-[var(--wp-primary)]/35'
                    }`}
                  >
                    <PaymentLogoBadge
                      provider={country.code === 'UG' ? 'MTN MoMo' : routing.network.wallet || 'Mixx by Yas'}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold text-[var(--wp-text)]">Mobile Money</span>
                        {!useTronDeposit && !useAgentDeposit && depositMethod === 'ussd' && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--wp-primary)]" />
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--wp-muted)]">
                        {sw ? 'USSD · Ada 0%' : 'Instant USSD · 0%'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setUseTronDeposit(false);
                      setUseAgentDeposit(false);
                      setDepositMethod('card');
                    }}
                    aria-pressed={!useTronDeposit && !useAgentDeposit && depositMethod === 'card'}
                    className={`flex min-h-[62px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      !useTronDeposit && !useAgentDeposit && depositMethod === 'card'
                        ? 'border-[#EAB308] bg-[#EAB308]/10 text-[var(--wp-text)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-bg)]/60 text-[var(--wp-muted)] hover:border-[var(--wp-text)]/30'
                    }`}
                  >
                    <PaymentLogoBadge provider="Mastercard" size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold text-[var(--wp-text)]">Card / Visa</span>
                        {!useTronDeposit && !useAgentDeposit && depositMethod === 'card' && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#EAB308]" />
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--wp-muted)]">
                        {sw ? 'Kadi · Abliner' : 'Debit / Credit'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setUseTronDeposit(false);
                      setUseAgentDeposit(true);
                    }}
                    aria-pressed={useAgentDeposit}
                    className={`flex min-h-[62px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      useAgentDeposit
                        ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/12 text-[var(--wp-text)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-bg)]/60 text-[var(--wp-muted)] hover:border-[var(--wp-primary)]/40'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--wp-primary)]/15 text-[var(--wp-primary)]">
                      <UserCheck className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold text-[var(--wp-text)]">
                          {sw ? 'Wakala wa Nchi' : 'Country Agent'}
                        </span>
                        {useAgentDeposit && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--wp-primary)]" />}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--wp-muted)]">
                        {country.flag} Local Transfer · Screenshot
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setUseAgentDeposit(false);
                      setUseTronDeposit(true);
                    }}
                    aria-pressed={useTronDeposit}
                    className={`flex min-h-[62px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      useTronDeposit
                        ? 'border-[#FF3B5C] bg-[#EF0027]/10 text-[var(--wp-text)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-bg)]/60 text-[var(--wp-muted)] hover:border-[var(--wp-text)]/30'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EF0027]/15 text-[#FF3B5C]">
                      <TronMark className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold text-[var(--wp-text)]">TRON (TRC-20)</span>
                        {useTronDeposit && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#FF3B5C]" />}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--wp-muted)]">
                        USDT / TRX · Proof
                      </div>
                    </div>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => {
                      setUseTronDeposit(false);
                      setUseAgentDeposit(false);
                      setDepositMethod('card');
                    }}
                    aria-pressed={!useTronDeposit && !useAgentDeposit}
                    className={`flex min-h-[60px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      !useTronDeposit && !useAgentDeposit
                        ? 'border-[#EAB308] bg-[#EAB308]/10 text-[var(--wp-text)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-bg)]/60 text-[var(--wp-muted)] hover:border-[var(--wp-text)]/30'
                    }`}
                  >
                    <PaymentLogoBadge provider="Mastercard" size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold text-[var(--wp-text)]">Card / Visa</span>
                        {!useTronDeposit && !useAgentDeposit && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#EAB308]" />
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--wp-muted)]">
                        Debit & Credit Card
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setUseTronDeposit(false);
                      setUseAgentDeposit(true);
                    }}
                    aria-pressed={useAgentDeposit}
                    className={`flex min-h-[60px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      useAgentDeposit
                        ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/12 text-[var(--wp-text)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-bg)]/60 text-[var(--wp-muted)] hover:border-[var(--wp-primary)]/40'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--wp-primary)]/15 text-[var(--wp-primary)]">
                      <UserCheck className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold text-[var(--wp-text)]">Country Agent</span>
                        {useAgentDeposit && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--wp-primary)]" />}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--wp-muted)]">
                        {country.flag} Bank / Wallet Proof
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setUseAgentDeposit(false);
                      setUseTronDeposit(true);
                    }}
                    aria-pressed={useTronDeposit}
                    className={`flex min-h-[60px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                      useTronDeposit
                        ? 'border-[#FF3B5C] bg-[#EF0027]/10 text-[var(--wp-text)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-bg)]/60 text-[var(--wp-muted)] hover:border-[var(--wp-text)]/30'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EF0027]/15 text-[#FF3B5C]">
                      <TronMark className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-bold text-[var(--wp-text)]">TRON (TRC-20)</span>
                        {useTronDeposit && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#FF3B5C]" />}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-[var(--wp-muted)]">
                        USDT / TRX · Proof
                      </div>
                    </div>
                  </button>
                </div>
              )}

              {useAgentDeposit && (
                <div className="pt-2">
                  <AgentDepositPanel
                    activeCurrency={activeCurrency}
                    initialAmount={depAmount}
                    initialPromo={depPromo}
                    onSuccessRefresh={() => {
                      refreshAll();
                    }}
                  />
                </div>
              )}

              {useTronDeposit && (
                <div className="pt-2">
                  <TronDepositPanel
                    activeCurrency={activeCurrency}
                    initialAmount={depAmount}
                    initialPromo={depPromo}
                    onSuccessRefresh={() => {
                      refreshAll();
                    }}
                  />
                </div>
              )}

              {!useTronDeposit && !useAgentDeposit && supportsUssd && depositMethod === 'ussd' && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--wp-muted)]">
                      {sw ? 'Mitandao Inayokubaliwa' : 'Supported Networks'}
                    </span>
                    <span className="font-semibold text-[var(--wp-success)]">
                      {sw ? 'Imetambuliwa:' : 'Detected:'} {routing.network.name} ({routing.network.wallet})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {carrierCatalog.map((prov) => {
                      const isSelected = routing.network.wallet
                        .toLowerCase()
                        .includes(prov.name.split(' ')[0].toLowerCase());
                      return (
                        <div
                          key={prov.name}
                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                            isSelected
                              ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/12 text-[var(--wp-text)] font-bold'
                              : 'border-[var(--wp-border)]/70 bg-[var(--wp-surface-2)]/50 text-[var(--wp-muted)]'
                          }`}
                        >
                          <PaymentLogoBadge provider={prov.name} size="xs" />
                          <div className="min-w-0 leading-tight">
                            <div className="truncate text-[11px] font-bold">{prov.name}</div>
                            <div className="truncate text-[9px] opacity-75 tabular-nums">{prov.hint}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Prominent Deposit Feedback Banner (Success / Insufficient Funds / Failed / Pending) */}
            {depositFeedback && (
              <div
                ref={feedbackRef}
                role={depositFeedback.tone === 'error' || depositFeedback.tone === 'insufficient_funds' ? 'alert' : 'status'}
                aria-live="polite"
                className={`rounded-xl border p-4 space-y-2.5 ${
                  depositFeedback.tone === 'success'
                    ? 'border-emerald-500/45 bg-emerald-500/10'
                    : depositFeedback.tone === 'insufficient_funds'
                      ? 'border-amber-500/50 bg-amber-500/12'
                      : depositFeedback.tone === 'error'
                        ? 'border-rose-500/50 bg-rose-500/10'
                        : 'border-[#EAB308]/45 bg-[#EAB308]/10'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {depositFeedback.tone === 'success' ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                    ) : depositFeedback.tone === 'insufficient_funds' ? (
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                    ) : depositFeedback.tone === 'error' ? (
                      <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                    ) : (
                      <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-[#EAB308]" />
                    )}
                    <div className="space-y-0.5">
                      <div
                        className={`text-sm font-extrabold ${
                          depositFeedback.tone === 'success'
                            ? 'text-[var(--wp-success-text)]'
                            : depositFeedback.tone === 'insufficient_funds'
                              ? 'text-[var(--wp-warning-text)]'
                              : depositFeedback.tone === 'error'
                                ? 'text-[var(--wp-error-text)]'
                                : 'text-[var(--wp-gold-text)]'
                        }`}
                      >
                        {depositFeedback.title}
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--wp-text)]/90">
                        {depositFeedback.message}
                      </p>
                      {depositFeedback.txRef && (
                        <div className="pt-0.5 font-mono text-[11px] text-[var(--wp-muted)]">
                          Ref: {depositFeedback.txRef}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDepositFeedback(null)}
                    className="shrink-0 text-[11px] font-bold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                  >
                    Dismiss
                  </button>
                </div>

                {depositFeedback.tone === 'success' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => navigate('home')}
                      className="wp-btn-primary rounded-lg px-3.5 py-2 text-xs"
                    >
                      Start Betting
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDepositFeedback(null);
                        setStkIntent(null);
                      }}
                      className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3.5 py-2 text-xs font-bold text-[var(--wp-text)]"
                    >
                      New Deposit
                    </button>
                  </div>
                )}

                {(depositFeedback.tone === 'insufficient_funds' || depositFeedback.tone === 'error') && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {supportsUssd && depositMethod === 'card' && (
                      <button
                        type="button"
                        onClick={() => {
                          setDepositMethod('ussd');
                          setDepositFeedback(null);
                        }}
                        className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3.5 py-2 text-xs font-bold text-[var(--wp-text)] hover:border-[var(--wp-primary)]"
                      >
                        Switch to Mobile Money
                      </button>
                    )}
                    {depositMethod === 'ussd' && !cardBlocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setDepositMethod('card');
                          setDepositFeedback(null);
                        }}
                        className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3.5 py-2 text-xs font-bold text-[var(--wp-text)] hover:border-[#EAB308]"
                      >
                        Try Mastercard / Card
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDepositFeedback(null)}
                      className="wp-btn-primary rounded-lg px-3.5 py-2 text-xs"
                    >
                      Try Again
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Step 2: Account / Phone or Mastercard Details */}
            {!useTronDeposit && !useAgentDeposit && (
              <form onSubmit={handleAblinerDeposit} className="space-y-5">
            {supportsUssd && depositMethod === 'ussd' ? (
              <div className="space-y-1.5 border-t border-[var(--wp-border)]/70 pt-4">
                <div className="flex items-center justify-between">
                  <label htmlFor="wp-deposit-phone" className="text-xs font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                    2. Mobile Money Number
                  </label>
                  <span className="text-[11px] text-[var(--wp-muted)] tabular-nums">
                    {country.flag} {country.dialPrefix.startsWith('+') ? country.dialPrefix : `+${country.dialPrefix}`}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <Smartphone className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--wp-muted)]" />
                  <input
                    id="wp-deposit-phone"
                    type="tel"
                    inputMode="tel"
                    value={ussdPhone}
                    onChange={(e) => setUssdPhone(e.target.value)}
                    placeholder={country.placeholder}
                    className="wp-input wp-tabular h-11 w-full rounded-xl pl-9 pr-3 text-sm font-bold tracking-wide"
                  />
                </div>
                <p className="text-[11px] text-[var(--wp-muted)]">
                  A secure USSD prompt will be sent directly to your {routing.network.wallet} phone to enter your PIN.
                </p>
              </div>
            ) : (
              (() => {
                const rawDigits = cardNumber.replace(/\D/g, '');
                const detectedBrand = detectCardBrand(rawDigits);
                const previewPan =
                  rawDigits.length > 0
                    ? `${formatCardNumber(rawDigits)}${'•••• •••• •••• ••••'.slice(formatCardNumber(rawDigits).length)}`
                    : '•••• •••• •••• ••••';
                return (
                  <div className="space-y-4 border-t border-[var(--wp-border)]/70 pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                        2. Mastercard / Card Details
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--wp-muted)]">
                        <Lock className="h-3 w-3 text-emerald-400" />
                        <span>{detectedBrand}</span>
                      </span>
                    </div>

                    {/* Interactive Card Preview */}
                    <div className="relative overflow-hidden rounded-2xl border border-[#00D982]/25 bg-gradient-to-br from-[#192F23] via-[#101D16] to-[#080D0B] p-4 text-white shadow-lg shadow-black/40 sm:p-5">
                      <div className="flex items-center justify-between">
                        {/* EMV Chip */}
                        <div className="h-7 w-10 rounded-md border border-[#EAB308]/40 bg-gradient-to-br from-[#FDE68A]/70 via-[#EAB308]/40 to-[#92400E]/60" />
                        {/* Brand Mark */}
                        {detectedBrand === 'Visa' ? (
                          <span className="text-lg font-black italic tracking-wider text-sky-300">VISA</span>
                        ) : (
                          <div className="flex items-center" aria-label="Mastercard">
                            <span className="h-7 w-7 rounded-full bg-[#EB001B]/95" />
                            <span className="-ml-2.5 h-7 w-7 rounded-full bg-[#F79E1B]/90" />
                          </div>
                        )}
                      </div>

                      <div className="mt-5 font-mono text-base font-bold tracking-[0.18em] text-white/95 tabular-nums sm:text-lg">
                        {previewPan}
                      </div>

                      <div className="mt-4 flex items-end justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-[10px] font-medium text-white/50">Cardholder</div>
                          <div className="truncate text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
                            {cardHolder.trim() || 'YOUR FULL NAME'}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-[10px] font-medium text-white/50">Expires</div>
                          <div className="font-mono text-xs font-bold tracking-wider text-white/90 tabular-nums sm:text-sm">
                            {cardExpiry || 'MM/YY'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Cardholder Name */}
                    <div className="space-y-1">
                      <label htmlFor="wp-card-holder" className="text-xs font-bold text-[var(--wp-text)]">
                        Cardholder Name
                      </label>
                      <input
                        id="wp-card-holder"
                        type="text"
                        autoComplete="cc-name"
                        value={cardHolder}
                        onChange={(e) => {
                          setCardHolder(e.target.value);
                          if (cardErrors.holder) setCardErrors((prev) => ({ ...prev, holder: undefined }));
                        }}
                        placeholder="e.g. John Doe"
                        className={`h-11 w-full rounded-xl border bg-[var(--wp-bg)] px-3.5 text-sm font-semibold uppercase tracking-wide text-[var(--wp-text)] placeholder:normal-case placeholder:tracking-normal focus:outline-none ${
                          cardErrors.holder
                            ? 'border-rose-500 focus:border-rose-500'
                            : 'border-[var(--wp-border)] focus:border-[var(--wp-primary)]'
                        }`}
                      />
                      {cardErrors.holder && (
                        <p className="text-[11px] font-semibold text-rose-400" role="alert">{cardErrors.holder}</p>
                      )}
                    </div>

                    {/* Card Number */}
                    <div className="space-y-1">
                      <label htmlFor="wp-card-number" className="text-xs font-bold text-[var(--wp-text)]">
                        Card Number
                      </label>
                      <div className="relative flex items-center">
                        <CreditCard className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--wp-muted)]" />
                        <input
                          id="wp-card-number"
                          type="text"
                          inputMode="numeric"
                          autoComplete="cc-number"
                          value={cardNumber}
                          onChange={(e) => {
                            setCardNumber(formatCardNumber(e.target.value));
                            if (cardErrors.number) setCardErrors((prev) => ({ ...prev, number: undefined }));
                          }}
                          placeholder="5412 3456 7890 1234"
                          maxLength={19}
                          className={`h-11 w-full rounded-xl border bg-[var(--wp-bg)] pl-9 pr-14 font-mono text-sm font-bold tracking-wider text-[var(--wp-text)] tabular-nums focus:outline-none ${
                            cardErrors.number
                              ? 'border-rose-500 focus:border-rose-500'
                              : 'border-[var(--wp-border)] focus:border-[var(--wp-primary)]'
                          }`}
                        />
                        <div className="pointer-events-none absolute right-3 flex items-center">
                          {detectedBrand === 'Visa' ? (
                            <span className="text-[11px] font-black italic text-sky-400">VISA</span>
                          ) : (
                            <span className="flex items-center">
                              <span className="h-4 w-4 rounded-full bg-[#EB001B]" />
                              <span className="-ml-1.5 h-4 w-4 rounded-full bg-[#F79E1B]" />
                            </span>
                          )}
                        </div>
                      </div>
                      {cardErrors.number && (
                        <p className="text-[11px] font-semibold text-rose-400" role="alert">{cardErrors.number}</p>
                      )}
                    </div>

                    {/* Expiry + CVV */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="wp-card-expiry" className="text-xs font-bold text-[var(--wp-text)]">
                          Expiry Date
                        </label>
                        <input
                          id="wp-card-expiry"
                          type="text"
                          inputMode="numeric"
                          autoComplete="cc-exp"
                          value={cardExpiry}
                          onChange={(e) => {
                            setCardExpiry(formatExpiry(e.target.value));
                            if (cardErrors.expiry) setCardErrors((prev) => ({ ...prev, expiry: undefined }));
                          }}
                          placeholder="MM/YY"
                          maxLength={5}
                          className={`h-11 w-full rounded-xl border bg-[var(--wp-bg)] px-3.5 font-mono text-sm font-bold tracking-wider text-[var(--wp-text)] tabular-nums focus:outline-none ${
                            cardErrors.expiry
                              ? 'border-rose-500 focus:border-rose-500'
                              : 'border-[var(--wp-border)] focus:border-[var(--wp-primary)]'
                          }`}
                        />
                        {cardErrors.expiry && (
                          <p className="text-[11px] font-semibold text-rose-400" role="alert">{cardErrors.expiry}</p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="wp-card-cvv" className="text-xs font-bold text-[var(--wp-text)]">
                          CVV / Security Code
                        </label>
                        <div className="relative flex items-center">
                          <input
                            id="wp-card-cvv"
                            type={showCvv ? 'text' : 'password'}
                            inputMode="numeric"
                            autoComplete="cc-csc"
                            value={cardCvv}
                            onChange={(e) => {
                              setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4));
                              if (cardErrors.cvv) setCardErrors((prev) => ({ ...prev, cvv: undefined }));
                            }}
                            placeholder="•••"
                            maxLength={4}
                            className={`h-11 w-full rounded-xl border bg-[var(--wp-bg)] pl-3.5 pr-10 font-mono text-sm font-bold tracking-widest text-[var(--wp-text)] tabular-nums focus:outline-none ${
                              cardErrors.cvv
                                ? 'border-rose-500 focus:border-rose-500'
                                : 'border-[var(--wp-border)] focus:border-[var(--wp-primary)]'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowCvv((v) => !v)}
                            aria-label={showCvv ? 'Hide CVV' : 'Show CVV'}
                            className="absolute right-2.5 flex h-7 w-7 items-center justify-center text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                          >
                            {showCvv ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        {cardErrors.cvv && (
                          <p className="text-[11px] font-semibold text-rose-400" role="alert">{cardErrors.cvv}</p>
                        )}
                      </div>
                    </div>

                    <p className="flex items-center gap-1.5 text-[11px] text-[var(--wp-muted)]">
                      <Shield className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span>
                        Your card number and CVV are never saved by WinPari. Only the last 4 digits appear on your receipt.
                      </span>
                    </p>
                  </div>
                );
              })()
            )}

            {/* Step 3: Deposit Amount */}
            <div className="space-y-2.5 border-t border-[var(--wp-border)]/70 pt-4">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="wp-deposit-amount" className="text-xs font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                  3. Deposit Amount
                </label>
                <span className="text-[11px] font-medium text-[var(--wp-muted)] tabular-nums">
                  {sw ? 'Kikomo:' : 'Range:'} {activeCurrency} {MoneyFormatter.intComma(countryLimits.minDeposit)} –{' '}
                  {MoneyFormatter.intComma(countryLimits.maxDeposit)}
                </span>
              </div>

              <div className="relative flex items-center">
                <input
                  id="wp-deposit-amount"
                  type="number"
                  min={countryLimits.minDeposit}
                  max={countryLimits.maxDeposit}
                  step="any"
                  value={depAmount}
                  onChange={(e) => setDepAmount(e.target.value)}
                  className="h-12 w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] pl-3.5 pr-16 text-lg font-extrabold text-[var(--wp-text)] tabular-nums focus:border-[var(--wp-primary)] focus:outline-none"
                />
                <span className="pointer-events-none absolute right-3.5 text-xs font-extrabold tracking-wide text-[var(--wp-muted)]">
                  {activeCurrency}
                </span>
              </div>

              {depOutOfBoundsMessage && (
                <p className="text-xs font-semibold text-[#EF4444]" role="alert">
                  {depOutOfBoundsMessage}
                </p>
              )}

              <div className="grid grid-cols-4 gap-2">
                {quickDepositAmounts.map((v) => {
                  const isActivePreset = roundedDepAmount === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setDepAmount(String(v))}
                      className={`min-h-[42px] rounded-lg border text-xs font-bold tabular-nums transition ${
                        isActivePreset
                          ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                          : 'border-[var(--wp-border)] bg-[var(--wp-surface-2)] text-[var(--wp-muted)] hover:border-[var(--wp-primary)]/40 hover:text-[var(--wp-text)]'
                      }`}
                    >
                      {MoneyFormatter.intComma(v)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Promo Code */}
            <div className="space-y-1.5 border-t border-[var(--wp-border)]/70 pt-4">
              <div className="flex items-center justify-between">
                <label htmlFor="wp-deposit-promo" className="text-xs font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                  {sw ? 'Msimbo wa Bonus (Hiari)' : 'Promo / Bonus Code (Optional)'}
                </label>
                {depPromo.trim() && (
                  <button
                    type="button"
                    onClick={() => setDepPromo('')}
                    className="text-[11px] font-semibold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                  >
                    {sw ? 'Futa' : 'Clear'}
                  </button>
                )}
              </div>
              <div className="relative flex items-center">
                <Tag className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--wp-muted)]" />
                <input
                  id="wp-deposit-promo"
                  type="text"
                  value={depPromo}
                  onChange={(e) => setDepPromo(e.target.value.toUpperCase())}
                  placeholder={sw ? 'Mfano: KARIBU au WIN100' : 'e.g. KARIBU or WIN100'}
                  className="h-10 w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] pl-9 pr-3 text-sm font-semibold uppercase tracking-wide text-[var(--wp-text)] placeholder:normal-case placeholder:tracking-normal focus:border-[var(--wp-primary)] focus:outline-none"
                />
              </div>
            </div>

            {(countryBlocked || (ussdBlocked && cardBlocked)) && (
              <div className="flex items-center gap-2 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs font-semibold text-[#EF4444]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {countryBlocked
                    ? sw
                      ? `Huduma za kuweka pesa kwa ${country.countryName} zimesimamishwa kwa muda.`
                      : `Deposits for ${country.countryName} are temporarily paused.`
                    : sw
                      ? 'Njia za malipo zimezimwa kwa muda na msimamizi.'
                      : 'All deposit payment methods are temporarily disabled.'}
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={
                depBusy ||
                activeCoolOff ||
                activeSelfExclusion ||
                countryBlocked ||
                disabledMethods.includes(supportsUssd ? depositMethod : 'card')
              }
              className="wp-btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              {depBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{sw ? 'Inaanzisha Malipo…' : 'Starting Secure Checkout…'}</span>
                </>
              ) : routing.method === 'card' ? (
                <>
                  <CreditCard className="h-4 w-4 shrink-0" />
                  <span>
                    {sw
                      ? `Lipa ${activeCurrency} ${MoneyFormatter.intComma(roundedDepAmount)} kwa Mastercard`
                      : `Continue to Mastercard (${activeCurrency} ${MoneyFormatter.intComma(roundedDepAmount)})`}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </>
              ) : (
                <>
                  <Smartphone className="h-4 w-4 shrink-0" />
                  <span>
                    {sw
                      ? `Weka ${activeCurrency} ${MoneyFormatter.intComma(roundedDepAmount)} · ${routing.network.wallet}`
                      : `Deposit ${activeCurrency} ${MoneyFormatter.intComma(roundedDepAmount)} via ${routing.network.wallet}`}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </>
              )}
            </button>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-[var(--wp-muted)]">
              <span className="inline-flex items-center gap-1">
                <Shield className="h-3.5 w-3.5 text-[var(--wp-success)]" />
                {sw ? 'Usimbaji wa 256-bit SSL' : '256-bit SSL encrypted'}
              </span>
              <span>·</span>
              <span>{sw ? 'Salio linaingia papo hapo' : 'Instant wallet credit'}</span>
              <span>·</span>
              <span>Abliner Verified</span>
            </div>
            </form>)}
          </div>

          {/* Right Column: Checkout Summary, Live Transaction Status & Bonus Rollover */}
          <aside className="lg:col-span-5 space-y-4">
            {/* Live STK / Checkout Status Tracker */}
            {stkIntent && (
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  stkIntent.status === 'failed'
                    ? stkIntent.failureCode === 'insufficient_funds'
                      ? 'border-amber-500/45 bg-amber-500/10'
                      : 'border-rose-500/45 bg-rose-500/10'
                    : stkIntent.status === 'completed'
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-[#EAB308]/40 bg-[var(--wp-surface)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2 border-b border-[var(--wp-border)]/70 pb-3">
                  <div className="flex items-center gap-2">
                    {stkIntent.status === 'pending' ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#EAB308]" />
                    ) : stkIntent.status === 'failed' ? (
                      stkIntent.failureCode === 'insufficient_funds' ? (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                      ) : (
                        <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                      )
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
                    )}
                    <div>
                      <div className="text-xs font-extrabold text-[var(--wp-text)]">
                        {stkIntent.status === 'pending'
                          ? 'Awaiting Authorization'
                          : stkIntent.status === 'failed'
                            ? getFailureHeadline(stkIntent.failureCode)
                            : 'Deposit Confirmed'}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--wp-muted)]">
                        Ref: {stkIntent.txRef}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                      stkIntent.status === 'completed'
                        ? 'bg-[#16A34A]/20 text-[var(--wp-success)]'
                        : stkIntent.status === 'failed'
                          ? stkIntent.failureCode === 'insufficient_funds'
                            ? 'bg-amber-500/20 text-[var(--wp-warning-text)]'
                            : 'bg-rose-500/20 text-[var(--wp-error-text)]'
                          : 'bg-[#EAB308]/20 text-[var(--wp-gold)]'
                    }`}
                  >
                    {stkIntent.status === 'failed' && stkIntent.failureCode === 'insufficient_funds'
                      ? 'no funds'
                      : stkIntent.status}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-[var(--wp-text)]">
                  {stkIntent.status === 'pending'
                    ? stkIntent.method === 'card'
                      ? stkIntent.paymentUrl
                        ? `Complete your ${stkIntent.cardBrand || 'card'} authorization of ${stkIntent.currency} ${stkIntent.amount.toLocaleString()} via 3D-Secure Checkout below.`
                        : `Your ${stkIntent.cardBrand || 'card'}${stkIntent.cardLast4 ? ` (•••• ${stkIntent.cardLast4})` : ''} deposit of ${stkIntent.currency} ${stkIntent.amount.toLocaleString()} is awaiting bank confirmation.`
                      : `Check your phone handset and enter your ${stkIntent.network} PIN to authorize ${stkIntent.currency} ${stkIntent.amount.toLocaleString()}.`
                    : stkIntent.status === 'failed'
                      ? stkIntent.failureReason ||
                        `Payment of ${stkIntent.currency} ${stkIntent.amount.toLocaleString()} failed or was cancelled.`
                      : `${stkIntent.currency} ${stkIntent.amount.toLocaleString()} has been credited to your wallet.`}
                </p>

                {stkIntent.status === 'pending' && stkIntent.method === 'card' && stkIntent.paymentUrl && (
                  <a
                    href={stkIntent.paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="wp-btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-xs"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open 3D-Secure Card Checkout</span>
                  </a>
                )}

                {stkIntent.status === 'pending' && (
                  <button
                    type="button"
                    disabled={checkingStatus}
                    onClick={() => void pollIntentStatus(stkIntent, true)}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] text-xs font-bold text-[var(--wp-text)] transition hover:border-[var(--wp-text)]/30 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                    <span>
                      {checkingStatus ? 'Checking payment status…' : 'Check Payment Status'}
                    </span>
                  </button>
                )}

                {import.meta.env.DEV && stkIntent.status === 'pending' && !stkIntent.liveGateway && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                      Test Payment Outcome
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleSimulateWebhookOutcome('completed')}
                        className="min-h-[36px] rounded-lg bg-emerald-600 px-2 text-[11px] font-extrabold text-white hover:bg-emerald-500"
                      >
                        Success
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSimulateWebhookOutcome('insufficient_funds')}
                        className="min-h-[36px] rounded-lg bg-amber-500 px-2 text-[11px] font-extrabold text-[#2D1B06] hover:bg-amber-400"
                      >
                        No Funds
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSimulateWebhookOutcome('failed')}
                        className="min-h-[36px] rounded-lg bg-rose-600 px-2 text-[11px] font-extrabold text-white hover:bg-rose-500"
                      >
                        Failed
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Checkout Summary Ledger */}
            <div className="wp-card rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between border-b border-[var(--wp-border)] pb-3">
                <h2 className="text-sm font-extrabold text-[var(--wp-text)]">
                  {sw ? 'Muhtasari wa Malipo' : 'Checkout Summary'}
                </h2>
                <PaymentLogoBadge provider={routing.network.wallet} size="sm" />
              </div>

              <dl className="space-y-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--wp-muted)]">{sw ? 'Njia' : 'Payment Channel'}</dt>
                  <dd className="font-bold text-[var(--wp-text)]">
                    {routing.network.name} · {routing.network.wallet}
                  </dd>
                </div>
                {routing.method === 'ussd' && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--wp-muted)]">{sw ? 'Namba ya Simu' : 'Mobile Number'}</dt>
                    <dd className="font-bold text-[var(--wp-text)]">{ussdPhone || session.phone}</dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--wp-muted)]">{sw ? 'Kiasi' : 'Deposit Amount'}</dt>
                  <dd className="font-bold text-[var(--wp-text)]">
                    {MoneyFormatter.money(roundedDepAmount, activeCurrency)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--wp-muted)]">{sw ? 'Ada ya Muamala' : 'Platform Fee'}</dt>
                  <dd className="font-bold text-[var(--wp-success)]">
                    {routing.method === 'card'
                      ? sw ? 'Inaonyeshwa kwenye kadi' : 'Card gateway rate'
                      : `${activeCurrency} 0.00 (Free)`}
                  </dd>
                </div>
                {depPromo.trim() && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--wp-muted)]">{sw ? 'Msimbo' : 'Promo Code'}</dt>
                    <dd className="font-bold text-[var(--wp-gold)]">{depPromo.trim()}</dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--wp-border)] pt-2.5 text-sm">
                  <dt className="font-bold text-[var(--wp-text)]">{sw ? 'Jumla ya Salio' : 'Wallet Credit'}</dt>
                  <dd className="font-black text-[var(--wp-success)]">
                    {MoneyFormatter.money(roundedDepAmount, activeCurrency)}
                  </dd>
                </div>
              </dl>

              <div className="border-t border-[var(--wp-border)]/70 pt-3 text-[11px] leading-relaxed text-[var(--wp-muted)]">
                {routing.method === 'card'
                  ? sw
                    ? 'Utakamilisha uthibitisho wa 3D Secure katika ukurasa salama wa Abliner Mastercard.'
                    : 'Card transactions open an Abliner 3D-Secure page and update your balance automatically upon confirmation.'
                  : sw
                    ? 'Hakuna ada za ziada kutoka WinPari. Salio linaongezeka punde tu unapoweka PIN yako.'
                    : 'Zero WinPari deposit fees. Funds reflect automatically inside your cash balance once you enter your Mobile Money PIN.'}
              </div>
            </div>

            {/* Active Bonus Rollover */}
            {bonusProgress.length > 0 && (
              <div className="wp-card rounded-2xl p-4 space-y-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[var(--wp-muted)]">
                  {sw ? 'Mzunguko wa Bonus (Rollover)' : 'Active Bonus Rollover'}
                </div>
                <div className="divide-y divide-[var(--wp-border)]/70">
                  {bonusProgress.map((bp) => {
                    const pct = Math.min(100, Math.round((bp.rolloverCompleted / (bp.rolloverRequired || 1)) * 100));
                    return (
                      <div key={bp.id} className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-1.5">
                        <div className="flex justify-between font-bold tabular-nums">
                          <span>{bp.title}</span>
                          <span className="text-[var(--wp-gold)]">{pct}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[var(--wp-surface-variant)]">
                          <div className="h-full bg-[#EAB308]" style={{ width: `${pct}%` }} />
                        </div>
                        {bp.status === 'active' && bp.rolloverCompleted >= bp.rolloverRequired && (
                          <button
                            type="button"
                            onClick={() => {
                              localEngine.releaseBonusToReal(bp.id);
                              refreshAll();
                              showToast(sw ? 'Bonus imehamishiwa kwenye salio halisi!' : 'Bonus released to cash balance!');
                            }}
                            className="wp-btn-primary mt-1 rounded-lg px-3 py-1.5 text-[11px]"
                          >
                            {sw ? 'Hamisha kwenda Salio Halisi' : 'Release to Cash Balance'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {tab === 'withdraw' && (
        <form onSubmit={handleWithdraw} className="wp-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="rounded-xl border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/10 p-3.5 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-extrabold text-[var(--wp-success)]">
              <Coins className="h-4 w-4" />
              <span>Instant Payout ({isKycVerified ? 'KYC Verified' : 'Standard'})</span>
            </div>
            <div className="text-[11px] text-[var(--wp-muted)]">
              {sw ? (
                <>
                  Maombi chini ya <strong>{MoneyFormatter.money(instantLimitLocal, session.currency)}</strong> yanatumwa papo hapo bila kusubiri!
                </>
              ) : (
                <>
                  Requests under <strong>{MoneyFormatter.money(instantLimitLocal, session.currency)}</strong> are processed automatically via Instant Payout!
                </>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold">
              {sw ? 'Njia / Mtandao wa Kupokea' : 'Withdrawal Method / Network'}
            </label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {[
                ...(supportsUssd
                  ? [
                      { value: 'M-Pesa', label: 'M-Pesa' },
                      { value: 'Mixx by Yas', label: 'Mixx by Yas' },
                      { value: 'Airtel Money', label: 'Airtel Money' },
                      { value: 'HaloPesa', label: 'HaloPesa' },
                      { value: 'MTN MoMo', label: 'MTN MoMo' },
                    ]
                  : []),
                { value: 'Mastercard / Bank Card', label: 'Mastercard' },
              ].map((opt) => {
                const active = wdNetwork === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setWdNetwork(opt.value)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'border-[var(--wp-gold)] bg-[var(--wp-gold)]/15 text-[var(--wp-text)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)] hover:border-[var(--wp-gold)]/40'
                    }`}
                  >
                    <PaymentLogoBadge provider={opt.value} size="xs" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <PaymentLogoBadge provider={wdNetwork} size="sm" />
              <select
                value={wdNetwork}
                onChange={(e) => setWdNetwork(e.target.value)}
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2.5 text-sm font-bold"
              >
                {supportsUssd && (
                  <>
                    <option value="M-Pesa">Vodacom M-Pesa</option>
                    <option value="Mixx by Yas">Tigo Mixx by Yas</option>
                    <option value="Airtel Money">Airtel Money</option>
                    <option value="HaloPesa">Halotel HaloPesa</option>
                    <option value="MTN MoMo">MTN Mobile Money (UG)</option>
                  </>
                )}
                <option value="Mastercard / Bank Card">Mastercard / Bank Card</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold">
              {wdNetwork === 'Mastercard / Bank Card'
                ? sw ? 'Namba ya Kadi / Akaunti' : 'Card / Account Number'
                : sw ? 'Namba ya Simu' : 'Phone Number'}
            </label>
            <input
              type="tel"
              value={wdAccount}
              onChange={(e) => setWdAccount(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2.5 text-sm font-bold"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold">
              {sw ? 'Kiasi' : 'Amount'} ({session.currency} {MoneyFormatter.intComma(countryLimits.minWithdrawal)} –{' '}
              {MoneyFormatter.intComma(countryLimits.maxWithdrawal)})
            </label>
            <input
              type="number"
              value={wdAmount}
              onChange={(e) => setWdAmount(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2.5 text-base font-black"
            />
          </div>
            <button
            type="submit"
            className="wp-btn-primary h-12 w-full rounded-xl text-sm"
          >
            {sw ? 'TOA PESA SASA' : 'WITHDRAW NOW'}
          </button>
        </form>
      )}

      {tab === 'history' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--wp-muted)]">
              {sw ? 'Miamala & Kodi' : 'Transactions & Tax'} ({statements.length})
            </span>
            {statements.length > 0 && (
              <div className="no-print flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-1.5 text-xs font-bold"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {sw ? 'Chapisha (PDF)' : 'Print / PDF'}
                </button>
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-1.5 text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5" />
                  {sw ? 'Pakua CSV' : 'Export CSV'}
                </button>
              </div>
            )}
          </div>

          {statements.length === 0 ? (
            <div className="wp-card rounded-2xl p-6 text-center text-sm text-[var(--wp-muted)]">
              {sw ? 'Hakuna miamala bado.' : 'No transactions yet.'}
            </div>
          ) : (
            <div className="wp-card divide-y divide-[var(--wp-border)] overflow-hidden rounded-2xl">
              {statements.map((st) => (
                <div key={st.id} className="flex items-center justify-between p-3 text-xs">
                  <div>
                    <div className="font-bold">{StatementHelper.typeLabel(st.type, lang)}</div>
                    <div className="text-[11px] text-[var(--wp-muted)]">
                      {st.description || st.reference || ''} · {TimeFormatter.statementDate(st.createdAt)}
                    </div>
                  </div>
                  <span className={`font-black ${st.amount >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                    {MoneyFormatter.signedAmount(st.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'limits' && (
        <div className="space-y-4">
          {(activeSelfExclusion || activeCoolOff) && (
            <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-3.5 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-black text-[#EF4444]">
                <Lock className="h-4 w-4" />
                {limits.permanentSelfExcluded
                  ? sw ? 'Akaunti Imejizuia Kudumu (Permanent Self-Exclusion)' : 'Permanent Self-Exclusion Active'
                  : activeSelfExclusion
                    ? sw ? 'Kipindi cha Self-Exclusion Kinaendelea' : 'Self-Exclusion Period Active'
                    : sw ? 'Kipindi cha Mapumziko (Cool-Off) Kinaendelea' : 'Cool-Off Period Active'}
              </div>
              <p className="text-[var(--wp-muted)]">
                {limits.permanentSelfExcluded
                  ? sw
                    ? 'Amana na michezo yote imezuiwa kabisa. Unaweza kutoa salio lililobaki pekee.'
                    : 'All deposits and wagering are permanently disabled. Withdrawals remain available.'
                  : sw
                    ? `Amana na kuweka dau vimezuiwa hadi ${TimeFormatter.statementDate(limits.selfExcludedUntil || limits.coolOffUntil || '')}.`
                    : `Deposits and wagering are locked until ${TimeFormatter.statementDate(limits.selfExcludedUntil || limits.coolOffUntil || '')}.`}
              </p>
            </div>
          )}

          <div className="wp-card rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 font-extrabold text-sm">
              <Shield className="h-4 w-4 text-[var(--wp-success)]" />
              {sw ? 'Vikomo vya Amana, Hasara na Muda' : 'Responsible Gaming Limits & Reminders'}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold">
                  {sw ? `Kikomo cha Amana kwa Siku (${session.currency})` : `Daily Deposit Limit (${session.currency})`}
                </label>
                <input
                  type="number"
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(e.target.value)}
                  placeholder="Unlimited"
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">
                  {sw ? `Kikomo cha Amana kwa Wiki (${session.currency})` : `Weekly Deposit Limit (${session.currency})`}
                </label>
                <input
                  type="number"
                  value={weeklyLimit}
                  onChange={(e) => setWeeklyLimit(e.target.value)}
                  placeholder="Unlimited"
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold">
                  {sw ? `Kikomo cha Hasara kwa Siku (${session.currency})` : `Daily Net Loss Limit (${session.currency})`}
                </label>
                <input
                  type="number"
                  value={dailyLossLimit}
                  onChange={(e) => setDailyLossLimit(e.target.value)}
                  placeholder="Unlimited"
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-[#38BDF8]" />
                  {sw ? 'Kikumbusho cha Muda wa Kikao' : 'Session Time Reminder'}
                </label>
                <select
                  value={sessionReminder}
                  onChange={(e) => setSessionReminder(e.target.value)}
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm font-bold"
                >
                  <option value="">{sw ? 'Imezimwa (Off)' : 'Off'}</option>
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="60">60 min (1 hour)</option>
                  <option value="120">120 min (2 hours)</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                try {
                  localEngine.saveResponsibleLimits({
                    ...limits,
                    dailyDepositLimit: dailyLimit && Number(dailyLimit) > 0 ? Number(dailyLimit) : null,
                    weeklyDepositLimit: weeklyLimit && Number(weeklyLimit) > 0 ? Number(weeklyLimit) : null,
                    dailyLossLimit: dailyLossLimit && Number(dailyLossLimit) > 0 ? Number(dailyLossLimit) : null,
                    sessionReminderMinutes: sessionReminder ? Number(sessionReminder) : null,
                  });
                  refreshAll();
                  showToast(sw ? 'Vikomo na vikumbusho vimehifadhiwa!' : 'Limits & reminders saved!');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Failed to save limits');
                }
              }}
              className="wp-btn-primary min-h-[44px] w-full rounded-xl py-2.5 text-xs"
            >
              {sw ? 'HIFADHI VIKOMO' : 'SAVE LIMITS & REMINDERS'}
            </button>
          </div>

          {/* Cool-Off Periods */}
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
            <div className="text-sm font-extrabold">
              {sw ? 'Mapumziko ya Muda Mfupi (Cool-Off)' : 'Take a Break (Cool-Off)'}
            </div>
            <p className="text-xs text-[var(--wp-muted)]">
              {sw
                ? 'Simamisha kwa muda amana na michezo yote bila kufunga akaunti yako.'
                : 'Temporarily pause deposits and wagering while keeping withdrawal access open.'}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { days: 1, label: '24 Hours' },
                { days: 7, label: '7 Days' },
                { days: 30, label: '30 Days' },
              ].map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  disabled={Boolean(limits.permanentSelfExcluded)}
                  onClick={() => handleApplyCoolOff(opt.days)}
                  className="rounded-lg border border-[#EAB308]/40 bg-[#EAB308]/10 py-2 text-xs font-black text-[#EAB308] hover:bg-[#EAB308]/20 disabled:opacity-50"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Temporary & Permanent Self-Exclusion */}
          <div className="rounded-xl border border-[#EF4444]/35 bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#EF4444]">
              <AlertTriangle className="h-4 w-4" />
              {sw ? 'Kujizuia (Self-Exclusion)' : 'Self-Exclusion Controls'}
            </div>
            <p className="text-xs text-[var(--wp-muted)]">
              {sw
                ? 'Kipindi cha self-exclusion hakiwezi kufutwa au kupunguzwa kabla ya muda kuisha.'
                : 'Self-exclusion periods cannot be shortened or lifted early once activated.'}
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(limits.permanentSelfExcluded)}
                onClick={() => handleApplySelfExclusion(180)}
                className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 py-2.5 text-xs font-black text-[#EF4444] disabled:opacity-50"
              >
                {sw ? 'Miezi 6 (Self-Exclude)' : '6 Months Exclusion'}
              </button>
              <button
                type="button"
                disabled={Boolean(limits.permanentSelfExcluded)}
                onClick={() => handleApplySelfExclusion(365)}
                className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 py-2.5 text-xs font-black text-[#EF4444] disabled:opacity-50"
              >
                {sw ? 'Mwaka 1 (Self-Exclude)' : '1 Year Exclusion'}
              </button>
            </div>

            {!limits.permanentSelfExcluded && (
              <div className="space-y-2 border-t border-[var(--wp-border)] pt-3">
                <label className="flex cursor-pointer items-start gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={confirmPermanentExclusion}
                    onChange={(e) => setConfirmPermanentExclusion(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#EF4444]"
                  />
                  <span>
                    {sw
                      ? 'Ninaelewa kuwa Permanent Self-Exclusion ni ya kudumu na haiwezi kubatilishwa.'
                      : 'I confirm Permanent Self-Exclusion is irreversible and blocks all future deposits and bets.'}
                  </span>
                </label>
                <button
                  type="button"
                  disabled={!confirmPermanentExclusion}
                  onClick={() => handleApplySelfExclusion('permanent')}
                  className="w-full rounded-xl bg-[#EF4444] py-2.5 text-xs font-black text-white disabled:opacity-40"
                >
                  {sw ? 'WASHA PERMANENT SELF-EXCLUSION' : 'ACTIVATE PERMANENT SELF-EXCLUSION'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
