import React, { useEffect, useMemo, useState } from 'react';
import { Bug, ChevronDown, ChevronUp, Radio, RefreshCw, Search, X } from 'lucide-react';
import { MatchFilterHelper, SPORTS_CATALOG, getCountryFlag } from '../domain/businessLogic';
import { BetMode, Lang, isSessionAdmin, type MatchRow } from '../domain/types';
import { useApp } from '../state/AppContext';
import {
  EmptyFeedState,
  FullMarketsModal,
  LeagueGroupedMatchList,
  MatchSkeletonList,
} from '../components/MatchComponents';
import { BannerCarousel } from '../components/BannerCarousel';
import { Footer } from '../components/Footer';

export const UpcomingScreen: React.FC<{ initialSport?: string; initialWindow?: string }> = ({
  initialSport = 'all',
  initialWindow = 'all',
}) => {
  const {
    lang,
    matches,
    isLoadingFeed,
    selections,
    toggleSelection,
    setBetMode,
    selectedLeagueFilter,
    setSelectedLeagueFilter,
  } = useApp();

  const sw = lang === Lang.SW;
  const [sport, setSport] = useState(initialSport);
  const [windowKey, setWindowKey] = useState(initialWindow);
  const [marketFilter, setMarketFilter] = useState('all');
  const [maxOdds, setMaxOdds] = useState<number | null>(null);
  const [onlyWithOdds, setOnlyWithOdds] = useState(false);
  const [modalMatch, setModalMatch] = useState<MatchRow | null>(null);

  useEffect(() => {
    setSport(initialSport);
  }, [initialSport]);

  useEffect(() => {
    setWindowKey(initialWindow);
  }, [initialWindow]);

  const list = useMemo(() => {
    let base = selectedLeagueFilter
      ? matches.filter((m) => !MatchFilterHelper.isFinished(m) && m.league.id === selectedLeagueFilter.id)
      : MatchFilterHelper.bySport(
          matches.filter((m) => MatchFilterHelper.isUpcoming(m)),
          sport
        );
    if (onlyWithOdds) {
      base = base.filter((m) =>
        m.markets.some((mk) => mk.odds.some((o) => o.status === 'open' && Number(o.price) > 1.01))
      );
    }
    base = MatchFilterHelper.upcomingWindow(base, windowKey);
    base = MatchFilterHelper.withMarketAndOdds(base, marketFilter, maxOdds);
    return MatchFilterHelper.sortByKickoff(base);
  }, [matches, sport, windowKey, marketFilter, maxOdds, onlyWithOdds, selectedLeagueFilter]);

  const liveModalMatch = useMemo(
    () => (modalMatch ? matches.find((m) => m.id === modalMatch.id) ?? modalMatch : null),
    [matches, modalMatch]
  );

  return (
    <div className="space-y-3 px-3 pt-3 lg:px-0 lg:pt-0">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-black tabular-nums">
          {sw ? 'Mechi Zijazo' : 'Upcoming Matches'} ({list.length})
        </h1>
      </div>

      <BannerCarousel placement="sports" />

      {selectedLeagueFilter && (
        <div className="flex items-center justify-between rounded-xl border border-[var(--wp-primary)] bg-[var(--wp-primary)]/15 px-3 py-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5">
            <span className="text-sm leading-none">{getCountryFlag(selectedLeagueFilter.country || selectedLeagueFilter.name)}</span>
            {selectedLeagueFilter.country ? `${selectedLeagueFilter.country} · ` : ''}
            {selectedLeagueFilter.name}
          </span>
          <button
            type="button"
            onClick={() => setSelectedLeagueFilter(null)}
            className="inline-flex items-center gap-1 rounded bg-black/20 px-2 py-0.5 text-[11px]"
          >
            <X className="h-3 w-3" />
            {sw ? 'Ondoa' : 'Clear'}
          </button>
        </div>
      )}

      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {SPORTS_CATALOG.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              setSelectedLeagueFilter(null);
              setSport(s.id);
            }}
            className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
              sport === s.id && !selectedLeagueFilter
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:border-[var(--wp-primary)]/35 hover:text-[var(--wp-text)]'
            }`}
          >
            {s.id === 'all' ? s.label : `${s.icon} ${s.label}`}
          </button>
        ))}
      </div>

      <div className="no-scrollbar flex gap-1.5 overflow-x-auto text-xs">
        {[
          { id: 'all', label: sw ? 'Muda Wote' : 'All Time' },
          { id: '1h', label: sw ? 'Saa 1' : '1h' },
          { id: '3h', label: sw ? 'Masaa 3' : '3h' },
          { id: '6h', label: sw ? 'Masaa 6' : '6h' },
          { id: 'today', label: sw ? 'Leo' : 'Today' },
          { id: 'tomorrow', label: sw ? 'Kesho' : 'Tomorrow' },
          { id: 'weekend', label: sw ? 'Wikendi' : 'Weekend' },
        ].map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => setWindowKey(w.id)}
            className={`h-9 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold transition ${
              windowKey === w.id
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            {w.label}
          </button>
        ))}
      </div>

      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto text-xs">
        {[
          { id: 'all', label: sw ? 'Masoko Yote' : 'All Markets' },
          { id: '1X2', label: '1X2 / ML' },
          { id: 'O/U 2.5', label: 'O/U 2.5' },
          { id: 'DC', label: 'Double Chance' },
          { id: 'GG/NG', label: 'GG/NG' },
          { id: 'DNB', label: 'DNB' },
          { id: 'HANDICAP', label: 'Handicap' },
          { id: 'CORNERS', label: 'Corners' },
        ].map((mk) => (
          <button
            key={mk.id}
            type="button"
            onClick={() => setMarketFilter(mk.id)}
            className={`h-9 shrink-0 rounded-lg px-3.5 text-xs font-bold transition ${
              marketFilter === mk.id
                ? 'bg-[var(--wp-surface-variant)] text-[var(--wp-text)] ring-1 ring-[var(--wp-primary)]'
                : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            {mk.label}
          </button>
        ))}
        <span className="px-1 text-[var(--wp-border)]">|</span>
        {[
          { val: null, label: sw ? 'Odds Zote' : 'Any Odds' },
          { val: 2.0, label: '≤ 2.00' },
          { val: 3.5, label: '≤ 3.50' },
        ].map((o) => (
          <button
            key={String(o.val)}
            type="button"
            onClick={() => setMaxOdds(o.val)}
            className={`h-9 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold transition ${
              maxOdds === o.val
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            {o.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setOnlyWithOdds((v) => !v)}
          className={`h-9 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold transition ${
            onlyWithOdds
              ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
              : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
          }`}
        >
          {sw ? 'Zenye Odds' : 'With Odds'}
        </button>
      </div>

      {isLoadingFeed && list.length === 0 ? (
        <MatchSkeletonList count={6} />
      ) : list.length === 0 ? (
        <EmptyFeedState
          title={sw ? 'Hakuna mechi zijazo zilizopatikana' : 'No upcoming matches found'}
          subtitle={onlyWithOdds ? (sw ? 'Jaribu kuzima kichujio cha Zenye Odds.' : 'Try turning off the With Odds filter to see all scheduled fixtures.') : undefined}
        />
      ) : (
        <LeagueGroupedMatchList
          matches={list}
          selections={selections}
          preferredMarket={marketFilter}
          onToggleSelection={toggleSelection}
          onOpenMarkets={setModalMatch}
          emptyText={sw ? 'Hakuna mechi zijazo zilizopatikana' : 'No upcoming matches found'}
        />
      )}

      <FullMarketsModal
        match={liveModalMatch}
        selections={selections}
        onToggleSelection={toggleSelection}
        onEnableBetBuilder={() => setBetMode(BetMode.BET_BUILDER)}
        onDismiss={() => setModalMatch(null)}
      />

      <Footer />
    </div>
  );
};

export const LiveScreen: React.FC = () => {
  const {
    lang,
    session,
    matches,
    isLoadingFeed,
    feedDiagnostics,
    retryFeed,
    selections,
    toggleSelection,
    setBetMode,
  } = useApp();
  const sw = lang === Lang.SW;
  const showDebugInspector = isSessionAdmin(session);
  const [sport, setSport] = useState('all');
  const [marketFilter, setMarketFilter] = useState('all');
  const [onlyWithOdds, setOnlyWithOdds] = useState(false);
  const [modalMatch, setModalMatch] = useState<MatchRow | null>(null);
  const [debugOpen, setDebugOpen] = useState(false);
  const [expandedSampleId, setExpandedSampleId] = useState<string | null>(null);

  const liveList = useMemo(() => {
    let base = matches.filter((m) => MatchFilterHelper.isLive(m));
    if (onlyWithOdds) {
      base = base.filter((m) =>
        m.markets.some((mk) => mk.odds.some((o) => o.status === 'open' && Number(o.price) > 1.01))
      );
    }
    const bySport = MatchFilterHelper.bySport(base, sport);
    return MatchFilterHelper.withMarketAndOdds(bySport, marketFilter, null);
  }, [matches, sport, marketFilter, onlyWithOdds]);

  const liveModalMatch = useMemo(
    () => (modalMatch ? matches.find((m) => m.id === modalMatch.id) ?? modalMatch : null),
    [matches, modalMatch]
  );

  const healthyCount = feedDiagnostics.filter((d) => d.httpStatus === 200 || d.liveMatchesWithValidOdds > 0).length;

  return (
    <div className="space-y-3 px-3 pt-3 lg:px-0 lg:pt-0">
      <div className="flex items-center gap-2">
        <Radio className="h-5 w-5 text-[#EF4444]" />
        <h1 className="text-lg font-black tabular-nums">
          Live In-Play ({liveList.length})
        </h1>
      </div>

      <BannerCarousel placement="live" />

      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {SPORTS_CATALOG.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSport(s.id)}
            className={`h-9 shrink-0 rounded-lg px-3.5 text-xs font-extrabold transition ${
              sport === s.id
                ? 'bg-[#EF4444] text-white'
                : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            {s.id === 'all' ? s.label : `${s.icon} ${s.label}`}
          </button>
        ))}
      </div>

      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto text-xs">
        {[
          { id: 'all', label: sw ? 'Masoko Yote' : 'All Markets' },
          { id: '1X2', label: '1X2 / ML' },
          { id: 'O/U 2.5', label: 'O/U 2.5' },
          { id: 'DC', label: 'Double Chance' },
          { id: 'GG/NG', label: 'GG/NG' },
          { id: 'HANDICAP', label: 'Handicap' },
        ].map((mk) => (
          <button
            key={mk.id}
            type="button"
            onClick={() => setMarketFilter(mk.id)}
            className={`h-9 shrink-0 rounded-lg px-3.5 text-xs font-bold transition ${
              marketFilter === mk.id
                ? 'bg-[var(--wp-surface-variant)] text-[var(--wp-text)] ring-1 ring-[var(--wp-primary)]'
                : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            {mk.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setOnlyWithOdds((v) => !v)}
          className={`h-9 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold transition ${
            onlyWithOdds
              ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
              : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
          }`}
        >
          {sw ? 'Zenye Odds' : 'With Odds'}
        </button>
      </div>

      {isLoadingFeed && liveList.length === 0 ? (
        <MatchSkeletonList count={4} />
      ) : liveList.length === 0 ? (
        <EmptyFeedState title="No live matches available right now" />
      ) : (
        <LeagueGroupedMatchList
          matches={liveList}
          selections={selections}
          preferredMarket={marketFilter}
          onToggleSelection={toggleSelection}
          onOpenMarkets={setModalMatch}
          autoExpandAll
          emptyText="No live matches available right now"
        />
      )}

      {/* Collapsible API Live Feed Inspector (Admin only) */}
      {showDebugInspector && (
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDebugOpen((v) => !v)}
              aria-expanded={debugOpen}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-3 text-xs font-extrabold text-[var(--wp-text)] hover:border-[var(--wp-primary)]"
            >
              <Bug className="h-3.5 w-3.5 text-[var(--wp-gold-text)]" />
              <span>Debug Feeds</span>
              <span className="rounded bg-black/20 px-1.5 py-0.5 text-[11px] font-bold text-[var(--wp-muted)] tabular-nums">
                {healthyCount}/{feedDiagnostics.length || 5}
              </span>
              {debugOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            {debugOpen && (
              <button
                type="button"
                disabled={isLoadingFeed}
                onClick={() => void retryFeed()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-3 text-xs font-bold text-[var(--wp-text)] hover:border-[#16A34A] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingFeed ? 'animate-spin' : ''}`} />
                Refresh Feeds
              </button>
            )}
          </div>

          {debugOpen && (
            <div className="mt-3 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--wp-muted)]">
                API Live Feed Inspector
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {feedDiagnostics.map((d) => {
                  const statusStr = !d.configured
                    ? 'UNCONFIGURED'
                    : d.httpStatus != null
                      ? String(d.httpStatus)
                      : 'UNKNOWN';
                  const isOk = d.httpStatus === 200 || d.liveMatchesWithValidOdds > 0;
                  const isSampleOpen = expandedSampleId === d.id;
                  const sampleText =
                    d.rawSample != null
                      ? JSON.stringify(d.rawSample, null, 2)
                      : JSON.stringify({ error: d.error || 'No payload returned' }, null, 2);

                  return (
                    <div
                      key={d.id}
                      className="space-y-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-[var(--wp-text)]">{d.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-black tabular-nums ${
                            !d.configured
                              ? 'bg-zinc-500/20 text-[var(--wp-muted)]'
                              : isOk
                                ? 'bg-[#16A34A]/15 text-[var(--wp-success-text)]'
                                : 'bg-[#EF4444]/15 text-[var(--wp-error-text)]'
                          }`}
                        >
                          HTTP {statusStr}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded bg-[var(--wp-surface-variant)]/60 px-2 py-1">
                          <div className="text-[11px] text-[var(--wp-muted)]">Live Matches</div>
                          <div className="font-black tabular-nums">{d.liveMatchesCount}</div>
                        </div>
                        <div className="rounded bg-[var(--wp-surface-variant)]/60 px-2 py-1">
                          <div className="text-[11px] text-[var(--wp-muted)]">Valid Odds &gt; 1.00</div>
                          <div
                            className={`font-black tabular-nums ${
                              d.liveMatchesWithValidOdds > 0 ? 'text-[var(--wp-success-text)]' : 'text-[var(--wp-muted)]'
                            }`}
                          >
                            {d.liveMatchesWithValidOdds}
                          </div>
                        </div>
                      </div>

                      {d.error && (
                        <div className="break-words rounded bg-[#EF4444]/10 px-2 py-1 text-[11px] font-semibold text-[var(--wp-error-text)]">
                          {d.error}
                        </div>
                      )}

                      <div>
                        <button
                          type="button"
                          onClick={() => setExpandedSampleId(isSampleOpen ? null : d.id)}
                          className="text-[11px] font-bold text-[var(--wp-gold-text)] hover:underline"
                        >
                          {isSampleOpen ? 'Hide Raw Sample JSON' : 'Show 1 Raw Sample JSON'}
                        </button>
                        {isSampleOpen && (
                          <pre className="mt-1.5 max-h-44 overflow-auto rounded border border-[var(--wp-border)] bg-black/80 p-2 text-[11px] leading-relaxed text-emerald-200">
                            {sampleText}
                          </pre>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <FullMarketsModal
        match={liveModalMatch}
        selections={selections}
        onToggleSelection={toggleSelection}
        onEnableBetBuilder={() => setBetMode(BetMode.BET_BUILDER)}
        onDismiss={() => setModalMatch(null)}
      />

      <Footer />
    </div>
  );
};

export const SearchScreen: React.FC = () => {
  const { lang, matches, isLoadingFeed, selections, toggleSelection, setBetMode, searchQuery, setSearchQuery } = useApp();
  const sw = lang === Lang.SW;
  const [modalMatch, setModalMatch] = useState<MatchRow | null>(null);

  const trimmed = searchQuery.trim();
  const activePool = useMemo(
    () => matches.filter((m) => !MatchFilterHelper.isFinished(m)),
    [matches]
  );
  const results = useMemo(
    () => (trimmed.length >= 2 ? MatchFilterHelper.search(activePool, trimmed) : []),
    [activePool, trimmed]
  );
  const liveModalMatch = useMemo(
    () => (modalMatch ? matches.find((m) => m.id === modalMatch.id) ?? modalMatch : null),
    [matches, modalMatch]
  );

  return (
    <div className="space-y-3 px-3 pt-3 lg:px-0 lg:pt-0">
      <div className="wp-card flex items-center gap-2.5 px-3.5 py-2.5 focus-within:border-[var(--wp-primary)]">
        <Search className="h-4.5 w-4.5 shrink-0 text-[var(--wp-primary)]" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={sw ? 'Andika jina la timu, ligi au nchi…' : 'Type team, league or country…'}
          className="w-full bg-transparent text-sm text-[var(--wp-text)] placeholder-[var(--wp-muted)] focus:outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="rounded-lg p-1 text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
            aria-label="Clear search"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {isLoadingFeed && matches.length === 0 ? (
        <MatchSkeletonList count={4} />
      ) : trimmed.length < 2 ? (
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-8 text-center text-sm text-[var(--wp-muted)]">
          {sw
            ? 'Andika angalau herufi 2 za jina la timu au ligi kutafuta mechi.'
            : 'Type at least 2 characters to search teams, leagues or matches.'}
        </div>
      ) : (
        <LeagueGroupedMatchList
          matches={results}
          selections={selections}
          onToggleSelection={toggleSelection}
          onOpenMarkets={setModalMatch}
          autoExpandAll
          emptyText={sw ? `Hakuna matokeo kwa "${trimmed}".` : `No matches found for "${trimmed}".`}
        />
      )}

      <FullMarketsModal
        match={liveModalMatch}
        selections={selections}
        onToggleSelection={toggleSelection}
        onEnableBetBuilder={() => setBetMode(BetMode.BET_BUILDER)}
        onDismiss={() => setModalMatch(null)}
      />

      <Footer />
    </div>
  );
};

