import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, Radio, RefreshCw, Search, Sparkles, Star, X } from 'lucide-react';
import { resolveFootballLogoUrl, resolveLeagueBadge } from '../data/footballLogos';
import { RemoteFeedClient } from '../data/remoteClients';
import {
  getCountryFlag,
  getSportDisplay,
  MarketViewHelper,
  MatchFilterHelper,
  MatchTimeFormatter,
  OddsFormatter,
  ScoreFormatter,
  TimeFormatter,
} from '../domain/businessLogic';
import { Lang, type Market, type MatchRow, type Odd, type Selection } from '../domain/types';
import { useApp } from '../state/AppContext';

export const TeamBadge: React.FC<{
  name: string;
  shortName?: string | null;
  logoUrl?: string | null;
  sportSlug?: string;
  accent?: 'gold' | 'muted';
  size?: 'sm' | 'md';
}> = ({ name, logoUrl, sportSlug, size = 'sm' }) => {
  const candidate =
    (typeof logoUrl === 'string' && logoUrl.trim()) ||
    (sportSlug === 'football' || sportSlug === 'efootball' ? resolveFootballLogoUrl(name) : null);
  const resolvedUrl =
    candidate && !candidate.startsWith('data:image/svg+xml') ? candidate : null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedUrl]);

  if (!resolvedUrl || failed) {
    return null;
  }

  const dim = size === 'md' ? 'h-8 w-8' : 'h-6 w-6';

  return (
    <span
      className={`inline-flex ${dim} shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/95 p-0.5 shadow-xs`}
    >
      <img
        src={resolvedUrl}
        alt={name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </span>
  );
};

export function makeSelection(match: MatchRow, marketName: string, odd: Odd): Selection {
  const sport = getSportDisplay(match.league.sport.slug || match.league.sport.name);
  return {
    oddId: odd.id,
    matchId: match.id,
    matchLabel: `${match.home.name} vs ${match.away.name}`,
    marketName,
    label: odd.label,
    price: odd.price,
    kickoff: match.kickoff,
    sportName: sport.label,
  };
}

export const OddButton: React.FC<{
  oddId?: string;
  label: string;
  price: number;
  selected: boolean;
  suspended?: boolean;
  compact?: boolean;
  onClick: () => void;
}> = ({ oddId, label, price, selected, suspended = false, compact = false, onClick }) => {
  const { oddsFormat, oddsDirections } = useApp();
  const dir = oddId ? oddsDirections[oddId] : undefined;
  const flashClass = dir === 'up' ? 'wp-odd-up' : dir === 'down' ? 'wp-odd-down' : '';
  const hasValidPrice = Number.isFinite(price) && price > 1.0;
  const isDisabled = suspended || !hasValidPrice;

  return (
    <button
      type="button"
      disabled={isDisabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`flex flex-1 flex-col items-center justify-center rounded-xl border transition active:scale-[0.97] ${
        compact ? 'min-h-[38px] px-2 py-1' : 'min-h-[44px] px-2 py-1.5'
      } ${flashClass} ${
        isDisabled
          ? 'cursor-not-allowed border-[var(--wp-border)] bg-[var(--wp-bg)]/50 opacity-50'
          : selected
            ? 'wp-odd-selected border-[#00D982] bg-gradient-to-b from-[#20F59A] to-[#00D982] text-[#04120B]'
            : 'border-[var(--wp-border)] bg-[var(--wp-bg)]/85 text-[var(--wp-text)] hover:border-[#00D982]/55 hover:bg-[var(--wp-secondary)]'
      }`}
    >
      {!compact && (
        <span
          className={`max-w-full truncate text-[10px] font-bold uppercase tracking-wide ${
            selected ? 'text-[#04120B]/80' : 'text-[var(--wp-muted)]'
          }`}
        >
          {label}
        </span>
      )}
      {suspended ? (
        <span className="mt-0.5 inline-flex h-4 items-center justify-center text-[var(--wp-muted)]" title="Suspended">
          <Lock className="h-3.5 w-3.5" />
        </span>
      ) : !hasValidPrice ? (
        <span className="mt-0.5 inline-flex h-4 items-center justify-center text-xs font-bold text-[var(--wp-muted)]">
          -
        </span>
      ) : (
        <span
          className={`wp-tabular inline-flex h-4 items-center gap-0.5 font-mono text-xs font-black ${
            selected ? 'text-[#04120B]' : 'text-[var(--wp-text)]'
          }`}
        >
          {OddsFormatter.format(price, oddsFormat)}
          {dir === 'up' && <span className={`text-[10px] ${selected ? 'text-[#04120B]' : 'text-[#00D982]'}`}>▲</span>}
          {dir === 'down' && <span className={`text-[10px] ${selected ? 'text-[#04120B]' : 'text-[#EF4444]'}`}>▼</span>}
        </span>
      )}
    </button>
  );
};

export const EmptyFeedState: React.FC<{
  title?: string;
  subtitle?: string;
  onRetry?: () => void;
  isLoading?: boolean;
}> = ({ title, subtitle, onRetry, isLoading = false }) => {
  const { lang, feedError, retryFeed, isLoadingFeed } = useApp();
  const sw = lang === Lang.SW;
  const busy = isLoading || isLoadingFeed;
  const handleRetry = onRetry ?? retryFeed;

  return (
    <div className="wp-card space-y-3 px-5 py-10 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-primary)]">
        <Radio className="h-5 w-5" />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-black text-[var(--wp-text)]">
          {title || 'No live matches available right now'}
        </h3>
        <p className="mx-auto max-w-md text-xs leading-relaxed text-[var(--wp-muted)]">
          {subtitle ||
            feedError ||
            (sw
              ? 'Hakuna mechi za moja kwa moja au zijazo zilizopatikana kwa sasa. Jaribu kupakia upya.'
              : 'Live sports fixtures could not be loaded or none are currently active.')}
        </p>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleRetry()}
        className="wp-btn-primary inline-flex min-h-[42px] items-center gap-1.5 px-5 py-2 text-xs disabled:opacity-50"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
        {busy ? (sw ? 'Inapakia…' : 'Loading…') : sw ? 'Jaribu Tena' : 'Retry'}
      </button>
    </div>
  );
};

export const MatchSkeletonList: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2" aria-busy="true" aria-label="Loading matches">
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        className="wp-card space-y-3 p-3.5"
      >
        <div className="flex justify-between">
          <div className="wp-skeleton h-3 w-32 rounded-md" />
          <div className="wp-skeleton h-3 w-16 rounded-md" />
        </div>
        <div className="space-y-2">
          <div className="wp-skeleton h-4 w-44 rounded-md" />
          <div className="wp-skeleton h-4 w-40 rounded-md" />
        </div>
        <div className="flex gap-2">
          <div className="wp-skeleton h-11 flex-1 rounded-xl" />
          <div className="wp-skeleton h-11 flex-1 rounded-xl" />
          <div className="wp-skeleton h-11 flex-1 rounded-xl" />
        </div>
      </div>
    ))}
  </div>
);

function quickMarketOptions(match: MatchRow): Array<{ code: string; label: string }> {
  if (match.markets.length === 0) return [];
  const isTwoWay = MarketViewHelper.isTwoWaySport(match.league?.sport?.slug);
  const hasWinnerDraw = match.markets.some(
    (mk) =>
      MarketViewHelper.isWinnerMarketCode(mk.code) &&
      mk.odds.some((o) => ['x', 'draw', 'tie', 'the draw', 'd'].includes(o.label.trim().toLowerCase()))
  );
  const winnerLabel = isTwoWay || !hasWinnerDraw ? 'Winner' : '1X2';
  const candidates = [
    { code: '1X2', label: winnerLabel },
    { code: 'O/U 2.5', label: 'O/U 2.5' },
    { code: 'GG/NG', label: 'GG/NG' },
    { code: 'DC', label: 'DC' },
  ];
  const available = candidates.filter((c) =>
    match.markets.some((mk) => MarketViewHelper.matchesCode(mk.code, c.code))
  );
  return available.length > 0
    ? available
    : [{ code: 'all', label: MarketViewHelper.isWinnerMarketCode(match.markets[0]?.code || '') ? winnerLabel : match.markets[0]?.code || winnerLabel }];
}

export const MatchCard: React.FC<{
  match: MatchRow;
  selections: Selection[];
  preferredMarket?: string;
  onToggleSelection: (sel: Selection) => void;
  onOpenMarkets: (match: MatchRow) => void;
}> = ({ match, selections, preferredMarket = 'all', onToggleSelection, onOpenMarkets }) => {
  const { lang, favoriteTeamNames, toggleFavoriteTeam, quickBetEnabled, quickBetSingle } = useApp();
  const sw = lang === Lang.SW;
  const [localMarket, setLocalMarket] = useState<string | null>(null);
  const activeMarket = localMarket ?? preferredMarket;
  const isLive = MatchFilterHelper.isLive(match);
  const isFinished = MatchFilterHelper.isFinished(match);
  const showScore = isLive || isFinished;
  const featured = MarketViewHelper.pickFeaturedRow(match, activeMarket);
  const selectedIds = new Set(selections.map((s) => s.oddId));
  const { date, time } = TimeFormatter.kickoffDateAndTime(match.kickoff);
  const totalMarkets = MarketViewHelper.totalOddsCount(match);
  const quickOptions = useMemo(() => quickMarketOptions(match), [match]);

  const sportSlug = match.league.sport.slug;
  const sportDisplay = getSportDisplay(sportSlug || match.league.sport.name);
  const isFav = favoriteTeamNames.includes(match.home.name) || favoriteTeamNames.includes(match.away.name);

  useEffect(() => {
    setLocalMarket(null);
  }, [preferredMarket, match.id]);

  const handleOddClick = (sel: Selection) => {
    if (quickBetEnabled) {
      quickBetSingle(sel);
    } else {
      onToggleSelection(sel);
    }
  };

  return (
    <div className="wp-card-interactive flex h-full flex-col justify-between p-3.5">
      <div>
        <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5 text-[var(--wp-muted)]">
            <button
              type="button"
              onClick={() => toggleFavoriteTeam(match.home.name)}
              title="Pin Favorite Match"
              className={`shrink-0 ${isFav ? 'text-[#EAB308]' : 'text-[var(--wp-muted)] hover:text-[#EAB308]'}`}
            >
              <Star className="h-3.5 w-3.5" fill={isFav ? 'currentColor' : 'none'} />
            </button>
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--wp-text)]">
              <span aria-hidden="true">{sportDisplay.icon}</span>
              <span>{sportDisplay.shortLabel}</span>
            </span>
            <span className="truncate font-semibold text-[var(--wp-muted)]">
              {match.league.country ? `${getCountryFlag(match.league.country)} ${match.league.country} · ` : ''}
              {match.league.name}
            </span>
          </div>
          {isLive ? (
            (() => {
              const clockBadge = MatchTimeFormatter.formatLiveClockBadge(match);
              return (
                <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#EF4444]/15 px-2 py-0.5 text-[11px] font-extrabold text-[#EF4444] tabular-nums">
                  <Radio className="h-3 w-3 shrink-0" />
                  <span>
                    {clockBadge && clockBadge.toUpperCase() !== 'LIVE' ? `LIVE · ${clockBadge}` : 'LIVE'}
                  </span>
                </span>
              );
            })()
          ) : isFinished ? (
            <span className="shrink-0 rounded bg-[var(--wp-surface-variant)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--wp-muted)] tabular-nums">
              {match.livePeriod || 'FT'} · {date}
            </span>
          ) : (
            <span className="shrink-0 rounded bg-[var(--wp-surface-variant)] px-2 py-0.5 text-[10px] font-bold text-[var(--wp-muted)] tabular-nums">
              {date} · {time}
            </span>
          )}
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => onOpenMarkets(match)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenMarkets(match);
            }
          }}
          className="mb-2.5 flex cursor-pointer items-center justify-between gap-2.5 rounded-lg p-1 -m-1 transition hover:bg-[var(--wp-surface-variant)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wp-primary)]"
          title="Open all match markets"
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <TeamBadge
                  name={match.home.name}
                  shortName={match.home.shortName}
                  logoUrl={match.home.logoUrl}
                  sportSlug={sportSlug}
                  accent="gold"
                />
                <span className="truncate text-sm font-bold">{match.home.name}</span>
              </div>
              {showScore && (
                <span className="wp-tabular inline-flex min-w-[2.25rem] shrink-0 items-center justify-center rounded-lg border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/12 px-2 py-0.5 text-sm font-black text-[var(--wp-primary)]">
                  {ScoreFormatter.side(match.homeScore, match.homeScoreText)}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <TeamBadge
                  name={match.away.name}
                  shortName={match.away.shortName}
                  logoUrl={match.away.logoUrl}
                  sportSlug={sportSlug}
                />
                <span className="truncate text-sm font-bold">{match.away.name}</span>
              </div>
              {showScore && (
                <span className="wp-tabular inline-flex min-w-[2.25rem] shrink-0 items-center justify-center rounded-lg border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/12 px-2 py-0.5 text-sm font-black text-[var(--wp-primary)]">
                  {ScoreFormatter.side(match.awayScore, match.awayScoreText)}
                </span>
              )}
            </div>
            {showScore && sportSlug === 'basketball' && match.quarterScores && match.quarterScores.home.length > 0 && (
              <div className="wp-tabular flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] font-semibold text-[var(--wp-muted)]">
                {match.quarterScores.home.map((hp, qIdx) => (
                  <span key={qIdx} className="rounded bg-[var(--wp-bg)] px-1.5 py-0.5">
                    {qIdx < 4 ? `Q${qIdx + 1}` : qIdx === 4 ? 'OT' : `OT${qIdx - 3}`}: {hp}-{match.quarterScores!.away[qIdx] ?? 0}
                  </span>
                ))}
              </div>
            )}
          </div>
          {totalMarkets > 0 && (
            <button
              type="button"
              onClick={() => onOpenMarkets(match)}
              className="wp-tabular flex shrink-0 items-center gap-0.5 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-extrabold text-[var(--wp-primary)] transition hover:border-[var(--wp-primary)]/50"
              title="All markets"
            >
              +{totalMarkets}
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {totalMarkets > 0 && (
          <div className="mb-2 flex items-center justify-between gap-2 text-[10px] text-[var(--wp-muted)]">
            <span className="truncate font-bold text-[var(--wp-text)]/80">
              {featured.marketName} {quickBetEnabled ? '· ⚡1-Click' : ''}
            </span>
            {quickOptions.length > 1 && (
              <select
                aria-label={`Market switcher for ${match.home.name} vs ${match.away.name}`}
                value={activeMarket === 'all' ? quickOptions[0]?.code : activeMarket}
                onChange={(e) => setLocalMarket(e.target.value)}
                className="shrink-0 rounded border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              >
                {quickOptions.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      {featured.slots.length > 0 ? (
        <div className="flex items-center gap-1.5">
          {featured.slots.map((slot, idx) =>
            slot.odd ? (
              <OddButton
                key={slot.odd.id}
                oddId={slot.odd.id}
                label={slot.header}
                price={slot.odd.price}
                selected={selectedIds.has(slot.odd.id)}
                suspended={slot.odd.status !== 'open'}
                onClick={() => handleOddClick(makeSelection(match, featured.marketName, slot.odd!))}
              />
            ) : (
              <div
                key={idx}
                className="flex-1 rounded-md border border-[var(--wp-border)]/40 py-2 text-center text-xs text-[var(--wp-muted)]"
              >
                -
              </div>
            )
          )}
        </div>
      ) : (
        <div className="rounded-md border border-[var(--wp-border)]/50 bg-[var(--wp-surface-variant)]/40 px-2.5 py-2 text-center text-[11px] font-semibold text-[var(--wp-muted)]">
          {sw
            ? isLive
              ? 'Matokeo ya moja kwa moja · Odds hazijapakiwa'
              : isFinished
                ? 'Mechi imekamilika'
                : 'Odds hazijapakiwa'
            : isLive
              ? 'Live score · Odds unavailable'
              : isFinished
                ? 'Match finished'
                : 'Odds unavailable'}
        </div>
      )}
    </div>
  );
};

const CompactAsianTableRow: React.FC<{
  match: MatchRow;
  selections: Selection[];
  preferredMarket: string;
  onToggleSelection: (sel: Selection) => void;
  onOpenMarkets: (match: MatchRow) => void;
}> = ({ match, selections, preferredMarket, onToggleSelection, onOpenMarkets }) => {
  const { lang, quickBetEnabled, quickBetSingle } = useApp();
  const sw = lang === Lang.SW;
  const [localMarket, setLocalMarket] = useState<string | null>(null);
  const activeMarket = localMarket ?? preferredMarket;
  const isLive = MatchFilterHelper.isLive(match);
  const isFinished = MatchFilterHelper.isFinished(match);
  const showScore = isLive || isFinished;
  const featured = MarketViewHelper.pickFeaturedRow(match, activeMarket);
  const selectedIds = new Set(selections.map((s) => s.oddId));
  const { time } = TimeFormatter.kickoffDateAndTime(match.kickoff);
  const quickOptions = useMemo(() => quickMarketOptions(match), [match]);

  useEffect(() => {
    setLocalMarket(null);
  }, [preferredMarket, match.id]);

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b last:border-b-0 border-[var(--wp-border)] px-3 py-2 bg-[var(--wp-surface)] hover:bg-[var(--wp-surface-variant)]/50 transition">
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenMarkets(match)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenMarkets(match);
          }
        }}
        className="min-w-0 flex-1 flex cursor-pointer items-center gap-2.5 rounded-md p-1 -m-1 transition hover:bg-[var(--wp-surface-variant)]/40"
        title="Open all match markets"
      >
        <div className="flex w-20 shrink-0 flex-col gap-0.5 text-[11px] font-bold text-[var(--wp-muted)] tabular-nums">
          {isLive ? (
            <span className="inline-flex w-fit items-center gap-1 rounded bg-[#EF4444]/15 px-1.5 py-0.5 text-[10px] font-black text-[var(--wp-live)] leading-tight">
              {MatchTimeFormatter.formatCompactLiveTime(match)}
            </span>
          ) : isFinished ? (
            <span>{match.livePeriod || 'FT'}</span>
          ) : (
            <span>{time}</span>
          )}
          <span className="inline-flex items-center gap-1 truncate text-[10px] font-semibold text-[var(--wp-muted)]">
            <span aria-hidden="true">{getSportDisplay(match.league.sport.slug || match.league.sport.name).icon}</span>
            <span className="truncate">{getSportDisplay(match.league.sport.slug || match.league.sport.name).shortLabel}</span>
          </span>
        </div>
        <div className="min-w-0 flex-1 text-xs">
          <div className="flex items-center gap-1.5 font-bold truncate">
            <TeamBadge name={match.home.name} shortName={match.home.shortName} logoUrl={match.home.logoUrl} sportSlug={match.league.sport.slug} />
            <span className="truncate">{match.home.name}</span>
            {showScore && (
              <span className="ml-auto inline-flex min-w-[1.5rem] justify-center rounded bg-[#EAB308]/15 px-1.5 py-0.5 font-black text-[var(--wp-gold)] tabular-nums">
                {ScoreFormatter.side(match.homeScore, match.homeScoreText)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 font-bold truncate mt-0.5">
            <TeamBadge name={match.away.name} shortName={match.away.shortName} logoUrl={match.away.logoUrl} sportSlug={match.league.sport.slug} />
            <span className="truncate">{match.away.name}</span>
            {showScore && (
              <span className="ml-auto inline-flex min-w-[1.5rem] justify-center rounded bg-[#EAB308]/15 px-1.5 py-0.5 font-black text-[var(--wp-gold)] tabular-nums">
                {ScoreFormatter.side(match.awayScore, match.awayScoreText)}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:w-80 shrink-0">
        {featured.slots.length > 0 ? (
          <>
            {quickOptions.length > 1 && (
              <select
                aria-label={`Quick market ${match.home.name}`}
                value={activeMarket === 'all' ? quickOptions[0]?.code : activeMarket}
                onChange={(e) => setLocalMarket(e.target.value)}
                className="w-16 shrink-0 rounded border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-1 py-1 text-[10px] font-bold text-[var(--wp-text)]"
              >
                {quickOptions.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
            {featured.slots.map((slot, idx) =>
              slot.odd ? (
                <OddButton
                  key={slot.odd.id}
                  oddId={slot.odd.id}
                  label={slot.header}
                  price={slot.odd.price}
                  selected={selectedIds.has(slot.odd.id)}
                  suspended={slot.odd.status !== 'open'}
                  compact
                  onClick={() => {
                    const sel = makeSelection(match, featured.marketName, slot.odd!);
                    if (quickBetEnabled) quickBetSingle(sel);
                    else onToggleSelection(sel);
                  }}
                />
              ) : (
                <div key={idx} className="flex-1 text-center text-xs text-[var(--wp-muted)]">-</div>
              )
            )}
            <button
              type="button"
              onClick={() => onOpenMarkets(match)}
              className="px-2 py-1 rounded border border-[var(--wp-border)] text-[11px] font-bold text-[var(--wp-success)] tabular-nums"
            >
              +{MarketViewHelper.totalOddsCount(match)}
            </button>
          </>
        ) : (
          <div className="flex-1 text-right text-[11px] font-semibold text-[var(--wp-muted)]">
            {sw
              ? isLive
                ? 'Matokeo · Odds hazijapakiwa'
                : 'Odds hazijapakiwa'
              : isLive
                ? 'Live score · Odds unavailable'
                : 'Odds unavailable'}
          </div>
        )}
      </div>
    </div>
  );
};

export const LeagueGroupedMatchList: React.FC<{
  matches: MatchRow[];
  selections: Selection[];
  preferredMarket?: string;
  onToggleSelection: (sel: Selection) => void;
  onOpenMarkets: (match: MatchRow) => void;
  emptyText?: string;
  autoExpandAll?: boolean;
}> = ({
  matches,
  selections,
  preferredMarket = 'all',
  onToggleSelection,
  onOpenMarkets,
  emptyText,
  autoExpandAll = false,
}) => {
  const { lang, compactTableView, favoriteLeagueIds, toggleFavoriteLeague } = useApp();
  const sw = lang === Lang.SW;
  const resolvedEmptyText = emptyText ?? (sw ? 'Hakuna mechi zinazopatikana.' : 'No matches available.');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const raw = MatchFilterHelper.groupAndSortByLeague(matches);
    if (favoriteLeagueIds.length === 0) return raw;
    const favSet = new Set(favoriteLeagueIds);
    return [...raw].sort((a, b) => {
      const af = favSet.has(a.league.id) ? 0 : 1;
      const bf = favSet.has(b.league.id) ? 0 : 1;
      return af - bf;
    });
  }, [matches, favoriteLeagueIds]);

  const isGroupCollapsed = (leagueId: string, idx: number) => {
    if (leagueId in collapsed) return collapsed[leagueId];
    if (autoExpandAll || groups.length <= 6) return false;
    return idx >= 6;
  };

  const anyCollapsed = groups.some((g, idx) => isGroupCollapsed(g.league.id, idx));

  const toggleAllGroups = () => {
    const next: Record<string, boolean> = {};
    const targetCollapsed = !anyCollapsed;
    for (const g of groups) {
      next[g.league.id] = targetCollapsed;
    }
    setCollapsed(next);
  };

  if (matches.length === 0) {
    return <EmptyFeedState title={resolvedEmptyText} />;
  }

  return (
    <div className="space-y-3">
      {groups.length > 2 && (
        <div className="flex items-center justify-between px-0.5 text-[11px] font-bold text-[var(--wp-muted)]">
          <span>
            {sw ? `${groups.length} Ligi · ${matches.length} Mechi` : `${groups.length} Leagues · ${matches.length} Matches`}
          </span>
          <button
            type="button"
            onClick={toggleAllGroups}
            className="text-[var(--wp-success)] hover:underline"
          >
            {anyCollapsed ? (sw ? 'Fungua Zote' : 'Expand All') : (sw ? 'Kunja Zote' : 'Collapse All')}
          </button>
        </div>
      )}

      {groups.map(({ league, matches: list, liveCount }, idx) => {
        const isCollapsed = isGroupCollapsed(league.id, idx);
        const badge = resolveLeagueBadge(league.name, league.country);
        const isFavLeague = favoriteLeagueIds.includes(league.id);

        return (
          <div key={league.id} className="space-y-2">
            <div className="flex items-center gap-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2.5">
              <button
                type="button"
                onClick={() => toggleFavoriteLeague(league.id)}
                title="Pin League"
                className={`shrink-0 transition ${isFavLeague ? 'text-[#EAB308]' : 'text-[var(--wp-muted)] hover:text-[#EAB308]'}`}
              >
                <Star className="h-3.5 w-3.5" fill={isFavLeague ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                onClick={() => setCollapsed((p) => ({ ...p, [league.id]: !isCollapsed }))}
                className="flex min-w-0 flex-1 items-center justify-between text-left"
              >
                <div className="flex min-w-0 items-center gap-2 text-xs font-extrabold uppercase tracking-wide">
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--wp-card)] px-1.5 py-0.5 text-[10px] font-bold normal-case tracking-normal text-[var(--wp-text)]">
                    <span aria-hidden="true">{getSportDisplay(league.sport.slug || league.sport.name).icon}</span>
                    <span>{getSportDisplay(league.sport.slug || league.sport.name).label}</span>
                  </span>
                  <span
                    className="shrink-0 text-base leading-none"
                    title={league.country || badge.code}
                    aria-label={league.country || badge.code}
                  >
                    {badge.flag}
                  </span>
                  {league.country && (
                    <span className="hidden shrink-0 text-[var(--wp-muted)] sm:inline">{league.country} ·</span>
                  )}
                  <span className="truncate text-[var(--wp-primary)]">{league.name}</span>
                  {liveCount > 0 && (
                    <span className="wp-tabular shrink-0 rounded bg-[#EF4444]/15 px-1.5 py-0.5 text-[10px] font-black text-[#EF4444]">
                      {liveCount} LIVE
                    </span>
                  )}
                  <span className="wp-tabular shrink-0 text-[11px] font-semibold text-[var(--wp-muted)]">
                    {list.length}
                  </span>
                </div>
                {isCollapsed ? (
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--wp-muted)]" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-[var(--wp-muted)]" />
                )}
              </button>
            </div>
            {!isCollapsed &&
              (compactTableView ? (
                <div className="overflow-hidden rounded-xl border border-[var(--wp-border)]">
                  {list.map((m) => (
                    <CompactAsianTableRow
                      key={m.id}
                      match={m}
                      selections={selections}
                      preferredMarket={preferredMarket}
                      onToggleSelection={onToggleSelection}
                      onOpenMarkets={onOpenMarkets}
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {list.map((m) => (
                    <MatchCard
                      key={m.id}
                      match={m}
                      selections={selections}
                      preferredMarket={preferredMarket}
                      onToggleSelection={onToggleSelection}
                      onOpenMarkets={onOpenMarkets}
                    />
                  ))}
                </div>
              ))}
          </div>
        );
      })}
    </div>
  );
};

function marketPriority(code: string): number {
  const c = code.trim().toUpperCase();
  if (c === '1X2' || c === 'ML') return 1;
  if (c === 'DC') return 2;
  if (c.startsWith('O/U') || c === 'TOTAL') return 3;
  if (c === 'GG/NG') return 4;
  if (c === 'DNB') return 5;
  if (c === 'HANDICAP') return 6;
  if (c === 'CORNERS') return 7;
  if (c === 'CARDS') return 8;
  return 20;
}

type MarketCategory =
  | 'All'
  | 'Main'
  | 'Goals'
  | 'Double Chance'
  | 'Both Teams'
  | 'Handicap'
  | 'Half Time'
  | 'Corners & Cards'
  | 'Correct Score'
  | 'Specials';

const MARKET_CATEGORY_ORDER: MarketCategory[] = [
  'All',
  'Main',
  'Goals',
  'Double Chance',
  'Both Teams',
  'Handicap',
  'Half Time',
  'Corners & Cards',
  'Correct Score',
  'Specials',
];

function classifyMarketCategory(mk: Market): Exclude<MarketCategory, 'All'> {
  const c = mk.code.trim().toUpperCase();
  const n = mk.name.trim().toLowerCase();
  if (/\b(1st|first|2nd|second|ht|half[\s-]*time)\b/.test(n) || c.startsWith('HT')) return 'Half Time';
  if (c === 'CS' || n.includes('correct score') || n.includes('exact score')) return 'Correct Score';
  if (c === 'CORNERS' || c === 'CARDS' || /corner|card|booking|yellow|red card/.test(n)) return 'Corners & Cards';
  if (c === 'DC' || n.includes('double chance')) return 'Double Chance';
  if (c === 'GG/NG' || /both\s*teams|btts|gg\/ng/.test(n)) return 'Both Teams';
  if (c === 'HANDICAP' || c === 'AH' || c === 'EH' || /handicap|spread/.test(n)) return 'Handicap';
  if (c.startsWith('O/U') || c === 'TOTAL' || /over\/under|total\s*goals|goals\s*total|odd\/even|total\s*points/.test(n)) {
    return 'Goals';
  }
  if (c === '1X2' || c === 'ML' || c === 'DNB' || /match\s*winner|fulltime\s*result|moneyline|draw\s*no\s*bet|3way/.test(n)) {
    return 'Main';
  }
  return 'Specials';
}

const ProMarketOddButton: React.FC<{
  oddId: string;
  label: string;
  price: number;
  selected: boolean;
  suspended?: boolean;
  onClick: () => void;
}> = ({ oddId, label, price, selected, suspended = false, onClick }) => {
  const { oddsFormat, oddsDirections } = useApp();
  const dir = oddsDirections[oddId];
  const flashClass = dir === 'up' ? 'wp-odd-up' : dir === 'down' ? 'wp-odd-down' : '';
  const hasValidPrice = Number.isFinite(price) && price > 1.0;
  const isDisabled = suspended || !hasValidPrice;

  return (
    <button
      type="button"
      disabled={isDisabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition active:scale-[0.98] ${flashClass} ${
        isDisabled
          ? 'cursor-not-allowed border-[var(--wp-border)]/70 bg-[var(--wp-surface)]/40 opacity-50'
          : selected
            ? 'wp-odd-selected border-[#00D982] bg-gradient-to-r from-[#00D982] to-[#20F59A] text-[#04120B]'
            : 'border-[var(--wp-border)] bg-[var(--wp-card)] text-[var(--wp-text)] hover:border-[#00D982]/55 hover:bg-[var(--wp-secondary)]'
      }`}
    >
      <span
        className={`truncate text-xs font-semibold ${
          selected ? 'text-[#04120B]/90' : 'text-[var(--wp-muted)]'
        }`}
      >
        {label}
      </span>
      {suspended ? (
        <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--wp-muted)]" />
      ) : !hasValidPrice ? (
        <span className="shrink-0 text-xs font-bold text-[var(--wp-muted)]">-</span>
      ) : (
        <span
          className={`wp-tabular inline-flex shrink-0 items-center gap-0.5 font-mono text-xs font-black ${
            selected ? 'text-[#04120B]' : 'text-[var(--wp-primary)]'
          }`}
        >
          {OddsFormatter.format(price, oddsFormat)}
          {dir === 'up' && <span className={`text-[9px] ${selected ? 'text-[#04120B]' : 'text-[#00D982]'}`}>▲</span>}
          {dir === 'down' && <span className={`text-[9px] ${selected ? 'text-[#04120B]' : 'text-[#EF4444]'}`}>▼</span>}
        </span>
      )}
    </button>
  );
};

export const FullMarketsModal: React.FC<{
  match: MatchRow | null;
  selections: Selection[];
  onToggleSelection: (sel: Selection) => void;
  onEnableBetBuilder: () => void;
  onDismiss: () => void;
}> = ({ match, selections, onToggleSelection, onEnableBetBuilder, onDismiss }) => {
  const { navigate, favoriteTeamNames, toggleFavoriteTeam } = useApp();
  const [activeCategory, setActiveCategory] = useState<MarketCategory>('All');
  const [filterQuery, setFilterQuery] = useState('');
  const [collapsedMarkets, setCollapsedMarkets] = useState<Record<string, boolean>>({});
  const [remoteMarkets, setRemoteMarkets] = useState<Market[]>([]);
  const [loadingMarkets, setLoadingMarkets] = useState(false);

  useEffect(() => {
    setRemoteMarkets([]);
    setActiveCategory('All');
    setFilterQuery('');
    setCollapsedMarkets({});
  }, [match?.id]);

  useEffect(() => {
    if (!match || match.markets.length > 0 || !match.id.startsWith('sap-')) return;
    let active = true;
    setLoadingMarkets(true);
    RemoteFeedClient.fetchSportsApiProMatchOdds(match.id, match.league.sport.slug)
      .then((res) => {
        if (active && res.length > 0) setRemoteMarkets(res);
      })
      .finally(() => {
        if (active) setLoadingMarkets(false);
      });
    return () => {
      active = false;
    };
  }, [match]);

  useEffect(() => {
    if (!match) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [match, onDismiss]);

  const effectiveMarkets = useMemo(
    () => (match ? (match.markets.length > 0 ? match.markets : remoteMarkets) : []),
    [match, remoteMarkets]
  );

  const sortedMarkets = useMemo(
    () => [...effectiveMarkets].sort((a, b) => marketPriority(a.code) - marketPriority(b.code)),
    [effectiveMarkets]
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<MarketCategory, number>();
    counts.set('All', sortedMarkets.length);
    for (const mk of sortedMarkets) {
      const cat = classifyMarketCategory(mk);
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return counts;
  }, [sortedMarkets]);

  const availableCategories = useMemo(
    () => MARKET_CATEGORY_ORDER.filter((cat) => (categoryCounts.get(cat) ?? 0) > 0),
    [categoryCounts]
  );

  const filteredMarkets = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return sortedMarkets.filter((mk) => {
      if (activeCategory !== 'All' && classifyMarketCategory(mk) !== activeCategory) return false;
      if (!q) return true;
      return (
        mk.name.toLowerCase().includes(q) ||
        mk.code.toLowerCase().includes(q) ||
        mk.odds.some((o) => o.label.toLowerCase().includes(q))
      );
    });
  }, [sortedMarkets, activeCategory, filterQuery]);

  if (!match) return null;

  const isLive = MatchFilterHelper.isLive(match);
  const isFinished = MatchFilterHelper.isFinished(match);
  const showScore = isLive || isFinished;
  const selectedIds = new Set(selections.map((s) => s.oddId));
  const matchLegCount = selections.filter((s) => s.matchId === match.id).length;
  const combinedOdds = selections.reduce((acc, s) => acc * (Number.isFinite(s.price) && s.price > 0 ? s.price : 1), 1);
  const isFav = favoriteTeamNames.includes(match.home.name) || favoriteTeamNames.includes(match.away.name);
  const { date, time } = TimeFormatter.kickoffDateAndTime(match.kickoff);

  const anyExpanded = filteredMarkets.some((mk) => !collapsedMarkets[mk.id]);
  const toggleAllMarkets = () => {
    const next: Record<string, boolean> = {};
    for (const mk of filteredMarkets) {
      next[mk.id] = anyExpanded;
    }
    setCollapsedMarkets((prev) => ({ ...prev, ...next }));
  };

  const liveClock = isLive ? MatchTimeFormatter.formatLiveClockBadge(match) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${match.home.name} vs ${match.away.name} markets`}
        className="wp-modal-enter flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] shadow-2xl sm:max-h-[88vh] sm:rounded-2xl"
      >
        {/* Match Scoreboard Header */}
        <header className="shrink-0 border-b border-white/[0.08] bg-gradient-to-b from-[#142019] to-[#080D0B] px-4 pb-4 pt-3 text-white sm:px-5 sm:pt-4">
          {/* Mobile grab handle */}
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-white/20 sm:hidden" />

          {/* League & Controls Row */}
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex min-w-0 items-center gap-1.5 truncate">
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-bold text-white">
                <span aria-hidden="true">{getSportDisplay(match.league.sport.slug || match.league.sport.name).icon}</span>
                <span>{getSportDisplay(match.league.sport.slug || match.league.sport.name).label}</span>
              </span>
              <span className="truncate">
                <span className="font-semibold text-slate-300">
                  {match.league.country ? `${getCountryFlag(match.league.country)} ${match.league.country}` : ''}
                </span>
                {match.league.country && <span className="mx-1.5 text-slate-600">·</span>}
                <span className="font-medium text-slate-300">{match.league.name}</span>
                <span className="mx-1.5 text-slate-600">·</span>
                <span className="tabular-nums">{effectiveMarkets.length} markets</span>
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => toggleFavoriteTeam(match.home.name)}
                aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
                className={`flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 transition hover:bg-white/10 ${
                  isFav ? 'text-[#EAB308]' : 'text-slate-300'
                }`}
              >
                <Star className="h-4 w-4" fill={isFav ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Close match markets"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-200 transition hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 3-Column Scoreboard */}
          <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-5">
            {/* Home Team */}
            <div className="flex min-w-0 flex-col items-center gap-2 text-center sm:flex-row sm:justify-end sm:text-right">
              <span className="order-2 line-clamp-2 text-sm font-extrabold leading-tight text-white sm:order-1 sm:text-base">
                {match.home.name}
              </span>
              <div className="order-1 shrink-0 sm:order-2">
                <TeamBadge
                  name={match.home.name}
                  shortName={match.home.shortName}
                  logoUrl={match.home.logoUrl}
                  sportSlug={match.league.sport.slug}
                  accent="gold"
                  size="md"
                />
              </div>
            </div>

            {/* Center Score / Kickoff */}
            <div className="flex min-w-[92px] flex-col items-center justify-center rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-center">
              {showScore ? (
                <>
                  <div className="font-mono text-2xl font-black tracking-wider text-[#FDE047] tabular-nums sm:text-3xl">
                    {ScoreFormatter.line(match)}
                  </div>
                  <div className="mt-0.5 text-[11px] font-bold tabular-nums">
                    {isLive ? (
                      <span className="inline-flex items-center gap-1 text-rose-400">
                        <Radio className="h-3 w-3 shrink-0" />
                        <span>{liveClock && liveClock.toUpperCase() !== 'LIVE' ? liveClock : 'LIVE'}</span>
                      </span>
                    ) : (
                      <span className="text-slate-400">{match.livePeriod || 'FT'}</span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-extrabold uppercase tracking-widest text-slate-400">VS</div>
                  <div className="mt-0.5 text-xs font-bold text-[#FDE047] tabular-nums">{time}</div>
                  <div className="text-[10px] font-medium text-slate-400 tabular-nums">{date}</div>
                </>
              )}
            </div>

            {/* Away Team */}
            <div className="flex min-w-0 flex-col items-center gap-2 text-center sm:flex-row sm:justify-start sm:text-left">
              <div className="shrink-0">
                <TeamBadge
                  name={match.away.name}
                  shortName={match.away.shortName}
                  logoUrl={match.away.logoUrl}
                  sportSlug={match.league.sport.slug}
                  size="md"
                />
              </div>
              <span className="line-clamp-2 text-sm font-extrabold leading-tight text-white sm:text-base">
                {match.away.name}
              </span>
            </div>
          </div>

          {/* Basketball Quarter Scores */}
          {showScore &&
            match.league.sport.slug === 'basketball' &&
            match.quarterScores &&
            match.quarterScores.home.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-300 tabular-nums">
                {match.quarterScores.home.map((hp, qIdx) => (
                  <span key={qIdx}>
                    <span className="text-slate-500">{qIdx < 4 ? `Q${qIdx + 1}` : qIdx === 4 ? 'OT' : `OT${qIdx - 3}`}:</span>{' '}
                    {hp}-{match.quarterScores!.away[qIdx] ?? 0}
                  </span>
                ))}
              </div>
            )}

          {/* Match Timing & HT/FT Summary (Kickoff / 2H Start / FT End / HT Score) */}
          {(match.htHomeScore != null && match.htAwayScore != null) ||
          match.secondHalfStart ||
          match.ftEndedAt ? (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-slate-300 tabular-nums">
              <span className="rounded bg-white/10 px-2 py-0.5">KO {time}</span>
              {match.htHomeScore != null && match.htAwayScore != null && (
                <span className="rounded bg-[#EAB308]/20 px-2 py-0.5 text-[#FDE047]">
                  HT {match.htHomeScore}-{match.htAwayScore}
                </span>
              )}
              {match.secondHalfStart && (
                <span className="rounded bg-white/10 px-2 py-0.5">2H {match.secondHalfStart}</span>
              )}
              {match.ftEndedAt && (
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                  FT End {match.ftEndedAt}
                </span>
              )}
            </div>
          ) : null}

          {/* Goal Scorers Timeline */}
          {Array.isArray(match.goalEvents) && match.goalEvents.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
              {match.goalEvents.map((g) => (
                <span
                  key={g.id}
                  className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-slate-200 tabular-nums"
                >
                  <span aria-hidden="true">⚽</span>
                  {g.minute && <span className="font-bold text-[#FDE047]">{g.minute}</span>}
                  <span className="font-semibold">{g.playerName}</span>
                  <span className="text-[10px] text-slate-400">
                    ({g.team === 'home' ? match.home.shortName || 'H' : match.away.shortName || 'A'}
                    {g.type === 'penalty' ? ' · P' : g.type === 'own_goal' ? ' · OG' : ''})
                  </span>
                </span>
              ))}
            </div>
          )}
        </header>

        {/* Sticky Category Tabs + Search Toolbar */}
        {effectiveMarkets.length > 0 && (
          <div className="shrink-0 border-b border-[var(--wp-border)] bg-[var(--wp-surface)]">
            {/* Category Tabs */}
            <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--wp-border)]/70 px-3 pt-1.5 sm:px-4">
              {availableCategories.map((cat) => {
                const isActive = activeCategory === cat;
                const count = categoryCounts.get(cat) ?? 0;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`relative shrink-0 whitespace-nowrap px-3 py-2.5 text-xs font-bold transition ${
                      isActive
                        ? 'text-[var(--wp-success)]'
                        : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                    }`}
                  >
                    <span>{cat}</span>
                    <span className="ml-1 text-[10px] font-semibold opacity-70 tabular-nums">{count}</span>
                    {isActive && (
                      <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-t bg-[#16A34A]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Search + Controls */}
            <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--wp-muted)]" />
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Search market (e.g. 1X2, Over 2.5, Handicap, BTTS)…"
                  className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] pl-8 pr-8 text-xs font-medium text-[var(--wp-text)] placeholder:text-[var(--wp-muted)] focus:border-[var(--wp-primary)] focus:outline-none"
                />
                {filterQuery && (
                  <button
                    type="button"
                    onClick={() => setFilterQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {filteredMarkets.length > 1 && (
                <button
                  type="button"
                  onClick={toggleAllMarkets}
                  className="h-9 shrink-0 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-[11px] font-bold text-[var(--wp-muted)] transition hover:text-[var(--wp-text)]"
                >
                  {anyExpanded ? 'Collapse' : 'Expand'}
                </button>
              )}

              <button
                type="button"
                onClick={onEnableBetBuilder}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-[var(--wp-gold)]/45 bg-[var(--wp-gold)]/12 px-2.5 text-[11px] font-extrabold text-[var(--wp-gold-text)] transition hover:bg-[var(--wp-gold)]/20"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Builder{matchLegCount > 0 ? ` (${matchLegCount})` : ''}</span>
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Markets Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          {loadingMarkets && effectiveMarkets.length === 0 ? (
            <div className="space-y-3" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3.5 space-y-2.5"
                >
                  <div className="h-3.5 w-36 rounded wp-skeleton" />
                  <div className="grid grid-cols-3 gap-2">
                    <div className="h-11 rounded-lg wp-skeleton" />
                    <div className="h-11 rounded-lg wp-skeleton" />
                    <div className="h-11 rounded-lg wp-skeleton" />
                  </div>
                </div>
              ))}
            </div>
          ) : effectiveMarkets.length === 0 ? (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-5 py-12 text-center space-y-2">
              <div className="text-sm font-extrabold text-[var(--wp-text)]">No markets available</div>
              <p className="text-xs text-[var(--wp-muted)]">
                Betting options are currently unavailable for this fixture. Check back closer to kickoff or during live play.
              </p>
            </div>
          ) : filteredMarkets.length === 0 ? (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-5 py-10 text-center space-y-3">
              <p className="text-xs font-semibold text-[var(--wp-muted)]">
                No markets match &ldquo;{filterQuery}&rdquo; in {activeCategory}.
              </p>
              <button
                type="button"
                onClick={() => {
                  setFilterQuery('');
                  setActiveCategory('All');
                }}
                className="wp-btn-primary rounded-lg px-4 py-2 text-xs"
              >
                Show All Markets
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredMarkets.map((mk) => {
                const isCollapsed = Boolean(collapsedMarkets[mk.id]);
                const gridCols =
                  mk.odds.length === 1
                    ? 'grid-cols-1'
                    : mk.odds.length === 2
                      ? 'grid-cols-2'
                      : mk.odds.length === 3
                        ? 'grid-cols-3'
                        : 'grid-cols-2 sm:grid-cols-3';
                const selectedInMarket = mk.odds.filter((o) => selectedIds.has(o.id)).length;

                return (
                  <section
                    key={mk.id}
                    className="overflow-hidden rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedMarkets((prev) => ({
                          ...prev,
                          [mk.id]: !isCollapsed,
                        }))
                      }
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-[var(--wp-surface-variant)]/50"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-xs font-extrabold text-[var(--wp-text)] sm:text-[13px]">
                          {mk.name}
                        </span>
                        {selectedInMarket > 0 && (
                          <span className="shrink-0 text-[11px] font-bold text-[#22C55E] tabular-nums">
                            {selectedInMarket} selected
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[var(--wp-muted)]">
                        <span className="text-[11px] font-medium tabular-nums">{mk.odds.length}</span>
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </div>
                    </button>

                    {!isCollapsed && (
                      <div className={`grid gap-2 border-t border-[var(--wp-border)]/70 p-3 ${gridCols}`}>
                        {mk.odds.map((o) => (
                          <ProMarketOddButton
                            key={o.id}
                            oddId={o.id}
                            label={o.label}
                            price={o.price}
                            selected={selectedIds.has(o.id)}
                            suspended={o.status !== 'open'}
                            onClick={() => onToggleSelection(makeSelection(match, mk.name, o))}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Betslip Action Bar */}
        {selections.length > 0 && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.08] bg-[#080D0B] px-4 py-3 text-white sm:px-5">
            <div className="wp-tabular min-w-0 text-xs">
              <div className="font-extrabold">
                {selections.length} {selections.length === 1 ? 'selection' : 'selections'} in betslip
                {matchLegCount > 0 && (
                  <span className="ml-1.5 font-semibold text-[#20F59A]">
                    ({matchLegCount} from this match)
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#9BAAA1]">
                Total odds: <span className="font-mono font-bold text-[#00D982]">{combinedOdds.toFixed(2)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onDismiss();
                navigate('betslip');
              }}
              className="wp-btn-primary shrink-0 px-4 py-2.5 text-xs"
            >
              Open Betslip
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
