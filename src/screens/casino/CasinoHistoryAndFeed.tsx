import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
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
    <div className="wp-card space-y-2.5 rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <div className="text-xs font-black">
          {sw ? 'Historia Yako ya Kasino' : 'Unified Casino History'} ({rows.length})
        </div>
        <span className="text-[10px] font-bold text-[#9BAAA1]">
          {serverRecords.length > 0 ? 'Verified Server Ledger' : 'Account History'}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-xs">
          <thead className="border-b border-[var(--wp-border)] text-[10px] uppercase text-[var(--wp-muted)]">
            <tr>
              <th className="py-2 pr-2">Game</th>
              <th className="py-2 pr-2">Round ID</th>
              <th className="py-2 pr-2">Date</th>
              <th className="py-2 pr-2 text-right">Stake</th>
              <th className="py-2 pr-2 text-right">Mult</th>
              <th className="py-2 pr-2 text-right">Payout</th>
              <th className="py-2 pr-2 text-right">Net</th>
              <th className="py-2 pr-2">Status</th>
              {onVerify && <th className="py-2 text-right">Fair</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--wp-border)]">
            {rows.slice(0, 15).map((r) => {
              const net = r.netResult ?? r.payout - r.stake;
              return (
                <tr key={r.id}>
                  <td className="py-2 pr-2 font-bold">{r.gameName}</td>
                  <td className="py-2 pr-2 font-mono text-[10px] text-[var(--wp-muted)]">
                    {(r.roundId || r.id).slice(0, 12)}
                  </td>
                  <td className="py-2 pr-2 text-[10px] text-[var(--wp-muted)]">
                    {TimeFormatter.statementDate(r.createdAt)}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {MoneyFormatter.money(r.stake, currency)}
                  </td>
                  <td className="py-2 pr-2 text-right font-bold tabular-nums">
                    {Number(r.multiplier || 0).toFixed(2)}×
                  </td>
                  <td className="py-2 pr-2 text-right font-bold tabular-nums text-[#20F59A]">
                    {MoneyFormatter.money(r.payout, currency)}
                  </td>
                  <td
                    className={`py-2 pr-2 text-right font-black tabular-nums ${
                      net > 0 ? 'text-[#20F59A]' : net === 0 ? 'text-amber-300' : 'text-red-400'
                    }`}
                  >
                    {net > 0 ? `+${MoneyFormatter.money(net, currency)}` : MoneyFormatter.money(net, currency)}
                  </td>
                  <td className="py-2 pr-2 text-[10px] font-bold uppercase text-[var(--wp-muted)]">
                    {r.status || 'settled'}
                  </td>
                  {onVerify && (
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onVerify(r)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#00D982]/35 bg-[#00D982]/10 px-2 py-0.5 text-[10px] font-bold text-[#20F59A]"
                      >
                        <ShieldCheck className="h-3 w-3" /> Verify
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
