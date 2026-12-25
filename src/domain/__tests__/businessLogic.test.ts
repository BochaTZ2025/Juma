import { describe, expect, it } from 'vitest';
import {
  ACTIVE_COUNTRIES,
  AviatorLogic,
  CashoutHelper,
  CountryHelper,
  CurrencyConverter,
  Cut1Helper,
  DEFAULT_PAYOUT_CONFIG,
  MarketViewHelper,
  MatchFilterHelper,
  MatchTimeFormatter,
  OddsFormatter,
  PAYMENT_LOGOS,
  PaymentRouting,
  PayoutCalculator,
  ScoreFormatter,
  StatementHelper,
  StringsDict,
  SystemBetCalculator,
  TicketCodeHelper,
  TimeFormatter,
  TwoUpHelper,
  getCountryByCode,
  getCountryFlag,
  getPaymentLogoUrl,
} from '../businessLogic';
import { localEngine } from '../../data/localEngine';
import { validateKycDocumentFormat } from '../jackpotAndPromos';
import {
  mergeMatchMarkets,
  normalizeTeamKey,
  parseFanlinePayload,
  parsePinnOddsBundle,
  parseSportScoreMatches,
  parseSportsApiProPayload,
  sanitizeLiveMarkets,
} from '../../data/remoteClients';
import {
  extractDecimalPrice,
  is1x2MarketVariant,
  nonDestructiveMergeMarkets,
  normalize1x2Market,
} from '../../data/normalizeLiveOdds';
import { safeReadJson } from '../../utils/safeFetch';
import {
  BetMode,
  Lang,
  type BetRow,
  type MatchRow,
  type Selection,
  isSessionAdmin,
  isSuperAdminSession,
} from '../types';

const makeSel = (matchId: string, price: number, label = '1', marketName = '1X2'): Selection => ({
  oddId: `${matchId}-${label}`,
  matchId,
  matchLabel: `Team A vs Team B (${matchId})`,
  marketName,
  label,
  price,
  kickoff: null,
});

describe('PayoutCalculator & SystemBetCalculator', () => {
  it('computes 3-leg acca payout with win bonus and Tanzania 10% tax', () => {
    const sels = [makeSel('m1', 2.0), makeSel('m2', 2.0), makeSel('m3', 1.5)];
    const res = PayoutCalculator.calculatePayout(1000, sels, DEFAULT_PAYOUT_CONFIG);
    // totalOdds = 6.0, rawPayout = 6000, bonusPct = 3% => winBonus = 180, gross = 6180
    // tax base = 6000 - 1000 = 5000, tax = 500, final = 5680
    expect(res.totalOdds).toBe(6);
    expect(res.validLegs).toBe(3);
    expect(res.bonusPct).toBe(3);
    expect(res.winBonus).toBe(180);
    expect(res.tax).toBe(500);
    expect(res.payout).toBe(5680);
  });

  it('computes Free Bet payout excluding stake from return', () => {
    const sels = [makeSel('m1', 2.5), makeSel('m2', 2.0)];
    const res = PayoutCalculator.calculatePayout(1000, sels, DEFAULT_PAYOUT_CONFIG, false, 1000);
    // totalOdds = 5.0 => rawPayout = 1000 * (5 - 1) = 4000, tax = 10% of 4000 = 400 => 3600
    expect(res.rawPayout).toBe(4000);
    expect(res.winBonus).toBe(0);
    expect(res.tax).toBe(400);
    expect(res.payout).toBe(3600);
  });

  it('computes System 2/3 combinations and average payout', () => {
    const sels = [makeSel('m1', 2.0), makeSel('m2', 2.0), makeSel('m3', 2.0)];
    const opts = SystemBetCalculator.optionsFor(sels);
    expect(opts).toHaveLength(1);
    expect(opts[0]).toMatchObject({ k: 2, n: 3, combinations: 3 });

    const sys = SystemBetCalculator.calculateSystemPayout(3000, sels, 2, DEFAULT_PAYOUT_CONFIG);
    // 3 combos * (1000 stake * 4.0 odds) = 12000 raw, tax = (12000 - 3000)*0.1 = 900 => 11100
    expect(sys.rawPayout).toBe(12000);
    expect(sys.tax).toBe(900);
    expect(sys.payout).toBe(11100);
  });
});

describe('CashoutHelper, Cut1Helper & TwoUpHelper', () => {
  const baseBet: BetRow = {
    id: 'bet-1',
    betCode: 'WP1234',
    verificationCode: 'TZ12345678901',
    countryPrefix: 'TZ',
    holderLabel: '+255 71***001',
    status: 'pending',
    stake: 2000,
    totalOdds: 6.0,
    potentialPayout: 12000,
    bonusPct: 0,
    winBonus: 0,
    taxRate: 10,
    taxAmount: 1000,
    finalPayout: 11000,
    payout: 0,
    betMode: 'MULTIPLE',
    systemK: null,
    freeBetAmount: 0,
    cashedOutAmount: null,
    placedAt: new Date().toISOString(),
    settledAt: null,
    legs: [
      { id: 'l1', matchId: 'm1', matchLabel: 'Simba vs Yanga', marketName: '1X2', selectionLabel: '1', price: 2.0, result: 'won' },
      { id: 'l2', matchId: 'm2', matchLabel: 'Arsenal vs Chelsea', marketName: '1X2', selectionLabel: '1', price: 3.0, result: 'pending' },
    ],
  };

  it('produces eligible cashout quote higher when pending live leg is leading', () => {
    const liveMap = new Map<string, MatchRow>([
      [
        'm2',
        {
          id: 'm2',
          kickoff: new Date().toISOString(),
          status: 'live',
          homeScore: 2,
          awayScore: 0,
          liveMinute: 68,
          livePeriod: '2H',
          league: { id: 'epl', name: 'Premier League', country: 'England', sport: { slug: 'football', name: 'Football' } },
          home: { name: 'Arsenal', shortName: 'ARS' },
          away: { name: 'Chelsea', shortName: 'CHE' },
          markets: [
            {
              id: 'm2-1x2',
              code: '1X2',
              name: '1X2',
              odds: [
                { id: 'm2-1', label: '1', price: 1.25, status: 'active' },
                { id: 'm2-x', label: 'X', price: 5.5, status: 'active' },
                { id: 'm2-2', label: '2', price: 11.0, status: 'active' },
              ],
            },
          ],
          stats: null,
        },
      ],
    ]);
    const quote = CashoutHelper.quoteForBet(baseBet, liveMap);
    expect(quote.eligible).toBe(true);
    expect(quote.wonLegs).toBe(1);
    expect(quote.amount).toBeGreaterThan(2000);
    expect(quote.amount).toBeLessThan(baseBet.finalPayout);
  });

  it('validates Cut-1 5+ legs eligibility and triggers refund on single lost leg', () => {
    const five = [1, 2, 3, 4, 5].map((i) => makeSel(`m${i}`, 1.4));
    expect(Cut1Helper.isTicketEligible(five)).toBe(true);
    expect(Cut1Helper.isTicketEligible(five.slice(0, 4))).toBe(false);

    const settledLegs = [
      { result: 'won', price: 1.5 },
      { result: 'won', price: 1.4 },
      { result: 'won', price: 1.8 },
      { result: 'won', price: 1.6 },
      { result: 'lost', price: 2.1 },
    ];
    expect(Cut1Helper.shouldTriggerRefund(settledLegs)).toBe(true);
    expect(Cut1Helper.shouldTriggerRefund([...settledLegs.slice(0, 3), { result: 'lost', price: 1.5 }, { result: 'lost', price: 2.1 }])).toBe(false);
  });

  it('triggers 2-Up Early Payout when selected 1X2 team leads by 2+ goals', () => {
    expect(TwoUpHelper.triggersEarlyPayout('1X2', '1', 2, 0)).toBe(true);
    expect(TwoUpHelper.triggersEarlyPayout('1X2', '1', 2, 1)).toBe(false);
    expect(TwoUpHelper.triggersEarlyPayout('1X2', '2', 1, 3)).toBe(true);
    expect(TwoUpHelper.triggersEarlyPayout('Over/Under 2.5', 'Over 2.5', 3, 0)).toBe(false);
  });
});

describe('OddsFormatter, Country Trust, CurrencyConverter & KYC Validator', () => {
  it('formats odds across decimal, fractional, and american formats', () => {
    expect(OddsFormatter.format(2.5, 'decimal')).toBe('2.50');
    expect(OddsFormatter.format(2.5, 'fractional')).toBe('3/2');
    expect(OddsFormatter.format(2.5, 'american')).toBe('+150');
    expect(OddsFormatter.format(1.5, 'american')).toBe('-200');
  });

  it('produces country-specific trust badges and payout statements', () => {
    expect(CountryHelper.trustedBadge('TZ', Lang.EN)).toContain('Tanzania');
    expect(CountryHelper.trustedBadge('GB', Lang.EN)).toContain('United Kingdom');
    expect(CountryHelper.trustedStatement('TZ', 'TZS', Lang.EN)).toContain('Mobile Money');
    expect(CountryHelper.trustedStatement('US', 'USD', Lang.EN)).toContain('Mastercard & Visa');
    expect(CountryHelper.trustedStatement('US', 'USD', Lang.EN)).toContain('USD');
  });

  it('converts TZS, UGX, and USD cleanly for multi-currency reporting', () => {
    expect(CurrencyConverter.convertFromTzs(1000, 'TZS')).toBe(1000);
    expect(CurrencyConverter.convertFromTzs(1000, 'UGX')).toBe(1420);
    expect(CurrencyConverter.convert(2700, 'TZS', 'USD')).toBeCloseTo(1, 1);
  });

  it('validates TZ NIDA, UG NIN, and Passport formats', () => {
    expect(validateKycDocumentFormat('national_id', '19900101123450000123').valid).toBe(true);
    expect(validateKycDocumentFormat('national_id', 'CM90012345ABCD').valid).toBe(true);
    expect(validateKycDocumentFormat('national_id', '123').valid).toBe(false);
    expect(validateKycDocumentFormat('passport', 'AB123456').valid).toBe(true);
    expect(validateKycDocumentFormat('passport', '12').valid).toBe(false);
  });
});

describe('Sportsbook Hierarchy, Time Windows & Exact Receipt Timestamp', () => {
  it('filters upcoming matches within 1h and 3h windows accurately', () => {
    const now = Date.parse('2026-12-12T12:00:00.000Z');
    const makeMatch = (id: string, offsetMin: number, status = 'scheduled'): MatchRow => ({
      id,
      kickoff: new Date(now + offsetMin * 60_000).toISOString(),
      status,
      homeScore: 0,
      awayScore: 0,
      liveMinute: null,
      livePeriod: null,
      league: { id: 'epl', name: 'Premier League', country: 'England', sport: { slug: 'football', name: 'Football' } },
      home: { name: 'Arsenal', shortName: 'ARS' },
      away: { name: 'Chelsea', shortName: 'CHE' },
      markets: [],
      stats: null,
    });
    const list = [
      makeMatch('m30', 30),
      makeMatch('m120', 120),
      makeMatch('m300', 300),
      makeMatch('mft', -90, 'finished'),
    ];
    expect(MatchFilterHelper.upcomingWindow(list, '1h', now).map((m) => m.id)).toEqual(['m30']);
    expect(MatchFilterHelper.upcomingWindow(list, '3h', now).map((m) => m.id)).toEqual(['m30', 'm120']);
    expect(MatchFilterHelper.isFinished(list[3])).toBe(true);
    expect(MatchFilterHelper.isFinished(list[0])).toBe(false);
  });

  it('matches GG/NG and BTTS market codes and formats exact receipt timestamp with seconds and EAT', () => {
    expect(MarketViewHelper.matchesCode('GG/NG', 'BTTS')).toBe(true);
    expect(MarketViewHelper.matchesCode('BTTS', 'GG/NG')).toBe(true);
    const formatted = TimeFormatter.exactReceiptTime('2026-12-12T15:05:09.000Z');
    expect(formatted).toContain(':09 EAT (UTC+3)');
    expect(formatted).toContain('18:05:09');
  });
});

describe('Country Expansion & Abliner Deposit Method Rules', () => {
  it('allows USSD Push and Mastercard for Tanzania and Uganda only', () => {
    expect(ACTIVE_COUNTRIES.length).toBeGreaterThanOrEqual(8);
    expect(PaymentRouting.supportsUssdPush('TZ')).toBe(true);
    expect(PaymentRouting.supportsUssdPush('UG')).toBe(true);
    expect(PaymentRouting.availableDepositMethods('TZ')).toEqual(['ussd', 'card']);
    expect(PaymentRouting.availableDepositMethods('UG')).toEqual(['ussd', 'card']);
  });

  it('restricts Kenya, Rwanda, Nigeria, Ghana, South Africa, and International to Mastercard only', () => {
    for (const code of ['KE', 'RW', 'NG', 'GH', 'ZA', 'US'] as const) {
      expect(PaymentRouting.supportsUssdPush(code)).toBe(false);
      expect(PaymentRouting.availableDepositMethods(code)).toEqual(['card']);
      const resolved = PaymentRouting.resolveDepositRouting('0712345678', getCountryByCode(code), 'ussd');
      expect(resolved.method).toBe('card');
      expect(resolved.gateway).toBe('ABLINER');
    }
  });

  it('normalizes phone numbers for newly added and worldwide countries', () => {
    expect(CountryHelper.normalizePhoneForCountry('0712 345 678', getCountryByCode('KE'))).toBe('254712345678');
    expect(CountryHelper.normalizePhoneForCountry('0803 123 4567', getCountryByCode('NG'))).toBe('2348031234567');
    expect(CountryHelper.normalizePhoneForCountry('0782 123 456', getCountryByCode('RW'))).toBe('250782123456');
    expect(CountryHelper.normalizePhoneForCountry('07700 900123', getCountryByCode('GB'))).toBe('447700900123');
    expect(CountryHelper.normalizePhoneForCountry('0151 23456789', getCountryByCode('DE'))).toBe('4915123456789');
    expect(CountryHelper.normalizePhoneForCountry('98765 43210', getCountryByCode('IN'))).toBe('919876543210');
    expect(CountryHelper.normalizePhoneForCountry('11 98765 4321', getCountryByCode('BR'))).toBe('5511987654321');
  });

  it('saves chosen worldwide country and custom currency on signup and computes matching limits', () => {
    expect(ACTIVE_COUNTRIES.length).toBeGreaterThanOrEqual(45);
    const deUsd = localEngine.signUp('01512345678', '4321', '4321', '', true, 'DE', 'USD');
    expect(deUsd.country).toBe('DE');
    expect(deUsd.currency).toBe('USD');
    expect(localEngine.getWallet()?.country).toBe('DE');
    expect(localEngine.getWallet()?.currency).toBe('USD');
    expect(localEngine.getCountryLimits('DE', 'USD').minBet).toBe(1);

    const gbGbp = localEngine.signUp('07700900456', '4321', '4321', '', true, 'GB', 'GBP');
    expect(gbGbp.country).toBe('GB');
    expect(gbGbp.currency).toBe('GBP');
    expect(localEngine.getVouchers()[0]?.amount).toBe(1);
    expect(localEngine.getCountryLimits('GB', 'GBP').minDeposit).toBe(2);
  });
});

describe('SportsAPI Pro V2 + V4 Parser', () => {
  it('parses V4 leagues, matches, and best bookmaker odds (odds/max) with proper nations and expanded markets', () => {
    const rows = parseSportsApiProPayload({
      configured: true,
      leagues: [
        { id: 3, name: 'NBC Premier League', categoryName: 'Tanzania', sportId: 1 },
        { id: 42, name: 'NBA', categoryName: 'USA', sportId: 2 },
      ],
      v4Matches: [
        {
          id: 9798283,
          homeTeam: 'Young Africans',
          homeTeamAbbr: 'YAN',
          awayTeam: 'Simba SC',
          awayTeamAbbr: 'SIM',
          matchDate: '2026-12-13 16:00:00+00',
          status: null,
          inplay: false,
          sportSlug: 'football',
          leagueId: 3,
        },
        {
          id: 9798284,
          homeTeam: 'LA Lakers',
          awayTeam: 'Boston Celtics',
          matchDate: '2026-12-13 21:00:00+00',
          inplay: true,
          homeScore: 54,
          awayScore: 51,
          sportSlug: 'basketball',
          leagueId: 42,
        },
      ],
      v4OddsMax: {
        '9798283': {
          '100': { odds: [{ o1: 2.15, oX: 3.2, o2: 3.45, bid: 170, bookie_name: 'Stake.com' }] },
        },
        '9798284': {
          '100': { odds: [{ o1: 1.82, o2: 2.02 }] },
        },
      },
      v2Feeds: {
        tennisLive: [
          {
            id: 15988472,
            homeTeam: { id: 1, name: 'Jack Clements' },
            awayTeam: { id: 2, name: 'Robin Eldin' },
            homeScore: { current: 1, period1: 7, point: '40' },
            awayScore: { current: 0, period1: 5, point: '15' },
            status: { type: 'inprogress', description: '2nd set', code: 9 },
            tournament: {
              name: 'ATP Challenger Melbourne',
              category: { name: 'Australia', country: { name: 'Australia' } },
            },
            startTimestamp: 1775952000,
          },
        ],
      },
    });

    expect(rows).toHaveLength(3);
    const tzMatch = rows.find((r) => r.id === 'sap-9798283');
    expect(tzMatch?.league.country).toBe('Tanzania');
    expect(tzMatch?.league.name).toBe('NBC Premier League');
    expect(tzMatch?.markets.some((m) => m.code === '1X2')).toBe(true);
    expect(tzMatch?.markets.some((m) => m.code === 'GG/NG')).toBe(true);
    expect(tzMatch?.markets[0].odds[0].price).toBe(2.15);

    const nbaMatch = rows.find((r) => r.id === 'sap-9798284');
    expect(nbaMatch?.status).toBe('live');
    expect(nbaMatch?.league.sport.slug).toBe('basketball');
    expect(nbaMatch?.league.country).toBe('USA');
    expect(nbaMatch?.markets[0].code).toBe('ML');

    const tennisMatch = rows.find((r) => r.id === 'sap-15988472');
    expect(tennisMatch?.status).toBe('live');
    expect(tennisMatch?.league.sport.slug).toBe('tennis');
    expect(tennisMatch?.league.country).toBe('Australia');
    expect(tennisMatch?.livePeriod).toContain('40-15');
  });
});

describe('Real-Money Casino Logos, HTML5 Frame Ledger & Aviator Stakes', () => {
  it('assigns real /assets/img_casino_*.jpg artwork to all active casino games', () => {
    const games = localEngine.getCasinoGames();
    expect(games.length).toBeGreaterThanOrEqual(8);
    for (const game of games) {
      expect(game.imageUrl).toMatch(/^\/assets\/img_casino_[a-z0-9]+\.jpg$/);
    }
  });

  it('debits, refunds, and settles real account balance cleanly across HTML5 casino games and Aviator', () => {
    const session = localEngine.signUp('0712889900', '4321', '4321', '', true, 'TZ');
    expect(session.currency).toBe('TZS');

    // Logged in user with 0 balance cannot place stakes
    expect(() => localEngine.debitCasinoFrameStake('cg-golden7', 'Golden 777', 500)).toThrow();
    expect(() => localEngine.aviatorStart(500)).toThrow();

    // Fund account with 5,000 TZS real deposit
    const dep = localEngine.deposit(5000, 'M-Pesa', '0712889900');
    expect(dep.wallet.balance).toBe(5000);

    // Atomic frame debit + refund
    const afterDebit = localEngine.debitCasinoFrameStake('cg-roulette', 'Royal Roulette', 1000);
    expect(afterDebit).toBe(4000);
    const afterRefund = localEngine.refundCasinoStake('cg-roulette', 'Royal Roulette', 1000);
    expect(afterRefund).toBe(5000);

    // Debit + settle win
    localEngine.debitCasinoFrameStake('cg-golden7', 'Golden 777', 500);
    const afterWin = localEngine.settleCasinoFrameRound('cg-golden7', 'Golden 777', 500, 2000, 'win', 'Triple Cherry');
    expect(afterWin).toBe(6500);
    expect(localEngine.getCasinoHistory()[0]).toMatchObject({ gameId: 'cg-golden7', stake: 500, payout: 2000, outcome: 'win' });

    // Real-money Aviator start & cashout
    const started = localEngine.aviatorStart(1000);
    expect(localEngine.getWallet()?.balance).toBe(5500);
    const cashed = localEngine.aviatorCashout(started.round.id, 2.0);
    expect(cashed.payout).toBe(2000);
    expect(localEngine.getWallet()?.balance).toBe(7500);

    // Supports low-denomination currencies such as USD minBet=1 without 100-unit floor bug
    localEngine.switchUserCurrency('USD');
    const usdBal = localEngine.getWallet()!.balance;
    expect(AviatorLogic.validStake(1, 1, 5000, usdBal)).toBe(true);
    const usdRound = localEngine.aviatorStart(1);
    expect(usdRound.round.stake).toBe(1);
  });
});

describe('Basketball Live Points & Clock Formatting', () => {
  it('formats basketball quarter and countdown clock cleanly without football minute suffixes', () => {
    expect(
      MatchTimeFormatter.formatLiveClockBadge({
        liveMinute: null,
        livePeriod: '3rd quarter',
        liveClock: '04:32',
        league: { id: 'nba', name: 'NBA', country: 'USA', sport: { slug: 'basketball', name: 'Basketball' } },
      })
    ).toBe('Q3 · 04:32');

    expect(
      MatchTimeFormatter.formatCompactLiveTime({
        liveMinute: null,
        livePeriod: '2nd quarter',
        liveClock: '0:45',
        league: { id: 'nba', name: 'NBA', country: 'USA', sport: { slug: 'basketball', name: 'Basketball' } },
      })
    ).toBe('Q2 0:45');

    expect(
      MatchTimeFormatter.formatLiveClockBadge({
        liveMinute: null,
        livePeriod: 'Halftime',
        liveClock: null,
        league: { id: 'nba', name: 'NBA', country: 'USA', sport: { slug: 'basketball', name: 'Basketball' } },
      })
    ).toBe('HT');
  });

  it('extracts live basketball points, quarter breakdown, period, and remaining clock from SportsAPIPro V2', () => {
    const rows = parseSportsApiProPayload({
      configured: true,
      leagues: [],
      v4Matches: [],
      v4OddsMax: {},
      v2Feeds: {
        basketballLive: [
          {
            id: 22334455,
            homeTeam: { id: 10, name: 'Milwaukee Bucks' },
            awayTeam: { id: 11, name: 'Miami Heat' },
            homeScore: { current: 86, period1: 29, period2: 27, period3: 30 },
            awayScore: { current: 81, period1: 24, period2: 31, period3: 26 },
            status: { type: 'inprogress', description: '3rd quarter', code: 15 },
            time: { played: 448, max: 720 },
            tournament: {
              name: 'NBA',
              category: { name: 'USA', country: { name: 'USA' } },
            },
            startTimestamp: 1775952000,
          },
        ],
      },
    });

    expect(rows).toHaveLength(1);
    const bball = rows[0];
    expect(bball.status).toBe('live');
    expect(bball.homeScore).toBe(86);
    expect(bball.awayScore).toBe(81);
    expect(bball.liveMinute).toBeNull();
    expect(bball.livePeriod).toBe('Q3');
    expect(bball.liveClock).toBe('4:32');
    expect(bball.quarterScores).toEqual({
      home: [29, 27, 30],
      away: [24, 31, 26],
    });
    expect(MatchTimeFormatter.formatLiveClockBadge(bball)).toBe('Q3 · 4:32');
  });
});

describe('Responsible Gaming Limits, Cool-Off & Permanent Self-Exclusion', () => {
  it('enforces daily loss limit, cool-off, and irreversible permanent self-exclusion', () => {
    localEngine.signUp('0712998877', '4321', '4321', '', true, 'US', 'USD');
    localEngine.deposit(100, '', 'Card Deposit');

    // Enforce daily loss limit of $10
    localEngine.saveResponsibleLimits({
      dailyDepositLimit: 500,
      weeklyDepositLimit: 1000,
      dailyLossLimit: 10,
      sessionReminderMinutes: 30,
      coolOffUntil: null,
      selfExcludedUntil: null,
      permanentSelfExcluded: false,
    });
    // Simulate casino wager exceeding daily loss limit
    localEngine.debitCasinoFrameStake('cg-golden7', 'Golden 7s Deluxe', 12);
    expect(() => localEngine.debitCasinoFrameStake('cg-golden7', 'Golden 7s Deluxe', 5)).toThrow();

    // Activate cool-off -> blocks deposits
    localEngine.saveResponsibleLimits({
      ...localEngine.getResponsibleLimits(),
      coolOffUntil: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(() => localEngine.deposit(20, '', 'Card Deposit')).toThrow();

    // Activate permanent self-exclusion -> cannot be lifted
    localEngine.saveResponsibleLimits({
      ...localEngine.getResponsibleLimits(),
      permanentSelfExcluded: true,
    });
    expect(() =>
      localEngine.saveResponsibleLimits({
        ...localEngine.getResponsibleLimits(),
        permanentSelfExcluded: false,
      })
    ).toThrow();
  });
});

describe('5-Character Booking Codes', () => {
  it('generates 5-character alphanumeric booking codes with letters and digits like WXHT5', () => {
    for (let i = 0; i < 25; i++) {
      const code = TicketCodeHelper.generateBookingCode();
      expect(code).toMatch(/^[A-Z0-9]{5}$/);
      expect(code).toMatch(/[A-Z]/);
      expect(code).toMatch(/[0-9]/);
    }
  });

  it('creates and loads 5-character booking codes in localEngine even without login', () => {
    localEngine.signOut();
    const sels = [makeSel('bk-1', 1.85), makeSel('bk-2', 2.4)];
    const code = localEngine.createBookingCode(sels, 5000, false);
    expect(code).toMatch(/^[A-Z0-9]{5}$/);
    const loaded = localEngine.loadBookingCode(code.toLowerCase());
    expect(loaded).not.toBeNull();
    expect(loaded?.stake).toBe(5000);
    expect(loaded?.selections).toHaveLength(2);
  });
});

describe('Live Odds Sanitization & 2-Up Lead Suppression', () => {
  it('strips already-decided O/U 2.5 and GG/NG markets when live score is 3-4 while keeping valid markets', () => {
    const raw: MatchRow = {
      id: 'live-34',
      kickoff: new Date().toISOString(),
      status: 'live',
      homeScore: 3,
      awayScore: 4,
      liveMinute: 78,
      livePeriod: '2H',
      league: { id: 'epl', name: 'Premier League', country: 'England', sport: { slug: 'football', name: 'Football' } },
      home: { name: 'Arsenal', shortName: 'ARS' },
      away: { name: 'Liverpool', shortName: 'LIV' },
      markets: [
        {
          id: 'm-1x2',
          code: '1X2',
          name: '1X2',
          odds: [
            { id: 'o1', label: '1', price: 4.5, status: 'open' },
            { id: 'ox', label: 'X', price: 4.2, status: 'open' },
            { id: 'o2', label: '2', price: 1.55, status: 'open' },
          ],
        },
        {
          id: 'm-ou25',
          code: 'O/U 2.5',
          name: 'Total Goals O/U 2.5',
          odds: [
            { id: 'ov25', label: 'Over 2.5', price: 1.05, status: 'open' },
            { id: 'un25', label: 'Under 2.5', price: 9.5, status: 'open' },
          ],
        },
        {
          id: 'm-ou75',
          code: 'O/U 7.5',
          name: 'Total Goals O/U 7.5',
          odds: [
            { id: 'ov75', label: 'Over 7.5', price: 1.85, status: 'open' },
            { id: 'un75', label: 'Under 7.5', price: 1.92, status: 'open' },
          ],
        },
        {
          id: 'm-btts',
          code: 'GG/NG',
          name: 'Both Teams to Score (GG/NG)',
          odds: [
            { id: 'gg', label: 'GG (Yes)', price: 1.02, status: 'open' },
            { id: 'ng', label: 'NG (No)', price: 12.0, status: 'open' },
          ],
        },
      ],
      stats: null,
    };

    const clean = sanitizeLiveMarkets(raw);
    const codes = clean.markets.map((m) => m.code);
    expect(codes).toContain('1X2');
    expect(codes).toContain('O/U 7.5');
    expect(codes).not.toContain('O/U 2.5');
    expect(codes).not.toContain('GG/NG');
  });

  it('keeps markets empty on unfed live matches instead of fabricating fallback odds', () => {
    const rows = parseSportsApiProPayload({
      configured: true,
      leagues: [],
      v4Matches: [],
      v4OddsMax: {},
      v2Feeds: {
        footballLive: [
          {
            id: 778899,
            homeTeam: { id: 1, name: 'Simba SC' },
            awayTeam: { id: 2, name: 'Azam FC' },
            homeScore: { current: 3 },
            awayScore: { current: 4 },
            status: { type: 'inprogress', description: '2nd half' },
            tournament: { name: 'NBC Premier League', category: { name: 'Tanzania', country: { name: 'Tanzania' } } },
          },
        ],
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].markets).toEqual([]);
  });

  it('disables 2-Up offer and early payout on live matches already leading by 2+ goals', () => {
    expect(TwoUpHelper.canOfferOnMatch({ status: 'live', homeScore: 2, awayScore: 0 }, '1X2', '1')).toBe(false);
    expect(TwoUpHelper.canOfferOnMatch({ status: 'live', homeScore: 0, awayScore: 3 }, '1X2', '2')).toBe(false);
    expect(TwoUpHelper.canOfferOnMatch({ status: 'live', homeScore: 1, awayScore: 0 }, '1X2', '1')).toBe(true);
    expect(TwoUpHelper.canOfferOnMatch({ status: 'scheduled', homeScore: 0, awayScore: 0 }, '1X2', '1')).toBe(true);

    localEngine.signUp('0712776655', '4321', '4321', '', true, 'TZ');
    localEngine.deposit(10000, 'M-Pesa', '0712776655');

    const live2UpMatch: MatchRow = {
      id: 'live-2up-m1',
      kickoff: new Date().toISOString(),
      status: 'live',
      homeScore: 2,
      awayScore: 0,
      liveMinute: 62,
      livePeriod: '2H',
      league: { id: 'epl', name: 'Premier League', country: 'England', sport: { slug: 'football', name: 'Football' } },
      home: { name: 'Arsenal', shortName: 'ARS' },
      away: { name: 'Everton', shortName: 'EVE' },
      markets: [
        {
          id: 'm1-1x2',
          code: '1X2',
          name: '1X2',
          odds: [
            { id: 'm1-o1', label: '1', price: 1.15, status: 'open' },
            { id: 'm1-ox', label: 'X', price: 7.5, status: 'open' },
            { id: 'm1-o2', label: '2', price: 14.0, status: 'open' },
          ],
        },
      ],
      stats: null,
    };
    localEngine.mergeRemoteMatches([live2UpMatch]);

    const bet = localEngine.placeBet(
      1000,
      [
        {
          oddId: 'm1-o1',
          matchId: 'live-2up-m1',
          matchLabel: 'Arsenal vs Everton',
          marketName: '1X2',
          label: '1',
          price: 1.15,
          kickoff: live2UpMatch.kickoff,
        },
      ],
      BetMode.SINGLE,
      null,
      null
    );
    expect(bet.legs[0].twoUpEligible).toBe(false);

    localEngine.tickLiveMatchesAndSettle();
    const afterTick = localEngine.getBets().find((b) => b.id === bet.id);
    expect(afterTick?.legs[0].earlyPayout2Up).toBeFalsy();
    expect(afterTick?.status).toBe('pending');
  });
});

describe('Admin RBAC, Match Voiding, Exact Score Settlement & FX Overrides', () => {
  it('enforces staff RBAC roles vs Super Admin permissions cleanly', () => {
    const base = { userId: 'u-1', phone: '255712000111', country: 'TZ', currency: 'TZS' };
    expect(isSessionAdmin({ ...base, roles: ['user'] })).toBe(false);
    expect(isSuperAdminSession({ ...base, roles: ['user'] })).toBe(false);

    for (const staffRole of ['trader', 'finance', 'support']) {
      expect(isSessionAdmin({ ...base, roles: ['user', staffRole] })).toBe(true);
      expect(isSuperAdminSession({ ...base, roles: ['user', staffRole] })).toBe(false);
    }

    expect(isSessionAdmin({ ...base, roles: ['user', 'admin'] })).toBe(true);
    expect(isSuperAdminSession({ ...base, roles: ['user', 'admin'] })).toBe(true);
    expect(isSuperAdminSession({ userId: 'u-root', phone: '255626615508', country: 'TZ', currency: 'TZS', roles: ['user'] })).toBe(true);
  });

  it('settles exact match scores and voids single or multi-leg bets with stake refund', () => {
    localEngine.signUp('0626615508', '4321', '4321', '', true, 'TZ');
    localEngine.deposit(10000, '', 'Deposit');

    const mA: MatchRow = {
      id: 'adm-settle-a',
      kickoff: new Date(Date.now() + 3600_000).toISOString(),
      status: 'scheduled',
      homeScore: 0,
      awayScore: 0,
      liveMinute: null,
      livePeriod: null,
      league: { id: 'epl', name: 'Premier League', country: 'England', sport: { slug: 'football', name: 'Football' } },
      home: { name: 'Team One', shortName: 'T1' },
      away: { name: 'Team Two', shortName: 'T2' },
      markets: [{ id: 'mk-a', code: '1X2', name: '1X2', odds: [{ id: 'oa-1', label: '1', price: 2.0, status: 'open' }, { id: 'oa-x', label: 'X', price: 3.1, status: 'open' }, { id: 'oa-2', label: '2', price: 3.8, status: 'open' }] }],
      stats: null,
    };
    const mB: MatchRow = {
      id: 'adm-void-b',
      kickoff: new Date(Date.now() + 3600_000).toISOString(),
      status: 'scheduled',
      homeScore: 0,
      awayScore: 0,
      liveMinute: null,
      livePeriod: null,
      league: { id: 'epl', name: 'Premier League', country: 'England', sport: { slug: 'football', name: 'Football' } },
      home: { name: 'Void FC', shortName: 'VFC' },
      away: { name: 'Cancel United', shortName: 'CUN' },
      markets: [{ id: 'mk-b', code: '1X2', name: '1X2', odds: [{ id: 'ob-1', label: '1', price: 2.5, status: 'open' }, { id: 'ob-x', label: 'X', price: 3.0, status: 'open' }, { id: 'ob-2', label: '2', price: 2.8, status: 'open' }] }],
      stats: null,
    };
    localEngine.mergeRemoteMatches([mA, mB]);

    const voidSingle = localEngine.placeBet(
      2000,
      [{ oddId: 'ob-1', matchId: 'adm-void-b', matchLabel: 'Void FC vs Cancel United', marketName: '1X2', label: '1', price: 2.5, kickoff: mB.kickoff }],
      BetMode.SINGLE,
      null,
      null
    );
    const balBeforeVoid = localEngine.getWallet()!.balance;
    expect(balBeforeVoid).toBe(8000);

    localEngine.adminVoidMatch('adm-void-b');
    const voidBetAfter = localEngine.getBets().find((b) => b.id === voidSingle.id);
    expect(voidBetAfter?.status).toBe('void');
    expect(voidBetAfter?.payout).toBe(2000);
    expect(localEngine.getWallet()!.balance).toBe(10000);

    const winSingle = localEngine.placeBet(
      1000,
      [{ oddId: 'oa-1', matchId: 'adm-settle-a', matchLabel: 'Team One vs Team Two', marketName: '1X2', label: '1', price: 2.0, kickoff: mA.kickoff }],
      BetMode.SINGLE,
      null,
      null
    );
    localEngine.adminForceSettleMatch('adm-settle-a', 2, 1);
    const settledWin = localEngine.getBets().find((b) => b.id === winSingle.id);
    expect(settledWin?.status).toBe('won');
    expect(settledWin?.payout).toBeGreaterThan(1000);
  });

  it('applies and resets CurrencyConverter FX rate overrides cleanly', () => {
    const defaultUsd = CurrencyConverter.rateFromTzs('USD');
    CurrencyConverter.applyOverrides({ USD: 0.0005 });
    expect(CurrencyConverter.rateFromTzs('USD')).toBe(0.0005);
    CurrencyConverter.applyOverrides({});
    expect(CurrencyConverter.rateFromTzs('USD')).toBe(defaultUsd);
  });
});

describe('Country Flags, Safe JSON Parsing & Feed Normalization Fixes', () => {
  it('resolves country flags for codes, country names, and regions including TZ', () => {
    expect(getCountryFlag('TZ')).toBe('🇹🇿');
    expect(getCountryFlag('Tanzania')).toBe('🇹🇿');
    expect(getCountryFlag('UG')).toBe('🇺🇬');
    expect(getCountryFlag('Spain')).toBe('🇪🇸');
    expect(getCountryFlag('England')).toBe('🏴󠁧󠁢󠁥󠁮󠁧󠁿');
    expect(getCountryFlag('International')).toBe('🌐');
  });

  it('rejects HTML pages in safeReadJson without crashing with Unexpected token <', async () => {
    const htmlRes = new Response('<!doctype html><html><body>502 Bad Gateway</body></html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    });
    await expect(safeReadJson(htmlRes)).rejects.toThrow(/HTML error page instead of JSON/i);

    const okRes = new Response(JSON.stringify({ ok: true, txRef: 'WP-123' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    await expect(safeReadJson<{ ok: boolean; txRef: string }>(okRes)).resolves.toEqual({
      ok: true,
      txRef: 'WP-123',
    });
  });

  it('marks ended, abnormal, and stale SportScore fixtures as finished instead of live or upcoming', () => {
    const pastIso = new Date(Date.now() - 8 * 3_600_000).toISOString();
    const rows = parseSportScoreMatches(
      {
        sport: 'football',
        matches: [
          {
            home: 'Yanga SC',
            away: 'Simba SC',
            status: 'upcoming',
            status_text: 'Abnormal',
            time: new Date(Date.now() + 3_600_000).toISOString(),
            competition: 'NBC Premier League',
            country: 'Tanzania',
          },
          {
            home: 'Azam FC',
            away: 'Singida Black Stars',
            status: 'upcoming',
            status_text: '',
            time: pastIso,
            competition: 'NBC Premier League',
            country: 'Tanzania',
          },
          {
            home: 'Dodoma Jiji',
            away: 'Coastal Union',
            status: 'ended',
            status_text: 'FT',
            home_score: 2,
            away_score: 1,
            time: pastIso,
          },
        ],
      },
      'football'
    );
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.status === 'finished')).toBe(true);
  });

  it('prevents score-only live feeds from wiping odds and keeps FanLine prematch kickoff in future', () => {
    const baseMatch: MatchRow = {
      id: 'movi-99',
      kickoff: new Date().toISOString(),
      status: 'scheduled',
      homeScore: 0,
      awayScore: 0,
      liveMinute: null,
      livePeriod: null,
      league: { id: 'epl', name: 'Premier League', country: 'England', sport: { slug: 'football', name: 'Football' } },
      home: { name: 'Arsenal', shortName: 'ARS' },
      away: { name: 'Chelsea', shortName: 'CHE' },
      markets: [
        {
          id: 'm-1x2',
          code: '1X2',
          name: '1X2',
          odds: [
            { id: 'o1', label: '1', price: 1.9, status: 'open' },
            { id: 'ox', label: 'X', price: 3.4, status: 'open' },
            { id: 'o2', label: '2', price: 4.1, status: 'open' },
          ],
        },
      ],
      stats: null,
    };

    const scoreOnlyLive: MatchRow = {
      ...baseMatch,
      id: 'ss-99',
      status: 'live',
      homeScore: 1,
      awayScore: 0,
      liveMinute: 25,
      livePeriod: '1H',
      markets: [],
    };

    mergeMatchMarkets(baseMatch, scoreOnlyLive);
    expect(baseMatch.status).toBe('live');
    expect(baseMatch.homeScore).toBe(1);
    expect(baseMatch.markets.length).toBe(1);

    const fanlineRows = parseFanlinePayload({
      fixtures: [
        {
          sport: 'football',
          fixture: 'Team Alpha vs Team Beta',
          market: 'Moneyline',
          status: 'OPEN',
          inplay: false,
          updated_at: new Date().toISOString(),
          prices: [{ decimal: 2.1 }, { decimal: 3.2 }, { decimal: 3.4 }],
        },
        {
          sport: 'football',
          fixture: 'Closed Match vs Gone FC',
          market: 'Moneyline',
          status: 'CLOSED',
          inplay: false,
          prices: [{ decimal: 2.0 }, { decimal: 3.5 }],
        },
      ],
    });
    expect(fanlineRows).toHaveLength(1);
    expect(Date.parse(fanlineRows[0].kickoff)).toBeGreaterThan(Date.now() + 30 * 60_000);
    expect(fanlineRows[0].markets.length).toBeGreaterThan(1);
  });

  it('resolves official payment logos for Mixx by Yas, HaloPesa, Mastercard, Airtel Money, and MTN', () => {
    expect(getPaymentLogoUrl('Mixx by Yas')).toBe(PAYMENT_LOGOS.MIXX_BY_YAS);
    expect(getPaymentLogoUrl('Tigo')).toBe(PAYMENT_LOGOS.MIXX_BY_YAS);
    expect(getPaymentLogoUrl('HaloPesa')).toBe(PAYMENT_LOGOS.HALOPESA);
    expect(getPaymentLogoUrl('Mastercard / Bank Card')).toBe(PAYMENT_LOGOS.MASTERCARD);
    expect(getPaymentLogoUrl('Airtel Money')).toBe(PAYMENT_LOGOS.AIRTEL_MONEY);
    expect(getPaymentLogoUrl('MTN MoMo')).toBe(PAYMENT_LOGOS.MTN);
  });

  it('normalizes team keys across club prefixes without colliding Manchester rivals', () => {
    expect(normalizeTeamKey('EC Uniao Corinthians', 'Minas')).toBe(
      normalizeTeamKey('Uniao Corinthians', 'Minas')
    );
    expect(normalizeTeamKey('FC Barcelona', 'St. Pauli')).toBe(
      normalizeTeamKey('Barcelona', 'Saint Pauli')
    );
    expect(normalizeTeamKey('Man Utd', 'Arsenal')).toBe(
      normalizeTeamKey('Manchester United', 'Arsenal')
    );
    expect(normalizeTeamKey('Man Utd', 'Arsenal')).not.toBe(
      normalizeTeamKey('Manchester City', 'Arsenal')
    );
  });

  it('parses SportScore inprogress cricket score strings and formats without NaN', () => {
    const cricketRows = parseSportScoreMatches(
      {
        sport: 'cricket',
        matches: [
          {
            home: 'India',
            away: 'Australia',
            status: 'inprogress',
            status_text: '1st Innings',
            home_score: '330/4',
            away_score: '-',
            competition: 'ICC Test Championship',
            country: 'International',
            time: new Date().toISOString(),
          },
        ],
      },
      'cricket'
    );
    expect(cricketRows).toHaveLength(1);
    expect(cricketRows[0].status).toBe('live');
    expect(cricketRows[0].homeScoreText).toBe('330/4');
    expect(cricketRows[0].awayScoreText).toBe('-');
    expect(ScoreFormatter.line(cricketRows[0])).toBe('330/4 - -');
  });

  it('merges SportsAPI Pro V2 live score, period, clock, and quarterScores onto V4 odds rows', () => {
    const nowTs = Math.floor(Date.now() / 1000);
    const merged = parseSportsApiProPayload({
      configured: true,
      leagues: [{ id: 101, name: 'NBA', sportId: 2, categoryName: 'USA' }],
      v4Matches: [
        {
          id: 55501,
          homeTeam: 'Boston Celtics',
          awayTeam: 'Miami Heat',
          matchDate: new Date().toISOString(),
          status: 6,
          inplay: true,
          homeScore: 0,
          awayScore: 0,
          sportSlug: 'basketball',
          leagueId: 101,
        },
      ],
      v4OddsMax: {
        '55501': {
          '100': { odds: [{ o1: 1.55, o2: 2.45 }] },
        },
      },
      v2Feeds: {
        basketballLive: [
          {
            id: 55501,
            homeTeam: { name: 'Boston Celtics', shortName: 'BOS' },
            awayTeam: { name: 'Miami Heat', shortName: 'MIA' },
            homeScore: { current: 84, period1: 28, period2: 26, period3: 30 },
            awayScore: { current: 79, period1: 25, period2: 24, period3: 30 },
            status: { type: 'inprogress', description: '3rd quarter' },
            time: { played: 300, max: 720 },
            startTimestamp: nowTs - 3600,
            tournament: { name: 'NBA', category: { country: { name: 'USA' } } },
          },
        ],
      },
    });
    expect(merged).toHaveLength(1);
    expect(merged[0].status).toBe('live');
    expect(merged[0].homeScore).toBe(84);
    expect(merged[0].awayScore).toBe(79);
    expect(merged[0].livePeriod).toBe('Q3');
    expect(merged[0].liveClock).toBe('7:00');
    expect(merged[0].quarterScores).toEqual({ home: [28, 26, 30], away: [25, 24, 30] });
    expect(merged[0].markets.length).toBeGreaterThan(0);
  });

  it('produces clean single-language English labels in CashoutHelper, StatementHelper, and StringsDict', () => {
    const settledQuote = CashoutHelper.quoteForBet(
      {
        id: 'b-settled',
        betCode: 'WP999',
        verificationCode: 'TZ999',
        countryPrefix: 'TZ',
        holderLabel: 'User',
        status: 'won',
        stake: 1000,
        totalOdds: 2.0,
        potentialPayout: 2000,
        bonusPct: 0,
        winBonus: 0,
        taxRate: 10,
        taxAmount: 100,
        finalPayout: 1900,
        payout: 1900,
        betMode: BetMode.SINGLE,
        systemK: null,
        freeBetAmount: 0,
        cashedOutAmount: null,
        placedAt: new Date().toISOString(),
        settledAt: new Date().toISOString(),
        legs: [],
      },
      new Map()
    );
    expect(settledQuote.reason).toBe('Ticket already settled');
    expect(StatementHelper.typeLabel('bet_win', Lang.EN)).toBe('Bet win');
    expect(StatementHelper.typeLabel('withdrawal', Lang.EN)).toBe('Withdraw');
    expect(StringsDict.t(Lang.EN, 'betslip')).toBe('Betslip');
    expect(StringsDict.t(Lang.EN, 'myBets')).toBe('My Bets');
    expect(StringsDict.t(Lang.EN, 'me')).toBe('Me');
  });
});

describe('Abliner Payment Idempotency & Country Routing', () => {
  it('credits a deposit only once when called repeatedly with the same externalRef', () => {
    localEngine.signUp('0714556677', '4321', '4321', '', true, 'TZ');
    const first = localEngine.deposit(5000, '', 'Abliner USSD Push (M-Pesa)', 'WP-IDEMP-001');
    const second = localEngine.deposit(5000, '', 'Abliner USSD Push (M-Pesa)', 'WP-IDEMP-001');

    expect(first.wallet.balance).toBe(5000);
    expect(second.wallet.balance).toBe(5000);
    expect(second.bonusAwarded).toBe(0);

    const depositStatements = localEngine
      .getStatements()
      .filter((s) => s.type === 'deposit' && s.reference === 'WP-IDEMP-001');
    expect(depositStatements).toHaveLength(1);
  });

  it('routes TZ and UG across both USSD mobile money and Mastercard while falling back to card elsewhere', () => {
    const tzUssd = PaymentRouting.resolveDepositRouting('0754123456', getCountryByCode('TZ'), 'ussd');
    expect(tzUssd.method).toBe('ussd');
    expect(tzUssd.gateway).toBe('ABLINER');
    expect(tzUssd.network.id).toBe('VODACOM');
    expect(tzUssd.network.wallet).toBe('M-Pesa');

    const tzCard = PaymentRouting.resolveDepositRouting('0754123456', getCountryByCode('TZ'), 'card');
    expect(tzCard.method).toBe('card');
    expect(tzCard.gatewayLabel).toBe('Abliner Mastercard');

    const ugAirtel = PaymentRouting.resolveDepositRouting('0752123456', getCountryByCode('UG'), 'ussd');
    expect(ugAirtel.method).toBe('ussd');
    expect(ugAirtel.network.id).toBe('AIRTEL');

    const ugMtn = PaymentRouting.resolveDepositRouting('0772123456', getCountryByCode('UG'), 'ussd');
    expect(ugMtn.method).toBe('ussd');
    expect(ugMtn.network.id).toBe('MTN');

    for (const code of ['US', 'KE', 'GB'] as const) {
      const routed = PaymentRouting.resolveDepositRouting('712345678', getCountryByCode(code), 'ussd');
      expect(routed.method).toBe('card');
      expect(routed.gateway).toBe('ABLINER');
    }
  });
});

describe('Unified Live Odds Normalizer & Multi-Feed Join', () => {
  it('detects 1X2 market variants and parses prices across odd/price/value/rate/array formats while rejecting 0.00', () => {
    expect(is1x2MarketVariant('Match Winner', null)).toBe(true);
    expect(is1x2MarketVariant('Fulltime Result', null)).toBe(true);
    expect(is1x2MarketVariant('3Way Result', null)).toBe(true);
    expect(is1x2MarketVariant('1X2', null)).toBe(true);
    expect(is1x2MarketVariant('Home/Away', null)).toBe(true);
    expect(is1x2MarketVariant('Any', 1)).toBe(true);
    expect(is1x2MarketVariant('Any', 59)).toBe(true);

    expect(extractDecimalPrice('2.15')).toBe(2.15);
    expect(extractDecimalPrice('-110')).toBe(1.91);
    expect(extractDecimalPrice('-121')).toBe(1.83);
    expect(extractDecimalPrice('+102')).toBe(2.02);
    expect(extractDecimalPrice(-100)).toBe(2);
    expect(extractDecimalPrice(-8000)).toBe(1.01);
    expect(extractDecimalPrice({ american: -4500 })).toBe(1.02);
    expect(extractDecimalPrice({ american: 950 })).toBe(10.5);
    expect(extractDecimalPrice({ odd: '1.95' })).toBe(1.95);
    expect(extractDecimalPrice({ price: 2.4 })).toBe(2.4);
    expect(extractDecimalPrice({ rate: '3.10' })).toBe(3.1);
    expect(extractDecimalPrice({ value: '1', odd: '2.05' })).toBe(2.05);
    expect(extractDecimalPrice('0.00')).toBeNull();
    expect(extractDecimalPrice(0)).toBeNull();
    expect(extractDecimalPrice(null)).toBeNull();

    const byArray = normalize1x2Market({
      matchId: 'm-arr',
      marketId: 59,
      marketName: '3Way Result',
      rawEntries: ['1.85', '3.40', '4.20'],
    });
    expect(byArray?.code).toBe('1X2');
    expect(byArray?.odds.map((o) => [o.label, o.price])).toEqual([
      ['1', 1.85],
      ['X', 3.4],
      ['2', 4.2],
    ]);

    const byKeys = normalize1x2Market({
      matchId: 'm-keys',
      marketId: 1,
      marketName: 'Match Winner',
      homeName: 'Simba SC',
      awayName: 'Yanga SC',
      rawEntries: [
        { value: 'Simba SC', rate: '2.25' },
        { value: 'Draw', price: '3.15' },
        { value: 'Yanga SC', odd: '3.30' },
      ],
    });
    expect(byKeys?.code).toBe('1X2');
    expect(byKeys?.odds.map((o) => [o.label, o.price])).toEqual([
      ['1', 2.25],
      ['X', 3.15],
      ['2', 3.3],
    ]);
  });

  it('parses FanLine /v1/board.json markets and places selection_id 58805 Draw in slot X even when at index 2', () => {
    const rows = parseFanlinePayload({
      ok: true,
      sequence: 204,
      markets: [
        {
          market_id: '47340928',
          sport: 'soccer',
          fixture: 'AS Roma (W) v Real Madrid FC (W)',
          market: 'Moneyline (3-way)',
          inplay: true,
          updated_at: new Date().toISOString(),
          prices: [
            { selection_id: '7349354', american: -115, decimal: 1.87 },
            { selection_id: '1656510', american: 240, decimal: 3.4 },
            { selection_id: '58805', american: 250, decimal: 3.5 },
          ],
        },
      ],
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('live');
    expect(rows[0].home.name).toBe('AS Roma (W)');
    expect(rows[0].away.name).toBe('Real Madrid FC (W)');
    const m1x2 = rows[0].markets.find((m) => m.code === '1X2');
    expect(m1x2).toBeDefined();
    expect(m1x2?.odds.map((o) => [o.label, o.price])).toEqual([
      ['1', 1.87],
      ['X', 3.5],
      ['2', 3.4],
    ]);
  });

  it('joins SportsAPI Pro V4 odds onto V2 live matches by fixture ID or normalized team name', () => {
    const nowTs = Math.floor(Date.now() / 1000);
    const rows = parseSportsApiProPayload({
      configured: true,
      leagues: [],
      v4Matches: [
        {
          id: 88001,
          homeTeam: 'FC Arsenal',
          awayTeam: 'Chelsea FC',
          matchDate: new Date().toISOString(),
          inplay: true,
          sportSlug: 'football',
        },
      ],
      v4OddsMax: {
        '88001': {
          '100': { odds: [{ o1: 2.05, oX: 3.35, o2: 3.7 }] },
        },
        '99002': {
          '1': { odds: [{ o1: 1.75, oX: 3.6, o2: 4.5 }] },
        },
      },
      v2Feeds: {
        footballLive: [
          {
            id: 777123, // Different V2 ID, matches v4Matches via normalized team name "Arsenal" vs "Chelsea"
            homeTeam: { name: 'Arsenal' },
            awayTeam: { name: 'Chelsea' },
            homeScore: { current: 1 },
            awayScore: { current: 1 },
            status: { type: 'inprogress', description: '2nd half' },
            startTimestamp: nowTs - 3600,
            tournament: { name: 'Premier League', category: { country: { name: 'England' } } },
          },
          {
            id: 99002, // Direct ID match in v4OddsMax without v4Matches row
            homeTeam: { name: 'Simba SC' },
            awayTeam: { name: 'Azam FC' },
            homeScore: { current: 2 },
            awayScore: { current: 0 },
            status: { type: 'inprogress', description: '1st half' },
            startTimestamp: nowTs - 1200,
            tournament: { name: 'NBC Premier League', category: { country: { name: 'Tanzania' } } },
          },
        ],
      },
    });

    const arsenalV2 = rows.find((r) => r.id === 'sap-777123');
    const simbaV2 = rows.find((r) => r.id === 'sap-99002');
    expect(arsenalV2?.markets.find((m) => m.code === '1X2')?.odds.map((o) => o.price)).toEqual([2.05, 3.35, 3.7]);
    expect(simbaV2?.markets.find((m) => m.code === '1X2')?.odds.map((o) => o.price)).toEqual([1.75, 3.6, 4.5]);
  });

  it('performs non-destructive merge across feeds and resolves Home/Draw/Away aliases in MarketViewHelper', () => {
    const validMarket = {
      id: 'm1-1x2',
      code: '1X2',
      name: '1X2',
      odds: [
        { id: 'o1', label: 'Home', price: 2.1, status: 'open' as const },
        { id: 'ox', label: 'Draw', price: 3.3, status: 'open' as const },
        { id: 'o2', label: 'Away', price: 3.6, status: 'open' as const },
      ],
    };
    const zeroMarket = {
      id: 'm1-zero',
      code: '1X2',
      name: '1X2',
      odds: [
        { id: 'z1', label: '1', price: 0, status: 'open' as const },
        { id: 'zx', label: 'X', price: 0, status: 'open' as const },
        { id: 'z2', label: '2', price: 0, status: 'open' as const },
      ],
    };

    const mergedKeepValid = nonDestructiveMergeMarkets([validMarket], [zeroMarket], true);
    expect(mergedKeepValid).toHaveLength(1);
    expect(mergedKeepValid[0].odds.map((o) => o.price)).toEqual([2.1, 3.3, 3.6]);

    const match: MatchRow = {
      id: 'alias-m1',
      kickoff: new Date().toISOString(),
      status: 'live',
      homeScore: 1,
      awayScore: 0,
      liveMinute: 35,
      livePeriod: '1H',
      league: { id: 'epl', name: 'Premier League', country: 'England', sport: { slug: 'football', name: 'Football' } },
      home: { name: 'Arsenal', shortName: 'ARS' },
      away: { name: 'Everton', shortName: 'EVE' },
      markets: [validMarket],
      stats: null,
    };

    const featured = MarketViewHelper.pickFeaturedRow(match, 'all');
    expect(featured.slots.map((s) => [s.header, s.odd?.price])).toEqual([
      ['1', 2.1],
      ['X', 3.3],
      ['2', 3.6],
    ]);
  });

  it('extracts live minutes, stoppage clocks, and halftime from SportScore and formats football live clocks cleanly', async () => {
    const { buildLooseLiveTeamKey } = await import('../../data/normalizeLiveOdds');
    expect(buildLooseLiveTeamKey('Paris St-G (W)', 'Juventus FC (W)')).toBe(
      buildLooseLiveTeamKey('Paris Saint-Germain', 'Juventus')
    );
    expect(buildLooseLiveTeamKey('Koge (W)', 'Benfica (W)')).toBe(
      buildLooseLiveTeamKey('HB Køge', 'Benfica')
    );

    const ssRows = parseSportScoreMatches(
      {
        sport: 'football',
        matches: [
          {
            home: 'Arsenal',
            away: 'Chelsea',
            status: 'inprogress',
            status_text: "45+2'",
            home_score: '2',
            away_score: '1',
            live_minute: null,
            time: new Date().toISOString(),
          },
          {
            home: 'Napoli',
            away: 'Fiorentina',
            status: 'inprogress',
            status_text: 'HT',
            home_score: '1',
            away_score: '1',
            live_minute: null,
            time: new Date().toISOString(),
          },
        ],
      },
      'football'
    );
    expect(ssRows[0].liveMinute).toBe(45);
    expect(ssRows[0].liveClock).toBe("45+2'");
    expect(MatchTimeFormatter.formatCompactLiveTime(ssRows[0])).toBe("45+2'");
    expect(ssRows[1].livePeriod).toBe('HT');
    expect(MatchTimeFormatter.formatLiveClockBadge(ssRows[1])).toBe('HT');

    expect(
      MatchTimeFormatter.formatCompactLiveTime({
        liveMinute: null,
        livePeriod: 'LIVE',
        liveClock: null,
        league: { id: 'fl', name: 'Live Football', country: null, sport: { slug: 'football', name: 'Football' } },
      })
    ).toBe('LIVE');
  });

  it('parses PinnOdds live & prematch events across sports, live minutes/scores/stats, periods, and specials', () => {
    const futureKo = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const pastPrematchKo = new Date(Date.now() - 2 * 3_600_000).toISOString();

    const rows = parsePinnOddsBundle({
      configured: true,
      liveEvents: [
        {
          event_id: 164001,
          sport_id: 1,
          sport_name: 'Soccer',
          league_id: 1980,
          league_name: 'England - Premier League',
          starts: new Date(Date.now() - 68 * 60_000).toISOString(),
          home: 'Arsenal',
          away: 'Chelsea',
          event_type: 'live',
          periods: {
            num_0: {
              number: 0,
              status: 'open',
              money_line: { home: 1.85, draw: 3.6, away: 4.35 },
              spreads: {
                '-0.5': { hdp: -0.5, home: 1.86, away: 2.02, max: 2000 },
              },
              totals: {
                '2.5': { points: 2.5, over: 1.92, under: 1.96, max: 2000 },
              },
              team_total: {
                home: { points: 1.5, over: 1.75, under: 2.1 },
                away: { points: 0.5, over: 1.65, under: 2.25 },
              },
              meta: { home_score: 1, away_score: 0 },
            },
            num_1: {
              number: 1,
              status: 'closed',
              money_line: null,
            },
          },
          state: {
            match: { state: 3, minutes: 68 },
            home: { score: 1, corners: 6, yellowCards: 1, redCards: 0 },
            away: { score: 0, corners: 3, yellowCards: 2, redCards: 0 },
          },
          specials: [
            {
              special: 'Double Chance',
              special_markets: {
                num_0: [
                  {
                    prices: [
                      { name: 'Arsenal/Draw', price: 1.24 },
                      { name: 'Arsenal/Chelsea', price: 1.31 },
                      { name: 'Draw/Chelsea', price: 1.95 },
                    ],
                  },
                ],
              },
            },
            {
              special: 'Both Teams To Score',
              special_markets: {
                num_0: [
                  {
                    prices: [
                      { name: 'Yes', price: 1.62 },
                      { name: 'No', price: 2.28 },
                    ],
                  },
                ],
              },
            },
          ],
        },
        {
          event_id: 164002,
          sport_id: 3,
          sport_name: 'Basketball',
          league_name: 'NBA - Regular Season',
          starts: new Date(Date.now() - 30 * 60_000).toISOString(),
          home: 'Lakers',
          away: 'Celtics',
          event_type: 'live',
          periods: {
            num_0: {
              number: 0,
              status: 'open',
              money_line: { home: 2.1, away: 1.78, draw: null },
            },
          },
          state: {
            match: { quarter: 3, timeRemainingInQtr: '4:12' },
            home: { score: 74 },
            away: { score: 79 },
          },
        },
        {
          event_id: 164003,
          sport_id: 2,
          sport_name: 'Tennis',
          league_name: 'ATP Madrid',
          starts: new Date(Date.now() - 45 * 60_000).toISOString(),
          home: 'Carlos Alcaraz',
          away: 'Jannik Sinner',
          event_type: 'live',
          periods: {
            num_0: {
              number: 0,
              status: 'open',
              money_line: { home: 1.72, away: 2.18, draw: null },
            },
          },
          state: {
            match: { set: 2 },
            home: { setsWon: 1, gamesBySet: [6, 3, 0, 0, 0], points: '30', serving: true },
            away: { setsWon: 0, gamesBySet: [4, 2, 0, 0, 0], points: '15', serving: false },
          },
        },
      ],
      prematchEvents: [
        {
          event_id: 164004,
          sport_id: 8,
          sport_name: 'MMA',
          league_name: 'UFC - Fight Night',
          starts: futureKo,
          home: 'Fighter A',
          away: 'Fighter B',
          event_type: 'prematch',
          periods: {
            num_0: {
              number: 0,
              status: 'open',
              money_line: { home: 1.65, away: 2.35, draw: null },
            },
          },
        },
        {
          event_id: 164005,
          sport_id: 1,
          sport_name: 'Soccer',
          league_name: 'Spain - LaLiga',
          starts: pastPrematchKo,
          home: 'Stale Home',
          away: 'Stale Away',
          event_type: 'prematch',
          periods: {
            num_0: { status: 'open', money_line: { home: 1.5, draw: 4.0, away: 6.0 } },
          },
        },
      ],
    });

    expect(rows).toHaveLength(4);
    const liveSoccer = rows.find((r) => r.id === 'pinn-164001')!;
    expect(liveSoccer.status).toBe('live');
    expect(liveSoccer.league.country).toBe('England');
    expect(liveSoccer.league.name).toBe('Premier League');
    expect(liveSoccer.homeScore).toBe(1);
    expect(liveSoccer.awayScore).toBe(0);
    expect(liveSoccer.liveMinute).toBe(68);
    expect(liveSoccer.livePeriod).toBe('2H');
    expect(liveSoccer.stats?.cornersHome).toBe(6);
    expect(liveSoccer.stats?.yellowCardsAway).toBe(2);
    expect(liveSoccer.markets.map((m) => m.code)).toContain('1X2');
    expect(liveSoccer.markets.map((m) => m.code)).toContain('HANDICAP');
    expect(liveSoccer.markets.map((m) => m.code)).toContain('O/U 2.5');
    expect(liveSoccer.markets.map((m) => m.code)).toContain('DC');
    expect(liveSoccer.markets.map((m) => m.code)).toContain('GG/NG');

    const liveBball = rows.find((r) => r.id === 'pinn-164002')!;
    expect(liveBball.league.sport.slug).toBe('basketball');
    expect(liveBball.livePeriod).toBe('Q3');
    expect(liveBball.liveClock).toBe('4:12');
    expect(liveBball.homeScore).toBe(74);

    const liveTennis = rows.find((r) => r.id === 'pinn-164003')!;
    expect(liveTennis.league.sport.slug).toBe('tennis');
    expect(liveTennis.livePeriod).toBe('Set 2');
    expect(liveTennis.liveClock).toBe('6-4, 3-2 · 30-15');
    expect(liveTennis.homeScore).toBe(1);

    const mmaPrematch = rows.find((r) => r.id === 'pinn-164004')!;
    expect(mmaPrematch.status).toBe('scheduled');
    expect(mmaPrematch.league.sport.slug).toBe('combat');
  });
});
