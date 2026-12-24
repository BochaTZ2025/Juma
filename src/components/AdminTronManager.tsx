import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  ImagePlus,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { MoneyFormatter, TimeFormatter } from '../domain/businessLogic';
import type { TronDepositConfig, TronDepositSubmission } from '../domain/types';
import { safeReadJson } from '../utils/safeFetch';
import { TronMark, compressImageToDataUrl, isSafeImageDataUrl } from './TronDepositPanel';

interface AdminTronSummary {
  totalCount: number;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  pendingUsd: number;
  approvedUsd: number;
}

interface AdminTronManagerProps {
  authHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
  onDataChanged?: () => void;
}

export const AdminTronManager: React.FC<AdminTronManagerProps> = ({
  authHeaders,
  onToast,
  onDataChanged,
}) => {
  const [subView, setSubView] = useState<'queue' | 'settings'>('queue');
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<TronDepositConfig>({
    enabled: true,
    walletAddress: '',
    networkLabel: 'TRON (TRC-20)',
    acceptedAssets: 'USDT (TRC-20) & TRX',
    minUsd: 5,
    maxUsd: 50000,
    instructions: '',
    qrImageDataUrl: null,
    updatedAt: null,
  });
  const [deposits, setDeposits] = useState<TronDepositSubmission[]>([]);
  const [summary, setSummary] = useState<AdminTronSummary>({
    totalCount: 0,
    pendingCount: 0,
    approvedCount: 0,
    rejectedCount: 0,
    pendingUsd: 0,
    approvedUsd: 0,
  });

  // Queue filter state
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [search, setSearch] = useState('');

  // Settings form drafts
  const [walletDraft, setWalletDraft] = useState('');
  const [networkDraft, setNetworkDraft] = useState('TRON (TRC-20)');
  const [assetsDraft, setAssetsDraft] = useState('USDT (TRC-20) & TRX');
  const [minUsdDraft, setMinUsdDraft] = useState('5');
  const [maxUsdDraft, setMaxUsdDraft] = useState('50000');
  const [instructionsDraft, setInstructionsDraft] = useState('');
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [qrDraft, setQrDraft] = useState<string | null>(null);
  const [autoQrPreview, setAutoQrPreview] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const qrInputRef = useRef<HTMLInputElement | null>(null);

  // Review modal state
  const [selected, setSelected] = useState<TronDepositSubmission | null>(null);
  const [creditDraft, setCreditDraft] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/tron', { headers: authHeaders() });
      if (!res.ok) return;
      const data = await safeReadJson<{
        config?: TronDepositConfig;
        deposits?: TronDepositSubmission[];
        summary?: AdminTronSummary;
      }>(res);
      if (data.config) {
        setConfig(data.config);
        setWalletDraft(data.config.walletAddress || '');
        setNetworkDraft(data.config.networkLabel || 'TRON (TRC-20)');
        setAssetsDraft(data.config.acceptedAssets || 'USDT (TRC-20) & TRX');
        setMinUsdDraft(String(data.config.minUsd ?? 5));
        setMaxUsdDraft(String(data.config.maxUsd ?? 50000));
        setInstructionsDraft(data.config.instructions || '');
        setEnabledDraft(Boolean(data.config.enabled));
        setQrDraft(data.config.qrImageDataUrl ?? null);
      }
      if (Array.isArray(data.deposits)) setDeposits(data.deposits);
      if (data.summary) setSummary(data.summary);
    } catch {
      onToast('Could not load TRON deposit data');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const addr = walletDraft.trim();
    if (!addr || (qrDraft && isSafeImageDataUrl(qrDraft))) {
      setAutoQrPreview('');
      return;
    }
    let active = true;
    QRCode.toDataURL(addr, { width: 180, margin: 1, color: { dark: '#0b0c0d', light: '#ffffff' } })
      .then((url) => {
        if (active) setAutoQrPreview(url);
      })
      .catch(() => {
        if (active) setAutoQrPreview('');
      });
    return () => {
      active = false;
    };
  }, [walletDraft, qrDraft]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deposits.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return `${d.id} ${d.userPhone} ${d.txHash} ${d.asset} ${d.currency} ${d.note}`.toLowerCase().includes(q);
    });
  }, [deposits, statusFilter, search]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch('/api/admin/tron/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          enabled: enabledDraft,
          walletAddress: walletDraft.trim(),
          networkLabel: networkDraft.trim(),
          acceptedAssets: assetsDraft.trim(),
          minUsd: Number(minUsdDraft) || 5,
          maxUsd: Number(maxUsdDraft) || 50000,
          instructions: instructionsDraft.trim(),
          qrImageDataUrl: qrDraft,
        }),
      });
      const data = await safeReadJson<{ config?: TronDepositConfig; error?: string }>(res);
      if (!res.ok || !data.config) {
        throw new Error(data.error || 'Failed to save TRON details');
      }
      setConfig(data.config);
      onToast('TRON deposit details saved and live for players');
      onDataChanged?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save TRON settings');
    } finally {
      setSavingConfig(false);
    }
  };

  const handlePickQr = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const url = await compressImageToDataUrl(file, 640, 0.85);
      setQrDraft(url);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid QR image');
    }
  };

  const openReview = (dep: TronDepositSubmission) => {
    setSelected(dep);
    setCreditDraft(String(dep.amount));
    setRejectReason('');
  };

  const submitReview = async (dep: TronDepositSubmission, action: 'approve' | 'reject') => {
    setReviewingId(dep.id);
    try {
      const bodyPayload: Record<string, unknown> = { action };
      if (action === 'approve') {
        const parsed = Number(creditDraft);
        if (Number.isFinite(parsed) && parsed > 0) bodyPayload.creditAmount = parsed;
      } else {
        bodyPayload.reason = rejectReason.trim() || 'Screenshot payment could not be verified';
      }

      const res = await fetch(`/api/admin/tron/deposits/${encodeURIComponent(dep.id)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(bodyPayload),
      });
      const data = await safeReadJson<{ deposit?: TronDepositSubmission; bonusAwarded?: number; error?: string }>(res);
      if (!res.ok || !data.deposit) {
        throw new Error(data.error || 'Review failed');
      }

      setDeposits((prev) => prev.map((item) => (item.id === dep.id ? data.deposit! : item)));
      setSelected(null);
      await loadData();
      onDataChanged?.();

      if (action === 'approve') {
        const bonusNote = data.bonusAwarded ? ` (+${dep.currency} ${data.bonusAwarded} bonus)` : '';
        onToast(`Approved ${dep.id}: credited ${dep.currency} ${Number(data.deposit.creditedAmount ?? dep.amount).toLocaleString()}${bonusNote}`);
      } else {
        onToast(`Rejected ${dep.id}`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Sub-View Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EF0027]/12 text-[#FF3B5C]">
            <TronMark className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--wp-text)]">TRON (TRC-20) Deposits & Approvals</h2>
            <p className="text-xs text-[var(--wp-muted)]">
              {config.walletAddress
                ? `Active wallet: ${config.walletAddress.slice(0, 8)}…${config.walletAddress.slice(-6)} · ${config.enabled ? 'Accepting deposits' : 'Paused'}`
                : 'No TRON wallet address configured yet'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setSubView('queue')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                subView === 'queue'
                  ? 'bg-[var(--wp-primary)] text-white'
                  : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              <span>Payment Proofs</span>
              {summary.pendingCount > 0 && (
                <span className="tabular-nums opacity-90">({summary.pendingCount})</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubView('settings')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                subView === 'settings'
                  ? 'bg-[var(--wp-primary)] text-white'
                  : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Wallet Details</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
            title="Refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4">
          <div className="text-xs text-[var(--wp-muted)]">Pending Review</div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-xl font-bold text-amber-400">{summary.pendingCount}</span>
            <span className="text-xs text-[var(--wp-muted)]">${summary.pendingUsd.toFixed(2)}</span>
          </div>
        </div>
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4">
          <div className="text-xs text-[var(--wp-muted)]">Approved Total</div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-xl font-bold text-emerald-400">{summary.approvedCount}</span>
            <span className="text-xs text-[var(--wp-muted)]">${summary.approvedUsd.toFixed(2)}</span>
          </div>
        </div>
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4">
          <div className="text-xs text-[var(--wp-muted)]">Rejected</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-[var(--wp-text)]">{summary.rejectedCount}</div>
        </div>
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4">
          <div className="text-xs text-[var(--wp-muted)]">Channel Status</div>
          <div className={`mt-1 text-sm font-bold ${config.enabled && config.walletAddress ? 'text-emerald-400' : 'text-amber-400'}`}>
            {config.enabled && config.walletAddress ? 'Live for Players' : 'Setup Needed'}
          </div>
        </div>
      </div>

      {/* Sub-View 1: Screenshot Proofs Queue */}
      {subView === 'queue' ? (
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--wp-border)] p-4">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--wp-bg)] p-0.5">
              {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-[var(--wp-surface-variant)] text-[var(--wp-text)]'
                      : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  {st}
                  {st === 'pending' && summary.pendingCount > 0 ? ` (${summary.pendingCount})` : ''}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--wp-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, phone, TxHash…"
                className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] pl-8 pr-3 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              />
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--wp-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Loading payment proofs…</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 px-4 text-center">
              <div className="text-sm font-semibold text-[var(--wp-text)]">
                No {statusFilter === 'all' ? '' : statusFilter} TRON deposits
              </div>
              <p className="mt-1 text-xs text-[var(--wp-muted)]">
                {!config.walletAddress
                  ? 'Save your TRON wallet address in Wallet Details so players can start submitting proofs.'
                  : 'Submitted screenshots from players will appear here for one-click review.'}
              </p>
              {!config.walletAddress && (
                <button
                  type="button"
                  onClick={() => setSubView('settings')}
                  className="mt-3 rounded-lg bg-[var(--wp-primary)] px-4 py-2 text-xs font-bold text-white"
                >
                  Configure TRON Wallet
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--wp-border)] bg-[var(--wp-bg)]/40 text-[11px] font-semibold text-[var(--wp-muted)]">
                  <tr>
                    <th className="px-4 py-2.5">Screenshot</th>
                    <th className="px-4 py-2.5">Reference & Player</th>
                    <th className="px-4 py-2.5">Asset / TxHash</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--wp-border)]">
                  {filtered.map((dep) => {
                    const validShot = isSafeImageDataUrl(dep.screenshotDataUrl);
                    return (
                      <tr key={dep.id} className="hover:bg-[var(--wp-bg)]/40 transition-colors">
                        <td className="px-4 py-3">
                          {validShot ? (
                            <button
                              type="button"
                              onClick={() => openReview(dep)}
                              className="group relative h-12 w-12 overflow-hidden rounded-lg border border-[var(--wp-border)] bg-black"
                              title="Inspect screenshot"
                            >
                              <img src={dep.screenshotDataUrl} alt={dep.id} className="h-full w-full object-cover" />
                              <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                                <Eye className="h-4 w-4 text-white" />
                              </span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-[var(--wp-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-[var(--wp-text)]">{dep.id}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--wp-muted)] tabular-nums">
                            {dep.userPhone} · {dep.country} · {TimeFormatter.statementDate(dep.createdAt)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[var(--wp-text)]">{dep.asset}</div>
                          {dep.txHash ? (
                            <button
                              type="button"
                              onClick={() => void handleCopy(dep.id, dep.txHash)}
                              className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                            >
                              <span>
                                {dep.txHash.slice(0, 10)}…{dep.txHash.slice(-6)}
                              </span>
                              {copiedKey === dep.id ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          ) : (
                            <span className="mt-0.5 block text-[11px] text-[var(--wp-muted)]">No TxHash provided</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <div className="font-bold text-[var(--wp-text)]">
                            {MoneyFormatter.money(dep.amount, dep.currency)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--wp-muted)]">
                            ≈ ${dep.usdAmount.toFixed(2)} USD
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {dep.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approved
                            </span>
                          ) : dep.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400">
                              <XCircle className="h-3.5 w-3.5" />
                              Rejected
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400">
                              <Clock className="h-3.5 w-3.5" />
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openReview(dep)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                              dep.status === 'pending'
                                ? 'bg-[var(--wp-primary)] text-white hover:brightness-110'
                                : 'border border-[var(--wp-border)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                            }`}
                          >
                            {dep.status === 'pending' ? 'Review & Credit' : 'View Proof'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Sub-View 2: Admin TRON Wallet Details Settings */
        <form
          onSubmit={handleSaveConfig}
          className="grid grid-cols-1 gap-5 lg:grid-cols-12 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-5"
        >
          <div className="lg:col-span-8 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--wp-border)] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--wp-text)]">Save TRON Receiving Details</h3>
                <p className="text-xs text-[var(--wp-muted)]">
                  Shown directly to players when they select TRON on the Deposit screen.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--wp-text)]">
                <input
                  type="checkbox"
                  checked={enabledDraft}
                  onChange={(e) => setEnabledDraft(e.target.checked)}
                  className="h-4 w-4 accent-[var(--wp-primary)]"
                />
                <span>Enabled</span>
              </label>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-tron-addr" className="text-xs font-semibold text-[var(--wp-muted)]">
                TRON (TRC-20) Wallet Address
              </label>
              <input
                id="admin-tron-addr"
                type="text"
                value={walletDraft}
                onChange={(e) => setWalletDraft(e.target.value)}
                placeholder="e.g. TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf"
                className="h-11 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 font-mono text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="admin-tron-net" className="text-xs font-semibold text-[var(--wp-muted)]">
                  Network Label
                </label>
                <input
                  id="admin-tron-net"
                  type="text"
                  value={networkDraft}
                  onChange={(e) => setNetworkDraft(e.target.value)}
                  placeholder="TRON (TRC-20)"
                  className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="admin-tron-assets" className="text-xs font-semibold text-[var(--wp-muted)]">
                  Accepted Assets
                </label>
                <input
                  id="admin-tron-assets"
                  type="text"
                  value={assetsDraft}
                  onChange={(e) => setAssetsDraft(e.target.value)}
                  placeholder="USDT (TRC-20) & TRX"
                  className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="admin-tron-min" className="text-xs font-semibold text-[var(--wp-muted)]">
                  Min Deposit (USD)
                </label>
                <input
                  id="admin-tron-min"
                  type="number"
                  min="1"
                  value={minUsdDraft}
                  onChange={(e) => setMinUsdDraft(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-bold tabular-nums text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="admin-tron-max" className="text-xs font-semibold text-[var(--wp-muted)]">
                  Max Deposit (USD)
                </label>
                <input
                  id="admin-tron-max"
                  type="number"
                  min="1"
                  value={maxUsdDraft}
                  onChange={(e) => setMaxUsdDraft(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-bold tabular-nums text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-tron-inst" className="text-xs font-semibold text-[var(--wp-muted)]">
                Payment Instructions for Players
              </label>
              <textarea
                id="admin-tron-inst"
                rows={3}
                value={instructionsDraft}
                onChange={(e) => setInstructionsDraft(e.target.value)}
                placeholder="Instructions shown under the wallet address…"
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-[var(--wp-muted)] tabular-nums">
                {config.updatedAt ? `Last saved: ${TimeFormatter.statementDate(config.updatedAt)}` : 'Not saved yet'}
              </span>
              <button
                type="submit"
                disabled={savingConfig}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--wp-primary)] px-5 py-2.5 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {savingConfig ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                <span>Save TRON Details</span>
              </button>
            </div>
          </div>

          {/* Right Preview Column: QR Code */}
          <div className="lg:col-span-4 flex flex-col items-center justify-start gap-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]/50 p-4">
            <div className="text-xs font-semibold text-[var(--wp-text)]">QR Code Preview</div>
            <div className="flex h-44 w-44 items-center justify-center rounded-xl bg-white p-2.5 shadow-sm">
              {qrDraft && isSafeImageDataUrl(qrDraft) ? (
                <img src={qrDraft} alt="Custom TRON QR" className="h-full w-full object-contain" />
              ) : autoQrPreview ? (
                <img src={autoQrPreview} alt="Auto-generated TRON QR" className="h-full w-full object-contain" />
              ) : (
                <span className="text-center text-[11px] text-neutral-500">Enter a wallet address to auto-generate QR</span>
              )}
            </div>
            <p className="text-center text-[11px] text-[var(--wp-muted)]">
              {qrDraft ? 'Using custom uploaded QR image' : 'Auto-generated from wallet address'}
            </p>
            <input
              ref={qrInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handlePickQr(e.target.files?.[0])}
              className="hidden"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => qrInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--wp-text)] hover:border-[var(--wp-primary)]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                Upload QR
              </button>
              {qrDraft && (
                <button
                  type="button"
                  onClick={() => setQrDraft(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 px-2.5 py-1.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      {/* Full-Size Screenshot Review & Approval Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setSelected(null)}
        >
          <div
            className="grid max-h-[92vh] w-full max-w-4xl grid-cols-1 overflow-y-auto rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] md:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Screenshot Pane */}
            <div className="flex items-center justify-center bg-[#070809] p-4 md:col-span-7">
              {isSafeImageDataUrl(selected.screenshotDataUrl) ? (
                <img
                  src={selected.screenshotDataUrl}
                  alt={`Payment proof ${selected.id}`}
                  className="max-h-[75vh] w-auto rounded-lg object-contain"
                />
              ) : (
                <div className="text-xs text-[var(--wp-muted)]">No screenshot attached</div>
              )}
            </div>

            {/* Details & Decision Pane */}
            <div className="flex flex-col justify-between gap-4 p-5 md:col-span-5">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 border-b border-[var(--wp-border)] pb-3">
                  <div>
                    <div className="font-mono text-sm font-bold text-[var(--wp-text)]">{selected.id}</div>
                    <div className="mt-0.5 text-xs text-[var(--wp-muted)] tabular-nums">
                      {TimeFormatter.statementDate(selected.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="rounded-lg p-1 text-[var(--wp-muted)] hover:bg-[var(--wp-bg)] hover:text-[var(--wp-text)]"
                    aria-label="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <dl className="space-y-2.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--wp-muted)]">Player</dt>
                    <dd className="font-semibold text-[var(--wp-text)] tabular-nums">
                      {selected.userPhone} · {selected.country}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--wp-muted)]">Asset</dt>
                    <dd className="font-semibold text-[var(--wp-text)]">{selected.asset}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[var(--wp-muted)]">Submitted Amount</dt>
                    <dd className="font-bold text-[var(--wp-text)] tabular-nums">
                      {MoneyFormatter.money(selected.amount, selected.currency)} (≈ ${selected.usdAmount.toFixed(2)})
                    </dd>
                  </div>
                  {selected.txHash && (
                    <div className="space-y-1">
                      <dt className="text-[var(--wp-muted)]">TxHash</dt>
                      <dd className="flex items-center gap-1.5 rounded-lg bg-[var(--wp-bg)] p-2 font-mono text-[11px] break-all text-[var(--wp-text)]">
                        <span className="flex-1">{selected.txHash}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(`modal-${selected.id}`, selected.txHash)}
                          className="shrink-0 text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                        >
                          {copiedKey === `modal-${selected.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </dd>
                    </div>
                  )}
                  {selected.promoCode && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--wp-muted)]">Promo Code</dt>
                      <dd className="font-mono font-semibold text-amber-400">{selected.promoCode}</dd>
                    </div>
                  )}
                  {selected.note && (
                    <div className="space-y-1">
                      <dt className="text-[var(--wp-muted)]">Player Note</dt>
                      <dd className="rounded-lg bg-[var(--wp-bg)] p-2 text-[var(--wp-text)]">{selected.note}</dd>
                    </div>
                  )}
                </dl>

                {selected.status === 'pending' ? (
                  <div className="space-y-3 border-t border-[var(--wp-border)] pt-3">
                    <div className="space-y-1">
                      <label htmlFor="tron-credit-amt" className="text-xs font-semibold text-[var(--wp-muted)]">
                        Amount to Credit ({selected.currency})
                      </label>
                      <input
                        id="tron-credit-amt"
                        type="number"
                        min="0"
                        step="any"
                        value={creditDraft}
                        onChange={(e) => setCreditDraft(e.target.value)}
                        className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-sm font-bold tabular-nums text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="tron-reject-reason" className="text-xs font-semibold text-[var(--wp-muted)]">
                        Rejection Reason (if rejecting)
                      </label>
                      <input
                        id="tron-reject-reason"
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="e.g. Blurry screenshot / TxHash not found"
                        className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs text-[var(--wp-text)] focus:border-rose-500 focus:outline-none"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 text-xs space-y-1">
                    <div className={`font-bold ${selected.status === 'approved' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {selected.status === 'approved' ? 'Approved & Credited' : 'Rejected'}
                    </div>
                    {selected.reviewedBy && (
                      <div className="text-[11px] text-[var(--wp-muted)]">
                        Reviewed by {selected.reviewedBy} · {selected.reviewedAt ? TimeFormatter.statementDate(selected.reviewedAt) : ''}
                      </div>
                    )}
                    {selected.status === 'approved' && selected.creditedAmount != null && (
                      <div className="text-[11px] text-[var(--wp-text)] tabular-nums">
                        Credited: {MoneyFormatter.money(selected.creditedAmount, selected.currency)}
                        {selected.bonusAwarded ? ` (+${selected.bonusAwarded} bonus)` : ''}
                      </div>
                    )}
                    {selected.rejectionReason && (
                      <div className="text-[11px] text-rose-300">{selected.rejectionReason}</div>
                    )}
                  </div>
                )}
              </div>

              {selected.status === 'pending' && (
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    type="button"
                    disabled={reviewingId === selected.id}
                    onClick={() => void submitReview(selected, 'reject')}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs font-bold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={reviewingId === selected.id}
                    onClick={() => void submitReview(selected, 'approve')}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--wp-primary)] text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
                  >
                    {reviewingId === selected.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Approve & Credit
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
