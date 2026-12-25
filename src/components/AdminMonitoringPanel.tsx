import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  VolumeX,
} from 'lucide-react';
import { MoneyFormatter, TimeFormatter } from '../domain/businessLogic';
import type { AudioErrorRecord, BettingErrorRecord, SportsbookCashoutAuditRecord } from '../domain/types';
import { safeReadJson } from '../utils/safeFetch';

interface PaymentRow {
  txRef: string;
  userId: string;
  phone: string;
  amount: number;
  currency: string;
  gateway: string;
  status: string;
  providerRef?: string | null;
  recoveryAttempts?: number;
  lastProviderResponse?: string | null;
  createdAt: string;
}

interface MonitoringPayload {
  storageWarning?: string;
  paymentCounts: Record<string, number>;
  recoveryAttemptsTotal: number;
  payments: PaymentRow[];
  liabilities: {
    depositBalances: number;
    withdrawalBalances: number;
    bonusLiabilities: number;
    winningsLiabilities: number;
    lockedBalances: number;
    reconciliationMismatches: number;
  };
  recentCashouts: SportsbookCashoutAuditRecord[];
  bettingErrors: BettingErrorRecord[];
  audioErrors: AudioErrorRecord[];
}

export const AdminMonitoringPanel: React.FC<{
  authHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
}> = ({ authHeaders, onToast }) => {
  const [data, setData] = useState<MonitoringPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [refSearch, setRefSearch] = useState('');
  const [subTab, setSubTab] = useState<'payments' | 'cashouts' | 'errors'>('payments');
  const [busyRef, setBusyRef] = useState<string | null>(null);

  const loadMonitoring = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ status: statusFilter, ref: refSearch.trim() });
      const res = await fetch(`/api/admin/monitoring?${qs.toString()}`, { headers: authHeaders() });
      const json = await safeReadJson<MonitoringPayload & { ok?: boolean; error?: string }>(res);
      if (!res.ok) {
        onToast(json.error || 'Could not load monitoring dashboard');
        return;
      }
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onToast, statusFilter, refSearch]);

  useEffect(() => {
    void loadMonitoring();
  }, [loadMonitoring]);

  const handleRetryPayment = async (txRef: string) => {
    setBusyRef(txRef);
    try {
      const res = await fetch(`/api/payments/intents/${encodeURIComponent(txRef)}/refresh`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const json = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      onToast(res.ok ? `Status refreshed for ${txRef}` : json.error || 'Refresh failed');
      await loadMonitoring();
    } finally {
      setBusyRef(null);
    }
  };

  return (
    <div className="space-y-4">
      {data?.storageWarning && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>{data.storageWarning}</span>
        </div>
      )}

      {/* Liabilities & Reconciliation KPIs */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi title="Pending / Processing" value={String((data?.paymentCounts.pending ?? 0) + (data?.paymentCounts.processing ?? 0))} accent="text-amber-400" />
        <Kpi title="Failed / Expired" value={String((data?.paymentCounts.failed ?? 0) + (data?.paymentCounts.expired ?? 0))} accent="text-rose-400" />
        <Kpi title="Under Review" value={String(data?.paymentCounts.under_review ?? 0)} accent="text-sky-400" />
        <Kpi title="Recovery Attempts" value={String(data?.recoveryAttemptsTotal ?? 0)} />
        <Kpi title="Bonus Liability" value={MoneyFormatter.tsh(data?.liabilities.bonusLiabilities ?? 0)} accent="text-amber-300" />
        <Kpi
          title="Reconciliation"
          value={(data?.liabilities.reconciliationMismatches ?? 0) === 0 ? 'Balanced' : `${data?.liabilities.reconciliationMismatches} mismatch`}
          accent={(data?.liabilities.reconciliationMismatches ?? 0) === 0 ? 'text-[var(--wp-primary)]' : 'text-rose-400'}
        />
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-1">
          {[
            { id: 'payments' as const, label: 'Payment Recovery' },
            { id: 'cashouts' as const, label: `Cash-Out Audit (${data?.recentCashouts.length ?? 0})` },
            { id: 'errors' as const, label: `Bet & Audio Errors (${(data?.bettingErrors.length ?? 0) + (data?.audioErrors.length ?? 0)})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                subTab === t.id ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]' : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadMonitoring()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 text-xs font-semibold hover:border-[var(--wp-primary)]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {subTab === 'payments' && (
        <div className="wp-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-xs font-bold"
            >
              {['all', 'pending', 'processing', 'under_review', 'completed', 'failed', 'expired', 'reversed'].map((s) => (
                <option key={s} value={s}>{s.replace('_', ' ')}</option>
              ))}
            </select>
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--wp-muted)]" />
              <input
                type="text"
                value={refSearch}
                onChange={(e) => setRefSearch(e.target.value)}
                placeholder="Filter by txRef or providerRef..."
                className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] pr-3 pl-8 text-xs"
              />
            </div>
          </div>

          {!data || data.payments.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--wp-muted)]">No payment intents match this filter.</div>
          ) : (
            <div className="space-y-2">
              {data.payments.map((p) => (
                <div key={p.txRef} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold">{p.txRef}</span>
                      <span className="font-bold tabular-nums">{p.currency} {MoneyFormatter.tsh(p.amount)}</span>
                      <span className="uppercase text-[10px] font-bold text-amber-300">{p.status}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--wp-muted)]">
                      {p.phone} · {p.gateway} · Attempts: {p.recoveryAttempts ?? 0} · {TimeFormatter.statementDate(p.createdAt)}
                    </div>
                    {p.lastProviderResponse && (
                      <div className="mt-0.5 text-[11px] text-[var(--wp-muted)]">Last response: {p.lastProviderResponse}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busyRef === p.txRef}
                    onClick={() => void handleRetryPayment(p.txRef)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 text-[11px] font-bold hover:border-[var(--wp-primary)] disabled:opacity-60"
                  >
                    {busyRef === p.txRef ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                    Retry Check
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'cashouts' && (
        <div className="wp-card rounded-2xl p-4 space-y-2">
          {!data || data.recentCashouts.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--wp-muted)]">No sportsbook cash-out audit records yet.</div>
          ) : (
            data.recentCashouts.map((c) => (
              <div key={c.id} className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 text-xs space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold">#{c.betCode || c.betId.slice(0, 8)} · {c.userPhoneMask}</span>
                  <span className={`font-bold uppercase text-[10px] ${c.action === 'accepted' ? 'text-[var(--wp-primary)]' : c.action === 'duplicate' ? 'text-rose-400' : 'text-amber-300'}`}>
                    {c.action}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--wp-muted)] tabular-nums">
                  Stake: {c.currency} {MoneyFormatter.tsh(c.stake)} · Quoted: {c.currency} {MoneyFormatter.tsh(c.quotedAmount)} · Settled: {c.currency} {MoneyFormatter.tsh(c.settledAmount)}
                </div>
                <div className="text-[10px] text-[var(--wp-muted)]">{c.reason} · {TimeFormatter.statementDate(c.createdAt)}</div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'errors' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="wp-card rounded-2xl p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              Betting Submission Errors ({data?.bettingErrors.length ?? 0})
            </div>
            {!data || data.bettingErrors.length === 0 ? (
              <div className="py-4 text-center text-xs text-[var(--wp-muted)]">No betting errors logged.</div>
            ) : (
              data.bettingErrors.map((e) => (
                <div key={e.id} className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5 text-xs">
                  <div className="font-bold text-rose-300">{e.code}: {e.message}</div>
                  <div className="text-[10px] text-[var(--wp-muted)]">{TimeFormatter.statementDate(e.createdAt)}</div>
                </div>
              ))
            )}
          </div>

          <div className="wp-card rounded-2xl p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              <VolumeX className="h-4 w-4 text-sky-400" />
              Casino Audio Errors ({data?.audioErrors.length ?? 0})
            </div>
            {!data || data.audioErrors.length === 0 ? (
              <div className="py-4 text-center text-xs text-[var(--wp-muted)]">
                <CheckCircle2 className="mx-auto mb-1 h-5 w-5 text-[var(--wp-primary)]" />
                Zero casino audio errors recorded.
              </div>
            ) : (
              data.audioErrors.map((a) => (
                <div key={a.id} className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5 text-xs">
                  <div className="font-bold text-sky-300">{a.game} · {a.asset}</div>
                  <div className="text-[11px] text-[var(--wp-muted)]">{a.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const Kpi: React.FC<{ title: string; value: string; accent?: string }> = ({ title, value, accent }) => (
  <div className="wp-card rounded-xl p-3">
    <div className="flex items-center gap-1 text-[10px] font-semibold text-[var(--wp-muted)]">
      <Activity className="h-3 w-3 opacity-60" />
      {title}
    </div>
    <div className={`mt-1 text-sm font-black tabular-nums ${accent || 'text-[var(--wp-text)]'}`}>{value}</div>
  </div>
);
