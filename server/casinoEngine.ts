import crypto from 'node:crypto';
import type { CasinoGame, PlayingCard } from '../src/domain/types.ts';

export const DEFAULT_CASINO_CATALOG: CasinoGame[] = [
  {
    id: 'cg-aviator',
    name: 'Aviator',
    provider: 'WinPari In-House · Provably Fair',
    category: 'crash',
    imageUrl: '/assets/img_casino_aviator.jpg',
    description: 'Multiplayer-synced crash game with live curves, auto cash-out & HMAC-SHA256 seed verification.',
    active: true,
    maintenanceMode: false,
    ribbon: 'HOT',
    htmlAsset: 'aviator.html',
    displayOrder: 1,
    minBet: 100,
    maxBet: 2_000_000,
    maxWin: 20_000_000,
    isInHouse: true,
    isPopular: true,
    engineType: 'crash_ws',
    rulesSummary: 'Place a bet before takeoff and cash out before the plane flies away. Multiplier is derived from the round SHA-256 hash.',
  },
  {
    id: 'cg-jetx',
    name: 'JetX',
    provider: 'WinPari In-House · Provably Fair',
    category: 'crash',
    imageUrl: '/assets/img_casino_jetx.jpg',
    description: 'High-altitude rocket crash game with server-verified flight points and instant cash-out.',
    active: true,
    maintenanceMode: false,
    ribbon: 'HOT',
    htmlAsset: 'jetx.html',
    displayOrder: 2,
    minBet: 100,
    maxBet: 2_000_000,
    maxWin: 20_000_000,
    isInHouse: true,
    isPopular: true,
    engineType: 'html5',
    rulesSummary: 'Predict how high the rocket climbs and cash out before detonation. Crash point is locked server-side before takeoff.',
  },
  {
    id: 'cg-mines',
    name: 'Mines 5×5',
    provider: 'WinPari In-House · Provably Fair',
    category: 'arcade',
    imageUrl: '/assets/img_casino_mines.jpg',
    description: 'Classic 5×5 grid minesweeper. Choose 1–24 mines, uncover gems to boost your multiplier, cash out anytime.',
    active: true,
    maintenanceMode: false,
    ribbon: 'NEW',
    displayOrder: 3,
    minBet: 100,
    maxBet: 1_000_000,
    maxWin: 10_000_000,
    isInHouse: true,
    isNew: true,
    isPopular: true,
    engineType: 'server_react',
    rulesSummary: 'Pick how many mines sit hidden in the 25-tile grid. Each safe gem raises your multiplier. Hit a mine to lose the round; cash out anytime.',
  },
  {
    id: 'cg-plinko',
    name: 'Plinko',
    provider: 'WinPari In-House · Provably Fair',
    category: 'arcade',
    imageUrl: '/assets/img_casino_plinko.jpg',
    description: 'Drop balls down an 8, 12, or 16-row peg pyramid with Low, Medium, or High risk multiplier buckets.',
    active: true,
    maintenanceMode: false,
    ribbon: 'NEW',
    displayOrder: 4,
    minBet: 100,
    maxBet: 1_000_000,
    maxWin: 15_000_000,
    isInHouse: true,
    isNew: true,
    isPopular: true,
    engineType: 'server_react',
    rulesSummary: 'Each peg bounce is computed from HMAC-SHA256. Choose row count (8/12/16) and risk level to tune potential bucket payouts.',
  },
  {
    id: 'cg-golden7',
    name: 'Golden 777',
    provider: 'WinPari In-House · Provably Fair',
    category: 'slots',
    imageUrl: '/assets/img_casino_golden7.jpg',
    description: '3×3 luxury slot with 5 paylines, Golden 7 jackpots, wild multipliers and smooth reel spins.',
    active: true,
    maintenanceMode: false,
    ribbon: 'POPULAR',
    htmlAsset: 'golden777.html',
    displayOrder: 5,
    minBet: 100,
    maxBet: 1_000_000,
    maxWin: 20_000_000,
    isInHouse: true,
    isPopular: true,
    engineType: 'html5',
    rulesSummary: 'Match 3 identical symbols across any of the 5 horizontal/diagonal paylines. Triple 7s pay the top multiplier.',
  },
  {
    id: 'cg-fruits',
    name: 'Fruit Fiesta',
    provider: 'WinPari In-House · Provably Fair',
    category: 'slots',
    imageUrl: '/assets/img_casino_fruits.jpg',
    description: 'Vibrant classic fruit machine with crisp cascading audio cues and multi-line combos.',
    active: true,
    maintenanceMode: false,
    ribbon: 'POPULAR',
    htmlAsset: 'fruit-fiesta.html',
    displayOrder: 6,
    minBet: 100,
    maxBet: 1_000_000,
    maxWin: 15_000_000,
    isInHouse: true,
    isPopular: true,
    engineType: 'html5',
    rulesSummary: 'Match 3 fruits or stars across 5 active paylines. Star symbols carry the highest line multiplier.',
  },
  {
    id: 'cg-lion',
    name: 'Safari Lion',
    provider: 'WinPari In-House · Provably Fair',
    category: 'slots',
    imageUrl: '/assets/img_casino_lion.jpg',
    description: 'Savannah adventure slot with atmospheric soundscapes, Lion wilds, and bonus multipliers.',
    active: true,
    maintenanceMode: false,
    ribbon: 'HOT',
    htmlAsset: 'safari-lion.html',
    displayOrder: 7,
    minBet: 100,
    maxBet: 1_000_000,
    maxWin: 20_000_000,
    isInHouse: true,
    isPopular: true,
    engineType: 'html5',
    rulesSummary: 'Match savannah icons across 5 paylines. Triple Lion delivers the highest payout in the game.',
  },
  {
    id: 'cg-roulette',
    name: 'Royal Roulette',
    provider: 'WinPari In-House · Provably Fair',
    category: 'table',
    imageUrl: '/assets/img_casino_roulette.jpg',
    description: 'European single-zero roulette (0–36) with straight, red/black, odd/even, dozens & high/low bets.',
    active: true,
    maintenanceMode: false,
    ribbon: 'POPULAR',
    htmlAsset: 'royal-roulette.html',
    displayOrder: 8,
    minBet: 100,
    maxBet: 2_000_000,
    maxWin: 25_000_000,
    isInHouse: true,
    isPopular: true,
    engineType: 'html5',
    rulesSummary: 'Single-zero European wheel. Straight-up number pays 36× total return; Red/Black, Odd/Even, Low/High pay 2×; Dozens pay 3×.',
  },
  {
    id: 'cg-blackjack',
    name: 'VIP Blackjack',
    provider: 'WinPari In-House · Provably Fair',
    category: 'table',
    imageUrl: '/assets/img_casino_blackjack.jpg',
    description: 'Classic 21 table with Hit, Stand, Double Down and 3:2 natural blackjack payouts.',
    active: true,
    maintenanceMode: false,
    ribbon: 'POPULAR',
    htmlAsset: 'vip-blackjack.html',
    displayOrder: 9,
    minBet: 100,
    maxBet: 2_000_000,
    maxWin: 10_000_000,
    isInHouse: true,
    isPopular: true,
    engineType: 'html5',
    rulesSummary: 'Reach closer to 21 than the dealer without busting. Natural Blackjack pays 3:2 (2.5× total return). Dealer stands on 17.',
  },
  {
    id: 'cg-wheel',
    name: 'Lucky Wheel',
    provider: 'WinPari In-House · Provably Fair',
    category: 'arcade',
    imageUrl: '/assets/img_casino_wheel.jpg',
    description: 'Spin the 12-segment prize wheel with smooth ticking deceleration and multipliers up to 20×.',
    active: true,
    maintenanceMode: false,
    ribbon: 'HOT',
    htmlAsset: 'lucky-wheel.html',
    displayOrder: 10,
    minBet: 100,
    maxBet: 1_000_000,
    maxWin: 20_000_000,
    isInHouse: true,
    isPopular: true,
    engineType: 'html5',
    rulesSummary: 'Choose your stake and spin the 12-segment fortune wheel. Each stop matches a transparent server-verified segment.',
  },
  {
    id: 'cg-baccarat',
    name: 'Baccarat',
    provider: 'WinPari In-House · Provably Fair',
    category: 'table',
    imageUrl: '/assets/img_casino_baccarat.jpg',
    description: 'Standard Punto Banco Baccarat with Player, Banker (5% commission), and Tie (8:1) wagers.',
    active: true,
    maintenanceMode: false,
    ribbon: 'NEW',
    displayOrder: 11,
    minBet: 100,
    maxBet: 2_000_000,
    maxWin: 18_000_000,
    isInHouse: true,
    isNew: true,
    engineType: 'server_react',
    rulesSummary: 'Bet on Player (2×), Banker (1.95×), or Tie (9×). Tie pushes Player & Banker bets. Third-card tableau follows standard Punto Banco rules.',
  },
  {
    id: 'cg-sicbo',
    name: 'Sic Bo',
    provider: 'WinPari In-House · Provably Fair',
    category: 'table',
    imageUrl: '/assets/img_casino_sicbo.jpg',
    description: 'Three-dice table game supporting Small/Big, Odd/Even, Exact Totals, and Any Triple bets.',
    active: true,
    maintenanceMode: false,
    ribbon: 'NEW',
    displayOrder: 12,
    minBet: 100,
    maxBet: 1_000_000,
    maxWin: 30_000_000,
    isInHouse: true,
    isNew: true,
    engineType: 'server_react',
    rulesSummary: 'Small (4–10) & Big (11–17) pay 2× (triples lose). Odd/Even pay 2× (triples lose). Any Triple pays 31×. Specific Total 4–17 pays per table.',
  },
  {
    id: 'cg-keno',
    name: 'Keno',
    provider: 'WinPari In-House · Provably Fair',
    category: 'arcade',
    imageUrl: '/assets/img_casino_keno.jpg',
    description: 'Pick 1 to 10 numbers out of 40 and watch 10 server-drawn numbers reveal instant matches.',
    active: true,
    maintenanceMode: false,
    ribbon: 'NEW',
    displayOrder: 13,
    minBet: 100,
    maxBet: 500_000,
    maxWin: 15_000_000,
    isInHouse: true,
    isNew: true,
    engineType: 'server_react',
    rulesSummary: 'Select 1–10 spots from 1–40. Server draws 10 unique numbers via Fisher-Yates HMAC-SHA256 shuffle. Match more spots for higher multipliers.',
  },
  {
    id: 'cg-poker',
    name: 'Video Poker',
    provider: 'WinPari In-House · Provably Fair',
    category: 'table',
    imageUrl: '/assets/img_casino_poker.jpg',
    description: 'Jacks or Better 5-card draw poker. Hold any cards and redraw once for up to 250× Royal Flush.',
    active: true,
    maintenanceMode: false,
    ribbon: 'NEW',
    displayOrder: 14,
    minBet: 100,
    maxBet: 1_000_000,
    maxWin: 25_000_000,
    isInHouse: true,
    isNew: true,
    engineType: 'server_react',
    rulesSummary: 'Deal 5 cards from a provably fair 52-card deck, hold the cards you want, and draw replacements. Jacks or Better returns 1× stake; Royal Flush pays 250×.',
  },
];

// ---------------------------------------------------------------------------
// Provably Fair HMAC-SHA256 Core
// ---------------------------------------------------------------------------

export function generateServerSeed(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashServerSeed(serverSeed: string): string {
  return crypto.createHash('sha256').update(serverSeed).digest('hex');
}

export function hmacDigest(serverSeed: string, clientSeed: string, nonce: number, cursor = 0): string {
  return crypto
    .createHmac('sha256', serverSeed)
    .update(`${clientSeed}:${nonce}:${cursor}`)
    .digest('hex');
}

export function hmacFloat(serverSeed: string, clientSeed: string, nonce: number, cursor = 0): number {
  const hex = hmacDigest(serverSeed, clientSeed, nonce, cursor).slice(0, 13);
  const val = Number.parseInt(hex, 16);
  return val / 0x20000000000000; // [0, 1)
}

export function hmacInt(serverSeed: string, clientSeed: string, nonce: number, maxExclusive: number, cursor = 0): number {
  if (maxExclusive <= 1) return 0;
  return Math.floor(hmacFloat(serverSeed, clientSeed, nonce, cursor) * maxExclusive);
}

export function fairShuffle<T>(items: T[], serverSeed: string, clientSeed: string, nonce: number, cursorOffset = 0): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = hmacInt(serverSeed, clientSeed, nonce, i + 1, cursorOffset + i);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generateCrashPoint(serverSeed: string, clientSeed: string, nonce: number): number {
  const digest = hmacDigest(serverSeed, clientSeed, nonce, 0);
  const hVal = Number.parseInt(digest.slice(0, 13), 16);
  const maxVal = 0x1fffffffffffff;
  // ~4% house edge
  if (hVal % 25 === 0) return 1.0;
  const raw = (0.96 * maxVal) / Math.max(1, maxVal - hVal);
  return Math.round(Math.min(50, Math.max(1.01, raw)) * 100) / 100;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// Card Deck Helpers
// ---------------------------------------------------------------------------

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_ORDER: Record<string, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
  '10': 10, J: 11, Q: 12, K: 13, A: 14,
};

export function createStandardDeck(): PlayingCard[] {
  const deck: PlayingCard[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      const value = rank === 'A' ? 11 : ['J', 'Q', 'K'].includes(rank) ? 10 : Number(rank);
      deck.push({ rank, suit, value });
    }
  }
  return deck;
}

export function scoreBlackjackHand(cards: PlayingCard[]): number {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 'A') {
      total += 11;
      aces += 1;
    } else if (['J', 'Q', 'K'].includes(c.rank)) {
      total += 10;
    } else {
      total += Number(c.rank) || c.value;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

// ---------------------------------------------------------------------------
// 1. Baccarat (Punto Banco)
// ---------------------------------------------------------------------------

function baccaratCardValue(c: PlayingCard): number {
  if (c.rank === 'A') return 1;
  if (['10', 'J', 'Q', 'K'].includes(c.rank)) return 0;
  return Number(c.rank);
}

function baccaratTotal(cards: PlayingCard[]): number {
  return cards.reduce((s, c) => s + baccaratCardValue(c), 0) % 10;
}

export function playBaccarat(
  stake: number,
  betOn: 'player' | 'banker' | 'tie',
  serverSeed: string,
  clientSeed: string,
  nonce: number
) {
  const deck = fairShuffle(createStandardDeck(), serverSeed, clientSeed, nonce);
  let idx = 0;
  const playerCards: PlayingCard[] = [deck[idx++], deck[idx++]];
  const bankerCards: PlayingCard[] = [deck[idx++], deck[idx++]];

  let pTotal = baccaratTotal(playerCards);
  let bTotal = baccaratTotal(bankerCards);

  if (pTotal < 8 && bTotal < 8) {
    let playerThirdVal: number | null = null;
    if (pTotal <= 5) {
      const c = deck[idx++];
      playerCards.push(c);
      playerThirdVal = baccaratCardValue(c);
      pTotal = baccaratTotal(playerCards);
    }

    let bankerDraws = false;
    if (playerThirdVal === null) {
      bankerDraws = bTotal <= 5;
    } else if (bTotal <= 2) {
      bankerDraws = true;
    } else if (bTotal === 3) {
      bankerDraws = playerThirdVal !== 8;
    } else if (bTotal === 4) {
      bankerDraws = playerThirdVal >= 2 && playerThirdVal <= 7;
    } else if (bTotal === 5) {
      bankerDraws = playerThirdVal >= 4 && playerThirdVal <= 7;
    } else if (bTotal === 6) {
      bankerDraws = playerThirdVal === 6 || playerThirdVal === 7;
    }
    if (bankerDraws) {
      bankerCards.push(deck[idx++]);
      bTotal = baccaratTotal(bankerCards);
    }
  }

  const winner: 'player' | 'banker' | 'tie' =
    pTotal > bTotal ? 'player' : bTotal > pTotal ? 'banker' : 'tie';

  let multiplier = 0;
  let outcome: 'win' | 'loss' | 'push' = 'loss';
  if (winner === 'tie') {
    if (betOn === 'tie') {
      multiplier = 9;
      outcome = 'win';
    } else {
      multiplier = 1;
      outcome = 'push';
    }
  } else if (winner === betOn) {
    multiplier = betOn === 'banker' ? 1.95 : 2;
    outcome = 'win';
  }

  const payout = roundMoney(stake * multiplier);
  return {
    playerCards,
    bankerCards,
    playerTotal: pTotal,
    bankerTotal: bTotal,
    winner,
    betOn,
    multiplier,
    payout,
    outcome,
    summary: `Baccarat: Player ${pTotal} vs Banker ${bTotal} (${winner.toUpperCase()})`,
  };
}

// ---------------------------------------------------------------------------
// 2. Sic Bo (3 Dice)
// ---------------------------------------------------------------------------

export const SIC_BO_TOTAL_MULT: Record<number, number> = {
  4: 61, 17: 61,
  5: 31, 16: 31,
  6: 18, 15: 18,
  7: 13, 14: 13,
  8: 9, 13: 9,
  9: 7, 12: 7,
  10: 7, 11: 7,
};

export function playSicBo(
  stake: number,
  betType: string,
  serverSeed: string,
  clientSeed: string,
  nonce: number
) {
  const d1 = hmacInt(serverSeed, clientSeed, nonce, 6, 0) + 1;
  const d2 = hmacInt(serverSeed, clientSeed, nonce, 6, 1) + 1;
  const d3 = hmacInt(serverSeed, clientSeed, nonce, 6, 2) + 1;
  const dice = [d1, d2, d3];
  const total = d1 + d2 + d3;
  const isTriple = d1 === d2 && d2 === d3;

  let multiplier = 0;
  const norm = betType.toLowerCase();
  if (norm === 'small') {
    if (!isTriple && total >= 4 && total <= 10) multiplier = 2;
  } else if (norm === 'big') {
    if (!isTriple && total >= 11 && total <= 17) multiplier = 2;
  } else if (norm === 'odd') {
    if (!isTriple && total % 2 === 1) multiplier = 2;
  } else if (norm === 'even') {
    if (!isTriple && total % 2 === 0) multiplier = 2;
  } else if (norm === 'any_triple') {
    if (isTriple) multiplier = 31;
  } else if (norm.startsWith('total_')) {
    const target = Number(norm.slice(6));
    if (Number.isInteger(target) && SIC_BO_TOTAL_MULT[target] && total === target) {
      multiplier = SIC_BO_TOTAL_MULT[target];
    }
  } else if (norm.startsWith('single_')) {
    const face = Number(norm.slice(7));
    if (face >= 1 && face <= 6) {
      const hits = dice.filter((d) => d === face).length;
      if (hits === 1) multiplier = 2;
      else if (hits === 2) multiplier = 3;
      else if (hits === 3) multiplier = 4;
    }
  }

  const payout = roundMoney(stake * multiplier);
  return {
    dice,
    total,
    isTriple,
    betType: norm,
    multiplier,
    payout,
    outcome: (payout > 0 ? 'win' : 'loss') as 'win' | 'loss',
    summary: `Sic Bo: [${d1}, ${d2}, ${d3}] = ${total}${isTriple ? ' (TRIPLE)' : ''} · ${norm.toUpperCase()}`,
  };
}

// ---------------------------------------------------------------------------
// 3. Keno (1–40, draw 10)
// ---------------------------------------------------------------------------

export const KENO_PAYTABLE: Record<number, Record<number, number>> = {
  1: { 1: 3.5 },
  2: { 1: 1.5, 2: 5 },
  3: { 2: 2.5, 3: 18 },
  4: { 2: 1.5, 3: 6, 4: 45 },
  5: { 2: 1, 3: 4, 4: 15, 5: 100 },
  6: { 3: 2.5, 4: 8, 5: 40, 6: 250 },
  7: { 3: 2, 4: 5, 5: 20, 6: 100, 7: 400 },
  8: { 4: 4, 5: 12, 6: 50, 7: 200, 8: 600 },
  9: { 4: 3, 5: 8, 6: 28, 7: 110, 8: 350, 9: 800 },
  10: { 5: 6, 6: 20, 7: 70, 8: 250, 9: 600, 10: 1000 },
};

export function playKeno(
  stake: number,
  picks: number[],
  serverSeed: string,
  clientSeed: string,
  nonce: number
) {
  const uniquePicks = Array.from(new Set(picks.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 40))).slice(0, 10);
  if (uniquePicks.length < 1) {
    throw new Error('Select between 1 and 10 numbers (1–40).');
  }
  const pool = Array.from({ length: 40 }, (_, i) => i + 1);
  const drawn = fairShuffle(pool, serverSeed, clientSeed, nonce).slice(0, 10).sort((a, b) => a - b);
  const drawnSet = new Set(drawn);
  const hits = uniquePicks.filter((n) => drawnSet.has(n)).sort((a, b) => a - b);
  const table = KENO_PAYTABLE[uniquePicks.length] || {};
  const multiplier = table[hits.length] || 0;
  const payout = roundMoney(stake * multiplier);
  return {
    picks: uniquePicks.sort((a, b) => a - b),
    drawn,
    hits,
    hitCount: hits.length,
    multiplier,
    payout,
    outcome: (payout > 0 ? 'win' : 'loss') as 'win' | 'loss',
    summary: `Keno: ${hits.length}/${uniquePicks.length} hits (${multiplier}×)`,
  };
}

// ---------------------------------------------------------------------------
// 4. Plinko (8 / 12 / 16 rows · low / medium / high risk)
// ---------------------------------------------------------------------------

export const PLINKO_MULTIPLIERS: Record<string, Record<number, number[]>> = {
  low: {
    8: [5.6, 2.1, 1.1, 1, 0.5, 1, 1.1, 2.1, 5.6],
    12: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
    16: [16, 9, 2, 1.4, 1.4, 1.2, 1.1, 1, 0.5, 1, 1.1, 1.2, 1.4, 1.4, 2, 9, 16],
  },
  medium: {
    8: [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13],
    12: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
    16: [110, 41, 10, 5, 3, 1.5, 1, 0.5, 0.3, 0.5, 1, 1.5, 3, 5, 10, 41, 110],
  },
  high: {
    8: [29, 4, 1.5, 0.3, 0.2, 0.3, 1.5, 4, 29],
    12: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
    16: [500, 130, 26, 9, 4, 2, 0.2, 0.2, 0.2, 0.2, 0.2, 2, 4, 9, 26, 130, 500],
  },
};

export function playPlinko(
  stake: number,
  rowsRaw: number,
  riskRaw: string,
  serverSeed: string,
  clientSeed: string,
  nonce: number
) {
  const rows = rowsRaw === 16 ? 16 : rowsRaw === 12 ? 12 : 8;
  const risk = riskRaw === 'high' ? 'high' : riskRaw === 'medium' ? 'medium' : 'low';
  const path: Array<0 | 1> = [];
  let bucket = 0;
  for (let i = 0; i < rows; i += 1) {
    const dir = hmacFloat(serverSeed, clientSeed, nonce, i) < 0.5 ? 0 : 1;
    path.push(dir);
    bucket += dir;
  }
  const table = PLINKO_MULTIPLIERS[risk][rows];
  const multiplier = table[bucket] ?? 0;
  const payout = roundMoney(stake * multiplier);
  return {
    rows,
    risk,
    path,
    bucket,
    multiplier,
    payout,
    outcome: (payout >= stake ? 'win' : 'loss') as 'win' | 'loss',
    summary: `Plinko (${rows} rows · ${risk}): slot #${bucket + 1} → ${multiplier}×`,
  };
}

// ---------------------------------------------------------------------------
// 5. Mines 5x5
// ---------------------------------------------------------------------------

export function computeMinesMultiplier(minesCount: number, revealedSafe: number): number {
  if (revealedSafe <= 0) return 1.0;
  const totalTiles = 25;
  const safeTiles = totalTiles - minesCount;
  if (revealedSafe > safeTiles) return 1.0;
  let prob = 1;
  for (let i = 0; i < revealedSafe; i += 1) {
    prob *= (safeTiles - i) / (totalTiles - i);
  }
  // 3% house edge
  const fair = 0.97 / Math.max(1e-9, prob);
  return Math.max(1.01, Math.round(fair * 100) / 100);
}

export function generateMinesBoard(minesCountRaw: number, serverSeed: string, clientSeed: string, nonce: number): number[] {
  const minesCount = Math.max(1, Math.min(24, Math.floor(minesCountRaw)));
  const tiles = Array.from({ length: 25 }, (_, i) => i);
  return fairShuffle(tiles, serverSeed, clientSeed, nonce).slice(0, minesCount).sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// 6. Video Poker (Jacks or Better)
// ---------------------------------------------------------------------------

export const POKER_PAYTABLE: Record<string, number> = {
  'Royal Flush': 250,
  'Straight Flush': 50,
  'Four of a Kind': 25,
  'Full House': 9,
  'Flush': 6,
  'Straight': 4,
  'Three of a Kind': 3,
  'Two Pair': 2,
  'Jacks or Better': 1,
  'High Card': 0,
};

export function evaluateJacksOrBetter(hand: PlayingCard[]): { handName: string; multiplier: number } {
  const values = hand.map((c) => RANK_ORDER[c.rank] || 0).sort((a, b) => a - b);
  const suits = hand.map((c) => c.suit);
  const isFlush = suits.every((s) => s === suits[0]);
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  const freq = Array.from(counts.values()).sort((a, b) => b - a);
  const isWheel = values[0] === 2 && values[1] === 3 && values[2] === 4 && values[3] === 5 && values[4] === 14;
  const isStraight =
    isWheel ||
    (new Set(values).size === 5 && values[4] - values[0] === 4);

  if (isFlush && isStraight && values[0] === 10 && values[4] === 14) {
    return { handName: 'Royal Flush', multiplier: POKER_PAYTABLE['Royal Flush'] };
  }
  if (isFlush && isStraight) return { handName: 'Straight Flush', multiplier: POKER_PAYTABLE['Straight Flush'] };
  if (freq[0] === 4) return { handName: 'Four of a Kind', multiplier: POKER_PAYTABLE['Four of a Kind'] };
  if (freq[0] === 3 && freq[1] === 2) return { handName: 'Full House', multiplier: POKER_PAYTABLE['Full House'] };
  if (isFlush) return { handName: 'Flush', multiplier: POKER_PAYTABLE['Flush'] };
  if (isStraight) return { handName: 'Straight', multiplier: POKER_PAYTABLE['Straight'] };
  if (freq[0] === 3) return { handName: 'Three of a Kind', multiplier: POKER_PAYTABLE['Three of a Kind'] };
  if (freq[0] === 2 && freq[1] === 2) return { handName: 'Two Pair', multiplier: POKER_PAYTABLE['Two Pair'] };
  if (freq[0] === 2) {
    for (const [val, cnt] of counts.entries()) {
      if (cnt === 2 && val >= 11) {
        return { handName: 'Jacks or Better', multiplier: POKER_PAYTABLE['Jacks or Better'] };
      }
    }
  }
  return { handName: 'High Card', multiplier: 0 };
}

// ---------------------------------------------------------------------------
// 7. Existing HTML5 Games — Server-Authoritative Outcomes
// ---------------------------------------------------------------------------

const SLOT_SYMBOLS: Record<string, Array<{ s: string; w: number; m3: number }>> = {
  'cg-golden7': [
    { s: '7️⃣', w: 5, m3: 25 },
    { s: '💎', w: 9, m3: 14 },
    { s: '👑', w: 12, m3: 9 },
    { s: '🔔', w: 18, m3: 5 },
    { s: '⭐', w: 22, m3: 3.5 },
    { s: '🍒', w: 34, m3: 2 },
  ],
  'cg-fruits': [
    { s: '🌟', w: 6, m3: 22 },
    { s: '🍉', w: 12, m3: 10 },
    { s: '🍇', w: 16, m3: 7 },
    { s: '🍊', w: 20, m3: 4.5 },
    { s: '🍋', w: 22, m3: 3 },
    { s: '🍒', w: 24, m3: 2 },
  ],
  'cg-lion': [
    { s: '🦁', w: 5, m3: 28 },
    { s: '👑', w: 10, m3: 14 },
    { s: '🐘', w: 14, m3: 9 },
    { s: '🦒', w: 18, m3: 5.5 },
    { s: '🦓', w: 24, m3: 3.5 },
    { s: '💎', w: 29, m3: 2 },
  ],
};

const PAYLINES: Array<Array<[number, number]>> = [
  [[0, 0], [0, 1], [0, 2]],
  [[1, 0], [1, 1], [1, 2]],
  [[2, 0], [2, 1], [2, 2]],
  [[0, 0], [1, 1], [2, 2]],
  [[2, 0], [1, 1], [0, 2]],
];

export function playServerSlot(gameId: string, stake: number, serverSeed: string, clientSeed: string, nonce: number) {
  const table = SLOT_SYMBOLS[gameId] || SLOT_SYMBOLS['cg-golden7'];
  const totalWeight = table.reduce((s, item) => s + item.w, 0);
  const pick = (cursor: number) => {
    let r = hmacFloat(serverSeed, clientSeed, nonce, cursor) * totalWeight;
    for (const item of table) {
      r -= item.w;
      if (r <= 0) return item;
    }
    return table[table.length - 1];
  };
  const grid: string[][] = [];
  let c = 0;
  for (let row = 0; row < 3; row += 1) {
    const r: string[] = [];
    for (let col = 0; col < 3; col += 1) {
      r.push(pick(c++).s);
    }
    grid.push(r);
  }
  const winningLines: number[] = [];
  let totalMult = 0;
  PAYLINES.forEach((line, idx) => {
    const syms = line.map(([r, col]) => grid[r][col]);
    if (syms[0] === syms[1] && syms[1] === syms[2]) {
      const def = table.find((t) => t.s === syms[0]);
      if (def) {
        winningLines.push(idx);
        totalMult += def.m3;
      }
    }
  });
  const multiplier = Math.round(totalMult * 100) / 100;
  const payout = roundMoney(stake * multiplier);
  return {
    grid,
    winningLines,
    multiplier,
    payout,
    outcome: (payout > 0 ? 'win' : 'loss') as 'win' | 'loss',
    summary: payout > 0 ? `Slot win: ${winningLines.length} line(s) (${multiplier}×)` : 'Slot spin: no winning lines',
  };
}

const ROULETTE_REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export function playServerRoulette(
  bets: Array<{ target: string; amount: number }>,
  serverSeed: string,
  clientSeed: string,
  nonce: number
) {
  const winningNumber = hmacInt(serverSeed, clientSeed, nonce, 37, 0);
  const color = winningNumber === 0 ? 'green' : ROULETTE_REDS.has(winningNumber) ? 'red' : 'black';
  let totalStake = 0;
  let payout = 0;
  for (const b of bets) {
    const amt = Number(b.amount || 0);
    if (amt <= 0) continue;
    totalStake += amt;
    const t = String(b.target || '').toLowerCase();
    if (t === `num_${winningNumber}` || t === String(winningNumber)) payout += amt * 36;
    else if (t === 'red' && color === 'red') payout += amt * 2;
    else if (t === 'black' && color === 'black') payout += amt * 2;
    else if (t === 'even' && winningNumber > 0 && winningNumber % 2 === 0) payout += amt * 2;
    else if (t === 'odd' && winningNumber > 0 && winningNumber % 2 === 1) payout += amt * 2;
    else if (t === 'low' && winningNumber >= 1 && winningNumber <= 18) payout += amt * 2;
    else if (t === 'high' && winningNumber >= 19 && winningNumber <= 36) payout += amt * 2;
    else if (t === 'dozen1' && winningNumber >= 1 && winningNumber <= 12) payout += amt * 3;
    else if (t === 'dozen2' && winningNumber >= 13 && winningNumber <= 24) payout += amt * 3;
    else if (t === 'dozen3' && winningNumber >= 25 && winningNumber <= 36) payout += amt * 3;
  }
  payout = roundMoney(payout);
  const multiplier = totalStake > 0 ? Math.round((payout / totalStake) * 100) / 100 : 0;
  return {
    winningNumber,
    color,
    totalStake: roundMoney(totalStake),
    multiplier,
    payout,
    outcome: (payout > 0 ? 'win' : 'loss') as 'win' | 'loss',
    summary: `Roulette: landed ${winningNumber} (${color.toUpperCase()})`,
  };
}

const WHEEL_SEGMENTS = [0, 0.5, 1, 1.5, 0, 2, 0.5, 3, 0, 5, 1, 20];

export function playServerWheel(stake: number, serverSeed: string, clientSeed: string, nonce: number) {
  const segmentIndex = hmacInt(serverSeed, clientSeed, nonce, WHEEL_SEGMENTS.length, 0);
  const multiplier = WHEEL_SEGMENTS[segmentIndex];
  const payout = roundMoney(stake * multiplier);
  return {
    segmentIndex,
    multiplier,
    payout,
    outcome: (payout >= stake ? 'win' : 'loss') as 'win' | 'loss',
    summary: `Lucky Wheel: landed ${multiplier}×`,
  };
}

export function verifyProvablyFairOutcome(input: {
  gameId: string;
  serverSeed: string;
  serverSeedHash?: string;
  clientSeed: string;
  nonce: number;
  params?: Record<string, unknown>;
}) {
  const computedHash = hashServerSeed(input.serverSeed);
  const hashMatches = input.serverSeedHash ? computedHash === input.serverSeedHash : true;
  const g = input.gameId;
  const p = input.params || {};
  let result: unknown;
  if (g === 'cg-aviator' || g === 'cg-jetx') {
    result = { crashPoint: generateCrashPoint(input.serverSeed, input.clientSeed, input.nonce) };
  } else if (g === 'cg-baccarat') {
    result = playBaccarat(1, 'player', input.serverSeed, input.clientSeed, input.nonce);
  } else if (g === 'cg-sicbo') {
    result = playSicBo(1, String(p.betType || 'small'), input.serverSeed, input.clientSeed, input.nonce);
  } else if (g === 'cg-keno') {
    const picks = Array.isArray(p.picks) ? p.picks.map(Number) : [1, 2, 3, 4, 5];
    result = playKeno(1, picks, input.serverSeed, input.clientSeed, input.nonce);
  } else if (g === 'cg-plinko') {
    result = playPlinko(1, Number(p.rows || 12), String(p.risk || 'medium'), input.serverSeed, input.clientSeed, input.nonce);
  } else if (g === 'cg-mines') {
    result = { minePositions: generateMinesBoard(Number(p.minesCount || 3), input.serverSeed, input.clientSeed, input.nonce) };
  } else if (g === 'cg-poker') {
    const deck = fairShuffle(createStandardDeck(), input.serverSeed, input.clientSeed, input.nonce);
    result = { initialHand: deck.slice(0, 5), drawCards: deck.slice(5, 10) };
  } else if (g === 'cg-roulette') {
    result = { winningNumber: hmacInt(input.serverSeed, input.clientSeed, input.nonce, 37, 0) };
  } else if (g === 'cg-wheel') {
    result = playServerWheel(1, input.serverSeed, input.clientSeed, input.nonce);
  } else if (g === 'cg-golden7' || g === 'cg-fruits' || g === 'cg-lion') {
    result = playServerSlot(g, 1, input.serverSeed, input.clientSeed, input.nonce);
  } else if (g === 'cg-blackjack') {
    const deck = fairShuffle(createStandardDeck(), input.serverSeed, input.clientSeed, input.nonce);
    result = { firstCards: deck.slice(0, 6) };
  } else {
    result = { digest: hmacDigest(input.serverSeed, input.clientSeed, input.nonce, 0) };
  }
  return {
    ok: true,
    gameId: g,
    computedHash,
    hashMatches,
    clientSeed: input.clientSeed,
    nonce: input.nonce,
    result,
  };
}
