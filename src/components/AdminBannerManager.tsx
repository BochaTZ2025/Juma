import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Loader2,
  Monitor,
  MousePointerClick,
  Pencil,
  Power,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  BANNER_PLACEMENTS,
  type BannerPlacement,
  type PromoBanner,
} from '../domain/types';
import {
  datetimeLocalToIso,
  getBannerScheduleStatus,
  isSafeBannerDestinationUrl,
  isSafeBannerImageUrl,
  isoToDatetimeLocal,
  type BannerScheduleStatus,
} from '../utils/bannerUrls';
import { safeReadJson, safeReadJsonOrNull } from '../utils/safeFetch';

interface AdminBannerManagerProps {
  authHeaders: () => Record<string, string>;
  canManage: boolean;
  onToast: (msg: string) => void;
}

interface BannerFormState {
  id: string | null;
  title: string;
  description: string;
  image_url: string;
  mobile_image_url: string;
  destination_url: string;
  placement: BannerPlacement;
  display_order: string;
  is_active: boolean;
  start_at: string;
  expires_at: string;
}

const EMPTY_FORM: BannerFormState = {
  id: null,
  title: '',
  description: '',
  image_url: '',
  mobile_image_url: '',
  destination_url: '',
  placement: 'homepage',
  display_order: '1',
  is_active: true,
  start_at: '',
  expires_at: '',
};

const QUICK_DESTINATIONS: Array<{ label: string; value: string }> = [
  { label: 'Aviator', value: 'aviator' },
  { label: 'Jackpot', value: 'jackpot' },
  { label: 'Casino', value: 'casino' },
  { label: 'Live', value: 'live' },
  { label: 'Sports', value: 'upcoming' },
  { label: 'Promotions', value: 'promotions' },
  { label: 'Deposit', value: 'wallet?tab=deposit' },
];

const PLACEMENT_LABELS: Record<BannerPlacement, string> = BANNER_PLACEMENTS.reduce(
  (acc, p) => {
    acc[p.id] = p.label;
    return acc;
  },
  {} as Record<BannerPlacement, string>
);

const STATUS_BADGE: Record<BannerScheduleStatus, { label: string; className: string }> = {
  active: {
    label: 'Active',
    className: 'border border-[#00D982]/40 bg-[#00D982]/15 text-[#20F59A]',
  },
  inactive: {
    label: 'Inactive',
    className: 'border border-white/15 bg-white/5 text-[var(--wp-muted)]',
  },
  scheduled: {
    label: 'Scheduled',
    className: 'border border-sky-400/40 bg-sky-500/15 text-sky-300',
  },
  expired: {
    label: 'Expired',
    className: 'border border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
};

function notifyBannersChanged() {
  try {
    window.dispatchEvent(new CustomEvent('winpari:banners-updated'));
  } catch {
    // ignore
  }
}

function formatDateShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export const AdminBannerManager: React.FC<AdminBannerManagerProps> = ({
  authHeaders,
  canManage,
  onToast,
}) => {
  const [banners, setBanners] = useState<PromoBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [placementFilter, setPlacementFilter] = useState<'all' | BannerPlacement>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | BannerScheduleStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<BannerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<'desktop' | 'mobile' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [desktopPreviewErr, setDesktopPreviewErr] = useState(false);
  const [mobilePreviewErr, setMobilePreviewErr] = useState(false);

  // Delete confirm modal
  const [deleteTarget, setDeleteTarget] = useState<PromoBanner | null>(null);
  const [deleting, setDeleting] = useState(false);

  const desktopFileRef = useRef<HTMLInputElement | null>(null);
  const mobileFileRef = useRef<HTMLInputElement | null>(null);

  const loadBanners = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/admin/banners', {
        headers: authHeaders(),
      });
      if (!resp.ok) {
        const err = await safeReadJsonOrNull<{ error?: string }>(resp);
        throw new Error(err?.error || 'Could not load banners');
      }
      const data = await safeReadJson<{ ok: boolean; banners?: PromoBanner[] }>(resp);
      setBanners(Array.isArray(data.banners) ? data.banners : []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load banners');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onToast]);

  useEffect(() => {
    void loadBanners();
  }, [loadBanners]);

  useEffect(() => {
    setDesktopPreviewErr(false);
  }, [form.image_url]);

  useEffect(() => {
    setMobilePreviewErr(false);
  }, [form.mobile_image_url]);

  const stats = useMemo(() => {
    const now = Date.now();
    let active = 0;
    let scheduledOrExpired = 0;
    let impressions = 0;
    let clicks = 0;
    for (const b of banners) {
      const st = getBannerScheduleStatus(b, now);
      if (st === 'active') active += 1;
      if (st === 'scheduled' || st === 'expired') scheduledOrExpired += 1;
      impressions += Number(b.impressions) || 0;
      clicks += Number(b.clicks) || 0;
    }
    const ctr = impressions > 0 ? ((clicks / impressions) * 100).toFixed(1) : '0.0';
    return { total: banners.length, active, scheduledOrExpired, impressions, clicks, ctr };
  }, [banners]);

  const filteredBanners = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    return banners.filter((b) => {
      if (placementFilter !== 'all' && b.placement !== placementFilter) return false;
      const st = getBannerScheduleStatus(b, now);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      return `${b.title} ${b.description} ${b.placement} ${b.destination_url}`.toLowerCase().includes(q);
    });
  }, [banners, search, placementFilter, statusFilter]);

  const openCreateModal = () => {
    const defaultPlacement: BannerPlacement = placementFilter === 'all' ? 'homepage' : placementFilter;
    const nextOrder =
      banners.filter((b) => b.placement === defaultPlacement).reduce((m, b) => Math.max(m, b.display_order), 0) + 1;
    setForm({
      ...EMPTY_FORM,
      placement: defaultPlacement,
      display_order: String(nextOrder),
    });
    setFormError(null);
    setDesktopPreviewErr(false);
    setMobilePreviewErr(false);
    setModalOpen(true);
  };

  const openEditModal = (banner: PromoBanner) => {
    setForm({
      id: banner.id,
      title: banner.title,
      description: banner.description || '',
      image_url: banner.image_url,
      mobile_image_url: banner.mobile_image_url || '',
      destination_url: banner.destination_url || '',
      placement: banner.placement,
      display_order: String(banner.display_order),
      is_active: banner.is_active,
      start_at: isoToDatetimeLocal(banner.start_at),
      expires_at: isoToDatetimeLocal(banner.expires_at),
    });
    setFormError(null);
    setDesktopPreviewErr(false);
    setMobilePreviewErr(false);
    setModalOpen(true);
  };

  const handleFileUpload = async (field: 'desktop' | 'mobile', file: File | null) => {
    if (!file) return;
    setFormError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFormError('Only PNG, JPG, or WebP images are allowed.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setFormError('Image file must be 3 MB or smaller.');
      return;
    }
    setUploadingField(field);
    try {
      const dataUrl = await fileToDataUrl(file);
      const resp = await fetch('/api/admin/banners/upload', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, filename: file.name }),
      });
      const json = await safeReadJsonOrNull<{ ok?: boolean; url?: string; error?: string }>(resp);
      if (!resp.ok || !json?.url) {
        throw new Error(json?.error || 'Failed to upload image');
      }
      if (field === 'desktop') {
        setForm((prev) => ({ ...prev, image_url: json.url! }));
        setDesktopPreviewErr(false);
      } else {
        setForm((prev) => ({ ...prev, mobile_image_url: json.url! }));
        setMobilePreviewErr(false);
      }
      onToast(`${field === 'desktop' ? 'Desktop' : 'Mobile'} banner image uploaded!`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploadingField(null);
      if (field === 'desktop' && desktopFileRef.current) desktopFileRef.current.value = '';
      if (field === 'mobile' && mobileFileRef.current) mobileFileRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) {
      setFormError('Only authorized administrators can modify banners.');
      return;
    }
    setFormError(null);
    const title = form.title.trim();
    const imageUrl = form.image_url.trim();
    const mobileUrl = form.mobile_image_url.trim();
    const destUrl = form.destination_url.trim();

    if (!title) {
      setFormError('Please enter a banner title.');
      return;
    }
    if (!isSafeBannerImageUrl(imageUrl)) {
      setFormError('Enter a valid desktop image URL (https://, http://, or uploaded image).');
      return;
    }
    if (desktopPreviewErr) {
      setFormError('The desktop banner image could not be loaded. Check the URL or upload a valid image.');
      return;
    }
    if (mobileUrl && !isSafeBannerImageUrl(mobileUrl)) {
      setFormError('Enter a valid mobile image URL (https://, http://, or uploaded image).');
      return;
    }
    if (mobileUrl && mobilePreviewErr) {
      setFormError('The mobile banner image could not be loaded. Check the URL or clear it.');
      return;
    }
    if (destUrl && !isSafeBannerDestinationUrl(destUrl)) {
      setFormError('Destination URL must be a valid internal route (e.g. aviator) or https:// link.');
      return;
    }

    const startIso = form.start_at ? datetimeLocalToIso(form.start_at) : null;
    const expiresIso = form.expires_at ? datetimeLocalToIso(form.expires_at) : null;
    if (startIso && expiresIso && Date.parse(expiresIso) <= Date.parse(startIso)) {
      setFormError('Expiry date must be later than the start date.');
      return;
    }

    const payload = {
      title,
      description: form.description.trim(),
      image_url: imageUrl,
      mobile_image_url: mobileUrl || null,
      destination_url: destUrl,
      placement: form.placement,
      display_order: Math.max(0, Math.round(Number(form.display_order) || 1)),
      is_active: form.is_active,
      start_at: startIso,
      expires_at: expiresIso,
    };

    setSaving(true);
    try {
      const isEdit = Boolean(form.id);
      const resp = await fetch(isEdit ? `/api/admin/banners/${form.id}` : '/api/admin/banners', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await safeReadJsonOrNull<{ ok?: boolean; banners?: PromoBanner[]; error?: string }>(resp);
      if (!resp.ok) {
        throw new Error(json?.error || 'Could not save banner');
      }
      if (Array.isArray(json?.banners)) setBanners(json.banners);
      else await loadBanners();
      setModalOpen(false);
      notifyBannersChanged();
      onToast(isEdit ? 'Banner updated & published!' : 'New banner created!');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save banner');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (banner: PromoBanner) => {
    if (!canManage) return;
    setBusyId(banner.id);
    try {
      const resp = await fetch(`/api/admin/banners/${banner.id}/toggle`, {
        method: 'PATCH',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !banner.is_active }),
      });
      const json = await safeReadJsonOrNull<{ banners?: PromoBanner[]; error?: string }>(resp);
      if (!resp.ok) throw new Error(json?.error || 'Failed to toggle banner status');
      if (Array.isArray(json?.banners)) setBanners(json.banners);
      notifyBannersChanged();
      onToast(banner.is_active ? 'Banner deactivated' : 'Banner activated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Status update failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleReorder = async (banner: PromoBanner, delta: number) => {
    if (!canManage) return;
    const nextOrder = Math.max(0, banner.display_order + delta);
    if (nextOrder === banner.display_order) return;
    setBusyId(banner.id);
    try {
      const resp = await fetch(`/api/admin/banners/${banner.id}`, {
        method: 'PUT',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_order: nextOrder }),
      });
      const json = await safeReadJsonOrNull<{ banners?: PromoBanner[]; error?: string }>(resp);
      if (!resp.ok) throw new Error(json?.error || 'Failed to reorder banner');
      if (Array.isArray(json?.banners)) setBanners(json.banners);
      notifyBannersChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reorder failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canManage) return;
    setDeleting(true);
    try {
      const resp = await fetch(`/api/admin/banners/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const json = await safeReadJsonOrNull<{ banners?: PromoBanner[]; error?: string }>(resp);
      if (!resp.ok) throw new Error(json?.error || 'Failed to delete banner');
      if (Array.isArray(json?.banners)) setBanners(json.banners);
      setDeleteTarget(null);
      notifyBannersChanged();
      onToast('Banner deleted');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const desktopUrlValid = Boolean(form.image_url.trim()) && isSafeBannerImageUrl(form.image_url.trim());
  const mobileUrlValid = Boolean(form.mobile_image_url.trim()) && isSafeBannerImageUrl(form.mobile_image_url.trim());

  return (
    <div className="space-y-4">
      {/* Header + Add CTA */}
      <div className="wp-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-5 w-5 shrink-0 text-[var(--wp-primary)]" />
            <h2 className="text-base font-black text-[var(--wp-text)]">Banner Management</h2>
          </div>
          <p className="mt-0.5 text-xs text-[var(--wp-muted)]">
            Publish promotional sliding banners across Homepage, Sports, Live, Casino, Aviator, Jackpot &amp; Promotions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadBanners()}
            className="wp-btn-secondary inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={!canManage}
            onClick={openCreateModal}
            className="wp-btn-primary inline-flex h-10 items-center justify-center whitespace-nowrap rounded-xl px-4 text-xs disabled:opacity-50"
          >
            + ADD NEW BANNER
          </button>
        </div>
      </div>

      {!canManage && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Administrator permission is required to create, edit, or delete banners.</span>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="wp-card rounded-2xl p-4">
          <div className="text-[11px] font-medium text-[var(--wp-muted)]">Total Banners</div>
          <div className="wp-tabular mt-1 text-lg font-black text-[var(--wp-text)]">{stats.total}</div>
        </div>
        <div className="wp-card rounded-2xl p-4">
          <div className="text-[11px] font-medium text-[var(--wp-muted)]">Live Active</div>
          <div className="wp-tabular mt-1 text-lg font-black text-[var(--wp-primary)]">{stats.active}</div>
        </div>
        <div className="wp-card rounded-2xl p-4">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--wp-muted)]">
            <Eye className="h-3.5 w-3.5" /> Impressions
          </div>
          <div className="wp-tabular mt-1 text-lg font-black text-[var(--wp-text)]">
            {stats.impressions.toLocaleString()}
          </div>
        </div>
        <div className="wp-card rounded-2xl p-4">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--wp-muted)]">
            <MousePointerClick className="h-3.5 w-3.5" /> Clicks · CTR
          </div>
          <div className="wp-tabular mt-1 text-lg font-black text-[#20F59A]">
            {stats.clicks.toLocaleString()} <span className="text-xs font-bold text-[var(--wp-muted)]">({stats.ctr}%)</span>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="wp-card flex flex-col gap-2.5 rounded-2xl p-3.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--wp-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search banners by title, description, or link…"
            className="wp-input h-10 w-full rounded-xl pl-9 pr-3 text-xs"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={placementFilter}
            onChange={(e) => setPlacementFilter(e.target.value as 'all' | BannerPlacement)}
            className="wp-input h-10 rounded-xl px-3 text-xs font-bold"
            aria-label="Filter by placement"
          >
            <option value="all">All Locations</option>
            {BANNER_PLACEMENTS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | BannerScheduleStatus)}
            className="wp-input h-10 rounded-xl px-3 text-xs font-bold"
            aria-label="Filter by status"
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="scheduled">Scheduled</option>
            <option value="expired">Expired</option>
          </select>
        </div>
      </div>

      {/* Banner List */}
      {loading && banners.length === 0 ? (
        <div className="wp-card flex items-center justify-center gap-2 rounded-2xl p-10 text-xs text-[var(--wp-muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--wp-primary)]" />
          Loading banners…
        </div>
      ) : filteredBanners.length === 0 ? (
        <div className="wp-card flex flex-col items-center justify-center rounded-2xl p-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--wp-primary)]/25 bg-[var(--wp-primary)]/10 text-[var(--wp-primary)]">
            <ImageIcon className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-[var(--wp-text)]">
            {banners.length === 0 ? 'No promotional banners yet' : 'No banners match these filters'}
          </h3>
          <p className="mt-1 max-w-sm text-xs text-[var(--wp-muted)]">
            {banners.length === 0
              ? 'Click "+ ADD NEW BANNER" to publish your first responsive desktop & mobile campaign banner.'
              : 'Try clearing the search query or switching location/status filters.'}
          </p>
          {banners.length === 0 && canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="wp-btn-primary mt-4 inline-flex h-10 items-center justify-center rounded-xl px-4 text-xs"
            >
              + ADD NEW BANNER
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Desktop Table */}
          <div className="wp-card hidden overflow-hidden rounded-2xl lg:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--wp-border)] bg-[var(--wp-surface-2)]/70 text-[11px] font-semibold uppercase tracking-wide text-[var(--wp-muted)]">
                    <th className="px-4 py-3">Banner</th>
                    <th className="px-3 py-3">Location</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Order</th>
                    <th className="px-3 py-3">Stats</th>
                    <th className="px-3 py-3">Schedule</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--wp-border)]">
                  {filteredBanners.map((b) => {
                    const statusKey = getBannerScheduleStatus(b);
                    const badge = STATUS_BADGE[statusKey];
                    const ctr = b.impressions > 0 ? ((b.clicks / b.impressions) * 100).toFixed(1) : '0.0';
                    const isBusy = busyId === b.id;
                    return (
                      <tr key={b.id} className="transition hover:bg-white/[0.02]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="relative h-14 w-28 shrink-0 overflow-hidden rounded-lg border border-[var(--wp-border)] bg-[#080D0B]">
                              <img
                                src={b.image_url}
                                alt={b.title}
                                className="h-full w-full object-cover"
                                loading="lazy"
                              />
                              {b.mobile_image_url && (
                                <span
                                  title="Dedicated mobile image configured"
                                  className="absolute bottom-1 right-1 rounded bg-[#080D0B]/85 p-0.5 text-[#20F59A]"
                                >
                                  <Smartphone className="h-3 w-3" />
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 max-w-[260px]">
                              <div className="truncate font-bold text-[var(--wp-text)]">{b.title}</div>
                              {b.description && (
                                <div className="mt-0.5 line-clamp-1 text-[11px] text-[var(--wp-muted)]">
                                  {b.description}
                                </div>
                              )}
                              {b.destination_url && (
                                <div className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-[10px] text-[var(--wp-primary)]">
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                  <span className="truncate">{b.destination_url}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="inline-flex rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-2)] px-2.5 py-1 text-[11px] font-bold text-[var(--wp-text)]">
                            {PLACEMENT_LABELS[b.placement]}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <span className={`inline-flex rounded-lg px-2.5 py-1 text-[10px] font-black uppercase tracking-wide ${badge.className}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="inline-flex items-center gap-1">
                            <span className="wp-tabular min-w-[24px] text-center font-bold text-[var(--wp-text)]">
                              #{b.display_order}
                            </span>
                            <div className="flex flex-col gap-0.5">
                              <button
                                type="button"
                                disabled={!canManage || isBusy || b.display_order <= 0}
                                onClick={() => void handleReorder(b, -1)}
                                className="rounded border border-[var(--wp-border)] p-0.5 text-[var(--wp-muted)] hover:border-[var(--wp-primary)] hover:text-[var(--wp-text)] disabled:opacity-40"
                                title="Move earlier"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={!canManage || isBusy}
                                onClick={() => void handleReorder(b, 1)}
                                className="rounded border border-[var(--wp-border)] p-0.5 text-[var(--wp-muted)] hover:border-[var(--wp-primary)] hover:text-[var(--wp-text)] disabled:opacity-40"
                                title="Move later"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="wp-tabular space-y-0.5 text-[11px]">
                            <div className="text-[var(--wp-text)]">
                              <span className="text-[var(--wp-muted)]">Impr:</span>{' '}
                              <strong>{(b.impressions || 0).toLocaleString()}</strong>
                            </div>
                            <div className="text-[#20F59A]">
                              <span className="text-[var(--wp-muted)]">Clicks:</span>{' '}
                              <strong>{(b.clicks || 0).toLocaleString()}</strong>{' '}
                              <span className="text-[10px] text-[var(--wp-muted)]">({ctr}%)</span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-[11px] text-[var(--wp-muted)]">
                          <div>Start: {formatDateShort(b.start_at)}</div>
                          <div>End: {formatDateShort(b.expires_at)}</div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canManage || isBusy}
                              onClick={() => openEditModal(b)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-2)] text-[var(--wp-text)] hover:border-[var(--wp-primary)] hover:text-[var(--wp-primary)] disabled:opacity-40"
                              title="Edit banner"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!canManage || isBusy}
                              onClick={() => void handleToggle(b)}
                              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold transition disabled:opacity-40 ${
                                b.is_active
                                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                                  : 'border-[#00D982]/40 bg-[#00D982]/15 text-[#20F59A] hover:bg-[#00D982]/25'
                              }`}
                              title={b.is_active ? 'Deactivate banner' : 'Activate banner'}
                            >
                              <Power className="h-3 w-3" />
                              {b.is_active ? 'Pause' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              disabled={!canManage || isBusy}
                              onClick={() => setDeleteTarget(b)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 disabled:opacity-40"
                              title="Delete banner"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile / Tablet Responsive Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden">
            {filteredBanners.map((b) => {
              const statusKey = getBannerScheduleStatus(b);
              const badge = STATUS_BADGE[statusKey];
              const ctr = b.impressions > 0 ? ((b.clicks / b.impressions) * 100).toFixed(1) : '0.0';
              const isBusy = busyId === b.id;
              return (
                <div key={b.id} className="wp-card overflow-hidden rounded-2xl">
                  <div className="relative aspect-[16/7] w-full overflow-hidden bg-[#080D0B]">
                    <img
                      src={b.image_url}
                      alt={b.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                    <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                      <span className={`rounded-lg px-2 py-0.5 text-[10px] font-black uppercase ${badge.className}`}>
                        {badge.label}
                      </span>
                      <span className="rounded-lg border border-white/15 bg-[#080D0B]/85 px-2 py-0.5 text-[10px] font-bold text-white">
                        {PLACEMENT_LABELS[b.placement]} · #{b.display_order}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2.5 p-3.5">
                    <div>
                      <div className="font-bold text-[var(--wp-text)]">{b.title}</div>
                      {b.description && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--wp-muted)]">{b.description}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--wp-muted)]">
                      <span className="inline-flex items-center gap-1 wp-tabular">
                        <BarChart3 className="h-3 w-3 text-[var(--wp-primary)]" />
                        {(b.impressions || 0).toLocaleString()} views · {(b.clicks || 0).toLocaleString()} clicks ({ctr}%)
                      </span>
                      {b.mobile_image_url && (
                        <span className="inline-flex items-center gap-1 text-[#20F59A]">
                          <Smartphone className="h-3 w-3" /> Mobile image
                        </span>
                      )}
                    </div>
                    {(b.start_at || b.expires_at) && (
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--wp-muted)]">
                        <Calendar className="h-3 w-3" />
                        <span>{formatDateShort(b.start_at)}</span>
                        <span>→</span>
                        <span>{formatDateShort(b.expires_at)}</span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={!canManage || isBusy}
                        onClick={() => openEditModal(b)}
                        className="wp-btn-secondary inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-xl text-xs disabled:opacity-40"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        disabled={!canManage || isBusy}
                        onClick={() => void handleToggle(b)}
                        className={`inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border text-xs font-bold disabled:opacity-40 ${
                          b.is_active
                            ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                            : 'border-[#00D982]/40 bg-[#00D982]/15 text-[#20F59A]'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        {b.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        disabled={!canManage || isBusy}
                        onClick={() => setDeleteTarget(b)}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 disabled:opacity-40"
                        aria-label="Delete banner"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== CREATE / EDIT BANNER MODAL ==================== */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:items-center sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? 'Edit Banner' : 'Add New Banner'}
        >
          <form
            onSubmit={handleSave}
            className="wp-card wp-modal-enter my-auto w-full max-w-3xl overflow-hidden rounded-2xl border-[var(--wp-border)]"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[var(--wp-border)] bg-[var(--wp-surface-2)]/70 px-5 py-4">
              <div>
                <h3 className="text-base font-black text-[var(--wp-text)]">
                  {form.id ? 'Edit Promotional Banner' : 'Add New Promotional Banner'}
                </h3>
                <p className="text-[11px] text-[var(--wp-muted)]">
                  Upload PNG/JPG/WebP images (max 3 MB) or paste verified image URLs with live previews.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
              {formError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Title & Description */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-bold text-[var(--wp-text)]">
                    Banner Title <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g. Weekend Mega Odds Boost — Win up to 100%"
                    className="wp-input h-10 w-full rounded-xl px-3 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-bold text-[var(--wp-text)]">
                    Short Description <span className="font-normal text-[var(--wp-muted)]">(optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    maxLength={260}
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Brief promotional subtitle shown over the banner image"
                    className="wp-input w-full resize-none rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Desktop Banner Image URL + Upload */}
              <div className="space-y-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-[var(--wp-text)]">
                    <Monitor className="h-3.5 w-3.5 text-[var(--wp-primary)]" />
                    Desktop Banner Image <span className="text-rose-400">*</span>
                  </label>
                  <input
                    ref={desktopFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleFileUpload('desktop', e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    disabled={uploadingField !== null}
                    onClick={() => desktopFileRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--wp-primary)]/40 bg-[var(--wp-primary)]/12 px-3 text-[11px] font-bold text-[var(--wp-primary)] hover:bg-[var(--wp-primary)]/20 disabled:opacity-50"
                  >
                    {uploadingField === 'desktop' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {uploadingField === 'desktop' ? 'Uploading…' : 'Upload Desktop Image'}
                  </button>
                </div>
                <input
                  type="text"
                  value={form.image_url}
                  onChange={(e) => setForm((p) => ({ ...p, image_url: e.target.value }))}
                  placeholder="https://example.com/banner-desktop.jpg or click Upload"
                  className="wp-input h-10 w-full rounded-xl px-3 text-xs"
                />
                {form.image_url.trim() && !desktopUrlValid && (
                  <p className="text-[11px] text-rose-400">
                    Invalid image URL. Use an https://, http://, or uploaded server path.
                  </p>
                )}
              </div>

              {/* Mobile Banner Image URL + Upload (optional) */}
              <div className="space-y-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-[var(--wp-text)]">
                    <Smartphone className="h-3.5 w-3.5 text-[#20F59A]" />
                    Mobile Banner Image <span className="font-normal text-[var(--wp-muted)]">(optional)</span>
                  </label>
                  <input
                    ref={mobileFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleFileUpload('mobile', e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    disabled={uploadingField !== null}
                    onClick={() => mobileFileRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 text-[11px] font-bold text-[var(--wp-text)] hover:border-[var(--wp-primary)] disabled:opacity-50"
                  >
                    {uploadingField === 'mobile' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {uploadingField === 'mobile' ? 'Uploading…' : 'Upload Mobile Image'}
                  </button>
                </div>
                <input
                  type="text"
                  value={form.mobile_image_url}
                  onChange={(e) => setForm((p) => ({ ...p, mobile_image_url: e.target.value }))}
                  placeholder="Optional mobile-optimized image (falls back to desktop image)"
                  className="wp-input h-10 w-full rounded-xl px-3 text-xs"
                />
                {form.mobile_image_url.trim() && !mobileUrlValid && (
                  <p className="text-[11px] text-rose-400">
                    Invalid mobile image URL. Use an https://, http://, or uploaded server path.
                  </p>
                )}
              </div>

              {/* Live Desktop & Mobile Image Previews */}
              {(form.image_url.trim() || form.mobile_image_url.trim()) && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5 sm:col-span-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--wp-muted)]">
                      <Monitor className="h-3.5 w-3.5" /> Desktop Preview
                    </div>
                    <div className="relative aspect-[16/6] w-full overflow-hidden rounded-xl border border-[var(--wp-border)] bg-[#080D0B]">
                      {desktopUrlValid && !desktopPreviewErr ? (
                        <img
                          src={form.image_url.trim()}
                          alt="Desktop banner preview"
                          onError={() => setDesktopPreviewErr(true)}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-3 text-center text-[11px] text-rose-400">
                          <AlertCircle className="h-4 w-4" />
                          <span>{desktopPreviewErr ? 'Image failed to load — check URL' : 'Enter a valid desktop URL'}</span>
                        </div>
                      )}
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#080D0B]/90 via-[#080D0B]/45 to-transparent p-3 flex flex-col justify-end">
                        <span className="truncate text-xs font-black text-white">
                          {form.title || 'Banner Title Preview'}
                        </span>
                        {form.description && (
                          <span className="truncate text-[10px] text-[#CBD5E1]">{form.description}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--wp-muted)]">
                      <Smartphone className="h-3.5 w-3.5" /> Mobile Preview
                    </div>
                    <div className="relative mx-auto aspect-[16/9] w-full max-w-[240px] overflow-hidden rounded-xl border border-[var(--wp-border)] bg-[#080D0B]">
                      {(form.mobile_image_url.trim() ? mobileUrlValid && !mobilePreviewErr : desktopUrlValid && !desktopPreviewErr) ? (
                        <img
                          src={form.mobile_image_url.trim() || form.image_url.trim()}
                          alt="Mobile banner preview"
                          onError={() => {
                            if (form.mobile_image_url.trim()) setMobilePreviewErr(true);
                          }}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-[10px] text-rose-400">
                          <AlertCircle className="h-3.5 w-3.5" />
                          <span>{mobilePreviewErr ? 'Mobile image invalid' : 'No preview'}</span>
                        </div>
                      )}
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080D0B]/85 via-transparent to-transparent p-2 flex flex-col justify-end">
                        <span className="truncate text-[10px] font-black text-white">
                          {form.title || 'Mobile Preview'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Destination URL */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[var(--wp-text)]">
                  Destination URL <span className="font-normal text-[var(--wp-muted)]">(optional click target)</span>
                </label>
                <input
                  type="text"
                  value={form.destination_url}
                  onChange={(e) => setForm((p) => ({ ...p, destination_url: e.target.value }))}
                  placeholder="e.g. aviator, jackpot, casino, wallet?tab=deposit, or https://..."
                  className="wp-input h-10 w-full rounded-xl px-3 text-xs"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {QUICK_DESTINATIONS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, destination_url: preset.value }))}
                      className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-2)] px-2 py-1 text-[10px] font-bold text-[var(--wp-muted)] hover:border-[var(--wp-primary)] hover:text-[var(--wp-primary)]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Placement, Display Order, Active Status */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[var(--wp-text)]">Display Location</label>
                  <select
                    value={form.placement}
                    onChange={(e) => setForm((p) => ({ ...p, placement: e.target.value as BannerPlacement }))}
                    className="wp-input h-10 w-full rounded-xl px-3 text-xs font-bold"
                  >
                    {BANNER_PLACEMENTS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[var(--wp-text)]">Display Order</label>
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={form.display_order}
                    onChange={(e) => setForm((p) => ({ ...p, display_order: e.target.value }))}
                    className="wp-input wp-tabular h-10 w-full rounded-xl px-3 text-xs font-bold"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, is_active: !p.is_active }))}
                    className={`flex h-10 w-full items-center justify-between rounded-xl border px-3 text-xs font-bold transition ${
                      form.is_active
                        ? 'border-[#00D982]/45 bg-[#00D982]/15 text-[#20F59A]'
                        : 'border-[var(--wp-border)] bg-[var(--wp-surface-2)] text-[var(--wp-muted)]'
                    }`}
                  >
                    <span>Status: {form.is_active ? 'Active' : 'Inactive'}</span>
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        form.is_active ? 'bg-[#20F59A]' : 'bg-white/25'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Start & Expiry Dates */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[var(--wp-text)]">
                    Start Date <span className="font-normal text-[var(--wp-muted)]">(optional)</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={form.start_at}
                    onChange={(e) => setForm((p) => ({ ...p, start_at: e.target.value }))}
                    className="wp-input h-10 w-full rounded-xl px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-[var(--wp-text)]">
                    Expiry Date <span className="font-normal text-[var(--wp-muted)]">(optional)</span>
                  </label>
                  <input
                    type="datetime-local"
                    value={form.expires_at}
                    onChange={(e) => setForm((p) => ({ ...p, expires_at: e.target.value }))}
                    className="wp-input h-10 w-full rounded-xl px-3 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--wp-border)] bg-[var(--wp-surface-2)]/70 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="wp-btn-secondary h-10 rounded-xl px-4 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploadingField !== null}
                className="wp-btn-primary inline-flex h-10 items-center gap-1.5 rounded-xl px-5 text-xs disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {form.id ? 'Save Changes' : 'Publish Banner'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== DELETE CONFIRMATION MODAL ==================== */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Delete Banner Confirmation"
        >
          <div className="wp-card wp-modal-enter w-full max-w-sm space-y-4 rounded-2xl p-5">
            <div className="space-y-1">
              <h3 className="text-base font-black text-[var(--wp-text)]">Delete Banner?</h3>
              <p className="text-xs text-[var(--wp-muted)]">
                This will permanently remove <strong className="text-[var(--wp-text)]">{deleteTarget.title}</strong> from{' '}
                {PLACEMENT_LABELS[deleteTarget.placement]} and delete any uploaded image exclusively used by it.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="wp-btn-secondary h-9 rounded-xl px-4 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#EF4444] px-4 text-xs font-black text-white hover:bg-red-500 disabled:opacity-50"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Delete Banner
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
