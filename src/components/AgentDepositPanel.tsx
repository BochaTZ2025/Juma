import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Globe,
  ImagePlus,
  Loader2,
  Phone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { readServerToken } from '../data/storage';
import {
  ACTIVE_COUNTRIES,
  CurrencyConverter,
  MoneyFormatter,
  TimeFormatter,
  getCountryByCode,
} from '../domain/businessLogic';
import type { AgentDepositSubmission, CountryPaymentAgent } from '../domain/types';
import { useApp } from '../state/AppContext';
import { safeReadJson } from '../utils/safeFetch';
import { compressImageToDataUrl, isSafeImageDataUrl } from './TronDepositPanel';

interface AgentDepositPanelProps {
  activeCurrency: string;
  initialAmount?: string;
  initialPromo?: string;
  onSuccessRefresh?: () => void;
}

export const AgentDepositPanel: React.FC<AgentDepositPanelProps> = ({
  activeCurrency,
  initialAmount = '',
  initialPromo = '',
  onSuccessRefresh,
}) => {
  const { session, showToast, navigate } = useApp();
  const defaultCountry = (session?.country || 'NG').toUpperCase();

  const [selectedCountry, setSelectedCountry] = useState<string>(defaultCountry);
  const [agents, setAgents] = useState<CountryPaymentAgent[]>([]);
  const [availableCountries, setAvailableCountries] = useState<string[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(true);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');

  const [myDeposits, setMyDeposits] = useState<AgentDepositSubmission[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [amount, setAmount] = useState(initialAmount || '');
  const [senderName, setSenderName] = useState('');
  const [reference, setReference] = useState('');
  const [promoCode, setPromoCode] = useState(initialPromo || '');
  const [note, setNote] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (session?.country) {
      setSelectedCountry(session.country.toUpperCase());
    }
  }, [session?.country]);

  const loadAgents = useCallback(async (countryCode: string) => {
    setLoadingAgents(true);
    try {
      const res = await fetch(`/api/payments/agents?country=${encodeURIComponent(countryCode)}`);
      if (!res.ok) throw new Error('Could not load country agents');
      const data = await safeReadJson<{
        agents?: CountryPaymentAgent[];
        availableCountries?: string[];
      }>(res);
      const list = Array.isArray(data.agents) ? data.agents : [];
      setAgents(list);
      setAvailableCountries(Array.isArray(data.availableCountries) ? data.availableCountries : []);
      setSelectedAgentId((prev) => (prev && list.some((a) => a.id === prev) ? prev : list[0]?.id || ''));
    } catch {
      setAgents([]);
    } finally {
      setLoadingAgents(false);
    }
  }, []);

  const loadMyDeposits = useCallback(async () => {
    const token = readServerToken();
    if (!token) {
      setMyDeposits([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const res = await fetch('/api/payments/agent-deposit/my-deposits', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await safeReadJson<{ deposits?: AgentDepositSubmission[] }>(res);
      if (Array.isArray(data.deposits)) setMyDeposits(data.deposits);
    } catch {
      // ignore offline
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadAgents(selectedCountry);
  }, [selectedCountry, loadAgents]);

  useEffect(() => {
    void loadMyDeposits();
  }, [loadMyDeposits, session?.userId]);

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) || agents[0] || null,
    [agents, selectedAgentId]
  );

  const countryOptions = useMemo(() => {
    const merged = new Set<string>([selectedCountry, defaultCountry, ...availableCountries]);
    const list = ACTIVE_COUNTRIES.slice();
    // Put countries with active agents first, then user's country, then Nigeria, then others
    return list.sort((a, b) => {
      const aHas = availableCountries.includes(a.code) ? 0 : 1;
      const bHas = availableCountries.includes(b.code) ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
      if (merged.has(a.code) && !merged.has(b.code)) return -1;
      if (!merged.has(a.code) && merged.has(b.code)) return 1;
      return a.countryName.localeCompare(b.countryName);
    });
  }, [availableCountries, selectedCountry, defaultCountry]);

  const selectedCountrySpec = getCountryByCode(selectedCountry);

  const quickPresets = useMemo(() => {
    if (!selectedAgent) return [];
    const min = selectedAgent.minAmount;
    const max = selectedAgent.maxAmount;
    const cur = selectedAgent.currency;
    const base =
      cur === 'NGN'
        ? [1000, 2500, 5000, 10000, 25000]
        : cur === 'TZS' || cur === 'UGX'
          ? [5000, 10000, 25000, 50000, 100000]
          : cur === 'KES'
            ? [200, 500, 1000, 2500, 5000]
            : cur === 'GHS'
              ? [20, 50, 100, 250, 500]
              : [10, 25, 50, 100, 250];
    return base.filter((v) => v >= min && v <= max).slice(0, 4);
  }, [selectedAgent]);

  const handleCopy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(`${label} copied`);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      showToast(`Copy manually: ${text}`);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setUploadingImg(true);
    try {
      const dataUrl = await compressImageToDataUrl(file, 1280, 0.82);
      setScreenshotDataUrl(dataUrl);
      setScreenshotName(file.name);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not process screenshot');
      setScreenshotDataUrl('');
      setScreenshotName('');
    } finally {
      setUploadingImg(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!session) {
      showToast('Please sign in to submit a deposit proof');
      navigate('auth');
      return;
    }
    const token = readServerToken();
    if (!token) {
      setFormError('Your session expired. Please sign in again.');
      return;
    }
    if (!selectedAgent) {
      setFormError('Select a payment agent first.');
      return;
    }

    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setFormError('Enter a valid positive deposit amount.');
      return;
    }
    if (numAmount < selectedAgent.minAmount || numAmount > selectedAgent.maxAmount) {
      setFormError(
        `Amount must be between ${selectedAgent.currency} ${selectedAgent.minAmount.toLocaleString()} and ${selectedAgent.currency} ${selectedAgent.maxAmount.toLocaleString()}.`
      );
      return;
    }
    if (senderName.trim().length < 2) {
      setFormError('Enter the sender name on your transfer receipt.');
      return;
    }
    if (!screenshotDataUrl || !isSafeImageDataUrl(screenshotDataUrl)) {
      setFormError('Upload a clear screenshot of your completed payment.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/payments/agent-deposit/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          agentId: selectedAgent.id,
          amount: numAmount,
          senderName: senderName.trim(),
          reference: reference.trim(),
          promoCode: promoCode.trim(),
          note: note.trim(),
          screenshotDataUrl,
        }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string; deposit?: AgentDepositSubmission }>(res);
      if (!res.ok || !data.ok) {
        setFormError(data.error || 'Could not submit payment proof.');
        return;
      }

      showToast('Payment screenshot sent! Agent will verify and credit your wallet shortly.');
      setAmount('');
      setSenderName('');
      setReference('');
      setNote('');
      setScreenshotDataUrl('');
      setScreenshotName('');
      await loadMyDeposits();
      onSuccessRefresh?.();
    } catch {
      setFormError('Network error while submitting proof. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const amountUsdPreview = useMemo(() => {
    if (!selectedAgent) return 0;
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return CurrencyConverter.convert(num, selectedAgent.currency, 'USD');
  }, [amount, selectedAgent]);

  return (
    <div className="space-y-4">
      {/* Country Selector */}
      <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-[var(--wp-primary)]" />
            <span className="text-xs font-bold text-[var(--wp-text)]">Select Country Payment Agent</span>
          </div>
          <span className="text-[11px] font-medium text-[var(--wp-muted)]">
            {availableCountries.length > 0
              ? `${availableCountries.length} ${availableCountries.length === 1 ? 'country' : 'countries'} active`
              : 'Local Bank & Mobile Agents'}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <select
            value={selectedCountry}
            onChange={(e) => setSelectedCountry(e.target.value)}
            aria-label="Country"
            className="h-10 min-w-[210px] flex-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-bold text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
          >
            {countryOptions.map((c) => {
              const hasAgent = availableCountries.includes(c.code);
              return (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.countryName} ({c.currency}){hasAgent ? ' — Agent Available' : ''}
                </option>
              );
            })}
          </select>

          <button
            type="button"
            onClick={() => void loadAgents(selectedCountry)}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-semibold text-[var(--wp-muted)] transition hover:border-[var(--wp-primary)] hover:text-[var(--wp-text)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingAgents ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {availableCountries.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {availableCountries.map((code) => {
              const spec = getCountryByCode(code);
              const active = code === selectedCountry;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSelectedCountry(code)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    active
                      ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/15 text-[var(--wp-primary)]'
                      : 'border-[var(--wp-border)] bg-[var(--wp-bg)]/60 text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  <span>{spec.flag}</span>
                  <span>{spec.countryName}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Agents List */}
      {loadingAgents ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/40 py-8 text-xs text-[var(--wp-muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--wp-primary)]" />
          Loading {selectedCountrySpec.countryName} payment agents...
        </div>
      ) : agents.length === 0 ? (
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/40 p-5 text-center">
          <Building2 className="mx-auto h-7 w-7 text-[var(--wp-muted)]/60" />
          <div className="mt-2 text-sm font-bold text-[var(--wp-text)]">
            No active agent for {selectedCountrySpec.flag} {selectedCountrySpec.countryName} yet
          </div>
          <p className="mt-1 text-xs text-[var(--wp-muted)]">
            Switch to another country above or use Card / Mobile Money / TRON deposit while an agent is being added.
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
              Send Payment To An Official {selectedCountrySpec.countryName} Agent
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {agents.map((agt) => {
                const isSelected = selectedAgent?.id === agt.id;
                return (
                  <button
                    key={agt.id}
                    type="button"
                    onClick={() => setSelectedAgentId(agt.id)}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      isSelected
                        ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/10'
                        : 'border-[var(--wp-border)] bg-[var(--wp-surface-2)]/50 hover:border-[var(--wp-primary)]/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-extrabold text-[var(--wp-text)]">{agt.agentName}</span>
                          {isSelected && <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--wp-primary)]" />}
                        </div>
                        <div className="mt-0.5 text-[11px] font-bold text-[var(--wp-primary)]">{agt.providerName}</div>
                      </div>
                      <span className="shrink-0 text-[10px] font-bold text-[var(--wp-muted)]">{agt.currency}</span>
                    </div>
                    <div className="mt-2 font-mono text-xs font-bold tracking-wide text-[var(--wp-text)] tabular-nums">
                      {agt.accountNumber}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--wp-muted)]">{agt.accountName}</div>
                    <div className="mt-2 border-t border-[var(--wp-border)]/70 pt-1.5 text-[10px] text-[var(--wp-muted)] tabular-nums">
                      Min {agt.currency} {agt.minAmount.toLocaleString()} · Max {agt.currency} {agt.maxAmount.toLocaleString()}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Agent Payment Details Card */}
          {selectedAgent && (
            <div className="rounded-xl border border-[var(--wp-primary)]/35 bg-[var(--wp-primary)]/6 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-[var(--wp-primary)]" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-[var(--wp-primary)]">
                    Agent Payment Details
                  </span>
                </div>
                <span className="text-[11px] font-bold text-[var(--wp-text)]">
                  {getCountryByCode(selectedAgent.country).flag} {selectedAgent.providerName}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)]/80 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase text-[var(--wp-muted)]">Account / Wallet Number</div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-extrabold text-[var(--wp-text)] tabular-nums">
                      {selectedAgent.accountNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(selectedAgent.accountNumber, 'acct', 'Account number')}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 text-[10px] font-bold text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]"
                    >
                      {copiedKey === 'acct' ? <Check className="h-3 w-3 text-[var(--wp-primary)]" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === 'acct' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)]/80 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase text-[var(--wp-muted)]">Account Holder Name</div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-[var(--wp-text)]">{selectedAgent.accountName}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(selectedAgent.accountName, 'name', 'Account name')}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 text-[10px] font-bold text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]"
                    >
                      {copiedKey === 'name' ? <Check className="h-3 w-3 text-[var(--wp-primary)]" /> : <Copy className="h-3 w-3" />}
                      Copy
                    </button>
                  </div>
                </div>
              </div>

              {selectedAgent.phone && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)]/60 px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5 text-[var(--wp-muted)]">
                    <Phone className="h-3.5 w-3.5 text-[var(--wp-primary)]" />
                    Agent Contact / WhatsApp:
                    <strong className="font-mono text-[var(--wp-text)]">{selectedAgent.phone}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(selectedAgent.phone || '', 'phone', 'Agent phone')}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--wp-primary)] hover:underline"
                  >
                    <Copy className="h-3 w-3" />
                    Copy
                  </button>
                </div>
              )}

              <p className="text-xs leading-relaxed text-[var(--wp-muted)]">{selectedAgent.instructions}</p>
            </div>
          )}

          {/* Proof Submission Form */}
          {selectedAgent && (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/50 p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--wp-text)]">
                  Upload Payment Screenshot Proof
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-primary)]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Manual Review
                </span>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="flex items-center justify-between text-[11px] font-bold text-[var(--wp-muted)]">
                  <span>Amount Sent ({selectedAgent.currency}) *</span>
                  <span className="tabular-nums">
                    Limit: {selectedAgent.minAmount.toLocaleString()} – {selectedAgent.maxAmount.toLocaleString()}
                  </span>
                </label>
                <input
                  type="number"
                  step="any"
                  min={selectedAgent.minAmount}
                  max={selectedAgent.maxAmount}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={`e.g. ${selectedAgent.minAmount}`}
                  required
                  className="h-11 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-sm font-bold text-[var(--wp-text)] tabular-nums outline-none focus:border-[var(--wp-primary)]"
                />
                {quickPresets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {quickPresets.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setAmount(String(v))}
                        className="rounded-md border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--wp-text)] tabular-nums transition hover:border-[var(--wp-primary)] hover:text-[var(--wp-primary)]"
                      >
                        {selectedAgent.currency} {v.toLocaleString()}
                      </button>
                    ))}
                  </div>
                )}
                {amountUsdPreview > 0 && (
                  <div className="text-[11px] text-[var(--wp-muted)] tabular-nums">
                    Approx. ${amountUsdPreview.toFixed(2)} USD
                    {activeCurrency !== selectedAgent.currency &&
                      ` · Wallet currency: ${MoneyFormatter.money(
                        CurrencyConverter.convert(amountUsdPreview, 'USD', activeCurrency),
                        activeCurrency
                      )}`}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Sender Full Name *</label>
                  <input
                    type="text"
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="Name on your bank / wallet alert"
                    required
                    maxLength={100}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-semibold text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Transaction Ref / Session ID</label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="Optional receipt reference"
                    maxLength={80}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 font-mono text-xs text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Promo Code (Optional)</label>
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="Bonus code if any"
                    maxLength={32}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 font-mono text-xs uppercase text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Note for Agent</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Sent from OPay at 14:20"
                    maxLength={300}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
              </div>

              {/* Screenshot Upload Box */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-[var(--wp-muted)]">
                  Payment Screenshot Proof (PNG, JPG, WebP) *
                </label>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />

                {!screenshotDataUrl ? (
                  <button
                    type="button"
                    disabled={uploadingImg}
                    onClick={() => fileRef.current?.click()}
                    className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--wp-primary)]/45 bg-[var(--wp-bg)]/60 px-4 py-6 text-center transition hover:border-[var(--wp-primary)] hover:bg-[var(--wp-primary)]/5"
                  >
                    {uploadingImg ? (
                      <Loader2 className="h-6 w-6 animate-spin text-[var(--wp-primary)]" />
                    ) : (
                      <ImagePlus className="h-6 w-6 text-[var(--wp-primary)]" />
                    )}
                    <div className="text-xs font-bold text-[var(--wp-text)]">
                      {uploadingImg ? 'Processing screenshot...' : 'Tap to upload payment receipt screenshot'}
                    </div>
                    <div className="text-[11px] text-[var(--wp-muted)]">
                      Make sure amount, date, and agent account are clearly visible
                    </div>
                  </button>
                ) : (
                  <div className="flex items-center gap-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5">
                    <button
                      type="button"
                      onClick={() => setLightboxUrl(screenshotDataUrl)}
                      className="group relative h-16 w-20 shrink-0 overflow-hidden rounded-lg border border-[var(--wp-border)]"
                    >
                      <img src={screenshotDataUrl} alt="Payment proof preview" className="h-full w-full object-cover" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                        <Eye className="h-4 w-4 text-white" />
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-[var(--wp-text)]">
                        {screenshotName || 'Payment screenshot ready'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--wp-primary)]">Compressed & ready to send</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setScreenshotDataUrl('');
                        setScreenshotName('');
                      }}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"
                      aria-label="Remove screenshot"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || uploadingImg}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--wp-primary)] text-sm font-extrabold text-[var(--wp-primary-fg)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {submitting ? 'Sending Proof...' : 'Submit Payment Proof'}
              </button>
            </form>
          )}
        </>
      )}

      {/* Player Submission History */}
      {session && (
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/40 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[var(--wp-text)]">Your Agent Deposit Proofs</span>
            <button
              type="button"
              onClick={() => void loadMyDeposits()}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
            >
              <RefreshCw className={`h-3 w-3 ${loadingHistory ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {myDeposits.length === 0 ? (
            <div className="py-3 text-center text-xs text-[var(--wp-muted)]">
              No agent deposit screenshots submitted yet.
            </div>
          ) : (
            <div className="space-y-2">
              {myDeposits.map((dep) => {
                const safeImg = isSafeImageDataUrl(dep.screenshotDataUrl);
                return (
                  <div
                    key={dep.id}
                    className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)]/80 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {safeImg && (
                          <button
                            type="button"
                            onClick={() => setLightboxUrl(dep.screenshotDataUrl)}
                            className="h-11 w-14 shrink-0 overflow-hidden rounded-md border border-[var(--wp-border)]"
                          >
                            <img src={dep.screenshotDataUrl} alt={`Proof ${dep.id}`} className="h-full w-full object-cover" />
                          </button>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-[var(--wp-text)]">
                            <span className="tabular-nums">
                              {dep.currency} {dep.amount.toLocaleString()}
                            </span>
                            <span className="text-[10px] font-mono font-normal text-[var(--wp-muted)]">{dep.id}</span>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-[var(--wp-muted)]">
                            {getCountryByCode(dep.country).flag} {dep.agentName} · {dep.providerName}
                          </div>
                          <div className="mt-0.5 text-[10px] text-[var(--wp-muted)]">
                            {TimeFormatter.statementDate(dep.createdAt)}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {dep.status === 'pending' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400">
                            <Clock className="h-3.5 w-3.5" />
                            Pending
                          </span>
                        )}
                        {dep.status === 'approved' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--wp-primary)]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approved
                          </span>
                        )}
                        {dep.status === 'rejected' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-400">
                            <XCircle className="h-3.5 w-3.5" />
                            Failed / Rejected
                          </span>
                        )}
                      </div>
                    </div>

                    {dep.status === 'approved' && (
                      <div className="rounded-md border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/10 px-2.5 py-1.5 text-[11px] text-[var(--wp-primary)]">
                        Credited {dep.currency} {(dep.creditedAmount ?? dep.amount).toLocaleString()}
                        {dep.bonusAwarded ? ` (+ ${dep.bonusAwarded.toLocaleString()} bonus)` : ''}.
                      </div>
                    )}

                    {dep.status === 'rejected' && (
                      <div className="flex items-start gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                        <span>
                          <strong>Agent Message:</strong>{' '}
                          {dep.rejectionReason || 'Payment not received or could not be verified.'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Full-size Screenshot Lightbox */}
      {lightboxUrl && isSafeImageDataUrl(lightboxUrl) && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div className="relative max-h-[90vh] max-w-2xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              className="absolute -top-3 -right-3 flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-[var(--wp-surface)] text-[var(--wp-text)] hover:border-[var(--wp-primary)]"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightboxUrl}
              alt="Payment screenshot full view"
              className="max-h-[85vh] w-auto rounded-xl border border-[var(--wp-border)] object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
