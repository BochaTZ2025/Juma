import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Clock,
  Globe,
  Printer,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { readServerToken } from '../data/storage';
import { MoneyFormatter, TimeFormatter } from '../domain/businessLogic';
import {
  RECIPIENT_FIELD_LABELS,
  type CountryPaymentMethod,
  type RecipientFieldKey,
  type SavedRecipientAccount,
  type WithdrawalCountry,
  type WithdrawalQuoteResult,
  type WithdrawalRecord,
  type WithdrawalStatusHistoryEntry,
} from '../domain/withdrawalTypes';
import { useApp } from '../state/AppContext';
import { PaymentLogoBadge } from './PaymentLogoBadge';

interface PublicMethod extends CountryPaymentMethod {
  availableAgents: Array<{ id: string; name: string; network?: string }>;
}

interface PublicCountry extends WithdrawalCountry {
  methods: PublicMethod[];
}

interface WithdrawalWithHistory extends WithdrawalRecord {
  history?: WithdrawalStatusHistoryEntry[];
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'paid':
      return 'bg-[#00D982]/15 text-[#4ef5b0] border-[#00D982]/35';
    case 'approved':
    case 'processing':
      return 'bg-sky-500/15 text-sky-300 border-sky-400/35';
    case 'rejected':
    case 'cancelled':
    case 'failed':
      return 'bg-rose-500/15 text-rose-300 border-rose-400/35';
    default:
      return 'bg-amber-500/15 text-amber-300 border-amber-400/35';
  }
}

function statusLabel(status: string): string {
  if (status === 'approved') return 'Approved — Awaiting Payment';
  if (status === 'pending') return 'Pending Admin Review';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export const CountryWithdrawalPanel: React.FC = () => {
  const { session, wallet, refreshAll, showToast } = useApp();
  const [countries, setCountries] = useState<PublicCountry[]>([]);
  const [allowCustomerAgentSelection, setAllowCustomerAgentSelection] = useState(true);
  const [loading, setLoading] = useState(true);
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>(session?.country || 'TZ');
  const [methodCategoryFilter, setMethodCategoryFilter] = useState<'local' | 'international'>('local');
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [recipient, setRecipient] = useState<Record<string, string>>({});
  const [saveAccountChecked, setSaveAccountChecked] = useState(false);
  const [saveAccountLabel, setSaveAccountLabel] = useState('');
  const [savedAccounts, setSavedAccounts] = useState<SavedRecipientAccount[]>([]);
  const [quote, setQuote] = useState<WithdrawalQuoteResult | null>(null);
  const [quoteError, setQuoteError] = useState<string>('');
  const [quoting, setQuoting] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [myWithdrawals, setMyWithdrawals] = useState<WithdrawalWithHistory[]>([]);
  const [lastCreated, setLastCreated] = useState<WithdrawalRecord | null>(null);
  const [receiptModal, setReceiptModal] = useState<WithdrawalWithHistory | null>(null);

  const loadCountries = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/withdrawals/countries');
      const data = await resp.json();
      if (data?.ok && Array.isArray(data.countries)) {
        const list = data.countries as PublicCountry[];
        setCountries(list);
        setAllowCustomerAgentSelection(data.allowCustomerAgentSelection !== false);
        const preferred =
          list.find((c) => c.code === (session?.country || 'TZ')) || list[0];
        if (preferred) {
          setSelectedCountryCode((prev) => (list.some((c) => c.code === prev) ? prev : preferred.code));
        }
      }
    } catch {
      showToast('Could not load withdrawal countries.');
    } finally {
      setLoading(false);
    }
  }, [session?.country, showToast]);

  const loadMyWithdrawals = useCallback(async () => {
    const token = readServerToken();
    if (!token) {
      setMyWithdrawals([]);
      return;
    }
    try {
      const resp = await fetch('/api/withdrawals/my', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json();
      if (data?.ok && Array.isArray(data.withdrawals)) {
        setMyWithdrawals(data.withdrawals as WithdrawalWithHistory[]);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  const loadSavedAccounts = useCallback(async () => {
    const token = readServerToken();
    if (!token) {
      setSavedAccounts([]);
      return;
    }
    try {
      const resp = await fetch('/api/withdrawals/saved-accounts', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json();
      if (data?.ok && Array.isArray(data.accounts)) {
        setSavedAccounts(data.accounts as SavedRecipientAccount[]);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    void loadCountries();
    void loadMyWithdrawals();
    void loadSavedAccounts();
  }, [loadCountries, loadMyWithdrawals, loadSavedAccounts]);

  const selectedCountry = useMemo(
    () => countries.find((c) => c.code === selectedCountryCode) || null,
    [countries, selectedCountryCode]
  );

  const localMethods = useMemo(
    () => (selectedCountry?.methods || []).filter((m) => !m.isInternational),
    [selectedCountry]
  );
  const intlMethods = useMemo(
    () => (selectedCountry?.methods || []).filter((m) => m.isInternational),
    [selectedCountry]
  );

  const visibleMethods =
    methodCategoryFilter === 'international' && selectedCountry?.internationalEnabled
      ? intlMethods
      : localMethods;

  useEffect(() => {
    if (!selectedCountry) return;
    if (
      methodCategoryFilter === 'international' &&
      (!selectedCountry.internationalEnabled || intlMethods.length === 0)
    ) {
      setMethodCategoryFilter('local');
    }
  }, [selectedCountry, methodCategoryFilter, intlMethods.length]);

  useEffect(() => {
    if (visibleMethods.length > 0 && !visibleMethods.some((m) => m.id === selectedMethodId)) {
      setSelectedMethodId(visibleMethods[0].id);
      setSelectedAgentId('');
      setConfirmStep(false);
    }
  }, [visibleMethods, selectedMethodId]);

  const selectedMethod = useMemo(
    () => visibleMethods.find((m) => m.id === selectedMethodId) || null,
    [visibleMethods, selectedMethodId]
  );

  const methodSavedAccounts = useMemo(
    () => savedAccounts.filter((a) => !selectedMethod || a.methodId === selectedMethod.id),
    [savedAccounts, selectedMethod]
  );

  useEffect(() => {
    if (selectedMethod && (!amount || Number(amount) <= 0)) {
      setAmount(String(selectedMethod.minAmount));
    }
  }, [selectedMethod, amount]);

  // Live server-authoritative FX & fee quote
  useEffect(() => {
    const token = readServerToken();
    const amtNum = Number(amount || 0);
    if (!token || !selectedCountry || !selectedMethod || amtNum <= 0) {
      setQuote(null);
      setQuoteError('');
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      setQuoting(true);
      setQuoteError('');
      try {
        const resp = await fetch('/api/withdrawals/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            countryCode: selectedCountry.code,
            methodId: selectedMethod.id,
            amount: amtNum,
            agentId: allowCustomerAgentSelection && selectedAgentId ? selectedAgentId : undefined,
          }),
        });
        const data = await resp.json();
        if (!cancelled) {
          if (resp.ok && data.ok) {
            setQuote(data.quote as WithdrawalQuoteResult);
          } else {
            setQuote(null);
            setQuoteError(String(data.error || 'Unable to calculate quote.'));
          }
        }
      } catch {
        if (!cancelled) setQuoteError('Unable to reach server quote service.');
      } finally {
        if (!cancelled) setQuoting(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [selectedCountry, selectedMethod, amount, selectedAgentId, allowCustomerAgentSelection]);

  const handleReviewStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCountry || !selectedMethod || !quote) {
      showToast(quoteError || 'Enter a valid amount to receive a server quote first.');
      return;
    }
    if ((wallet?.balance ?? 0) < quote.totalDebitedOriginal) {
      showToast('Insufficient available withdrawable balance.');
      return;
    }
    for (const field of selectedMethod.requiredFields) {
      if (!recipient[field] || recipient[field].trim().length < 2) {
        showToast(`${RECIPIENT_FIELD_LABELS[field]?.label || field} is required.`);
        return;
      }
    }
    setConfirmStep(true);
  };

  const handleConfirmSubmit = async () => {
    const token = readServerToken();
    if (!token || !selectedCountry || !selectedMethod || !quote) {
      showToast('Please sign in and confirm your withdrawal quote.');
      return;
    }
    const idempotencyKey = `wd-${session?.userId || 'u'}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setSubmitting(true);
    try {
      const resp = await fetch('/api/withdrawals/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          idempotencyKey,
          countryCode: selectedCountry.code,
          methodId: selectedMethod.id,
          amount: Number(amount),
          agentId: allowCustomerAgentSelection && selectedAgentId ? selectedAgentId : undefined,
          recipientDetails: recipient,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(String(data.error || 'Withdrawal submission failed.'));
      }

      if (saveAccountChecked && saveAccountLabel.trim().length >= 2) {
        await fetch('/api/withdrawals/saved-accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            label: saveAccountLabel.trim(),
            countryCode: selectedCountry.code,
            methodId: selectedMethod.id,
            recipientDetails: recipient,
          }),
        }).catch(() => {});
        await loadSavedAccounts();
      }

      setLastCreated(data.withdrawal as WithdrawalRecord);
      setConfirmStep(false);
      setSaveAccountChecked(false);
      setSaveAccountLabel('');
      setRecipient({});
      await refreshAll();
      await loadMyWithdrawals();
      showToast('Withdrawal submitted — status is Pending Admin Review.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Withdrawal failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSavedAccount = async (id: string) => {
    const token = readServerToken();
    if (!token) return;
    try {
      const resp = await fetch(`/api/withdrawals/saved-accounts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        await loadSavedAccounts();
        showToast('Saved recipient removed.');
      }
    } catch {
      showToast('Could not remove saved recipient.');
    }
  };

  const quickAmounts = useMemo(() => {
    if (!selectedMethod) return [];
    const base = selectedMethod.minAmount;
    const raw = [base, base * 2, base * 5, base * 10];
    return raw.filter((v) => v <= (selectedMethod.maxAmount || v));
  }, [selectedMethod]);

  if (loading) {
    return (
      <div className="wp-card space-y-3 rounded-2xl p-5">
        <div className="wp-skeleton h-6 w-48 rounded" />
        <div className="wp-skeleton h-12 w-full rounded-xl" />
        <div className="wp-skeleton h-32 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Wallet balance summary */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="wp-card rounded-2xl border border-[#00D982]/25 bg-gradient-to-br from-[#00D982]/10 to-transparent p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
            Available Withdrawable Balance
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums text-white">
            {MoneyFormatter.money(wallet?.balance ?? 0, session?.currency || 'TZS')}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#4ef5b0]">
            <ShieldCheck className="h-3.5 w-3.5" />
            All withdrawals start Pending and require admin review
          </div>
        </div>
        <div className="wp-card rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
            Reserved / Pending Payouts
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums text-amber-300">
            {MoneyFormatter.money(wallet?.lockedBalance ?? 0, session?.currency || 'TZS')}
          </div>
          <div className="mt-1 text-[11px] text-[var(--wp-muted)]">
            Held safely until paid out, or released back once if rejected/cancelled.
          </div>
        </div>
      </div>

      {/* Animated Pending confirmation state immediately after submit */}
      {lastCreated && (
        <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/15">
                <span className="absolute inset-0 animate-ping rounded-full bg-amber-400/20" />
                <Clock className="relative h-5 w-5 text-amber-300" />
              </div>
              <div>
                <div className="text-sm font-black text-amber-200">
                  Withdrawal Submitted — Pending Admin Review
                </div>
                <div className="mt-0.5 text-xs text-white/85">
                  Ref: <span className="font-mono font-bold text-[#4ef5b0]">{lastCreated.withdrawalRef || lastCreated.id}</span> ·{' '}
                  {lastCreated.countryFlag} {lastCreated.methodName}
                </div>
                <div className="mt-1 text-[11px] text-white/75">
                  Requested {lastCreated.originalCurrency} {lastCreated.originalAmount.toLocaleString()} · Net payout{' '}
                  <strong>{lastCreated.receivingCurrency} {lastCreated.netAmountReceived.toLocaleString()}</strong>. Funds have been reserved atomically.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastCreated(null)}
              className="text-[var(--wp-muted)] hover:text-white"
              aria-label="Dismiss confirmation"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Confirmation review step */}
      {confirmStep && quote && selectedCountry && selectedMethod ? (
        <div className="wp-card rounded-2xl border border-[#00D982]/40 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-black text-white">Confirm Withdrawal Request</h3>
              <p className="text-xs text-[var(--wp-muted)]">
                Review every fee and recipient detail carefully. Fees are locked at submission.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfirmStep(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-white/80 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Edit
            </button>
          </div>

          <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-white/5 pb-2">
              <span className="text-[var(--wp-muted)]">Country & Method</span>
              <span className="inline-flex items-center gap-1.5 font-bold text-white">
                <span>{selectedCountry.flag}</span>
                <PaymentLogoBadge provider={selectedMethod.name} size="xs" />
                <span>{selectedMethod.name}</span>
              </span>
            </div>
            {Object.entries(recipient).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between">
                <span className="text-[var(--wp-muted)]">{RECIPIENT_FIELD_LABELS[k as RecipientFieldKey]?.label || k}</span>
                <span className="font-mono font-bold text-white">{v}</span>
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-white/5 pt-2">
              <span className="text-[var(--wp-muted)]">Requested Amount (Reserved)</span>
              <span className="font-bold tabular-nums text-white">
                {quote.originalCurrency} {quote.originalAmount.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--wp-muted)]">
                Customer Withdrawal Fee ({quote.percentageFeePct}% + {quote.fixedFeeOriginal.toLocaleString()})
              </span>
              <span className="tabular-nums text-amber-300">
                -{quote.originalCurrency} {quote.withdrawalFeeOriginal.toLocaleString()}
              </span>
            </div>
            {quote.agentFeeOriginal > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-[var(--wp-muted)]">
                  Agent Handling Fee ({quote.agentFeeChargedToCustomer ? 'Pass-through' : 'Platform absorbed'})
                </span>
                <span className="tabular-nums text-white/80">
                  {quote.agentFeeChargedToCustomer
                    ? `-${quote.originalCurrency} ${quote.agentFeeOriginal.toLocaleString()}`
                    : `${quote.originalCurrency} 0 (No extra charge)`}
                </span>
              </div>
            )}
            {quote.originalCurrency !== quote.receivingCurrency && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--wp-muted)]">FX Rate ({quote.exchangeRateSource})</span>
                  <span className="font-mono text-white">
                    1 {quote.originalCurrency} = {quote.exchangeRateUsed} {quote.receivingCurrency}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--wp-muted)]">Conversion Fee ({quote.conversionFeePct}%)</span>
                  <span className="tabular-nums text-amber-300">
                    -{quote.receivingCurrency} {quote.conversionFeeReceiving.toLocaleString()}
                  </span>
                </div>
              </>
            )}
            <div className="flex items-center justify-between border-t border-white/10 pt-2.5 text-sm">
              <span className="font-black text-white">Net Amount Received</span>
              <span className="font-black tabular-nums text-[#4ef5b0]">
                {quote.receivingCurrency} {quote.netAmountReceived.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-[11px] text-amber-200">
            By confirming, your request starts as <strong>Pending Admin Review</strong>. It will only be marked paid after authorized verification and a payout reference is recorded.
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirmSubmit()}
            className="wp-btn-primary h-12 w-full rounded-xl text-sm disabled:opacity-50"
          >
            {submitting ? 'Submitting Secure Request…' : 'Confirm & Submit Withdrawal'}
          </button>
        </div>
      ) : (
        <form onSubmit={handleReviewStep} className="wp-card rounded-2xl p-4 sm:p-5 space-y-4">
          {/* Country selection */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-white">
              <Globe className="h-3.5 w-3.5 text-[#4ef5b0]" />
              Destination Country
            </label>
            <select
              value={selectedCountryCode}
              onChange={(e) => {
                setSelectedCountryCode(e.target.value);
                setSelectedMethodId('');
                setSelectedAgentId('');
                setRecipient({});
              }}
              className="w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2.5 text-sm font-bold text-white"
            >
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.name} ({c.code} · {c.currency})
                </option>
              ))}
            </select>
          </div>

          {/* Local vs International toggle */}
          {selectedCountry?.internationalEnabled && intlMethods.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMethodCategoryFilter('local')}
                className={`rounded-xl border py-2 text-xs font-extrabold transition ${
                  methodCategoryFilter === 'local'
                    ? 'border-[#00D982]/50 bg-[#00D982]/15 text-[#4ef5b0]'
                    : 'border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                }`}
              >
                Local Payouts ({localMethods.length})
              </button>
              <button
                type="button"
                onClick={() => setMethodCategoryFilter('international')}
                className={`rounded-xl border py-2 text-xs font-extrabold transition ${
                  methodCategoryFilter === 'international'
                    ? 'border-[#00D982]/50 bg-[#00D982]/15 text-[#4ef5b0]'
                    : 'border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                }`}
              >
                International ({intlMethods.length})
              </button>
            </div>
          )}

          {/* Withdrawal Method Cards with logos */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-white">Withdrawal Method</label>
            <div className="grid gap-2 sm:grid-cols-2">
              {visibleMethods.map((m) => {
                const active = selectedMethodId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedMethodId(m.id);
                      setSelectedAgentId('');
                      setRecipient({});
                    }}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-[#00D982]/60 bg-[#00D982]/12 shadow-[0_0_0_1px_rgba(0,217,130,0.2)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-bg)] hover:border-white/25'
                    }`}
                  >
                    <PaymentLogoBadge provider={m.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-black text-white">{m.name}</div>
                      <div className="text-[10px] text-[var(--wp-muted)]">
                        {m.receivingCurrency} · Fee: {m.percentageFee}% + {m.fixedFee.toLocaleString()}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#4ef5b0]/90">
                        Min {m.minAmount.toLocaleString()} · {m.processingEta}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            {selectedMethod?.instructions && (
              <div className="mt-2 rounded-lg border border-white/10 bg-[var(--wp-bg)] px-3 py-2 text-[11px] text-[var(--wp-muted)]">
                {selectedMethod.instructions}
              </div>
            )}
          </div>

          {/* Saved Recipient Accounts */}
          {methodSavedAccounts.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--wp-muted)]">
                <Bookmark className="h-3.5 w-3.5 text-[#4ef5b0]" />
                Saved Recipient Accounts
              </div>
              <div className="flex flex-wrap gap-1.5">
                {methodSavedAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMethodId(acc.methodId);
                        setRecipient({ ...acc.recipientDetails });
                      }}
                      className="font-bold text-[#4ef5b0] hover:underline"
                    >
                      {acc.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedAccount(acc.id)}
                      className="ml-1 text-[var(--wp-muted)] hover:text-rose-400"
                      aria-label={`Remove ${acc.label}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional Agent Selection (only if allowed by admin settings) */}
          {allowCustomerAgentSelection && selectedMethod && selectedMethod.availableAgents.length > 0 && (
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-white">
                <UserCheck className="h-3.5 w-3.5 text-[#4ef5b0]" />
                Preferred Agent (Optional)
              </label>
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              >
                <option value="">Auto-assign eligible agent</option>
                {selectedMethod.availableAgents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name} {ag.network ? `(${ag.network})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Recipient Fields */}
          {selectedMethod && (
            <div className="space-y-2.5">
              <div className="grid gap-2.5 sm:grid-cols-2">
                {selectedMethod.requiredFields.map((fk) => {
                  const meta = RECIPIENT_FIELD_LABELS[fk] || { label: fk, placeholder: '' };
                  return (
                    <div key={fk}>
                      <label className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">
                        {meta.label}
                      </label>
                      <input
                        type={fk === 'walletEmail' ? 'email' : fk === 'phone' ? 'tel' : 'text'}
                        required
                        placeholder={meta.placeholder}
                        value={recipient[fk] || ''}
                        onChange={(e) => setRecipient((r) => ({ ...r, [fk]: e.target.value }))}
                        className="w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--wp-muted)]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={saveAccountChecked}
                    onChange={(e) => setSaveAccountChecked(e.target.checked)}
                  />
                  Save recipient account for faster withdrawals
                </label>
                {saveAccountChecked && (
                  <input
                    type="text"
                    placeholder="Nickname (e.g. My M-Pesa)"
                    value={saveAccountLabel}
                    onChange={(e) => setSaveAccountLabel(e.target.value)}
                    className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1 text-xs text-white"
                  />
                )}
              </div>
            </div>
          )}

          {/* Amount Input */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <label className="font-bold text-white">
                Amount ({session?.currency || 'TZS'})
              </label>
              {selectedMethod && (
                <span className="text-[11px] text-[var(--wp-muted)]">
                  Limits: {selectedMethod.minAmount.toLocaleString()} – {selectedMethod.maxAmount.toLocaleString()}
                </span>
              )}
            </div>
            <input
              type="number"
              required
              min={selectedMethod?.minAmount || 1}
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-3 text-lg font-black tabular-nums text-white"
            />
            {quickAmounts.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {quickAmounts.map((qa) => (
                  <button
                    key={qa}
                    type="button"
                    onClick={() => setAmount(String(qa))}
                    className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1 text-[11px] font-bold text-white/85 hover:border-[#00D982]/40"
                  >
                    {qa.toLocaleString()}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Server-Authoritative Fee & FX Quote */}
          <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                Fee & Payout Breakdown
              </span>
              {quoting && <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#4ef5b0]" />}
            </div>
            {quoteError ? (
              <div className="flex items-center gap-1.5 text-rose-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{quoteError}</span>
              </div>
            ) : quote ? (
              <>
                <div className="flex justify-between text-white/85">
                  <span>Customer Fee ({quote.percentageFeePct}% + {quote.fixedFeeOriginal.toLocaleString()})</span>
                  <span className="tabular-nums text-amber-300">
                    -{quote.originalCurrency} {quote.withdrawalFeeOriginal.toLocaleString()}
                  </span>
                </div>
                {quote.agentFeeOriginal > 0 && (
                  <div className="flex justify-between text-white/80">
                    <span>
                      Agent Handling Fee ({quote.agentFeeChargedToCustomer ? 'Charged' : 'Included — no double charge'})
                    </span>
                    <span className="tabular-nums">
                      {quote.agentFeeChargedToCustomer
                        ? `-${quote.originalCurrency} ${quote.agentFeeOriginal.toLocaleString()}`
                        : '0'}
                    </span>
                  </div>
                )}
                {quote.originalCurrency !== quote.receivingCurrency && (
                  <>
                    <div className="flex justify-between text-white/85">
                      <span>Exchange Rate ({quote.exchangeRateSource})</span>
                      <span className="font-mono">
                        1 {quote.originalCurrency} = {quote.exchangeRateUsed} {quote.receivingCurrency}
                      </span>
                    </div>
                    <div className="flex justify-between text-white/85">
                      <span>FX Conversion Fee ({quote.conversionFeePct}%)</span>
                      <span className="tabular-nums text-amber-300">
                        -{quote.receivingCurrency} {quote.conversionFeeReceiving.toLocaleString()}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex justify-between border-t border-white/10 pt-1.5 text-sm font-black">
                  <span className="text-white">Net Amount Received</span>
                  <span className="tabular-nums text-[#4ef5b0]">
                    {quote.receivingCurrency} {quote.netAmountReceived.toLocaleString()}
                  </span>
                </div>
                <div className="text-[10px] text-[var(--wp-muted)]">
                  Estimated processing time: {quote.processingEta} · Total deducted: {quote.originalCurrency} {quote.totalDebitedOriginal.toLocaleString()}
                </div>
              </>
            ) : (
              <div className="text-[11px] text-[var(--wp-muted)]">
                Enter an amount to fetch your live server-calculated fee breakdown.
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={!quote || quoting || submitting}
            className="wp-btn-primary inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm disabled:opacity-50"
          >
            <span>Review & Continue</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      )}

      {/* Withdrawal History */}
      <div className="wp-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-white">Withdrawal History ({myWithdrawals.length})</h3>
          <button
            type="button"
            onClick={() => void loadMyWithdrawals()}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-[var(--wp-muted)] hover:text-white"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </button>
        </div>

        {myWithdrawals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-[var(--wp-muted)]">
            No withdrawal requests submitted yet.
          </div>
        ) : (
          <div className="space-y-2">
            {myWithdrawals.map((w) => (
              <div
                key={w.id}
                className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-base">{w.countryFlag}</span>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-black text-white">{w.methodName}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black uppercase ${statusBadgeClass(w.status)}`}>
                          {statusLabel(w.status)}
                        </span>
                      </div>
                      <div className="text-[10px] text-[var(--wp-muted)]">
                        {w.withdrawalRef || w.id} · {TimeFormatter.statementDate(w.createdAt)}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-black tabular-nums text-[#4ef5b0]">
                      {w.receivingCurrency} {w.netAmountReceived.toLocaleString()}
                    </div>
                    <div className="text-[10px] tabular-nums text-[var(--wp-muted)]">
                      Debited: {w.originalCurrency} {w.totalDebitedOriginal.toLocaleString()}
                    </div>
                  </div>
                </div>

                {w.rejectionReason && (
                  <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                    <strong>Rejection Reason:</strong> {w.rejectionReason}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] text-[var(--wp-muted)]">
                  <span>
                    {w.payoutReference ? (
                      <>Payout Ref: <strong className="font-mono text-[#4ef5b0]">{w.payoutReference}</strong></>
                    ) : w.fundsReleased ? (
                      'Reserved funds returned to your wallet'
                    ) : w.fundsReserved ? (
                      'Funds reserved pending completion'
                    ) : (
                      'Recorded'
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReceiptModal(w)}
                    className="inline-flex items-center gap-1 rounded-md border border-white/15 px-2 py-1 text-[10px] font-bold text-white/85 hover:border-[#00D982]/40"
                  >
                    <Receipt className="h-3 w-3" />
                    View Receipt
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Transaction Receipt Modal */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#00D982]/35 bg-[#0c1210] p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#4ef5b0]">
                  WinPari Withdrawal Receipt
                </div>
                <div className="font-mono text-sm font-black text-white">
                  {receiptModal.withdrawalRef || receiptModal.id}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="text-[var(--wp-muted)] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Status</span>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black uppercase ${statusBadgeClass(receiptModal.status)}`}>
                  {statusLabel(receiptModal.status)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Submitted</span>
                <span className="text-white">{TimeFormatter.ticketTime(receiptModal.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Method</span>
                <span className="font-bold text-white">{receiptModal.countryFlag} {receiptModal.methodName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Requested Amount</span>
                <span className="tabular-nums text-white">
                  {receiptModal.originalCurrency} {receiptModal.originalAmount.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Customer Fee (Locked)</span>
                <span className="tabular-nums text-amber-300">
                  -{receiptModal.originalCurrency} {receiptModal.withdrawalFeeOriginal.toLocaleString()}
                </span>
              </div>
              {receiptModal.originalCurrency !== receiptModal.receivingCurrency && (
                <div className="flex justify-between">
                  <span className="text-[var(--wp-muted)]">FX Rate (Locked)</span>
                  <span className="font-mono text-white">
                    1 {receiptModal.originalCurrency} = {receiptModal.exchangeRateUsed} {receiptModal.receivingCurrency}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-white/10 pt-2 text-sm font-black">
                <span className="text-white">Net Payout</span>
                <span className="tabular-nums text-[#4ef5b0]">
                  {receiptModal.receivingCurrency} {receiptModal.netAmountReceived.toLocaleString()}
                </span>
              </div>
              {receiptModal.payoutReference && (
                <div className="flex justify-between border-t border-white/10 pt-2">
                  <span className="text-[var(--wp-muted)]">Payout Reference</span>
                  <span className="font-mono font-bold text-[#4ef5b0]">{receiptModal.payoutReference}</span>
                </div>
              )}
              {receiptModal.rejectionReason && (
                <div className="rounded-lg bg-rose-500/10 p-2 text-rose-200">
                  <strong>Reason:</strong> {receiptModal.rejectionReason}
                </div>
              )}
            </div>

            {receiptModal.history && receiptModal.history.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                  Audit Timeline
                </div>
                {receiptModal.history.map((h) => (
                  <div key={h.id} className="flex items-center justify-between border-b border-white/5 py-1 text-[10px]">
                    <span className="font-bold text-white uppercase">{h.toStatus}</span>
                    <span className="text-[var(--wp-muted)]">{TimeFormatter.ticketTime(h.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#00D982]/40 bg-[#00D982]/15 py-2 text-xs font-extrabold text-[#4ef5b0]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
