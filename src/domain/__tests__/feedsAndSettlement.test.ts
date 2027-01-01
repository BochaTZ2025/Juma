import { describe, expect, it } from 'vitest';
import {
  buildTeamMatchKey,
  evaluateMatchLeg,
  isConfirmedScoreProviderId,
  matchesSameFixture,
} from '../businessLogic';
import { buildBoostedAccas } from '../jackpotAndPromos';
import { parseFanlinePayload, parseSharpApiBundle } from '../../data/remoteClients';
import type { MatchRow } from '../types';

describe('evaluateMatchLeg — authoritative win/loss/void/pending settlement', () => {
  it('handles 1X2, Double Chance, and Draw No Bet (void on draw)', () => {
    expect(evaluateMatchLeg('1X2', '1', 2, 1)).toBe('won');
    expect(evaluateMatchLeg('1X2', '2', 2, 1)).toBe('lost');
    expect(evaluateMatchLeg('1X2', 'X', 1, 1)).toBe('won');
    expect(evaluateMatchLeg('Double Chance', '1X', 1, 1)).toBe('won');
    expect(evaluateMatchLeg('Double Chance', 'X2', 2, 1)).toBe('lost');
    expect(evaluateMatchLeg('Double Chance', '12', 1, 1)).toBe('lost');
    expect(evaluateMatchLeg('Draw No Bet', 'DNB 1', 1, 1)).toBe('void');
    expect(evaluateMatchLeg('Draw No Bet', 'DNB 2', 1, 1)).toBe('void');
    expect(evaluateMatchLeg('Draw No Bet', '1', 2, 1)).toBe('won');
    expect(evaluateMatchLeg('Draw No Bet', '2', 2, 1)).toBe('lost');
  });

  it('handles BTTS formats including GG (Yes) and NG (No) strictly', () => {
    expect(evaluateMatchLeg('Both Teams To Score', 'GG (Yes)', 2, 1)).toBe('won');
    expect(evaluateMatchLeg('Both Teams To Score', 'GG (Yes)', 2, 0)).toBe('lost');
    expect(evaluateMatchLeg('Both Teams To Score', 'NG (No)', 2, 0)).toBe('won');
    expect(evaluateMatchLeg('Both Teams To Score', 'NG (No)', 2, 1)).toBe('lost');
    expect(evaluateMatchLeg('BTTS', 'Yes', 1, 1)).toBe('won');
    expect(evaluateMatchLeg('BTTS', 'No', 0, 1)).toBe('won');
  });

  it('does NOT misclassify team names containing "ng" or "no" as NG/No BTTS bets', () => {
    expect(
      evaluateMatchLeg('Moneyline', 'Sporting CP', 2, 0, { matchLabel: 'Sporting CP vs Benfica' })
    ).toBe('won');
    expect(
      evaluateMatchLeg('Moneyline', 'Sporting CP', 0, 2, { matchLabel: 'Sporting CP vs Benfica' })
    ).toBe('lost');
    expect(
      evaluateMatchLeg('Moneyline', 'Nottingham Forest', 1, 0, {
        matchLabel: 'Nottingham Forest vs Norwich City',
      })
    ).toBe('won');
    expect(
      evaluateMatchLeg('Moneyline', 'Norwich City', 1, 0, {
        matchLabel: 'Nottingham Forest vs Norwich City',
      })
    ).toBe('lost');
  });

  it('handles Result & BTTS combo markets', () => {
    expect(evaluateMatchLeg('Result & BTTS', '1 & GG', 2, 1)).toBe('won');
    expect(evaluateMatchLeg('Result & BTTS', '1 & GG', 2, 0)).toBe('lost');
    expect(evaluateMatchLeg('Result & BTTS', '1 & NG', 2, 0)).toBe('won');
    expect(evaluateMatchLeg('Result & BTTS', '2 & GG', 1, 3)).toBe('won');
    expect(evaluateMatchLeg('Result & BTTS', 'X & NG', 0, 0)).toBe('won');
  });

  it('handles Over/Under totals across sports and exact pushes', () => {
    expect(evaluateMatchLeg('Over/Under 2.5', 'Over 2.5', 2, 1)).toBe('won');
    expect(evaluateMatchLeg('Over/Under 2.5', 'Under 2.5', 2, 1)).toBe('lost');
    expect(evaluateMatchLeg('Total Points', 'Over 156.5', 82, 76)).toBe('won');
    expect(evaluateMatchLeg('Total Points', 'Under 156.5', 82, 76)).toBe('lost');
    // Line only in marketName
    expect(evaluateMatchLeg('Over/Under 156.5', 'Over', 82, 76)).toBe('won');
    // Exact integer push -> void
    expect(evaluateMatchLeg('Over/Under 2', 'Over 2', 1, 1)).toBe('void');
    expect(evaluateMatchLeg('Over/Under 2', 'Under 2', 1, 1)).toBe('void');
  });

  it('handles Handicap / Point Spread with numeric sides, team names, and pushes', () => {
    expect(evaluateMatchLeg('Handicap', '1 (-23.5)', 98, 70)).toBe('won');
    expect(evaluateMatchLeg('Handicap', '1 (-23.5)', 88, 70)).toBe('lost');
    expect(evaluateMatchLeg('Handicap', '2 (+23.5)', 88, 70)).toBe('won');
    expect(
      evaluateMatchLeg('Spread', 'Mogi das Cruzes (-23.5)', 98, 70, {
        matchLabel: 'Mogi das Cruzes vs Bauru Basket SP',
      })
    ).toBe('won');
    expect(
      evaluateMatchLeg('Spread', 'Bauru Basket SP (+23.5)', 88, 70, {
        matchLabel: 'Mogi das Cruzes vs Bauru Basket SP',
      })
    ).toBe('won');
    expect(evaluateMatchLeg('Handicap', '1 (-2)', 3, 1)).toBe('void');
    expect(evaluateMatchLeg('Handicap -1.5', '1', 3, 1)).toBe('won');
  });

  it('returns pending for first-half markets without HT scores and unsupported markets', () => {
    expect(evaluateMatchLeg('1H Result', '1H 1', 2, 0)).toBe('pending');
    expect(
      evaluateMatchLeg('1H Result', '1H 1', 2, 0, { htHomeScore: 0, htAwayScore: 1 })
    ).toBe('lost');
    expect(
      evaluateMatchLeg('1H Result', '1H 2', 2, 0, { htHomeScore: 0, htAwayScore: 1 })
    ).toBe('won');
    expect(evaluateMatchLeg('Total Corners', 'Over 9.5', 2, 1)).toBe('pending');
    expect(evaluateMatchLeg('Player Shots', 'Over 1.5', 2, 1)).toBe('pending');
  });

  it('handles Odd/Even and Correct Score accurately', () => {
    expect(evaluateMatchLeg('Odd/Even', 'Odd', 2, 1)).toBe('won');
    expect(evaluateMatchLeg('Odd/Even', 'Even', 2, 2)).toBe('won');
    expect(evaluateMatchLeg('Correct Score', '2-1', 2, 1)).toBe('won');
    expect(evaluateMatchLeg('Correct Score', '1-2', 2, 1)).toBe('lost');
  });
});

describe('cross-provider fixture matching', () => {
  it('matches legs across different provider IDs via normalized team key', () => {
    expect(buildTeamMatchKey('Arsenal FC', 'Manchester Utd')).toBe(
      buildTeamMatchKey('Arsenal', 'Manchester United')
    );
    expect(
      matchesSameFixture(
        { matchId: 'fanline-ars-mun', matchLabel: 'Arsenal FC vs Manchester Utd' },
        'espn-701234',
        'Arsenal vs Manchester United'
      )
    ).toBe(true);
    expect(
      matchesSameFixture(
        { matchId: 'sharp-123', matchLabel: 'Liverpool vs Chelsea' },
        'ss-456',
        'Arsenal vs Chelsea'
      )
    ).toBe(false);
    expect(isConfirmedScoreProviderId('espn-123')).toBe(true);
    expect(isConfirmedScoreProviderId('ss-123')).toBe(true);
    expect(isConfirmedScoreProviderId('fanline-123')).toBe(false);
    expect(isConfirmedScoreProviderId('sharp-123')).toBe(false);
  });
});

describe('feed normalizers (FanLine Format B & SharpAPI)', () => {
  it('preserves handicap lines on FanLine Format B totals and spreads', () => {
    const payload = {
      fixtures: [
        {
          id: 'fl-b-1',
          sport: 'Basketball',
          league: 'Brazil NBB',
          fixture: 'Bauru Basket SP @ Mogi das Cruzes',
          market: 'Total Points',
          status: 'OPEN',
          inplay: true,
          prices: [
            { name: 'Over', handicap: 156.5, american: -110 },
            { name: 'Under', handicap: 156.5, american: -110 },
          ],
        },
        {
          id: 'fl-b-2',
          sport: 'Basketball',
          league: 'Brazil NBB',
          fixture: 'Bauru Basket SP @ Mogi das Cruzes',
          market: 'Point Spread',
          status: 'OPEN',
          inplay: true,
          prices: [
            { name: 'Mogi das Cruzes', handicap: -23.5, american: -120 },
            { name: 'Bauru Basket SP', handicap: 23.5, american: 100 },
          ],
        },
      ],
    };

    const matches = parseFanlinePayload(payload);
    expect(matches.length).toBe(1);
    const totalMkt = matches[0].markets.find((m) => m.code === 'TOTAL');
    expect(totalMkt?.name).toBe('Over/Under 156.5');
    expect(totalMkt?.odds.map((o) => o.label)).toEqual(['Over 156.5', 'Under 156.5']);

    const spreadMkt = matches[0].markets.find((m) => m.code === 'HANDICAP');
    expect(spreadMkt?.odds.map((o) => o.label)).toEqual([
      'Mogi das Cruzes (-23.5)',
      'Bauru Basket SP (+23.5)',
    ]);
  });

  it('normalizes SharpAPI spread markets to HANDICAP and pre-match status to scheduled', () => {
    const matches = parseSharpApiBundle({
      configured: true,
      odds: [
        {
          id: 's1',
          event_id: 'evt-99',
          sport: 'soccer',
          league: 'epl',
          home_team: 'Arsenal',
          away_team: 'Chelsea',
          event_start_time: new Date(Date.now() + 7200_000).toISOString(),
          is_live: false,
          market_type: 'moneyline',
          selection_type: 'home',
          odds_decimal: 1.9,
        },
        {
          id: 's2',
          event_id: 'evt-99',
          sport: 'soccer',
          league: 'epl',
          home_team: 'Arsenal',
          away_team: 'Chelsea',
          event_start_time: new Date(Date.now() + 7200_000).toISOString(),
          is_live: false,
          market_type: 'moneyline',
          selection_type: 'away',
          odds_decimal: 3.8,
        },
        {
          id: 's3',
          event_id: 'evt-99',
          sport: 'soccer',
          league: 'epl',
          home_team: 'Arsenal',
          away_team: 'Chelsea',
          event_start_time: new Date(Date.now() + 7200_000).toISOString(),
          is_live: false,
          market_type: 'spread',
          selection_type: 'home',
          line: -1.5,
          odds_decimal: 2.6,
        },
        {
          id: 's4',
          event_id: 'evt-99',
          sport: 'soccer',
          league: 'epl',
          home_team: 'Arsenal',
          away_team: 'Chelsea',
          event_start_time: new Date(Date.now() + 7200_000).toISOString(),
          is_live: false,
          market_type: 'spread',
          selection_type: 'away',
          line: 1.5,
          odds_decimal: 1.55,
        },
      ],
    });

    expect(matches.length).toBe(1);
    expect(matches[0].status).toBe('scheduled');
    expect(matches[0].markets.some((m) => m.code === 'HANDICAP')).toBe(true);
    expect(matches[0].markets.some((m) => m.code === 'HDP')).toBe(false);
  });

  it('includes upcoming-status football matches in buildBoostedAccas', () => {
    const mkMatch = (id: string, home: string, away: string, status: MatchRow['status']): MatchRow => ({
      id,
      kickoff: new Date(Date.now() + 3600_000).toISOString(),
      status,
      homeScore: 0,
      awayScore: 0,
      liveMinute: null,
      livePeriod: null,
      league: {
        id: 'l-1',
        name: 'Premier League',
        country: 'England',
        sport: { name: 'Football', slug: 'football' },
      },
      home: { name: home, shortName: home.slice(0, 3).toUpperCase(), logoUrl: null },
      away: { name: away, shortName: away.slice(0, 3).toUpperCase(), logoUrl: null },
      markets: [
        {
          id: `${id}-1x2`,
          code: '1X2',
          name: '1X2',
          odds: [
            { id: `${id}-1`, label: '1', price: 1.8, status: 'open' },
            { id: `${id}-x`, label: 'X', price: 3.4, status: 'open' },
            { id: `${id}-2`, label: '2', price: 4.1, status: 'open' },
          ],
        },
      ],
      stats: null,
    });

    const accas = buildBoostedAccas([
      mkMatch('m1', 'Arsenal', 'Brentford', 'scheduled'),
      mkMatch('m2', 'Liverpool', 'Wolves', 'upcoming' as MatchRow['status']),
      mkMatch('m3', 'Chelsea', 'Fulham', 'scheduled'),
    ]);
    expect(accas.length).toBeGreaterThanOrEqual(1);
    expect(accas[0].selections.length).toBe(3);
  });
});
