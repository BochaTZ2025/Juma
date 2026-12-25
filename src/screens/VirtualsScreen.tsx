import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Play, Trash2, Trophy, X } from 'lucide-react';
import { localEngine } from '../data/localEngine';
import { MoneyFormatter } from '../domain/businessLogic';
import type { VirtualFixture, VirtualStandingRow } from '../domain/types';
import { useApp } from '../state/AppContext';
import { Footer } from '../components/Footer';

interface VirtualLeagueDef {
  id: string;
  name: string;
  flag: string;
  teams: Array<{ name: string; strength: number }>;
}

const VIRTUAL_LEAGUES: VirtualLeagueDef[] = [
  {
    id: 'epl',
    name: 'Premier League',
    flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
    teams: [
      { name: 'Man City', strength: 92 },
      { name: 'Arsenal', strength: 90 },
      { name: 'Liverpool', strength: 89 },
      { name: 'Chelsea', strength: 84 },
      { name: 'Aston Villa', strength: 81 },
      { name: 'Tottenham', strength: 80 },
      { name: 'Newcastle', strength: 79 },
      { name: 'Man United', strength: 78 },
    ],
  },
  {
    id: 'laliga',
    name: 'LaLiga',
    flag: '🇪🇸',
    teams: [
      { name: 'Real Madrid', strength: 92 },
      { name: 'Barcelona', strength: 90 },
      { name: 'Atletico Madrid', strength: 85 },
      { name: 'Athletic Club', strength: 80 },
      { name: 'Real Sociedad', strength: 78 },
      { name: 'Villarreal', strength: 77 },
      { name: 'Real Betis', strength: 76 },
      { name: 'Sevilla', strength: 74 },
    ],
  },
  {
    id: 'seriea',
    name: 'Serie A',
    flag: '🇮🇹',
    teams: [
      { name: 'Inter Milan', strength: 90 },
      { name: 'Juventus', strength: 85 },
      { name: 'AC Milan', strength: 84 },
      { name: 'Napoli', strength: 83 },
      { name: 'Atalanta', strength: 82 },
      { name: 'AS Roma', strength: 79 },
      { name: 'Lazio', strength: 78 },
      { name: 'Fiorentina', strength: 76 },
    ],
  },
  {
    id: 'bundesliga',
    name: 'Bundesliga',
    flag: '🇩🇪',
    teams: [
      { name: 'Bayern Munich', strength: 91 },
      { name: 'Leverkusen', strength: 88 },
      { name: 'Dortmund', strength: 84 },
      { name: 'RB Leipzig', strength: 83 },
      { name: 'Stuttgart', strength: 79 },
      { name: 'Frankfurt', strength: 78 },
      { name: 'Freiburg', strength: 75 },
      { name: 'Wolfsburg', strength: 73 },
    ],
  },
  {
    id: 'ligue1',
    name: 'Ligue 1',
    flag: '🇫🇷',
    teams: [
      { name: 'PSG', strength: 91 },
      { name: 'Monaco', strength: 82 },
      { name: 'Marseille', strength: 81 },
      { name: 'Lille', strength: 80 },
      { name: 'Lyon', strength: 78 },
      { name: 'Lens', strength: 77 },
      { name: 'Nice', strength: 76 },
      { name: 'Rennes', strength: 74 },
    ],
  },
  {
    id: 'ucl',
    name: 'Champions League',
    flag: '🏆',
    teams: [
      { name: 'Real Madrid', strength: 93 },
      { name: 'Man City', strength: 92 },
      { name: 'Bayern Munich', strength: 90 },
      { name: 'PSG', strength: 89 },
      { name: 'Inter Milan', strength: 88 },
      { name: 'Barcelona', strength: 88 },
      { name: 'Arsenal', strength: 87 },
      { name: 'Dortmund', strength: 84 },
    ],
  },
  {
    id: 'eredivisie',
    name: 'Eredivisie',
    flag: '🇳🇱',
    teams: [
      { name: 'PSV', strength: 85 },
      { name: 'Feyenoord', strength: 83 },
      { name: 'Ajax', strength: 81 },
      { name: 'AZ Alkmaar', strength: 77 },
      { name: 'FC Twente', strength: 76 },
      { name: 'Utrecht', strength: 72 },
      { name: 'Heerenveen', strength: 70 },
      { name: 'Groningen', strength: 68 },
    ],
  },
  {
    id: 'africa',
    name: 'Africa Super League',
    flag: '🌍',
    teams: [
      { name: 'Al Ahly', strength: 86 },
      { name: 'Mamelodi Sundowns', strength: 85 },
      { name: 'Simba SC', strength: 81 },
      { name: 'Young Africans', strength: 81 },
      { name: 'Esperance', strength: 80 },
      { name: 'Wydad AC', strength: 79 },
      { name: 'Azam FC', strength: 76 },
      { name: 'TP Mazembe', strength: 76 },
    ],
  },
];

// Deterministic timing cycle: 5 minutes (300s) betting window + 90s live play + 15s results
const BETTING_DURATION_SEC = 300;
const PLAY_DURATION_SEC = 90;
const RESULTS_DURATION_SEC = 15;
const CYCLE_TOTAL_SEC = BETTING_DURATION_SEC + PLAY_DURATION_SEC + RESULTS_DURATION_SEC;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clampOdd(n: number, min = 1.08, max = 16): number {
  return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
}

function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function getCurrentCycle(nowMs = Date.now()): {
  roundIndex: number;
  season: number;
  matchday: number;
  phase: 'betting' | 'playing' | 'results';
  secondsLeft: number;
  playElapsedSec: number;
} {
  const nowSec = Math.floor(nowMs / 1000);
  const roundIndex = Math.floor(nowSec / CYCLE_TOTAL_SEC);
  const pos = nowSec % CYCLE_TOTAL_SEC;
  const season = Math.floor((roundIndex % 700) / 7) + 1;
  const matchday = (roundIndex % 7) + 1;

  if (pos < BETTING_DURATION_SEC) {
    return {
      roundIndex,
      season,
      matchday,
      phase: 'betting',
      secondsLeft: BETTING_DURATION_SEC - pos,
      playElapsedSec: 0,
    };
  }
  if (pos < BETTING_DURATION_SEC + PLAY_DURATION_SEC) {
    const playElapsedSec = pos - BETTING_DURATION_SEC;
    return {
      roundIndex,
      season,
      matchday,
      phase: 'playing',
      secondsLeft: PLAY_DURATION_SEC - playElapsedSec,
      playElapsedSec: Math.min(90, playElapsedSec + 1),
    };
  }
  return {
    roundIndex,
    season,
    matchday,
    phase: 'results',
    secondsLeft: CYCLE_TOTAL_SEC - pos,
    playElapsedSec: 90,
  };
}

function simulateGoalTimeline(fixtureId: string, homeStrength: number, awayStrength: number) {
  const rng = seededRand(hashStr(`sim:${fixtureId}`));
  const lambdaH = Math.max(0.55, 1.35 + (homeStrength - awayStrength) / 30);
  const lambdaA = Math.max(0.45, 1.15 - (homeStrength - awayStrength) / 34);
  const events: Array<{ minute: number; team: 'home' | 'away'; score: string }> = [];

  for (let m = 1; m <= 90; m++) {
    const rollH = rng();
    const rollA = rng();
    if (rollH < lambdaH / 90) {
      events.push({ minute: m, team: 'home', score: '' });
    } else if (rollA < lambdaA / 90) {
      events.push({ minute: m, team: 'away', score: '' });
    }
  }
  let hg = 0;
  let ag = 0;
  for (const ev of events) {
    if (ev.team === 'home') hg++;
    else ag++;
    ev.score = `${hg}-${ag}`;
  }
  return events;
}

function buildFixturesForRound(roundIndex: number, matchday: number): VirtualFixture[] {
  const all: VirtualFixture[] = [];
  for (const lg of VIRTUAL_LEAGUES) {
    const rotated = [...lg.teams];
    const shift = (matchday - 1) % rotated.length;
    for (let r = 0; r < shift; r++) rotated.push(rotated.shift()!);

    for (let i = 0; i < 4; i++) {
      const h = rotated[i];
      const a = rotated[7 - i];
      const id = `vf-${lg.id}-r${roundIndex}-${i}`;
      const rng = seededRand(hashStr(id));
      const noise = (rng() - 0.5) * 0.14;
      const diff = (h.strength - a.strength) / 22;

      const oddHome = clampOdd(2.15 - diff * 0.72 + noise, 1.28, 5.2);
      const oddDraw = clampOdd(3.25 + Math.abs(diff) * 0.35 + noise, 2.85, 4.6);
      const oddAway = clampOdd(2.95 + diff * 0.85 - noise, 1.32, 6.2);

      // Derive consistent double chance & DNB odds
      const invH = 1 / oddHome;
      const invD = 1 / oddDraw;
      const invA = 1 / oddAway;
      const odd1X = clampOdd(0.93 / (invH + invD), 1.08, 2.6);
      const odd12 = clampOdd(0.93 / (invH + invA), 1.12, 1.65);
      const oddX2 = clampOdd(0.93 / (invD + invA), 1.12, 3.1);
      const oddDnb1 = clampOdd(0.94 * (1 + invA / invH), 1.1, 4.5);
      const oddDnb2 = clampOdd(0.94 * (1 + invH / invA), 1.12, 5.2);

      const totalBoost = (h.strength + a.strength - 155) / 140;
      const oddOver25 = clampOdd(1.86 - totalBoost * 0.25 + noise * 0.5, 1.48, 2.35);
      const oddUnder25 = clampOdd(1.94 + totalBoost * 0.25 - noise * 0.5, 1.55, 2.55);
      const oddOver15 = clampOdd(1.26 - totalBoost * 0.08, 1.12, 1.55);
      const oddUnder15 = clampOdd(3.55 + totalBoost * 0.35, 2.45, 4.8);
      const oddOver35 = clampOdd(3.05 - totalBoost * 0.45, 2.05, 4.4);
      const oddUnder35 = clampOdd(1.36 + totalBoost * 0.12, 1.16, 1.72);

      const oddBttsYes = clampOdd(1.78 - totalBoost * 0.18 + noise * 0.4, 1.48, 2.25);
      const oddBttsNo = clampOdd(2.02 + totalBoost * 0.18 - noise * 0.4, 1.62, 2.55);

      const homeFav = diff >= 0;
      const correctScores: Record<string, number> = {
        '1-0': clampOdd(homeFav ? 6.8 : 9.4, 5.2, 15),
        '2-0': clampOdd(homeFav ? 7.6 : 12.5, 5.8, 18),
        '2-1': clampOdd(homeFav ? 8.2 : 10.6, 6.2, 16),
        '0-0': clampOdd(9.5 + Math.abs(diff) * 1.4, 6.5, 16),
        '1-1': clampOdd(6.4 + Math.abs(diff) * 0.5, 5.2, 10),
        '0-1': clampOdd(homeFav ? 9.8 : 6.9, 5.2, 16),
        '1-2': clampOdd(homeFav ? 11.4 : 8.1, 6.0, 18),
        '2-2': clampOdd(13.5, 9.0, 22),
        '3-1': clampOdd(homeFav ? 12.8 : 18.0, 8.5, 26),
      };

      const events = simulateGoalTimeline(id, h.strength, a.strength);

      all.push({
        id,
        leagueId: lg.id,
        leagueName: lg.name,
        home: h.name,
        away: a.name,
        homeStrength: h.strength,
        awayStrength: a.strength,
        oddHome,
        oddDraw,
        oddAway,
        oddOver25,
        oddBttsYes,
        odd1X,
        odd12,
        oddX2,
        oddOver15,
        oddUnder15,
        oddUnder25,
        oddOver35,
        oddUnder35,
        oddBttsNo,
        oddDnb1,
        oddDnb2,
        oddOdd: 1.92,
        oddEven: 1.88,
        correctScores,
        homeGoals: 0,
        awayGoals: 0,
        settled: false,
        events,
      });
    }
  }
  return all;
}

function getScoreAtMinute(fx: VirtualFixture, minute: number): { home: number; away: number } {
  let home = 0;
  let away = 0;
  for (const ev of fx.events || []) {
    if (ev.minute <= minute) {
      if (ev.team === 'home') home++;
      else away++;
    }
  }
  return { home, away };
}

interface SelectedVirtualLeg {
  fixtureId: string;
  leagueName: string;
  matchLabel: string;
  marketName: string;
  pickLabel: string;
  odds: number;
}

export const VirtualsScreen: React.FC = () => {
  const { session, virtualBets, navigate, refreshAll, showToast } = useApp();
  const [cycle, setCycle] = useState(() => getCurrentCycle());
  const [selectedLeagueId, setSelectedLeagueId] = useState<string>('epl');
  const [expandedFixtureId, setExpandedFixtureId] = useState<string | null>(null);
  const [slipExpanded, setSlipExpanded] = useState<boolean>(true);
  const [pickedLegs, setPickedLegs] = useState<SelectedVirtualLeg[]>([]);
  const [stakeText, setStakeText] = useState('1000');
  const settledRoundRef = useRef<number>(-1);

  const [standingsByLeague, setStandingsByLeague] = useState<Record<string, VirtualStandingRow[]>>(() => {
    const map: Record<string, VirtualStandingRow[]> = {};
    for (const lg of VIRTUAL_LEAGUES) {
      map[lg.id] = lg.teams.map((t) => ({
        team: t.name,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        gf: 0,
        ga: 0,
        points: 0,
      }));
    }
    return map;
  });

  // Build deterministic fixtures for the active round
  const baseFixtures = useMemo(
    () => buildFixturesForRound(cycle.roundIndex, cycle.matchday),
    [cycle.roundIndex, cycle.matchday]
  );

  // Compute live scores at the current minute of the 90-second match
  const activeFixtures = useMemo(() => {
    if (cycle.phase === 'betting') {
      return baseFixtures.map((fx) => ({ ...fx, homeGoals: 0, awayGoals: 0, settled: false }));
    }
    const min = cycle.phase === 'results' ? 90 : cycle.playElapsedSec;
    return baseFixtures.map((fx) => {
      const sc = getScoreAtMinute(fx, min);
      return {
        ...fx,
        homeGoals: sc.home,
        awayGoals: sc.away,
        settled: cycle.phase === 'results',
      };
    });
  }, [baseFixtures, cycle.phase, cycle.playElapsedSec]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCycle(getCurrentCycle());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Clear stale selections when round locks into live play
  useEffect(() => {
    if (cycle.phase !== 'betting' && pickedLegs.length > 0) {
      setPickedLegs([]);
    }
  }, [cycle.phase, pickedLegs.length]);

  // Settle bets & update standings once when results phase starts for a round
  useEffect(() => {
    if (cycle.phase !== 'results') return;
    if (settledRoundRef.current === cycle.roundIndex) return;
    settledRoundRef.current = cycle.roundIndex;

    const finalized = baseFixtures.map((fx) => {
      const sc = getScoreAtMinute(fx, 90);
      return { ...fx, homeGoals: sc.home, awayGoals: sc.away, settled: true };
    });

    localEngine.settleVirtualFixtures(cycle.season, cycle.matchday, finalized);
    setStandingsByLeague((prev) => {
      const next: Record<string, VirtualStandingRow[]> = {};
      for (const lg of VIRTUAL_LEAGUES) {
        const rows = (prev[lg.id] || []).map((r) => ({ ...r }));
        const byTeam = new Map(rows.map((r) => [r.team, r]));
        const leagueFx = finalized.filter((f) => f.leagueId === lg.id);
        for (const fx of leagueFx) {
          const hr = byTeam.get(fx.home);
          const ar = byTeam.get(fx.away);
          if (!hr || !ar) continue;
          hr.played++;
          ar.played++;
          hr.gf += fx.homeGoals;
          hr.ga += fx.awayGoals;
          ar.gf += fx.awayGoals;
          ar.ga += fx.homeGoals;
          if (fx.homeGoals > fx.awayGoals) {
            hr.won++;
            hr.points += 3;
            ar.lost++;
          } else if (fx.awayGoals > fx.homeGoals) {
            ar.won++;
            ar.points += 3;
            hr.lost++;
          } else {
            hr.drawn++;
            ar.drawn++;
            hr.points += 1;
            ar.points += 1;
          }
        }
        next[lg.id] = Array.from(byTeam.values()).sort(
          (a, b) => b.points - a.points || b.gf - b.ga - (a.gf - a.ga)
        );
      }
      return next;
    });
    refreshAll();
  }, [cycle.phase, cycle.roundIndex, cycle.season, cycle.matchday, baseFixtures, refreshAll]);

  const toggleVirtualPick = (
    fx: VirtualFixture,
    marketName: string,
    pickLabel: string,
    odds: number
  ) => {
    if (cycle.phase !== 'betting') {
      showToast('Betting is closed while matches are playing. Wait for the next round.');
      return;
    }
    setPickedLegs((prev) => {
      const existing = prev.find((l) => l.fixtureId === fx.id);
      if (existing && existing.pickLabel === pickLabel && existing.marketName === marketName) {
        return prev.filter((l) => l.fixtureId !== fx.id);
      }
      const nextLeg: SelectedVirtualLeg = {
        fixtureId: fx.id,
        leagueName: fx.leagueName || 'Virtual League',
        matchLabel: `${fx.home} vs ${fx.away}`,
        marketName,
        pickLabel,
        odds,
      };
      if (existing) {
        // Replace previous selection on this same match for smooth editing
        return prev.map((l) => (l.fixtureId === fx.id ? nextLeg : l));
      }
      if (prev.length >= 15) {
        showToast('Maximum 15 matches combined per virtual accumulator');
        return prev;
      }
      return [...prev, nextLeg];
    });
  };

  const combinedOdds = useMemo(
    () =>
      pickedLegs.length === 0
        ? 0
        : Math.round(pickedLegs.reduce((prod, l) => prod * l.odds, 1) * 100) / 100,
    [pickedLegs]
  );

  const stakeNum = Math.max(0, Number(stakeText) || 0);
  const potentialPayout = Math.round(stakeNum * combinedOdds * 100) / 100;

  const placeVirtualComboBet = () => {
    if (!session) {
      navigate('auth?mode=login');
      return;
    }
    if (pickedLegs.length === 0 || cycle.phase !== 'betting') return;
    try {
      const placed = localEngine.placeVirtualAccumulatorBet(
        cycle.season,
        cycle.matchday,
        pickedLegs,
        stakeNum
      );
      refreshAll();
      showToast(
        pickedLegs.length === 1
          ? `Virtual Bet placed: ${pickedLegs[0].pickLabel} @${placed.odds.toFixed(2)}`
          : `Virtual Multi (${pickedLegs.length} matches) placed @${placed.odds.toFixed(2)}!`
      );
      setPickedLegs([]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to place virtual bet');
    }
  };

  const visibleFixtures = useMemo(
    () =>
      selectedLeagueId === 'all'
        ? activeFixtures
        : activeFixtures.filter((f) => f.leagueId === selectedLeagueId),
    [activeFixtures, selectedLeagueId]
  );

  const activeLeague = VIRTUAL_LEAGUES.find((l) => l.id === selectedLeagueId) ?? VIRTUAL_LEAGUES[0];
  const standings = standingsByLeague[activeLeague.id] || [];
  const activeCurrency = session?.currency || 'USD';

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-3 pt-3 pb-28 lg:pb-10">
      {/* Live Cycle Banner: 5-min betting window + 90-second match play */}
      <div className="wp-card rounded-2xl border-[var(--wp-primary)]/20 bg-gradient-to-br from-[#00D982]/10 via-[var(--wp-card)] to-[var(--wp-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-[var(--wp-gold)]">
              <Play className="h-3.5 w-3.5" />
              WinPari Virtual Sports · All Top Leagues
            </div>
            <h1 className="mt-0.5 text-lg font-black">
              Season {cycle.season} · Matchday {cycle.matchday}/7
            </h1>
            <p className="text-[11px] text-[var(--wp-muted)]">
              5-minute betting window · 90-second live matches · Combine multiple matches & leagues
            </p>
          </div>

          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-4 py-2 text-right">
            <div className="flex items-center justify-end gap-1.5 text-[10px] font-black uppercase tracking-wider">
              {cycle.phase === 'betting' ? (
                <>
                  <Clock className="h-3 w-3 text-[#22C55E]" />
                  <span className="text-[#22C55E]">Betting Open</span>
                </>
              ) : cycle.phase === 'playing' ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-[#EF4444] animate-pulse" />
                  <span className="text-[#EF4444]">LIVE {cycle.playElapsedSec}&apos;</span>
                </>
              ) : (
                <span className="text-[#EAB308]">Full Time Results</span>
              )}
            </div>
            <div
              className={`mt-0.5 font-mono text-2xl font-black tabular-nums ${
                cycle.phase === 'playing'
                  ? 'text-[#EF4444]'
                  : cycle.phase === 'results'
                    ? 'text-[#EAB308]'
                    : 'text-[#22C55E]'
              }`}
            >
              {cycle.phase === 'playing'
                ? `${cycle.playElapsedSec}' / 90'`
                : formatMMSS(cycle.secondsLeft)}
            </div>
          </div>
        </div>

        {/* 90-Second Match Progress Track */}
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--wp-surface-variant)]">
          <div
            className={`h-full transition-all duration-700 ${
              cycle.phase === 'playing'
                ? 'bg-[#EF4444]'
                : cycle.phase === 'results'
                  ? 'bg-[#EAB308]'
                  : 'bg-[#16A34A]'
            }`}
            style={{
              width:
                cycle.phase === 'betting'
                  ? `${Math.max(4, Math.round((cycle.secondsLeft / BETTING_DURATION_SEC) * 100))}%`
                  : cycle.phase === 'playing'
                    ? `${Math.min(100, Math.round((cycle.playElapsedSec / 90) * 100))}%`
                    : '100%',
            }}
          />
        </div>
      </div>

      {/* Top Leagues Selector */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedLeagueId('all')}
          className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-extrabold transition ${
            selectedLeagueId === 'all'
              ? 'bg-[#EAB308] text-[#2D1B06]'
              : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)]'
          }`}
        >
          🌐 All Leagues ({activeFixtures.length})
        </button>
        {VIRTUAL_LEAGUES.map((lg) => {
          const pickedInLeague = pickedLegs.filter((l) => l.leagueName === lg.name).length;
          return (
            <button
              key={lg.id}
              type="button"
              onClick={() => setSelectedLeagueId(lg.id)}
              className={`inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition ${
                selectedLeagueId === lg.id
                  ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)] shadow-sm'
                  : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:border-[var(--wp-primary)]/40'
              }`}
            >
              <span>{lg.flag}</span>
              <span>{lg.name}</span>
              {pickedInLeague > 0 && (
                <span className="rounded bg-[#EAB308] px-1.5 py-0.5 text-[10px] font-black text-[#2D1B06]">
                  {pickedInLeague}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Editable Virtual Accumulator Betslip */}
      {pickedLegs.length > 0 && (
        <div className="wp-card rounded-2xl border-[var(--wp-primary)]/50 p-4 shadow-lg space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSlipExpanded((v) => !v)}
              className="flex items-center gap-2 text-sm font-black"
            >
              <span className="rounded-md bg-[var(--wp-primary)] px-2 py-0.5 text-xs font-black text-[var(--wp-primary-fg)]">
                {pickedLegs.length}
              </span>
              <span>
                {pickedLegs.length === 1
                  ? 'Virtual Single Betslip'
                  : `Virtual Accumulator (${pickedLegs.length} Matches)`}
              </span>
              <span className="text-[var(--wp-gold)] tabular-nums">@{combinedOdds.toFixed(2)}</span>
              {slipExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => setPickedLegs([])}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--wp-border)] px-2.5 py-1 text-[11px] font-bold text-[#EF4444] hover:bg-[#EF4444]/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All
            </button>
          </div>

          {slipExpanded && (
            <>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-48 overflow-y-auto pr-1">
                {pickedLegs.map((leg) => (
                  <div
                    key={leg.fixtureId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold">{leg.matchLabel}</div>
                      <div className="truncate text-[10px] text-[var(--wp-muted)]">
                        {leg.leagueName} · {leg.marketName}:{' '}
                        <span className="font-black text-[#22C55E]">{leg.pickLabel}</span>{' '}
                        <span className="font-black text-[var(--wp-gold)]">@{leg.odds.toFixed(2)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPickedLegs((prev) => prev.filter((l) => l.fixtureId !== leg.fixtureId))
                      }
                      aria-label="Remove selection"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--wp-muted)] hover:bg-[#EF4444]/15 hover:text-[#EF4444]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="number"
                  min={1}
                  value={stakeText}
                  onChange={(e) => setStakeText(e.target.value)}
                  placeholder="Stake"
                  className="w-32 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm font-black tabular-nums"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[500, 1000, 2500, 5000, 10000].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setStakeText(String(q))}
                      className="rounded-md border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2 py-1.5 text-[11px] font-bold hover:border-[#EAB308]"
                    >
                      {q.toLocaleString()}
                    </button>
                  ))}
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-3">
                  <div className="text-right text-xs">
                    <div className="text-[10px] text-[var(--wp-muted)]">Potential Return</div>
                    <div className="font-black text-[#22C55E] tabular-nums">
                      {MoneyFormatter.money(potentialPayout, activeCurrency)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={cycle.phase !== 'betting'}
                    onClick={placeVirtualComboBet}
                    className="wp-btn-primary min-h-[42px] rounded-xl px-4 py-2.5 text-xs disabled:opacity-45"
                  >
                    {pickedLegs.length === 1
                      ? 'PLACE VIRTUAL BET'
                      : `PLACE MULTI (${pickedLegs.length})`}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Fixtures Grid with More Markets Drawer */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {visibleFixtures.map((fx) => {
          const leg = pickedLegs.find((l) => l.fixtureId === fx.id);
          const isExpanded = expandedFixtureId === fx.id;
          const recentEvents =
            cycle.phase === 'betting'
              ? []
              : (fx.events || []).filter((ev) => ev.minute <= (cycle.phase === 'results' ? 90 : cycle.playElapsedSec));

          return (
            <div
              key={fx.id}
              className={`rounded-xl border bg-[var(--wp-surface)] p-3.5 space-y-2.5 transition ${
                leg ? 'border-[#16A34A]/70' : 'border-[var(--wp-border)]'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] font-bold text-[var(--wp-muted)]">
                <span>{fx.leagueName}</span>
                <span>
                  {cycle.phase === 'playing'
                    ? `LIVE ${cycle.playElapsedSec}'`
                    : cycle.phase === 'results'
                      ? 'FT'
                      : `Starts in ${formatMMSS(cycle.secondsLeft)}`}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-sm font-black">
                <span className="truncate">{fx.home}</span>
                <span
                  className={`shrink-0 rounded px-2.5 py-0.5 text-xs font-black tabular-nums ${
                    cycle.phase === 'playing'
                      ? 'bg-[#EF4444]/20 text-[#EF4444]'
                      : 'bg-[var(--wp-surface-variant)] text-[var(--wp-gold)]'
                  }`}
                >
                  {cycle.phase === 'betting' ? 'VS' : `${fx.homeGoals} - ${fx.awayGoals}`}
                </span>
                <span className="truncate text-right">{fx.away}</span>
              </div>

              {/* Live goal timeline */}
              {recentEvents.length > 0 && (
                <div className="flex flex-wrap gap-1.5 text-[10px] font-bold text-emerald-400">
                  {recentEvents.slice(-4).map((ev, idx) => (
                    <span
                      key={`${fx.id}-ev-${idx}`}
                      className="rounded bg-emerald-500/15 px-1.5 py-0.5 tabular-nums"
                    >
                      ⚽ {ev.minute}&apos; {ev.team === 'home' ? fx.home : fx.away} ({ev.score})
                    </span>
                  ))}
                </div>
              )}

              {/* Primary Markets Row: 1 X 2 | O 2.5 | U 2.5 | GG */}
              <div className="grid grid-cols-6 gap-1 text-center text-[11px] font-bold">
                {[
                  { mk: '1X2', pick: '1', odds: fx.oddHome },
                  { mk: '1X2', pick: 'X', odds: fx.oddDraw },
                  { mk: '1X2', pick: '2', odds: fx.oddAway },
                  { mk: 'Total', pick: 'Over 2.5', label: 'O 2.5', odds: fx.oddOver25 },
                  { mk: 'Total', pick: 'Under 2.5', label: 'U 2.5', odds: fx.oddUnder25 ?? 1.92 },
                  { mk: 'BTTS', pick: 'GG', odds: fx.oddBttsYes },
                ].map((opt) => {
                  const active = leg?.pickLabel === opt.pick && leg?.marketName === opt.mk;
                  return (
                    <button
                      key={`${opt.mk}-${opt.pick}`}
                      type="button"
                      disabled={cycle.phase !== 'betting'}
                      onClick={() => toggleVirtualPick(fx, opt.mk, opt.pick, opt.odds)}
                      className={`min-h-[44px] rounded-lg border py-1.5 transition disabled:opacity-50 ${
                        active
                          ? 'wp-odd-selected border-[var(--wp-primary)] bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                          : 'border-[var(--wp-border)] bg-[var(--wp-surface-2)] hover:border-[var(--wp-primary)]/50'
                      }`}
                    >
                      <div className={`text-[9px] ${active ? 'opacity-80' : 'text-[var(--wp-muted)]'}`}>
                        {opt.label || opt.pick}
                      </div>
                      <div className="tabular-nums">{opt.odds.toFixed(2)}</div>
                    </button>
                  );
                })}
              </div>

              {/* Toggle Extra Markets */}
              <button
                type="button"
                onClick={() => setExpandedFixtureId(isExpanded ? null : fx.id)}
                className="flex w-full items-center justify-between rounded-lg bg-[var(--wp-surface-variant)]/50 px-2.5 py-1.5 text-[11px] font-bold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
              >
                <span>
                  {leg ? `Selected: ${leg.marketName} (${leg.pickLabel}) · Tap to edit` : 'More Markets (DC, DNB, Totals, Odd/Even, Correct Score)'}
                </span>
                {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>

              {isExpanded && (
                <div className="space-y-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-2.5 text-[11px]">
                  {/* Double Chance & Draw No Bet */}
                  <div>
                    <div className="mb-1 text-[10px] font-bold text-[var(--wp-muted)]">Double Chance &amp; Draw No Bet</div>
                    <div className="grid grid-cols-5 gap-1 text-center font-bold">
                      {[
                        { mk: 'Double Chance', pick: '1X', odds: fx.odd1X ?? 1.25 },
                        { mk: 'Double Chance', pick: '12', odds: fx.odd12 ?? 1.28 },
                        { mk: 'Double Chance', pick: 'X2', odds: fx.oddX2 ?? 1.48 },
                        { mk: 'Draw No Bet', pick: 'DNB 1', odds: fx.oddDnb1 ?? 1.55 },
                        { mk: 'Draw No Bet', pick: 'DNB 2', odds: fx.oddDnb2 ?? 2.15 },
                      ].map((opt) => {
                        const active = leg?.pickLabel === opt.pick && leg?.marketName === opt.mk;
                        return (
                          <button
                            key={opt.pick}
                            type="button"
                            disabled={cycle.phase !== 'betting'}
                            onClick={() => toggleVirtualPick(fx, opt.mk, opt.pick, opt.odds)}
                            className={`min-h-[40px] rounded border py-1.5 disabled:opacity-50 ${
                              active ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]' : 'border-[var(--wp-border)] bg-[var(--wp-surface)]'
                            }`}
                          >
                            <div className={`text-[9px] ${active ? 'opacity-80' : 'text-[var(--wp-muted)]'}`}>{opt.pick}</div>
                            <div className="tabular-nums">{opt.odds.toFixed(2)}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Additional Totals, BTTS No, Odd/Even */}
                  <div>
                    <div className="mb-1 text-[10px] font-bold text-[var(--wp-muted)]">Goals, BTTS &amp; Odd/Even</div>
                    <div className="grid grid-cols-4 gap-1 text-center font-bold sm:grid-cols-7">
                      {[
                        { mk: 'Total', pick: 'Over 1.5', label: 'O 1.5', odds: fx.oddOver15 ?? 1.24 },
                        { mk: 'Total', pick: 'Under 1.5', label: 'U 1.5', odds: fx.oddUnder15 ?? 3.4 },
                        { mk: 'Total', pick: 'Over 3.5', label: 'O 3.5', odds: fx.oddOver35 ?? 2.85 },
                        { mk: 'Total', pick: 'Under 3.5', label: 'U 3.5', odds: fx.oddUnder35 ?? 1.38 },
                        { mk: 'BTTS', pick: 'NG', odds: fx.oddBttsNo ?? 2.0 },
                        { mk: 'Odd/Even', pick: 'Odd', odds: fx.oddOdd ?? 1.92 },
                        { mk: 'Odd/Even', pick: 'Even', odds: fx.oddEven ?? 1.88 },
                      ].map((opt) => {
                        const active = leg?.pickLabel === opt.pick && leg?.marketName === opt.mk;
                        return (
                          <button
                            key={opt.pick}
                            type="button"
                            disabled={cycle.phase !== 'betting'}
                            onClick={() => toggleVirtualPick(fx, opt.mk, opt.pick, opt.odds)}
                            className={`min-h-[40px] rounded border py-1.5 disabled:opacity-50 ${
                              active ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]' : 'border-[var(--wp-border)] bg-[var(--wp-surface)]'
                            }`}
                          >
                            <div className={`text-[9px] ${active ? 'opacity-80' : 'text-[var(--wp-muted)]'}`}>{opt.label || opt.pick}</div>
                            <div className="tabular-nums">{opt.odds.toFixed(2)}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Correct Score */}
                  {fx.correctScores && (
                    <div>
                      <div className="mb-1 text-[10px] font-bold text-[var(--wp-muted)]">Correct Score</div>
                      <div className="grid grid-cols-5 gap-1 text-center font-bold sm:grid-cols-9">
                        {Object.entries(fx.correctScores).map(([sc, price]) => {
                          const active = leg?.pickLabel === sc && leg?.marketName === 'Correct Score';
                          return (
                            <button
                              key={sc}
                              type="button"
                              disabled={cycle.phase !== 'betting'}
                              onClick={() => toggleVirtualPick(fx, 'Correct Score', sc, price)}
                              className={`min-h-[40px] rounded border py-1.5 disabled:opacity-50 ${
                                active ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]' : 'border-[var(--wp-border)] bg-[var(--wp-surface)]'
                              }`}
                            >
                              <div className={`text-[9px] ${active ? 'opacity-80' : 'text-[var(--wp-muted)]'}`}>{sc}</div>
                              <div className="tabular-nums">{price.toFixed(2)}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* League Standings Table */}
      <div className="wp-card overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2 bg-[var(--wp-surface-variant)] px-3.5 py-2.5 text-xs font-black">
          <Trophy className="h-4 w-4 text-[var(--wp-primary)]" />
          {activeLeague.flag} {activeLeague.name} Standings (Season {cycle.season})
        </div>
        <div className="overflow-x-auto">
        <table className="w-full min-w-[380px] text-left text-xs">
          <thead className="border-b border-[var(--wp-border)] text-[var(--wp-muted)]">
            <tr>
              <th className="p-2">#</th>
              <th className="p-2">Team</th>
              <th className="p-2 text-center">P</th>
              <th className="p-2 text-center">W</th>
              <th className="p-2 text-center">D</th>
              <th className="p-2 text-center">L</th>
              <th className="p-2 text-right">Pts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--wp-border)]">
            {standings.map((r, i) => (
              <tr key={r.team}>
                <td className="p-2 font-bold">{i + 1}</td>
                <td className="p-2 font-bold">{r.team}</td>
                <td className="p-2 text-center">{r.played}</td>
                <td className="p-2 text-center">{r.won}</td>
                <td className="p-2 text-center">{r.drawn}</td>
                <td className="p-2 text-center">{r.lost}</td>
                <td className="p-2 text-right font-black text-[var(--wp-gold)]">{r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* Your Virtual Bets History (Single & Multi-Leg) */}
      {virtualBets.length > 0 && (
        <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3.5 space-y-2">
          <div className="text-xs font-black">Your Virtual Bets ({virtualBets.length})</div>
          <div className="divide-y divide-[var(--wp-border)] text-xs">
            {virtualBets.slice(0, 10).map((vb) => (
              <div key={vb.id} className="space-y-1.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">{vb.matchLabel}</div>
                    <div className="text-[11px] text-[var(--wp-muted)]">
                      S{vb.season} MD{vb.matchday} · {vb.pickLabel} @{vb.odds.toFixed(2)} · Stake{' '}
                      {MoneyFormatter.money(vb.stake, activeCurrency)}
                    </div>
                  </div>
                  <span
                    className={`font-black uppercase tabular-nums ${
                      vb.status === 'won'
                        ? 'text-[#22C55E]'
                        : vb.status === 'lost'
                          ? 'text-[#EF4444]'
                          : 'text-[#EAB308]'
                    }`}
                  >
                    {vb.status === 'won' ? `+${MoneyFormatter.money(vb.payout, activeCurrency)}` : vb.status}
                  </span>
                </div>
                {Array.isArray(vb.legs) && vb.legs.length > 1 && (
                  <div className="grid grid-cols-1 gap-1 pl-2 sm:grid-cols-2">
                    {vb.legs.map((l) => (
                      <div
                        key={l.fixtureId}
                        className="flex items-center justify-between rounded bg-[var(--wp-bg)] px-2 py-1 text-[10px]"
                      >
                        <span className="truncate">
                          {l.matchLabel} — <strong>{l.pickLabel}</strong> @{l.odds.toFixed(2)}
                        </span>
                        <span
                          className={`ml-2 shrink-0 font-black uppercase ${
                            l.result === 'won'
                              ? 'text-[#22C55E]'
                              : l.result === 'lost'
                                ? 'text-[#EF4444]'
                                : 'text-[#EAB308]'
                          }`}
                        >
                          {l.finalScore ? `${l.finalScore} ` : ''}
                          {l.result}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
};
