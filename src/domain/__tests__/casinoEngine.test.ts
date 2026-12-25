import { describe, expect, it } from 'vitest';
import {
  computeMinesMultiplier,
  DEFAULT_CASINO_CATALOG,
  evaluateJacksOrBetter,
  generateCrashPoint,
  generateMinesBoard,
  generateServerSeed,
  hashServerSeed,
  playBaccarat,
  playKeno,
  playPlinko,
  playServerRoulette,
  playServerSlot,
  playServerWheel,
  playSicBo,
  verifyProvablyFairOutcome,
} from '../../../server/casinoEngine.ts';

describe('WinPari Provably Fair Casino Engine', () => {
  it('catalog contains all 14 in-house provably fair games without fake RTP claims', () => {
    expect(DEFAULT_CASINO_CATALOG.length).toBe(14);
    for (const g of DEFAULT_CASINO_CATALOG) {
      expect(g.isInHouse).toBe(true);
      expect(g.rtp).toBeUndefined();
      expect((g.rulesSummary || '').length).toBeGreaterThan(20);
    }
  });

  it('HMAC-SHA256 crash point and verification are deterministic', () => {
    const serverSeed = generateServerSeed();
    const hash = hashServerSeed(serverSeed);
    const clientSeed = 'test-client-seed-01';
    const cp1 = generateCrashPoint(serverSeed, clientSeed, 7);
    const cp2 = generateCrashPoint(serverSeed, clientSeed, 7);
    expect(cp1).toBe(cp2);
    expect(cp1).toBeGreaterThanOrEqual(1.0);
    expect(cp1).toBeLessThanOrEqual(50.0);

    const check = verifyProvablyFairOutcome({
      gameId: 'cg-aviator',
      serverSeed,
      serverSeedHash: hash,
      clientSeed,
      nonce: 7,
    });
    expect(check.hashMatches).toBe(true);
    expect((check.result as { crashPoint: number }).crashPoint).toBe(cp1);

    const badCheck = verifyProvablyFairOutcome({
      gameId: 'cg-aviator',
      serverSeed,
      serverSeedHash: 'deadbeef',
      clientSeed,
      nonce: 7,
    });
    expect(badCheck.hashMatches).toBe(false);
  });

  it('Baccarat enforces valid totals (0-9) and deterministic payout math', () => {
    const r = playBaccarat(1000, 'player', 'seed-baccarat-1', 'cli-1', 1);
    expect(r.playerTotal).toBeGreaterThanOrEqual(0);
    expect(r.playerTotal).toBeLessThanOrEqual(9);
    expect(r.bankerTotal).toBeGreaterThanOrEqual(0);
    expect(r.bankerTotal).toBeLessThanOrEqual(9);
    expect(['player', 'banker', 'tie']).toContain(r.winner);
    expect(r.payout).toBe(1000 * r.multiplier);
  });

  it('Sic Bo rolls 3 valid dice (1-6) and computes total accurately', () => {
    const r = playSicBo(500, 'small', 'seed-sicbo-1', 'cli-1', 2);
    expect(r.dice).toHaveLength(3);
    for (const d of r.dice) {
      expect(d).toBeGreaterThanOrEqual(1);
      expect(d).toBeLessThanOrEqual(6);
    }
    expect(r.total).toBe(r.dice[0] + r.dice[1] + r.dice[2]);
  });

  it('Keno draws 10 unique numbers between 1 and 40', () => {
    const r = playKeno(500, [1, 5, 10, 20, 35], 'seed-keno-1', 'cli-1', 3);
    expect(r.drawn).toHaveLength(10);
    expect(new Set(r.drawn).size).toBe(10);
    for (const n of r.drawn) {
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(40);
    }
    expect(r.hitCount).toBeGreaterThanOrEqual(0);
    expect(r.hitCount).toBeLessThanOrEqual(5);
  });

  it('Plinko respects row count and produces matching bucket index', () => {
    const r = playPlinko(1000, 16, 'high', 'seed-plinko-1', 'cli-1', 4);
    expect(r.path).toHaveLength(16);
    const sum = r.path.reduce((a: number, b: number) => a + b, 0);
    expect(r.bucket).toBe(sum);
    expect(r.payout).toBe(Math.round(1000 * r.multiplier * 100) / 100);
  });

  it('Mines generates unique positions and strictly increasing multipliers', () => {
    const mines = generateMinesBoard(5, 'seed-mines-1', 'cli-1', 5);
    expect(mines).toHaveLength(5);
    expect(new Set(mines).size).toBe(5);
    for (const m of mines) {
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(24);
    }
    const m1 = computeMinesMultiplier(5, 1);
    const m2 = computeMinesMultiplier(5, 2);
    const m3 = computeMinesMultiplier(5, 3);
    expect(m1).toBeGreaterThan(1.0);
    expect(m2).toBeGreaterThan(m1);
    expect(m3).toBeGreaterThan(m2);
  });

  it('Video Poker evaluates Royal Flush, Jacks or Better, and High Card', () => {
    expect(
      evaluateJacksOrBetter([
        { rank: 'A', suit: '♠', value: 11 },
        { rank: 'K', suit: '♠', value: 10 },
        { rank: 'Q', suit: '♠', value: 10 },
        { rank: 'J', suit: '♠', value: 10 },
        { rank: '10', suit: '♠', value: 10 },
      ]).handName
    ).toBe('Royal Flush');
    expect(
      evaluateJacksOrBetter([
        { rank: 'Q', suit: '♥', value: 10 },
        { rank: 'Q', suit: '♦', value: 10 },
        { rank: '2', suit: '♠', value: 2 },
        { rank: '5', suit: '♣', value: 5 },
        { rank: '9', suit: '♠', value: 9 },
      ]).handName
    ).toBe('Jacks or Better');
    expect(
      evaluateJacksOrBetter([
        { rank: '9', suit: '♥', value: 9 },
        { rank: '9', suit: '♦', value: 9 },
        { rank: '2', suit: '♠', value: 2 },
        { rank: '5', suit: '♣', value: 5 },
        { rank: 'K', suit: '♠', value: 10 },
      ]).handName
    ).toBe('High Card');
  });

  it('Server Slots, Roulette, and Wheel produce bounded valid payouts', () => {
    const slot = playServerSlot('cg-golden7', 500, 'seed-slot-1', 'cli-1', 1);
    expect(slot.grid).toHaveLength(3);
    expect(slot.payout).toBe(Math.round(500 * slot.multiplier * 100) / 100);

    const roulette = playServerRoulette([{ target: 'red', amount: 1000 }], 'seed-r-1', 'cli-1', 1);
    expect(roulette.winningNumber).toBeGreaterThanOrEqual(0);
    expect(roulette.winningNumber).toBeLessThanOrEqual(36);
    expect([0, 2000]).toContain(roulette.payout);

    const wheel = playServerWheel(500, 'seed-w-1', 'cli-1', 1);
    expect(wheel.segmentIndex).toBeGreaterThanOrEqual(0);
    expect(wheel.segmentIndex).toBeLessThan(12);
    expect(wheel.payout).toBe(Math.round(500 * wheel.multiplier * 100) / 100);
  });
});
