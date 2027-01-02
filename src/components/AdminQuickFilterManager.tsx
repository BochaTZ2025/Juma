import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  MAX_QUICK_FILTER_TILES,
  QUICK_FILTER_ACCENT_OPTIONS,
  QUICK_FILTER_COUNT_KEY_OPTIONS,
  QUICK_FILTER_ICON_OPTIONS,
  QUICK_FILTER_ROUTE_PRESETS,
  createDefaultQuickFilterStripConfig,
  isSafeQuickFilterRoute,
  normalizeStoredQuickFilterStrip,
  notifyQuickFilterStripUpdated,
  resolveQuickFilterGridClass,
  type QuickFilterAccentKey,
  type QuickFilterCountKey,
  type QuickFilterCountMode,
  type QuickFilterIconKey,
  type QuickFilterStripConfig,
  type QuickFilterTile,
} from '../domain/quickFilterStrip';
import { safeReadJsonOrNull } from '../utils/safeFetch';
import { getQuickFilterAccentClass, renderQuickFilterIcon } from './QuickFilterIcon';

interface AdminQuickFilterManagerProps {
  authHeaders: () => Record<string, string>;
  canManage: boolean;
  onToast: (msg: string) => void;
}

interface TileFormState {
  id: string | null;
  label: string;
  icon: QuickFilterIconKey;
  accent: QuickFilterAccentKey;
  enabled: boolean;
  countMode: QuickFilterCountMode;
  countKey: QuickFilterCountKey;
  manualCount: string;
  route: string;
  isLiveTile: boolean;
}

const EMPTY_FORM: TileFormState = {
  id: null,
  label: '',
  icon: 'flame',
  accent: 'primary',
  enabled: true,
  countMode: 'live',
  countKey: 'featured',
  manualCount: '0',
  route: 'upcoming',
  isLiveTile: false,
};

export const AdminQuickFilterManager: React.FC<AdminQuickFilterManagerProps> = ({
  authHeaders,
  canManage,
  onToast,
}) => {
  const [config, setConfig] = useState<QuickFilterStripConfig>(() => createDefaultQuickFilterStripConfig());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<TileFormState>(EMPTY_FORM);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/admin/quick-filter-strip', {
        headers: authHeaders(),
      });
      const json = await safeReadJsonOrNull<{ ok?: boolean; config?: QuickFilterStripConfig; error?: string }>(resp);
      if (!resp.ok || !json?.ok || !json.config) {
        setError(json?.error || `Failed to load quick filter strip (HTTP ${resp.status})`);
        return;
      }
      const normalized = normalizeStoredQuickFilterStrip(json.config);
      setConfig(normalized);
      notifyQuickFilterStripUpdated(normalized);
    } catch {
      setError('Could not reach the backend. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const persistConfig = useCallback(
    async (next: QuickFilterStripConfig, successMsg: string) => {
      if (!canManage) {
        onToast('Admin role required to edit the quick filter strip.');
        return false;
      }
      setSaving(true);
      setError(null);
      try {
        const resp = await fetch('/api/admin/quick-filter-strip', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders(),
          },
          body: JSON.stringify({
            stripEnabled: next.stripEnabled,
            tiles: next.tiles.map((t, idx) => ({ ...t, order: idx })),
          }),
        });
        const json = await safeReadJsonOrNull<{ ok?: boolean; config?: QuickFilterStripConfig; error?: string }>(resp);
        if (!resp.ok || !json?.ok || !json.config) {
          const msg = json?.error || `Save failed (HTTP ${resp.status})`;
          setError(msg);
          onToast(msg);
          return false;
        }
        const saved = normalizeStoredQuickFilterStrip(json.config);
        setConfig(saved);
        notifyQuickFilterStripUpdated(saved);
        onToast(successMsg);
        return true;
      } catch {
        const msg = 'Network error while saving quick filter strip.';
        setError(msg);
        onToast(msg);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [authHeaders, canManage, onToast]
  );

  const handleToggleStrip = () => {
    void persistConfig(
      { ...config, stripEnabled: !config.stripEnabled },
      !config.stripEnabled ? 'Quick Filter Strip is now visible on Home.' : 'Quick Filter Strip hidden from Home.'
    );
  };

  const handleToggleTile = (tileId: string) => {
    const nextTiles = config.tiles.map((t) => (t.id === tileId ? { ...t, enabled: !t.enabled } : t));
    const target = nextTiles.find((t) => t.id === tileId);
    void persistConfig(
      { ...config, tiles: nextTiles },
      target?.enabled ? `"${target.label}" shown on Home.` : `"${target?.label || 'Tile'}" hidden from Home.`
    );
  };

  const handleMoveTile = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= config.tiles.length) return;
    const nextTiles = [...config.tiles];
    const [moved] = nextTiles.splice(index, 1);
    nextTiles.splice(targetIdx, 0, moved);
    void persistConfig(
      { ...config, tiles: nextTiles.map((t, i) => ({ ...t, order: i })) },
      'Tile order saved.'
    );
  };

  const handleDeleteTile = (tileId: string) => {
    const target = config.tiles.find((t) => t.id === tileId);
    const nextTiles = config.tiles.filter((t) => t.id !== tileId).map((t, i) => ({ ...t, order: i }));
    setConfirmDeleteId(null);
    void persistConfig(
      { ...config, tiles: nextTiles },
      `Removed "${target?.label || 'tile'}".`
    );
  };

  const handleRestoreDefaults = async () => {
    if (!canManage) {
      onToast('Admin role required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const resp = await fetch('/api/admin/quick-filter-strip/reset', {
        method: 'POST',
        headers: authHeaders(),
      });
      const json = await safeReadJsonOrNull<{ ok?: boolean; config?: QuickFilterStripConfig; error?: string }>(resp);
      if (!resp.ok || !json?.ok || !json.config) {
        setError(json?.error || `Reset failed (HTTP ${resp.status})`);
        return;
      }
      const restored = normalizeStoredQuickFilterStrip(json.config);
      setConfig(restored);
      notifyQuickFilterStripUpdated(restored);
      setConfirmReset(false);
      setFormOpen(false);
      onToast('Restored default 4 quick filter tiles.');
    } catch {
      setError('Network error while restoring defaults.');
    } finally {
      setSaving(false);
    }
  };

  const openAddForm = () => {
    setForm(EMPTY_FORM);
    setError(null);
    setFormOpen(true);
  };

  const openEditForm = (tile: QuickFilterTile) => {
    setForm({
      id: tile.id,
      label: tile.label,
      icon: tile.icon,
      accent: tile.accent,
      enabled: tile.enabled,
      countMode: tile.countMode,
      countKey: tile.countKey,
      manualCount: tile.manualCount != null ? String(tile.manualCount) : '0',
      route: tile.route,
      isLiveTile: Boolean(tile.isLiveTile),
    });
    setError(null);
    setFormOpen(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = form.label.trim();
    if (!label) {
      setError('Tile label is required.');
      return;
    }
    const route = form.route.trim();
    if (!isSafeQuickFilterRoute(route)) {
      setError('Enter a valid internal route or filter key (e.g. "upcoming?window=6h", "live", "home:highlights").');
      return;
    }
    let manualCount: number | null = null;
    if (form.countMode === 'manual') {
      const parsed = Number(form.manualCount);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999_999) {
        setError('Manual count must be a number between 0 and 999,999.');
        return;
      }
      manualCount = Math.floor(parsed);
    }

    const tileData: QuickFilterTile = {
      id: form.id || `qf-custom-${Date.now().toString(36)}`,
      label: label.slice(0, 32),
      icon: form.icon,
      accent: form.accent,
      enabled: form.enabled,
      order: form.id ? (config.tiles.find((t) => t.id === form.id)?.order ?? config.tiles.length) : config.tiles.length,
      countMode: form.countMode,
      countKey: form.countKey,
      manualCount,
      route,
      isLiveTile: form.isLiveTile || form.accent === 'live',
    };

    const nextTiles = form.id
      ? config.tiles.map((t) => (t.id === form.id ? tileData : t))
      : [...config.tiles, tileData];

    const ok = await persistConfig(
      { ...config, tiles: nextTiles.map((t, i) => ({ ...t, order: i })) },
      form.id ? `Updated "${tileData.label}".` : `Added "${tileData.label}".`
    );
    if (ok) {
      setFormOpen(false);
      setForm(EMPTY_FORM);
    }
  };

  const visiblePreviewTiles = useMemo(
    () => (config.stripEnabled ? config.tiles.filter((t) => t.enabled) : []),
    [config]
  );

  return (
    <div className="space-y-4">
      {/* Header & Global Strip Toggle */}
      <div className="wp-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-black tracking-tight text-[var(--wp-text)]">
            Quick Filter Strip Manager
          </h2>
          <p className="mt-0.5 text-xs text-[var(--wp-muted)]">
            Control the Home screen quick-filter tiles (Featured, Upcoming, In 6h, Live Now, or custom). Public users cannot modify or hide this strip.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canManage || saving}
            onClick={handleToggleStrip}
            className={`inline-flex h-9.5 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-extrabold transition disabled:opacity-50 ${
              config.stripEnabled
                ? 'border-[var(--wp-primary)]/45 bg-[var(--wp-primary)]/14 text-[var(--wp-primary)] hover:bg-[var(--wp-primary)]/20'
                : 'border-white/15 bg-[var(--wp-surface-variant)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            {config.stripEnabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {config.stripEnabled ? 'Strip Visible' : 'Strip Hidden'}
          </button>
          <button
            type="button"
            disabled={!canManage || saving || config.tiles.length >= MAX_QUICK_FILTER_TILES}
            onClick={openAddForm}
            className="wp-btn-primary inline-flex h-9.5 items-center gap-1.5 px-3.5 text-xs disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Tile
          </button>
          {confirmReset ? (
            <div className="flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2 py-1">
              <span className="text-[11px] font-bold text-amber-300">Reset to 4 defaults?</span>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleRestoreDefaults()}
                className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-black text-black hover:bg-amber-400"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-lg px-2 py-1 text-[11px] font-bold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!canManage || saving}
              onClick={() => setConfirmReset(true)}
              className="wp-btn-secondary inline-flex h-9.5 items-center gap-1.5 px-3 text-xs disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Defaults
            </button>
          )}
        </div>
      </div>

      {!canManage && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Read-only mode: Admin role is required to modify the Quick Filter Strip.</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Live Preview */}
      <div className="wp-card space-y-2.5 p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-black uppercase tracking-wider text-[var(--wp-muted)]">
            Public Home Preview ({visiblePreviewTiles.length} visible)
          </span>
          {config.updatedAt && (
            <span className="text-[11px] text-[var(--wp-muted)]">
              Updated {new Date(config.updatedAt).toLocaleString()}
            </span>
          )}
        </div>
        {visiblePreviewTiles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--wp-border)] px-4 py-6 text-center text-xs text-[var(--wp-muted)]">
            {config.stripEnabled
              ? 'No visible tiles — Home renders nothing (no empty space).'
              : 'Entire strip is hidden — Home renders nothing (no empty space).'}
          </div>
        ) : (
          <div className={resolveQuickFilterGridClass(visiblePreviewTiles.length)}>
            {visiblePreviewTiles.map((tile) => (
              <div
                key={tile.id}
                className={`wp-card flex min-h-[76px] flex-col items-center justify-center p-2.5 text-center ${
                  tile.isLiveTile ? 'border-red-500/40' : ''
                }`}
              >
                {renderQuickFilterIcon(tile.icon, `h-4 w-4 ${getQuickFilterAccentClass(tile.accent)}`)}
                <span className="wp-tabular mt-1 text-lg font-black text-[var(--wp-text)]">
                  {tile.countMode === 'manual'
                    ? tile.manualCount ?? '—'
                    : tile.countKey === 'none'
                      ? '·'
                      : 'Live'}
                </span>
                <span className={`text-[11px] font-semibold ${tile.isLiveTile ? 'text-red-400' : 'text-[var(--wp-muted)]'}`}>
                  {tile.label}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Form */}
      {formOpen && (
        <form onSubmit={handleSubmitForm} className="wp-card space-y-4 border-[var(--wp-primary)]/40 p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-[var(--wp-text)]">
              {form.id ? 'Edit Quick Filter Tile' : 'Add Custom Quick Filter Tile'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
              aria-label="Close form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="font-bold text-[var(--wp-muted)]">Label</span>
              <input
                type="text"
                maxLength={32}
                required
                value={form.label}
                onChange={(e) => setForm((prev) => ({ ...prev, label: e.target.value }))}
                placeholder="e.g. Featured"
                className="wp-input h-10 w-full px-3 text-sm font-semibold"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[var(--wp-muted)]">Icon</span>
              <select
                value={form.icon}
                onChange={(e) => setForm((prev) => ({ ...prev, icon: e.target.value as QuickFilterIconKey }))}
                className="wp-input h-10 w-full px-3 text-sm font-semibold"
              >
                {QUICK_FILTER_ICON_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[var(--wp-muted)]">Accent Color</span>
              <select
                value={form.accent}
                onChange={(e) => {
                  const accent = e.target.value as QuickFilterAccentKey;
                  setForm((prev) => ({ ...prev, accent, isLiveTile: accent === 'live' ? true : prev.isLiveTile }));
                }}
                className="wp-input h-10 w-full px-3 text-sm font-semibold"
              >
                {QUICK_FILTER_ACCENT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-bold text-[var(--wp-muted)]">Count Mode</span>
              <select
                value={form.countMode}
                onChange={(e) => setForm((prev) => ({ ...prev, countMode: e.target.value as QuickFilterCountMode }))}
                className="wp-input h-10 w-full px-3 text-sm font-semibold"
              >
                <option value="live">Live API Count</option>
                <option value="manual">Manual Override</option>
              </select>
            </label>

            {form.countMode === 'live' ? (
              <label className="space-y-1 text-xs">
                <span className="font-bold text-[var(--wp-muted)]">Live Count Source</span>
                <select
                  value={form.countKey}
                  onChange={(e) => setForm((prev) => ({ ...prev, countKey: e.target.value as QuickFilterCountKey }))}
                  className="wp-input h-10 w-full px-3 text-sm font-semibold"
                >
                  {QUICK_FILTER_COUNT_KEY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="space-y-1 text-xs">
                <span className="font-bold text-[var(--wp-muted)]">Manual Count Override</span>
                <input
                  type="number"
                  min={0}
                  max={999999}
                  step={1}
                  value={form.manualCount}
                  onChange={(e) => setForm((prev) => ({ ...prev, manualCount: e.target.value }))}
                  className="wp-input wp-tabular h-10 w-full px-3 text-sm font-semibold"
                />
              </label>
            )}

            <label className="space-y-1 text-xs sm:col-span-2 lg:col-span-1">
              <span className="font-bold text-[var(--wp-muted)]">Filter Key / Route</span>
              <input
                type="text"
                maxLength={120}
                required
                value={form.route}
                onChange={(e) => setForm((prev) => ({ ...prev, route: e.target.value }))}
                placeholder="upcoming?window=6h"
                className="wp-input h-10 w-full px-3 font-mono text-xs"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] font-bold text-[var(--wp-muted)]">Quick Route Presets</span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_FILTER_ROUTE_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, route: preset.value }))}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    form.route === preset.value
                      ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/15 text-[var(--wp-primary)]'
                      : 'border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--wp-border)] pt-3">
            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                  className="h-4 w-4 accent-[var(--wp-primary)]"
                />
                <span>Visible on Home</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isLiveTile}
                  onChange={(e) => setForm((prev) => ({ ...prev, isLiveTile: e.target.checked }))}
                  className="h-4 w-4 accent-red-500"
                />
                <span>Live red highlight</span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="wp-btn-secondary h-9.5 px-3.5 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="wp-btn-primary inline-flex h-9.5 items-center gap-1.5 px-4 text-xs disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {form.id ? 'Save Changes' : 'Create Tile'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Tiles List */}
      <div className="wp-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--wp-border)] px-4 py-3">
          <span className="text-xs font-black uppercase tracking-wider text-[var(--wp-muted)]">
            Configured Tiles ({config.tiles.length}/{MAX_QUICK_FILTER_TILES})
          </span>
          {saving && <Loader2 className="h-4 w-4 animate-spin text-[var(--wp-primary)]" />}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-[var(--wp-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading quick filter strip configuration...</span>
          </div>
        ) : config.tiles.length === 0 ? (
          <div className="space-y-2 py-10 text-center text-xs text-[var(--wp-muted)]">
            <p>No tiles configured yet. The Home strip renders nothing.</p>
            <button
              type="button"
              disabled={!canManage || saving}
              onClick={openAddForm}
              className="wp-btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Add First Tile
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--wp-border)]">
            {config.tiles.map((tile, idx) => (
              <div
                key={tile.id}
                className={`flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                  !tile.enabled ? 'opacity-60' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                      tile.isLiveTile
                        ? 'border-red-500/40 bg-red-500/10'
                        : 'border-[var(--wp-border)] bg-[var(--wp-surface-variant)]'
                    }`}
                  >
                    {renderQuickFilterIcon(tile.icon, `h-4 w-4 ${getQuickFilterAccentClass(tile.accent)}`)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-[var(--wp-text)]">{tile.label}</span>
                      <span className="text-[11px] font-bold text-[var(--wp-muted)]">#{idx + 1}</span>
                      {!tile.enabled && (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--wp-muted)]">
                          Hidden
                        </span>
                      )}
                      {tile.isLiveTile && (
                        <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-400">
                          Live
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--wp-muted)]">
                      <span className="font-mono">{tile.route}</span>
                      <span>
                        Count:{' '}
                        <strong className="text-[var(--wp-text)]">
                          {tile.countMode === 'manual' ? `${tile.manualCount ?? 0} (manual)` : `${tile.countKey} (live)`}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canManage || saving || idx === 0}
                    onClick={() => handleMoveTile(idx, -1)}
                    aria-label={`Move ${tile.label} up`}
                    className="flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]/40 disabled:opacity-35"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!canManage || saving || idx === config.tiles.length - 1}
                    onClick={() => handleMoveTile(idx, 1)}
                    aria-label={`Move ${tile.label} down`}
                    className="flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]/40 disabled:opacity-35"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!canManage || saving}
                    onClick={() => handleToggleTile(tile.id)}
                    aria-label={tile.enabled ? `Hide ${tile.label}` : `Show ${tile.label}`}
                    className={`inline-flex h-8.5 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold transition disabled:opacity-40 ${
                      tile.enabled
                        ? 'border-[var(--wp-primary)]/35 bg-[var(--wp-primary)]/12 text-[var(--wp-primary)]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-muted)]'
                    }`}
                  >
                    {tile.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    {tile.enabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    disabled={!canManage || saving}
                    onClick={() => openEditForm(tile)}
                    aria-label={`Edit ${tile.label}`}
                    className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-2.5 text-[11px] font-bold text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]/40 disabled:opacity-40"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  {confirmDeleteId === tile.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleDeleteTile(tile.id)}
                        className="h-8.5 rounded-lg bg-rose-600 px-2.5 text-[11px] font-black text-white hover:bg-rose-500"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-8.5 rounded-lg px-2 text-[11px] font-bold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!canManage || saving}
                      onClick={() => setConfirmDeleteId(tile.id)}
                      aria-label={`Delete ${tile.label}`}
                      className="flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 transition hover:bg-rose-500/20 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
