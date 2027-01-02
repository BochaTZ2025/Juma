import { describe, expect, it } from 'vitest';
import {
  MAX_QUICK_FILTER_TILES,
  createDefaultQuickFilterStripConfig,
  getVisibleQuickFilterTiles,
  isSafeQuickFilterRoute,
  normalizeStoredQuickFilterStrip,
  resolveQuickFilterGridClass,
  sanitizeQuickFilterStripInput,
} from '../quickFilterStrip';

describe('quickFilterStrip domain rules', () => {
  it('defaults to the 4 standard WinPari tiles in order', () => {
    const def = createDefaultQuickFilterStripConfig();
    expect(def.stripEnabled).toBe(true);
    expect(def.tiles.map((t) => t.label)).toEqual(['Featured', 'Upcoming', 'In 6h', 'Live Now']);
    expect(def.tiles.map((t) => t.order)).toEqual([0, 1, 2, 3]);
    expect(def.tiles[3].isLiveTile).toBe(true);
  });

  it('returns empty list when strip is disabled or all tiles are hidden', () => {
    const def = createDefaultQuickFilterStripConfig();
    expect(getVisibleQuickFilterTiles({ ...def, stripEnabled: false })).toEqual([]);
    expect(
      getVisibleQuickFilterTiles({
        ...def,
        tiles: def.tiles.map((t) => ({ ...t, enabled: false })),
      })
    ).toEqual([]);
  });

  it('filters hidden tiles and respects admin-defined order', () => {
    const def = createDefaultQuickFilterStripConfig();
    const reordered = {
      ...def,
      tiles: [
        { ...def.tiles[3], order: 0 }, // Live Now first
        { ...def.tiles[1], order: 2, enabled: false }, // Upcoming hidden
        { ...def.tiles[0], order: 1 }, // Featured second
        { ...def.tiles[2], order: 3 }, // In 6h last
      ],
    };
    const visible = getVisibleQuickFilterTiles(reordered);
    expect(visible.map((t) => t.label)).toEqual(['Live Now', 'Featured', 'In 6h']);
    expect(resolveQuickFilterGridClass(visible.length)).toBe('grid grid-cols-3 gap-2');
    expect(resolveQuickFilterGridClass(1)).toBe('grid grid-cols-1 gap-2');
    expect(resolveQuickFilterGridClass(2)).toBe('grid grid-cols-2 gap-2');
    expect(resolveQuickFilterGridClass(4)).toBe('grid grid-cols-2 gap-2 sm:grid-cols-4');
  });

  it('allows safe internal routes and rejects external/unsafe URLs', () => {
    expect(isSafeQuickFilterRoute('home:highlights')).toBe(true);
    expect(isSafeQuickFilterRoute('upcoming?window=6h')).toBe(true);
    expect(isSafeQuickFilterRoute('upcoming?sport=football')).toBe(true);
    expect(isSafeQuickFilterRoute('live')).toBe(true);
    expect(isSafeQuickFilterRoute('javascript:alert(1)')).toBe(false);
    expect(isSafeQuickFilterRoute('https://evil.example')).toBe(false);
    expect(isSafeQuickFilterRoute('//evil.example')).toBe(false);
    expect(isSafeQuickFilterRoute('../admin')).toBe(false);
  });

  it('validates CRUD payloads, manual counts, deduplicates IDs, and enforces tile limit', () => {
    const valid = sanitizeQuickFilterStripInput({
      stripEnabled: true,
      tiles: [
        {
          id: 'dup',
          label: '  Weekend  ',
          icon: 'calendar',
          accent: 'amber',
          enabled: true,
          order: 2,
          countMode: 'manual',
          countKey: 'upcomingWeekend',
          manualCount: 42.9,
          route: 'upcoming?window=weekend',
        },
        {
          id: 'dup',
          label: 'Live Special',
          icon: 'radio',
          accent: 'live',
          enabled: true,
          order: 0,
          countMode: 'live',
          countKey: 'live',
          route: 'live',
        },
      ],
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.tiles.map((t) => t.label)).toEqual(['Live Special', 'Weekend']);
      expect(valid.data.tiles[1].manualCount).toBe(42);
      expect(new Set(valid.data.tiles.map((t) => t.id)).size).toBe(2);
    }

    const badRoute = sanitizeQuickFilterStripInput({
      stripEnabled: true,
      tiles: [
        {
          id: 'bad',
          label: 'Bad',
          icon: 'flame',
          accent: 'primary',
          enabled: true,
          order: 0,
          countMode: 'live',
          countKey: 'live',
          route: 'https://phishing.test',
        },
      ],
    });
    expect(badRoute.ok).toBe(false);

    const tooMany = sanitizeQuickFilterStripInput({
      stripEnabled: true,
      tiles: Array.from({ length: MAX_QUICK_FILTER_TILES + 1 }, (_, i) => ({
        id: `t-${i}`,
        label: `Tile ${i}`,
        icon: 'star',
        accent: 'primary',
        enabled: true,
        order: i,
        countMode: 'live',
        countKey: 'none',
        route: 'live',
      })),
    });
    expect(tooMany.ok).toBe(false);

    // Corrupt stored payload safely falls back to defaults
    const recovered = normalizeStoredQuickFilterStrip({ broken: true });
    expect(recovered.tiles.length).toBe(4);
    expect(recovered.stripEnabled).toBe(true);
  });
});
