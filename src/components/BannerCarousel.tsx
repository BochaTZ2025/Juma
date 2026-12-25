import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { CountryHelper } from '../domain/businessLogic';
import type { BannerPlacement, PromoBanner } from '../domain/types';
import { useApp } from '../state/AppContext';
import {
  isExternalHttpUrl,
  isSafeBannerDestinationUrl,
  isSafeBannerImageUrl,
  normalizeInternalRoute,
} from '../utils/bannerUrls';
import { safeReadJsonOrNull } from '../utils/safeFetch';

interface BannerCarouselProps {
  placement: BannerPlacement;
  variant?: 'hero' | 'compact';
  autoSlideMs?: number;
  className?: string;
  fallback?: React.ReactNode;
  showTrustBadge?: boolean;
}

const trackedImpressionsInTab = new Set<string>();

function trackBannerEvent(bannerId: string, event: 'impression' | 'click') {
  try {
    void fetch(`/api/banners/${encodeURIComponent(bannerId)}/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignore tracking failures
  }
}

export const BannerCarousel: React.FC<BannerCarouselProps> = ({
  placement,
  variant = 'compact',
  autoSlideMs = 5000,
  className = '',
  fallback = null,
  showTrustBadge = true,
}) => {
  const { lang, session, navigate } = useApp();
  const [banners, setBanners] = useState<PromoBanner[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [failedIds, setFailedIds] = useState<Set<string>>(() => new Set());
  const [failedMobileIds, setFailedMobileIds] = useState<Set<string>>(() => new Set());
  const [paused, setPaused] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const fetchedOnceRef = useRef(false);

  const trustBadge = CountryHelper.trustedBadge(session?.country || null, lang);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const resp = await fetch(`/api/banners?placement=${encodeURIComponent(placement)}`, {
          cache: 'no-store',
        });
        if (!resp.ok) {
          if (!cancelled) setLoaded(true);
          return;
        }
        const json = await safeReadJsonOrNull<{ ok?: boolean; banners?: PromoBanner[] }>(resp);
        if (!cancelled && Array.isArray(json?.banners)) {
          setBanners(json.banners);
          setFailedIds(new Set());
          setFailedMobileIds(new Set());
          setActiveIdx(0);
        }
      } catch {
        // fail gracefully without placeholders
      } finally {
        if (!cancelled) {
          fetchedOnceRef.current = true;
          setLoaded(true);
        }
      }
    };

    void load();

    const onUpdated = () => {
      void load();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    window.addEventListener('winpari:banners-updated', onUpdated);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.removeEventListener('winpari:banners-updated', onUpdated);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [placement]);

  const validBanners = useMemo(
    () =>
      banners.filter((b) => {
        if (failedIds.has(b.id)) return false;
        const useMobile =
          isMobile && b.mobile_image_url && !failedMobileIds.has(b.id);
        const primary = useMobile ? b.mobile_image_url : b.image_url;
        return isSafeBannerImageUrl(primary);
      }),
    [banners, failedIds, failedMobileIds, isMobile]
  );

  const safeIdx = validBanners.length > 0 ? activeIdx % validBanners.length : 0;
  const activeBanner = validBanners[safeIdx] ?? null;

  useEffect(() => {
    if (validBanners.length <= 1 || paused || autoSlideMs <= 0) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setActiveIdx((i) => (i + 1) % validBanners.length);
    }, autoSlideMs);
    return () => window.clearTimeout(timer);
  }, [validBanners.length, paused, autoSlideMs, activeIdx]);

  useEffect(() => {
    if (!activeBanner) return;
    if (trackedImpressionsInTab.has(activeBanner.id)) return;
    trackedImpressionsInTab.add(activeBanner.id);
    trackBannerEvent(activeBanner.id, 'impression');
  }, [activeBanner]);

  const handleBannerClick = (banner: PromoBanner) => {
    trackBannerEvent(banner.id, 'click');
    const dest = (banner.destination_url || '').trim();
    if (!dest || !isSafeBannerDestinationUrl(dest)) return;
    if (isExternalHttpUrl(dest)) {
      const a = document.createElement('a');
      a.href = dest;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      return;
    }
    navigate(normalizeInternalRoute(dest));
  };

  if (!loaded && !fetchedOnceRef.current) {
    return fallback ? <>{fallback}</> : null;
  }

  if (validBanners.length === 0 || !activeBanner) {
    return fallback ? <>{fallback}</> : null;
  }

  const usingMobileImage =
    Boolean(isMobile && activeBanner.mobile_image_url && !failedMobileIds.has(activeBanner.id) && isSafeBannerImageUrl(activeBanner.mobile_image_url));
  const imageSrc = usingMobileImage ? activeBanner.mobile_image_url! : activeBanner.image_url;
  const isClickable = Boolean(activeBanner.destination_url?.trim()) && isSafeBannerDestinationUrl(activeBanner.destination_url);
  const isExternal = isClickable && isExternalHttpUrl(activeBanner.destination_url);

  const heightClasses =
    variant === 'hero'
      ? 'aspect-[16/9] sm:aspect-auto sm:h-56 lg:h-64'
      : 'aspect-[16/7] sm:aspect-[21/6] max-h-48';

  return (
    <div
      className={`group relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#080D0B] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.85)] ${heightClasses} ${className}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        role={isClickable ? 'button' : undefined}
        tabIndex={isClickable ? 0 : undefined}
        onClick={isClickable ? () => handleBannerClick(activeBanner) : undefined}
        onKeyDown={
          isClickable
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleBannerClick(activeBanner);
                }
              }
            : undefined
        }
        className={`relative h-full w-full ${isClickable ? 'cursor-pointer' : ''}`}
      >
        <picture className="block h-full w-full">
          {usingMobileImage && activeBanner.mobile_image_url && (
            <source media="(max-width: 639px)" srcSet={activeBanner.mobile_image_url} />
          )}
          <img
            key={`${activeBanner.id}-${imageSrc}`}
            src={imageSrc}
            alt={activeBanner.title}
            onError={() => {
              if (usingMobileImage) {
                setFailedMobileIds((prev) => {
                  const next = new Set(prev);
                  next.add(activeBanner.id);
                  return next;
                });
              } else {
                setFailedIds((prev) => {
                  const next = new Set(prev);
                  next.add(activeBanner.id);
                  return next;
                });
              }
            }}
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]"
          />
        </picture>

        <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-gradient-to-r from-[#080D0B]/92 via-[#080D0B]/55 to-[#00D982]/10 p-4 sm:p-6">
          {showTrustBadge && (
            <div className="mb-1.5 inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#00D982]/35 bg-[#00D982]/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-[#20F59A] sm:text-[11px]">
              <span>{trustBadge}</span>
            </div>
          )}
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0 max-w-xl">
              <h2
                className={`text-balance font-black leading-tight tracking-tight text-white drop-shadow ${
                  variant === 'hero' ? 'text-lg sm:text-2xl lg:text-[26px]' : 'text-sm sm:text-lg'
                }`}
              >
                {activeBanner.title}
              </h2>
              {activeBanner.description && (
                <p className="mt-1 line-clamp-2 text-[11px] font-medium text-[#CBD5E1] sm:text-xs">
                  {activeBanner.description}
                </p>
              )}
            </div>
            {isClickable && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#00D982]/45 bg-[#00D982] px-3 py-1.5 text-[11px] font-black text-[#04120B] shadow sm:px-3.5 sm:py-2 sm:text-xs">
                {isExternal ? 'Open' : 'Explore'}
                {isExternal && <ExternalLink className="h-3 w-3" />}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Manual Prev / Next Arrows */}
      {validBanners.length > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveIdx((i) => (i - 1 + validBanners.length) % validBanners.length);
            }}
            aria-label="Previous banner"
            className="absolute left-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#080D0B]/70 text-white backdrop-blur-sm transition hover:border-[#00D982]/60 hover:text-[#20F59A] sm:opacity-0 sm:group-hover:opacity-100"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveIdx((i) => (i + 1) % validBanners.length);
            }}
            aria-label="Next banner"
            className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#080D0B]/70 text-white backdrop-blur-sm transition hover:border-[#00D982]/60 hover:text-[#20F59A] sm:opacity-0 sm:group-hover:opacity-100"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          {/* Dot Indicators */}
          <div className="absolute bottom-3 right-3.5 flex gap-1.5">
            {validBanners.map((b, idx) => (
              <button
                key={b.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveIdx(idx);
                }}
                aria-label={`View banner ${idx + 1}: ${b.title}`}
                className={`h-1.5 rounded-full transition-all ${
                  idx === safeIdx ? 'w-5 bg-[#00D982]' : 'w-1.5 bg-white/40 hover:bg-white/70'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};
