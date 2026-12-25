import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Save, ShieldCheck, Wrench } from 'lucide-react';
import type { CasinoGame, CasinoLedgerEntry, CasinoSuspiciousEvent } from '../domain/types';

interface AdminCasinoManagerProps {
  authHeaders: () => Record<string, string>;
  canManage: boolean;
  onToast: (msg: string) => void;
}

interface CasinoReportSummary {
  totalRounds: number;
  openRounds: number;
  totalStaked: number;
  totalPaidOut: number;
  ggr: number;
  suspiciousCount: number;
}

interface GameStatRow {
  gameId: string;
  gameName: string;
  rounds: number;
  staked: number;
  paidOut: number;
  ggr: number;
}

export const AdminCasinoManager: React.FC<AdminCasinoManagerProps> = ({
  authHeaders,
  canManage,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'games' | 'reports' | 'alerts'>('games');
  const [games, setGames] = useState<CasinoGame[]>([]);
  const [summary, setSummary] = useState<CasinoReportSummary | null>(null);
  const [byGame, setByGame] = useState<GameStatRow[]>([]);
  const [recentLedger, setRecentLedger] = useState<CasinoLedgerEntry[]>([]);
  const [alerts, setAlerts] = useState<CasinoSuspiciousEvent[]>([]);
  const [reconcileResult, setReconcileResult] = useState<{
    healthy: boolean;
    duplicates: number;
    negativeBalances: number;
    staleOpenRounds: number;
    ledgerCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = authHeaders();
      const [gRes, rRes] = await Promise.all([
        fetch('/api/admin/casino/games', { headers }),
        fetch('/api/admin/casino/reports', { headers }),
      ]);
      const gData = await gRes.json();
      const rData = await rRes.json();
      if (gData?.ok && Array.isArray(gData.games)) setGames(gData.games as CasinoGame[]);
      if (rData?.ok) {
        setSummary(rData.summary as CasinoReportSummary);
        setByGame(Array.isArray(rData.byGame) ? (rData.byGame as GameStatRow[]) : []);
        setRecentLedger(Array.isArray(rData.recentLedger) ? (rData.recentLedger as CasinoLedgerEntry[]) : []);
        setAlerts(Array.isArray(rData.suspiciousEvents) ? (rData.suspiciousEvents as CasinoSuspiciousEvent[]) : []);
      }
    } catch {
      onToast('Failed to load casino admin data.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updateGame = async (gameId: string, patch: Partial<CasinoGame>) => {
    if (!canManage) {
      onToast('Admin permission required.');
      return;
    }
    try {
      const resp = await fetch(`/api/admin/casino/games/${gameId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(patch),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Update failed');
      setGames((prev) => prev.map((g) => (g.id === gameId ? (data.game as CasinoGame) : g)));
      onToast(`Updated ${String(data.game?.name || gameId)}.`);
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Update failed');
    }
  };

  const runReconcile = async () => {
    try {
      const resp = await fetch('/api/admin/casino/reconcile', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await resp.json();
      if (data?.ok) {
        setReconcileResult(data);
        onToast(data.healthy ? 'Ledger healthy — zero anomalies!' : 'Reconciliation flagged anomalies.');
      }
    } catch {
      onToast('Reconciliation request failed.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-black text-white">Casino Management</h2>
          <p className="text-xs text-[#9BAAA1]">
            Configure catalog availability, limits &amp; audit ledger (completed rounds cannot be edited).
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={runReconcile}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#00D982]/40 bg-[#00D982]/10 px-3 py-1.5 text-xs font-bold text-[#20F59A]"
          >
            <ShieldCheck className="h-3.5 w-3.5" /> Reconcile Ledger
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#142019] px-3 py-1.5 text-xs font-bold text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {reconcileResult && (
        <div
          className={`flex flex-wrap items-center gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
            reconcileResult.healthy
              ? 'border-[#00D982]/40 bg-[#00D982]/10 text-[#20F59A]'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
          }`}
        >
          {reconcileResult.healthy ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          <span>Records: <strong>{reconcileResult.ledgerCount}</strong></span>
          <span>Duplicates: <strong>{reconcileResult.duplicates}</strong></span>
          <span>Negative Balances: <strong>{reconcileResult.negativeBalances}</strong></span>
          <span>Stale Open Rounds: <strong>{reconcileResult.staleOpenRounds}</strong></span>
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            { label: 'Total Rounds', val: summary.totalRounds.toLocaleString() },
            { label: 'Open Rounds', val: summary.openRounds.toLocaleString() },
            { label: 'Total Staked', val: summary.totalStaked.toLocaleString() },
            { label: 'Total Paid Out', val: summary.totalPaidOut.toLocaleString() },
            { label: 'Gross Revenue (GGR)', val: summary.ggr.toLocaleString() },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-white/10 bg-[#142019] p-3">
              <div className="text-[10px] font-bold uppercase text-[#9BAAA1]">{s.label}</div>
              <div className="mt-1 text-base font-black tabular-nums text-white">{s.val}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 border-b border-white/10 pb-2">
        {[
          { id: 'games', label: `Games Catalog (${games.length})` },
          { id: 'reports', label: 'Reports & Ledger' },
          { id: 'alerts', label: `Suspicious Alerts (${alerts.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as 'games' | 'reports' | 'alerts')}
            className={`rounded-lg px-3 py-1.5 text-xs font-extrabold ${
              subTab === t.id ? 'bg-[#00D982] text-[#04120B]' : 'border border-white/10 bg-[#101914] text-[#9BAAA1]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'games' && (
        <div className="space-y-2.5">
          {games.map((g) => (
            <GameConfigRow key={g.id} game={g} canManage={canManage} onSave={(patch) => updateGame(g.id, patch)} />
          ))}
        </div>
      )}

      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#101914]">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="border-b border-white/10 text-[10px] uppercase text-[#9BAAA1]">
                <tr>
                  <th className="p-2.5">Game</th>
                  <th className="p-2.5 text-right">Rounds</th>
                  <th className="p-2.5 text-right">Staked</th>
                  <th className="p-2.5 text-right">Paid Out</th>
                  <th className="p-2.5 text-right">GGR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {byGame.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-[#9BAAA1]">No settled rounds yet.</td>
                  </tr>
                ) : (
                  byGame.map((row) => (
                    <tr key={row.gameId}>
                      <td className="p-2.5 font-bold text-white">{row.gameName}</td>
                      <td className="p-2.5 text-right tabular-nums">{row.rounds}</td>
                      <td className="p-2.5 text-right tabular-nums">{row.staked.toLocaleString()}</td>
                      <td className="p-2.5 text-right tabular-nums">{row.paidOut.toLocaleString()}</td>
                      <td className="p-2.5 text-right font-black tabular-nums text-[#20F59A]">{row.ggr.toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#101914]">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-white/10 text-[10px] uppercase text-[#9BAAA1]">
                <tr>
                  <th className="p-2.5">Round ID</th>
                  <th className="p-2.5">Player</th>
                  <th className="p-2.5">Game</th>
                  <th className="p-2.5 text-right">Stake</th>
                  <th className="p-2.5 text-right">Payout</th>
                  <th className="p-2.5">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {recentLedger.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-[#9BAAA1]">Ledger empty.</td>
                  </tr>
                ) : (
                  recentLedger.slice(0, 25).map((r) => (
                    <tr key={r.id}>
                      <td className="p-2.5 font-mono text-[10px] text-[#9BAAA1]">{r.roundId.slice(0, 14)}</td>
                      <td className="p-2.5">{r.userPhoneMask || r.userId.slice(0, 8)}</td>
                      <td className="p-2.5 font-bold">{r.gameName}</td>
                      <td className="p-2.5 text-right tabular-nums">{r.stake.toLocaleString()}</td>
                      <td className="p-2.5 text-right tabular-nums text-[#20F59A]">{r.payout.toLocaleString()}</td>
                      <td className="p-2.5 uppercase text-[10px] font-bold">{r.outcome}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'alerts' && (
        <div className="space-y-2">
          {alerts.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#101914] p-6 text-center text-xs text-[#9BAAA1]">
              No suspicious casino activity detected.
            </div>
          ) : (
            alerts.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs"
              >
                <div>
                  <div className="font-black text-red-200">
                    {a.reason} · <span className="uppercase">{a.severity}</span>
                  </div>
                  <div className="text-[11px] text-[#9BAAA1]">
                    {a.userPhoneMask} · {a.gameId} · {a.roundId} · {a.detail}
                  </div>
                </div>
                <span className="text-[10px] text-[#9BAAA1]">{new Date(a.createdAt).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

const GameConfigRow: React.FC<{
  game: CasinoGame;
  canManage: boolean;
  onSave: (patch: Partial<CasinoGame>) => void;
}> = ({ game, canManage, onSave }) => {
  const [minBet, setMinBet] = useState(String(game.minBet ?? 100));
  const [maxBet, setMaxBet] = useState(String(game.maxBet ?? 1000000));
  const [order, setOrder] = useState(String(game.displayOrder ?? 10));

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#142019] p-3 text-xs">
      <div className="min-w-[180px]">
        <div className="font-black text-white">{game.name}</div>
        <div className="text-[10px] capitalize text-[#9BAAA1]">
          {game.id} · {game.category} · In-House
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-[10px] text-[#9BAAA1]">
          Order
          <input
            type="number"
            value={order}
            disabled={!canManage}
            onChange={(e) => setOrder(e.target.value)}
            className="wp-input w-14 rounded px-1.5 py-1 text-xs"
          />
        </label>
        <label className="flex items-center gap-1 text-[10px] text-[#9BAAA1]">
          Min
          <input
            type="number"
            value={minBet}
            disabled={!canManage}
            onChange={(e) => setMinBet(e.target.value)}
            className="wp-input w-20 rounded px-1.5 py-1 text-xs"
          />
        </label>
        <label className="flex items-center gap-1 text-[10px] text-[#9BAAA1]">
          Max
          <input
            type="number"
            value={maxBet}
            disabled={!canManage}
            onChange={(e) => setMaxBet(e.target.value)}
            className="wp-input w-24 rounded px-1.5 py-1 text-xs"
          />
        </label>
        <button
          type="button"
          disabled={!canManage}
          onClick={() => onSave({ active: !game.active })}
          className={`rounded-lg px-2.5 py-1 text-[10px] font-black ${
            game.active ? 'bg-[#00D982]/20 text-[#20F59A]' : 'bg-white/10 text-[#9BAAA1]'
          }`}
        >
          {game.active ? 'Enabled' : 'Disabled'}
        </button>
        <button
          type="button"
          disabled={!canManage}
          onClick={() => onSave({ maintenanceMode: !game.maintenanceMode })}
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-black ${
            game.maintenanceMode ? 'bg-amber-500 text-slate-950' : 'border border-white/15 text-[#9BAAA1]'
          }`}
        >
          <Wrench className="h-3 w-3" /> {game.maintenanceMode ? 'Maint ON' : 'Maint OFF'}
        </button>
        <button
          type="button"
          disabled={!canManage}
          onClick={() =>
            onSave({
              displayOrder: Number(order || 10),
              minBet: Number(minBet || 100),
              maxBet: Number(maxBet || 1000000),
            })
          }
          className="wp-btn-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px]"
        >
          <Save className="h-3 w-3" /> Save
        </button>
      </div>
    </div>
  );
};
