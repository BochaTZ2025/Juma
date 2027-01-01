import { resolveFootballLogoUrl } from './footballLogos';
import { MatchTimeFormatter } from '../domain/businessLogic';
import { type League, type Market, type MatchEvent, type MatchRow, type MatchStats, type Odd } from '../domain/types';
import { safeReadJson } from '../utils/safeFetch';
import {
  buildLooseLiveTeamKey,
  buildTeamMatchKey,
  clampDecimalOdd,
  extractDecimalPrice,
  is1x2MarketVariant,
  marketHasValidOdds,
  nonDestructiveMergeMarkets,
  normalize1x2Market,
  normalizeOutcomeRole,
} from './normalizeLiveOdds';

function deriveElapsedFootballClock(kickoffIso: string): { minute: number; period: string } | null {
  const koMs = Date.parse(kickoffIso);
  if (Number.isNaN(koMs)) return null;
  const elapsedMin = Math.floor((Date.now() - koMs) / 60_000);
  if (elapsedMin < 1 || elapsedMin > 135) return null;
  if (elapsedMin <= 45) return { minute: elapsedMin, period: '1H' };
  if (elapsedMin <= 60) return { minute: 45, period: 'HT' };
  const secondHalfMin = Math.min(90, 45 + (elapsedMin - 60));
  return { minute: Math.max(46, secondHalfMin), period: '2H' };
}

let loggedUpcomingSample = false;

export interface FeedDebugDiagnostic {
  id: 'pinnodds' | 'sharpapi' | 'moviodds' | 'fanline' | 'apifootball' | 'sportsapipro';
  name: string;
  configured: boolean;
  httpStatus: number | string | null;
  error: string | null;
  liveMatchesCount: number;
  liveMatchesWithValidOdds: number;
  rawSample: unknown;
  updatedAt: string;
}

function formatClockSeconds(rawSec: number): string | null {
  if (!Number.isFinite(rawSec) || rawSec < 0) return null;
  const s = Math.floor(rawSec);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clampOdds(raw: number): number {
  const c = clampDecimalOdd(raw);
  return c > 1.0 ? c : 1.85;
}

function parseRealOdd(val: unknown): number | null {
  return extractDecimalPrice(val);
}

function normalizeSportSlug(raw: unknown): { slug: string; name: string } {
  const s = String(raw || 'football').toLowerCase();
  if (s.includes('basket') || s === 'nba' || s === 'ncaab') return { slug: 'basketball', name: 'Basketball' };
  if (s.includes('table_tennis') || s.includes('table tennis')) return { slug: 'tennis', name: 'Table Tennis' };
  if (s.includes('tennis') || s === 'atp' || s === 'wta') return { slug: 'tennis', name: 'Tennis' };
  if (s.includes('hockey') || s === 'nhl') return { slug: 'hockey', name: 'Ice Hockey' };
  if (s.includes('cricket')) return { slug: 'cricket', name: 'Cricket' };
  if (s.includes('volley')) return { slug: 'volleyball', name: 'Volleyball' };
  if (s.includes('handball')) return { slug: 'handball', name: 'Handball' };
  if (s.includes('rugby')) return { slug: 'rugby', name: 'Rugby' };
  if (s.includes('baseball') || s === 'mlb') return { slug: 'baseball', name: 'Baseball' };
  if (s.includes('american') || s === 'nfl') return { slug: 'american_football', name: 'American Football' };
  if (s.includes('badminton')) return { slug: 'tennis', name: 'Badminton' };
  if (s.includes('dart')) return { slug: 'darts', name: 'Darts' };
  if (s.includes('snooker') || s.includes('billiard')) return { slug: 'snooker', name: 'Snooker' };
  if (s.includes('mma') || s.includes('ufc') || s.includes('boxing')) return { slug: 'combat', name: 'MMA / Boxing' };
  if (s.includes('efoot') || s.includes('esoccer') || s.includes('e-soccer') || s.includes('esport')) {
    return { slug: 'efootball', name: 'eFootball' };
  }
  return { slug: 'football', name: 'Football' };
}

export function normalizeTeamKey(home: string, away: string): string {
  return buildTeamMatchKey(home, away);
}

function parseScorePair(scoreRaw: unknown): { homeScore: number; awayScore: number } {
  if (scoreRaw && typeof scoreRaw === 'object') {
    const o = scoreRaw as Record<string, unknown>;
    const h = Number.parseInt(String(o.home ?? o.homeScore ?? o.home_score ?? '0'), 10);
    const a = Number.parseInt(String(o.away ?? o.awayScore ?? o.away_score ?? '0'), 10);
    return {
      homeScore: Number.isFinite(h) ? h : 0,
      awayScore: Number.isFinite(a) ? a : 0,
    };
  }
  if (typeof scoreRaw !== 'string' || !scoreRaw.trim()) return { homeScore: 0, awayScore: 0 };
  // Standard "2-1" or "2 : 1" score format (home-away)
  const m = scoreRaw.match(/(\d+)\s*[-:]\s*(\d+)/);
  if (m) {
    return {
      homeScore: Number.parseInt(m[1], 10) || 0,
      awayScore: Number.parseInt(m[2], 10) || 0,
    };
  }
  return { homeScore: 0, awayScore: 0 };
}

const COUNTRY_ALIAS_MAP: Record<string, string> = {
  uk: 'England',
  'united kingdom': 'England',
  gb: 'Great Britain',
  'great britain': 'Great Britain',
  'united states': 'USA',
  us: 'USA',
  usa: 'USA',
  'turkiye': 'Turkey',
  'türkiye': 'Turkey',
  'korea republic': 'South Korea',
  'china pr': 'China',
  'chinese taipei': 'Taiwan',
  'ivory coast': "Cote d'Ivoire",
  "cote d'ivoire": "Cote d'Ivoire",
  'united arab emirates': 'UAE',
  uae: 'UAE',
  czechia: 'Czechia',
  'czech republic': 'Czechia',
  bih: 'Bosnia & Herzegovina',
  'bosnia and herzegovina': 'Bosnia & Herzegovina',
  'the americas': 'Americas',
  'the asian tournament': 'Asia',
};

const KNOWN_NATIONS = new Set<string>([
  'africa', 'algeria', 'americas', 'argentina', 'asia', 'australia', 'austria',
  'belgium', 'bolivia', 'bosnia & herzegovina', 'brazil', 'cambodia', 'chile',
  'china', 'colombia', "cote d'ivoire", 'croatia', 'cyprus', 'czechia',
  'denmark', 'dominican republic', 'ecuador', 'egypt', 'el salvador',
  'england', 'esports', 'europe', 'finland', 'france', 'germany', 'ghana',
  'great britain', 'greece', 'hong kong', 'hungary', 'india', 'indonesia',
  'international', 'ireland', 'israel', 'italy', 'japan', 'kenya', 'lebanon',
  'lithuania', 'malaysia', 'malta', 'mexico', 'morocco', 'myanmar',
  'netherlands', 'new zealand', 'nigeria', 'north macedonia', 'norway',
  'pakistan', 'paraguay', 'peru', 'philippines', 'poland', 'portugal',
  'romania', 'saudi arabia', 'scotland', 'serbia', 'singapore', 'slovakia',
  'south africa', 'south america', 'south korea', 'spain', 'sweden',
  'switzerland', 'taiwan', 'tanzania', 'thailand', 'tunisia', 'turkey', 'uae',
  'uganda', 'ukraine', 'uruguay', 'usa', 'vietnam',
]);

const LEAGUE_TO_COUNTRY_HINTS: Array<[RegExp, string]> = [
  [/\besoccer\b|\bebasketball\b|\be-?sport|\bh2h gg league\b/i, 'eSports'],
  [/\btanzania\b|\bligi kuu\b|\bnbc premier\b/i, 'Tanzania'],
  [/\bkenya\b|\bfkf\b/i, 'Kenya'],
  [/\buganda\b/i, 'Uganda'],
  [/\bnigeria\b|\bnpfl\b/i, 'Nigeria'],
  [/\bghana\b/i, 'Ghana'],
  [/\bsouth africa\b|\bbetway premiership\b|\bpsl\b/i, 'South Africa'],
  [/\begypt\b/i, 'Egypt'],
  [/\bmorocco\b|\bbotola\b/i, 'Morocco'],
  [/\balgeria\b/i, 'Algeria'],
  [/\btunisia\b|\bmonastir\b/i, 'Tunisia'],
  [/\bivory coast\b|\bcote d'ivoire\b/i, "Cote d'Ivoire"],
  [/\bcaf\b|\bafcon\b|\bafrica\b/i, 'Africa'],
  [/\bengland\b|\bepl\b|\benglish premier\b|\befl\b|\bfa cup\b|\bleague one\b|\bleague two\b/i, 'England'],
  [/\bgreat britain\b|\bslb\b/i, 'Great Britain'],
  [/\bspain\b|\blaliga\b|\bla liga\b|\bcopa del rey\b|\bsegunda\b|\bbarcelona\b|\bmadrid\b/i, 'Spain'],
  [/\bitaly\b|\bserie a\b|\bserie b\b|\bcoppa italia\b|\bguanzate\b/i, 'Italy'],
  [/\bgermany\b|\bbundesliga\b|\bdfb\b/i, 'Germany'],
  [/\bfrance\b|\bligue 1\b|\bligue 2\b|\bcoupe de france\b|\blimoges\b/i, 'France'],
  [/\bnetherlands\b|\beredivisie\b|\beerste divisie\b/i, 'Netherlands'],
  [/\bportugal\b|\bprimeira liga\b/i, 'Portugal'],
  [/\bturkey\b|\bturkiye\b|\btürkiye\b|\bsuper lig\b|\bsüper lig\b|\bantalya\b/i, 'Turkey'],
  [/\bbelgium\b|\bjupiler\b|\bbelgian pro\b/i, 'Belgium'],
  [/\bscotland\b|\bscottish\b/i, 'Scotland'],
  [/\bpoland\b|\bekstraklasa\b/i, 'Poland'],
  [/\bgreece\b/i, 'Greece'],
  [/\bswitzerland\b/i, 'Switzerland'],
  [/\baustria\b/i, 'Austria'],
  [/\bdenmark\b|\bsuperliga\b|\bcopenhagen\b/i, 'Denmark'],
  [/\bsweden\b|\ballsvenskan\b/i, 'Sweden'],
  [/\bnorway\b|\beliteserien\b/i, 'Norway'],
  [/\bfinland\b|\bkorisliiga/i, 'Finland'],
  [/\bczechia\b|\bczech\b|\bzbl\b/i, 'Czechia'],
  [/\bcroatia\b/i, 'Croatia'],
  [/\bserbia\b|\b1zls\b/i, 'Serbia'],
  [/\bromania\b|\bliga ii\b/i, 'Romania'],
  [/\blithuania\b|\blkl\b/i, 'Lithuania'],
  [/\bukraine\b|\bfbu superleague\b/i, 'Ukraine'],
  [/\bcyprus\b/i, 'Cyprus'],
  [/\bhungary\b/i, 'Hungary'],
  [/\bslovakia\b|\btrnava\b/i, 'Slovakia'],
  [/\bbih league\b|\bbosnia\b/i, 'Bosnia & Herzegovina'],
  [/\bnorth macedonia\b/i, 'North Macedonia'],
  [/\bmalta\b/i, 'Malta'],
  [/\badriatic league\b|\bbnxt\b|\blatvia-estonia\b|\bbaltic wbbl\b|\buefa\b|\bchampions league\b|\beuropa league\b|\bconference league\b|\beuroleague\b/i, 'Europe'],
  [/\bbrazil\b|\bbrasileirao\b|\bpaulista\b|\bcarioca\b|\bblumenau\b|\brio de janeiro\b|\bmogi das cruzes\b/i, 'Brazil'],
  [/\bargentina\b|\bliga profesional\b/i, 'Argentina'],
  [/\bmexico\b|\bliga mx\b/i, 'Mexico'],
  [/\bcolombia\b|\bdimayor\b/i, 'Colombia'],
  [/\bchile\b|\bsantiago\b/i, 'Chile'],
  [/\bperu\b|\blima\b/i, 'Peru'],
  [/\bbolivia\b|\bla paz\b/i, 'Bolivia'],
  [/\bpunta cana\b|\bdominican/i, 'Dominican Republic'],
  [/\bel salvador\b|\bfesabal\b/i, 'El Salvador'],
  [/\blibertadores\b|\bsudamericana\b|\bconmebol\b|\bthe americas\b/i, 'South America'],
  [/\bmls\b|\bnba\b|\bwnba\b|\bnhl\b|\bnfl\b|\bmlb\b|\bncaa\b|\busa\b|\bnewport beach\b|\bnashville\b|\bfort worth\b|\bsan diego\b|\bweston\b/i, 'USA'],
  [/\bsaudi\b|\broshn\b/i, 'Saudi Arabia'],
  [/\bjapan\b|\bj1 league\b|\bj-league\b/i, 'Japan'],
  [/\bchina\b|\bcba\b|\bcsl\b/i, 'China'],
  [/\bhong kong\b/i, 'Hong Kong'],
  [/\bchinese taipei\b|\btaiwan\b|\btpvl\b|\btpbl\b|\buba\b/i, 'Taiwan'],
  [/\bindonesia\b|\bnusantara\b/i, 'Indonesia'],
  [/\bthailand\b|\bnonthaburi\b/i, 'Thailand'],
  [/\bcambodia\b/i, 'Cambodia'],
  [/\bsingapore\b/i, 'Singapore'],
  [/\bmyanmar\b/i, 'Myanmar'],
  [/\bvietnam\b|\bv-league\b/i, 'Vietnam'],
  [/\bmalaysia\b|\bmaba\b/i, 'Malaysia'],
  [/\bphilippines\b|\buaap\b/i, 'Philippines'],
  [/\bpakistan\b/i, 'Pakistan'],
  [/\bunited arab emirates\b|\buae\b/i, 'UAE'],
  [/\blebanon\b/i, 'Lebanon'],
  [/\bisrael\b/i, 'Israel'],
  [/\baustralia\b|\ba-league\b|\bmelbourne\b/i, 'Australia'],
  [/\bnew zealand\b|\btauranga\b/i, 'New Zealand'],
  [/\bindia\b|\bipl\b|\bindian super league\b/i, 'India'],
  [/\basian tournament\b/i, 'Asia'],
  [/\batp\b|\bwta\b|\bgrand slam\b|\bfriendly\b|\bfifa\b|\bicc\b/i, 'International'],
];

const TOURNAMENT_TOKEN_RE =
  /\b(league|liga|division|div\.?|cup|challenger|utr pro|wta|atp|m15|m25|w15|w35|w50|padel|4x5|qual|women|u21|u20|u19|bsl|tbl|tb2l|nbl|zbl|lkl|uba|cba|tpbl|slb|flb|fbu|t20|md|world|international|friendly)\b/i;

function inferCountryFromLeague(leagueName: string, rawCountry?: string | null): string {
  const cleaned = String(rawCountry || '').trim();
  const lower = cleaned.toLowerCase();
  const mappedAlias = COUNTRY_ALIAS_MAP[lower];
  if (mappedAlias) return mappedAlias;
  if (KNOWN_NATIONS.has(lower)) {
    return cleaned;
  }

  const combined = `${leagueName} ${cleaned}`;
  for (const [re, nation] of LEAGUE_TO_COUNTRY_HINTS) {
    if (re.test(combined)) return nation;
  }

  if (
    cleaned &&
    lower !== 'rest of world' &&
    lower !== 'live feed' &&
    lower !== leagueName.toLowerCase() &&
    !TOURNAMENT_TOKEN_RE.test(cleaned)
  ) {
    return cleaned;
  }
  return 'International';
}

function extractOverUnderLine(text: string): number | null {
  const m = text.match(/(?:o\/u|over\/under|over|under)\s*\(?\s*(\d+(?:\.\d+)?)\s*\)?/i);
  if (!m) return null;
  const val = Number.parseFloat(m[1]);
  return Number.isFinite(val) ? val : null;
}

export function sanitizeLiveMarkets(match: MatchRow): MatchRow {
  const status = (match.status || '').trim().toLowerCase();
  const isLive = status === 'live' || status === 'in_play';
  const sport = (match.league?.sport?.slug || 'football').toLowerCase();
  const isFootball = sport === 'football' || sport === 'efootball' || sport === 'esoccer';
  const totalScore = (match.homeScore || 0) + (match.awayScore || 0);
  const bothScored = (match.homeScore || 0) > 0 && (match.awayScore || 0) > 0;
  const periodUpper = (match.livePeriod || '').trim().toUpperCase();
  const pastFirstHalf =
    periodUpper === 'HT' ||
    periodUpper === '2H' ||
    periodUpper === 'ET' ||
    periodUpper === 'PEN' ||
    (match.liveMinute != null && match.liveMinute > 45);

  const sanitized: Market[] = [];
  for (const mk of match.markets || []) {
    const codeUpper = (mk.code || '').trim().toUpperCase();
    const nameLower = (mk.name || '').trim().toLowerCase();

    if (isLive) {
      if (isFootball && bothScored && (codeUpper === 'GG/NG' || codeUpper === 'BTTS' || codeUpper === 'MR_BTTS' || nameLower.includes('both teams'))) {
        continue;
      }
      if (isFootball && pastFirstHalf && (codeUpper === '1H' || nameLower.includes('1st half') || nameLower.includes('first half'))) {
        continue;
      }

      const isTotalMarket =
        codeUpper.startsWith('O/U') ||
        codeUpper === 'TOTAL' ||
        nameLower.includes('over/under') ||
        nameLower.includes('total goals') ||
        nameLower.includes('total points') ||
        nameLower.includes('goal line');

      if (isTotalMarket) {
        const mktLine = extractOverUnderLine(mk.code) ?? extractOverUnderLine(mk.name);
        if (mktLine != null && totalScore > mktLine) {
          continue;
        }
        const validOdds = mk.odds.filter((o) => {
          if (!Number.isFinite(o.price) || o.price <= 1.0) return false;
          const oLine = extractOverUnderLine(o.label);
          if (oLine != null && totalScore > oLine) return false;
          return true;
        });
        if (validOdds.length < 2) continue;
        sanitized.push({ ...mk, odds: validOdds });
        continue;
      }
    }

    const validOdds = (mk.odds || []).filter((o) => Number.isFinite(o.price) && o.price > 1.0);
    if (validOdds.length < 2) continue;
    sanitized.push(validOdds.length === mk.odds.length ? mk : { ...mk, odds: validOdds });
  }

  return sanitized.length === match.markets.length ? match : { ...match, markets: sanitized };
}

function derivedFootballExtras(
  matchId: string,
  h: number,
  d: number,
  a: number,
  ouOver?: number,
  ouUnder?: number,
  ouLine = 2.5
): Market[] {
  const dc1x = clampOdds((1 / (1 / h + 1 / d)) * 0.94);
  const dc12 = clampOdds((1 / (1 / h + 1 / a)) * 0.94);
  const dcx2 = clampOdds((1 / (1 / d + 1 / a)) * 0.94);

  const overPrice = ouOver ?? 1.86;
  const underPrice = ouUnder ?? 1.92;
  const over15 = clampOdds(Math.max(1.12, overPrice * 0.68));
  const under15 = clampOdds((1 / Math.max(0.18, 1 - 1 / over15)) * 0.92);
  const ggYes = clampOdds(overPrice * 0.96);
  const ggNo = clampOdds((1 / Math.max(0.18, 1 - 1 / ggYes)) * 0.93);
  const dnb1 = clampOdds((h / (h + a)) * (h + a) * 0.48 + 1.02);
  const dnb2 = clampOdds((a / (h + a)) * (h + a) * 0.48 + 1.02);
  const ht1 = clampOdds(h * 1.28);
  const htX = clampOdds(Math.max(1.75, d * 0.66));
  const ht2 = clampOdds(a * 1.28);
  const combo1Gg = clampOdds(h * ggYes * 0.72);
  const combo2Gg = clampOdds(a * ggYes * 0.72);
  const combo1Ng = clampOdds(h * ggNo * 0.72);

  return [
    {
      id: `${matchId}-1x2`,
      code: '1X2',
      name: '1X2',
      odds: [
        { id: `${matchId}-1`, label: '1', price: h, status: 'open' },
        { id: `${matchId}-x`, label: 'X', price: d, status: 'open' },
        { id: `${matchId}-2`, label: '2', price: a, status: 'open' },
      ],
    },
    {
      id: `${matchId}-dc`,
      code: 'DC',
      name: 'Double Chance',
      odds: [
        { id: `${matchId}-1x`, label: '1X', price: dc1x, status: 'open' },
        { id: `${matchId}-12`, label: '12', price: dc12, status: 'open' },
        { id: `${matchId}-x2`, label: 'X2', price: dcx2, status: 'open' },
      ],
    },
    {
      id: `${matchId}-ou`,
      code: `O/U ${ouLine}`,
      name: `Total Goals O/U ${ouLine}`,
      odds: [
        { id: `${matchId}-o`, label: `Over ${ouLine}`, price: overPrice, status: 'open' },
        { id: `${matchId}-u`, label: `Under ${ouLine}`, price: underPrice, status: 'open' },
      ],
    },
    {
      id: `${matchId}-ou15`,
      code: 'O/U 1.5',
      name: 'Total Goals O/U 1.5',
      odds: [
        { id: `${matchId}-o15`, label: 'Over 1.5', price: over15, status: 'open' },
        { id: `${matchId}-u15`, label: 'Under 1.5', price: under15, status: 'open' },
      ],
    },
    {
      id: `${matchId}-btts`,
      code: 'GG/NG',
      name: 'Both Teams to Score (GG/NG)',
      odds: [
        { id: `${matchId}-gg`, label: 'GG (Yes)', price: ggYes, status: 'open' },
        { id: `${matchId}-ng`, label: 'NG (No)', price: ggNo, status: 'open' },
      ],
    },
    {
      id: `${matchId}-dnb`,
      code: 'DNB',
      name: 'Draw No Bet',
      odds: [
        { id: `${matchId}-dnb1`, label: 'DNB 1', price: dnb1, status: 'open' },
        { id: `${matchId}-dnb2`, label: 'DNB 2', price: dnb2, status: 'open' },
      ],
    },
    {
      id: `${matchId}-1h`,
      code: '1H',
      name: '1st Half 1X2',
      odds: [
        { id: `${matchId}-1h-1`, label: '1H 1', price: ht1, status: 'open' },
        { id: `${matchId}-1h-x`, label: '1H X', price: htX, status: 'open' },
        { id: `${matchId}-1h-2`, label: '1H 2', price: ht2, status: 'open' },
      ],
    },
    {
      id: `${matchId}-mrbtts`,
      code: 'MR_BTTS',
      name: 'Result & Both Teams Score',
      odds: [
        { id: `${matchId}-1gg`, label: '1 & GG', price: combo1Gg, status: 'open' },
        { id: `${matchId}-2gg`, label: '2 & GG', price: combo2Gg, status: 'open' },
        { id: `${matchId}-1ng`, label: '1 & NG', price: combo1Ng, status: 'open' },
      ],
    },
  ];
}

// Parse MoviOdds payload per https://moviodds.com/doc
function parseMoviOddsPayload(payload: unknown): MatchRow[] {
  const rows: MatchRow[] = [];
  if (!payload || typeof payload !== 'object') return rows;
  const root = payload as Record<string, unknown>;
  const list = (root.matches as Array<Record<string, unknown>>) || (root.events as Array<Record<string, unknown>>) || [];
  if (!Array.isArray(list)) return rows;

  for (const obj of list) {
    if (!obj || typeof obj !== 'object') continue;
    const id = String(obj.id || obj.event_id || '');
    const homeName = String(obj.home || obj.home_team || '').trim();
    const awayName = String(obj.away || obj.away_team || '').trim();
    if (!id || !homeName || !awayName) continue;

    const sport = normalizeSportSlug(obj.sport || obj.sport_key);
    const leagueName = String(obj.league || 'International');
    const region = String(obj.region || '');
    const country = inferCountryFromLeague(leagueName, region);
    const league: League = {
      id: `movi-${leagueName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: leagueName,
      country,
      sport,
    };

    const kickoff = String(obj.kickoff_utc || obj.commence_time || new Date(Date.now() + 3_600_000).toISOString());
    const inPlay = Boolean(obj.in_play || obj.is_live);
    const { homeScore, awayScore } = parseScorePair(
      obj.score ?? obj.scores ?? (obj.home_score != null || obj.away_score != null ? { home: obj.home_score, away: obj.away_score } : null)
    );
    const clockObj = (obj.clock as Record<string, unknown>) || {};
    const clockMin = typeof clockObj.min === 'number' ? clockObj.min : null;
    const clockSec = typeof clockObj.sec === 'number' ? clockObj.sec : null;
    const rawClockStr =
      typeof clockObj.clock === 'string' && clockObj.clock.trim()
        ? clockObj.clock.trim()
        : typeof clockObj.time === 'string' && clockObj.time.trim()
          ? clockObj.time.trim()
          : clockMin != null && clockSec != null
            ? `${clockMin}:${String(Math.max(0, Math.min(59, clockSec))).padStart(2, '0')}`
            : null;
    const rawPeriod = clockObj.period ?? obj.period ?? obj.quarter ?? null;

    const rawQuotes = (obj.quotes as Array<Record<string, unknown>>) || [];
    if (!Array.isArray(rawQuotes) || rawQuotes.length === 0) continue;

    // Per MoviOdds docs: once soccer/esoccer is in-play, pre-match group 40 freezes suspended; prefer in-play group 1777
    const hasInPlay1777 = inPlay && rawQuotes.some((q) => String(q.group_id) === '1777' || q.phase === 'inplay');

    const marketBuckets = new Map<string, { code: string; name: string; odds: Odd[] }>();
    const seenQuoteIds = new Set<string>();
    let hasPrimaryHandicap = false;

    for (let i = 0; i < rawQuotes.length; i++) {
      const q = rawQuotes[i];
      if (!q || typeof q !== 'object') continue;
      const gid = String(q.group_id || '');
      const gname = String(q.group_name || 'Market');

      if (hasInPlay1777 && gid === '40' && q.phase !== 'inplay') {
        continue;
      }

      const price = parseRealOdd(q.odds_dec ?? q.price ?? q.odds ?? q.odd ?? q.rate ?? q.value);
      const suspended = Boolean(q.suspended || q.stopped);
      const rawLabelStr = String(q.label || '').trim().toLowerCase();
      // Skip quotes without real odds prices (> 1.0) or placeholder header rows
      if (
        price == null ||
        price <= 1.0 ||
        rawLabelStr === 'winner' ||
        rawLabelStr === 'total' ||
        rawLabelStr === 'handicap (points)'
      ) {
        continue;
      }

      const selId = String(q.sel_id || i);
      const dedupKey = `${gid}|${String(q.market_id || '')}|${selId}`;
      if (seenQuoteIds.has(dedupKey)) continue;
      seenQuoteIds.add(dedupKey);

      const lineStr = String(q.handicap ?? '').trim();
      const lineType = String(q.line || '').trim().toLowerCase();
      const sideRaw = String(q.side || q.label || '').trim();
      const sideLower = sideRaw.toLowerCase();
      const lowerG = gname.toLowerCase();
      const isSoccerSport = sport.slug === 'football' || sport.slug === 'efootball';

      let code = 'OTHER';
      let name = gname;
      let label = String(q.n2 || q.label || q.side || `${i + 1}`);
      let customBucketKey = '';

      const isSoccer1x2Group =
        gid === '1777' ||
        is1x2MarketVariant(gname, gid) ||
        (gid === '40' && isSoccerSport && lowerG !== 'game' && lineType !== 'handicap' && lineType !== 'total');

      if (isSoccer1x2Group && lineType !== 'handicap' && lineType !== 'total') {
        code = isSoccerSport ? '1X2' : 'ML';
        name = isSoccerSport ? '1X2' : 'Winner';
        const role = normalizeOutcomeRole(q.n2 ?? q.label ?? q.side, homeName, awayName, q.sel_id);
        if (role === 'home') label = '1';
        else if (role === 'draw' && isSoccerSport) label = 'X';
        else if (role === 'away') label = '2';
        customBucketKey = code;
      } else if (
        gid === '421' ||
        gid === '981' ||
        gid === '15' ||
        lowerG.includes('match goals') ||
        lowerG.includes('goal line') ||
        lowerG.includes('over/under') ||
        sideLower === 'over' ||
        sideLower === 'under' ||
        lineType.includes('total')
      ) {
        const line = lineStr || String(q.line || '').replace(/[^0-9.]/g, '') || String(q.label || '').replace(/[^0-9.]/g, '') || 'O/U';
        code = line === 'O/U' ? 'TOTAL' : `O/U ${line}`;
        name = isSoccerSport && line !== 'O/U' ? `Total Goals O/U ${line}` : line === 'O/U' ? 'Total O/U' : `Total O/U ${line}`;
        label = sideLower.includes('over')
          ? line === 'O/U'
            ? 'Over'
            : `Over ${line}`
          : sideLower.includes('under')
            ? line === 'O/U'
              ? 'Under'
              : `Under ${line}`
            : `${sideRaw} ${line}`.trim();
        customBucketKey = code;
      } else if (gid === '10115' || gid === '30121' || lowerG.includes('double chance')) {
        code = 'DC';
        name = 'Double Chance';
        const lLower = String(q.label || '').toLowerCase();
        if (q.n2 === '1' || q.n2 === '1X' || (lLower.includes(homeName.toLowerCase()) && lLower.includes('draw'))) label = '1X';
        else if (q.n2 === '2' || q.n2 === 'X2' || (lLower.includes(awayName.toLowerCase()) && lLower.includes('draw'))) label = 'X2';
        else if (q.n2 === 'X' || q.n2 === '12' || (lLower.includes(homeName.toLowerCase()) && lLower.includes(awayName.toLowerCase()))) label = '12';
        customBucketKey = 'DC';
      } else if (lowerG.includes('match result/both teams')) {
        code = 'MR_BTTS';
        name = 'Result & Both Teams Score';
        label = `${String(q.line || '').trim()} & ${sideRaw || label}`.trim();
        customBucketKey = 'MR_BTTS';
      } else if (gid === '10561' || gid === '10565' || lowerG === 'both teams to score' || lowerG === 'both teams score') {
        code = 'GG/NG';
        name = 'Both Teams to Score (GG/NG)';
        const lLower = String(q.label || '').toLowerCase();
        label = lLower.includes('yes') ? 'GG (Yes)' : lLower.includes('no') ? 'NG (No)' : label;
        customBucketKey = 'GG/NG';
      } else if (
        (gid === '112' || gid === '1453' || gid === '96' || gid === '67' || gid === '83' || gid === '40' || gid === '186' || gid === '232' || lowerG === 'game' || lowerG.includes('to win') || lowerG.includes('moneyline')) &&
        (lineType === 'line' || lineType === 'handicap' || lineType.includes('3-way') || (lineStr && (lineStr.startsWith('+') || lineStr.startsWith('-'))))
      ) {
        const lineAbs = lineStr.replace(/^[+-]/, '') || '0';
        const flippedLine = lineStr.startsWith('+') ? `-${lineAbs}` : lineStr.startsWith('-') ? `+${lineAbs}` : lineAbs;
        const homePerspectiveLine = sideLower === awayName.toLowerCase() ? flippedLine : lineStr || '0';
        const bucketId = `HC|${gid}|${String(q.market_id || '')}|${homePerspectiveLine}`;
        const existingHc = marketBuckets.get(bucketId);
        if (existingHc) {
          code = existingHc.code;
          name = existingHc.name;
        } else {
          code = !hasPrimaryHandicap ? 'HANDICAP' : `HC ${homePerspectiveLine}`;
          hasPrimaryHandicap = true;
          name = lineStr ? `Handicap (${homePerspectiveLine})` : 'Handicap / Spread';
        }
        const teamTag =
          sideLower === homeName.toLowerCase()
            ? '1'
            : sideLower === awayName.toLowerCase()
              ? '2'
              : sideLower === 'tie' || sideLower === 'draw'
                ? 'X'
                : sideRaw || String(q.n2 || '');
        label = `${teamTag} (${lineStr || q.label || ''})`.trim();
        customBucketKey = bucketId;
      } else if (
        gid === '112' ||
        gid === '1453' ||
        gid === '96' ||
        gid === '67' ||
        gid === '83' ||
        gid === '40' ||
        gid === '186' ||
        gid === '232' ||
        lowerG === 'game' ||
        lowerG.includes('to win') ||
        lowerG.includes('moneyline')
      ) {
        const mktIdStr = String(q.market_id || '');
        const hasTie = rawQuotes.some(
          (rq) =>
            String(rq.group_id || '') === gid &&
            (!mktIdStr || !rq.market_id || String(rq.market_id) === mktIdStr) &&
            !rq.handicap &&
            !String(rq.line || '').toLowerCase().includes('3-way') &&
            !String(rq.line || '').toLowerCase().includes('handicap') &&
            ['tie', 'draw', 'x'].includes(String(rq.side || rq.label || rq.n2 || '').trim().toLowerCase())
        );
        code = hasTie ? '1X2' : 'ML';
        name = hasTie ? '1X2' : 'Winner';
        if (q.n2 === '1' || sideLower === homeName.toLowerCase()) label = '1';
        else if (q.n2 === '2' || sideLower === awayName.toLowerCase()) label = '2';
        else if (q.n2 === 'X' || sideLower === 'tie' || sideLower === 'draw') label = 'X';
        else if (sideRaw) label = sideRaw;
        customBucketKey = code;
      } else if (gid === '10114' || lowerG.includes('draw no bet')) {
        code = 'DNB';
        name = 'Draw No Bet';
        if (q.n2 === '1' || sideLower === homeName.toLowerCase()) label = 'DNB 1';
        else if (q.n2 === '2' || sideLower === awayName.toLowerCase()) label = 'DNB 2';
        customBucketKey = 'DNB';
      } else if (gid === '47' || lowerG.includes('corner')) {
        code = 'CORNERS';
        name = 'Total Corners';
        label = lineStr ? `${String(q.side || q.label || '')} ${lineStr}`.trim() : label;
        customBucketKey = `CORNERS|${lineStr || 'main'}`;
      } else if (gid === '65' || lowerG.includes('card') || lowerG.includes('booking')) {
        code = 'CARDS';
        name = 'Total Cards';
        label = lineStr ? `${String(q.side || q.label || '')} ${lineStr}`.trim() : label;
        customBucketKey = `CARDS|${lineStr || 'main'}`;
      } else if (lowerG.includes('half') || lowerG.includes('1st half')) {
        code = '1H';
        name = gname;
        customBucketKey = `1H|${gname}`;
      } else if (lowerG.includes('handicap') || lowerG.includes('spread')) {
        const lineAbs = lineStr.replace(/^[+-]/, '') || '0';
        const flippedLine = lineStr.startsWith('+') ? `-${lineAbs}` : lineStr.startsWith('-') ? `+${lineAbs}` : lineAbs;
        const homePerspectiveLine = sideLower === awayName.toLowerCase() ? flippedLine : lineStr || '0';
        const bucketId = `HC|${gid}|${String(q.market_id || '')}|${homePerspectiveLine}`;
        const existingHc = marketBuckets.get(bucketId);
        if (existingHc) {
          code = existingHc.code;
          name = existingHc.name;
        } else {
          code = !hasPrimaryHandicap ? 'HANDICAP' : `HC ${homePerspectiveLine}`;
          hasPrimaryHandicap = true;
          name = lineStr ? `${gname} (${homePerspectiveLine})` : gname;
        }
        const teamTag = sideLower === homeName.toLowerCase() ? '1' : sideLower === awayName.toLowerCase() ? '2' : String(q.n2 || sideRaw || '');
        label = lineStr ? `${teamTag} (${lineStr})`.trim() : label;
        customBucketKey = bucketId;
      } else if (lowerG.includes('total')) {
        code = lineStr ? `O/U ${lineStr}` : 'TOTAL';
        name = lineStr ? `Total O/U ${lineStr}` : gname;
        label = lineStr ? `${String(q.side || q.label || '')} ${lineStr}`.trim() : label;
        customBucketKey = code;
      }

      const bucketKey = customBucketKey || `${code}|${name}`;
      const oddObj: Odd = {
        id: `movi-${id}-${gid}-${selId}`,
        label,
        price,
        status: suspended ? 'suspended' : 'open',
      };
      const existingBucket = marketBuckets.get(bucketKey);
      if (existingBucket) {
        if (!existingBucket.odds.some((o) => o.label === oddObj.label)) {
          existingBucket.odds.push(oddObj);
        }
      } else {
        marketBuckets.set(bucketKey, { code, name, odds: [oddObj] });
      }
    }

    const matchId = `movi-${id}`;
    const markets: Market[] = [];
    const seenFinalCodes = new Set<string>();
    const seenFinalFamilies = new Set<string>();
    for (const [bKey, bucket] of marketBuckets.entries()) {
      if (bucket.odds.length < 2) continue;

      let finalCode = bucket.code;
      let finalName = bucket.name;
      if (finalCode === '1X2' && bucket.odds.length === 2 && !bucket.odds.some((o) => o.label === 'X')) {
        finalCode = 'ML';
        finalName = 'Winner';
      }

      const codeUpper = finalCode.trim().toUpperCase();
      const fam = canonicalMarketFamily(codeUpper);
      if (seenFinalCodes.has(codeUpper)) continue;
      if (fam === 'WIN_ML' && seenFinalFamilies.has('WIN_ML')) continue;
      seenFinalCodes.add(codeUpper);
      seenFinalFamilies.add(fam);

      if (finalCode === '1X2') {
        const order = { '1': 0, X: 1, '2': 2 } as Record<string, number>;
        bucket.odds.sort((a, b) => (order[a.label] ?? 9) - (order[b.label] ?? 9));
      } else if (finalCode === 'ML') {
        const order = { '1': 0, '2': 1 } as Record<string, number>;
        bucket.odds.sort((a, b) => (order[a.label] ?? 9) - (order[b.label] ?? 9));
      } else if (finalCode === 'DC') {
        const order = { '1X': 0, '12': 1, X2: 2 } as Record<string, number>;
        bucket.odds.sort((a, b) => (order[a.label] ?? 9) - (order[b.label] ?? 9));
      }
      markets.push({
        id: `${matchId}-${bKey.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        code: finalCode,
        name: finalName,
        odds: bucket.odds,
      });
    }

    // Supplement scheduled football matches that only came back with 1X2 (e.g., ?groups=40); never synthesize live markets
    if (sport.slug === 'football' && !inPlay) {
      const m1x2 = markets.find((m) => m.code === '1X2');
      if (m1x2 && m1x2.odds.length === 3) {
        const h = m1x2.odds.find((o) => o.label === '1')?.price ?? 2.2;
        const d = m1x2.odds.find((o) => o.label === 'X')?.price ?? 3.25;
        const a = m1x2.odds.find((o) => o.label === '2')?.price ?? 3.1;
        const extras = derivedFootballExtras(matchId, h, d, a);
        for (const ex of extras) {
          if (ex.code === '1X2') continue;
          if (ex.code.startsWith('O/U') && markets.some((m) => m.code.startsWith('O/U'))) continue;
          if (!markets.some((m) => m.code === ex.code)) {
            markets.push(ex);
          }
        }
      }
    }

    if (!inPlay && markets.length === 0) continue;

    const moviLivePeriod = inPlay
      ? sport.slug === 'football' || sport.slug === 'efootball'
        ? (clockMin ?? 1) > 45
          ? '2H'
          : '1H'
        : sport.slug === 'basketball'
          ? MatchTimeFormatter.normalizeBasketballPeriod(String(rawPeriod ?? '')) || 'LIVE'
          : rawPeriod
            ? String(rawPeriod)
            : 'LIVE'
      : null;

    rows.push(
      sanitizeLiveMarkets({
        id: matchId,
        kickoff,
        status: inPlay ? 'live' : 'scheduled',
        homeScore,
        awayScore,
        liveMinute: inPlay ? (sport.slug === 'football' || sport.slug === 'efootball' ? clockMin ?? 1 : clockMin) : null,
        livePeriod: moviLivePeriod,
        liveClock: inPlay ? rawClockStr : null,
        league,
        home: {
          name: homeName,
          shortName: homeName.slice(0, 3).toUpperCase(),
          logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(homeName) : null,
        },
        away: {
          name: awayName,
          shortName: awayName.slice(0, 3).toUpperCase(),
          logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(awayName) : null,
        },
        markets,
        stats: null,
      })
    );
  }
  return rows;
}

function parseEspnEvent(
  event: Record<string, unknown>,
  meta: { leagueId: string; leagueName: string; country: string; sportSlug: string; sportName: string }
): MatchRow | null {
  const id = String(event.id || '');
  const comps = (event.competitions as Array<Record<string, unknown>>) || [];
  const comp = comps[0];
  if (!id || !comp) return null;

  const competitors = (comp.competitors as Array<Record<string, unknown>>) || [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
  if (!homeComp || !awayComp) return null;

  const homeTeam = (homeComp.team as Record<string, unknown>) || {};
  const awayTeam = (awayComp.team as Record<string, unknown>) || {};
  const homeName = String(homeTeam.displayName || homeTeam.name || homeTeam.shortDisplayName || '');
  const awayName = String(awayTeam.displayName || awayTeam.name || awayTeam.shortDisplayName || '');
  if (!homeName || !awayName) return null;

  const statusObj = (comp.status as Record<string, unknown>) || (event.status as Record<string, unknown>) || {};
  const statusType = (statusObj.type as Record<string, unknown>) || {};
  const state = String(statusType.state || 'pre').toLowerCase();
  const status: 'scheduled' | 'live' | 'finished' =
    state === 'in' ? 'live' : state === 'post' ? 'finished' : 'scheduled';

  const rawDisplayClock = String(statusObj.displayClock || '').trim();
  const clockStr = rawDisplayClock.replace(/'/g, '').trim();
  const shortDetail = String(statusType.shortDetail || statusType.detail || '').trim();
  const statusTypeName = String(statusType.name || '').toUpperCase();
  const periodNum = Number(statusObj.period ?? 1) || 1;
  const isFootball = meta.sportSlug === 'football' || meta.sportSlug === 'efootball';
  const isBasketball = meta.sportSlug === 'basketball';

  let liveMinute: number | null = null;
  let livePeriod: string | null = null;
  let liveClock: string | null = null;

  if (status === 'live') {
    if (isFootball) {
      const isHalftime =
        statusTypeName === 'STATUS_HALFTIME' ||
        shortDetail.toLowerCase().includes('halftime') ||
        shortDetail.toUpperCase() === 'HT';
      const stoppageMatch = (rawDisplayClock || shortDetail).match(/(\d{1,3})\s*['’]?\s*\+\s*(\d{1,2})/);
      const baseMinMatch = (clockStr || shortDetail).match(/^(\d{1,3})/);
      if (isHalftime) {
        liveMinute = 45;
        livePeriod = 'HT';
      } else if (stoppageMatch) {
        const base = Number.parseInt(stoppageMatch[1], 10);
        const added = Number.parseInt(stoppageMatch[2], 10);
        liveMinute = Number.isFinite(base) ? base : periodNum > 1 ? 90 : 45;
        livePeriod = liveMinute <= 45 ? '1H' : '2H';
        liveClock = `${liveMinute}+${added}'`;
      } else {
        liveMinute = baseMinMatch ? Number.parseInt(baseMinMatch[1], 10) : periodNum * 15;
        livePeriod = liveMinute > 45 ? '2H' : '1H';
      }
    } else if (isBasketball) {
      const sdLower = shortDetail.toLowerCase();
      if (statusTypeName === 'STATUS_HALFTIME' || sdLower.includes('halftime')) {
        livePeriod = 'HT';
        liveClock = null;
      } else {
        livePeriod = periodNum > 4 ? (periodNum === 5 ? 'OT' : `OT${periodNum - 4}`) : `Q${periodNum}`;
        if (statusTypeName === 'STATUS_END_PERIOD' || sdLower.startsWith('end')) {
          liveClock = 'End';
        } else if (clockStr && clockStr !== '0:00') {
          liveClock = clockStr;
        }
      }
      liveMinute = null;
    } else {
      liveMinute = null;
      livePeriod = shortDetail || `P${periodNum}`;
      liveClock = clockStr || null;
    }
  }

  const kickoff = String(event.date || comp.date || new Date().toISOString());
  const homeScore = Number.parseInt(String(homeComp.score ?? '0'), 10) || 0;
  const awayScore = Number.parseInt(String(awayComp.score ?? '0'), 10) || 0;

  let quarterScores: { home: number[]; away: number[] } | null = null;
  if (isBasketball && Array.isArray(homeComp.linescores) && Array.isArray(awayComp.linescores)) {
    const hLines = (homeComp.linescores as Array<Record<string, unknown>>)
      .map((ls) => Number(ls.value ?? ls.displayValue ?? 0))
      .filter((n) => Number.isFinite(n));
    const aLines = (awayComp.linescores as Array<Record<string, unknown>>)
      .map((ls) => Number(ls.value ?? ls.displayValue ?? 0))
      .filter((n) => Number.isFinite(n));
    if (hLines.length > 0 && aLines.length > 0) {
      quarterScores = { home: hLines, away: aLines };
    }
  }

  const matchId = `espn-${id}`;
  const rawOddsList = (comp.odds as Array<Record<string, unknown>>) || [];
  const dkOdds = rawOddsList.find((o) => o && typeof o === 'object') ?? null;

  const markets: Market[] = [];
  // Read live current.odds for live matches and close/open odds for scheduled matches; never fabricate missing odds
  if (dkOdds && (status === 'scheduled' || status === 'live')) {
    const ml = (dkOdds.moneyline as Record<string, unknown>) || {};
    const pickLineOdds = (sideObj: unknown): unknown => {
      if (!sideObj || typeof sideObj !== 'object') return null;
      const s = sideObj as Record<string, Record<string, unknown> | undefined>;
      if (status === 'live') {
        return s.current?.odds;
      }
      return s.close?.odds ?? s.open?.odds ?? s.current?.odds;
    };

    const homeTeamOdds = (dkOdds.homeTeamOdds as Record<string, unknown> | undefined) ?? undefined;
    const awayTeamOdds = (dkOdds.awayTeamOdds as Record<string, unknown> | undefined) ?? undefined;
    const homeMlRaw = pickLineOdds(ml.home) ?? (status === 'scheduled' ? homeTeamOdds?.moneyLine : null);
    const awayMlRaw = pickLineOdds(ml.away) ?? (status === 'scheduled' ? awayTeamOdds?.moneyLine : null);
    const drawMlRaw =
      pickLineOdds(ml.draw) ??
      (status === 'scheduled' ? (dkOdds.drawOdds as Record<string, unknown> | undefined)?.moneyLine : null);

    const total = (dkOdds.total as Record<string, unknown>) || {};
    const overRaw = pickLineOdds(total.over);
    const underRaw = pickLineOdds(total.under);
    const overObj = (total.over as Record<string, Record<string, unknown> | undefined> | undefined);
    const rawLineVal =
      status === 'live'
        ? (overObj?.current?.line ?? dkOdds.overUnder)
        : (dkOdds.overUnder ?? overObj?.close?.line ?? overObj?.open?.line);
    const rawLineNum =
      typeof rawLineVal === 'number'
        ? rawLineVal
        : Number(String(rawLineVal ?? '').trim().replace(/^[ouOU]/, ''));
    const overUnderLine = Number.isFinite(rawLineNum) && rawLineNum > 0 ? rawLineNum : Number.NaN;

    const h = parseRealOdd(homeMlRaw);
    const d = parseRealOdd(drawMlRaw);
    const a = parseRealOdd(awayMlRaw);
    const overPrice = parseRealOdd(overRaw);
    const underPrice = parseRealOdd(underRaw);

    if (meta.sportSlug === 'football') {
      if (h != null && d != null && a != null) {
        markets.push({
          id: `${matchId}-1x2`,
          code: '1X2',
          name: '1X2',
          odds: [
            { id: `${matchId}-1`, label: '1', price: h, status: 'open' },
            { id: `${matchId}-x`, label: 'X', price: d, status: 'open' },
            { id: `${matchId}-2`, label: '2', price: a, status: 'open' },
          ],
        });
      } else if (h != null && a != null) {
        markets.push({
          id: `${matchId}-ml`,
          code: 'ML',
          name: 'Winner',
          odds: [
            { id: `${matchId}-1`, label: '1', price: h, status: 'open' },
            { id: `${matchId}-2`, label: '2', price: a, status: 'open' },
          ],
        });
      }
      if (overPrice != null && underPrice != null && Number.isFinite(overUnderLine) && overUnderLine > 0) {
        markets.push({
          id: `${matchId}-ou`,
          code: `O/U ${overUnderLine}`,
          name: `Total Goals O/U ${overUnderLine}`,
          odds: [
            { id: `${matchId}-o`, label: `Over ${overUnderLine}`, price: overPrice, status: 'open' },
            { id: `${matchId}-u`, label: `Under ${overUnderLine}`, price: underPrice, status: 'open' },
          ],
        });
      }
      if (status === 'scheduled' && h != null && d != null && a != null) {
        const extras = derivedFootballExtras(
          matchId,
          h,
          d,
          a,
          overPrice ?? undefined,
          underPrice ?? undefined,
          Number.isFinite(overUnderLine) && overUnderLine > 0 ? overUnderLine : 2.5
        );
        for (const ex of extras) {
          if (ex.code === '1X2') continue;
          if (ex.code.startsWith('O/U') && markets.some((m) => m.code.startsWith('O/U'))) continue;
          if (!markets.some((m) => m.code === ex.code)) {
            markets.push(ex);
          }
        }
      }
    } else {
      if (h != null && a != null) {
        markets.push({
          id: `${matchId}-ml`,
          code: 'ML',
          name: 'Winner',
          odds: [
            { id: `${matchId}-1`, label: '1', price: h, status: 'open' },
            { id: `${matchId}-2`, label: '2', price: a, status: 'open' },
          ],
        });
      }
      if (overPrice != null && underPrice != null && Number.isFinite(overUnderLine) && overUnderLine > 0) {
        markets.push({
          id: `${matchId}-tot`,
          code: 'TOTAL',
          name: `Total Points O/U ${overUnderLine}`,
          odds: [
            { id: `${matchId}-over`, label: `Over ${overUnderLine}`, price: overPrice, status: 'open' },
            { id: `${matchId}-under`, label: `Under ${overUnderLine}`, price: underPrice, status: 'open' },
          ],
        });
      }
    }

    const spread = (dkOdds.pointSpread as Record<string, unknown>) || {};
    const hSpreadSide = spread.home as Record<string, Record<string, unknown> | undefined> | undefined;
    const aSpreadSide = spread.away as Record<string, Record<string, unknown> | undefined> | undefined;
    const hSpread = status === 'live' ? hSpreadSide?.current : hSpreadSide?.close ?? hSpreadSide?.open;
    const aSpread = status === 'live' ? aSpreadSide?.current : aSpreadSide?.close ?? aSpreadSide?.open;
    const hSpreadOdd = parseRealOdd(hSpread?.odds);
    const aSpreadOdd = parseRealOdd(aSpread?.odds);
    if (hSpreadOdd != null && aSpreadOdd != null) {
      markets.push({
        id: `${matchId}-hc`,
        code: 'HANDICAP',
        name: 'Handicap / Spread',
        odds: [
          { id: `${matchId}-hc1`, label: `1 (${String(hSpread?.line || '0')})`, price: hSpreadOdd, status: 'open' },
          { id: `${matchId}-hc2`, label: `2 (${String(aSpread?.line || '0')})`, price: aSpreadOdd, status: 'open' },
        ],
      });
    }
  }

  const homeLogoRaw = typeof homeTeam.logo === 'string' && homeTeam.logo ? homeTeam.logo : null;
  const awayLogoRaw = typeof awayTeam.logo === 'string' && awayTeam.logo ? awayTeam.logo : null;
  const homeLogo =
    homeLogoRaw || (meta.sportSlug === 'football' ? resolveFootballLogoUrl(homeName) : null);
  const awayLogo =
    awayLogoRaw || (meta.sportSlug === 'football' ? resolveFootballLogoUrl(awayName) : null);

  return {
    id: matchId,
    kickoff,
    status,
    homeScore,
    awayScore,
    liveMinute,
    livePeriod,
    liveClock,
    quarterScores,
    league: {
      id: meta.leagueId,
      name: meta.leagueName,
      country: meta.country,
      sport: { slug: meta.sportSlug, name: meta.sportName },
    },
    home: {
      name: homeName,
      shortName: String(homeTeam.abbreviation || homeName.slice(0, 3)).toUpperCase(),
      logoUrl: homeLogo,
    },
    away: {
      name: awayName,
      shortName: String(awayTeam.abbreviation || awayName.slice(0, 3)).toUpperCase(),
      logoUrl: awayLogo,
    },
    markets,
    stats: null,
  };
}

// Parse FanLineWire payloads per https://fanlinewire.com/docs (/v1/nj/markets, /v1/board.json, and /odds.json)
const FANLINE_CLOSED_STATUSES = new Set(['CLOSED', 'SETTLED', 'FINISHED', 'ENDED', 'CANCELLED', 'CANCELED', 'VOID']);

export function parseFanlinePayload(payload: unknown): MatchRow[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;
  const rows: MatchRow[] = [];

  const marketsArr = obj.markets as Array<Record<string, unknown>> | undefined;
  const formatAMarkets = Array.isArray(marketsArr)
    ? marketsArr.filter((m) => m && typeof m === 'object' && m.home_team && m.away_team && Array.isArray(m.selections))
    : [];
  const formatBFromMarkets = Array.isArray(marketsArr)
    ? marketsArr.filter((m) => m && typeof m === 'object' && m.fixture && Array.isArray(m.prices))
    : [];

  // Format A: /v1/{state}/markets -> { markets: [{ event_id, league, event, away_team, home_team, start_time, market_name, category, status, inplay, selections }] }
  if (formatAMarkets.length > 0) {
    const byEvent = new Map<
      string,
      {
        eventId: string;
        league: string;
        home: string;
        away: string;
        startTime: string;
        inplay: boolean;
        markets: Market[];
      }
    >();

    for (const m of formatAMarkets) {
      const eventId = String(m.event_id || m.market_id || '');
      const home = String(m.home_team || '').trim();
      const away = String(m.away_team || '').trim();
      if (!eventId || !home || !away) continue;

      const rawStatus = String(m.status || 'OPEN').toUpperCase();
      if (FANLINE_CLOSED_STATUSES.has(rawStatus)) continue;

      const isOpen = rawStatus === 'OPEN';
      const marketName = String(m.market_name || m.category || 'Moneyline');
      const cat = String(m.category || '').toUpperCase();
      const code = cat === 'MONEYLINE' ? 'ML' : cat === 'SPREAD' ? 'HANDICAP' : cat === 'TOTAL' ? 'TOTAL' : cat || 'ML';
      const sels = (m.selections as Array<Record<string, unknown>>) || [];

      let mk: Market | null = null;
      if (code === 'ML' || is1x2MarketVariant(marketName, m.market_id as string | number | undefined)) {
        const suspendedEntries = sels.map((s) => ({
          ...s,
          suspended: !isOpen || String(s.status || 'ACTIVE').toUpperCase() !== 'ACTIVE',
        }));
        mk = normalize1x2Market({
          matchId: `fl-${eventId}`,
          marketId: m.market_id as string | number | undefined,
          marketName,
          rawEntries: suspendedEntries,
          homeName: home,
          awayName: away,
          suspended: !isOpen,
        });
      }

      if (!mk) {
        const odds: Odd[] = [];
        for (let idx = 0; idx < Math.min(sels.length, 3); idx++) {
          const s = sels[idx];
          const price = extractDecimalPrice(s);
          if (price == null) continue;
          odds.push({
            id: `fl-${eventId}-${String(m.market_id || idx)}-${String(s.selection_id || idx)}`,
            label: s.handicap != null ? `${String(s.name || idx + 1)} (${String(s.handicap)})` : String(s.name || idx + 1),
            price,
            status: isOpen && String(s.status || 'ACTIVE').toUpperCase() === 'ACTIVE' ? 'open' : 'suspended',
          });
        }
        if (odds.length < 2) continue;
        mk = { id: `fl-${eventId}-${String(m.market_id || marketName)}`, code, name: marketName, odds };
      }

      const parsedStart = m.start_time ? Date.parse(String(m.start_time)) : Number.NaN;
      const fallbackStart = Boolean(m.inplay)
        ? new Date().toISOString()
        : new Date(Date.now() + 2 * 3_600_000).toISOString();
      const startTime = !Number.isNaN(parsedStart) ? new Date(parsedStart).toISOString() : fallbackStart;

      const existing = byEvent.get(eventId);
      if (existing) {
        existing.markets.push(mk);
        existing.inplay = existing.inplay || Boolean(m.inplay);
      } else {
        byEvent.set(eventId, {
          eventId,
          league: String(m.league || 'US Sports').toUpperCase(),
          home,
          away,
          startTime,
          inplay: Boolean(m.inplay),
          markets: [mk],
        });
      }
    }

    for (const item of byEvent.values()) {
      const sport = normalizeSportSlug(item.league);
      const isFoot = sport.slug === 'football' || sport.slug === 'efootball';
      const derived = item.inplay && isFoot ? deriveElapsedFootballClock(item.startTime) : null;
      rows.push(
        sanitizeLiveMarkets({
          id: `fanline-${item.eventId}`,
          kickoff: item.startTime,
          status: item.inplay ? 'live' : 'scheduled',
          homeScore: 0,
          awayScore: 0,
          liveMinute: derived ? derived.minute : null,
          livePeriod: item.inplay ? (derived?.period ?? 'LIVE') : null,
          league: {
            id: `fl-${item.league.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            name: item.league,
            country: inferCountryFromLeague(item.league, 'USA'),
            sport,
          },
          home: {
            name: item.home,
            shortName: item.home.slice(0, 3).toUpperCase(),
            logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(item.home) : null,
          },
          away: {
            name: item.away,
            shortName: item.away.slice(0, 3).toUpperCase(),
            logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(item.away) : null,
          },
          markets: item.markets,
          stats: null,
        })
      );
    }
    return rows;
  }

  // Format B: /odds.json ({ fixtures: [...] }) AND /v1/board.json ({ markets: [{ fixture, sport, market, inplay, prices }] })
  const fixtures = [
    ...((obj.fixtures as Array<Record<string, unknown>> | undefined) || []),
    ...formatBFromMarkets,
  ];
  if (fixtures.length === 0) return rows;

  const grouped = new Map<
    string,
    {
      sport: { slug: string; name: string };
      leagueHint: string | null;
      home: string;
      away: string;
      inplay: boolean;
      kickoff: string;
      hasExplicitStart: boolean;
      markets: Market[];
    }
  >();

  for (const fx of fixtures) {
    const title = String(fx.fixture || '').trim();
    if (!title) continue;
    let home = '';
    let away = '';
    if (title.includes(' @ ')) {
      const parts = title.split(' @ ');
      away = parts[0].trim();
      home = parts[1].trim();
    } else if (/\s+vs?\.?\s+/i.test(title)) {
      const parts = title.split(/\s+vs?\.?\s+/i);
      home = parts[0].trim();
      away = (parts.slice(1).join(' v ') || '').trim();
    }
    if (!home || !away) continue;

    const fxStatus = String(fx.status || 'OPEN').toUpperCase();
    if (FANLINE_CLOSED_STATUSES.has(fxStatus)) continue;

    const sport = normalizeSportSlug(fx.sport);
    const key = `${sport.slug}__${home}__${away}`;
    const inplay = Boolean(fx.inplay);
    const isOpen = fxStatus === 'OPEN';
    const marketName = String(fx.market || 'Moneyline');
    const prices = (fx.prices as Array<Record<string, unknown>>) || [];
    if (prices.length === 0) continue;

    const slugId = `fl-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;
    const mLower = marketName.toLowerCase();
    const isMoneylineOr1x2 =
      is1x2MarketVariant(marketName, fx.market_id as string | number | undefined) ||
      mLower.includes('moneyline');
    const marketCode = isMoneylineOr1x2
      ? (sport.slug === 'football' || sport.slug === 'efootball') && prices.length >= 3
        ? '1X2'
        : mLower.includes('3-way') || mLower.includes('3way')
          ? '1X2'
          : 'ML'
      : mLower.includes('spread') || mLower.includes('puck') || mLower.includes('handicap')
        ? 'HANDICAP'
        : mLower.includes('total')
          ? 'TOTAL'
          : marketName.toUpperCase().slice(0, 10);

    let mk: Market | null = null;
    if (isMoneylineOr1x2) {
      mk = normalize1x2Market({
        matchId: slugId,
        marketId: fx.market_id as string | number | undefined,
        marketName: marketCode === '1X2' ? '1X2' : marketName,
        rawEntries: prices,
        homeName: home,
        awayName: away,
        suspended: !isOpen,
        sportSlug: sport.slug,
      });
    }

    if (!mk) {
      const parsedOdds: Odd[] = [];
      let lineHint: number | null = null;
      for (let idx = 0; idx < Math.min(prices.length, 3); idx++) {
        const p = prices[idx];
        const price = extractDecimalPrice(p);
        if (price == null) continue;
        const defaultLabels =
          marketCode === '1X2'
            ? ['1', 'X', '2']
            : marketCode === 'TOTAL'
              ? ['Over', 'Under']
              : ['1', '2'];
        const rawLabel =
          String(p.selection_id || '') === '58805'
            ? 'X'
            : String(p.label || p.name || defaultLabels[idx] || `${idx + 1}`).trim();
        const rawHandicap = p.handicap ?? p.line ?? p.points;
        const handicapNum =
          rawHandicap != null && String(rawHandicap).trim() !== ''
            ? Number(rawHandicap)
            : Number.NaN;
        let label = rawLabel;
        if (Number.isFinite(handicapNum)) {
          if (lineHint == null) lineHint = Math.abs(handicapNum);
          if (marketCode === 'TOTAL' && !/\d/.test(rawLabel)) {
            label = `${rawLabel} ${handicapNum}`;
          } else if (
            (marketCode === 'HANDICAP' || /spread|handicap|hdp/i.test(marketName)) &&
            !/\([+-]?\d+(?:\.\d+)?\)/.test(rawLabel)
          ) {
            const signed = handicapNum > 0 ? `+${handicapNum}` : `${handicapNum}`;
            label = `${rawLabel} (${signed})`;
          }
        }
        parsedOdds.push({
          id: `${slugId}-${marketCode.toLowerCase()}-${idx}-${String(p.selection_id || idx)}`,
          label,
          price,
          status: isOpen ? 'open' : 'suspended',
        });
      }
      if (parsedOdds.length < 2) continue;
      const resolvedMarketName =
        marketCode === 'TOTAL' && lineHint != null && !/\d/.test(marketName)
          ? `Over/Under ${lineHint}`
          : marketName;
      mk = {
        id: `${slugId}-${resolvedMarketName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        code: marketCode,
        name: resolvedMarketName,
        odds: parsedOdds,
      };
    }

    const parsedStart =
      fx.start_time || fx.commence_time || fx.kickoff
        ? Date.parse(String(fx.start_time || fx.commence_time || fx.kickoff))
        : Number.NaN;
    const hasExplicitStart = !Number.isNaN(parsedStart);
    const computedKickoff = hasExplicitStart
      ? new Date(parsedStart).toISOString()
      : inplay
        ? new Date().toISOString()
        : new Date(Date.now() + 2 * 3_600_000).toISOString();

    const leagueHint = typeof fx.league === 'string' && fx.league.trim() ? fx.league.trim() : null;
    const existing = grouped.get(key);

    if (existing) {
      existing.markets = nonDestructiveMergeMarkets(existing.markets, [mk], false);
      existing.inplay = existing.inplay || inplay;
      if (!existing.leagueHint && leagueHint) existing.leagueHint = leagueHint;
      if (!existing.hasExplicitStart && hasExplicitStart) {
        existing.kickoff = computedKickoff;
        existing.hasExplicitStart = true;
      }
    } else {
      grouped.set(key, {
        sport,
        leagueHint,
        home,
        away,
        inplay,
        kickoff: computedKickoff,
        hasExplicitStart,
        markets: [mk],
      });
    }
  }

  for (const [key, item] of grouped.entries()) {
    const id = `fanline-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;
    const leagueName =
      item.leagueHint ||
      (item.sport.slug === 'basketball'
        ? 'Live Basketball'
        : item.sport.slug === 'hockey'
          ? 'NHL & Pro Hockey'
          : item.sport.slug === 'tennis'
            ? 'Pro Tennis Tour'
            : 'Live Football');
    const finalMarkets = [...item.markets];
    if (item.sport.slug === 'football' && !item.inplay) {
      const m1x2 = finalMarkets.find((m) => m.code === '1X2');
      if (m1x2 && m1x2.odds.length === 3) {
        const h = m1x2.odds.find((o) => o.label === '1')?.price ?? 2.2;
        const d = m1x2.odds.find((o) => o.label === 'X')?.price ?? 3.25;
        const a = m1x2.odds.find((o) => o.label === '2')?.price ?? 3.1;
        for (const ex of derivedFootballExtras(id, h, d, a)) {
          if (ex.code === '1X2') continue;
          if (ex.code.startsWith('O/U') && finalMarkets.some((m) => m.code.startsWith('O/U') || m.code === 'TOTAL')) continue;
          if (!finalMarkets.some((m) => m.code === ex.code)) finalMarkets.push(ex);
        }
      }
    }
    const isFoot = item.sport.slug === 'football' || item.sport.slug === 'efootball';
    const derived = item.inplay && isFoot && item.hasExplicitStart ? deriveElapsedFootballClock(item.kickoff) : null;
    rows.push(
      sanitizeLiveMarkets({
        id,
        kickoff: item.kickoff,
        status: item.inplay ? 'live' : 'scheduled',
        homeScore: 0,
        awayScore: 0,
        liveMinute: derived ? derived.minute : null,
        livePeriod: item.inplay ? (derived?.period ?? 'LIVE') : null,
        league: {
          id: `fl-${item.sport.slug}`,
          name: leagueName,
          country: inferCountryFromLeague(leagueName, null),
          sport: item.sport,
        },
        home: {
          name: item.home,
          shortName: item.home.slice(0, 3).toUpperCase(),
          logoUrl: item.sport.slug === 'football' ? resolveFootballLogoUrl(item.home) : null,
        },
        away: {
          name: item.away,
          shortName: item.away.slice(0, 3).toUpperCase(),
          logoUrl: item.sport.slug === 'football' ? resolveFootballLogoUrl(item.away) : null,
        },
        markets: finalMarkets,
        stats: null,
      })
    );
  }
  return rows;
}

const STALE_OR_ABNORMAL_STATUS_RE =
  /abnormal|postponed|cancel|abandoned|delayed|suspended|interrupted|walkover|retired|awarded|to be determined|tbd|finished|ended/i;

// Parse SportScore widget matches per https://sportscore.com/developers/
export function parseSportScoreMatches(payload: unknown, defaultSport: string): MatchRow[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;
  const list = (obj.matches as Array<Record<string, unknown>>) || [];
  if (!Array.isArray(list)) return [];

  const sport = normalizeSportSlug(obj.sport || defaultSport);
  const rows: MatchRow[] = [];
  const now = Date.now();

  for (const item of list) {
    const homeName = String(item.home || '').trim();
    const awayName = String(item.away || '').trim();
    if (!homeName || !awayName) continue;

    const rawStatus = String(item.status || '').toLowerCase();
    const statusText = String(item.status_text || '').trim();
    const kickoffIso = String(item.time || new Date().toISOString());
    const koMs = Date.parse(kickoffIso);
    const pastKickoffMs = !Number.isNaN(koMs) ? now - koMs : 0;

    const isExplicitFinished =
      rawStatus === 'finished' ||
      rawStatus === 'ended' ||
      STALE_OR_ABNORMAL_STATUS_RE.test(statusText) ||
      STALE_OR_ABNORMAL_STATUS_RE.test(rawStatus);
    const isLive =
      !isExplicitFinished &&
      (rawStatus === 'live' || rawStatus === 'in_play' || rawStatus === 'inprogress');
    const isStaleScheduled = !isExplicitFinished && !isLive && pastKickoffMs > 150 * 60_000;
    const isStaleLive = isLive && sport.slug !== 'cricket' && pastKickoffMs > 240 * 60_000;
    const finalStatus: MatchRow['status'] =
      isExplicitFinished || isStaleScheduled || isStaleLive
        ? 'finished'
        : isLive
          ? 'live'
          : 'scheduled';

    const rawHomeScoreStr = item.home_score != null ? String(item.home_score).trim() : '';
    const rawAwayScoreStr = item.away_score != null ? String(item.away_score).trim() : '';
    const homeScoreNum = Number.parseInt(rawHomeScoreStr || '0', 10);
    const awayScoreNum = Number.parseInt(rawAwayScoreStr || '0', 10);
    const homeScore = Number.isFinite(homeScoreNum) ? homeScoreNum : 0;
    const awayScore = Number.isFinite(awayScoreNum) ? awayScoreNum : 0;
    const homeScoreText =
      rawHomeScoreStr && !/^\d+$/.test(rawHomeScoreStr) ? rawHomeScoreStr : null;
    const awayScoreText =
      rawAwayScoreStr && !/^\d+$/.test(rawAwayScoreStr) ? rawAwayScoreStr : null;
    const isFoot = sport.slug === 'football' || sport.slug === 'efootball';
    const isHalftime = /^(ht|half\s*-?\s*time|break)$/i.test(statusText);
    const stoppageMatch = statusText.match(/(\d{1,3})\s*['’]?\s*\+\s*(\d{1,2})/);
    const statusMinMatch =
      statusText.match(/^(\d{1,3})\s*['’]?$/) || statusText.match(/\b(\d{1,3})\s*(?:min|['’])/i);
    const explicitLiveMin =
      item.live_minute != null && Number(item.live_minute) > 0 ? Number(item.live_minute) : null;
    const statusParsedMin = stoppageMatch
      ? Number.parseInt(stoppageMatch[1], 10)
      : statusMinMatch
        ? Number.parseInt(statusMinMatch[1], 10)
        : null;
    const derivedFromKickoff =
      finalStatus === 'live' && isFoot ? deriveElapsedFootballClock(kickoffIso) : null;
    const liveMin = isFoot
      ? explicitLiveMin ?? statusParsedMin ?? (isHalftime ? 45 : derivedFromKickoff?.minute ?? null)
      : explicitLiveMin && explicitLiveMin > 0
        ? explicitLiveMin
        : null;

    const leagueName = String(item.competition || 'International League');
    const country = inferCountryFromLeague(leagueName, String(item.country || 'International'));
    const urlParts = String(item.url || '').split('/').filter(Boolean);
    const widgetMatchId = urlParts[urlParts.length - 1] || '';
    const slug = (widgetMatchId || `${item.home_slug || homeName}-${item.away_slug || awayName}`)
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const matchId = `ss-${slug}`;

    // SportScore supplies live score & period data only without odds — keep markets empty unless real odds feed merges
    const markets: Market[] = [];

    const rawSsClock = String(item.clock || item.time_remaining || '').trim();
    const extractedClockMatch =
      rawSsClock ||
      (stoppageMatch ? `${stoppageMatch[1]}+${stoppageMatch[2]}'` : statusText.match(/\b(\d{1,2}:\d{2})\b/)?.[1] ?? '');
    const cleanStatusText = extractedClockMatch
      ? statusText.replace(extractedClockMatch, '').replace(/[·|-]+/g, ' ').trim()
      : statusText;
    const ssLivePeriod =
      finalStatus === 'live'
        ? isFoot
          ? isHalftime
            ? 'HT'
            : liveMin != null
              ? liveMin > 45
                ? '2H'
                : '1H'
              : statusText || 'LIVE'
          : sport.slug === 'basketball'
            ? MatchTimeFormatter.normalizeBasketballPeriod(cleanStatusText) || 'LIVE'
            : statusText || 'LIVE'
        : finalStatus === 'finished'
          ? statusText || 'FT'
          : null;

    const ssHomeLogo = typeof item.home_logo === 'string' && item.home_logo ? item.home_logo : null;
    const ssAwayLogo = typeof item.away_logo === 'string' && item.away_logo ? item.away_logo : null;
    const ssCompLogo = typeof item.competition_logo === 'string' && item.competition_logo ? item.competition_logo : null;
    rows.push({
      id: matchId,
      kickoff: kickoffIso,
      status: finalStatus,
      homeScore,
      awayScore,
      homeScoreText,
      awayScoreText,
      liveMinute: finalStatus === 'live' ? liveMin : null,
      livePeriod: ssLivePeriod,
      liveClock: finalStatus === 'live' && extractedClockMatch ? extractedClockMatch : null,
      league: {
        id: `ss-${String(item.competition_slug || leagueName).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: leagueName,
        country,
        sport,
        logoUrl: ssCompLogo,
      },
      home: {
        name: homeName,
        shortName: homeName.slice(0, 3).toUpperCase(),
        logoUrl: ssHomeLogo || (sport.slug === 'football' ? resolveFootballLogoUrl(homeName) : null),
      },
      away: {
        name: awayName,
        shortName: awayName.slice(0, 3).toUpperCase(),
        logoUrl: ssAwayLogo || (sport.slug === 'football' ? resolveFootballLogoUrl(awayName) : null),
      },
      markets,
      stats: null,
    });
  }
  return rows;
}

interface ApiFootballRawFixture {
  fixture?: {
    id?: number | string;
    date?: string;
    status?: { short?: string; long?: string; elapsed?: number | null };
  };
  league?: {
    id?: number | string;
    name?: string;
    country?: string;
    logo?: string | null;
  };
  teams?: {
    home?: { id?: number | string; name?: string; logo?: string | null };
    away?: { id?: number | string; name?: string; logo?: string | null };
  };
  goals?: { home?: number | null; away?: number | null };
}

interface ApiFootballRawOddValue {
  value?: string | number;
  odd?: string | number;
  price?: string | number;
  rate?: string | number;
  handicap?: string | number | null;
  suspended?: boolean;
  stopped?: boolean;
}

interface ApiFootballRawOddMarket {
  id?: number | string;
  name?: string;
  values?: ApiFootballRawOddValue[];
}

interface ApiFootballBundlePayload {
  configured?: boolean;
  liveFixtures?: ApiFootballRawFixture[];
  todayFixtures?: ApiFootballRawFixture[];
  liveOdds?: Array<{
    fixtureId?: number;
    stopped?: boolean;
    blocked?: boolean;
    teams?: { home?: { name?: string }; away?: { name?: string } } | null;
    odds?: ApiFootballRawOddMarket[];
  }>;
  todayOdds?: Array<{ fixtureId?: number; bookmaker?: string; bets?: ApiFootballRawOddMarket[] }>;
}

const API_FOOTBALL_LIVE_STATUSES = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);
const API_FOOTBALL_FINISHED_STATUSES = new Set(['FT', 'AET', 'PEN']);

function parseApiFootballMarkets(
  matchId: string,
  rawMarkets: ApiFootballRawOddMarket[],
  blocked = false,
  homeName?: string,
  awayName?: string
): Market[] {
  const markets: Market[] = [];
  const usedKeys = new Set<string>();

  for (const mk of rawMarkets) {
    const mkNameRaw = String(mk.name || '').trim();
    const mkLower = mkNameRaw.toLowerCase();
    const values = Array.isArray(mk.values) ? mk.values : [];
    if (values.length === 0) continue;

    if (is1x2MarketVariant(mkNameRaw, mk.id)) {
      const normalized = normalize1x2Market({
        matchId,
        marketId: mk.id,
        marketName: mkNameRaw,
        rawEntries: values,
        homeName,
        awayName,
        suspended: blocked,
      });
      if (normalized && !usedKeys.has(normalized.code) && !usedKeys.has('WIN_ML')) {
        usedKeys.add(normalized.code);
        usedKeys.add('WIN_ML');
        markets.push(normalized);
      }
      continue;
    }

    let code = '';
    let name = mkNameRaw;
    const odds: Odd[] = [];

    if (mkLower.includes('goals over/under') || mkLower.includes('over/under')) {
      const byLine = new Map<string, Odd[]>();
      for (const v of values) {
        const price = extractDecimalPrice(v);
        if (price == null) continue;
        const s = String(v.value || '').toLowerCase();
        const lineMatch =
          String(v.handicap || v.value || '').match(/(\d+(?:\.\d+)?)/)?.[1] || '2.5';
        const label = s.includes('over') ? `Over ${lineMatch}` : s.includes('under') ? `Under ${lineMatch}` : String(v.value || '');
        if (!label) continue;
        const list = byLine.get(lineMatch) || [];
        list.push({
          id: `${matchId}-ou-${lineMatch}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '')}`,
          label,
          price,
          status: blocked || v.suspended || v.stopped ? 'suspended' : 'open',
        });
        byLine.set(lineMatch, list);
      }
      for (const [lineKey, lineOdds] of byLine.entries()) {
        const ouCode = `O/U ${lineKey}`;
        if (lineOdds.length < 2 || usedKeys.has(ouCode)) continue;
        usedKeys.add(ouCode);
        markets.push({
          id: `${matchId}-ou-${lineKey.replace(/[^a-z0-9]+/g, '-')}`,
          code: ouCode,
          name: `Total Goals O/U ${lineKey}`,
          odds: lineOdds,
        });
      }
      continue;
    } else if (mkLower.includes('both teams score')) {
      code = 'GG/NG';
      name = 'Both Teams to Score (GG/NG)';
      for (const v of values) {
        const price = extractDecimalPrice(v);
        if (price == null) continue;
        const s = String(v.value || '').toLowerCase();
        const label = s.includes('yes') ? 'GG (Yes)' : s.includes('no') ? 'NG (No)' : String(v.value || '');
        if (!label) continue;
        odds.push({
          id: `${matchId}-btts-${s.includes('yes') ? 'gg' : 'ng'}`,
          label,
          price,
          status: blocked || v.suspended || v.stopped ? 'suspended' : 'open',
        });
      }
    } else if (mkLower.includes('double chance')) {
      code = 'DC';
      name = 'Double Chance';
      for (const v of values) {
        const price = extractDecimalPrice(v);
        if (price == null) continue;
        const s = String(v.value || '').toLowerCase();
        const label =
          s.includes('home/draw') || s === '1x'
            ? '1X'
            : s.includes('home/away') || s === '12'
              ? '12'
              : s.includes('draw/away') || s === 'x2'
                ? 'X2'
                : String(v.value || '');
        if (!label) continue;
        odds.push({
          id: `${matchId}-dc-${label.toLowerCase()}`,
          label,
          price,
          status: blocked || v.suspended || v.stopped ? 'suspended' : 'open',
        });
      }
    } else if (mkLower.includes('draw no bet')) {
      code = 'DNB';
      name = 'Draw No Bet';
      for (const v of values) {
        const price = extractDecimalPrice(v);
        if (price == null) continue;
        const s = String(v.value || '').toLowerCase();
        const label = s === 'home' || s === '1' ? '1' : s === 'away' || s === '2' ? '2' : String(v.value || '');
        if (!label) continue;
        odds.push({
          id: `${matchId}-dnb-${label.toLowerCase()}`,
          label,
          price,
          status: blocked || v.suspended || v.stopped ? 'suspended' : 'open',
        });
      }
    }

    if (!code || odds.length < 2 || usedKeys.has(code)) continue;
    usedKeys.add(code);
    markets.push({ id: `${matchId}-${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, code, name, odds });
  }

  return markets;
}

function parseApiFootballPayload(bundle: ApiFootballBundlePayload | null | undefined): MatchRow[] {
  if (!bundle || typeof bundle !== 'object') return [];
  const rows: MatchRow[] = [];
  const seenFixtures = new Set<string>();

  const liveOddsMap = new Map<number, { stopped: boolean; blocked: boolean; odds: ApiFootballRawOddMarket[] }>();
  const liveOddsByTeam = new Map<string, { stopped: boolean; blocked: boolean; odds: ApiFootballRawOddMarket[] }>();
  for (const lo of bundle.liveOdds || []) {
    if (Array.isArray(lo.odds)) {
      const entry = {
        stopped: Boolean(lo.stopped),
        blocked: Boolean(lo.blocked),
        odds: lo.odds,
      };
      if (lo.fixtureId) liveOddsMap.set(lo.fixtureId, entry);
      const hName = lo.teams?.home?.name;
      const aName = lo.teams?.away?.name;
      if (hName && aName) {
        liveOddsByTeam.set(buildTeamMatchKey(hName, aName), entry);
      }
    }
  }

  const prematchOddsMap = new Map<number, ApiFootballRawOddMarket[]>();
  for (const po of bundle.todayOdds || []) {
    if (po.fixtureId && Array.isArray(po.bets)) {
      prematchOddsMap.set(po.fixtureId, po.bets);
    }
  }

  const combinedFixtures = [...(bundle.liveFixtures || []), ...(bundle.todayFixtures || [])];
  for (const item of combinedFixtures) {
    const fixture = item.fixture;
    const rawId = fixture?.id != null ? String(fixture.id) : '';
    const homeName = String(item.teams?.home?.name || '').trim();
    const awayName = String(item.teams?.away?.name || '').trim();
    if (!rawId || !homeName || !awayName || seenFixtures.has(rawId)) continue;
    seenFixtures.add(rawId);

    const statusShort = String(fixture?.status?.short || '').toUpperCase();
    const isLive = API_FOOTBALL_LIVE_STATUSES.has(statusShort);
    const isFinished = API_FOOTBALL_FINISHED_STATUSES.has(statusShort);
    const matchStatus: MatchRow['status'] = isLive ? 'live' : isFinished ? 'finished' : 'scheduled';

    const elapsed =
      typeof fixture?.status?.elapsed === 'number' && Number.isFinite(fixture.status.elapsed)
        ? fixture.status.elapsed
        : isLive
          ? 1
          : null;

    const homeScore = Number(item.goals?.home ?? 0) || 0;
    const awayScore = Number(item.goals?.away ?? 0) || 0;

    const matchId = `apif-${rawId}`;
    const numId = Number(rawId);
    const liveOddEntry =
      (Number.isFinite(numId) ? liveOddsMap.get(numId) : undefined) ??
      liveOddsByTeam.get(buildTeamMatchKey(homeName, awayName));
    const prematchOddEntry = Number.isFinite(numId) ? prematchOddsMap.get(numId) : undefined;

    if (!isLive && !loggedUpcomingSample && prematchOddEntry && prematchOddEntry.length > 0) {
      loggedUpcomingSample = true;
      console.log('[Upcoming Raw Market Keys]', {
        source: 'apifootball',
        id: matchId,
        sport: 'football',
        match: `${homeName} vs ${awayName}`,
        marketKeys: prematchOddEntry.map((mk) => mk.name || mk.id),
      });
    }

    const markets = isLive
      ? liveOddEntry
        ? parseApiFootballMarkets(
            matchId,
            liveOddEntry.odds,
            liveOddEntry.stopped || liveOddEntry.blocked,
            homeName,
            awayName
          )
        : []
      : prematchOddEntry
        ? parseApiFootballMarkets(matchId, prematchOddEntry, false, homeName, awayName)
        : [];

    const leagueName = String(item.league?.name || 'International Football');
    const country = inferCountryFromLeague(leagueName, String(item.league?.country || 'World'));
    const apiHomeLogo = typeof item.teams?.home?.logo === 'string' && item.teams.home.logo ? item.teams.home.logo : null;
    const apiAwayLogo = typeof item.teams?.away?.logo === 'string' && item.teams.away.logo ? item.teams.away.logo : null;
    const apiLeagueLogo = typeof item.league?.logo === 'string' && item.league.logo ? item.league.logo : null;

    rows.push(
      sanitizeLiveMarkets({
        id: matchId,
        kickoff: String(fixture?.date || new Date().toISOString()),
        status: matchStatus,
        homeScore,
        awayScore,
        liveMinute: elapsed,
        livePeriod: isLive ? (statusShort || (elapsed && elapsed > 45 ? '2H' : '1H')) : isFinished ? statusShort || 'FT' : null,
        league: {
          id: `apif-lg-${String(item.league?.id || leagueName).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name: leagueName,
          country,
          sport: { slug: 'football', name: 'Football' },
          logoUrl: apiLeagueLogo,
        },
        home: {
          name: homeName,
          shortName: homeName.slice(0, 3).toUpperCase(),
          logoUrl: apiHomeLogo || resolveFootballLogoUrl(homeName),
        },
        away: {
          name: awayName,
          shortName: awayName.slice(0, 3).toUpperCase(),
          logoUrl: apiAwayLogo || resolveFootballLogoUrl(awayName),
        },
        markets,
        stats: null,
      })
    );
  }

  return rows;
}

interface SportsApiProBundlePayload {
  configured?: boolean;
  leagues?: Array<{
    id?: number;
    name?: string;
    slug?: string;
    sportId?: number;
    categoryId?: number;
    categoryName?: string;
  }>;
  v4Matches?: Array<{
    id?: number | string;
    homeTeam?: string;
    homeTeamId?: number;
    homeTeamAbbr?: string;
    awayTeam?: string;
    awayTeamId?: number;
    awayTeamAbbr?: string;
    matchDate?: string;
    status?: number | string | null;
    inplay?: boolean;
    homeScore?: number | null;
    awayScore?: number | null;
    sportId?: number;
    sportSlug?: string;
    leagueId?: number;
    leagueRound?: string;
  }>;
  v4OddsMax?: Record<
    string,
    Record<
      string,
      {
        odds?: Array<{
          o1?: number;
          o2?: number;
          oX?: number;
          bid?: number;
          bookie_name?: string;
        }>;
      }
    >
  >;
  v2Feeds?: Record<string, Array<Record<string, unknown>>>;
}

function parseSapIsoDate(raw?: string | null): string {
  if (!raw || !String(raw).trim()) return new Date(Date.now() + 3_600_000).toISOString();
  const normalized = String(raw).trim().replace(' ', 'T');
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? new Date(Date.now() + 3_600_000).toISOString() : new Date(ms).toISOString();
}

function parseSapV4OddsEntry(
  matchId: string,
  matchOddsObj: unknown,
  sportSlug: string,
  isLive: boolean,
  homeName?: string,
  awayName?: string
): Market[] {
  if (!matchOddsObj || typeof matchOddsObj !== 'object') return [];
  const obj = matchOddsObj as Record<string, unknown>;
  const marketBucket = (obj['100'] ?? obj['1'] ?? obj['59'] ?? Object.values(obj)[0]) as
    | Record<string, unknown>
    | unknown[]
    | undefined;
  const candidateEntries = Array.isArray(marketBucket)
    ? marketBucket
    : marketBucket && typeof marketBucket === 'object' && Array.isArray((marketBucket as Record<string, unknown>).odds)
      ? ((marketBucket as Record<string, unknown>).odds as unknown[])
      : marketBucket
        ? [marketBucket]
        : [];

  const topQuote = candidateEntries[0];
  if (topQuote && typeof topQuote === 'object' && !Array.isArray(topQuote)) {
    const tq = topQuote as Record<string, unknown>;
    const o1 = extractDecimalPrice(tq.o1 ?? tq.home ?? tq['1']);
    const o2 = extractDecimalPrice(tq.o2 ?? tq.away ?? tq['2']);
    const oX = extractDecimalPrice(tq.oX ?? tq.ox ?? tq.draw ?? tq['X']);
    if (o1 != null && o2 != null) {
      if (sportSlug === 'football' && !isLive) {
        return derivedFootballExtras(matchId, o1, oX ?? 3.3, o2);
      }
      if (oX != null) {
        return [
          {
            id: `${matchId}-1x2`,
            code: '1X2',
            name: '1X2',
            odds: [
              { id: `${matchId}-1`, label: '1', price: o1, status: 'open' },
              { id: `${matchId}-x`, label: 'X', price: oX, status: 'open' },
              { id: `${matchId}-2`, label: '2', price: o2, status: 'open' },
            ],
          },
        ];
      }
      return [
        {
          id: `${matchId}-ml`,
          code: 'ML',
          name: 'Winner',
          odds: [
            { id: `${matchId}-1`, label: '1', price: o1, status: 'open' },
            { id: `${matchId}-2`, label: '2', price: o2, status: 'open' },
          ],
        },
      ];
    }
  }

  const normalized = normalize1x2Market({
    matchId,
    marketId: '100',
    marketName: sportSlug === 'football' ? '1X2' : 'Moneyline',
    rawEntries: candidateEntries,
    homeName,
    awayName,
    sportSlug,
  });
  return normalized ? [normalized] : [];
}

export function parseSportsApiProPayload(bundle: SportsApiProBundlePayload | null | undefined): MatchRow[] {
  if (!bundle || typeof bundle !== 'object' || bundle.configured === false) return [];
  const byMatchId = new Map<string, MatchRow>();

  const leagueById = new Map<number, { name: string; country: string }>();
  for (const lg of bundle.leagues || []) {
    if (lg && lg.id != null && lg.name) {
      const leagueName = String(lg.name).trim();
      const country = inferCountryFromLeague(leagueName, lg.categoryName || '');
      leagueById.set(Number(lg.id), { name: leagueName, country });
    }
  }

  const oddsMaxMap = bundle.v4OddsMax || {};
  const v4TeamOddsMap = new Map<string, unknown>();
  for (const m of bundle.v4Matches || []) {
    const rawId = m?.id != null ? String(m.id) : '';
    const h = String(m?.homeTeam || '').trim();
    const a = String(m?.awayTeam || '').trim();
    if (rawId && h && a && oddsMaxMap[rawId]) {
      v4TeamOddsMap.set(buildTeamMatchKey(h, a), oddsMaxMap[rawId]);
    }
  }

  // 1. Parse V4 discovery matches + best bookmaker odds (all 17 sports)
  for (const m of bundle.v4Matches || []) {
    const rawId = m?.id != null ? String(m.id) : '';
    const homeName = String(m?.homeTeam || '').trim();
    const awayName = String(m?.awayTeam || '').trim();
    if (!rawId || !homeName || !awayName) continue;

    const matchId = `sap-${rawId}`;
    if (byMatchId.has(matchId)) continue;

    const sport = normalizeSportSlug(m.sportSlug || 'football');
    const lgMeta = m.leagueId != null ? leagueById.get(Number(m.leagueId)) : undefined;
    const leagueName = lgMeta?.name || (m.leagueRound ? `League ${String(m.leagueId || '')}` : 'International League');
    const country = lgMeta?.country || inferCountryFromLeague(leagueName, '');

    const numericStatus = typeof m.status === 'number' ? m.status : Number.parseInt(String(m.status ?? ''), 10);
    const statusStr = String(m.status ?? '').toLowerCase();
    const isFinished =
      (!Number.isNaN(numericStatus) && numericStatus >= 8) ||
      statusStr === 'finished' ||
      statusStr === 'ended';
    const isLive = Boolean(m.inplay) && !isFinished;
    const status: MatchRow['status'] = isLive ? 'live' : isFinished ? 'finished' : 'scheduled';

    const homeScore = Number(m.homeScore ?? 0) || 0;
    const awayScore = Number(m.awayScore ?? 0) || 0;

    // Resolve V4 /odds/max quotes (market 100 = 1X2 / Winner)
    const matchOddsObj = oddsMaxMap[rawId] ?? v4TeamOddsMap.get(buildTeamMatchKey(homeName, awayName));
    const markets = matchOddsObj
      ? parseSapV4OddsEntry(matchId, matchOddsObj, sport.slug, isLive, homeName, awayName)
      : [];

    byMatchId.set(
      matchId,
      sanitizeLiveMarkets({
        id: matchId,
        kickoff: parseSapIsoDate(m.matchDate),
        status,
        homeScore,
        awayScore,
        liveMinute: isLive && (sport.slug === 'football' || sport.slug === 'efootball') ? 1 : null,
        livePeriod: isLive ? 'LIVE' : isFinished ? 'FT' : null,
        league: {
          id: `sap-lg-${String(m.leagueId || leagueName.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}`,
          name: leagueName,
          country,
          sport,
        },
        home: {
          name: homeName,
          shortName: String(m.homeTeamAbbr || homeName.slice(0, 3)).toUpperCase(),
          logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(homeName) : null,
        },
        away: {
          name: awayName,
          shortName: String(m.awayTeamAbbr || awayName.slice(0, 3)).toUpperCase(),
          logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(awayName) : null,
        },
        markets,
        stats: null,
      })
    );
  }

  // 2. Parse V2 multi-sport live & today feeds (richer country/tournament & live score breakdowns)
  const v2Groups: Array<[string, string]> = [
    ['footballLive', 'football'],
    ['footballToday', 'football'],
    ['basketballLive', 'basketball'],
    ['basketballToday', 'basketball'],
    ['tennisLive', 'tennis'],
    ['tennisToday', 'tennis'],
    ['hockeyLive', 'hockey'],
    ['cricketLive', 'cricket'],
    ['volleyballLive', 'volleyball'],
    ['americanFootballLive', 'american_football'],
    ['baseballLive', 'baseball'],
  ];

  const v2Feeds = bundle.v2Feeds || {};
  for (const [feedKey, defaultSport] of v2Groups) {
    const events = v2Feeds[feedKey];
    if (!Array.isArray(events)) continue;
    const sport = normalizeSportSlug(defaultSport);

    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      const rawId = ev.id != null ? String(ev.id) : '';
      const homeObj = typeof ev.homeTeam === 'object' && ev.homeTeam ? (ev.homeTeam as Record<string, unknown>) : null;
      const awayObj = typeof ev.awayTeam === 'object' && ev.awayTeam ? (ev.awayTeam as Record<string, unknown>) : null;
      const homeName = String(homeObj ? homeObj.name || '' : ev.homeTeam || '').trim();
      const awayName = String(awayObj ? awayObj.name || '' : ev.awayTeam || '').trim();
      if (!rawId || !homeName || !awayName) continue;

      const matchId = `sap-${rawId}`;
      const existingSap = byMatchId.get(matchId);

      const hScoreRaw = ev.homeScore;
      const aScoreRaw = ev.awayScore;
      const hScoreObj = typeof hScoreRaw === 'object' && hScoreRaw ? (hScoreRaw as Record<string, unknown>) : null;
      const aScoreObj = typeof aScoreRaw === 'object' && aScoreRaw ? (aScoreRaw as Record<string, unknown>) : null;
      const hVal = hScoreObj ? hScoreObj.current ?? hScoreObj.display ?? 0 : hScoreRaw ?? 0;
      const aVal = aScoreObj ? aScoreObj.current ?? aScoreObj.display ?? 0 : aScoreRaw ?? 0;
      const hDisplayStr = hScoreObj?.display != null ? String(hScoreObj.display).trim() : String(hVal).trim();
      const aDisplayStr = aScoreObj?.display != null ? String(aScoreObj.display).trim() : String(aVal).trim();
      const homeScore = Number.parseInt(String(hVal), 10) || 0;
      const awayScore = Number.parseInt(String(aVal), 10) || 0;
      const homeScoreText = hDisplayStr && !/^\d+$/.test(hDisplayStr) ? hDisplayStr : null;
      const awayScoreText = aDisplayStr && !/^\d+$/.test(aDisplayStr) ? aDisplayStr : null;

      const stRaw = ev.status;
      const stObj = typeof stRaw === 'object' && stRaw ? (stRaw as Record<string, unknown>) : null;
      const stType = String(stObj?.type || '').toLowerCase();
      const stDesc = String(stObj ? stObj.description || '' : stRaw || '').trim();
      const stDescLower = stDesc.toLowerCase();
      const stCode = Number(ev.statusCode ?? stObj?.code ?? -1);

      const isExplicitFinished =
        stType === 'finished' ||
        stCode === 100 ||
        stDescLower.includes('ended') ||
        stDescLower.includes('finished') ||
        stDescLower === 'ft' ||
        STALE_OR_ABNORMAL_STATUS_RE.test(stDescLower);
      const startMs = typeof ev.startTimestamp === 'number' && ev.startTimestamp > 0 ? ev.startTimestamp * 1000 : null;
      const isStaleScheduled =
        !isExplicitFinished &&
        stType !== 'inprogress' &&
        !feedKey.endsWith('Live') &&
        startMs != null &&
        Date.now() - startMs > 180 * 60_000;
      const isFinished = isExplicitFinished || isStaleScheduled;
      const isLive =
        !isFinished &&
        (stType === 'inprogress' ||
          feedKey.endsWith('Live') ||
          stDescLower.includes('half') ||
          stDescLower.includes('quarter') ||
          stDescLower.includes('set') ||
          stDescLower.includes('inning') ||
          stDescLower.includes('period'));
      const status: MatchRow['status'] = isLive ? 'live' : isFinished ? 'finished' : 'scheduled';

      const tourRaw = ev.tournament;
      const tourObj = typeof tourRaw === 'object' && tourRaw ? (tourRaw as Record<string, unknown>) : null;
      const uniqueTour = (tourObj?.uniqueTournament as Record<string, unknown>) || null;
      const catObj =
        (tourObj?.category as Record<string, unknown>) ||
        (uniqueTour?.category as Record<string, unknown>) ||
        null;
      const catCountry = (catObj?.country as Record<string, unknown>) || null;

      const leagueName = String(
        uniqueTour?.name || tourObj?.name || (typeof tourRaw === 'string' ? tourRaw : '') || 'International League'
      ).trim();
      const rawCountry = String(catCountry?.name || catObj?.name || '').trim();
      const country = inferCountryFromLeague(leagueName, rawCountry);
      const tourId = String(uniqueTour?.id || tourObj?.id || ev.tournamentId || leagueName.toLowerCase().replace(/[^a-z0-9]+/g, '-'));

      const kickoff =
        startMs != null
          ? new Date(startMs).toISOString()
          : new Date(Date.now() + 3_600_000).toISOString();

      let livePeriod: string | null = isLive ? stDesc || 'LIVE' : isFinished ? 'FT' : null;
      let liveClock: string | null = null;
      let liveMinute: number | null =
        isLive && (sport.slug === 'football' || sport.slug === 'efootball') ? 1 : null;
      let quarterScores: { home: number[]; away: number[] } | null = null;

      const timeObj = typeof ev.time === 'object' && ev.time ? (ev.time as Record<string, unknown>) : null;
      if (isLive && sport.slug === 'basketball') {
        livePeriod = MatchTimeFormatter.normalizeBasketballPeriod(stDesc) || 'LIVE';
        if (typeof ev.clock === 'string' && ev.clock.trim()) {
          liveClock = ev.clock.trim();
        } else if (timeObj) {
          if (typeof timeObj.remaining === 'number') {
            liveClock = formatClockSeconds(timeObj.remaining);
          } else if (typeof timeObj.played === 'number' && typeof timeObj.max === 'number' && timeObj.max > 0) {
            liveClock = formatClockSeconds(Math.max(0, timeObj.max - timeObj.played));
          } else if (typeof timeObj.played === 'number') {
            liveClock = formatClockSeconds(timeObj.played);
          } else if (
            typeof timeObj.currentPeriodStartTimestamp === 'number' &&
            typeof timeObj.max === 'number' &&
            timeObj.max > 0 &&
            livePeriod !== 'HT'
          ) {
            const elapsed = Math.floor(Date.now() / 1000) - timeObj.currentPeriodStartTimestamp;
            if (elapsed >= 0 && elapsed <= timeObj.max) {
              liveClock = formatClockSeconds(timeObj.max - elapsed);
            }
          }
        }
        if (hScoreObj && aScoreObj) {
          const periodKeys = ['period1', 'period2', 'period3', 'period4', 'overtime'] as const;
          const hQuarters: number[] = [];
          const aQuarters: number[] = [];
          for (const pk of periodKeys) {
            if (hScoreObj[pk] != null && aScoreObj[pk] != null) {
              hQuarters.push(Number(hScoreObj[pk]) || 0);
              aQuarters.push(Number(aScoreObj[pk]) || 0);
            }
          }
          if (hQuarters.length > 0) {
            quarterScores = { home: hQuarters, away: aQuarters };
          }
        }
      } else if (isLive && (sport.slug === 'football' || sport.slug === 'efootball') && timeObj) {
        if (typeof timeObj.currentPeriodStartTimestamp === 'number') {
          const initialSec = typeof timeObj.initial === 'number' ? timeObj.initial : 0;
          const elapsedMin = Math.floor((Date.now() / 1000 - timeObj.currentPeriodStartTimestamp + initialSec) / 60);
          if (elapsedMin >= 1 && elapsedMin <= 130) {
            liveMinute = elapsedMin;
          }
        }
      } else if (isLive && sport.slug === 'tennis' && hScoreObj?.point != null && aScoreObj?.point != null) {
        livePeriod = `${stDesc || 'Set'} (${String(hScoreObj.point)}-${String(aScoreObj.point)})`;
      }

      // Join V4 odds onto V2 match by fixture ID or normalized team key
      const joinedOddsObj = oddsMaxMap[rawId] ?? v4TeamOddsMap.get(buildTeamMatchKey(homeName, awayName));
      const v2JoinedMarkets = joinedOddsObj
        ? parseSapV4OddsEntry(matchId, joinedOddsObj, sport.slug, isLive, homeName, awayName)
        : [];

      const v2Row: MatchRow = {
        id: matchId,
        kickoff,
        status,
        homeScore,
        awayScore,
        homeScoreText,
        awayScoreText,
        liveMinute,
        livePeriod,
        liveClock,
        quarterScores,
        league: {
          id: `sap-lg-${tourId}`,
          name: leagueName,
          country,
          sport,
        },
        home: {
          name: homeName,
          shortName: String(homeObj?.shortName || homeName.slice(0, 3)).toUpperCase(),
          logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(homeName) : null,
        },
        away: {
          name: awayName,
          shortName: String(awayObj?.shortName || awayName.slice(0, 3)).toUpperCase(),
          logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(awayName) : null,
        },
        markets: v2JoinedMarkets,
        stats: null,
      };
      if (existingSap) {
        mergeMatchMarkets(existingSap, v2Row);
        if (existingSap.league.name.startsWith('League ') && leagueName && !leagueName.startsWith('League ')) {
          existingSap.league = v2Row.league;
        }
      } else {
        byMatchId.set(matchId, sanitizeLiveMarkets(v2Row));
      }
    }
  }

  return Array.from(byMatchId.values());
}

export function mergeMatchMarkets(target: MatchRow, extra: MatchRow) {
  if (extra.status === 'finished') {
    target.status = 'finished';
    target.livePeriod = extra.livePeriod || 'FT';
    target.liveMinute = null;
    target.liveClock = null;
    if (extra.homeScore + extra.awayScore >= target.homeScore + target.awayScore) {
      target.homeScore = extra.homeScore;
      target.awayScore = extra.awayScore;
    }
    if (extra.homeScoreText) target.homeScoreText = extra.homeScoreText;
    if (extra.awayScoreText) target.awayScoreText = extra.awayScoreText;
    if (!target.stats && extra.stats) target.stats = extra.stats;
    return;
  }

  const targetWasScheduled = target.status !== 'live' && extra.status === 'live';
  if (extra.markets.length > 0) {
    target.markets = nonDestructiveMergeMarkets(target.markets, extra.markets, targetWasScheduled);
  }
  if (!target.stats && extra.stats) {
    target.stats = extra.stats;
  }
  if (target.id.startsWith('fanline-') && !extra.id.startsWith('fanline-') && extra.kickoff) {
    target.kickoff = extra.kickoff;
  }
  const GENERIC_LEAGUE_NAMES = new Set([
    'live football',
    'live basketball',
    'global live football',
    'international league',
    'nhl & pro hockey',
    'pro tennis tour',
    'us sports',
  ]);
  if (
    GENERIC_LEAGUE_NAMES.has(target.league.name.trim().toLowerCase()) &&
    extra.league.name &&
    !GENERIC_LEAGUE_NAMES.has(extra.league.name.trim().toLowerCase())
  ) {
    target.league = extra.league;
  }
  if (!target.home.logoUrl && extra.home.logoUrl) target.home.logoUrl = extra.home.logoUrl;
  if (!target.away.logoUrl && extra.away.logoUrl) target.away.logoUrl = extra.away.logoUrl;
  if (!target.league.logoUrl && extra.league.logoUrl) target.league.logoUrl = extra.league.logoUrl;
  if (extra.status === 'live') {
    const extraHasBetterPeriod =
      Boolean(extra.livePeriod && extra.livePeriod !== 'LIVE') &&
      (!target.livePeriod || target.livePeriod === 'LIVE' || extra.livePeriod === 'HT');
    const extraHasBetterClock = Boolean(extra.liveClock && extra.liveClock !== target.liveClock);
    const extraHasScoreText = Boolean(extra.homeScoreText || extra.awayScoreText);
    const shouldUpgrade =
      target.status !== 'live' ||
      (extra.liveMinute != null && (target.liveMinute == null || extra.liveMinute >= target.liveMinute)) ||
      extra.homeScore + extra.awayScore > target.homeScore + target.awayScore ||
      extraHasScoreText ||
      extraHasBetterPeriod ||
      extraHasBetterClock;
    if (shouldUpgrade) {
      target.status = 'live';
      if (extra.homeScore + extra.awayScore >= target.homeScore + target.awayScore) {
        target.homeScore = extra.homeScore;
        target.awayScore = extra.awayScore;
      }
      if (extra.homeScoreText) target.homeScoreText = extra.homeScoreText;
      if (extra.awayScoreText) target.awayScoreText = extra.awayScoreText;
      if (
        extra.liveMinute != null &&
        (target.liveMinute == null || extra.liveMinute >= target.liveMinute)
      ) {
        target.liveMinute = extra.liveMinute;
      }
      if (extra.livePeriod && (extra.livePeriod !== 'LIVE' || !target.livePeriod)) {
        target.livePeriod = extra.livePeriod;
      }
      target.liveClock = extra.liveClock || target.liveClock;
      if (extra.quarterScores && !target.quarterScores) {
        target.quarterScores = extra.quarterScores;
      }
    } else if (!target.quarterScores && extra.quarterScores) {
      target.quarterScores = extra.quarterScores;
    }
  }
}

function parseSapFractionalOrDecimal(val: unknown): number | null {
  if (typeof val === 'string' && val.includes('/')) {
    const [numStr, denStr] = val.split('/');
    const num = Number.parseFloat(numStr);
    const den = Number.parseFloat(denStr);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return clampOdds(1 + num / den);
    }
  }
  return parseRealOdd(val);
}

function parseSapMatchOddsBundle(matchId: string, rawData: unknown): Market[] {
  if (!rawData || typeof rawData !== 'object') return [];
  const data = rawData as { v4?: Record<string, unknown> | null; v2?: Record<string, unknown> | null };
  const markets: Market[] = [];
  const usedCodes = new Set<string>();

  // Parse V2 SofaScore-style markets: { markets: [{ id, marketName, marketGroup, suspended, choices: [{ name, fractionalValue, decimalValue, odds }] }] }
  const v2Markets = (data.v2?.markets as Array<Record<string, unknown>>) || [];
  if (Array.isArray(v2Markets)) {
    for (const mk of v2Markets) {
      const mName = String(mk.marketName || mk.name || '').trim();
      const choices = (mk.choices as Array<Record<string, unknown>>) || [];
      if (!mName || choices.length < 2) continue;
      const lower = mName.toLowerCase();
      let code = mName.toUpperCase().slice(0, 12);
      if (lower === 'full time' || lower === '1x2' || lower === 'match winner') code = '1X2';
      else if (lower.includes('double chance')) code = 'DC';
      else if (lower.includes('both teams')) code = 'GG/NG';
      else if (lower.includes('draw no bet')) code = 'DNB';
      else if (lower.includes('match goals') || lower.includes('total')) {
        const line = mk.choiceGroup ? String(mk.choiceGroup) : '';
        code = line ? `O/U ${line}` : 'TOTAL';
      }

      if (usedCodes.has(code)) continue;
      const odds: Odd[] = [];
      for (let i = 0; i < choices.length; i++) {
        const c = choices[i];
        const price = parseSapFractionalOrDecimal(c.decimalValue ?? c.odds ?? c.fractionalValue ?? c.price);
        if (price == null) continue;
        odds.push({
          id: `${matchId}-sap-${code.toLowerCase().replace(/[^a-z0-9]+/g, '')}-${i}`,
          label: String(c.name || `${i + 1}`),
          price,
          status: Boolean(mk.suspended || c.suspended) ? 'suspended' : 'open',
        });
      }
      if (odds.length >= 2) {
        usedCodes.add(code);
        markets.push({
          id: `${matchId}-sap-${String(mk.id || code)}`,
          code,
          name: code === '1X2' ? '1X2' : mName,
          odds,
        });
      }
    }
  }

  // Fallback to V4 match odds if V2 yielded nothing
  const v4 = data.v4 as Record<string, unknown> | null | undefined;
  if (markets.length === 0 && v4 && typeof v4 === 'object') {
    const rawQuotes = (v4.odds as Array<Record<string, unknown>>) || (v4.markets as Array<Record<string, unknown>>) || [];
    for (let i = 0; i < rawQuotes.length; i++) {
      const q = rawQuotes[i];
      if (Number(q.o1) > 1 && Number(q.o2) > 1) {
        const o1 = clampOdds(Number(q.o1));
        const o2 = clampOdds(Number(q.o2));
        const oX = q.oX != null && Number(q.oX) > 1 ? clampOdds(Number(q.oX)) : null;
        if (!usedCodes.has(oX != null ? '1X2' : 'ML')) {
          const code = oX != null ? '1X2' : 'ML';
          usedCodes.add(code);
          const odds: Odd[] = [
            { id: `${matchId}-v4-1`, label: '1', price: o1, status: 'open' },
            ...(oX != null ? [{ id: `${matchId}-v4-x`, label: 'X', price: oX, status: 'open' as const }] : []),
            { id: `${matchId}-v4-2`, label: '2', price: o2, status: 'open' },
          ];
          markets.push({
            id: `${matchId}-v4-main`,
            code,
            name: code === '1X2' ? '1X2' : 'Winner',
            odds,
          });
        }
      }
    }
  }

  return markets;
}

function canonicalMarketFamily(codeRaw: string): string {
  const c = codeRaw.trim().toUpperCase();
  if (c === '1X2' || c === 'ML') return 'WIN_ML';
  if (c === 'HANDICAP') return 'HANDICAP';
  if (c === 'TOTAL' || c.startsWith('O/U')) return 'TOTAL';
  return c;
}

interface TelemetryRowInput {
  id?: string;
  name?: string;
  configured?: boolean;
  httpStatus?: number | string | null;
  error?: string | null;
  rawSample?: unknown;
  updatedAt?: string;
}

interface SharpApiTeamRef {
  id?: string;
  name?: string;
  abbreviation?: string;
  logo?: string | null;
}

interface SharpApiOddItem {
  id?: string;
  sportsbook?: string;
  event_id?: string;
  event_uuid?: string;
  sport?: string;
  league?: string;
  home_team?: string;
  away_team?: string;
  market_type?: string;
  selection?: string;
  selection_type?: string;
  team_side?: string;
  odds_decimal?: number;
  line?: number | null;
  event_start_time?: string;
  is_live?: boolean;
  is_active?: boolean;
  is_main_line?: boolean;
  home?: SharpApiTeamRef;
  away?: SharpApiTeamRef;
  sport_ref?: { id?: string; name?: string };
  league_ref?: { id?: string; label?: string };
}

interface SharpApiBundlePayload {
  configured?: boolean;
  odds?: unknown[];
}

const SHARP_BOOK_PRIORITY: Record<string, number> = {
  pinnacle: 1,
  betfair: 2,
  draftkings: 3,
  fanduel: 4,
  betmgm: 5,
  caesars: 6,
  bet365: 7,
};

function formatSharpLeagueName(rawLeague: string): string {
  const cleaned = rawLeague.replace(/_-_/g, ' · ').replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'International';
  return cleaned.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

export function parseSharpApiBundle(bundle: SharpApiBundlePayload | null | undefined): MatchRow[] {
  if (!bundle || !Array.isArray(bundle.odds) || bundle.odds.length === 0) return [];

  const events = new Map<
    string,
    {
      sample: SharpApiOddItem;
      quotes: Map<string, { item: SharpApiOddItem; priority: number }>;
    }
  >();

  for (const raw of bundle.odds) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as SharpApiOddItem;
    if (item.is_active === false) continue;
    const eventId = String(item.event_id || item.event_uuid || '').trim();
    const homeName = String(item.home?.name || item.home_team || '').trim();
    const awayName = String(item.away?.name || item.away_team || '').trim();
    const price = parseRealOdd(item.odds_decimal);
    if (!eventId || !homeName || !awayName || !price || price <= 1.01) continue;

    const book = String(item.sportsbook || '').trim().toLowerCase();
    const priority = SHARP_BOOK_PRIORITY[book] ?? 99;
    const mktType = String(item.market_type || 'moneyline').trim().toLowerCase();
    const selType = String(item.selection_type || item.team_side || item.selection || '').trim().toLowerCase();
    const lineKey = item.line != null && Number.isFinite(Number(item.line)) ? String(item.line) : 'main';
    const quoteKey = `${mktType}|${lineKey}|${selType}`;

    let bucket = events.get(eventId);
    if (!bucket) {
      bucket = { sample: item, quotes: new Map() };
      events.set(eventId, bucket);
    }
    const existing = bucket.quotes.get(quoteKey);
    if (!existing || priority < existing.priority) {
      bucket.quotes.set(quoteKey, { item, priority });
    }
  }

  const out: MatchRow[] = [];
  for (const [eventId, bucket] of events.entries()) {
    const s = bucket.sample;
    const rawSport = String(s.sport_ref?.id || s.sport || 'football').toLowerCase();
    const sport =
      rawSport === 'soccer'
        ? { slug: 'football', name: 'Football' }
        : rawSport === 'football'
          ? { slug: 'american_football', name: 'American Football' }
          : normalizeSportSlug(s.sport_ref?.name || rawSport);

    const homeName = String(s.home?.name || s.home_team || 'Home').trim();
    const awayName = String(s.away?.name || s.away_team || 'Away').trim();
    const rawLeague = String(s.league_ref?.label || formatSharpLeagueName(String(s.league || '')));
    const kickoff = String(s.event_start_time || new Date().toISOString());
    const isLive = Boolean(s.is_live);
    const matchId = `sharp-${eventId}`;

    const mlOdds: Odd[] = [];
    const grouped = new Map<string, { code: string; name: string; odds: Odd[] }>();

    for (const { item } of bucket.quotes.values()) {
      const dec = parseRealOdd(item.odds_decimal);
      if (!dec || dec <= 1.01) continue;
      const mktType = String(item.market_type || 'moneyline').trim().toLowerCase();
      const selType = String(item.selection_type || item.team_side || '').trim().toLowerCase();
      const lineNum = item.line != null && Number.isFinite(Number(item.line)) ? Number(item.line) : null;

      if (mktType === 'moneyline' || mktType === '3way_moneyline' || mktType === 'match_winner') {
        const label =
          selType === 'home'
            ? '1'
            : selType === 'away'
              ? '2'
              : selType === 'draw' || selType === 'tie'
                ? 'X'
                : String(item.selection || '').trim();
        if (!label) continue;
        mlOdds.push({
          id: `${matchId}-ml-${label.toLowerCase()}`,
          label,
          price: round2(dec),
          status: 'open',
        });
      } else if (mktType === 'total' || mktType === 'totals') {
        if (lineNum == null) continue;
        const side = selType.includes('over') ? 'Over' : selType.includes('under') ? 'Under' : '';
        if (!side) continue;
        const key = `OU_${lineNum}`;
        const grp = grouped.get(key) || { code: 'TOTAL', name: `Over/Under ${lineNum}`, odds: [] };
        grp.odds.push({
          id: `${matchId}-ou-${lineNum}-${side.toLowerCase()}`,
          label: `${side} ${lineNum}`,
          price: round2(dec),
          status: 'open',
        });
        grouped.set(key, grp);
      } else if (mktType === 'spread' || mktType === 'point_spread' || mktType === 'asian_handicap') {
        if (lineNum == null) continue;
        const side = selType === 'home' ? '1' : selType === 'away' ? '2' : '';
        if (!side) continue;
        const key = `SPREAD_${Math.abs(lineNum)}`;
        const grp = grouped.get(key) || { code: 'HANDICAP', name: `Handicap ${lineNum > 0 ? `+${lineNum}` : lineNum}`, odds: [] };
        grp.odds.push({
          id: `${matchId}-hdp-${side}-${lineNum}`,
          label: `${side} (${lineNum > 0 ? `+${lineNum}` : lineNum})`,
          price: round2(dec),
          status: 'open',
        });
        grouped.set(key, grp);
      }
    }

    const markets: Market[] = [];
    if (mlOdds.length > 0) {
      const hasDraw = mlOdds.some((o) => o.label === 'X');
      const order: Record<string, number> = { '1': 0, X: 1, '2': 2 };
      mlOdds.sort((a, b) => (order[a.label] ?? 9) - (order[b.label] ?? 9));
      const rawMl: Market = {
        id: `${matchId}-1x2`,
        code: hasDraw ? '1X2' : 'ML',
        name: hasDraw ? '1X2' : 'Moneyline',
        odds: mlOdds,
      };
      if (marketHasValidOdds(rawMl)) {
        markets.push(rawMl);
      }
    }

    for (const [k, grp] of grouped.entries()) {
      if (grp.odds.length >= 2) {
        markets.push({
          id: `${matchId}-${k}`,
          code: grp.code,
          name: grp.name,
          odds: grp.odds,
        });
      }
    }

    if (markets.length === 0) continue;

    out.push({
      id: matchId,
      kickoff,
      status: isLive ? 'live' : 'scheduled',
      homeScore: 0,
      awayScore: 0,
      liveMinute: null,
      livePeriod: isLive ? 'LIVE' : null,
      league: {
        id: `sharp-${String(s.league || 'intl').toLowerCase()}`,
        name: rawLeague,
        country: s.league_ref?.label || null,
        sport,
      },
      home: {
        name: homeName,
        shortName: s.home?.abbreviation || null,
        logoUrl: s.home?.logo || (sport.slug === 'football' ? resolveFootballLogoUrl(homeName) : null),
      },
      away: {
        name: awayName,
        shortName: s.away?.abbreviation || null,
        logoUrl: s.away?.logo || (sport.slug === 'football' ? resolveFootballLogoUrl(awayName) : null),
      },
      markets,
      stats: null,
    });
  }

  return out;
}

let lastFeedDiagnostics: FeedDebugDiagnostic[] = [];

export const RemoteFeedClient = {
  getFeedDiagnostics(): FeedDebugDiagnostic[] {
    return lastFeedDiagnostics;
  },

  async fetchSportsbookMatches(): Promise<MatchRow[]> {
    const byId = new Map<string, MatchRow>();
    const byTeams = new Map<string, MatchRow>();
    const byLiveLooseTeams = new Map<string, MatchRow>();
    const finishedTeamKeys = new Set<string>();
    const finishedLooseKeys = new Set<string>();

    const makeLooseKey = (row: MatchRow) =>
      `${row.league.sport.slug}__${buildLooseLiveTeamKey(row.home.name, row.away.name)}`;

    const markFinishedRow = (row: MatchRow) => {
      const teamKey = normalizeTeamKey(row.home.name, row.away.name);
      finishedTeamKeys.add(teamKey);
      finishedLooseKeys.add(makeLooseKey(row));
      const existingTeam = byTeams.get(teamKey);
      if (existingTeam) {
        mergeMatchMarkets(existingTeam, row);
        return;
      }
      if (!byId.has(row.id)) {
        byId.set(row.id, row);
        byTeams.set(teamKey, row);
      }
    };

    const upsertRow = (row: MatchRow) => {
      if (row.status === 'finished') {
        markFinishedRow(row);
        return;
      }
      const teamKey = normalizeTeamKey(row.home.name, row.away.name);
      const looseKey = makeLooseKey(row);
      if (finishedTeamKeys.has(teamKey) || (row.status === 'live' && finishedLooseKeys.has(looseKey))) {
        return;
      }
      const existingTeam = byTeams.get(teamKey);
      if (existingTeam) {
        mergeMatchMarkets(existingTeam, row);
        return;
      }
      if (row.status === 'live') {
        const existingLoose = byLiveLooseTeams.get(looseKey);
        if (existingLoose && existingLoose.status === 'live') {
          mergeMatchMarkets(existingLoose, row);
          return;
        }
      }
      const existingId = byId.get(row.id);
      if (existingId) {
        mergeMatchMarkets(existingId, row);
        return;
      }
      byId.set(row.id, row);
      byTeams.set(teamKey, row);
      if (row.status === 'live' && !byLiveLooseTeams.has(looseKey)) {
        byLiveLooseTeams.set(looseKey, row);
      }
    };

    const res = await fetch('/api/feeds/sportsbook');
    if (!res.ok) {
      throw new Error(`Sportsbook feed HTTP ${res.status}`);
    }
    const b = await safeReadJson<{
      ok?: boolean;
      error?: string;
      telemetry?: TelemetryRowInput[];
      pinnodds?: PinnOddsBundlePayload;
      sharpapi?: SharpApiBundlePayload;
      moviodds?: unknown[];
      fanline?: unknown[];
      apifootball?: ApiFootballBundlePayload;
      sportsapipro?: SportsApiProBundlePayload;
      espn?: Array<{
        meta: { leagueId: string; leagueName: string; country: string; sportSlug: string; sportName: string };
        payload: Record<string, unknown>;
      }>;
      sportscore?: {
        football?: unknown;
        basketball?: unknown;
        tennis?: unknown;
        cricket?: unknown;
      };
      customMatches?: MatchRow[];
    }>(res);

    if (b.ok === false) {
      throw new Error(b.error || 'Live sports feed unavailable');
    }

    // 1. PinnOdds real Pinnacle sharp live & prematch odds, live scores/minutes, & nested specials
    const pinnOddsRows = b.pinnodds ? parsePinnOddsBundle(b.pinnodds) : [];
    for (const row of pinnOddsRows) {
      upsertRow(row);
    }

    // 1b. SharpAPI multi-sportsbook live & prematch odds (NBA, Soccer, Basketball, Tennis, NFL, NHL)
    const sharpApiRows = b.sharpapi ? parseSharpApiBundle(b.sharpapi) : [];
    for (const row of sharpApiRows) {
      upsertRow(row);
    }

    // 2. MoviOdds real live & prematch bookmaker quotes (highest market depth)
    const moviRows: MatchRow[] = [];
    if (Array.isArray(b.moviodds)) {
      for (const payload of b.moviodds) {
        for (const row of parseMoviOddsPayload(payload)) {
          moviRows.push(row);
          upsertRow(row);
        }
      }
    }

    // 2. API-Football v3 live & scheduled fixtures, scores, logos & bookmaker odds
    const apiFootballRows = b.apifootball ? parseApiFootballPayload(b.apifootball) : [];
    for (const row of apiFootballRows) {
      upsertRow(row);
    }

    // 2b. SportsAPI Pro V4 best odds + V2 multi-sport live & scheduled feeds
    const sapRows = b.sportsapipro ? parseSportsApiProPayload(b.sportsapipro) : [];
    for (const row of sapRows) {
      upsertRow(row);
    }

    // 3. ESPN real major leagues & DraftKings odds (pre-match + live current.odds)
    if (Array.isArray(b.espn)) {
      for (const entry of b.espn) {
        const events = (entry?.payload?.events as Array<Record<string, unknown>>) || [];
        for (const ev of events) {
          const row = parseEspnEvent(ev, entry.meta);
          if (!row) continue;
          upsertRow(row);
        }
      }
    }

    // 4. FanLineWire real live & prematch odds (/odds.json + /v1/nj/markets + /v1/board.json)
    const fanlineRows: MatchRow[] = [];
    if (Array.isArray(b.fanline)) {
      for (const payload of b.fanline) {
        for (const row of parseFanlinePayload(payload)) {
          fanlineRows.push(row);
          upsertRow(row);
        }
      }
    }

    // 5. SportScore live, finished & upcoming matches across Football, Basketball, Tennis, Cricket
    if (b.sportscore) {
      for (const row of parseSportScoreMatches(b.sportscore.football, 'football')) upsertRow(row);
      for (const row of parseSportScoreMatches(b.sportscore.basketball, 'basketball')) upsertRow(row);
      for (const row of parseSportScoreMatches(b.sportscore.tennis, 'tennis')) upsertRow(row);
      for (const row of parseSportScoreMatches(b.sportscore.cricket, 'cricket')) upsertRow(row);
    }

    // 6. Admin-created custom matches (always persisted with full timing, HT/FT scores & goal scorers)
    if (Array.isArray(b.customMatches)) {
      for (const cm of b.customMatches) {
        if (cm && cm.id && cm.home?.name && cm.away?.name) {
          byId.set(cm.id, cm);
        }
      }
    }

    // Record per-feed live odds diagnostics for the Live Page inspector drawer
    const telMap = new Map<string, TelemetryRowInput>();
    for (const t of b.telemetry || []) {
      if (t && t.id) telMap.set(t.id, t);
    }
    const buildDiag = (
      id: FeedDebugDiagnostic['id'],
      fallbackName: string,
      feedRows: MatchRow[]
    ): FeedDebugDiagnostic => {
      const t = telMap.get(id);
      const liveRows = feedRows.filter((r) => r.status === 'live');
      const liveWithValid = liveRows.filter((r) => (r.markets || []).some((mk) => marketHasValidOdds(mk)));
      return {
        id,
        name: t?.name || fallbackName,
        configured: t?.configured ?? false,
        httpStatus: t?.httpStatus ?? null,
        error: t?.error ?? null,
        liveMatchesCount: liveRows.length,
        liveMatchesWithValidOdds: liveWithValid.length,
        rawSample: t?.rawSample ?? null,
        updatedAt: t?.updatedAt || new Date().toISOString(),
      };
    };
    lastFeedDiagnostics = [
      buildDiag('pinnodds', 'PinnOdds (Pinnacle)', pinnOddsRows),
      buildDiag('sharpapi', 'SharpAPI Multi-Book', sharpApiRows),
      buildDiag('moviodds', 'MoviOdds', moviRows),
      buildDiag('fanline', 'FanLineWire', fanlineRows),
      buildDiag('apifootball', 'API-Football v3', apiFootballRows),
      buildDiag('sportsapipro', 'SportsAPI Pro', sapRows),
    ];

    const freezeControls = (b as {
      controls?: {
        frozenMatchIds?: string[];
        frozenMarkets?: string[];
        leagueMarginsPct?: Record<string, number>;
        oddsOverrides?: Record<string, { odd1?: number; oddX?: number; odd2?: number }>;
      };
    }).controls;
    const rows = Array.from(byId.values());
    if (freezeControls) {
      const frozenMatches = new Set(freezeControls.frozenMatchIds || []);
      const frozenMkts = new Set((freezeControls.frozenMarkets || []).map((x) => x.toUpperCase()));
      const margins = freezeControls.leagueMarginsPct || {};
      const overridesMap = freezeControls.oddsOverrides || {};
      for (const r of rows) {
        const marginAdj = Number(margins[r.league.id] || 0);
        const isMatchFrozen = frozenMatches.has(r.id);
        const ov = overridesMap[r.id];
        for (const mk of r.markets) {
          const codeUp = mk.code.toUpperCase();
          const isMktFrozen = isMatchFrozen || frozenMkts.has(codeUp);
          const isMainResult = codeUp === '1X2' || codeUp === 'ML' || codeUp === 'MONEYLINE';
          for (const o of mk.odds) {
            if (isMktFrozen) o.status = 'suspended';
            if (ov && isMainResult) {
              const lbl = o.label.trim().toUpperCase();
              if (lbl === '1' && ov.odd1 && ov.odd1 >= 1.01) o.price = ov.odd1;
              else if (lbl === 'X' && ov.oddX && ov.oddX >= 1.01) o.price = ov.oddX;
              else if (lbl === '2' && ov.odd2 && ov.odd2 >= 1.01) o.price = ov.odd2;
            }
            if (marginAdj !== 0 && o.price > 1.05 && !(ov && isMainResult)) {
              o.price = clampOdds(o.price * (1 - marginAdj / 100));
            }
          }
        }
      }
    }
    return rows.map((r) => sanitizeLiveMarkets(r));
  },

  async fetchPinnOdds(): Promise<MatchRow[]> {
    try {
      const res = await fetch('/api/feeds/pinnodds');
      if (!res.ok) return [];
      const json = await safeReadJson<PinnOddsBundlePayload>(res);
      return parsePinnOddsBundle(json);
    } catch {
      return [];
    }
  },

  async fetchSharpApi(params?: {
    sport?: string;
    league?: string;
    market?: string;
    is_live?: boolean;
    limit?: number;
  }): Promise<MatchRow[]> {
    try {
      const qs = new URLSearchParams();
      if (params?.sport) qs.set('sport', params.sport);
      if (params?.league) qs.set('league', params.league);
      if (params?.market) qs.set('market', params.market);
      if (params?.is_live != null) qs.set('is_live', String(params.is_live));
      if (params?.limit) qs.set('limit', String(params.limit));
      const url = qs.toString() ? `/api/feeds/sharpapi?${qs.toString()}` : '/api/feeds/sharpapi';
      const res = await fetch(url);
      if (!res.ok) return [];
      const json = await safeReadJson<SharpApiBundlePayload>(res);
      return parseSharpApiBundle(json);
    } catch {
      return [];
    }
  },

  async fetchMoviOdds(): Promise<MatchRow[]> {
    try {
      const res = await fetch('/api/feeds/moviodds');
      if (!res.ok) return [];
      const json = await safeReadJson<{ payloads?: unknown[] }>(res);
      if (!Array.isArray(json.payloads)) return [];
      const all: MatchRow[] = [];
      const seen = new Set<string>();
      for (const payload of json.payloads) {
        for (const row of parseMoviOddsPayload(payload)) {
          if (!seen.has(row.id)) {
            seen.add(row.id);
            all.push(row);
          }
        }
      }
      return all;
    } catch {
      return [];
    }
  },

  async fetchFanLineWire(): Promise<MatchRow[]> {
    try {
      const res = await fetch('/api/feeds/fanline');
      if (!res.ok) return [];
      const json = await safeReadJson<{ payloads?: unknown[]; data?: unknown }>(res);
      const list = Array.isArray(json.payloads) ? json.payloads : json.data ? [json.data] : [];
      return list.flatMap((p) => parseFanlinePayload(p));
    } catch {
      return [];
    }
  },

  async fetchApiFootball(): Promise<MatchRow[]> {
    try {
      const res = await fetch('/api/feeds/apifootball');
      if (!res.ok) return [];
      const json = await safeReadJson<ApiFootballBundlePayload>(res);
      return parseApiFootballPayload(json);
    } catch {
      return [];
    }
  },

  async fetchSportsApiPro(): Promise<MatchRow[]> {
    try {
      const res = await fetch('/api/feeds/sportsapipro');
      if (!res.ok) return [];
      const json = await safeReadJson<SportsApiProBundlePayload>(res);
      return parseSportsApiProPayload(json);
    } catch {
      return [];
    }
  },

  async fetchSportsApiProMatchOdds(matchId: string, sport: string): Promise<Market[]> {
    if (!matchId.startsWith('sap-')) return [];
    const rawId = matchId.replace(/^sap-(v[24]-)?/, '');
    try {
      const res = await fetch(
        `/api/feeds/sportsapipro/match/${encodeURIComponent(rawId)}/odds?sport=${encodeURIComponent(sport)}`
      );
      if (!res.ok) return [];
      const json = await safeReadJson<{ ok?: boolean; data?: unknown }>(res);
      if (!json.ok || !json.data) return [];
      return parseSapMatchOddsBundle(matchId, json.data);
    } catch {
      return [];
    }
  },

  async fetchSportsApiProMatchDetail(matchId: string, sport: string): Promise<MatchStats | null> {
    if (!matchId.startsWith('sap-')) return null;
    const rawId = matchId.replace(/^sap-(v[24]-)?/, '');
    try {
      const res = await fetch(
        `/api/feeds/sportsapipro/match/${encodeURIComponent(rawId)}/stats?sport=${encodeURIComponent(sport)}`
      );
      if (!res.ok) return null;
      const json = await safeReadJson<{
        ok?: boolean;
        data?: {
          statistics?: { statistics?: Array<{ period?: string; groups?: Array<{ statisticsItems?: Array<Record<string, unknown>> }> }> };
          incidents?: { incidents?: Array<Record<string, unknown>> };
        };
      }>(res);
      if (!json.ok || !json.data) return null;

      const rawGroups = json.data.statistics?.statistics?.[0]?.groups || [];
      const items = rawGroups.flatMap((g) => g.statisticsItems || []);
      const findStat = (hint: string, defH: number, defA: number) => {
        const s = items.find((r) => String(r.name || r.key || '').toLowerCase().includes(hint));
        if (!s) return [defH, defA];
        const parseVal = (v: unknown) => Number.parseFloat(String(v ?? '0').replace('%', '')) || 0;
        return [parseVal(s.homeValue ?? s.home), parseVal(s.awayValue ?? s.away)];
      };

      const [possH, possA] = findStat('possession', 50, 50);
      const [shotsH, shotsA] = findStat('total shots', 0, 0);
      const [sotH, sotA] = findStat('shots on target', 0, 0);
      const [corH, corA] = findStat('corner', 0, 0);
      const [foulH, foulA] = findStat('foul', 0, 0);
      const [ycH, ycA] = findStat('yellow card', 0, 0);
      const [rcH, rcA] = findStat('red card', 0, 0);

      const rawInc = json.data.incidents?.incidents || [];
      const events: MatchEvent[] = rawInc.slice(0, 20).map((inc, idx) => {
        const t = String(inc.incidentType || '').toLowerCase();
        const type: MatchEvent['type'] =
          t.includes('goal') ? 'goal' : t.includes('card') && String(inc.incidentClass || '').toLowerCase() === 'red' ? 'red_card' : t.includes('card') ? 'yellow_card' : t.includes('var') ? 'var' : 'substitution';
        const player = (inc.player as Record<string, unknown> | undefined)?.name || inc.playerName || 'Player';
        return {
          id: `${matchId}-sap-inc-${idx}`,
          minute: Number(inc.time ?? 1) || 1,
          type,
          team: inc.isHome === false ? 'away' : 'home',
          playerName: String(player),
          detail: inc.incidentClass ? String(inc.incidentClass) : '',
        };
      });

      if (items.length === 0 && events.length === 0) return null;
      return {
        possessionHome: possH,
        possessionAway: possA,
        shotsHome: shotsH,
        shotsAway: shotsA,
        shotsOnTargetHome: sotH,
        shotsOnTargetAway: sotA,
        cornersHome: corH,
        cornersAway: corA,
        foulsHome: foulH,
        foulsAway: foulA,
        yellowCardsHome: ycH,
        yellowCardsAway: ycA,
        redCardsHome: rcH,
        redCardsAway: rcA,
        xgHome: round2(shotsH * 0.12),
        xgAway: round2(shotsA * 0.12),
        events,
      };
    } catch {
      return null;
    }
  },

  async fetchSportScoreMatches(sport: string, limit = 40): Promise<unknown[]> {
    try {
      const res = await fetch(
        `/api/feeds/sportscore/matches?sport=${encodeURIComponent(sport)}&limit=${encodeURIComponent(String(limit))}`
      );
      if (!res.ok) return [];
      const json = await safeReadJson<{ data?: unknown }>(res);
      if (Array.isArray(json.data)) return json.data;
      if (json.data && typeof json.data === 'object') {
        const d = json.data as Record<string, unknown>;
        return (d.matches as unknown[]) || (d.results as unknown[]) || (d.data as unknown[]) || [];
      }
      return [];
    } catch {
      return [];
    }
  },

  async fetchSportScoreMatchDetail(matchId: string, sport: string): Promise<MatchStats | null> {
    if (matchId.startsWith('sap-')) {
      return this.fetchSportsApiProMatchDetail(matchId, sport);
    }
    if (!matchId.startsWith('ss-')) return null;
    const rawId = matchId.slice(3);
    try {
      const res = await fetch(
        `/api/feeds/sportscore/match/${encodeURIComponent(rawId)}?sport=${encodeURIComponent(sport)}`
      );
      if (!res.ok) return null;
      const json = await safeReadJson<{ data?: { match?: Record<string, unknown> } }>(res);
      const m = json.data?.match;
      if (!m) return null;

      const normalizeEventType = (rawType: string): MatchEvent['type'] => {
        const t = rawType.toLowerCase();
        if (t.includes('goal') || t.includes('pen')) return 'goal';
        if (t.includes('yellow')) return 'yellow_card';
        if (t.includes('red')) return 'red_card';
        if (t.includes('corner')) return 'corner';
        if (t.includes('var')) return 'var';
        return 'substitution';
      };

      const incidents = (m.incidents as Array<Record<string, unknown>>) || [];
      const events: MatchEvent[] = incidents.slice(0, 20).map((inc, idx) => ({
        id: `${matchId}-inc-${idx}`,
        minute: Number(inc.time ?? inc.minute ?? 1) || 1,
        type: normalizeEventType(String(inc.type || inc.incident_type || 'goal')),
        team: Number(inc.position ?? 1) === 2 ? 'away' : 'home',
        playerName: String(inc.player_name || inc.player || 'Player'),
        detail: inc.detail ? String(inc.detail) : '',
      }));

      const rawStats = (m.stats as Array<Record<string, unknown>>) || [];
      const findStat = (hint: string, defH: number, defA: number) => {
        const s = rawStats.find((r) => String(r.type || r.name || '').toLowerCase().includes(hint));
        return s ? [Number(s.home ?? defH) || 0, Number(s.away ?? defA) || 0] : [defH, defA];
      };

      const [possH, possA] = findStat('possess', 50, 50);
      const [shotsH, shotsA] = findStat('shots', 0, 0);
      const [sotH, sotA] = findStat('target', 0, 0);
      const [corH, corA] = findStat('corner', 0, 0);
      const [foulH, foulA] = findStat('foul', 0, 0);
      const [ycH, ycA] = findStat('yellow', 0, 0);
      const [rcH, rcA] = findStat('red', 0, 0);

      if (events.length === 0 && rawStats.length === 0) return null;

      return {
        possessionHome: possH,
        possessionAway: possA,
        shotsHome: shotsH,
        shotsAway: shotsA,
        shotsOnTargetHome: sotH,
        shotsOnTargetAway: sotA,
        cornersHome: corH,
        cornersAway: corA,
        foulsHome: foulH,
        foulsAway: foulA,
        yellowCardsHome: ycH,
        yellowCardsAway: ycA,
        redCardsHome: rcH,
        redCardsAway: rcA,
        xgHome: round2(shotsH * 0.12),
        xgAway: round2(shotsA * 0.12),
        events,
      };
    } catch {
      return null;
    }
  },

  async fetchSportScoreStandings(leagueSlug: string): Promise<unknown[]> {
    try {
      const res = await fetch(`/api/feeds/sportscore/standings?league=${encodeURIComponent(leagueSlug)}`);
      if (!res.ok) return [];
      const json = await safeReadJson<{ data?: unknown }>(res);
      if (Array.isArray(json.data)) return json.data;
      if (json.data && typeof json.data === 'object') {
        const d = json.data as Record<string, unknown>;
        return (d.standings as unknown[]) || (d.table as unknown[]) || (d.data as unknown[]) || [];
      }
      return [];
    } catch {
      return [];
    }
  },

  async fetchSportScoreTopScorers(leagueSlug: string): Promise<unknown[]> {
    try {
      const res = await fetch(`/api/feeds/sportscore/topscorers?league=${encodeURIComponent(leagueSlug)}`);
      if (!res.ok) return [];
      const json = await safeReadJson<{ data?: unknown }>(res);
      if (Array.isArray(json.data)) return json.data;
      if (json.data && typeof json.data === 'object') {
        const d = json.data as Record<string, unknown>;
        return (d.scorers as unknown[]) || (d.topscorers as unknown[]) || (d.data as unknown[]) || [];
      }
      return [];
    } catch {
      return [];
    }
  },
};

export interface PinnOddsBundlePayload {
  configured?: boolean;
  liveEvents?: unknown[];
  prematchEvents?: unknown[];
}

function mapPinnOddsSport(sportIdRaw: unknown, sportNameRaw: unknown, leagueName: string): { slug: string; name: string } {
  const sid = Number(sportIdRaw);
  if (sid === 1) return { slug: 'football', name: 'Football' };
  if (sid === 2) return { slug: 'tennis', name: 'Tennis' };
  if (sid === 3) return { slug: 'basketball', name: 'Basketball' };
  if (sid === 4) return { slug: 'hockey', name: 'Ice Hockey' };
  if (sid === 5) return { slug: 'american_football', name: 'American Football' };
  if (sid === 6) return { slug: 'baseball', name: 'Baseball' };
  if (sid === 7) return { slug: 'rugby', name: 'Rugby' };
  if (sid === 8) return { slug: 'combat', name: 'MMA' };
  if (sid === 9) return { slug: 'combat', name: 'Boxing' };
  if (sid === 11) return { slug: 'efootball', name: 'Esports' };
  if (sid === 12) return { slug: 'golf', name: 'Golf' };
  if (sid === 14) return { slug: 'volleyball', name: 'Volleyball' };
  if (sid === 15) return { slug: 'handball', name: 'Handball' };
  if (sid === 10) {
    return /handball/i.test(leagueName)
      ? { slug: 'handball', name: 'Handball' }
      : { slug: 'volleyball', name: 'Volleyball' };
  }
  return normalizeSportSlug(sportNameRaw);
}

function splitPinnOddsLeague(rawLeague: string): { leagueName: string; country: string } {
  const trimmed = String(rawLeague || 'International').trim();
  const dashIdx = trimmed.indexOf(' - ');
  if (dashIdx > 0) {
    const prefix = trimmed.slice(0, dashIdx).trim();
    const suffix = trimmed.slice(dashIdx + 3).trim();
    const prefixLower = prefix.toLowerCase();
    const mapped =
      prefixLower === 'uefa'
        ? 'Europe'
        : prefixLower === 'caf'
          ? 'Africa'
          : prefixLower === 'conmebol'
            ? 'South America'
            : prefixLower === 'nba' || prefixLower === 'nfl' || prefixLower === 'nhl' || prefixLower === 'mlb'
              ? 'USA'
              : inferCountryFromLeague(suffix || trimmed, prefix);
    return {
      leagueName: suffix || trimmed,
      country: mapped,
    };
  }
  return {
    leagueName: trimmed,
    country: inferCountryFromLeague(trimmed),
  };
}

function formatPinnLine(val: number): string {
  const s = Number.isInteger(val) ? String(val) : String(round2(val));
  return val > 0 ? `+${s}` : s;
}

function normalizePinnSpecial(
  matchId: string,
  sp: Record<string, unknown>,
  homeName: string,
  awayName: string,
  usedCodes: Set<string>
): Market[] {
  const title = String(sp.special || '').trim();
  const sm = sp.special_markets as Record<string, Array<Record<string, unknown>>> | undefined;
  if (!title || !sm || typeof sm !== 'object') return [];

  const lower = title.toLowerCase();
  const isFirstHalf = lower.includes('1st half') || lower.includes('first half');
  let baseCode = title
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 14);
  let displayName = title;

  if (lower.includes('double chance')) {
    baseCode = isFirstHalf ? '1H DC' : 'DC';
    displayName = isFirstHalf ? '1st Half Double Chance' : 'Double Chance';
  } else if (lower.includes('both teams to score') || lower === 'btts') {
    baseCode = isFirstHalf ? '1H GG/NG' : 'GG/NG';
    displayName = isFirstHalf ? '1st Half Both Teams To Score' : 'Both Teams To Score';
  } else if (lower.includes('draw no bet')) {
    baseCode = isFirstHalf ? '1H DNB' : 'DNB';
    displayName = isFirstHalf ? '1st Half Draw No Bet' : 'Draw No Bet';
  } else if (lower.includes('odd/even') || lower.includes('odd / even')) {
    baseCode = isFirstHalf ? '1H ODD/EVEN' : 'ODD/EVEN';
    displayName = isFirstHalf ? '1st Half Odd/Even' : 'Total Goals Odd/Even';
  } else if (lower.includes('half time/full time') || lower.includes('ht/ft')) {
    baseCode = 'HT/FT';
    displayName = 'Half Time / Full Time';
  } else if (lower.includes('correct score')) {
    baseCode = isFirstHalf ? '1H CS' : 'CS';
    displayName = isFirstHalf ? '1st Half Correct Score' : 'Correct Score';
  } else if (lower.includes('winning margin')) {
    baseCode = 'MARGIN';
    displayName = 'Winning Margin';
  } else if (lower.includes('first team to score') || lower.includes('1st team to score')) {
    baseCode = '1ST_GOAL';
    displayName = 'First Team To Score';
  }

  const out: Market[] = [];
  for (const periodKey of ['num_0', 'num_1']) {
    const arr = sm[periodKey];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const code = periodKey === 'num_1' && !baseCode.startsWith('1H ') ? `1H ${baseCode}`.slice(0, 14) : baseCode;
    if (usedCodes.has(code)) continue;

    const prices = (arr[0]?.prices as Array<Record<string, unknown>>) || [];
    if (!Array.isArray(prices) || prices.length < 2) continue;

    const odds: Odd[] = [];
    for (let i = 0; i < prices.length; i++) {
      const p = prices[i];
      if (!p || typeof p !== 'object') continue;
      const price = parseRealOdd(p.price);
      if (price == null || price <= 1.0) continue;

      let lbl = String(p.name || `${i + 1}`).trim();
      const lblLow = lbl.toLowerCase();
      if (code === 'DC' || code === '1H DC') {
        if (lblLow.includes('draw') && (lblLow.includes('home') || normalizeOutcomeRole(lbl.split('/')[0], homeName, awayName) === 'home')) {
          lbl = '1X';
        } else if (lblLow.includes('draw') && (lblLow.includes('away') || normalizeOutcomeRole(lbl.split('/')[1] || lbl.split('/')[0], homeName, awayName) === 'away')) {
          lbl = 'X2';
        } else if (lblLow === '1x' || lblLow === '12' || lblLow === 'x2') {
          lbl = lblLow.toUpperCase();
        } else if (!lblLow.includes('draw') && lblLow.includes('/')) {
          lbl = '12';
        }
      } else if (code === 'GG/NG' || code === '1H GG/NG') {
        if (lblLow === 'yes') lbl = 'GG';
        else if (lblLow === 'no') lbl = 'NG';
      } else if (code === 'DNB' || code === '1H DNB') {
        const role = normalizeOutcomeRole(lbl, homeName, awayName);
        if (role === 'home') lbl = '1';
        else if (role === 'away') lbl = '2';
      } else if (p.points != null && !lbl.includes(String(p.points))) {
        lbl = `${lbl} ${String(p.points)}`;
      }

      odds.push({
        id: `${matchId}-sp-${code.toLowerCase().replace(/[^a-z0-9]+/g, '')}-${i}`,
        label: lbl,
        price,
        status: 'open',
      });
    }

    if (odds.length >= 2) {
      usedCodes.add(code);
      out.push({
        id: `${matchId}-${code.toLowerCase().replace(/[^a-z0-9]+/g, '')}`,
        code,
        name: displayName,
        odds,
      });
    }
  }
  return out;
}

export function parsePinnOddsBundle(bundle: PinnOddsBundlePayload): MatchRow[] {
  if (!bundle || typeof bundle !== 'object') return [];
  const combined = [
    ...(Array.isArray(bundle.liveEvents) ? bundle.liveEvents : []),
    ...(Array.isArray(bundle.prematchEvents) ? bundle.prematchEvents : []),
  ] as Array<Record<string, unknown>>;

  const rowsById = new Map<string, MatchRow>();
  const nowMs = Date.now();

  for (const ev of combined) {
    if (!ev || typeof ev !== 'object') continue;
    const rawId = ev.event_id != null ? String(ev.event_id) : '';
    const homeName = String(ev.home || '').trim();
    const awayName = String(ev.away || '').trim();
    if (!rawId || !homeName || !awayName || awayName.toLowerCase() === 'field') continue;

    const isLive = ev.event_type === 'live';
    const startsIso = String(ev.starts || ev.start_ts || '');
    const koMs = Date.parse(startsIso);
    if (!isLive && !Number.isNaN(koMs) && koMs < nowMs - 5 * 60_000) {
      continue;
    }
    const kickoff = !Number.isNaN(koMs) ? new Date(koMs).toISOString() : new Date(nowMs + 3_600_000).toISOString();

    const { leagueName, country } = splitPinnOddsLeague(String(ev.league_name || 'International'));
    const sport = mapPinnOddsSport(ev.sport_id, ev.sport_name, leagueName);
    const matchId = `pinn-${rawId}`;
    const periods = (ev.periods as Record<string, Record<string, unknown>>) || {};
    const num0 = periods.num_0;

    if (!isLive && !loggedUpcomingSample && num0 && typeof num0 === 'object') {
      loggedUpcomingSample = true;
      console.log('[Upcoming Raw Market Keys]', {
        source: 'pinnodds',
        id: matchId,
        sport: sport.slug,
        match: `${homeName} vs ${awayName}`,
        periodKeys: Object.keys(periods),
        num0Keys: Object.keys(num0),
      });
    }

    // Parse live state (score, minute, quarter/clock, tennis set/games/points, soccer cards/corners)
    const stateObj = (ev.state as Record<string, unknown>) || {};
    const stMatch = (stateObj.match as Record<string, unknown>) || {};
    const stHome = (stateObj.home as Record<string, unknown>) || {};
    const stAway = (stateObj.away as Record<string, unknown>) || {};
    const meta0 = (num0?.meta as Record<string, unknown>) || {};

    let homeScore = 0;
    let awayScore = 0;
    if (sport.slug === 'tennis' && (stHome.setsWon != null || stAway.setsWon != null)) {
      homeScore = Number(stHome.setsWon ?? 0) || 0;
      awayScore = Number(stAway.setsWon ?? 0) || 0;
    } else {
      homeScore = Number(stHome.score ?? meta0.home_score ?? 0) || 0;
      awayScore = Number(stAway.score ?? meta0.away_score ?? 0) || 0;
    }

    let liveMinute: number | null = null;
    let livePeriod: string | null = isLive ? 'LIVE' : null;
    let liveClock: string | null = null;
    let stats: MatchStats | null = null;

    if (isLive) {
      if (sport.slug === 'football') {
        const minRaw = stMatch.minutes;
        if (typeof minRaw === 'number' && Number.isFinite(minRaw) && minRaw >= 0) {
          liveMinute = Math.round(minRaw);
        }
        const stCode = Number(stMatch.state);
        if (stCode === 1) livePeriod = '1H';
        else if (stCode === 2) livePeriod = 'HT';
        else if (stCode === 3) livePeriod = '2H';
        else if (stCode === 4) livePeriod = 'ET';
        else if (stCode === 5) livePeriod = 'PEN';
        else if (liveMinute != null) {
          livePeriod = liveMinute <= 45 ? '1H' : '2H';
        }

        const cH = Number(stHome.corners ?? 0) || 0;
        const cA = Number(stAway.corners ?? 0) || 0;
        const yH = Number(stHome.yellowCards ?? 0) || 0;
        const yA = Number(stAway.yellowCards ?? 0) || 0;
        const rH = Number(stHome.redCards ?? 0) || 0;
        const rA = Number(stAway.redCards ?? 0) || 0;
        if (
          stHome.corners != null ||
          stAway.corners != null ||
          stHome.yellowCards != null ||
          stHome.redCards != null
        ) {
          stats = {
            possessionHome: 50,
            possessionAway: 50,
            shotsHome: 0,
            shotsAway: 0,
            shotsOnTargetHome: 0,
            shotsOnTargetAway: 0,
            cornersHome: cH,
            cornersAway: cA,
            foulsHome: 0,
            foulsAway: 0,
            yellowCardsHome: yH,
            yellowCardsAway: yA,
            redCardsHome: rH,
            redCardsAway: rA,
            xgHome: 0,
            xgAway: 0,
            events: [],
          };
        }
      } else if (sport.slug === 'basketball') {
        const q = Number(stMatch.quarter);
        if (Number.isFinite(q) && q > 0) {
          livePeriod = q <= 4 ? `Q${q}` : q === 5 ? 'OT' : `OT${q - 4}`;
        }
        if (typeof stMatch.timeRemainingInQtr === 'string' && stMatch.timeRemainingInQtr.trim()) {
          liveClock = stMatch.timeRemainingInQtr.trim();
        }
      } else if (sport.slug === 'tennis') {
        const setN = Number(stMatch.set);
        if (Number.isFinite(setN) && setN > 0) {
          livePeriod = `Set ${setN}`;
        }
        const gH = Array.isArray(stHome.gamesBySet) ? (stHome.gamesBySet as number[]) : [];
        const gA = Array.isArray(stAway.gamesBySet) ? (stAway.gamesBySet as number[]) : [];
        const activeSetCount = Math.min(gH.length, gA.length, Number.isFinite(setN) && setN > 0 ? setN : 5);
        const setParts: string[] = [];
        for (let i = 0; i < activeSetCount; i++) {
          if (gH[i] != null && gA[i] != null) setParts.push(`${gH[i]}-${gA[i]}`);
        }
        const ptH = stHome.points != null ? String(stHome.points) : '';
        const ptA = stAway.points != null ? String(stAway.points) : '';
        const ptsPart = ptH && ptA ? `${ptH}-${ptA}` : '';
        const clockCombined = [setParts.join(', '), ptsPart].filter(Boolean).join(' · ');
        if (clockCombined) liveClock = clockCombined;
      }
    }

    // Parse markets from num_0 and num_1 periods + nested specials
    const markets: Market[] = [];
    const usedCodes = new Set<string>();

    const parsePeriod = (pKey: 'num_0' | 'num_1') => {
      const p = periods[pKey];
      if (!p || typeof p !== 'object') return;
      const pStatus = String(p.status || 'open').toLowerCase();
      const isSuspended = pStatus === 'suspended';
      const isClosed = pStatus === 'closed';
      const isFirstHalf = pKey === 'num_1';
      const prefix = isFirstHalf ? '1H ' : '';
      const namePrefix = isFirstHalf ? '1st Half ' : '';

      // 1. Moneyline / 1X2
      const ml = p.money_line as Record<string, unknown> | null | undefined;
      if (ml && typeof ml === 'object' && !isClosed) {
        const normalized = normalize1x2Market({
          matchId: `${matchId}-${pKey}`,
          marketId: pKey,
          marketName: ml.draw != null && Number(ml.draw) > 1 ? `${namePrefix}1X2` : `${namePrefix}Winner`,
          rawEntries: ml,
          homeName,
          awayName,
          suspended: isSuspended,
          sportSlug: sport.slug,
        });
        if (normalized) {
          const code = `${prefix}${normalized.code}`;
          if (!usedCodes.has(code)) {
            usedCodes.add(code);
            markets.push({
              ...normalized,
              code,
              name: isFirstHalf ? `1st Half ${normalized.name}` : normalized.name,
            });
          }
        }
      }

      // 2. Spreads / Handicap
      const spreads = p.spreads as Record<string, Record<string, unknown>> | undefined;
      if (!isFirstHalf && spreads && typeof spreads === 'object' && !isClosed) {
        const lines = Object.values(spreads)
          .filter((l) => l && parseRealOdd(l.home) != null && parseRealOdd(l.away) != null && l.hdp != null)
          .sort((a, b) => Math.abs(Number(a.home) - Number(a.away)) - Math.abs(Number(b.home) - Number(b.away)));

        for (let i = 0; i < Math.min(lines.length, 2); i++) {
          const l = lines[i];
          const hdp = Number(l.hdp);
          const pHome = parseRealOdd(l.home);
          const pAway = parseRealOdd(l.away);
          if (!Number.isFinite(hdp) || pHome == null || pAway == null) continue;
          const code = !usedCodes.has('HANDICAP') ? 'HANDICAP' : `HC ${formatPinnLine(hdp)}`;
          if (usedCodes.has(code)) continue;
          usedCodes.add(code);
          markets.push({
            id: `${matchId}-hc-${formatPinnLine(hdp)}`,
            code,
            name: code === 'HANDICAP' ? `Handicap (${formatPinnLine(hdp)})` : `Handicap ${formatPinnLine(hdp)}`,
            odds: [
              { id: `${matchId}-hc-${i}-1`, label: `1 (${formatPinnLine(hdp)})`, price: pHome, status: isSuspended ? 'suspended' : 'open' },
              { id: `${matchId}-hc-${i}-2`, label: `2 (${formatPinnLine(-hdp)})`, price: pAway, status: isSuspended ? 'suspended' : 'open' },
            ],
          });
        }
      }

      // 3. Totals (Over / Under)
      const totals = p.totals as Record<string, Record<string, unknown>> | undefined;
      if (totals && typeof totals === 'object' && !isClosed) {
        const lines = Object.values(totals)
          .filter((l) => l && parseRealOdd(l.over) != null && parseRealOdd(l.under) != null && l.points != null)
          .sort((a, b) => {
            if (!isFirstHalf && sport.slug === 'football') {
              const dA = Math.abs(Number(a.points) - 2.5) * 0.4 + Math.abs(Number(a.over) - Number(a.under));
              const dB = Math.abs(Number(b.points) - 2.5) * 0.4 + Math.abs(Number(b.over) - Number(b.under));
              return dA - dB;
            }
            return Math.abs(Number(a.over) - Number(a.under)) - Math.abs(Number(b.over) - Number(b.under));
          });

        for (let i = 0; i < Math.min(lines.length, isFirstHalf ? 1 : 3); i++) {
          const l = lines[i];
          const pts = Number(l.points);
          const pOver = parseRealOdd(l.over);
          const pUnder = parseRealOdd(l.under);
          if (!Number.isFinite(pts) || pOver == null || pUnder == null) continue;
          const code = `${prefix}O/U ${pts}`;
          if (usedCodes.has(code)) continue;
          usedCodes.add(code);
          markets.push({
            id: `${matchId}-ou-${pKey}-${pts}`,
            code,
            name: `${namePrefix}Over / Under ${pts}`,
            odds: [
              { id: `${matchId}-ou-${pKey}-${pts}-o`, label: `Over ${pts}`, price: pOver, status: isSuspended ? 'suspended' : 'open' },
              { id: `${matchId}-ou-${pKey}-${pts}-u`, label: `Under ${pts}`, price: pUnder, status: isSuspended ? 'suspended' : 'open' },
            ],
          });
        }
      }

      // 4. Team Totals (main home & away lines)
      const teamTotal = p.team_total as Record<string, Record<string, unknown>> | undefined;
      if (!isFirstHalf && teamTotal && typeof teamTotal === 'object' && !isClosed) {
        for (const side of ['home', 'away'] as const) {
          const tt = teamTotal[side];
          if (!tt || typeof tt !== 'object' || tt.points == null) continue;
          const pts = Number(tt.points);
          const pOver = parseRealOdd(tt.over);
          const pUnder = parseRealOdd(tt.under);
          if (!Number.isFinite(pts) || pOver == null || pUnder == null) continue;
          const code = `${side === 'home' ? 'HOME' : 'AWAY'} O/U ${pts}`;
          if (usedCodes.has(code)) continue;
          usedCodes.add(code);
          markets.push({
            id: `${matchId}-tt-${side}-${pts}`,
            code,
            name: `${side === 'home' ? homeName : awayName} Goals Over/Under ${pts}`,
            odds: [
              { id: `${matchId}-tt-${side}-${pts}-o`, label: `Over ${pts}`, price: pOver, status: isSuspended ? 'suspended' : 'open' },
              { id: `${matchId}-tt-${side}-${pts}-u`, label: `Under ${pts}`, price: pUnder, status: isSuspended ? 'suspended' : 'open' },
            ],
          });
        }
      }
    };

    parsePeriod('num_0');
    parsePeriod('num_1');

    // 5. Specials (Double Chance, BTTS, Draw No Bet, Odd/Even, Correct Score, Winning Margin, etc.)
    const rawSpecials = Array.isArray(ev.specials) ? (ev.specials as Array<Record<string, unknown>>) : [];
    for (const sp of rawSpecials) {
      if (!sp || typeof sp !== 'object') continue;
      const spMarkets = normalizePinnSpecial(matchId, sp, homeName, awayName, usedCodes);
      for (const mk of spMarkets) {
        markets.push(mk);
      }
    }

    if (markets.length === 0) continue;

    const candidateRow: MatchRow = sanitizeLiveMarkets({
      id: matchId,
      kickoff,
      status: isLive ? 'live' : 'scheduled',
      homeScore,
      awayScore,
      liveMinute,
      livePeriod,
      liveClock,
      league: {
        id: `pinn-${String(ev.league_id || leagueName.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}`,
        name: leagueName,
        country,
        sport,
      },
      home: {
        name: homeName,
        shortName: homeName.slice(0, 3).toUpperCase(),
        logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(homeName) : null,
      },
      away: {
        name: awayName,
        shortName: awayName.slice(0, 3).toUpperCase(),
        logoUrl: sport.slug === 'football' ? resolveFootballLogoUrl(awayName) : null,
      },
      markets,
      stats,
    });

    const prev = rowsById.get(matchId);
    if (prev) {
      mergeMatchMarkets(prev, candidateRow);
    } else {
      rowsById.set(matchId, candidateRow);
    }
  }

  return Array.from(rowsById.values());
}

