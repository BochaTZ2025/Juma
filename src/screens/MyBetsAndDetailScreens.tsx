import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Gift,
  History,
  Loader2,
  Printer,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { localEngine } from '../data/localEngine';
import { readServerToken } from '../data/storage';
import { CashoutHelper, MoneyFormatter, OddsFormatter, TimeFormatter, getSportDisplay } from '../domain/businessLogic';
import { type BetRow, type SportsbookCashoutAuditRecord, type SportsbookCashoutQuote, Lang } from '../domain/types';
import { useApp } from '../state/AppContext';
import { downloadReceiptPng, generateQrDataUrl, shareBetReceipt } from '../utils/qrAndReceipt';
import { safeReadJson } from '../utils/safeFetch';

function makeIdempotencyKey(): string {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `co-${rand}`;
}

function formatBetStatusBadge(status: BetRow['status']): { label: string; cls: string } {
  switch (status) {
    case 'won':
      return { label: 'Won', cls: 'text-[#00D982] bg-[#00D982]/15' };
    case 'cashed_out':
      return { label: 'Cashed Out', cls: 'text-[#00D982] bg-[#00D982]/15' };
    case 'lost':
      return { label: 'Lost', cls: 'text-rose-400 bg-rose-500/15' };
    case 'void':
      return { label: 'Void / Refund', cls: 'text-sky-400 bg-sky-500/15' };
    default:
      return { label: 'Open', cls: 'text-amber-300 bg-amber-500/15' };
  }
}

interface CashoutReceipt {
  txRef: string;
  betId: string;
  betCode: string;
  quoteId: string;
  stake: number;
  amount: number;
  fractionPct: number;
  currency: string;
  settledAt: string;
}

interface CashoutModalState {
  bet: BetRow;
  fractionPct: number;
  loadingQuote: boolean;
  quote: SportsbookCashoutQuote | null;
  error: string | null;
  accepting: boolean;
  receipt: CashoutReceipt | null;
}

const ServerCashoutConfirmModal: React.FC<{
  state: CashoutModalState;
  onClose: () => void;
  onRefreshQuote: () => void;
  onAcceptQuote: () => void;
}> = ({ state, onClose, onRefreshQuote, onAcceptQuote }) => {
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (!state.quote?.expiresAt || !state.quote.eligible || state.receipt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const ms = Date.parse(state.quote!.expiresAt) - Date.now();
      setSecondsLeft(Math.max(0, Math.ceil(ms / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [state.quote, state.receipt]);

  const expired = Boolean(state.quote?.eligible && !state.receipt && secondsLeft <= 0);

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Cash-Out"
      onClick={() => !state.accepting && onClose()}
    >
      <div
        className="wp-card wp-animate-enter w-full max-w-md space-y-4 rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-[var(--wp-border)] pb-3">
          <div>
            <h2 className="text-base font-black text-[var(--wp-text)]">
              {state.receipt ? 'Cash-Out Confirmed' : 'Confirm Cash-Out Offer'}
            </h2>
            <div className="text-xs text-[var(--wp-muted)]">
              Ticket #{state.bet.betCode || state.bet.id.slice(0, 8)} · {state.fractionPct}% Cash-Out
            </div>
          </div>
          <button
            type="button"
            disabled={state.accepting}
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
            aria-label="Close cash-out modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {state.receipt ? (
          <div className="wp-animate-confirm space-y-3 rounded-xl border border-[var(--wp-primary)]/40 bg-[var(--wp-primary)]/10 p-4 text-xs">
            <div className="flex items-center gap-2 text-sm font-black text-[var(--wp-primary)]">
              <CheckCircle2 className="h-5 w-5" />
              Credited {state.receipt.currency} {MoneyFormatter.tsh(state.receipt.amount)}
            </div>
            <div className="space-y-1 text-[var(--wp-text)]">
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Transaction Ref</span>
                <span className="font-mono font-bold">{state.receipt.txRef}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Quote ID</span>
                <span className="font-mono">{state.receipt.quoteId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Original Stake</span>
                <span className="tabular-nums font-bold">{state.receipt.currency} {MoneyFormatter.tsh(state.receipt.stake)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--wp-muted)]">Confirmed At</span>
                <span className="tabular-nums">{TimeFormatter.exactReceiptTime(state.receipt.settledAt)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="wp-btn-primary h-10 w-full rounded-xl text-xs"
            >
              Done
            </button>
          </div>
        ) : state.loadingQuote ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-xs text-[var(--wp-muted)]">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--wp-primary)]" />
            Fetching verified server cash-out quote...
          </div>
        ) : (
          <div className="space-y-3">
            {state.error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{state.error}</span>
              </div>
            )}

            {state.quote && !state.quote.eligible && (
              <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                <div className="font-bold">Cash-Out Unavailable</div>
                <p className="opacity-90">{state.quote.reason || 'This bet is currently not eligible for cash-out.'}</p>
                <button
                  type="button"
                  onClick={onRefreshQuote}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-400/40 bg-black/20 px-3 text-xs font-bold text-amber-200 hover:bg-black/30"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Check Again
                </button>
              </div>
            )}

            {state.quote && state.quote.eligible && (
              <>
                <div className="rounded-xl border border-[var(--wp-primary)]/35 bg-[var(--wp-bg)] p-4 text-center space-y-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                    Authorized Cash-Out Offer
                  </div>
                  <div className="wp-animate-value text-3xl font-black text-[var(--wp-primary)] tabular-nums">
                    {state.quote.currency} {MoneyFormatter.tsh(state.quote.amount)}
                  </div>
                  <div className="flex items-center justify-center gap-3 text-[11px] text-[var(--wp-muted)] tabular-nums">
                    <span>Stake: {state.quote.currency} {MoneyFormatter.tsh(state.quote.stake)}</span>
                    <span>•</span>
                    <span>Max Return: {state.quote.currency} {MoneyFormatter.tsh(state.quote.potentialReturn)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-2)] px-3 py-2 text-xs">
                  <span className="text-[var(--wp-muted)] font-mono">Quote: {state.quote.quoteId}</span>
                  <span className={`font-black tabular-nums ${expired ? 'text-rose-400' : secondsLeft <= 5 ? 'text-amber-400' : 'text-[var(--wp-primary)]'}`}>
                    {expired ? 'Expired' : `Expires in ${secondsLeft}s`}
                  </span>
                </div>

                <p className="text-[11px] leading-relaxed text-[var(--wp-muted)]">
                  Accepting this offer closes {state.fractionPct >= 100 ? 'the entire bet' : `${state.fractionPct}% of this bet`} immediately. Payout is confirmed only by the server and cannot be reversed.
                </p>

                <div className="flex items-center gap-2">
                  {expired ? (
                    <button
                      type="button"
                      onClick={onRefreshQuote}
                      className="wp-btn-primary flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-xs"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Refresh Quote
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={state.accepting}
                      onClick={onAcceptQuote}
                      className="wp-btn-primary flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-xs disabled:opacity-60"
                    >
                      {state.accepting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                      {state.accepting
                        ? 'Confirming with Server...'
                        : `Confirm ${state.quote.currency} ${MoneyFormatter.tsh(state.quote.amount)}`}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={state.accepting}
                    onClick={onClose}
                    className="wp-btn-secondary h-11 rounded-xl px-4 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const MyBetsScreen: React.FC = () => {
  const { lang, session, bets, vouchers, matches, navigate, refreshAll, pullServerSnapshot, setShowOffBet, showToast } = useApp();
  const sw = lang === Lang.SW;
  const [tab, setTab] = useState<'all' | 'pending' | 'settled' | 'cashout_history'>('all');
  const [cashoutHistory, setCashoutHistory] = useState<SportsbookCashoutAuditRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [modalState, setModalState] = useState<CashoutModalState | null>(null);
  const currency = session?.currency || 'TZS';

  const matchById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);

  const loadCashoutHistory = useCallback(async () => {
    const token = readServerToken();
    if (!token) return;
    setLoadingHistory(true);
    try {
      const res = await fetch('/api/bets/cashout/history', { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const data = await safeReadJson<{ history?: SportsbookCashoutAuditRecord[] }>(res);
      if (Array.isArray(data.history)) setCashoutHistory(data.history);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'cashout_history') void loadCashoutHistory();
  }, [tab, loadCashoutHistory]);

  const requestServerQuote = useCallback(async (bet: BetRow, fractionPct = 100) => {
    const token = readServerToken();
    if (!token) {
      showToast('Please sign in to request a cash-out quote');
      navigate('auth?mode=login');
      return;
    }
    setModalState({
      bet,
      fractionPct,
      loadingQuote: true,
      quote: null,
      error: null,
      accepting: false,
      receipt: null,
    });
    try {
      const res = await fetch(`/api/bets/${encodeURIComponent(bet.id)}/cashout/quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ fractionPct }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string; quote?: SportsbookCashoutQuote }>(res);
      if (!res.ok || !data.quote) {
        setModalState((prev) =>
          prev ? { ...prev, loadingQuote: false, error: data.error || 'Could not retrieve cash-out quote.' } : null
        );
        return;
      }
      setModalState((prev) => (prev ? { ...prev, loadingQuote: false, quote: data.quote!, error: null } : null));
    } catch {
      setModalState((prev) =>
        prev ? { ...prev, loadingQuote: false, error: 'Network error fetching cash-out quote.' } : null
      );
    }
  }, [navigate, showToast]);

  const acceptServerQuote = useCallback(async () => {
    if (!modalState?.quote || !modalState.quote.eligible || modalState.accepting) return;
    const token = readServerToken();
    if (!token) return;

    setModalState((prev) => (prev ? { ...prev, accepting: true, error: null } : null));
    const idemKey = makeIdempotencyKey();
    try {
      const res = await fetch(`/api/bets/${encodeURIComponent(modalState.bet.id)}/cashout/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': idemKey,
        },
        body: JSON.stringify({
          quoteId: modalState.quote.quoteId,
          idempotencyKey: idemKey,
        }),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        code?: string;
        error?: string;
        freshQuote?: SportsbookCashoutQuote;
        receipt?: CashoutReceipt;
      }>(res);

      if (!res.ok || !data.ok) {
        if (data.code === 'ODDS_CHANGED' && data.freshQuote) {
          setModalState((prev) =>
            prev
              ? { ...prev, accepting: false, quote: data.freshQuote!, error: data.error || 'Offer updated. Please confirm the new amount.' }
              : null
          );
          return;
        }
        setModalState((prev) =>
          prev ? { ...prev, accepting: false, error: data.error || 'Cash-out was not confirmed by server.' } : null
        );
        await pullServerSnapshot?.();
        return;
      }

      setModalState((prev) => (prev ? { ...prev, accepting: false, receipt: data.receipt || null } : null));
      await pullServerSnapshot?.();
      refreshAll();
      void loadCashoutHistory();
      showToast(`Cash-out confirmed! Ref: ${data.receipt?.txRef || ''}`);
    } catch {
      setModalState((prev) =>
        prev ? { ...prev, accepting: false, error: 'Connection interrupted. Your bet remains unchanged until verified.' } : null
      );
      await pullServerSnapshot?.();
    }
  }, [modalState, pullServerSnapshot, refreshAll, loadCashoutHistory, showToast]);

  const filtered = useMemo(() => {
    if (tab === 'pending') return bets.filter((b) => b.status === 'pending');
    if (tab === 'settled') return bets.filter((b) => b.status !== 'pending');
    return bets;
  }, [bets, tab]);

  if (!session) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center space-y-4">
        <h1 className="text-xl font-black">{sw ? 'Bets Zangu' : 'My Bets'}</h1>
        <p className="text-sm text-[var(--wp-muted)]">
          {sw
            ? 'Ingia kwenye akaunti kuona tiketi zako zote na Cash Out.'
            : 'Sign in to your account to view all your tickets and Cash Out.'}
        </p>
        <button type="button" onClick={() => navigate('auth?mode=login')} className="wp-btn-primary px-6 py-3 text-sm">
          {sw ? 'INGIA SASA' : 'LOG IN'}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-3 px-3 py-4 pb-24">
      <h1 className="text-lg font-black">{sw ? 'Bets Zangu' : 'My Bets'} ({bets.length})</h1>

      {vouchers.filter((v) => !v.used).length > 0 && (
        <div className="rounded-xl border border-[#00D982]/40 bg-[#00D982]/10 p-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-[#00D982]">
            <Gift className="h-4 w-4" />
            {sw
              ? `Una Free Bet ${vouchers.filter((v) => !v.used).length} zinazoweza kutumika!`
              : `You have ${vouchers.filter((v) => !v.used).length} Free Bet(s) available!`}
          </div>
          <button type="button" onClick={() => navigate('betslip')} className="wp-btn-primary rounded-lg px-3 py-1.5 text-xs">
            {sw ? 'Tumia' : 'Use'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-1">
        {[
          { id: 'all' as const, label: `${sw ? 'Zote' : 'All'} (${bets.length})` },
          { id: 'pending' as const, label: `${sw ? 'Wazi' : 'Open'} (${bets.filter((b) => b.status === 'pending').length})` },
          { id: 'settled' as const, label: `${sw ? 'Kamili' : 'Settled'} (${bets.filter((b) => b.status !== 'pending').length})` },
          { id: 'cashout_history' as const, label: 'Cash-Outs' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[40px] rounded-lg px-1 py-2 text-[11px] font-extrabold transition ${
              tab === t.id
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                : 'text-[var(--wp-muted)] hover:bg-[var(--wp-surface-variant)] hover:text-[var(--wp-text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'cashout_history' ? (
        <div className="wp-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
              <History className="h-4 w-4 text-[var(--wp-primary)]" />
              Server-Confirmed Cash-Out History
            </span>
            <button
              type="button"
              onClick={() => void loadCashoutHistory()}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
            >
              <RefreshCw className={`h-3 w-3 ${loadingHistory ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
          {cashoutHistory.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--wp-muted)]">No cash-out transactions yet.</div>
          ) : (
            <div className="space-y-2">
              {cashoutHistory.map((row) => (
                <div key={row.id} className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold">#{row.betCode || row.betId.slice(0, 8)}</span>
                    <span
                      className={`text-[11px] font-bold uppercase ${
                        row.action === 'accepted'
                          ? 'text-[var(--wp-primary)]'
                          : row.action === 'refund'
                            ? 'text-sky-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {row.action}
                    </span>
                  </div>
                  <div className="flex justify-between text-[var(--wp-muted)] tabular-nums">
                    <span>Stake: {row.currency} {MoneyFormatter.tsh(row.stake)}</span>
                    <span className="font-bold text-[var(--wp-text)]">
                      {row.action === 'accepted' ? `Paid: ${row.currency} ${MoneyFormatter.tsh(row.settledAmount)}` : row.reason}
                    </span>
                  </div>
                  <div className="flex justify-between text-[10px] text-[var(--wp-muted)] font-mono">
                    <span>Ref: {row.txRef || row.quoteId || row.id}</span>
                    <span>{TimeFormatter.statementDate(row.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-8 text-center text-sm text-[var(--wp-muted)]">
          {sw ? 'Hakuna tiketi kwenye kichujio hiki.' : 'No tickets found in this filter.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((bet) => {
            const estimate = CashoutHelper.quoteForBet(bet, matchById);
            const has2Up = bet.legs.some((l) => l.earlyPayout2Up);
            const statusBadge = formatBetStatusBadge(bet.status);

            return (
              <div key={bet.id} className="wp-card wp-animate-enter space-y-2.5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => navigate(`bet/${bet.id}`)} className="text-left min-w-0">
                    <div className="text-sm font-black hover:underline">
                      Ticket #{bet.betCode || bet.id.slice(0, 8)} · {bet.legs.length} {sw ? 'Mechi' : bet.legs.length === 1 ? 'Leg' : 'Legs'}
                    </div>
                    <div className="text-[11px] text-[var(--wp-muted)] tabular-nums">
                      {TimeFormatter.exactReceiptTime(bet.placedAt)}
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {has2Up && (
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-400">
                        2-UP WON
                      </span>
                    )}
                    {bet.cut1Refunded && (
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-black text-amber-400">
                        CUT-1 REFUND
                      </span>
                    )}
                    <span className={`rounded px-2.5 py-1 text-[11px] font-black uppercase ${statusBadge.cls}`}>
                      {statusBadge.label}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg bg-[var(--wp-surface-variant)] px-3 py-1.5 text-xs">
                  <span className="text-[var(--wp-muted)]">
                    Verify: <strong className="text-[var(--wp-gold)]">{bet.verificationCode}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(bet.verificationCode);
                      showToast(sw ? `Verify code imenakiliwa: ${bet.verificationCode}` : `Verification code copied: ${bet.verificationCode}`);
                    }}
                    className="p-1 hover:text-[var(--wp-gold)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[var(--wp-muted)]">{sw ? 'Dau' : 'Stake'}</div>
                    <div className="font-bold tabular-nums">{currency} {MoneyFormatter.tsh(bet.stake)}</div>
                  </div>
                  <div>
                    <div className="text-[var(--wp-muted)]">Odds</div>
                    <div className="font-bold tabular-nums">{bet.totalOdds.toFixed(2)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[var(--wp-muted)]">
                      {bet.status === 'pending' ? (sw ? 'Ushindi Tarajiwa' : 'Potential Return') : sw ? 'Malipo' : 'Payout'}
                    </div>
                    <div className="font-black text-[var(--wp-success)] tabular-nums">
                      {currency} {MoneyFormatter.tsh(bet.status === 'pending' ? bet.finalPayout : bet.payout)}
                    </div>
                  </div>
                </div>

                {bet.status === 'pending' && !estimate.eligible && (
                  <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-[11px] text-[var(--wp-muted)]">
                    {estimate.reason}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate(`bet/${bet.id}`)}
                    className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-3 py-1.5 text-xs font-bold"
                  >
                    {sw ? `Angalia Mechi (${bet.legs.length})` : `View Legs (${bet.legs.length})`}
                  </button>
                  {bet.status === 'pending' && estimate.eligible && (
                    <button
                      type="button"
                      onClick={() => void requestServerQuote(bet, 100)}
                      className="wp-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs"
                    >
                      Check Cash-Out Offer
                    </button>
                  )}
                  {bet.status === 'won' && (
                    <button
                      type="button"
                      onClick={() => setShowOffBet(bet)}
                      className="wp-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {sw ? 'Onyesha Ushindi' : 'Share Win'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalState && (
        <ServerCashoutConfirmModal
          state={modalState}
          onClose={() => setModalState(null)}
          onRefreshQuote={() => void requestServerQuote(modalState.bet, modalState.fractionPct)}
          onAcceptQuote={() => void acceptServerQuote()}
        />
      )}
    </div>
  );
};

export const BetDetailScreen: React.FC<{ betId: string }> = ({ betId }) => {
  const { lang, session, bets, matches, oddsFormat, refreshAll, pullServerSnapshot, setShowOffBet, showToast, navigate } = useApp();
  const sw = lang === Lang.SW;
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [cashoutPct, setCashoutPct] = useState<number>(100);
  const [modalState, setModalState] = useState<CashoutModalState | null>(null);
  const currency = session?.currency || 'TZS';

  const bet: BetRow | null = bets.find((b) => b.id === betId) ?? localEngine.getBetById(betId);
  const matchById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);

  useEffect(() => {
    if (!bet) return;
    generateQrDataUrl(`WINPARI:VERIFY:${bet.verificationCode}`, 240).then(setQrUrl);
  }, [bet]);

  const requestQuote = useCallback(async (pct: number) => {
    if (!bet) return;
    const token = readServerToken();
    if (!token) {
      showToast('Please sign in to request a cash-out quote');
      navigate('auth?mode=login');
      return;
    }
    setModalState({
      bet,
      fractionPct: pct,
      loadingQuote: true,
      quote: null,
      error: null,
      accepting: false,
      receipt: null,
    });
    try {
      const res = await fetch(`/api/bets/${encodeURIComponent(bet.id)}/cashout/quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ fractionPct: pct }),
      });
      const data = await safeReadJson<{ quote?: SportsbookCashoutQuote; error?: string }>(res);
      if (!res.ok || !data.quote) {
        setModalState((prev) => (prev ? { ...prev, loadingQuote: false, error: data.error || 'Quote unavailable' } : null));
        return;
      }
      setModalState((prev) => (prev ? { ...prev, loadingQuote: false, quote: data.quote! } : null));
    } catch {
      setModalState((prev) => (prev ? { ...prev, loadingQuote: false, error: 'Network error fetching quote' } : null));
    }
  }, [bet, navigate, showToast]);

  const acceptQuote = useCallback(async () => {
    if (!modalState?.quote || !modalState.quote.eligible || modalState.accepting) return;
    const token = readServerToken();
    if (!token) return;
    setModalState((prev) => (prev ? { ...prev, accepting: true, error: null } : null));
    const idemKey = makeIdempotencyKey();
    try {
      const res = await fetch(`/api/bets/${encodeURIComponent(modalState.bet.id)}/cashout/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': idemKey,
        },
        body: JSON.stringify({ quoteId: modalState.quote.quoteId, idempotencyKey: idemKey }),
      });
      const data = await safeReadJson<{
        ok?: boolean;
        code?: string;
        error?: string;
        freshQuote?: SportsbookCashoutQuote;
        receipt?: CashoutReceipt;
      }>(res);
      if (!res.ok || !data.ok) {
        if (data.code === 'ODDS_CHANGED' && data.freshQuote) {
          setModalState((prev) =>
            prev ? { ...prev, accepting: false, quote: data.freshQuote!, error: data.error || 'Offer updated. Please confirm.' } : null
          );
          return;
        }
        setModalState((prev) => (prev ? { ...prev, accepting: false, error: data.error || 'Cash-out rejected by server.' } : null));
        await pullServerSnapshot?.();
        return;
      }
      setModalState((prev) => (prev ? { ...prev, accepting: false, receipt: data.receipt || null } : null));
      await pullServerSnapshot?.();
      refreshAll();
      showToast(`Cash-out confirmed! Ref: ${data.receipt?.txRef || ''}`);
    } catch {
      setModalState((prev) =>
        prev ? { ...prev, accepting: false, error: 'Connection lost. Your bet was not modified optimistically.' } : null
      );
      await pullServerSnapshot?.();
    }
  }, [modalState, pullServerSnapshot, refreshAll, showToast]);

  if (!bet) {
    return (
      <div className="mx-auto max-w-lg p-6 text-center text-sm text-[var(--wp-muted)]">
        {sw ? 'Tiketi haijapatikana.' : 'Ticket not found.'}
      </div>
    );
  }

  const estimate = CashoutHelper.quoteForBet(bet, matchById);
  const statusBadge = formatBetStatusBadge(bet.status);

  return (
    <div className="mx-auto max-w-lg space-y-4 px-3 py-4 pb-28">
      <div className="wp-card space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-base font-black">Ticket #{bet.betCode || bet.id.slice(0, 8)}</div>
            <div className="text-xs text-[var(--wp-muted)] tabular-nums">
              {TimeFormatter.exactReceiptTime(bet.placedAt)}
            </div>
          </div>
          <span className={`rounded-lg px-3 py-1 text-xs font-black uppercase ${statusBadge.cls}`}>
            {statusBadge.label}
          </span>
        </div>

        {bet.cut1Refunded && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs font-bold text-amber-400">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            Cut-1 Insurance Triggered: 100% Free Bet refunded!
          </div>
        )}

        <div className="flex items-center justify-between rounded-xl bg-[var(--wp-bg)] p-3 text-xs">
          <div>
            <div className="text-[var(--wp-muted)]">VERIFICATION CODE</div>
            <div className="text-sm font-black text-[var(--wp-gold)]">{bet.verificationCode}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(bet.verificationCode);
              showToast(`Copied: ${bet.verificationCode}`);
            }}
            className="rounded-lg bg-[var(--wp-surface-variant)] p-2"
          >
            <Copy className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-[var(--wp-muted)]">{bet.freeBetAmount > 0 ? 'Free Bet Token' : 'Stake Deducted'}</span>
            <span className="font-bold tabular-nums">{currency} {MoneyFormatter.tsh(bet.stake)}</span>
          </div>
          {bet.partialCashoutsTotal ? (
            <div className="flex justify-between text-[var(--wp-primary)]">
              <span>Partial Cashouts Taken</span>
              <span className="font-bold tabular-nums">{currency} {MoneyFormatter.tsh(bet.partialCashoutsTotal)}</span>
            </div>
          ) : null}
          <div className="flex justify-between">
            <span className="text-[var(--wp-muted)]">Locked-In Total Odds</span>
            <span className="font-bold tabular-nums">{bet.totalOdds.toFixed(2)}</span>
          </div>
          {bet.winBonus > 0 && (
            <div className="flex justify-between text-[var(--wp-primary)]">
              <span>Win Bonus ({bet.bonusPct}%)</span>
              <span className="font-bold tabular-nums">+{currency} {MoneyFormatter.tsh(bet.winBonus)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-[var(--wp-muted)]">Tax ({bet.taxRate}%)</span>
            <span className="font-bold tabular-nums">{currency} {MoneyFormatter.tsh(bet.taxAmount)}</span>
          </div>
          <div className="flex justify-between text-sm font-black text-[var(--wp-success)]">
            <span>{bet.status === 'pending' ? 'Potential Return' : 'Payout'}</span>
            <span className="tabular-nums">
              {currency} {MoneyFormatter.tsh(bet.status === 'pending' ? bet.finalPayout : bet.payout)}
            </span>
          </div>
        </div>

        {qrUrl && (
          <div className="flex justify-center pt-1">
            <div className="rounded-xl bg-white p-2">
              <img src={qrUrl} alt="Ticket Verify QR" className="h-32 w-32" />
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 pt-1 no-print">
          <button
            type="button"
            onClick={async () => {
              const ok = await downloadReceiptPng(bet);
              showToast(ok ? 'Receipt downloaded (PNG)' : 'Download failed');
            }}
            className="wp-btn-secondary flex items-center justify-center gap-1 py-2.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center justify-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] py-2.5 text-xs font-extrabold"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await shareBetReceipt(bet, lang);
              if (res === 'copied') showToast('Receipt details copied');
            }}
            className="wp-btn-primary flex items-center justify-center gap-1 rounded-lg py-2.5 text-xs"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share
          </button>
        </div>

        {/* Server-Verified Cash-Out Card */}
        {bet.status === 'pending' && (
          <div className="no-print rounded-xl border border-[var(--wp-primary)]/35 bg-[var(--wp-primary)]/8 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-extrabold">
              <span className="text-[var(--wp-primary)]">Cash-Out (Server Verified)</span>
              <span className="tabular-nums text-[var(--wp-text)]">{cashoutPct}%</span>
            </div>

            {!estimate.eligible ? (
              <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-[var(--wp-muted)]">
                {estimate.reason}
              </div>
            ) : (
              <>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={cashoutPct}
                  onChange={(e) => setCashoutPct(Number(e.target.value))}
                  className="w-full accent-[#00D982]"
                />
                <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                  {[25, 50, 75, 100].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setCashoutPct(p)}
                      className={`rounded-lg py-1.5 font-bold ${
                        cashoutPct === p
                          ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                          : 'bg-[var(--wp-surface)] text-[var(--wp-muted)]'
                      }`}
                    >
                      {p}%
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void requestQuote(cashoutPct)}
                  className="wp-btn-primary h-10 w-full rounded-xl text-xs"
                >
                  Request {cashoutPct}% Cash-Out Quote
                </button>
              </>
            )}
          </div>
        )}

        {bet.status === 'won' && (
          <button
            type="button"
            onClick={() => setShowOffBet(bet)}
            className="no-print flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#00D982] py-2 text-xs font-extrabold text-[#00D982]"
          >
            <Trophy className="h-4 w-4" />
            Show Win Card
          </button>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-extrabold uppercase text-[var(--wp-muted)]">Selections ({bet.legs.length})</h3>
        {bet.legs.map((leg) => {
          const matched = matchById.get(leg.matchId);
          const legKickoff = leg.kickoff || matched?.kickoff || null;
          const legSport = getSportDisplay(leg.sportName || matched?.league.sport.slug || matched?.league.sport.name);
          return (
            <div key={leg.id} className="flex items-center gap-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3 text-xs">
              {leg.result === 'won' ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#00D982]" />
              ) : leg.result === 'lost' ? (
                <XCircle className="h-5 w-5 shrink-0 text-rose-400" />
              ) : (
                <Clock className="h-5 w-5 shrink-0 text-amber-300" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 font-bold">
                  <span className="inline-flex items-center gap-0.5 rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold">
                    <span aria-hidden="true">{legSport.icon}</span>
                    <span>{legSport.shortLabel}</span>
                  </span>
                  <span>{leg.matchLabel}</span>
                  {leg.earlyPayout2Up && (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-black text-emerald-400">2-UP</span>
                  )}
                </div>
                <div className="text-[var(--wp-muted)]">
                  {leg.marketName}: {leg.selectionLabel}
                </div>
                {legKickoff && (
                  <div className="mt-0.5 text-[10px] font-semibold text-[var(--wp-muted)] tabular-nums">
                    Kickoff: {TimeFormatter.ticketTime(legKickoff)} EAT
                  </div>
                )}
              </div>
              <span className="font-black text-[var(--wp-gold)] tabular-nums">
                @{OddsFormatter.format(leg.price, oddsFormat)}
              </span>
            </div>
          );
        })}
      </div>

      {modalState && (
        <ServerCashoutConfirmModal
          state={modalState}
          onClose={() => setModalState(null)}
          onRefreshQuote={() => void requestQuote(modalState.fractionPct)}
          onAcceptQuote={() => void acceptQuote()}
        />
      )}
    </div>
  );
};
