import { describe, expect, it } from 'vitest';
import {
  computeCancelledEventRefund,
  computeServerCashoutQuote,
  computeWalletBucketsFromSnapshot,
  normalizeVerifiedEventStatus,
  toMinorUnits,
  fromMinorUnits,
} from '../../../server/cashoutEngine';
import { CashoutHelper } from '../businessLogic';
import type { BetRow, MatchRow } from '../types';

function makeBet(overrides: Partial<BetRow> = {}): BetRow {
  return {
    id: 'bet-1000',
    betCode: 'WP1000',
    verificationCode: 'VER1000',
    countryPrefix: 'TZ',
    currency: 'TZS',
    holderLabel: 'Player',
    status: 'pending',
    stake: 1000,
    totalOdds: 2.0,
    potentialPayout: 2000,
    bonusPct: 0,
    winBonus: 0,
    taxRate: 0,
    taxAmount: 0,
    finalPayout: 2000,
    payout: 0,
    betMode: 'SINGLE',
    systemK: null,
    freeBetAmount: 0,
    cashedOutAmount: null,
    partialCashoutsTotal: 0,
    placedAt: '2026-12-25T10:00:00.000Z',
    settledAt: null,
    legs: [
      {
        id: 'leg-1',
        matchId: 'match-1',
        matchLabel: 'Team A vs Team B',
        marketName: '1X2',
        selectionLabel: '1',
        price: 2.0,
        result: 'pending',
      },
    ],
    ...overrides,
  };
}

describe('Sportsbook Cash-Out Engine Integrity', () => {
  it('CRITICAL: rejects cash-out for TZS 1,000 stake when game has NOT started (never returns 10,000)', () => {
    const bet = makeBet();
    const q = computeServerCashoutQuote({
      bet,
      legSnapshots: {
        'match-1': {
          legId: 'leg-1',
          matchId: 'match-1',
          eventStatus: 'scheduled',
          currentPrice: 2.0,
          oddsUpdatedAtMs: Date.now(),
        },
      },
    });
    expect(q.eligible).toBe(false);
    expect(q.amount).toBe(0);
    expect(q.reason.toLowerCase()).toContain('not started');

    // Frontend estimator must also refuse fake cash-out on scheduled game
    const mMap = new Map<string, MatchRow>([
      [
        'match-1',
        {
          id: 'match-1',
          league: { id: 'l1', name: 'PL', country: 'ENG', sport: { name: 'Football', slug: 'football' } },
          home: { name: 'Team A', shortName: 'TA' },
          away: { name: 'Team B', shortName: 'TB' },
          kickoff: new Date(Date.now() + 3600_000).toISOString(),
          status: 'scheduled',
          homeScore: 0,
          awayScore: 0,
          liveMinute: null,
          livePeriod: null,
          markets: [{ id: 'mk1', code: '1X2', name: '1X2', odds: [{ id: 'o1', label: '1', price: 2.0, status: 'active' }] }],
          stats: null,
        },
      ],
    ]);
    const est = CashoutHelper.quoteForBet(bet, mMap);
    expect(est.eligible).toBe(false);
    expect(est.amount).toBe(0);
  });

  it('computes fair live cash-out for TZS 1,000 @ 2.00 and never approaches TZS 10,000', () => {
    const nowMs = Date.now();
    const qSame = computeServerCashoutQuote({
      bet: makeBet(),
      nowMs,
      legSnapshots: {
        'match-1': {
          legId: 'leg-1',
          matchId: 'match-1',
          eventStatus: 'live',
          currentPrice: 2.0,
          oddsUpdatedAtMs: nowMs,
        },
      },
    });
    expect(qSame.eligible).toBe(true);
    // 1000 * (2.0 / 2.0) * (1 - 0.08) = 920
    expect(qSame.amount).toBe(920);
    expect(qSame.amount).toBeLessThan(2000);

    // Live odds shorten strongly to 1.10 -> still strictly < potential return 2000
    const qLeading = computeServerCashoutQuote({
      bet: makeBet(),
      nowMs,
      legSnapshots: {
        'match-1': {
          legId: 'leg-1',
          matchId: 'match-1',
          eventStatus: 'live',
          currentPrice: 1.1,
          oddsUpdatedAtMs: nowMs,
        },
      },
    });
    expect(qLeading.eligible).toBe(true);
    expect(qLeading.amount).toBeGreaterThan(920);
    expect(qLeading.amount).toBeLessThan(2000);

    // Live odds drift to 4.00 -> payout drops accurately
    const qTrailing = computeServerCashoutQuote({
      bet: makeBet(),
      nowMs,
      legSnapshots: {
        'match-1': {
          legId: 'leg-1',
          matchId: 'match-1',
          eventStatus: 'live',
          currentPrice: 4.0,
          oddsUpdatedAtMs: nowMs,
        },
      },
    });
    expect(qTrailing.eligible).toBe(true);
    expect(qTrailing.amount).toBe(460);
  });

  it('supports accurate 50% partial cash-out scaling in minor units', () => {
    const nowMs = Date.now();
    const q50 = computeServerCashoutQuote({
      bet: makeBet(),
      fractionPct: 50,
      nowMs,
      legSnapshots: {
        'match-1': {
          legId: 'leg-1',
          matchId: 'match-1',
          eventStatus: 'live',
          currentPrice: 2.0,
          oddsUpdatedAtMs: nowMs,
        },
      },
    });
    expect(q50.eligible).toBe(true);
    expect(q50.amount).toBe(460);
  });

  it('suspends cash-out on delayed, postponed, suspended, finished, or missing event status', () => {
    const nowMs = Date.now();
    for (const status of ['delayed', 'postponed', 'suspended', 'finished', 'settled', 'unknown'] as const) {
      const q = computeServerCashoutQuote({
        bet: makeBet(),
        nowMs,
        legSnapshots: {
          'match-1': {
            legId: 'leg-1',
            matchId: 'match-1',
            eventStatus: status,
            currentPrice: 2.0,
            oddsUpdatedAtMs: nowMs,
          },
        },
      });
      expect(q.eligible).toBe(false);
      expect(q.amount).toBe(0);
    }
  });

  it('rejects stale live odds (> 2 minutes old)', () => {
    const nowMs = Date.now();
    const q = computeServerCashoutQuote({
      bet: makeBet(),
      nowMs,
      legSnapshots: {
        'match-1': {
          legId: 'leg-1',
          matchId: 'match-1',
          eventStatus: 'live',
          currentPrice: 1.8,
          oddsUpdatedAtMs: nowMs - 180_000,
        },
      },
    });
    expect(q.eligible).toBe(false);
    expect(q.reason.toLowerCase()).toContain('stale');
  });

  it('rejects cash-out on cancelled events and computes verified stake refund separately', () => {
    const bet = makeBet({ stake: 1000 });
    const q = computeServerCashoutQuote({
      bet,
      legSnapshots: {
        'match-1': {
          legId: 'leg-1',
          matchId: 'match-1',
          eventStatus: 'cancelled',
          currentPrice: 2.0,
          oddsUpdatedAtMs: Date.now(),
        },
      },
    });
    expect(q.eligible).toBe(false);
    expect(q.reason.toLowerCase()).toContain('refund');

    const refund = computeCancelledEventRefund(bet, new Set(['match-1']));
    expect(refund).toBe(1000);
  });

  it('rejects cash-out on Free Bets, settled tickets, and lost selections', () => {
    const nowMs = Date.now();
    const snap = {
      'match-1': { legId: 'leg-1', matchId: 'match-1', eventStatus: 'live' as const, currentPrice: 1.5, oddsUpdatedAtMs: nowMs },
    };
    expect(computeServerCashoutQuote({ bet: makeBet({ freeBetAmount: 1000 }), legSnapshots: snap, nowMs }).eligible).toBe(false);
    expect(computeServerCashoutQuote({ bet: makeBet({ status: 'won' }), legSnapshots: snap, nowMs }).eligible).toBe(false);
    expect(
      computeServerCashoutQuote({
        bet: makeBet({
          legs: [{ id: 'leg-1', matchId: 'match-1', matchLabel: 'A vs B', marketName: '1X2', selectionLabel: '1', price: 2.0, result: 'lost' }],
        }),
        legSnapshots: snap,
        nowMs,
      }).eligible
    ).toBe(false);
  });

  it('does NOT assume a scheduled match started solely because kickoff passed without live feed confirmation', () => {
    const status = normalizeVerifiedEventStatus({
      status: 'scheduled',
      kickoff: new Date(Date.now() - 60_000).toISOString(),
    });
    expect(status).toBe('starting');
  });

  it('sets quote expiry strictly in the future and uses exact minor-unit conversions', () => {
    const nowMs = Date.now();
    const q = computeServerCashoutQuote({
      bet: makeBet(),
      nowMs,
      quoteTtlMs: 15_000,
      legSnapshots: {
        'match-1': { legId: 'leg-1', matchId: 'match-1', eventStatus: 'live', currentPrice: 2.0, oddsUpdatedAtMs: nowMs },
      },
    });
    expect(Date.parse(q.expiresAt) - Date.parse(q.createdAt)).toBe(15_000);
    expect(fromMinorUnits(toMinorUnits(1234.56))).toBe(1234.56);
  });
});

describe('Separate 4-Bucket Wallet Accounting', () => {
  it('computes Total Account Value without double-counting locked funds', () => {
    const b = computeWalletBucketsFromSnapshot({
      currency: 'TZS',
      wallet: {
        balance: 105_000,
        depositBalance: 50_000,
        withdrawalBalance: 20_000,
        winningsBalance: 35_000,
        bonusBalance: 10_000,
        lockedBalance: 5_000,
      },
    });
    expect(b.depositBalance).toBe(50_000);
    expect(b.withdrawalBalance).toBe(20_000);
    expect(b.winningsBalance).toBe(35_000);
    expect(b.bonusBalance).toBe(10_000);
    expect(b.lockedBalance).toBe(5_000);
    expect(b.balance).toBe(105_000);
    // 50,000 + 20,000 + 35,000 + 10,000 + 5,000 = 120,000 (locked counted once)
    expect(b.totalAccountValue).toBe(120_000);
  });

  it('reconciles legacy single-balance snapshots conservatively with zero mismatch', () => {
    const b = computeWalletBucketsFromSnapshot({
      currency: 'TZS',
      wallet: { balance: 25_000, bonusBalance: 5_000, lockedBalance: 0 },
      statements: [{ type: 'deposit', amount: 25_000 }],
    });
    expect(b.depositBalance + b.withdrawalBalance + b.winningsBalance).toBe(25_000);
    expect(b.totalAccountValue).toBe(30_000);
  });
});
