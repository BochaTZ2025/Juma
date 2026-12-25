import { describe, expect, it } from 'vitest';
import { CountryHelper } from '../businessLogic';
import { Lang, type PromoBanner } from '../types';
import {
  getBannerScheduleStatus,
  isSafeBannerDestinationUrl,
  isSafeBannerImageUrl,
  normalizeInternalRoute,
} from '../../utils/bannerUrls';

const makeBanner = (overrides: Partial<PromoBanner> = {}): PromoBanner => ({
  id: 'bnr-test1',
  title: 'Test Promo',
  description: 'Save big',
  image_url: '/assets/img_hero_stadium.jpg',
  mobile_image_url: null,
  destination_url: 'aviator',
  placement: 'homepage',
  display_order: 1,
  is_active: true,
  start_at: null,
  expires_at: null,
  impressions: 0,
  clicks: 0,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('Banner URL & Security Validation', () => {
  it('accepts safe image URLs and rejects unsafe schemes or traversal', () => {
    expect(isSafeBannerImageUrl('https://cdn.example.com/banner.webp')).toBe(true);
    expect(isSafeBannerImageUrl('http://example.com/banner.jpg')).toBe(true);
    expect(isSafeBannerImageUrl('/assets/img_hero_stadium.jpg')).toBe(true);
    expect(isSafeBannerImageUrl('/api/banners/uploads/bnr-1234abcd5678ef90.png')).toBe(true);

    expect(isSafeBannerImageUrl('')).toBe(false);
    expect(isSafeBannerImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeBannerImageUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isSafeBannerImageUrl('//evil.com/banner.jpg')).toBe(false);
    expect(isSafeBannerImageUrl('/api/banners/uploads/../../etc/passwd')).toBe(false);
  });

  it('accepts valid internal and external destination URLs and blocks unsafe schemes', () => {
    expect(isSafeBannerDestinationUrl('')).toBe(true);
    expect(isSafeBannerDestinationUrl('aviator')).toBe(true);
    expect(isSafeBannerDestinationUrl('/jackpot')).toBe(true);
    expect(isSafeBannerDestinationUrl('wallet?tab=deposit')).toBe(true);
    expect(isSafeBannerDestinationUrl('https://winpari.example/promo')).toBe(true);

    expect(isSafeBannerDestinationUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeBannerDestinationUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeBannerDestinationUrl('//evil.com/phish')).toBe(false);
    expect(isSafeBannerDestinationUrl('../secret')).toBe(false);
  });

  it('normalizes internal routes cleanly', () => {
    expect(normalizeInternalRoute('/aviator')).toBe('aviator');
    expect(normalizeInternalRoute('/')).toBe('home');
    expect(normalizeInternalRoute('wallet?tab=deposit')).toBe('wallet?tab=deposit');
  });

  it('computes banner schedule statuses accurately', () => {
    const now = Date.parse('2026-06-15T12:00:00.000Z');
    expect(getBannerScheduleStatus(makeBanner({ is_active: true }), now)).toBe('active');
    expect(getBannerScheduleStatus(makeBanner({ is_active: false }), now)).toBe('inactive');
    expect(
      getBannerScheduleStatus(makeBanner({ start_at: '2026-06-16T00:00:00.000Z' }), now)
    ).toBe('scheduled');
    expect(
      getBannerScheduleStatus(makeBanner({ expires_at: '2026-06-15T12:00:00.000Z' }), now)
    ).toBe('expired');
    expect(
      getBannerScheduleStatus(
        makeBanner({
          start_at: '2026-06-10T00:00:00.000Z',
          expires_at: '2026-06-20T00:00:00.000Z',
        }),
        now
      )
    ).toBe('active');
  });
});

describe('CountryHelper.trustedBadge', () => {
  it('shows Trusted Global when user is logged out and registered country when logged in', () => {
    expect(CountryHelper.trustedBadge(null, Lang.EN)).toBe('🌍 Trusted Global');
    expect(CountryHelper.trustedBadge(undefined, Lang.EN)).toBe('🌍 Trusted Global');
    expect(CountryHelper.trustedBadge('', Lang.EN)).toBe('🌍 Trusted Global');
    expect(CountryHelper.trustedBadge(null, Lang.SW)).toBe('🌍 Inaaminika Duniani');

    expect(CountryHelper.trustedBadge('TZ', Lang.EN)).toContain('Trusted in Tanzania');
    expect(CountryHelper.trustedBadge('KE', Lang.EN)).toContain('Trusted in Kenya');
    expect(CountryHelper.trustedBadge('TZ', Lang.SW)).toContain('Inaaminika Tanzania');
  });
});
