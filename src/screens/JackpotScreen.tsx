import React, { useEffect, useMemo, useState } from 'react';
import { Shuffle, Trophy } from 'lucide-react';
import { localEngine } from '../data/localEngine';
import { CurrencyConverter, MoneyFormatter, TimeFormatter, getSportDisplay } from '../domain/businessLogic';
import { buildJackpotPools } from '../domain/jackpotAndPromos';
import { Lang } from '../domain/types';
import { useApp } from '../state/AppContext';
import { BannerCarousel } from '../components/BannerCarousel';
import { Footer } from '../components/Footer';
import { safeReadJsonOrNull } from '../utils/safeFetch';

export const JackpotScreen: React.FC = () => {
  const { session, wallet, matches, jackpotConfigs, lang, refreshAll, navigate, showToast } = useApp();
  const sw = lang === Lang.SW;
  const currency = session?.currency || 'USD';

  const [selectedPoolIdx, setSelectedPoolIdx] = useState<0 | 1>(0);
  const [picks, setPicks] = useState<Record<string, '1' | 'X' | '2'>>({});
  const [recentPoolEntries, setRecentPoolEntries] = useState<Array<{ id: string; phoneMask: string; poolId: string; status?: string; createdAt: string }>>([]);

  const pools = useMemo(() => {
    const base = buildJackpotPools(matches);
    return base.map((p) => {
      const cfg = jackpotConfigs.find((c) => c.id === p.id);
      return {
        ...p,
        titleSw: cfg?.titleSw || p.titleSw,
        titleEn: cfg?.titleEn || p.titleEn,
        prizeTzs: cfg?.prizeTzs ?? p.prizeTzs,
        ticketPriceTzs: cfg?.ticketPriceTzs ?? p.ticketPriceTzs,
        closesAt: cfg?.closesAt || p.closesAt,
        status: (cfg?.status || 'open') as 'open' | 'locked' | 'settled',
      };
    });
  }, [matches, jackpotConfigs]);
  const pool = pools[selectedPoolIdx] ?? pools[0];
  const myTickets = localEngine.getJackpotTickets();

  useEffect(() => {
    fetch('/api/jackpot/entries')
      .then((r) => (r.ok ? safeReadJsonOrNull<{ entries?: typeof recentPoolEntries }>(r) : null))
      .then((j) => {
        if (j?.entries) setRecentPoolEntries(j.entries);
      })
      .catch(() => {});
  }, []);

  const handleLuckyDip = () => {
    if (!pool || pool.status !== 'open') return;
    const opts: Array<'1' | 'X' | '2'> = ['1', 'X', '2'];
    const next: Record<string, '1' | 'X' | '2'> = {};
    for (const m of pool.matches) {
      next[m.id] = opts[Math.floor(Math.random() * opts.length)];
    }
    setPicks(next);
    showToast(sw ? 'Lucky Dip imechagua mechi zote!' : 'Lucky Dip auto-filled all fixtures!');
  };

  const handleSubmitJackpot = async () => {
    if (!session) {
      navigate('auth?mode=login');
      return;
    }
    if (!pool) return;
    if (pool.status !== 'open') {
      showToast(sw ? 'Jackpot hii imefungwa kwa sasa.' : 'This Jackpot pool is currently locked/settled.');
      return;
    }
    const pickedCount = pool.matches.filter((m) => picks[m.id]).length;
    if (pickedCount < Math.min(pool.matches.length, 5)) {
      showToast(sw ? `Chagua mechi zote (${pickedCount}/${pool.matches.length})` : `Pick all fixtures (${pickedCount}/${pool.matches.length})`);
      return;
    }
    try {
      const stake = CurrencyConverter.convertFromTzs(pool.ticketPriceTzs, currency);
      const serverResp = await fetch('/api/jackpot/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: session.userId,
          phoneMask: session.phone.slice(0, 5) + '***' + session.phone.slice(-3),
          poolId: pool.id,
          stake,
          picks,
        }),
      }).catch(() => null);
      if (serverResp && !serverResp.ok) {
        const errData = (await safeReadJsonOrNull<{ error?: string }>(serverResp)) ?? {};
        throw new Error(errData.error || (sw ? 'Imeshindikana kutuma Jackpot' : 'Failed to submit Jackpot'));
      }
      const ticketId = localEngine.placeJackpotTicket(
        pool.id,
        sw ? pool.titleSw : pool.titleEn,
        stake,
        picks
      );
      setPicks({});
      refreshAll();
      showToast(sw ? `Jackpot Ticket #${ticketId} imewekwa!` : `Jackpot Ticket #${ticketId} placed!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : sw ? 'Hitilafu ya Jackpot' : 'Jackpot error');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-3 pt-3 pb-28 lg:pb-10">
      <div className="flex items-center gap-2">
        <Trophy className="h-5 w-5 text-[var(--wp-primary)]" />
        <h1 className="text-lg font-black">Super Jackpot</h1>
      </div>

      <BannerCarousel placement="jackpot" />

      {pool && (
        <div className="space-y-4">
          <div className="wp-card rounded-2xl border-[var(--wp-primary)]/30 bg-gradient-to-br from-[#142019] via-[#0F1B15] to-[#080D0B] p-4 sm:p-5 text-white space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase text-[#EAB308]">
                  <span>WINPARI WEEKLY POOL</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-black ${
                      pool.status === 'open'
                        ? 'bg-[#16A34A]/30 text-[#22C55E]'
                        : pool.status === 'locked'
                          ? 'bg-[#F59E0B]/30 text-[#F59E0B]'
                          : 'bg-sky-500/30 text-sky-300'
                    }`}
                  >
                    {pool.status.toUpperCase()}
                  </span>
                </div>
                <h2 className="text-lg font-black">{sw ? pool.titleSw : pool.titleEn}</h2>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-[#9BA6B8]">{sw ? 'ZAWADI KUU' : 'GRAND PRIZE'}</div>
                <div className="text-xl font-black text-[#22C55E]">
                  {currency} {MoneyFormatter.intComma(CurrencyConverter.convertFromTzs(pool.prizeTzs, currency))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {pools.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedPoolIdx(i as 0 | 1);
                    setPicks({});
                  }}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                    selectedPoolIdx === i
                      ? 'bg-[#00D982] text-[#04120B]'
                      : 'bg-white/10 text-white hover:bg-white/15'
                  }`}
                >
                  Jackpot {p.matchCount} ({MoneyFormatter.intComma(CurrencyConverter.convertFromTzs(p.ticketPriceTzs, currency))} {currency})
                </button>
              ))}
              <button
                type="button"
                disabled={pool.status !== 'open'}
                onClick={handleLuckyDip}
                className="ml-auto inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Lucky Dip
              </button>
            </div>
          </div>

          {pool.matches.length === 0 ? (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-6 text-center text-sm text-[var(--wp-muted)]">
              {sw ? 'Inapakia ratiba ya mechi za Jackpot…' : 'Loading Jackpot fixtures…'}
            </div>
          ) : (
            <div className="space-y-2">
              {pool.matches.map((m, idx) => (
                <div
                  key={m.id}
                  className="wp-card-interactive flex items-center justify-between gap-2 rounded-2xl p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-[var(--wp-muted)]">
                      <span>#{idx + 1}</span>
                      <span className="inline-flex items-center gap-0.5 rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--wp-text)]">
                        <span aria-hidden="true">{getSportDisplay(m.league.sport.slug || m.league.sport.name).icon}</span>
                        <span>{getSportDisplay(m.league.sport.slug || m.league.sport.name).shortLabel}</span>
                      </span>
                      <span>· {m.league.name} · {TimeFormatter.kickoffDateAndTime(m.kickoff).date}</span>
                    </div>
                    <div className="truncate text-xs font-extrabold">
                      {m.home.name} vs {m.away.name}
                    </div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    {(['1', 'X', '2'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        disabled={pool.status !== 'open'}
                        onClick={() => setPicks((prev) => ({ ...prev, [m.id]: opt }))}
                        className={`h-10 w-10 rounded-lg text-xs font-black transition disabled:opacity-50 ${
                          picks[m.id] === opt
                            ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)] shadow-sm'
                            : 'border border-[var(--wp-border)] bg-[var(--wp-surface-2)] hover:border-[var(--wp-primary)]/40'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <div className="wp-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-bold">
                    {Object.keys(picks).length} / {pool.matches.length} Selected
                  </div>
                  <div className="text-[var(--wp-muted)] wp-tabular">
                    Ticket: {currency} {MoneyFormatter.intComma(CurrencyConverter.convertFromTzs(pool.ticketPriceTzs, currency))} · {sw ? 'Salio:' : 'Balance:'} {currency} {MoneyFormatter.tsh(wallet?.balance ?? 0)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={pool.status !== 'open'}
                  onClick={handleSubmitJackpot}
                  className="wp-btn-primary min-h-[42px] rounded-xl px-5 py-2.5 text-xs disabled:opacity-45"
                >
                  {pool.status !== 'open' ? pool.status.toUpperCase() : sw ? 'Weka Jackpot' : 'Submit Jackpot'}
                </button>
              </div>
            </div>
          )}

          {myTickets.length > 0 && (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3 space-y-2">
              <div className="text-xs font-black uppercase text-[var(--wp-muted)]">
                {sw ? 'Tiketi Zako za Jackpot' : 'Your Jackpot Tickets'} ({myTickets.length})
              </div>
              {myTickets.slice(0, 5).map((t) => (
                <div key={t.id} className="flex items-center justify-between text-xs border-b last:border-b-0 border-[var(--wp-border)] pb-1.5">
                  <span className="font-bold">#{t.id} · {t.title}</span>
                  <span className="text-[var(--wp-success)] font-bold">
                    {Object.keys(t.picks).length} picks · {currency} {MoneyFormatter.intComma(t.stake)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {recentPoolEntries.length > 0 && (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3 space-y-1.5 text-xs">
              <div className="font-bold text-[var(--wp-muted)]">Live Pool Tickets Placed</div>
              {recentPoolEntries.slice(0, 5).map((e) => (
                <div key={e.id} className="flex justify-between text-[11px] text-[var(--wp-muted)]">
                  <span>{e.phoneMask} · {e.poolId}</span>
                  <span className="text-emerald-400 font-bold">Confirmed</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <Footer />
    </div>
  );
};
