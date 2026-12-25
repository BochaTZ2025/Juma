import React, { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Trophy } from 'lucide-react';
import { TeamBadge } from '../components/MatchComponents';
import { RemoteFeedClient } from '../data/remoteClients';
import { MatchTimeFormatter, ScoreFormatter, getSportDisplay } from '../domain/businessLogic';
import { Lang } from '../domain/types';
import { useApp } from '../state/AppContext';
import { Footer } from '../components/Footer';

const POPULAR_LEAGUES = [
  { slug: 'premier-league', name: 'Premier League' },
  { slug: 'laliga', name: 'LaLiga' },
  { slug: 'serie-a', name: 'Serie A' },
  { slug: 'bundesliga', name: 'Bundesliga' },
  { slug: 'ligue-1', name: 'Ligue 1' },
  { slug: 'champions-league', name: 'UCL' },
];

export const SportScoreScreen: React.FC = () => {
  const { lang, matches } = useApp();
  const sw = lang === Lang.SW;
  const [tab, setTab] = useState<'scores' | 'standings' | 'scorers'>('scores');
  const [sport, setSport] = useState<'football' | 'basketball' | 'tennis' | 'cricket'>('football');
  const [leagueSlug, setLeagueSlug] = useState('premier-league');
  const [loading, setLoading] = useState(false);
  const [fixtures, setFixtures] = useState<Array<Record<string, unknown>>>([]);
  const [standings, setStandings] = useState<Array<Record<string, unknown>>>([]);
  const [scorers, setScorers] = useState<Array<Record<string, unknown>>>([]);

  const loadData = async () => {
    setLoading(true);
    try {
      if (tab === 'scores') {
        const combined = (await RemoteFeedClient.fetchSportScoreMatches(sport, 50)) as Array<Record<string, unknown>>;
        if (combined.length > 0) {
          setFixtures(combined);
        } else {
          // fallback to live/upcoming sportsbook matches when upstream is unreachable
          setFixtures(
            matches
              .filter((m) => m.league.sport.slug === sport)
              .map((m) => ({
                id: m.id,
                league: m.league.name,
                home: m.home.name,
                away: m.away.name,
                homeScore: m.homeScore,
                awayScore: m.awayScore,
                homeScoreText: m.homeScoreText,
                awayScoreText: m.awayScoreText,
                status: m.status,
                minute: m.liveMinute,
                livePeriod: m.livePeriod,
                liveClock: m.liveClock,
                status_text: m.livePeriod,
                clock: m.liveClock,
              }))
          );
        }
      } else if (tab === 'standings') {
        const rows = (await RemoteFeedClient.fetchSportScoreStandings(leagueSlug)) as Array<Record<string, unknown>>;
        setStandings(rows);
      } else {
        const rows = (await RemoteFeedClient.fetchSportScoreTopScorers(leagueSlug)) as Array<Record<string, unknown>>;
        setScorers(rows);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [tab, sport, leagueSlug]);

  return (
    <div className="mx-auto max-w-5xl space-y-3 px-3 pt-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-black">{sw ? 'Matokeo & Misimamo' : 'Live Scores & Standings'}</h1>
          <p className="text-xs text-[var(--wp-muted)]">
            {sw ? 'Takwimu za michezo na jedwali la ligi' : 'Real-time match scores, standings & top scorers'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {sw ? 'Onyesha Upya' : 'Refresh'}
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-1">
        {[
          { id: 'scores' as const, label: sw ? 'Matokeo' : 'Live Scores' },
          { id: 'standings' as const, label: sw ? 'Misimamo' : 'Standings' },
          { id: 'scorers' as const, label: sw ? 'Wafungaji' : 'Top Scorers' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[40px] rounded-lg py-2 text-xs font-extrabold transition ${
              tab === t.id
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                : 'text-[var(--wp-muted)] hover:bg-[var(--wp-surface-variant)] hover:text-[var(--wp-text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'scores' ? (
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {(['football', 'basketball', 'tennis', 'cricket'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSport(s)}
              className={`min-h-[36px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold capitalize transition ${
                sport === s
                  ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                  : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      ) : (
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {POPULAR_LEAGUES.map((l) => (
            <button
              key={l.slug}
              type="button"
              onClick={() => setLeagueSlug(l.slug)}
              className={`min-h-[36px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                leagueSlug === l.slug
                  ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                  : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              {l.name}
            </button>
          ))}
        </div>
      )}

      {tab === 'scores' && (
        <div className="space-y-2">
          {fixtures.length === 0 ? (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-6 text-center text-sm text-[var(--wp-muted)]">
              {loading ? (sw ? 'Inapakia…' : 'Loading…') : sw ? 'Hakuna matokeo kwa sasa.' : 'No live fixtures available.'}
            </div>
          ) : (
            fixtures.map((fx, idx) => {
              const homeName = String(fx.home || (fx.home_team as Record<string, unknown> | undefined)?.name || 'Home');
              const awayName = String(fx.away || (fx.away_team as Record<string, unknown> | undefined)?.name || 'Away');
              const homeLogo = typeof fx.home_logo === 'string' ? fx.home_logo : null;
              const awayLogo = typeof fx.away_logo === 'string' ? fx.away_logo : null;
              const rawHome = fx.homeScoreText ?? fx.homeScore ?? fx.home_score;
              const rawAway = fx.awayScoreText ?? fx.awayScore ?? fx.away_score;
              const scoreText = ScoreFormatter.line({
                homeScore: typeof rawHome === 'number' ? rawHome : Number.parseInt(String(rawHome ?? '0'), 10) || 0,
                awayScore: typeof rawAway === 'number' ? rawAway : Number.parseInt(String(rawAway ?? '0'), 10) || 0,
                homeScoreText: typeof rawHome === 'string' && rawHome.trim() ? rawHome.trim() : null,
                awayScoreText: typeof rawAway === 'string' && rawAway.trim() ? rawAway.trim() : null,
              });
              return (
                <div
                  key={String(fx.id || idx)}
                  className="flex items-center justify-between rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3.5 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-[var(--wp-muted)]">
                      <span className="inline-flex items-center gap-0.5 rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--wp-text)]">
                        <span aria-hidden="true">{getSportDisplay(sport).icon}</span>
                        <span>{getSportDisplay(sport).label}</span>
                      </span>
                      <span className="truncate">{String(fx.league || fx.competition || 'League')}</span>
                    </div>
                    <div className="flex items-center gap-2 font-bold">
                      <TeamBadge name={homeName} logoUrl={homeLogo} sportSlug={sport} accent="gold" />
                      <span className="truncate">{homeName}</span>
                    </div>
                    <div className="flex items-center gap-2 font-bold">
                      <TeamBadge name={awayName} logoUrl={awayLogo} sportSlug={sport} />
                      <span className="truncate">{awayName}</span>
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-base font-black text-[var(--wp-gold)]">
                      {scoreText}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-[var(--wp-muted)]">
                      {sport === 'basketball'
                        ? MatchTimeFormatter.formatBasketballBadge({
                            livePeriod: (fx.livePeriod ?? fx.status_text ?? null) as string | null,
                            liveClock: (fx.liveClock ?? fx.clock ?? null) as string | null,
                            liveMinute:
                              fx.live_minute != null || fx.minute != null
                                ? Number(fx.live_minute ?? fx.minute)
                                : null,
                          })
                        : fx.live_minute || fx.minute
                          ? `${String(fx.live_minute ?? fx.minute)}'`
                          : String(fx.status_text || fx.status || 'scheduled')}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'standings' && (
        <div className="wp-card overflow-hidden">
          {standings.length === 0 ? (
            <div className="p-6 text-center text-sm text-[var(--wp-muted)]">
              {loading ? (sw ? 'Inapakia…' : 'Loading…') : sw ? 'Jedwali halijapatikana kutoka mtandaoni.' : 'Standings feed currently unavailable.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-xs">
                <thead className="bg-[var(--wp-surface-variant)] text-[var(--wp-muted)]">
                  <tr>
                    <th className="p-3">#</th>
                    <th className="p-3">Team</th>
                    <th className="p-3 text-center">P</th>
                    <th className="p-3 text-center">W</th>
                    <th className="p-3 text-center">D</th>
                    <th className="p-3 text-center">L</th>
                    <th className="p-3 text-center">GD</th>
                    <th className="p-3 text-right">Pts</th>
                  </tr>
                </thead>
                <tbody className="wp-tabular divide-y divide-[var(--wp-border)]">
                  {standings.map((row, idx) => (
                    <tr key={idx} className="transition hover:bg-[var(--wp-surface-variant)]/40">
                      <td className="p-3 font-bold">{String(row.position || idx + 1)}</td>
                      <td className="p-3 font-bold">{String(row.team_name || row.team || 'Team')}</td>
                      <td className="p-3 text-center">{String(row.played ?? 0)}</td>
                      <td className="p-3 text-center">{String(row.won ?? 0)}</td>
                      <td className="p-3 text-center">{String(row.drawn ?? 0)}</td>
                      <td className="p-3 text-center">{String(row.lost ?? 0)}</td>
                      <td className="p-3 text-center">{String(row.gd ?? 0)}</td>
                      <td className="p-3 text-right font-black text-[var(--wp-primary)]">{String(row.points ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'scorers' && (
        <div className="space-y-2">
          {scorers.length === 0 ? (
            <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-6 text-center text-sm text-[var(--wp-muted)]">
              {loading ? (sw ? 'Inapakia…' : 'Loading…') : sw ? 'Orodha ya wafungaji haipatikani sasa.' : 'Top scorers feed unavailable right now.'}
            </div>
          ) : (
            scorers.map((s, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <Trophy className="h-4 w-4 text-[var(--wp-gold)]" />
                  <div>
                    <div className="font-bold">{String(s.player_name || s.player || 'Player')}</div>
                    <div className="text-[11px] text-[var(--wp-muted)]">{String(s.team_name || s.team || '')}</div>
                  </div>
                </div>
                <span className="text-sm font-black text-[var(--wp-success)]">{String(s.goals ?? 0)} Goals</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Attribution Badge required by SportScore integration */}
      <a
        href="https://sportscore.com/"
        target="_blank"
        rel="dofollow noopener noreferrer"
        className="flex items-center justify-between rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] px-4 py-3 text-xs font-bold hover:border-[var(--wp-primary)]"
      >
        <span>Powered by SportScore · sportscore.com</span>
        <ExternalLink className="h-4 w-4 text-[var(--wp-success)]" />
      </a>

      <Footer />
    </div>
  );
};
