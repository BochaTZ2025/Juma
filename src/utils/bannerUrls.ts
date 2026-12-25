import type { PromoBanner } from '../domain/types';

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const INTERNAL_ROUTE_RE = /^[a-zA-Z0-9/_-]+(\?[a-zA-Z0-9_=&.%+-]*)?(#[a-zA-Z0-9_-]*)?$/;

export function isSafeBannerImageUrl(raw: string | null | undefined): boolean {
  const val = (raw ?? '').trim();
  if (!val || CONTROL_CHARS_RE.test(val)) return false;
  if (val.startsWith('/')) {
    if (val.startsWith('//')) return false;
    if (val.includes('..')) return false;
    return true;
  }
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeBannerDestinationUrl(raw: string | null | undefined): boolean {
  const val = (raw ?? '').trim();
  if (!val) return true;
  if (CONTROL_CHARS_RE.test(val)) return false;
  if (val.startsWith('/')) {
    if (val.startsWith('//')) return false;
    if (val.includes('..')) return false;
    return true;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(val)) {
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }
  return INTERNAL_ROUTE_RE.test(val);
}

export function isExternalHttpUrl(raw: string | null | undefined): boolean {
  const val = (raw ?? '').trim();
  if (!val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeInternalRoute(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    const stripped = trimmed.replace(/^\/+/, '');
    return stripped || 'home';
  }
  return trimmed;
}

export type BannerScheduleStatus = 'active' | 'inactive' | 'scheduled' | 'expired';

export function getBannerScheduleStatus(banner: PromoBanner, nowMs: number = Date.now()): BannerScheduleStatus {
  if (!banner.is_active) return 'inactive';
  if (banner.start_at) {
    const startMs = Date.parse(banner.start_at);
    if (Number.isFinite(startMs) && startMs > nowMs) return 'scheduled';
  }
  if (banner.expires_at) {
    const endMs = Date.parse(banner.expires_at);
    if (Number.isFinite(endMs) && endMs <= nowMs) return 'expired';
  }
  return 'active';
}

export function isoToDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function datetimeLocalToIso(local: string): string | null {
  const val = local.trim();
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}
