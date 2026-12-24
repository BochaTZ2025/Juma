import React, { useMemo } from 'react';
import {
  ChevronRight,
  Clock,
  Crown,
  Flame,
  Gamepad2,
  Plane,
  Radio,
  Receipt,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  MatchFilterHelper,
  MoneyFormatter,
  OddsFormatter,
  SPORTS_CATALOG,
  getCountryFlag,
  getSportDisplay,
} from '../domain/businessLogic';
import { useApp } from '../state/AppContext';

export const DesktopSportsShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    route,
    navigate,
    matches,
    selections,
    removeSelection,
    clearSelections,
    stake,
    setStake,
    quickStakes,
    session,
    wallet,
    oddsFormat,
    setSelectedLeagueFilter,
    setLeagueBrowserOpen,
  } = useApp();

  const [pathPart] = route.split('?');
  const currency = session?.currency || 'USD';

  const activeMatches = useMemo(
    () => matches.filter((m) => MatchFilterHelper.isLive(m) || MatchFilterHelper.isUpcoming(m)),
    [matches]
  );

  const liveCount = useMemo(
    () => activeMatches.filter((m) => MatchFilterHelper.isLive(m)).length,
    [activeMatches]
  );

  const sportCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of activeMatches) {
      const raw = m.league.sport.slug.trim().toLowerCase();
      const key = raw === 'esoccer' ? 'efootball' : raw;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [activeMatches]);

  const topLeagues = useMemo(
    () => MatchFilterHelper.groupAndSortByLeague(activeMatches).slice(0, 8),
    [activeMatches]
  );

  const combinedOdds = useMemo(
    () =>
      selections.length > 0
        ? selections.reduce((acc, s) => acc * (Number.isFinite(s.price) && s.price > 0 ? s.price : 1), 1)
        : 0,
    [selections]
  );
  const numericStake = Number(stake) || 0;
  const estReturn = numericStake > 0 && combinedOdds > 0 ? numericStake * combinedOdds : 0;

  return (
    <div className="mx-auto max-w-[1400px] lg:grid lg:grid-cols-[224px_minmax(0,1fr)_304px] lg:items-start lg:gap-4 lg:px-4 lg:pt-3">
      {/* Left Sports & Leagues Sidebar (Desktop Only) */}
      <aside className="hidden lg:block lg:sticky lg:top-[104px] lg:max-h-[calc(100vh-116px)] lg:overflow-y-auto space-y-3 pb-6">
        <nav className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-2 space-y-0.5" aria-label="Sportsbook quick links">
          {[
            { id: 'home', label: 'Top Matches', icon: Flame, active: pathPart === 'home' },
            { id: 'live', label: 'Live In-Play', icon: Radio, count: liveCount, active: pathPart === 'live', accent: 'text-[var(--wp-live)]' },
            { id: 'upcoming', label: 'Upcoming Today', icon: Clock, active: pathPart === 'upcoming' },
            { id: 'jackpot', label: 'Super Jackpot', icon: Crown, active: pathPart === 'jackpot' },
            { id: 'virtuals', label: 'Virtuals', icon: Trophy, active: pathPart === 'virtuals' },
            { id: 'aviator', label: 'Aviator', icon: Plane, active: pathPart === 'aviator' },
            { id: 'casino', label: 'Casino', icon: Gamepad2, active: pathPart === 'casino' },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'upcoming') {
                    setSelectedLeagueFilter(null);
                    navigate('upcoming?window=today');
                  } else {
                    navigate(item.id);
                  }
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-bold transition ${
                  item.active
                    ? 'bg-[var(--wp-primary)]/14 text-[var(--wp-success)]'
                    : 'text-[var(--wp-text)] hover:bg-[var(--wp-surface-variant)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className={`h-4 w-4 shrink-0 ${item.accent || (item.active ? 'text-[var(--wp-success)]' : 'text-[var(--wp-muted)]')}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count !== undefined && item.count > 0 && (
                  <span className="text-[11px] font-bold text-[var(--wp-live)] tabular-nums">{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-2 space-y-0.5">
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">Sports</span>
            <button
              type="button"
              onClick={() => setLeagueBrowserOpen(true)}
              className="text-[11px] font-bold text-[var(--wp-success)] hover:underline"
            >
              A–Z
            </button>
          </div>
          {SPORTS_CATALOG.filter((s) => s.id !== 'all').map((s) => {
            const count = sportCounts.get(s.id) ?? 0;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSelectedLeagueFilter(null);
                  navigate(`upcoming?sport=${encodeURIComponent(s.id)}`);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--wp-text)] transition hover:bg-[var(--wp-surface-variant)]"
              >
                <span className="truncate">
                  <span className="mr-1.5">{s.icon}</span>
                  {s.label}
                </span>
                <span className="text-[11px] text-[var(--wp-muted)] tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>

        {topLeagues.length > 0 && (
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-2 space-y-0.5">
            <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
              Top Leagues
            </div>
            {topLeagues.map(({ league, matches: list }) => (
              <button
                key={league.id}
                type="button"
                onClick={() => {
                  setSelectedLeagueFilter(league);
                  navigate('upcoming');
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--wp-text)] transition hover:bg-[var(--wp-surface-variant)]"
              >
                <span className="flex min-w-0 items-center gap-1.5 truncate">
                  <span className="shrink-0 text-sm leading-none">
                    {getCountryFlag(league.country || league.name)}
                  </span>
                  <span className="truncate">{league.name}</span>
                </span>
                <span className="text-[11px] text-[var(--wp-muted)] tabular-nums">{list.length}</span>
              </button>
            ))}
          </div>
        )}
      </aside>

      {/* Center Feed Column */}
      <div className="min-w-0">{children}</div>

      {/* Right Sticky Betslip Panel (Desktop Only) */}
      <aside className="hidden lg:block lg:sticky lg:top-[104px] lg:max-h-[calc(100vh-116px)] lg:overflow-y-auto pb-6">
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--wp-border)] px-3.5 py-3">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-[var(--wp-primary)]" />
              <span className="text-sm font-extrabold">Betslip</span>
              {selections.length > 0 && (
                <span className="text-xs font-bold text-[var(--wp-success)] tabular-nums">
                  ({selections.length})
                </span>
              )}
            </div>
            {selections.length > 0 && (
              <button
                type="button"
                onClick={clearSelections}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--wp-muted)] hover:text-[var(--wp-error)]"
                title="Clear all selections"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>

          {selections.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2">
              <Receipt className="mx-auto h-7 w-7 text-[var(--wp-muted)]/60" />
              <div className="text-xs font-bold text-[var(--wp-text)]">Your betslip is empty</div>
              <p className="text-[11px] leading-relaxed text-[var(--wp-muted)]">
                Tap any odd to add a selection and build singles or accumulators.
              </p>
              <button
                type="button"
                onClick={() => navigate('betslip')}
                className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[var(--wp-success)] hover:underline"
              >
                Load Booking Code
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="p-3 space-y-3">
              <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
                {selections.map((sel) => (
                  <div
                    key={sel.oddId}
                    className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-[var(--wp-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <span aria-hidden="true">{getSportDisplay(sel.sportName).icon}</span>
                        <span>{getSportDisplay(sel.sportName).shortLabel}</span>
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold leading-snug text-[var(--wp-text)]">
                        {sel.matchLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSelection(sel.oddId)}
                        aria-label={`Remove ${sel.label}`}
                        className="shrink-0 text-[var(--wp-muted)] hover:text-[var(--wp-error)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-[var(--wp-muted)]">
                        {sel.marketName} · <strong className="text-[var(--wp-text)]">{sel.label}</strong>
                      </span>
                      <span className="shrink-0 font-mono font-extrabold text-[var(--wp-gold-text)] tabular-nums">
                        {OddsFormatter.format(sel.price, oddsFormat)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2 border-t border-[var(--wp-border)] pt-3">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="text-[var(--wp-muted)]">Total Odds</span>
                  <span className="font-mono font-extrabold text-[var(--wp-gold-text)]">
                    {combinedOdds.toFixed(2)}
                  </span>
                </div>

                <div>
                  <label htmlFor="desktop-slip-stake" className="mb-1 block text-[11px] font-bold text-[var(--wp-muted)]">
                    Stake ({currency})
                  </label>
                  <input
                    id="desktop-slip-stake"
                    type="number"
                    min="0"
                    value={stake || ''}
                    onChange={(e) => setStake(Math.max(0, Number(e.target.value) || 0))}
                    className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-sm font-bold text-[var(--wp-text)] tabular-nums focus:border-[var(--wp-primary)] focus:outline-none"
                  />
                  <div className="mt-1.5 grid grid-cols-4 gap-1">
                    {quickStakes.slice(0, 4).map((qs) => (
                      <button
                        key={qs}
                        type="button"
                        onClick={() => setStake(qs)}
                        className="rounded border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] py-1 text-[11px] font-bold text-[var(--wp-text)] tabular-nums hover:border-[var(--wp-primary)]"
                      >
                        {qs >= 1000 ? `${qs / 1000}k` : qs}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg bg-[var(--wp-surface-variant)] px-2.5 py-2 text-xs tabular-nums">
                  <span className="text-[var(--wp-muted)]">Est. Return</span>
                  <span className="font-extrabold text-[var(--wp-success)]">
                    {MoneyFormatter.money(estReturn, currency)}
                  </span>
                </div>

                {session && (
                  <div className="text-[11px] text-[var(--wp-muted)] tabular-nums">
                    Balance: <strong className="text-[var(--wp-text)]">{MoneyFormatter.money(wallet?.balance ?? 0, currency)}</strong>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => navigate('betslip')}
                  className="h-10 w-full rounded-lg bg-[var(--wp-primary)] text-xs font-extrabold text-white transition hover:brightness-110"
                >
                  Continue to Betslip
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
