import { type Market, type Odd } from '../domain/types';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function clampDecimalOdd(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 1.0) return 0;
  return round2(Math.min(Math.max(raw, 1.01), 120));
}

export function americanToDecimalOdd(american: number): number | null {
  if (!Number.isFinite(american) || american === 0) return null;
  if (american > 0) return clampDecimalOdd(1 + american / 100);
  return clampDecimalOdd(1 + 100 / Math.abs(american));
}

/**
 * Normalizes a single team name for cross-feed joining when fixture IDs differ.
 * Lowercases, trims, strips accents, removes common club suffixes/prefixes (FC, SC, etc.).
 */
export function normalizeTeamName(name: string): string {
  return String(name || '')
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[åÅ]/g, 'a')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[&+]/g, ' ')
    .replace(/\((w|women)\)/gi, ' women ')
    .replace(/\bladies\b/gi, ' women ')
    .replace(/\bmunchen\b/g, 'munich')
    .replace(/\bsporting\s+lisbon\b/g, 'sporting')
    .replace(/\bclube\s+de\s+portugal\b/g, ' ')
    .replace(/\bparis\s+st[\s.-]*g(?:ermain)?\b/g, 'paris saint germain')
    .replace(/\bpsg\b/g, 'paris saint germain')
    .replace(/\bst[\s.-]*g\b/g, 'saint germain')
    .replace(/\bst\.?\b/g, 'saint')
    .replace(/\butd\b/g, 'united')
    .replace(/\bman\b/g, 'manchester')
    .replace(/\b(fc|sc|ec|ac|cf|afc|bfc|fk|sk|cd|ca|ud|sd|rc|rcd|ue|ce|as|us|ss|sv|bv|hb|cp|club|deportivo)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');
}

export function buildTeamMatchKey(home: string, away: string): string {
  return `${normalizeTeamName(home).slice(0, 18)}__${normalizeTeamName(away).slice(0, 18)}`;
}

/**
 * Secondary team key used ONLY when joining live odds rows onto live scoreboards
 * across providers where one provider appends "(W)" / "Women" and another omits it.
 */
export function buildLooseLiveTeamKey(home: string, away: string): string {
  const stripGender = (raw: string) =>
    normalizeTeamName(raw).replace(/(women|feminino|femenino|feminin|ladies)$/i, '');
  return `${stripGender(home).slice(0, 18)}__${stripGender(away).slice(0, 18)}`;
}

/**
 * Extracts a decimal odd > 1.00 across any primitive or object shape:
 * number, numeric string ("2.15"), American (+/-150), fractional ("3/2"),
 * or objects using keys: odd, price, value, rate, decimal, decimalValue, odds_dec, odds, american.
 * Returns null for 0, 0.00, <= 1.00, null, undefined, or non-numeric strings.
 */
export function extractDecimalPrice(raw: unknown): number | null {
  if (raw == null) return null;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw === 0) return null;
    if (raw >= 100 || raw <= -100) return americanToDecimalOdd(raw);
    if (raw > 1.0) return clampDecimalOdd(raw);
    return null;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim().toUpperCase();
    if (!trimmed || trimmed === '-' || trimmed === 'N/A' || trimmed === 'SUSP' || trimmed === 'LOCKED') {
      return null;
    }
    if (trimmed === 'EVEN' || trimmed === 'EV' || trimmed === 'PK') return 2.0;
    if (trimmed.includes('/')) {
      const [numStr, denStr] = trimmed.split('/');
      const num = Number.parseFloat(numStr);
      const den = Number.parseFloat(denStr);
      if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
        const dec = clampDecimalOdd(1 + num / den);
        return dec > 1.0 ? dec : null;
      }
      return null;
    }
    const n = Number.parseFloat(trimmed.replace(/^\+/, ''));
    if (Number.isFinite(n)) return extractDecimalPrice(n);
    return null;
  }

  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    const candidates = [
      o.decimal,
      o.decimalValue,
      o.odds_dec,
      o.odd,
      o.price,
      o.rate,
      o.odds,
      o.value,
      o.american,
      o.fractionalValue,
    ];
    for (const c of candidates) {
      // Avoid treating an outcome label like value: "Home" or value: "1" as a price if odd/price/rate is present
      if (c === o.value && typeof c === 'string' && /^(home|draw|away|over|under|yes|no|1|x|2)$/i.test(c.trim())) {
        continue;
      }
      // Also avoid treating value: "1" / "2" as price if it's an outcome label while odd/price/rate was checked
      if (c === o.value && (typeof c === 'number' || typeof c === 'string') && String(c).trim() === '2' && (o.odd != null || o.price != null || o.rate != null)) {
        continue;
      }
      const parsed = extractDecimalPrice(c);
      if (parsed != null && parsed > 1.0) return parsed;
    }
  }

  return null;
}

const MATCH_WINNER_IDS = new Set(['1', '59', '100', '40', '1777']);

export function is1x2MarketVariant(marketName?: string | null, marketId?: string | number | null): boolean {
  if (marketId != null && MATCH_WINNER_IDS.has(String(marketId).trim())) {
    return true;
  }
  const n = String(marketName || '').trim().toLowerCase();
  if (!n) return false;
  if (
    n.includes('over/under') ||
    n.includes('total') ||
    n.includes('handicap') ||
    n.includes('spread') ||
    n.includes('corner') ||
    n.includes('card') ||
    n.includes('both teams') ||
    n.includes('btts') ||
    n.includes('double chance') ||
    n.includes('correct score')
  ) {
    return false;
  }
  return (
    n === '1x2' ||
    n === 'match winner' ||
    n === 'fulltime result' ||
    n === 'full time result' ||
    n === 'full time' ||
    n === 'match result' ||
    n === '3way result' ||
    n === '3-way result' ||
    n === '3 way result' ||
    n === 'home/away' ||
    n === 'home / away' ||
    n === 'winner' ||
    n === 'game winner' ||
    n === 'moneyline' ||
    n === 'money line' ||
    n === 'ml' ||
    n === 'h2h' ||
    n === 'head to head' ||
    n === 'head-to-head' ||
    n.startsWith('moneyline (3-way)') ||
    n.includes('match winner') ||
    n.includes('fulltime result') ||
    n.includes('3way result') ||
    n.includes('3-way result') ||
    n.includes('home/away') ||
    n.includes('moneyline')
  );
}

export function normalizeOutcomeRole(
  rawLabel: unknown,
  homeName?: string,
  awayName?: string,
  selectionId?: unknown
): 'home' | 'draw' | 'away' | null {
  // FanLineWire uses global selection_id 58805 for The Draw
  if (selectionId != null && String(selectionId).trim() === '58805') {
    return 'draw';
  }
  const raw = String(rawLabel ?? '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === '1' || lower === 'home' || lower === 'h' || lower === 'home team' || lower === 'w1') {
    return 'home';
  }
  if (lower === 'x' || lower === 'draw' || lower === 'tie' || lower === 'the draw' || lower === 'd') {
    return 'draw';
  }
  if (lower === '2' || lower === 'away' || lower === 'a' || lower === 'away team' || lower === 'w2') {
    return 'away';
  }
  const norm = normalizeTeamName(raw);
  if (norm) {
    if (homeName) {
      const hNorm = normalizeTeamName(homeName);
      if (hNorm && (norm === hNorm || (norm.length >= 4 && (hNorm.includes(norm) || norm.includes(hNorm))))) {
        return 'home';
      }
    }
    if (awayName) {
      const aNorm = normalizeTeamName(awayName);
      if (aNorm && (norm === aNorm || (norm.length >= 4 && (aNorm.includes(norm) || norm.includes(aNorm))))) {
        return 'away';
      }
    }
  }
  return null;
}

const TWO_WAY_SPORTS = new Set([
  'basketball',
  'ebasketball',
  'tennis',
  'volleyball',
  'baseball',
  'american_football',
  'combat',
  'table_tennis',
  'badminton',
  'darts',
  'snooker',
]);

export function normalize1x2Market(options: {
  matchId: string;
  marketId?: string | number | null;
  marketName?: string | null;
  rawEntries: unknown;
  homeName?: string;
  awayName?: string;
  suspended?: boolean;
  sportSlug?: string;
}): Market | null {
  const { matchId, marketId, marketName, rawEntries, homeName, awayName, suspended = false, sportSlug } = options;
  if (!rawEntries) return null;

  let homeOdd: Odd | null = null;
  let drawOdd: Odd | null = null;
  let awayOdd: Odd | null = null;
  const isTwoWaySport = sportSlug ? TWO_WAY_SPORTS.has(sportSlug.trim().toLowerCase()) : false;
  const mkLower = String(marketName || '').toLowerCase();
  const isExplicit3Way =
    !isTwoWaySport &&
    (mkLower.includes('1x2') ||
      mkLower.includes('3-way') ||
      mkLower.includes('3way') ||
      mkLower.includes('fulltime') ||
      mkLower.includes('full time') ||
      mkLower.includes('match winner'));

  if (Array.isArray(rawEntries)) {
    const entries = rawEntries as unknown[];
    const unassigned: Array<{ idx: number; price: number; oddSuspended: boolean; selId?: string }> = [];

    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      const obj = item && typeof item === 'object' && !Array.isArray(item) ? (item as Record<string, unknown>) : null;
      const price = obj ? extractDecimalPrice(obj) : extractDecimalPrice(item);
      if (price == null || price <= 1.0) continue;

      const oddSuspended = suspended || Boolean(obj?.suspended || obj?.stopped || obj?.blocked);
      const selId = obj?.selection_id != null ? String(obj.selection_id) : undefined;
      const rawLbl = obj ? (obj.n2 ?? obj.label ?? obj.name ?? obj.side ?? obj.value ?? '') : '';
      const role = normalizeOutcomeRole(rawLbl, homeName, awayName, selId);

      const mkOdd = (label: '1' | 'X' | '2'): Odd => ({
        id: `${matchId}-1x2-${label.toLowerCase()}${selId ? `-${selId}` : ''}`,
        label,
        price,
        status: oddSuspended ? 'suspended' : 'open',
      });

      if (role === 'home' && !homeOdd) homeOdd = mkOdd('1');
      else if (role === 'draw' && !drawOdd) drawOdd = mkOdd('X');
      else if (role === 'away' && !awayOdd) awayOdd = mkOdd('2');
      else unassigned.push({ idx: i, price, oddSuspended, selId });
    }

    // Positional fallback for array index [0], [1], [2]
    for (const u of unassigned) {
      const targetRole: 'home' | 'draw' | 'away' | null =
        entries.length >= 3 || isExplicit3Way
          ? !homeOdd
            ? 'home'
            : !drawOdd && (u.idx === 1 || unassigned.length > 1)
              ? 'draw'
              : !awayOdd
                ? 'away'
                : !drawOdd
                  ? 'draw'
                  : null
          : !homeOdd
            ? 'home'
            : !awayOdd
              ? 'away'
              : null;

      if (targetRole === 'home') {
        homeOdd = {
          id: `${matchId}-1x2-1${u.selId ? `-${u.selId}` : ''}`,
          label: '1',
          price: u.price,
          status: u.oddSuspended ? 'suspended' : 'open',
        };
      } else if (targetRole === 'draw') {
        drawOdd = {
          id: `${matchId}-1x2-x${u.selId ? `-${u.selId}` : ''}`,
          label: 'X',
          price: u.price,
          status: u.oddSuspended ? 'suspended' : 'open',
        };
      } else if (targetRole === 'away') {
        awayOdd = {
          id: `${matchId}-1x2-2${u.selId ? `-${u.selId}` : ''}`,
          label: '2',
          price: u.price,
          status: u.oddSuspended ? 'suspended' : 'open',
        };
      }
    }
  } else if (typeof rawEntries === 'object') {
    const obj = rawEntries as Record<string, unknown>;
    const pHome = extractDecimalPrice(obj.o1 ?? obj.home ?? obj['1']);
    const pDraw = extractDecimalPrice(obj.oX ?? obj.ox ?? obj.draw ?? obj['X'] ?? obj['x']);
    const pAway = extractDecimalPrice(obj.o2 ?? obj.away ?? obj['2']);
    if (pHome != null) {
      homeOdd = { id: `${matchId}-1x2-1`, label: '1', price: pHome, status: suspended ? 'suspended' : 'open' };
    }
    if (pDraw != null) {
      drawOdd = { id: `${matchId}-1x2-x`, label: 'X', price: pDraw, status: suspended ? 'suspended' : 'open' };
    }
    if (pAway != null) {
      awayOdd = { id: `${matchId}-1x2-2`, label: '2', price: pAway, status: suspended ? 'suspended' : 'open' };
    }
  }

  const odds = [homeOdd, drawOdd, awayOdd].filter((o): o is Odd => o !== null);
  if (odds.length < 2) return null;

  const is3Way = Boolean(drawOdd) || isExplicit3Way;
  const code = is3Way ? '1X2' : 'ML';
  return {
    id: `${matchId}-${code.toLowerCase()}${marketId != null ? `-${String(marketId)}` : ''}`,
    code,
    name: code === '1X2' ? '1X2' : 'Winner',
    odds,
  };
}

export function marketHasValidOdds(mk: Market): boolean {
  const valid = (mk.odds || []).filter((o) => Number.isFinite(o.price) && o.price > 1.0);
  return valid.length >= 2;
}

export function marketHasOpenValidOdds(mk: Market): boolean {
  const validOpen = (mk.odds || []).filter(
    (o) => o.status === 'open' && Number.isFinite(o.price) && o.price > 1.0
  );
  return validOpen.length >= 2;
}

function marketFamily(codeRaw: string): string {
  const c = codeRaw.trim().toUpperCase();
  if (c === '1X2' || c === 'ML') return 'WIN_ML';
  if (c === 'HANDICAP') return 'HANDICAP';
  if (c === 'TOTAL' || c.startsWith('O/U')) return 'TOTAL';
  return c;
}

/**
 * Non-destructive merge across multiple API feeds:
 * - Never overwrites valid odds (> 1.00) with empty arrays, 0.00, null, or missing odds.
 * - Upgrades an existing market if the existing one has no open valid odds > 1.00 and incoming does.
 */
export function nonDestructiveMergeMarkets(
  existing: Market[],
  incoming: Market[],
  preferIncomingForLiveTransition = false
): Market[] {
  const validIncoming = (incoming || []).filter(marketHasValidOdds);
  if (validIncoming.length === 0) {
    return existing;
  }

  if (preferIncomingForLiveTransition) {
    const validExisting = (existing || []).filter(marketHasValidOdds);
    // Start with valid incoming live markets, then keep any non-overlapping valid existing markets
    const merged: Market[] = [...validIncoming];
    const codes = new Set(merged.map((m) => m.code.trim().toUpperCase()));
    const fams = new Set(merged.map((m) => marketFamily(m.code)));
    for (const ex of validExisting) {
      const cUp = ex.code.trim().toUpperCase();
      const fam = marketFamily(cUp);
      if (codes.has(cUp)) continue;
      if ((fam === 'WIN_ML' || fam === 'HANDICAP' || fam === 'TOTAL') && fams.has(fam)) continue;
      merged.push(ex);
      codes.add(cUp);
      fams.add(fam);
    }
    return merged;
  }

  const next = [...(existing || [])];
  for (const mk of validIncoming) {
    const cUp = mk.code.trim().toUpperCase();
    const fam = marketFamily(cUp);
    const sameIdx = next.findIndex((e) => e.code.trim().toUpperCase() === cUp);
    if (sameIdx >= 0) {
      const cur = next[sameIdx];
      const curHasValid = marketHasValidOdds(cur);
      const curHasOpen = marketHasOpenValidOdds(cur);
      const incHasOpen = marketHasOpenValidOdds(mk);
      // Only replace if existing lacks valid odds or was suspended while incoming has open live odds > 1.00
      if (!curHasValid || (!curHasOpen && incHasOpen)) {
        next[sameIdx] = mk;
      }
      continue;
    }

    if (fam === 'WIN_ML' || fam === 'HANDICAP' || fam === 'TOTAL') {
      const famIdx = next.findIndex((e) => marketFamily(e.code) === fam);
      if (famIdx >= 0) {
        const cur = next[famIdx];
        const curHasValid = marketHasValidOdds(cur);
        const curHasOpen = marketHasOpenValidOdds(cur);
        const incHasOpen = marketHasOpenValidOdds(mk);
        if (!curHasValid || (!curHasOpen && incHasOpen)) {
          next[famIdx] = mk;
        }
        continue;
      }
    }

    next.push(mk);
  }
  return next;
}
