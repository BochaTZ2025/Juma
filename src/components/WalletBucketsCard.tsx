import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Gift,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Trophy,
  Wallet as WalletIcon,
} from 'lucide-react';
import { readServerToken } from '../data/storage';
import { MoneyFormatter, TimeFormatter } from '../domain/businessLogic';
import type { WalletBucketCategory, WalletLedgerEntry } from '../domain/types';
import { useApp } from '../state/AppContext';
import { safeReadJson } from '../utils/safeFetch';

interface BucketsData {
  balance: number;
  depositBalance: number;
  withdrawalBalance: number;
  winningsBalance: number;
  bonusBalance: number;
  lockedBalance: number;
  totalAccountValue: number;
  currency: string;
}

const FILTER_TABS: Array<{ id: WalletBucketCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'deposits', label: 'Deposits' },
  { id: 'withdrawals', label: 'Withdrawals' },
  { id: 'bonuses', label: 'Bonuses' },
  { id: 'winnings', label: 'Winnings' },
  { id: 'transfers', label: 'Transfers' },
  { id: 'adjustments', label: 'Adjustments' },
];

export const WalletBucketsCard: React.FC<{ onTransferred?: () => void }> = ({ onTransferred }) => {
  const { session, showToast } = useApp();
  const [buckets, setBuckets] = useState<BucketsData | null>(null);
  const [ledger, setLedger] = useState<WalletLedgerEntry[]>([]);
  const [category, setCategory] = useState<WalletBucketCategory | 'all'>('all');
  const [loading, setLoading] = useState(false);
  const [transferAmount, setTransferAmount] = useState('');
  const [transferring, setTransferring] = useState(false);

  const loadBuckets = useCallback(async (cat: WalletBucketCategory | 'all') => {
    const token = readServerToken();
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/wallet/buckets?category=${encodeURIComponent(cat)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await safeReadJson<{ buckets?: BucketsData; ledger?: WalletLedgerEntry[] }>(res);
      if (data.buckets) setBuckets(data.buckets);
      if (Array.isArray(data.ledger)) setLedger(data.ledger);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session) void loadBuckets(category);
  }, [session, category, loadBuckets]);

  const handleTransfer = async () => {
    const token = readServerToken();
    const amt = Number(transferAmount);
    if (!token || !Number.isFinite(amt) || amt <= 0) {
      showToast('Enter a valid amount to transfer');
      return;
    }
    setTransferring(true);
    try {
      const res = await fetch('/api/wallet/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ from: 'winnings', to: 'withdrawal', amount: amt }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string; buckets?: BucketsData }>(res);
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Transfer failed');
        return;
      }
      if (data.buckets) setBuckets(data.buckets);
      setTransferAmount('');
      showToast('Moved from Winnings to Withdrawal Balance');
      void loadBuckets(category);
      onTransferred?.();
    } finally {
      setTransferring(false);
    }
  };

  if (!session || !buckets) return null;
  const cur = buckets.currency || session.currency || 'TZS';

  return (
    <div className="wp-card wp-animate-enter rounded-2xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[var(--wp-primary)]" />
          <h2 className="text-sm font-black text-[var(--wp-text)]">Separate Wallet Balances</h2>
        </div>
        <button
          type="button"
          onClick={() => void loadBuckets(category)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* 4 Accounting Buckets + Total */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-muted)]">
            <WalletIcon className="h-3.5 w-3.5 text-sky-400" />
            Deposit Balance
          </div>
          <div className="mt-1 text-sm font-black tabular-nums text-[var(--wp-text)]">
            {cur} {MoneyFormatter.tsh(buckets.depositBalance)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-muted)]">
            <ArrowRightLeft className="h-3.5 w-3.5 text-[var(--wp-primary)]" />
            Withdrawal Balance
          </div>
          <div className="mt-1 text-sm font-black tabular-nums text-[var(--wp-primary)]">
            {cur} {MoneyFormatter.tsh(buckets.withdrawalBalance)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-muted)]">
            <Gift className="h-3.5 w-3.5 text-amber-400" />
            Bonus Balance
          </div>
          <div className="mt-1 text-sm font-black tabular-nums text-amber-300">
            {cur} {MoneyFormatter.tsh(buckets.bonusBalance)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-muted)]">
            <Trophy className="h-3.5 w-3.5 text-emerald-400" />
            Winnings Balance
          </div>
          <div className="mt-1 text-sm font-black tabular-nums text-emerald-300">
            {cur} {MoneyFormatter.tsh(buckets.winningsBalance)}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/8 px-3.5 py-2.5 text-xs">
        <span className="font-bold text-[var(--wp-text)]">Total Account Value</span>
        <div className="flex items-center gap-3 tabular-nums">
          {buckets.lockedBalance > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--wp-muted)]">
              <Lock className="h-3 w-3" />
              Locked: {cur} {MoneyFormatter.tsh(buckets.lockedBalance)}
            </span>
          )}
          <span className="text-sm font-black text-[var(--wp-primary)]">
            {cur} {MoneyFormatter.tsh(buckets.totalAccountValue)}
          </span>
        </div>
      </div>

      {/* Transfer eligible winnings to withdrawal */}
      {buckets.winningsBalance > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)] p-2.5">
          <input
            type="number"
            min="1"
            step="any"
            value={transferAmount}
            onChange={(e) => setTransferAmount(e.target.value)}
            placeholder={`Move Winnings to Withdrawal (${cur})`}
            className="wp-input h-9 min-w-[180px] flex-1 px-3 text-xs font-bold tabular-nums"
          />
          <button
            type="button"
            disabled={transferring}
            onClick={() => void handleTransfer()}
            className="wp-btn-primary inline-flex h-9 items-center gap-1.5 px-3 text-xs disabled:opacity-60"
          >
            {transferring && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Move to Withdrawable
          </button>
        </div>
      )}

      {/* Filtered Wallet Ledger */}
      <div className="space-y-2">
        <div className="no-scrollbar flex gap-1 overflow-x-auto pb-1">
          {FILTER_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setCategory(t.id)}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                category === t.id
                  ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                  : 'border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {ledger.length === 0 ? (
          <div className="py-4 text-center text-xs text-[var(--wp-muted)]">
            No {category === 'all' ? '' : `${category} `}ledger entries recorded yet.
          </div>
        ) : (
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {ledger.slice(0, 30).map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-bold text-[var(--wp-text)]">{entry.description}</div>
                  <div className="text-[10px] font-mono text-[var(--wp-muted)]">
                    {entry.bucket} · {entry.reference} · {TimeFormatter.statementDate(entry.createdAt)}
                  </div>
                </div>
                <span
                  className={`shrink-0 font-black tabular-nums ${
                    entry.direction === 'credit' ? 'text-[var(--wp-primary)]' : 'text-rose-400'
                  }`}
                >
                  {entry.direction === 'credit' ? '+' : '-'}
                  {entry.currency} {MoneyFormatter.tsh(entry.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
