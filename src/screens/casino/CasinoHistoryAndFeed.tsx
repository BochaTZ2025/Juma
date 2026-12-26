import React, { useEffect, useState } from 'react';
import { ReceiptText, ShieldCheck, X } from 'lucide-react';
import { readServerToken } from '../../data/storage';
import { MoneyFormatter, TimeFormatter } from '../../domain/businessLogic';
import { type CasinoPlayRecord, Lang, type LiveCasinoFeedRow } from '../../domain/types';

export const LiveCasinoPlayersSection: React.FC<{
  feed: LiveCasinoFeedRow[];
  currency: string;
  lang: Lang;
  liveMultiplier?: number;
  roundFlying?: boolean;
}> = ({ feed, currency, lang, liveMultiplier, roundFlying }) => {
  const sw = lang === Lang.SW;
  if (feed.length === 0) return null;
  return (
    <div className="wp-card space-y-2 rounded-2xl p-3.5 text-[var(--wp-text)]">
      <div className="flex items-center justify-between text-xs font-extrabold">
        <span>{sw ? 'Wachezaji Hai' : 'Live Active Bets'}</span>
        {roundFlying && liveMultiplier != null && (
          <span className="text-[#20F59A] tabular-nums">@{liveMultiplier.toFixed(2)}x</span>
        )}
      </div>
      <div className="divide-y divide-white/5 text-xs">
        {feed.map((row) => (
          <div key={row.id} className="flex items-center justify-between py-1.5">
            <div className="flex items-center gap-2">
              <span>{row.countryFlag}</span>
              <span className="font-semibold text-white/90">{row.playerMask}</span>
              <span className="text-[11px] text-white/50 tabular-nums">
                {MoneyFormatter.money(row.stake, currency)}
              </span>
            </div>
            {row.status === 'cashed' || row.status === 'win' ? (
              <span className="font-extrabold text-[#20F59A] tabular-nums">
                +{MoneyFormatter.money(row.payout, currency)} ({row.multiplier.toFixed(2)}x)
              </span>
            ) : row.status === 'flying' ? (
              <span className="font-bold text-sky-400">Flying…</span>
            ) : (
              <span className="font-bold text-red-400">Bust</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export const CasinoMyHistorySection: React.FC<{
  records: CasinoPlayRecord[];
  currency: string;
  lang: Lang;
  onVerify?: (record: CasinoPlayRecord) => void;
}> = ({ records, currency, lang, onVerify }) => {
  const [serverRecords, setServerRecords] = useState<CasinoPlayRecord[]>([]);
  const [selected, setSelected] = useState<CasinoPlayRecord | null>(null);
  const sw = lang === Lang.SW;

  useEffect(() => {
    const token = readServerToken();
    if (!token) {
      setServerRecords([]);
      return;
    }
    fetch('/api/casino/history?limit=25', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.records)) {
          setServerRecords(d.records as CasinoPlayRecord[]);
        }
      })
      .catch(() => undefined);
  }, [records.length]);

  const rows = serverRecords.length > 0 ? serverRecords : records;
  if (rows.length === 0) return null;

  return (
    <>
      <div className="wp-card space-y-2.5 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-bold text-[var(--wp-text)]">
            {sw ? 'Historia Yako ya Kasino' : 'Casino Bet History'} ({rows.length})
          </div>
          <span className="text-[11px] font-medium text-[var(--wp-muted)]">
            {serverRecords.length > 0 ? 'Verified Server Ledger' : 'Account History'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-[var(--wp-border)] text-[11px] font-semibold text-[var(--wp-muted)]">
              <tr>
                <th className="py-2 pr-2">Game</th>
                <th className="py-2 pr-2">Round ID</th>
                <th className="py-2 pr-2">Date</th>
                <th className="py-2 pr-2 text-right">Stake</th>
                <th className="py-2 pr-2 text-right">Mult</th>
                <th className="py-2 pr-2 text-right">Payout</th>
                <th className="py-2 pr-2 text-right">Net</th>
                <th className="py-2 pr-2">Status</th>
                <th className="py-2 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--wp-border)]">
              {rows.slice(0, 15).map((r) => {
                const net = r.netResult ?? r.payout - r.stake;
                return (
                  <tr
                    key={r.id}
                    className="transition-colors hover:bg-white/[0.025]"
                  >
                    <td className="py-2.5 pr-2 font-semibold">{r.gameName}</td>
                    <td className="py-2.5 pr-2 font-mono text-[11px] text-[var(--wp-muted)]">
                      {(r.roundId || r.id).slice(0, 12)}
                    </td>
                    <td className="py-2.5 pr-2 text-[11px] text-[var(--wp-muted)]">
                      {TimeFormatter.statementDate(r.createdAt)}
                    </td>
                    <td className="py-2.5 pr-2 text-right tabular-nums">
                      {MoneyFormatter.money(r.stake, currency)}
                    </td>
                    <td className="py-2.5 pr-2 text-right font-semibold tabular-nums">
                      {Number(r.multiplier || 0).toFixed(2)}×
                    </td>
                    <td className="py-2.5 pr-2 text-right font-semibold tabular-nums text-[#4ef5b0]">
                      {MoneyFormatter.money(r.payout, currency)}
                    </td>
                    <td
                      className={`py-2.5 pr-2 text-right font-bold tabular-nums ${
                        net > 0 ? 'text-[#4ef5b0]' : net === 0 ? 'text-amber-300' : 'text-rose-400'
                      }`}
                    >
                      {net > 0 ? `+${MoneyFormatter.money(net, currency)}` : MoneyFormatter.money(net, currency)}
                    </td>
                    <td className="py-2.5 pr-2 text-[11px] capitalize text-[var(--wp-muted)]">
                      {r.status || 'settled'}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(r)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-2)] px-2.5 text-[11px] font-semibold text-[var(--wp-text)] transition hover:border-[#00D982]/50"
                      >
                        <ReceiptText className="h-3.5 w-3.5 text-[#00D982]" />
                        View
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Casino Round Receipt"
          onClick={() => setSelected(null)}
        >
          <div
            className="wp-card wp-modal-enter w-full max-w-sm space-y-4 rounded-2xl p-5 text-[var(--wp-text)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--wp-border)] pb-3">
              <div>
                <h3 className="text-sm font-bold">{selected.gameName} Receipt</h3>
                <p className="text-[11px] text-[var(--wp-muted)]">
                  {TimeFormatter.statementDate(selected.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close receipt"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] text-[var(--wp-muted)] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--wp-muted)]">Round ID</dt>
                <dd className="font-mono text-[11px] text-right break-all">{selected.roundId || selected.id}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--wp-muted)]">Status</dt>
                <dd className="capitalize font-semibold">{selected.status || 'settled'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--wp-muted)]">Stake</dt>
                <dd className="tabular-nums font-semibold">{MoneyFormatter.money(selected.stake, currency)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--wp-muted)]">Multiplier</dt>
                <dd className="tabular-nums font-semibold">{Number(selected.multiplier || 0).toFixed(2)}×</dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-[var(--wp-border)] pt-2">
                <dt className="text-[var(--wp-muted)]">Payout</dt>
                <dd className="tabular-nums font-bold text-[#4ef5b0]">
                  {MoneyFormatter.money(selected.payout, currency)}
                </dd>
              </div>
              {selected.serverSeedHash && (
                <div className="space-y-1 pt-1">
                  <dt className="text-[var(--wp-muted)]">Committed Seed Hash</dt>
                  <dd className="break-all rounded-lg bg-[var(--wp-bg)] p-2 font-mono text-[10px] text-[var(--wp-muted)]">
                    {selected.serverSeedHash}
                  </dd>
                </div>
              )}
            </dl>

            <div className="flex gap-2">
              {onVerify && (
                <button
                  type="button"
                  onClick={() => {
                    const rec = selected;
                    setSelected(null);
                    onVerify(rec);
                  }}
                  className="wp-btn-secondary inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs"
                >
                  <ShieldCheck className="h-4 w-4 text-[#00D982]" />
                  Verify Seed
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="wp-btn-primary h-10 flex-1 rounded-xl text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
