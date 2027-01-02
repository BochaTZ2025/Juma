export type QuickFilterIconKey =
  | 'flame'
  | 'trophy'
  | 'sparkles'
  | 'radio'
  | 'clock'
  | 'zap'
  | 'star'
  | 'target'
  | 'calendar'
  | 'gamepad'
  | 'plane'
  | 'crown'
  | 'trending'
  | 'shield';

export type QuickFilterAccentKey =
  | 'primary'
  | 'emerald'
  | 'sky'
  | 'live'
  | 'amber'
  | 'violet';

export type QuickFilterCountMode = 'live' | 'manual';

export type QuickFilterCountKey =
  | 'featured'
  | 'upcoming'
  | 'upcoming6h'
  | 'upcomingToday'
  | 'upcomingTomorrow'
  | 'upcomingWeekend'
  | 'live'
  | 'results'
  | 'none';

export interface QuickFilterTile {
  id: string;
  label: string;
  icon: QuickFilterIconKey;
  accent: QuickFilterAccentKey;
  enabled: boolean;
  order: number;
  countMode: QuickFilterCountMode;
  countKey: QuickFilterCountKey;
  manualCount: number | null;
  /** Internal route or quick-tab target (e.g. "home:highlights", "upcoming", "upcoming?window=6h", "live") */
  route: string;
  /** Highlights tile with live red ring/label styling */
  isLiveTile?: boolean;
}

export interface QuickFilterStripConfig {
  stripEnabled: boolean;
  tiles: QuickFilterTile[];
  updatedAt: string | null;
  updatedBy: string | null;
}

export const QUICK_FILTER_ICON_OPTIONS: ReadonlyArray<{ id: QuickFilterIconKey; label: string }> = [
  { id: 'flame', label: 'Flame' },
  { id: 'trophy', label: 'Trophy' },
  { id: 'sparkles', label: 'Sparkles' },
  { id: 'radio', label: 'Live Radio' },
  { id: 'clock', label: 'Clock' },
  { id: 'zap', label: 'Lightning' },
  { id: 'star', label: 'Star' },
  { id: 'target', label: 'Target' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'gamepad', label: 'Games' },
  { id: 'plane', label: 'Aviator' },
  { id: 'crown', label: 'Jackpot' },
  { id: 'trending', label: 'Trending' },
  { id: 'shield', label: 'Shield' },
];

export const QUICK_FILTER_ACCENT_OPTIONS: ReadonlyArray<{ id: QuickFilterAccentKey; label: string; textClass: string }> = [
  { id: 'primary', label: 'WinPari Emerald', textClass: 'text-[var(--wp-primary)]' },
  { id: 'emerald', label: 'Bright Mint', textClass: 'text-[#20F59A]' },
  { id: 'sky', label: 'Sky Blue', textClass: 'text-sky-400' },
  { id: 'live', label: 'Live Red', textClass: 'text-[var(--wp-live)]' },
  { id: 'amber', label: 'Gold / Amber', textClass: 'text-amber-400' },
  { id: 'violet', label: 'Violet', textClass: 'text-violet-400' },
];

export const QUICK_FILTER_COUNT_KEY_OPTIONS: ReadonlyArray<{ id: QuickFilterCountKey; label: string }> = [
  { id: 'featured', label: 'Featured (Live + Upcoming)' },
  { id: 'upcoming', label: 'All Upcoming Matches' },
  { id: 'upcoming6h', label: 'Starting Within 6h' },
  { id: 'upcomingToday', label: 'Upcoming Today' },
  { id: 'upcomingTomorrow', label: 'Upcoming Tomorrow' },
  { id: 'upcomingWeekend', label: 'Upcoming Weekend' },
  { id: 'live', label: 'Live Matches Now' },
  { id: 'results', label: 'Finished Results' },
  { id: 'none', label: 'Hide Count' },
];

export const QUICK_FILTER_ROUTE_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'Home · Featured (Top Leagues)', value: 'home:highlights' },
  { label: 'Home · Live Tab', value: 'home:live' },
  { label: 'Home · Today Tab', value: 'home:today' },
  { label: 'Home · Results Tab', value: 'home:results' },
  { label: 'Upcoming (All)', value: 'upcoming' },
  { label: 'Upcoming · Next 1h', value: 'upcoming?window=1h' },
  { label: 'Upcoming · Next 3h', value: 'upcoming?window=3h' },
  { label: 'Upcoming · Next 6h', value: 'upcoming?window=6h' },
  { label: 'Upcoming · Today', value: 'upcoming?window=today' },
  { label: 'Upcoming · Tomorrow', value: 'upcoming?window=tomorrow' },
  { label: 'Upcoming · Weekend', value: 'upcoming?window=weekend' },
  { label: 'Upcoming · Football', value: 'upcoming?sport=football' },
  { label: 'Upcoming · Basketball', value: 'upcoming?sport=basketball' },
  { label: 'Upcoming · Tennis', value: 'upcoming?sport=tennis' },
  { label: 'Live In-Play Page', value: 'live' },
  { label: 'Super Jackpot', value: 'jackpot' },
  { label: 'Aviator', value: 'aviator' },
  { label: 'Casino Lobby', value: 'casino' },
  { label: 'Virtuals', value: 'virtuals' },
  { label: 'Promotions', value: 'promotions' },
  { label: 'Scores & Tables', value: 'scores' },
];

const VALID_ICONS = new Set<string>(QUICK_FILTER_ICON_OPTIONS.map((o) => o.id));
const VALID_ACCENTS = new Set<string>(QUICK_FILTER_ACCENT_OPTIONS.map((o) => o.id));
const VALID_COUNT_KEYS = new Set<string>(QUICK_FILTER_COUNT_KEY_OPTIONS.map((o) => o.id));
const SAFE_INTERNAL_ROUTE_RE = /^[a-z0-9][a-z0-9/:_-]*(\?[a-z0-9_=&%-]*)?$/i;

export const MAX_QUICK_FILTER_TILES = 12;

export function createDefaultQuickFilterTiles(): QuickFilterTile[] {
  return [
    {
      id: 'qf-featured',
      label: 'Featured',
      icon: 'flame',
      accent: 'primary',
      enabled: true,
      order: 0,
      countMode: 'live',
      countKey: 'featured',
      manualCount: null,
      route: 'home:highlights',
      isLiveTile: false,
    },
    {
      id: 'qf-upcoming',
      label: 'Upcoming',
      icon: 'trophy',
      accent: 'emerald',
      enabled: true,
      order: 1,
      countMode: 'live',
      countKey: 'upcoming',
      manualCount: null,
      route: 'upcoming',
      isLiveTile: false,
    },
    {
      id: 'qf-in-6h',
      label: 'In 6h',
      icon: 'sparkles',
      accent: 'sky',
      enabled: true,
      order: 2,
      countMode: 'live',
      countKey: 'upcoming6h',
      manualCount: null,
      route: 'upcoming?window=6h',
      isLiveTile: false,
    },
    {
      id: 'qf-live-now',
      label: 'Live Now',
      icon: 'radio',
      accent: 'live',
      enabled: true,
      order: 3,
      countMode: 'live',
      countKey: 'live',
      manualCount: null,
      route: 'live',
      isLiveTile: true,
    },
  ];
}

export function createDefaultQuickFilterStripConfig(): QuickFilterStripConfig {
  return {
    stripEnabled: true,
    tiles: createDefaultQuickFilterTiles(),
    updatedAt: null,
    updatedBy: null,
  };
}

export function isSafeQuickFilterRoute(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s || s.length > 120) return false;
  if (s.includes('://') || s.startsWith('//') || s.includes('..') || /^javascript:/i.test(s) || /^data:/i.test(s)) {
    return false;
  }
  return SAFE_INTERNAL_ROUTE_RE.test(s);
}

export function sanitizeQuickFilterStripInput(
  raw: unknown
): { ok: true; data: QuickFilterStripConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid quick filter strip payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const stripEnabled = obj.stripEnabled !== undefined ? Boolean(obj.stripEnabled) : true;
  if (!Array.isArray(obj.tiles)) {
    return { ok: false, error: 'tiles must be an array.' };
  }
  if (obj.tiles.length > MAX_QUICK_FILTER_TILES) {
    return { ok: false, error: `Maximum ${MAX_QUICK_FILTER_TILES} quick filter tiles allowed.` };
  }

  const seenIds = new Set<string>();
  const cleaned: QuickFilterTile[] = [];

  for (let i = 0; i < obj.tiles.length; i++) {
    const t = obj.tiles[i];
    if (!t || typeof t !== 'object') {
      return { ok: false, error: `Tile #${i + 1} is invalid.` };
    }
    const item = t as Record<string, unknown>;
    const label = String(item.label || '').trim().slice(0, 32);
    if (!label) {
      return { ok: false, error: `Tile #${i + 1} label is required.` };
    }
    const rawId = String(item.id || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 48);
    let id = rawId || `qf-${i + 1}`;
    while (seenIds.has(id)) {
      id = `${rawId || 'qf'}-${seenIds.size + 1}`.slice(0, 48);
    }
    seenIds.add(id);

    const iconRaw = String(item.icon || 'flame').trim().toLowerCase();
    if (!VALID_ICONS.has(iconRaw)) {
      return { ok: false, error: `Tile "${label}" has an unsupported icon.` };
    }

    const accentRaw = String(item.accent || 'primary').trim().toLowerCase();
    if (!VALID_ACCENTS.has(accentRaw)) {
      return { ok: false, error: `Tile "${label}" has an unsupported accent color.` };
    }

    const countMode: QuickFilterCountMode = item.countMode === 'manual' ? 'manual' : 'live';
    const countKeyRaw = String(item.countKey || 'none').trim();
    if (!VALID_COUNT_KEYS.has(countKeyRaw)) {
      return { ok: false, error: `Tile "${label}" has an unsupported count source.` };
    }

    let manualCount: number | null = null;
    if (countMode === 'manual') {
      if (item.manualCount !== null && item.manualCount !== undefined && String(item.manualCount).trim() !== '') {
        const parsedNum = Number(item.manualCount);
        if (!Number.isFinite(parsedNum) || parsedNum < 0 || parsedNum > 999_999) {
          return { ok: false, error: `Tile "${label}" manual count must be between 0 and 999,999.` };
        }
        manualCount = Math.floor(parsedNum);
      }
    }

    const route = String(item.route || '').trim();
    if (!isSafeQuickFilterRoute(route)) {
      return { ok: false, error: `Tile "${label}" has an invalid internal route/filter key.` };
    }

    const rawOrder = Number(item.order);
    cleaned.push({
      id,
      label,
      icon: iconRaw as QuickFilterIconKey,
      accent: accentRaw as QuickFilterAccentKey,
      enabled: item.enabled !== false,
      order: Number.isFinite(rawOrder) ? rawOrder : i,
      countMode,
      countKey: countKeyRaw as QuickFilterCountKey,
      manualCount,
      route,
      isLiveTile: Boolean(item.isLiveTile) || accentRaw === 'live',
    });
  }

  cleaned.sort((a, b) => a.order - b.order);
  const normalized = cleaned.map((tile, idx) => ({ ...tile, order: idx }));

  return {
    ok: true,
    data: {
      stripEnabled,
      tiles: normalized,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
      updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : null,
    },
  };
}

export function normalizeStoredQuickFilterStrip(raw: unknown): QuickFilterStripConfig {
  if (!raw || typeof raw !== 'object') {
    return createDefaultQuickFilterStripConfig();
  }
  const checked = sanitizeQuickFilterStripInput(raw);
  if (!checked.ok) {
    return createDefaultQuickFilterStripConfig();
  }
  return checked.data;
}

export function getVisibleQuickFilterTiles(config: QuickFilterStripConfig | null | undefined): QuickFilterTile[] {
  if (!config || !config.stripEnabled || !Array.isArray(config.tiles)) return [];
  return [...config.tiles]
    .filter((t) => t.enabled)
    .sort((a, b) => a.order - b.order);
}

export function resolveQuickFilterGridClass(visibleCount: number): string {
  if (visibleCount <= 1) return 'grid grid-cols-1 gap-2';
  if (visibleCount === 2) return 'grid grid-cols-2 gap-2';
  if (visibleCount === 3) return 'grid grid-cols-3 gap-2';
  return 'grid grid-cols-2 gap-2 sm:grid-cols-4';
}

export const QUICK_FILTER_STRIP_STORAGE_KEY = 'winpari_quick_filter_strip_cache_v1';
export const QUICK_FILTER_STRIP_EVENT = 'winpari:quick-filter-strip-updated';

export function readQuickFilterStripFallback(): QuickFilterStripConfig {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createDefaultQuickFilterStripConfig();
    }
    const raw = window.localStorage.getItem(QUICK_FILTER_STRIP_STORAGE_KEY);
    if (!raw) return createDefaultQuickFilterStripConfig();
    return normalizeStoredQuickFilterStrip(JSON.parse(raw));
  } catch {
    return createDefaultQuickFilterStripConfig();
  }
}

export function writeQuickFilterStripFallback(config: QuickFilterStripConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(QUICK_FILTER_STRIP_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function notifyQuickFilterStripUpdated(config: QuickFilterStripConfig): void {
  writeQuickFilterStripFallback(config);
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<QuickFilterStripConfig>(QUICK_FILTER_STRIP_EVENT, { detail: config }));
    }
  } catch {
    // ignore event dispatch errors
  }
}
