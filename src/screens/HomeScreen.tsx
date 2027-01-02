import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  LayoutList,
  Plane,
  Radio,
  Star,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  CountryHelper,
  CurrencyConverter,
  MatchFilterHelper,
  MoneyFormatter,
  SPORTS_CATALOG,
  ScoreFormatter,
  TimeFormatter,
  detectDefaultCountryCode,
  getCountryByCode,
  getCountryFlag,
  getSportDisplay,
} from '../domain/businessLogic';
import { buildBoostedAccas } from '../domain/jackpotAndPromos';
import { BetMode, Lang, type MatchRow } from '../domain/types';
import { useApp } from '../state/AppContext';
import {
  EmptyFeedState,
  FullMarketsModal,
  LeagueGroupedMatchList,
  MatchCard,
  MatchSkeletonList,
  TeamBadge,
} from '../components/MatchComponents';
import { BannerCarousel } from '../components/BannerCarousel';
import { Footer } from '../components/Footer';
import { getQuickFilterAccentClass, renderQuickFilterIcon } from '../components/QuickFilterIcon';
import {
  QUICK_FILTER_STRIP_EVENT,
  getVisibleQuickFilterTiles,
  normalizeStoredQuickFilterStrip,
  readQuickFilterStripFallback,
  resolveQuickFilterGridClass,
  writeQuickFilterStripFallback,
  type QuickFilterStripConfig,
  type QuickFilterTile,
} from '../domain/quickFilterStrip';
import { safeReadJsonOrNull } from '../utils/safeFetch';

type QuickAccessTab = 'highlights' | 'live' | 'today' | 'results';

export const HomeScreen: React.FC = () => {
  const {
    lang,
    session,
    siteSettings,
    matches,
    selections,
    toggleSelection,
    replaceSelections,
    setBetMode,
    navigate,
    isLoadingFeed,
    favoriteTeamNames,
    favoriteLeagueIds,
    compactTableView,
    setCompactTableView,
    quickBetEnabled,
    setQuickBetEnabled,
    showToast,
  } = useApp();

  const sw = lang === Lang.SW;
  const activeCountryCode = session?.country || detectDefaultCountryCode();
  const activeCurrency = session?.currency || getCountryByCode(activeCountryCode).currency;
  const megaJackpotLocal = CurrencyConverter.convertFromTzs(100_000_000, activeCurrency);
  const trustedBadge = CountryHelper.trustedBadge(session?.country || null, lang);
  const [heroIdx, setHeroIdx] = useState(0);
  const [quickTab, setQuickTab] = useState<QuickAccessTab>('highlights');
  const [sportTab, setSportTab] = useState('all');
  const [leagueChipId, setLeagueChipId] = useState<string>('all');
  const [marketFilter, setMarketFilter] = useState('all');
  const [maxOdds, setMaxOdds] = useState<number | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyWithOdds, setOnlyWithOdds] = useState(false);
  const [modalMatch, setModalMatch] = useState<MatchRow | null>(null);
  const [quickFilterConfig, setQuickFilterConfig] = useState<QuickFilterStripConfig>(() =>
    readQuickFilterStripFallback()
  );

  useEffect(() => {
    let cancelled = false;
    const loadQuickStrip = async () => {
      try {
        const resp = await fetch('/api/quick-filter-strip', { cache: 'no-store' });
        if (!resp.ok) return;
        const json = await safeReadJsonOrNull<{ ok?: boolean; config?: QuickFilterStripConfig }>(resp);
        if (!cancelled && json?.ok && json.config) {
          const normalized = normalizeStoredQuickFilterStrip(json.config);
          setQuickFilterConfig(normalized);
          writeQuickFilterStripFallback(normalized);
        }
      } catch {
        // Offline fallback remains active from localStorage/default
      }
    };
    void loadQuickStrip();

    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<QuickFilterStripConfig>).detail;
      if (detail) {
        setQuickFilterConfig(normalizeStoredQuickFilterStrip(detail));
      } else {
        void loadQuickStrip();
      }
    };
    window.addEventListener(QUICK_FILTER_STRIP_EVENT, onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(QUICK_FILTER_STRIP_EVENT, onUpdated);
    };
  }, []);

  const slides =
    siteSettings.heroSlideUrls.length > 0
      ? siteSettings.heroSlideUrls
      : ['/assets/img_hero_stadium.jpg'];

  useEffect(() => {
    if (slides.length <= 1) return;
    const t = setInterval(() => setHeroIdx((i) => (i + 1) % slides.length), 5000);
    return () => clearInterval(t);
  }, [slides.length]);

  const activeMatches = useMemo(
    () => matches.filter((m) => MatchFilterHelper.isLive(m) || MatchFilterHelper.isUpcoming(m)),
    [matches]
  );
  const finishedMatches = useMemo(
    () => matches.filter((m) => MatchFilterHelper.isFinished(m)),
    [matches]
  );

  const summary = useMemo(() => MatchFilterHelper.summary(activeMatches), [activeMatches]);
  const boostedAccas = useMemo(() => buildBoostedAccas(activeMatches), [activeMatches]);

  const liveMatches = useMemo(() => {
    const live = activeMatches.filter((m) => MatchFilterHelper.isLive(m));
    return [...live].sort((a, b) => {
      const pa = MatchFilterHelper.leaguePriority(a.league);
      const pb = MatchFilterHelper.leaguePriority(b.league);
      if (pa !== pb) return pa - pb;
      return (b.liveMinute ?? 0) - (a.liveMinute ?? 0);
    });
  }, [activeMatches]);

  const sportCounts = useMemo(() => {
    const map = new Map<string, { total: number; live: number }>();
    for (const m of activeMatches) {
      const rawSlug = m.league.sport.slug.trim().toLowerCase();
      const slug = rawSlug === 'esoccer' ? 'efootball' : rawSlug;
      const cur = map.get(slug) ?? { total: 0, live: 0 };
      cur.total += 1;
      if (MatchFilterHelper.isLive(m)) cur.live += 1;
      map.set(slug, cur);
    }
    return map;
  }, [activeMatches]);

  const topLeagueChips = useMemo(() => {
    const bySport = MatchFilterHelper.bySport(activeMatches, sportTab);
    return MatchFilterHelper.groupAndSortByLeague(bySport).slice(0, 8);
  }, [activeMatches, sportTab]);

  const filteredMatches = useMemo(() => {
    let base = MatchFilterHelper.bySport(activeMatches, sportTab);
    if (quickTab === 'live') {
      base = base.filter((m) => MatchFilterHelper.isLive(m));
    } else if (quickTab === 'today') {
      base = MatchFilterHelper.upcomingWindow(
        base.filter((m) => MatchFilterHelper.isUpcoming(m)),
        'today'
      );
    }
    if (onlyFavorites) {
      base = base.filter(
        (m) =>
          favoriteTeamNames.includes(m.home.name) ||
          favoriteTeamNames.includes(m.away.name) ||
          favoriteLeagueIds.includes(m.league.id)
      );
    }
    if (onlyWithOdds) {
      base = base.filter((m) =>
        m.markets.some((mk) => mk.odds.some((o) => o.status === 'open' && Number(o.price) > 1.01))
      );
    }
    const byLeague =
      leagueChipId === 'all' ? base : base.filter((m) => m.league.id === leagueChipId);
    const byMarket = MatchFilterHelper.withMarketAndOdds(byLeague, marketFilter, maxOdds);
    return MatchFilterHelper.sortByKickoff(byMarket);
  }, [
    activeMatches,
    sportTab,
    quickTab,
    leagueChipId,
    marketFilter,
    maxOdds,
    onlyFavorites,
    onlyWithOdds,
    favoriteTeamNames,
    favoriteLeagueIds,
  ]);

  const resultsArchiveByDate = useMemo(() => {
    const scoped = MatchFilterHelper.bySport(finishedMatches, sportTab);
    const sorted = [...scoped].sort(
      (a, b) =>
        (TimeFormatter.parseIsoMs(b.kickoff) ?? 0) - (TimeFormatter.parseIsoMs(a.kickoff) ?? 0)
    );
    const dateMap = new Map<string, MatchRow[]>();
    for (const m of sorted) {
      const { date } = TimeFormatter.kickoffDateAndTime(m.kickoff);
      const key = date || 'Recent';
      const arr = dateMap.get(key) ?? [];
      arr.push(m);
      dateMap.set(key, arr);
    }
    return Array.from(dateMap.entries()).map(([dateLabel, items]) => ({
      dateLabel,
      leagues: MatchFilterHelper.groupAndSortByLeague(items),
    }));
  }, [finishedMatches, sportTab]);

  const liveModalMatch = useMemo(
    () => (modalMatch ? matches.find((m) => m.id === modalMatch.id) ?? modalMatch : null),
    [matches, modalMatch]
  );

  return (
    <div className="space-y-4 px-3 pt-3 lg:px-0 lg:pt-0">
      {/* Hero Banner Carousel (Live Admin Banners with Fallback Hero) */}
      <BannerCarousel
        placement="homepage"
        variant="hero"
        fallback={
          <div className="group relative h-52 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#080D0B] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.85)] sm:h-56">
            <img
              src={slides[heroIdx % slides.length]}
              alt="WinPari Sportsbook"
              className="h-full w-full object-cover opacity-65 transition duration-500"
            />
            <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-r from-[#080D0B]/95 via-[#080D0B]/70 to-[#00D982]/12 p-4 sm:p-6">
              <div className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#00D982]/35 bg-[#00D982]/12 px-2.5 py-1 text-[11px] font-bold tracking-wide text-[#20F59A]">
                <span>100% Welcome Bonus · {trustedBadge}</span>
              </div>
              <h1 className="mt-2 max-w-xl text-balance text-xl font-black leading-tight tracking-tight text-white sm:text-2xl lg:text-[26px]">
                {sw ? siteSettings.tagline : siteSettings.taglineEn}
              </h1>
              <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('aviator')}
                  className="wp-btn-primary inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-4 text-xs"
                >
                  <Plane className="h-4 w-4" />
                  Play Aviator
                </button>
                <button
                  type="button"
                  onClick={() => navigate('jackpot')}
                  className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/18 bg-[#101914]/80 px-3.5 text-xs font-bold text-white backdrop-blur-sm transition hover:border-[#00D982]/45 hover:bg-[#142019]"
                >
                  <Trophy className="h-3.5 w-3.5 text-[#20F59A]" />
                  {(() => {
                    const compactVal =
                      megaJackpotLocal >= 1_000_000
                        ? `${Number((megaJackpotLocal / 1_000_000).toFixed(megaJackpotLocal % 1_000_000 === 0 ? 0 : 1))}M`
                        : megaJackpotLocal >= 1_000
                          ? `${Number((megaJackpotLocal / 1_000).toFixed(megaJackpotLocal % 1_000 === 0 ? 0 : 1))}K`
                          : MoneyFormatter.money(megaJackpotLocal, activeCurrency);
                    return megaJackpotLocal >= 1_000
                      ? `Jackpot: ${compactVal} ${activeCurrency}`
                      : `Jackpot: ${compactVal}`;
                  })()}
                </button>
              </div>
            </div>
            {slides.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setHeroIdx((i) => (i - 1 + slides.length) % slides.length)}
                  aria-label="Previous slide"
                  className="absolute left-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#080D0B]/70 text-white backdrop-blur-sm transition hover:border-[#00D982]/60 hover:text-[#20F59A] sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setHeroIdx((i) => (i + 1) % slides.length)}
                  aria-label="Next slide"
                  className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#080D0B]/70 text-white backdrop-blur-sm transition hover:border-[#00D982]/60 hover:text-[#20F59A] sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <div className="absolute bottom-3.5 right-4 flex gap-1.5">
                  {slides.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setHeroIdx(idx)}
                      className={`h-1.5 rounded-full transition-all ${
                        idx === heroIdx ? 'w-5 bg-[#00D982]' : 'w-1.5 bg-white/40'
                      }`}
                      aria-label={`Slide ${idx + 1}`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        }
      />

      {/* Admin-Configured Quick Filter Event Strip (renders nothing if disabled or 0 visible tiles) */}
      {(() => {
        const visibleTiles = getVisibleQuickFilterTiles(quickFilterConfig);
        if (visibleTiles.length === 0) return null;

        const upcomingOnly = activeMatches.filter((m) => MatchFilterHelper.isUpcoming(m));
        const resolveTileCount = (tile: QuickFilterTile): string | number | null => {
          if (tile.countMode === 'manual') {
            return tile.manualCount ?? null;
          }
          if (isLoadingFeed && activeMatches.length === 0 && tile.countKey !== 'none') {
            return '—';
          }
          switch (tile.countKey) {
            case 'featured':
              return summary.featuredCount;
            case 'upcoming':
              return summary.upcomingCount;
            case 'upcoming6h':
              return summary.upcoming6hCount;
            case 'upcomingToday':
              return MatchFilterHelper.upcomingWindow(upcomingOnly, 'today').length;
            case 'upcomingTomorrow':
              return MatchFilterHelper.upcomingWindow(upcomingOnly, 'tomorrow').length;
            case 'upcomingWeekend':
              return MatchFilterHelper.upcomingWindow(upcomingOnly, 'weekend').length;
            case 'live':
              return summary.liveCount;
            case 'results':
              return finishedMatches.length;
            case 'none':
            default:
              return null;
          }
        };

        const handleTileClick = (tile: QuickFilterTile) => {
          if (tile.route.startsWith('home:')) {
            const tabKey = tile.route.slice('home:'.length) as QuickAccessTab;
            if (tabKey === 'highlights' || tabKey === 'live' || tabKey === 'today' || tabKey === 'results') {
              setQuickTab(tabKey);
              setSportTab('all');
              return;
            }
          }
          navigate(tile.route);
        };

        return (
          <div className={resolveQuickFilterGridClass(visibleTiles.length)}>
            {visibleTiles.map((tile) => {
              const displayCount = resolveTileCount(tile);
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => handleTileClick(tile)}
                  className={`wp-card-interactive flex min-h-[76px] flex-col items-center justify-center p-2.5 text-center ${
                    tile.isLiveTile ? 'border-red-500/40 hover:border-red-500/70' : ''
                  }`}
                >
                  {renderQuickFilterIcon(tile.icon, `h-4 w-4 ${getQuickFilterAccentClass(tile.accent)}`)}
                  {displayCount !== null && (
                    <span className="wp-tabular mt-1 text-lg font-black text-[var(--wp-text)]">
                      {displayCount}
                    </span>
                  )}
                  <span
                    className={`${displayCount === null ? 'mt-1.5' : ''} text-[11px] font-semibold ${
                      tile.isLiveTile ? 'text-red-400' : 'text-[var(--wp-muted)]'
                    }`}
                  >
                    {tile.label}
                  </span>
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* Daily Odds Boosts & Featured Accas */}
      {boostedAccas.length > 0 && quickTab === 'highlights' && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--wp-primary)]">
              <Zap className="h-4 w-4" />
              Daily Odds Boosts
            </h2>
          </div>
          <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
            {boostedAccas.map((acca) => (
              <div
                key={acca.id}
                className="wp-card-interactive w-72 shrink-0 space-y-2.5 p-3.5 text-[var(--wp-text)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-extrabold text-[var(--wp-text)]">{acca.title}</span>
                  <span className="wp-tabular shrink-0 rounded-md bg-[var(--wp-primary)]/14 px-2 py-0.5 font-mono text-xs font-black text-[var(--wp-primary)]">
                    @{acca.boostedOdds.toFixed(2)}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--wp-muted)]">{acca.subtitle}</p>
                <div className="space-y-1 border-t border-[var(--wp-border)] pt-2 text-[11px]">
                  {acca.selections.map((s) => (
                    <div key={s.oddId} className="flex justify-between gap-2 truncate">
                      <span className="truncate text-[var(--wp-muted)]">{s.matchLabel}</span>
                      <span className="shrink-0 font-bold text-[var(--wp-text)]">{s.label}</span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBetMode(BetMode.MULTIPLE);
                    replaceSelections(acca.selections);
                    showToast(`${acca.title} added to Betslip!`);
                    navigate('betslip');
                  }}
                  className="wp-btn-primary h-9.5 w-full text-xs"
                >
                  Add to Betslip
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Now Highlight Strip */}
      {liveMatches.length > 0 && quickTab === 'highlights' && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold">
              <Radio className="h-4 w-4 text-[var(--wp-live)]" />
              Live Now · <span className="tabular-nums text-[var(--wp-muted)]">{liveMatches.length}</span>
            </h2>
            <button
              type="button"
              onClick={() => navigate('live')}
              className="text-xs font-bold text-[var(--wp-success)] hover:underline"
            >
              See all →
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {liveMatches.slice(0, 4).map((m) => (
              <MatchCard
                key={m.id}
                match={m}
                selections={selections}
                preferredMarket={marketFilter}
                onToggleSelection={toggleSelection}
                onOpenMarkets={setModalMatch}
              />
            ))}
          </div>
        </section>
      )}

      {/* Horizontal Sports Bar + Quick-Access Tabs */}
      <div className="space-y-2.5">
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          {SPORTS_CATALOG.map((item) => {
            const stats =
              item.id === 'all'
                ? { total: activeMatches.length, live: summary.liveCount }
                : (sportCounts.get(item.id) ?? { total: 0, live: 0 });
            return { id: item.id, label: `${item.icon} ${item.label}`, ...stats };
          }).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSportTab(s.id);
                setLeagueChipId('all');
              }}
              className={`inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition ${
                sportTab === s.id
                  ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                  : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:border-[var(--wp-primary)]/35 hover:text-[var(--wp-text)]'
              }`}
            >
              <span>{s.label}</span>
              <span
                className={`wp-tabular text-[11px] font-bold ${
                  sportTab === s.id ? 'text-[var(--wp-primary-fg)]/75' : 'text-[var(--wp-muted)]'
                }`}
              >
                {s.total}
              </span>
            </button>
          ))}
        </div>

        {/* Quick-Access Filter Tabs */}
        <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-1">
          {[
            { id: 'highlights' as const, label: 'Top Leagues', count: activeMatches.length },
            { id: 'live' as const, label: 'Live', count: liveMatches.length },
            { id: 'today' as const, label: 'Today', count: MatchFilterHelper.upcomingWindow(activeMatches.filter((m) => MatchFilterHelper.isUpcoming(m)), 'today').length },
            { id: 'results' as const, label: 'Results', count: finishedMatches.length },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setQuickTab(tab.id)}
              className={`flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-xs font-bold transition ${
                quickTab === tab.id
                  ? 'bg-[var(--wp-card)] text-[var(--wp-primary)] ring-1 ring-[var(--wp-primary)]/35'
                  : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              <span className="truncate">{tab.label}</span>
              <span className="wp-tabular text-[11px] opacity-80">{tab.count}</span>
            </button>
          ))}
        </div>

        {quickTab !== 'results' && (
          <>
            {/* Top Leagues Quick Filter */}
            {topLeagueChips.length > 0 && (
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto text-xs">
                <button
                  type="button"
                  onClick={() => setOnlyFavorites((v) => !v)}
                  className={`inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-3 font-semibold transition ${
                    onlyFavorites
                      ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                      : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  <Star className="h-3.5 w-3.5" fill={onlyFavorites ? 'currentColor' : 'none'} />
                  Pinned ({favoriteTeamNames.length + favoriteLeagueIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLeagueChipId('all')}
                  className={`h-9 shrink-0 whitespace-nowrap rounded-lg px-3 font-semibold transition ${
                    leagueChipId === 'all'
                      ? 'bg-[var(--wp-text)] text-[var(--wp-bg)]'
                      : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  All Leagues
                </button>
                {topLeagueChips.map((g) => (
                  <button
                    key={g.league.id}
                    type="button"
                    onClick={() => setLeagueChipId(leagueChipId === g.league.id ? 'all' : g.league.id)}
                    className={`h-9 shrink-0 whitespace-nowrap rounded-lg px-3 font-semibold transition ${
                      leagueChipId === g.league.id
                        ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                        : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                    }`}
                  >
                    {g.league.name} ({g.matches.length})
                  </button>
                ))}
              </div>
            )}

            {/* Market & Odds Quick Filters + View controls */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto text-xs">
              {[
                { id: 'all', label: 'All Markets' },
                { id: '1X2', label: '1X2' },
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
                  className={`h-9 shrink-0 rounded-lg px-3 font-semibold whitespace-nowrap transition ${
                    marketFilter === mk.id
                      ? 'bg-[var(--wp-primary)]/15 text-[var(--wp-success)] ring-1 ring-[var(--wp-primary)]/40'
                      : 'bg-[var(--wp-surface-variant)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  {mk.label}
                </button>
              ))}
              <span className="px-1 text-[var(--wp-border)]">|</span>
              {[
                { val: null, label: 'Any Odds' },
                { val: 2.0, label: '≤ 2.00' },
                { val: 3.5, label: '≤ 3.50' },
              ].map((o) => (
                <button
                  key={String(o.val)}
                  type="button"
                  onClick={() => setMaxOdds(o.val)}
                  className={`h-9 shrink-0 rounded-lg px-3 font-semibold whitespace-nowrap transition ${
                    maxOdds === o.val
                      ? 'bg-[var(--wp-text)] text-[var(--wp-bg)]'
                      : 'bg-[var(--wp-surface-variant)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  {o.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setOnlyWithOdds((v) => !v)}
                className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-3 font-semibold whitespace-nowrap transition ${
                  onlyWithOdds
                    ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                    : 'bg-[var(--wp-surface-variant)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                }`}
                title="Show only matches with open betting odds"
              >
                {sw ? 'Zenye Odds' : 'With Odds'}
              </button>
              <button
                type="button"
                onClick={() => setQuickBetEnabled(!quickBetEnabled)}
                className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-3 font-semibold whitespace-nowrap transition ${
                  quickBetEnabled
                    ? 'bg-[#10e682] text-[#0b0c0d]'
                    : 'bg-[var(--wp-surface-variant)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                }`}
                title="1-Click Instant Single Bet"
              >
                <Zap className="h-3.5 w-3.5" />
                QuickBet
              </button>
              <button
                type="button"
                onClick={() => setCompactTableView(!compactTableView)}
                className={`inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-3 font-semibold transition ${
                  compactTableView
                    ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                    : 'bg-[var(--wp-surface-variant)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                }`}
                title="Toggle Card / Compact Table View"
              >
                {compactTableView ? <LayoutList className="h-3.5 w-3.5" /> : <LayoutGrid className="h-3.5 w-3.5" />}
                {compactTableView ? 'Table' : 'Cards'}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Main Feed Area: Results Archive vs Active Sportsbook */}
      {quickTab === 'results' ? (
        isLoadingFeed && matches.length === 0 ? (
          <MatchSkeletonList count={4} />
        ) : resultsArchiveByDate.length === 0 ? (
          <EmptyFeedState
            title={sw ? 'Hakuna matokeo ya mechi zilizokamilika bado' : 'No finished match results archived yet'}
            subtitle={sw ? 'Mechi zikimalizika zitahifadhiwa hapa kiotomatiki kwa mpangilio wa tarehe na ligi.' : 'Completed fixtures move automatically into this archive ordered by date and league.'}
          />
        ) : (
          <div className="space-y-4">
            {resultsArchiveByDate.map((dayGroup) => (
              <div key={dayGroup.dateLabel} className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-[var(--wp-gold)]">
                  <Archive className="h-3.5 w-3.5" />
                  {dayGroup.dateLabel}
                </div>
                {dayGroup.leagues.map(({ league, matches: leagueItems }) => (
                  <div
                    key={`${dayGroup.dateLabel}-${league.id}`}
                    className="overflow-hidden rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)]"
                  >
                    <div className="flex items-center gap-1.5 border-b border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-3 py-2 text-xs font-extrabold uppercase text-[var(--wp-muted)]">
                      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--wp-bg)]/80 px-1.5 py-0.5 text-[10px] font-bold normal-case text-[var(--wp-text)]">
                        <span aria-hidden="true">{getSportDisplay(league.sport.slug || league.sport.name).icon}</span>
                        <span>{getSportDisplay(league.sport.slug || league.sport.name).label}</span>
                      </span>
                      <span className="text-sm leading-none">{getCountryFlag(league.country || league.name)}</span>
                      {league.country ? `${league.country} · ` : ''}
                      <span className="text-[var(--wp-gold)]">{league.name}</span>
                    </div>
                    <div className="divide-y divide-[var(--wp-border)]">
                      {leagueItems.map((m) => {
                        const { time } = TimeFormatter.kickoffDateAndTime(m.kickoff);
                        return (
                          <div
                            key={m.id}
                            className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                          >
                            <span className="w-12 shrink-0 font-bold text-[var(--wp-muted)] tabular-nums">
                              FT · {time}
                            </span>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-1.5 font-bold truncate">
                                <TeamBadge name={m.home.name} shortName={m.home.shortName} logoUrl={m.home.logoUrl} sportSlug={m.league.sport.slug} />
                                <span className="truncate">{m.home.name}</span>
                              </div>
                              <div className="flex items-center gap-1.5 font-bold truncate">
                                <TeamBadge name={m.away.name} shortName={m.away.shortName} logoUrl={m.away.logoUrl} sportSlug={m.league.sport.slug} />
                                <span className="truncate">{m.away.name}</span>
                              </div>
                            </div>
                            <div className="shrink-0 rounded-lg bg-[var(--wp-surface-variant)] px-3 py-1.5 text-sm font-black text-[var(--wp-gold)] tabular-nums">
                              {ScoreFormatter.line(m)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )
      ) : isLoadingFeed && filteredMatches.length === 0 ? (
        <MatchSkeletonList count={6} />
      ) : filteredMatches.length === 0 ? (
        <EmptyFeedState
          title={
            activeMatches.length === 0
              ? 'No live matches available right now'
              : sw
                ? 'Hakuna mechi kwenye kichujio hiki.'
                : 'No matches found for this filter.'
          }
        />
      ) : (
        <LeagueGroupedMatchList
          matches={filteredMatches}
          selections={selections}
          preferredMarket={marketFilter}
          onToggleSelection={toggleSelection}
          onOpenMarkets={setModalMatch}
          autoExpandAll={
            leagueChipId !== 'all' ||
            sportTab !== 'all' ||
            marketFilter !== 'all' ||
            onlyFavorites ||
            quickTab !== 'highlights'
          }
          emptyText={
            activeMatches.length === 0
              ? 'No live matches available right now'
              : sw
                ? 'Hakuna mechi kwenye kichujio hiki.'
                : 'No matches found for this filter.'
          }
        />
      )}

      <FullMarketsModal
        match={liveModalMatch}
        selections={selections}
        onToggleSelection={toggleSelection}
        onEnableBetBuilder={() => {
          setBetMode(BetMode.BET_BUILDER);
        }}
        onDismiss={() => setModalMatch(null)}
      />

      <Footer />
    </div>
  );
};

