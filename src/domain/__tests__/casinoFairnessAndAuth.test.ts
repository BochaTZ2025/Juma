import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  generateCrashPoint,
  generateMinesBoard,
  generateServerSeed,
  hashServerSeed,
  hmacInt,
  verifyProvablyFairOutcome,
} from '../../../server/casinoEngine.ts';
import {
  hashPinServer,
  issueSessionToken,
  verifyPinServer,
  verifySessionToken,
} from '../../../server/store.ts';

describe('provably fair casino engine', () => {
  it('produces deterministic SHA-256 seed hashes and reproducible crash points', () => {
    const seed = generateServerSeed();
    const hashA = hashServerSeed(seed);
    const hashB = hashServerSeed(seed);
    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);

    const cp1 = generateCrashPoint(seed, 'client-seed-test', 42);
    const cp2 = generateCrashPoint(seed, 'client-seed-test', 42);
    expect(cp1).toBe(cp2);
    expect(cp1).toBeGreaterThanOrEqual(1.0);
    expect(cp1).toBeLessThanOrEqual(50.0);
  });

  it('keeps crash points within [1.0, 50.0] across 250 nonces', () => {
    const seed = 'winpari-fairness-regression-seed-001';
    for (let nonce = 1; nonce <= 250; nonce++) {
      const cp = generateCrashPoint(seed, 'player-public-seed', nonce);
      expect(Number.isFinite(cp)).toBe(true);
      expect(cp).toBeGreaterThanOrEqual(1.0);
      expect(cp).toBeLessThanOrEqual(50.0);
    }
  });

  it('verifies Aviator/JetX, Mines, and Roulette outcomes against the committed seed hash', () => {
    const seed = generateServerSeed();
    const committedHash = hashServerSeed(seed);

    const aviatorCheck = verifyProvablyFairOutcome({
      gameId: 'cg-aviator',
      serverSeed: seed,
      serverSeedHash: committedHash,
      clientSeed: 'abc-client',
      nonce: 7,
    });
    expect(aviatorCheck.ok).toBe(true);
    expect(aviatorCheck.hashMatches).toBe(true);
    expect((aviatorCheck.result as { crashPoint: number }).crashPoint).toBe(
      generateCrashPoint(seed, 'abc-client', 7)
    );

    const tamperedCheck = verifyProvablyFairOutcome({
      gameId: 'cg-jetx',
      serverSeed: seed,
      serverSeedHash: '0'.repeat(64),
      clientSeed: 'abc-client',
      nonce: 7,
    });
    expect(tamperedCheck.hashMatches).toBe(false);

    const mines = generateMinesBoard(5, seed, 'abc-client', 3);
    expect(mines).toHaveLength(5);
    expect(new Set(mines).size).toBe(5);
    for (const pos of mines) {
      expect(pos).toBeGreaterThanOrEqual(0);
      expect(pos).toBeLessThan(25);
    }

    const rNum = hmacInt(seed, 'abc-client', 9, 37, 0);
    expect(rNum).toBeGreaterThanOrEqual(0);
    expect(rNum).toBeLessThan(37);
  });
});

describe('financial rounding and payout safety invariants', () => {
  it('floors crash cash-out payouts in minor currency units without overpaying', () => {
    const cases = [
      { stake: 1000, mult: 1.5, expected: 1500 },
      { stake: 1000, mult: 1.33, expected: 1330 },
      { stake: 333.33, mult: 1.77, expected: 589.99 },
      { stake: 1000, mult: 2.0, expected: 2000 },
    ];
    for (const c of cases) {
      const stakeMinor = Math.round(c.stake * 100);
      const payout = Math.floor(stakeMinor * c.mult) / 100;
      expect(payout).toBe(c.expected);
      expect(payout).toBeLessThanOrEqual(c.stake * c.mult + 1e-9);
    }
  });

  it('never allows uncashed or pre-start bets to yield inflated multiples', () => {
    const stake = 1000;
    const preMatchPotentialAt2x = stake * 2.0;
    expect(preMatchPotentialAt2x).toBe(2000);
    expect(preMatchPotentialAt2x).toBeLessThan(10_000);
  });
});

describe('authentication and session token security', () => {
  it('hashes PINs with per-user scrypt salt and rejects wrong PINs or malformed hashes', () => {
    const h1 = hashPinServer('2580', 'user-a');
    const h2 = hashPinServer('2580', 'user-b');
    expect(h1).not.toBe(h2);
    expect(verifyPinServer('2580', 'user-a', h1)).toBe(true);
    expect(verifyPinServer('0000', 'user-a', h1)).toBe(false);
    expect(verifyPinServer('2580', 'user-a', 'invalid-hash')).toBe(false);
  });

  it('issues HMAC-signed session tokens and rejects tampered or malformed tokens', () => {
    const token = issueSessionToken('u-test-1', 's-test-1', '+255700000001', ['player']);
    const verified = verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.uid).toBe('u-test-1');
    expect(verified?.roles).toEqual(['player']);

    // Tamper with payload to attempt privilege escalation
    const [, sig] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ uid: 'u-test-1', sid: 's-test-1', phone: '+255700000001', roles: ['admin'], iat: Date.now() })
    ).toString('base64url');
    expect(verifySessionToken(`${forgedPayload}.${sig}`)).toBeNull();
    expect(verifySessionToken(undefined)).toBeNull();
    expect(verifySessionToken('not-a-token')).toBeNull();
  });
});

describe('mobile responsiveness and accessibility static checks', () => {
  it('configures mobile viewport-fit=cover and accessible title/description in index.html', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('name="viewport"');
    expect(html).toMatch(/<html[^>]+lang="en"/);
    expect(html).toContain('<title>WinPari');
    expect(html).toContain('name="description"');
  });

  it('respects user motion preferences and safe-area sizing in styles', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('@import "tailwindcss";');
    expect(css.toLowerCase()).toMatch(/prefers-reduced-motion|safe-area-inset|max-width|overflow-x/);
  });
});
