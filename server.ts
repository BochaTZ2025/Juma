import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { CrashRoomServer } from './server/crashRoom.ts';
import { registerAgentDepositRoutes } from './server/agentDepositRoutes.ts';
import { registerCashoutAndWalletRoutes } from './server/cashoutAndWalletRoutes.ts';
import { registerCasinoRoutes } from './server/casinoRoutes.ts';
import { registerWithdrawalRoutes } from './server/withdrawalRoutes.ts';
import {
  CountryHelper,
  CurrencyConverter,
  DEFAULT_PAYOUT_CONFIG,
  PaymentRouting,
  PayoutCalculator,
  SUPPORTED_CURRENCIES,
  SystemBetCalculator,
  TicketCodeHelper,
  TwoUpHelper,
  evaluateMatchLeg,
  getCountryByCode,
  getCountryByCurrency,
  matchesSameFixture,
  teamMatchKeyFromLabel,
} from './src/domain/businessLogic.ts';
import { DEFAULT_COUNTRY_LIMITS } from './src/data/seeder.ts';
import {
  BetMode,
  ADMIN_STAFF_ROLES,
  type BannerPlacement,
  type BetLeg,
  type BetRow,
  type BonusCampaign,
  type MatchRow,
  type PromoBanner,
  type Selection,
  type StaffRole,
  type TronDepositSubmission,
  BANNER_PLACEMENTS,
} from './src/domain/types.ts';
import {
  isSafeBannerDestinationUrl,
  isSafeBannerImageUrl,
} from './src/utils/bannerUrls.ts';
import {
  createDefaultQuickFilterStripConfig,
  normalizeStoredQuickFilterStrip,
  sanitizeQuickFilterStripInput,
} from './src/domain/quickFilterStrip.ts';
import {
  computeAdminInsights,
  createOtpForPhone,
  hashPinServer,
  issueSessionToken,
  loadServerState,
  maskIp,
  saveServerState,
  verifyOtpForPhone,
  verifyPinServer,
  verifySessionToken,
  type AdminAuditLogEntry,
  type AdminJackpotPoolConfig,
  type PaymentFailureCode,
  type ServerPersistState,
} from './server/store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadEnvWithPlaceholderOverride() {
  try {
    const envPath = path.resolve(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      const current = process.env[k]?.trim() || '';
      if (!current || current.endsWith('_PLACEHOLDER')) {
        process.env[k] = v;
      }
    }
  } catch {
    // .env optional
  }
}

loadEnvWithPlaceholderOverride();

function cleanEnvKey(name: string): string {
  const val = process.env[name]?.trim() || '';
  return val.endsWith('_PLACEHOLDER') ? '' : val;
}

const PORT = Number(
  process.env.APP_PORT || (process.env.NODE_ENV === 'production' ? process.env.PORT : undefined) || 3000
);
const HOST = '0.0.0.0';

interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const cache = new Map<string, CacheEntry>();

function getCached(key: string): unknown | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.data;
}

function setCached(key: string, data: unknown, ttlMs: number) {
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

interface FeedTelemetryRow {
  id: 'moviodds' | 'fanline' | 'apifootball' | 'sportsapipro' | 'pinnodds' | 'sharpapi' | 'espn' | 'sportscore';
  name: string;
  configured: boolean;
  status: 'ok' | 'degraded' | 'unconfigured' | 'idle';
  httpStatus: number | string | null;
  lastFetchedAt: string | null;
  latencyMs: number | null;
  itemCount: number;
  error: string | null;
  rawSample: unknown;
  cacheKey: string;
  ttlSec: number;
}

const feedTelemetry: Record<FeedTelemetryRow['id'], FeedTelemetryRow> = {
  pinnodds: {
    id: 'pinnodds',
    name: 'PinnOdds (Pinnacle Live & Prematch)',
    configured: Boolean(cleanEnvKey('PINNODDS_API_KEY')),
    status: cleanEnvKey('PINNODDS_API_KEY') ? 'idle' : 'unconfigured',
    httpStatus: null,
    lastFetchedAt: null,
    latencyMs: null,
    itemCount: 0,
    error: null,
    rawSample: null,
    cacheKey: 'pinnodds_bundle',
    ttlSec: 360,
  },
  sharpapi: {
    id: 'sharpapi',
    name: 'SharpAPI Multi-Book Live & Prematch',
    configured: Boolean(cleanEnvKey('SHARPAPI_API_KEY')),
    status: cleanEnvKey('SHARPAPI_API_KEY') ? 'idle' : 'unconfigured',
    httpStatus: null,
    lastFetchedAt: null,
    latencyMs: null,
    itemCount: 0,
    error: null,
    rawSample: null,
    cacheKey: 'sharpapi_bundle',
    ttlSec: 60,
  },
  moviodds: {
    id: 'moviodds',
    name: 'MoviOdds Live & Prematch',
    configured: Boolean(cleanEnvKey('MOVIODDS_API_KEY')),
    status: cleanEnvKey('MOVIODDS_API_KEY') ? 'idle' : 'unconfigured',
    httpStatus: null,
    lastFetchedAt: null,
    latencyMs: null,
    itemCount: 0,
    error: null,
    rawSample: null,
    cacheKey: 'moviodds_payloads',
    ttlSec: 20,
  },
  fanline: {
    id: 'fanline',
    name: 'FanLineWire Odds',
    configured: true,
    status: 'idle',
    httpStatus: null,
    lastFetchedAt: null,
    latencyMs: null,
    itemCount: 0,
    error: null,
    rawSample: null,
    cacheKey: 'fanline_payloads',
    ttlSec: 20,
  },
  apifootball: {
    id: 'apifootball',
    name: 'API-Football v3',
    configured: Boolean(cleanEnvKey('API_FOOTBALL_KEY')),
    status: cleanEnvKey('API_FOOTBALL_KEY') ? 'idle' : 'unconfigured',
    httpStatus: null,
    lastFetchedAt: null,
    latencyMs: null,
    itemCount: 0,
    error: null,
    rawSample: null,
    cacheKey: 'apifootball_live',
    ttlSec: 90,
  },
  sportsapipro: {
    id: 'sportsapipro',
    name: 'SportsAPI Pro (V2+V4)',
    configured: Boolean(cleanEnvKey('SPORTSAPIPRO_API_KEY') || cleanEnvKey('SPORTSAPI_KEY')),
    status: cleanEnvKey('SPORTSAPIPRO_API_KEY') || cleanEnvKey('SPORTSAPI_KEY') ? 'idle' : 'unconfigured',
    httpStatus: null,
    lastFetchedAt: null,
    latencyMs: null,
    itemCount: 0,
    error: null,
    rawSample: null,
    cacheKey: 'sportsapipro_bundle',
    ttlSec: 300,
  },
  espn: {
    id: 'espn',
    name: 'ESPN Scoreboard Multi-Sport',
    configured: true,
    status: 'idle',
    httpStatus: null,
    lastFetchedAt: null,
    latencyMs: null,
    itemCount: 0,
    error: null,
    rawSample: null,
    cacheKey: 'sportsbook_bundle',
    ttlSec: 20,
  },
  sportscore: {
    id: 'sportscore',
    name: 'SportScore Live Widget',
    configured: true,
    status: 'idle',
    httpStatus: null,
    lastFetchedAt: null,
    latencyMs: null,
    itemCount: 0,
    error: null,
    rawSample: null,
    cacheKey: 'sportsbook_bundle',
    ttlSec: 20,
  },
};

function updateFeedTelemetry(
  id: FeedTelemetryRow['id'],
  patch: Partial<FeedTelemetryRow>
) {
  feedTelemetry[id] = {
    ...feedTelemetry[id],
    ...patch,
    lastFetchedAt: patch.lastFetchedAt ?? new Date().toISOString(),
  };
}

type UpstreamError = Error & { httpStatus?: number | string; rawBody?: unknown };

async function fetchJsonWithTimeout(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = 8500
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate, br',
        'User-Agent': 'WinPari/1.0',
        ...headers,
      },
      signal: controller.signal,
    });
    const raw = await res.text();
    let parsed: unknown = null;
    if (raw && !raw.trimStart().startsWith('<')) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }
    if (!res.ok) {
      const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      const detail = obj
        ? String(obj.message || obj.error || obj.detail || '')
        : raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      const err = new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`) as UpstreamError;
      err.httpStatus = res.status;
      err.rawBody = parsed ?? raw.slice(0, 300);
      throw err;
    }
    if (parsed === null) {
      const err = new Error(`HTTP ${res.status}: non-JSON response`) as UpstreamError;
      err.httpStatus = res.status;
      err.rawBody = raw.slice(0, 300);
      throw err;
    }
    return parsed;
  } catch (err) {
    if (err instanceof Error && (err as UpstreamError).httpStatus == null) {
      (err as UpstreamError).httpStatus = err.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERR';
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function summarizeSettledErrors(results: PromiseSettledResult<unknown>[]): string | null {
  const msgs = results
    .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    .map((r) => (r.reason instanceof Error ? r.reason.message : String(r.reason)))
    .filter(Boolean);
  if (msgs.length === 0) return null;
  return Array.from(new Set(msgs)).slice(0, 2).join(' | ');
}

function extractSettledHttpStatus(results: PromiseSettledResult<unknown>[], fallbackOk = false): number | string | null {
  if (fallbackOk || results.some((r) => r.status === 'fulfilled' && r.value != null)) {
    return 200;
  }
  for (const r of results) {
    if (r.status === 'rejected' && r.reason && typeof r.reason === 'object') {
      const st = (r.reason as UpstreamError).httpStatus;
      if (st != null) return st;
    }
  }
  return null;
}

function extractSettledErrorSample(results: PromiseSettledResult<unknown>[]): unknown {
  for (const r of results) {
    if (r.status === 'rejected' && r.reason && typeof r.reason === 'object') {
      const rb = (r.reason as UpstreamError).rawBody;
      if (rb != null) return rb;
      if (r.reason instanceof Error) return { error: r.reason.message };
    }
  }
  return null;
}

function extractApiErrorsField(val: unknown): string | null {
  if (!val || typeof val !== 'object') return null;
  const errors = (val as Record<string, unknown>).errors;
  if (!errors) return null;
  if (Array.isArray(errors) && errors.length > 0) {
    return errors.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).slice(0, 2).join('; ');
  }
  if (typeof errors === 'object') {
    const entries = Object.entries(errors as Record<string, unknown>).filter(([, v]) => Boolean(v));
    if (entries.length > 0) {
      return entries.map(([k, v]) => `${k}: ${String(v)}`).slice(0, 2).join('; ');
    }
  }
  return null;
}

const MAJOR_LEAGUE_HINTS = [
  'premier league',
  'champions league',
  'europa league',
  'conference league',
  'laliga',
  'la liga',
  'serie a',
  'bundesliga',
  'ligue 1',
  'eredivisie',
  'primeira liga',
  'championship',
  'nbc',
  'tanzania',
  'uganda',
  'kenya',
  'caf',
  'nba',
  'euroleague',
  'mls',
  'brasileirao',
  'saudi',
  'atp',
  'wta',
  'nhl',
];

function scoreMoviMatch(m: Record<string, unknown>): number {
  let score = 0;
  if (m.in_play) score += 1000;
  const lg = String(m.league || '').toLowerCase();
  if (MAJOR_LEAGUE_HINTS.some((h) => lg.includes(h))) score += 500;
  const quotes = Array.isArray(m.quotes) ? m.quotes.length : 0;
  score += Math.min(quotes, 30);
  const ko = Date.parse(String(m.kickoff_utc || ''));
  if (!Number.isNaN(ko)) {
    const diffHours = (ko - Date.now()) / 3_600_000;
    if (diffHours >= -3 && diffHours <= 24) score += 200;
    else if (diffHours > 24 && diffHours <= 72) score += 80;
  }
  return score;
}

function compactMoviPayload(payload: unknown, maxMatches = 260): unknown {
  if (!payload || typeof payload !== 'object') return payload;
  const obj = payload as Record<string, unknown>;
  const list = obj.matches as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(list)) return payload;

  const valid = list.filter((m) => Array.isArray(m.quotes) && m.quotes.length > 0);
  valid.sort((a, b) => scoreMoviMatch(b) - scoreMoviMatch(a));

  return {
    generated_at: obj.generated_at,
    match_count: valid.length,
    matches: valid.slice(0, maxMatches),
  };
}

async function fetchMoviOddsPayloads(): Promise<{ payloads: unknown[]; configured: boolean }> {
  const apiKey = cleanEnvKey('MOVIODDS_API_KEY');
  if (!apiKey) {
    updateFeedTelemetry('moviodds', { configured: false, status: 'unconfigured', itemCount: 0, error: null });
    return { payloads: [], configured: false };
  }

  const cached = getCached('moviodds_payloads') as { payloads: unknown[]; configured: boolean } | null;
  if (cached) return cached;

  const cooldownUntil = getCached('moviodds_429_cooldown') as number | null;
  const staleCached = getCached('moviodds_payloads_stale') as { payloads: unknown[]; configured: boolean } | null;
  if (cooldownUntil && Date.now() < cooldownUntil) {
    if (staleCached) return staleCached;
    return { payloads: [], configured: true };
  }

  const t0 = Date.now();
  const headers = { 'X-API-Key': apiKey };
  // Extended groups include 1X2 (40/1777), goals (421/981), DC (10115), BTTS (10561), Draw No Bet / Corners / Cards / Half-Time
  const urls = [
    'https://moviodds.com/odds?sport=all&in_play=1',
    'https://moviodds.com/odds?sport=soccer&groups=40,1777,421,981,10115,10561,10114,47,65',
    'https://moviodds.com/odds?sport=basketball',
    'https://moviodds.com/odds?sport=tennis',
  ];

  const settled = await Promise.allSettled(urls.map((u) => fetchJsonWithTimeout(u, headers, 10000)));
  const payloads = settled
    .filter((r): r is PromiseFulfilledResult<unknown> => r.status === 'fulfilled')
    .map((r, idx) => compactMoviPayload(r.value, idx === 0 ? 220 : 220));
  const totalItems = payloads.reduce((sum: number, p) => {
    const m = (p as { matches?: unknown[] } | null)?.matches;
    return sum + (Array.isArray(m) ? m.length : 0);
  }, 0);
  const moviErr =
    payloads.length > 0
      ? null
      : summarizeSettledErrors(settled) || 'All MoviOdds endpoints failed';

  const moviHttpStatus = extractSettledHttpStatus(settled, payloads.length > 0);
  const firstMoviPayload = payloads[0] as { matches?: Array<Record<string, unknown>> } | undefined;
  const moviLiveSample =
    firstMoviPayload?.matches?.find((m) => m.in_play || m.is_live) ??
    firstMoviPayload?.matches?.[0] ??
    extractSettledErrorSample(settled);

  if (moviErr && moviErr.includes('HTTP 429')) {
    setCached('moviodds_429_cooldown', Date.now() + 900_000, 900_000);
  }

  updateFeedTelemetry('moviodds', {
    configured: true,
    status: payloads.length > 0 ? 'ok' : staleCached ? 'ok' : 'degraded',
    httpStatus: payloads.length > 0 ? 200 : moviHttpStatus ?? 429,
    latencyMs: Date.now() - t0,
    itemCount: payloads.length > 0 ? totalItems : (staleCached ? feedTelemetry.moviodds.itemCount : 0),
    error: moviErr,
    rawSample: moviLiveSample ?? null,
  });

  if (payloads.length > 0) {
    const out = { payloads, configured: true };
    setCached('moviodds_payloads', out, 60_000);
    setCached('moviodds_payloads_stale', out, 3_600_000);
    return out;
  }
  if (staleCached) return staleCached;
  return { payloads: [], configured: true };
}

async function fetchFanlinePayloads(): Promise<{ payloads: unknown[]; configured: boolean }> {
  const apiKey = cleanEnvKey('FANLINEWIRE_API_KEY');
  const cached = getCached('fanline_payloads') as { payloads: unknown[]; configured: boolean } | null;
  if (cached) return cached;

  const t0 = Date.now();
  const requests: Array<Promise<unknown>> = [
    fetchJsonWithTimeout('https://fanlinewire.com/odds.json', {}, 8000),
  ];

  if (apiKey) {
    requests.push(
      fetchJsonWithTimeout(
        'https://api.fanlinewire.com/v1/nj/markets?category=moneyline,spread,total&period=game',
        { 'x-api-key': apiKey },
        8500
      ),
      fetchJsonWithTimeout('https://api.fanlinewire.com/v1/board.json', { 'x-api-key': apiKey }, 8500)
    );
  }

  const settled = await Promise.allSettled(requests);
  const payloads = settled
    .filter((r): r is PromiseFulfilledResult<unknown> => r.status === 'fulfilled' && r.value != null)
    .map((r) => r.value);

  const flHttpStatus = extractSettledHttpStatus(settled, payloads.length > 0);
  let flSample: unknown = null;
  for (const p of payloads) {
    if (!p || typeof p !== 'object') continue;
    const obj = p as Record<string, unknown>;
    const list = (Array.isArray(obj.fixtures) ? obj.fixtures : Array.isArray(obj.markets) ? obj.markets : []) as Array<
      Record<string, unknown>
    >;
    const liveItem = list.find((x) => x.inplay) ?? list[0];
    if (liveItem) {
      flSample = liveItem;
      break;
    }
  }

  updateFeedTelemetry('fanline', {
    configured: true,
    status: payloads.length > 0 ? 'ok' : 'degraded',
    httpStatus: payloads.length > 0 ? 200 : flHttpStatus,
    latencyMs: Date.now() - t0,
    itemCount: payloads.length,
    error: payloads.length > 0 ? null : summarizeSettledErrors(settled) || 'FanLineWire returned empty',
    rawSample: flSample ?? extractSettledErrorSample(settled),
  });

  const out = { payloads, configured: Boolean(apiKey) };
  if (payloads.length > 0) {
    setCached('fanline_payloads', out, 20_000);
  }
  return out;
}

const API_FOOTBALL_BASE = 'https://v3.football.api-sports.io';
const API_FOOTBALL_TARGET_MARKETS = [
  'match winner',
  'fulltime result',
  'full time result',
  '3way result',
  '3-way result',
  '1x2',
  'home/away',
  'winner',
  'goals over/under',
  'both teams score',
  'double chance',
  'draw no bet',
];
const API_FOOTBALL_TARGET_MARKET_IDS = new Set(['1', '59', '5', '8', '12']);

function compactApiFootballFixture(item: Record<string, unknown>) {
  const fixture = (item.fixture as Record<string, unknown>) || {};
  const league = (item.league as Record<string, unknown>) || {};
  const teams = (item.teams as Record<string, unknown>) || {};
  const goals = (item.goals as Record<string, unknown>) || {};
  const home = (teams.home as Record<string, unknown>) || {};
  const away = (teams.away as Record<string, unknown>) || {};
  const status = (fixture.status as Record<string, unknown>) || {};

  return {
    fixture: {
      id: fixture.id,
      date: fixture.date,
      timestamp: fixture.timestamp,
      status: {
        short: status.short,
        long: status.long,
        elapsed: status.elapsed,
      },
    },
    league: {
      id: league.id,
      name: league.name,
      country: league.country,
      logo: league.logo,
      flag: league.flag,
    },
    teams: {
      home: { id: home.id, name: home.name, logo: home.logo },
      away: { id: away.id, name: away.name, logo: away.logo },
    },
    goals: {
      home: goals.home,
      away: goals.away,
    },
  };
}

function scoreApiFootballFixture(item: ReturnType<typeof compactApiFootballFixture>): number {
  let score = 0;
  const st = String(item.fixture.status.short || '').toUpperCase();
  if (['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(st)) score += 1000;
  const lg = `${String(item.league.name || '')} ${String(item.league.country || '')}`.toLowerCase();
  if (MAJOR_LEAGUE_HINTS.some((h) => lg.includes(h))) score += 500;
  const ko = Date.parse(String(item.fixture.date || ''));
  if (!Number.isNaN(ko)) {
    const diffHours = (ko - Date.now()) / 3_600_000;
    if (diffHours >= -3 && diffHours <= 12) score += 200;
    else if (diffHours > 12 && diffHours <= 36) score += 80;
  }
  return score;
}

function compactApiFootballLiveOdds(item: Record<string, unknown>) {
  const fixture = (item.fixture as Record<string, unknown>) || {};
  const status = (item.status as Record<string, unknown>) || {};
  const teams = (item.teams as Record<string, unknown>) || null;
  const rawOdds = Array.isArray(item.odds) ? (item.odds as Array<Record<string, unknown>>) : [];
  const filteredOdds = rawOdds
    .filter(
      (m) =>
        API_FOOTBALL_TARGET_MARKET_IDS.has(String(m.id ?? '')) ||
        API_FOOTBALL_TARGET_MARKETS.some((t) => String(m.name || '').toLowerCase().includes(t))
    )
    .slice(0, 8)
    .map((m) => ({
      id: m.id,
      name: m.name,
      values: Array.isArray(m.values) ? (m.values as Array<Record<string, unknown>>).slice(0, 12) : [],
    }));
  return {
    fixtureId: Number(fixture.id || 0),
    stopped: Boolean(status.stopped),
    blocked: Boolean(status.blocked),
    teams: teams
      ? {
          home: (teams.home as Record<string, unknown> | undefined)?.name,
          away: (teams.away as Record<string, unknown> | undefined)?.name,
        }
      : undefined,
    odds: filteredOdds,
  };
}

function compactApiFootballPrematchOdds(item: Record<string, unknown>) {
  const fixture = (item.fixture as Record<string, unknown>) || {};
  const bookmakers = Array.isArray(item.bookmakers) ? (item.bookmakers as Array<Record<string, unknown>>) : [];
  const preferred =
    bookmakers.find((b) => String(b.name || '').toLowerCase().includes('bet365')) ||
    bookmakers.find((b) => Array.isArray(b.bets) && b.bets.length > 0) ||
    bookmakers[0];
  const rawBets = Array.isArray(preferred?.bets) ? (preferred.bets as Array<Record<string, unknown>>) : [];
  const bets = rawBets
    .filter(
      (m) =>
        API_FOOTBALL_TARGET_MARKET_IDS.has(String(m.id ?? '')) ||
        API_FOOTBALL_TARGET_MARKETS.some((t) => String(m.name || '').toLowerCase().includes(t))
    )
    .slice(0, 8)
    .map((m) => ({
      id: m.id,
      name: m.name,
      values: Array.isArray(m.values) ? (m.values as Array<Record<string, unknown>>).slice(0, 12) : [],
    }));
  return {
    fixtureId: Number(fixture.id || 0),
    bookmaker: String(preferred?.name || ''),
    bets,
  };
}

async function fetchApiFootballBundle(): Promise<{
  configured: boolean;
  liveFixtures: unknown[];
  todayFixtures: unknown[];
  liveOdds: unknown[];
  todayOdds: unknown[];
}> {
  const apiKey = cleanEnvKey('API_FOOTBALL_KEY');
  if (!apiKey) {
    updateFeedTelemetry('apifootball', {
      configured: false,
      status: 'unconfigured',
      httpStatus: null,
      itemCount: 0,
      error: null,
      rawSample: null,
    });
    return { configured: false, liveFixtures: [], todayFixtures: [], liveOdds: [], todayOdds: [] };
  }

  const t0 = Date.now();
  const headers = { 'x-apisports-key': apiKey };
  const todayIso = new Date().toISOString().slice(0, 10);

  let liveError: string | null = null;
  let liveHttpStatus: number | string | null = null;
  let liveRawSample: unknown = null;
  let liveSnap = getCached('apifootball_live') as {
    liveFixtures: unknown[];
    liveOdds: unknown[];
    rawSample?: unknown;
  } | null;
  if (!liveSnap) {
    const [liveFixRes, liveOddsRes] = await Promise.allSettled([
      fetchJsonWithTimeout(`${API_FOOTBALL_BASE}/fixtures?live=all`, headers, 9000),
      fetchJsonWithTimeout(`${API_FOOTBALL_BASE}/odds/live`, headers, 9000),
    ]);
    liveError =
      summarizeSettledErrors([liveFixRes, liveOddsRes]) ||
      (liveFixRes.status === 'fulfilled' ? extractApiErrorsField(liveFixRes.value) : null) ||
      (liveOddsRes.status === 'fulfilled' ? extractApiErrorsField(liveOddsRes.value) : null);

    liveHttpStatus = extractSettledHttpStatus([liveFixRes, liveOddsRes]);
    if (liveError && /suspend|access|denied|forbidden/i.test(liveError)) {
      liveHttpStatus = 403;
    }

    const fixRaw =
      liveFixRes.status === 'fulfilled' && liveFixRes.value && typeof liveFixRes.value === 'object'
        ? ((liveFixRes.value as Record<string, unknown>).response as Array<Record<string, unknown>>) || []
        : [];
    const oddsRaw =
      liveOddsRes.status === 'fulfilled' && liveOddsRes.value && typeof liveOddsRes.value === 'object'
        ? ((liveOddsRes.value as Record<string, unknown>).response as Array<Record<string, unknown>>) || []
        : [];

    const compactedLiveFix = fixRaw
      .map(compactApiFootballFixture)
      .sort((a, b) => scoreApiFootballFixture(b) - scoreApiFootballFixture(a))
      .slice(0, 140);
    const compactedLiveOdds = oddsRaw.map(compactApiFootballLiveOdds).filter((x) => x.fixtureId > 0 && x.odds.length > 0);
    liveRawSample =
      compactedLiveOdds[0] ??
      compactedLiveFix[0] ??
      (liveFixRes.status === 'fulfilled' ? liveFixRes.value : extractSettledErrorSample([liveFixRes, liveOddsRes]));

    liveSnap = { liveFixtures: compactedLiveFix, liveOdds: compactedLiveOdds, rawSample: liveRawSample };
    if (compactedLiveFix.length > 0 || compactedLiveOdds.length > 0) {
      setCached('apifootball_live', liveSnap, 90_000);
    }
  } else {
    liveRawSample = liveSnap.rawSample ?? liveSnap.liveOdds[0] ?? liveSnap.liveFixtures[0] ?? null;
  }

  let dailyError: string | null = null;
  let dailySnap = getCached(`apifootball_daily_${todayIso}`) as {
    todayFixtures: unknown[];
    todayOdds: unknown[];
  } | null;
  if (!dailySnap) {
    const [todayFixRes, todayOddsRes] = await Promise.allSettled([
      fetchJsonWithTimeout(`${API_FOOTBALL_BASE}/fixtures?date=${todayIso}`, headers, 9500),
      fetchJsonWithTimeout(`${API_FOOTBALL_BASE}/odds?date=${todayIso}`, headers, 9500),
    ]);
    dailyError =
      summarizeSettledErrors([todayFixRes, todayOddsRes]) ||
      (todayFixRes.status === 'fulfilled' ? extractApiErrorsField(todayFixRes.value) : null) ||
      (todayOddsRes.status === 'fulfilled' ? extractApiErrorsField(todayOddsRes.value) : null);

    const fixRaw =
      todayFixRes.status === 'fulfilled' && todayFixRes.value && typeof todayFixRes.value === 'object'
        ? ((todayFixRes.value as Record<string, unknown>).response as Array<Record<string, unknown>>) || []
        : [];
    const oddsRaw =
      todayOddsRes.status === 'fulfilled' && todayOddsRes.value && typeof todayOddsRes.value === 'object'
        ? ((todayOddsRes.value as Record<string, unknown>).response as Array<Record<string, unknown>>) || []
        : [];

    const compactedTodayFix = fixRaw
      .map(compactApiFootballFixture)
      .sort((a, b) => scoreApiFootballFixture(b) - scoreApiFootballFixture(a))
      .slice(0, 160);
    const compactedTodayOdds = oddsRaw
      .map(compactApiFootballPrematchOdds)
      .filter((x) => x.fixtureId > 0 && x.bets.length > 0);

    dailySnap = { todayFixtures: compactedTodayFix, todayOdds: compactedTodayOdds };
    if (compactedTodayFix.length > 0 || compactedTodayOdds.length > 0) {
      setCached(`apifootball_daily_${todayIso}`, dailySnap, 1_800_000);
    }
  }

  const totalItems = liveSnap.liveFixtures.length + dailySnap.todayFixtures.length;
  const effectiveErr = totalItems > 0 ? null : liveError || dailyError || 'No fixtures returned';
  updateFeedTelemetry('apifootball', {
    configured: true,
    status: totalItems > 0 ? 'ok' : 'degraded',
    httpStatus: totalItems > 0 ? 200 : liveHttpStatus ?? (/suspend|access|denied/i.test(String(effectiveErr)) ? 403 : 200),
    latencyMs: Date.now() - t0,
    itemCount: totalItems,
    error: effectiveErr,
    rawSample: liveRawSample ?? (effectiveErr ? { error: effectiveErr } : null),
  });

  return {
    configured: true,
    liveFixtures: liveSnap.liveFixtures,
    todayFixtures: dailySnap.todayFixtures,
    liveOdds: liveSnap.liveOdds,
    todayOdds: dailySnap.todayOdds,
  };
}

const SPORTSAPIPRO_BASE = 'https://api.sportsapipro.com';

function getSportsApiProKey(): string {
  return cleanEnvKey('SPORTSAPIPRO_API_KEY') || cleanEnvKey('SPORTSAPI_KEY');
}

function toSportsApiProSlug(sportSlug: string): string {
  const s = sportSlug.trim().toLowerCase();
  if (s === 'hockey') return 'ice-hockey';
  if (s === 'american_football') return 'american-football';
  if (s === 'efootball') return 'esports';
  return s || 'football';
}

async function fetchSportsApiProBundle(): Promise<{
  configured: boolean;
  leagues: unknown[];
  v4Matches: unknown[];
  v4OddsMax: Record<string, unknown>;
  v2Feeds: Record<string, unknown[]>;
}> {
  const apiKey = getSportsApiProKey();
  if (!apiKey) {
    updateFeedTelemetry('sportsapipro', { configured: false, status: 'unconfigured', itemCount: 0, error: null });
    return { configured: false, leagues: [], v4Matches: [], v4OddsMax: {}, v2Feeds: {} };
  }

  const cached = getCached('sportsapipro_bundle') as {
    configured: boolean;
    leagues: unknown[];
    v4Matches: unknown[];
    v4OddsMax: Record<string, unknown>;
    v2Feeds: Record<string, unknown[]>;
  } | null;
  if (cached) return cached;

  const sapCooldown = getCached('sportsapipro_429_cooldown') as number | null;
  const sapStale = getCached('sportsapipro_bundle_stale') as {
    configured: boolean;
    leagues: unknown[];
    v4Matches: unknown[];
    v4OddsMax: Record<string, unknown>;
    v2Feeds: Record<string, unknown[]>;
  } | null;
  if (sapCooldown && Date.now() < sapCooldown) {
    if (sapStale) return sapStale;
    return { configured: true, leagues: [], v4Matches: [], v4OddsMax: {}, v2Feeds: {} };
  }

  const t0 = Date.now();
  const headers = { 'x-api-key': apiKey };

  // Cache V4 leagues directory (10 min per docs)
  let leagues = getCached('sportsapipro_v4_leagues') as unknown[] | null;
  if (!leagues) {
    try {
      const lData = (await fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v4/football/leagues`, headers, 8500)) as {
        leagues?: unknown[];
      };
      leagues = Array.isArray(lData?.leagues) ? lData.leagues : [];
      if (leagues.length > 0) {
        setCached('sportsapipro_v4_leagues', leagues, 600_000);
      }
    } catch {
      leagues = [];
    }
  }

  // Fetch V4 discovery matches + best odds + V2 multi-sport live/today schedules
  const [
    v4MatchesP1,
    v4MatchesP2,
    v4OddsP1,
    v4OddsInplay,
    v2FootballLive,
    v2FootballToday,
    v2BasketballLive,
    v2BasketballToday,
    v2TennisLive,
    v2TennisToday,
    v2HockeyLive,
    v2CricketLive,
    v2VolleyballLive,
    v2AmericanFootballLive,
    v2BaseballLive,
  ] = await Promise.allSettled([
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v4/football/matches?status=all&page=1&perPage=150`, headers, 8500),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v4/football/matches?status=all&page=2&perPage=150`, headers, 8500),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v4/football/odds/max?status=all&page=1&perPage=150&geoCode=GB`, headers, 8500),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v4/football/odds/max?status=inplay&page=1&perPage=150&geoCode=GB`, headers, 8500),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/football/live/all`, headers, 8500),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/football/today`, headers, 8500),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/basketball/live`, headers, 8000),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/basketball/today`, headers, 8000),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/tennis/live`, headers, 8000),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/tennis/today`, headers, 8000),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/ice-hockey/live`, headers, 8000),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/cricket/live`, headers, 8000),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/volleyball/live`, headers, 8000),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/american-football/live`, headers, 8000),
    fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/baseball/live`, headers, 8000),
  ]);

  const extractV4Matches = (res: PromiseSettledResult<unknown>): unknown[] => {
    if (res.status !== 'fulfilled' || !res.value || typeof res.value !== 'object') return [];
    const m = (res.value as { matches?: unknown[] }).matches;
    return Array.isArray(m) ? m : [];
  };

  const extractV4Odds = (res: PromiseSettledResult<unknown>): Record<string, unknown> => {
    if (res.status !== 'fulfilled' || !res.value || typeof res.value !== 'object') return {};
    const o = (res.value as { odds?: Record<string, unknown> }).odds;
    return o && typeof o === 'object' ? o : {};
  };

  const extractV2Events = (res: PromiseSettledResult<unknown>, maxItems = 120): unknown[] => {
    if (res.status !== 'fulfilled' || !res.value || typeof res.value !== 'object') return [];
    const v = res.value as { events?: unknown[]; data?: { events?: unknown[] } };
    const list = Array.isArray(v.events) ? v.events : Array.isArray(v.data?.events) ? v.data.events : [];
    return list.slice(0, maxItems);
  };

  const v4Matches = [...extractV4Matches(v4MatchesP1), ...extractV4Matches(v4MatchesP2)];
  const v4OddsMax = {
    ...extractV4Odds(v4OddsP1),
    ...extractV4Odds(v4OddsInplay),
  };

  const v2Feeds: Record<string, unknown[]> = {
    footballLive: extractV2Events(v2FootballLive, 120),
    footballToday: extractV2Events(v2FootballToday, 120),
    basketballLive: extractV2Events(v2BasketballLive, 80),
    basketballToday: extractV2Events(v2BasketballToday, 80),
    tennisLive: extractV2Events(v2TennisLive, 80),
    tennisToday: extractV2Events(v2TennisToday, 80),
    hockeyLive: extractV2Events(v2HockeyLive, 60),
    cricketLive: extractV2Events(v2CricketLive, 40),
    volleyballLive: extractV2Events(v2VolleyballLive, 40),
    americanFootballLive: extractV2Events(v2AmericanFootballLive, 40),
    baseballLive: extractV2Events(v2BaseballLive, 40),
  };

  const v2Count = Object.values(v2Feeds).reduce((s, arr) => s + arr.length, 0);
  const totalCount = v4Matches.length + v2Count;
  const sapErr =
    totalCount > 0
      ? null
      : summarizeSettledErrors([
          v4MatchesP1,
          v4MatchesP2,
          v4OddsP1,
          v4OddsInplay,
          v2FootballLive,
          v2FootballToday,
          v2BasketballLive,
          v2TennisLive,
        ]) || 'SportsAPI Pro returned 0 events';

  const sapResults = [
    v4MatchesP1,
    v4MatchesP2,
    v4OddsP1,
    v4OddsInplay,
    v2FootballLive,
    v2FootballToday,
    v2BasketballLive,
    v2TennisLive,
  ];
  const sapHttpStatus = extractSettledHttpStatus(sapResults, totalCount > 0);
  const firstV4OddsEntry = Object.entries(v4OddsMax)[0];
  const sapSample =
    v4Matches.find((m) => Boolean((m as Record<string, unknown>)?.inplay)) ??
    v2Feeds.footballLive[0] ??
    (firstV4OddsEntry ? { matchId: firstV4OddsEntry[0], odds: firstV4OddsEntry[1] } : null) ??
    v4Matches[0] ??
    extractSettledErrorSample(sapResults);

  if (sapErr && sapErr.includes('HTTP 429')) {
    setCached('sportsapipro_429_cooldown', Date.now() + 900_000, 900_000);
  }

  updateFeedTelemetry('sportsapipro', {
    configured: true,
    status: totalCount > 0 ? 'ok' : sapStale ? 'ok' : 'degraded',
    httpStatus: totalCount > 0 ? 200 : sapHttpStatus ?? (sapErr?.includes('429') ? 429 : null),
    latencyMs: Date.now() - t0,
    itemCount: totalCount > 0 ? totalCount : (sapStale ? feedTelemetry.sportsapipro.itemCount : 0),
    error: sapErr,
    rawSample: sapSample ?? (sapErr ? { error: sapErr } : null),
  });

  if (totalCount > 0) {
    const bundle = {
      configured: true,
      leagues,
      v4Matches,
      v4OddsMax,
      v2Feeds,
    };
    setCached('sportsapipro_bundle', bundle, 300_000);
    setCached('sportsapipro_bundle_stale', bundle, 3_600_000);
    return bundle;
  }
  if (sapStale) return sapStale;
  return {
    configured: true,
    leagues,
    v4Matches,
    v4OddsMax,
    v2Feeds,
  };
}

const PINNODDS_BASE = 'https://pinnodds.com';
const PINNODDS_LIVE_SPORTS = [1, 2, 3, 4, 11];
const PINNODDS_PREMATCH_SPORTS = [1, 2, 3, 4, 5, 8, 11, 14, 15];

function pickBalancedPinnOddsLines<T extends Record<string, unknown>>(
  rawMap: unknown,
  priceKeyA: string,
  priceKeyB: string,
  preferredTargetPoint?: number,
  maxLines = 3
): Record<string, T> | undefined {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return undefined;
  const entries = Object.entries(rawMap as Record<string, T>).filter(([, v]) => {
    if (!v || typeof v !== 'object') return false;
    const a = Number(v[priceKeyA]);
    const b = Number(v[priceKeyB]);
    return Number.isFinite(a) && a > 1.0 && Number.isFinite(b) && b > 1.0;
  });
  if (entries.length === 0) return undefined;

  entries.sort(([, a], [, b]) => {
    const score = (line: T) => {
      const pa = Number(line[priceKeyA]);
      const pb = Number(line[priceKeyB]);
      const diff = Math.abs(pa - pb);
      if (preferredTargetPoint != null && line.points != null) {
        const ptDiff = Math.abs(Number(line.points) - preferredTargetPoint);
        return ptDiff * 0.4 + diff;
      }
      return diff;
    };
    return score(a) - score(b);
  });

  const out: Record<string, T> = {};
  for (const [k, v] of entries.slice(0, maxLines)) {
    out[k] = v;
  }
  return out;
}

function compactPinnOddsEvent(ev: Record<string, unknown>, isPrematch: boolean): Record<string, unknown> | null {
  const home = String(ev.home || '').trim();
  const away = String(ev.away || '').trim();
  if (!ev.event_id || !home || !away || away.toLowerCase() === 'field') return null;

  const startsStr = String(ev.starts || ev.start_ts || '');
  const koMs = Date.parse(startsStr);
  if (isPrematch && !Number.isNaN(koMs)) {
    const now = Date.now();
    if (koMs < now - 10 * 60_000 || koMs > now + 72 * 3_600_000) return null;
  }

  const rawPeriods = (ev.periods as Record<string, Record<string, unknown>>) || {};
  const compactPeriods: Record<string, unknown> = {};
  for (const pKey of ['num_0', 'num_1']) {
    const p = rawPeriods[pKey];
    if (!p || typeof p !== 'object') continue;
    const ml = p.money_line as Record<string, unknown> | null | undefined;
    const hasMl = Boolean(ml && Number(ml.home) > 1 && Number(ml.away) > 1);
    const spreads = pickBalancedPinnOddsLines(p.spreads, 'home', 'away', undefined, pKey === 'num_0' ? 3 : 1);
    const totals = pickBalancedPinnOddsLines(
      p.totals,
      'over',
      'under',
      Number(ev.sport_id) === 1 && pKey === 'num_0' ? 2.5 : undefined,
      pKey === 'num_0' ? 3 : 1
    );
    const teamTotal = p.team_total && typeof p.team_total === 'object' ? p.team_total : undefined;
    if (!hasMl && !spreads && !totals && !teamTotal) continue;
    compactPeriods[pKey] = {
      number: p.number ?? (pKey === 'num_0' ? 0 : 1),
      status: p.status ?? 'open',
      money_line: hasMl ? ml : null,
      ...(spreads ? { spreads } : {}),
      ...(totals ? { totals } : {}),
      ...(teamTotal ? { team_total: teamTotal } : {}),
      ...(p.meta ? { meta: p.meta } : {}),
    };
  }

  const rawSpecials = Array.isArray(ev.specials) ? (ev.specials as Array<Record<string, unknown>>) : [];
  const compactSpecials: Array<Record<string, unknown>> = [];
  for (const sp of rawSpecials) {
    if (!sp || typeof sp !== 'object' || !sp.special) continue;
    const sm = sp.special_markets as Record<string, Array<Record<string, unknown>>> | undefined;
    const periodArr = sm?.num_0 ?? sm?.num_1;
    if (!Array.isArray(periodArr) || periodArr.length === 0) continue;
    compactSpecials.push({
      event_id: sp.event_id,
      special: sp.special,
      special_category: sp.special_category,
      special_markets: {
        ...(sm?.num_0 ? { num_0: sm.num_0.slice(0, 6) } : {}),
        ...(sm?.num_1 ? { num_1: sm.num_1.slice(0, 4) } : {}),
      },
    });
    if (compactSpecials.length >= 16) break;
  }

  if (Object.keys(compactPeriods).length === 0 && compactSpecials.length === 0) return null;

  return {
    event_id: ev.event_id,
    sport_id: ev.sport_id,
    sport_name: ev.sport_name,
    league_id: ev.league_id,
    league_name: ev.league_name,
    starts: startsStr,
    home,
    away,
    event_type: ev.event_type || (isPrematch ? 'prematch' : 'live'),
    live_status_id: ev.live_status_id ?? null,
    is_have_odds: true,
    periods: compactPeriods,
    ...(ev.state ? { state: ev.state } : {}),
    ...(compactSpecials.length > 0 ? { specials: compactSpecials } : {}),
  };
}

function scorePinnOddsEvent(ev: Record<string, unknown>): number {
  let score = 0;
  if (ev.event_type === 'live') score += 1000;
  const lg = String(ev.league_name || '').toLowerCase();
  if (MAJOR_LEAGUE_HINTS.some((h) => lg.includes(h))) score += 500;
  if (Array.isArray(ev.specials)) score += Math.min(ev.specials.length * 10, 120);
  const ko = Date.parse(String(ev.starts || ''));
  if (!Number.isNaN(ko)) {
    const diffH = (ko - Date.now()) / 3_600_000;
    if (diffH >= -2 && diffH <= 18) score += 200;
    else if (diffH > 18 && diffH <= 48) score += 80;
  }
  return score;
}

async function fetchPinnOddsBundle(): Promise<{
  configured: boolean;
  liveEvents: unknown[];
  prematchEvents: unknown[];
}> {
  const apiKey = cleanEnvKey('PINNODDS_API_KEY');
  if (!apiKey) {
    updateFeedTelemetry('pinnodds', { configured: false, status: 'unconfigured', itemCount: 0, error: null });
    return { configured: false, liveEvents: [], prematchEvents: [] };
  }

  const cachedLive = getCached('pinnodds_live_cache') as unknown[] | null;
  const cachedPrematch = getCached('pinnodds_prematch_cache') as unknown[] | null;
  if (cachedLive && cachedPrematch) {
    return { configured: true, liveEvents: cachedLive, prematchEvents: cachedPrematch };
  }

  const staleBundle = getCached('pinnodds_bundle_stale') as {
    configured: boolean;
    liveEvents: unknown[];
    prematchEvents: unknown[];
  } | null;
  const cooldownUntil = getCached('pinnodds_429_cooldown') as number | null;
  if (cooldownUntil && Date.now() < cooldownUntil) {
    if (staleBundle) return staleBundle;
    return { configured: true, liveEvents: cachedLive ?? [], prematchEvents: cachedPrematch ?? [] };
  }

  const t0 = Date.now();
  const headers = { 'x-api-key': apiKey };
  const resultsList: PromiseSettledResult<unknown>[] = [];

  let liveEvents = cachedLive ?? [];
  let hitRateLimit = false;

  if (!cachedLive) {
    const liveSettled = await Promise.allSettled(
      PINNODDS_LIVE_SPORTS.map((sid) =>
        fetchJsonWithTimeout(
          `${PINNODDS_BASE}/kit/v1/markets?sport_id=${sid}&event_type=live&include_specials=nested`,
          headers,
          9500
        )
      )
    );
    resultsList.push(...liveSettled);
    const out: Array<Record<string, unknown>> = [];
    for (const r of liveSettled) {
      if (r.status === 'rejected') {
        const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
        if (msg.includes('429') || msg.includes('rate_limited')) hitRateLimit = true;
        continue;
      }
      const obj = r.value as { sport_name?: string; events?: Array<Record<string, unknown>> } | null;
      if (!obj || !Array.isArray(obj.events)) continue;
      for (const ev of obj.events) {
        const compacted = compactPinnOddsEvent({ ...ev, sport_name: obj.sport_name }, false);
        if (compacted) out.push(compacted);
      }
    }
    if (out.length > 0 || !hitRateLimit) {
      out.sort((a, b) => scorePinnOddsEvent(b) - scorePinnOddsEvent(a));
      liveEvents = out.slice(0, 240);
      setCached('pinnodds_live_cache', liveEvents, 360_000); // 6 min TTL to preserve trial quota cleanly
    }
  }

  let prematchEvents = cachedPrematch ?? [];
  if (!cachedPrematch && !hitRateLimit) {
    const preSettled = await Promise.allSettled(
      PINNODDS_PREMATCH_SPORTS.map((sid) =>
        fetchJsonWithTimeout(
          `${PINNODDS_BASE}/kit/v1/markets?sport_id=${sid}&event_type=prematch&include_specials=nested`,
          headers,
          10500
        )
      )
    );
    resultsList.push(...preSettled);
    const out: Array<Record<string, unknown>> = [];
    for (const r of preSettled) {
      if (r.status === 'rejected') {
        const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
        if (msg.includes('429') || msg.includes('rate_limited')) hitRateLimit = true;
        continue;
      }
      const obj = r.value as { sport_id?: number; sport_name?: string; events?: Array<Record<string, unknown>> } | null;
      if (!obj || !Array.isArray(obj.events)) continue;
      const sid = Number(obj.sport_id || 0);
      const sportBatch: Array<Record<string, unknown>> = [];
      for (const ev of obj.events) {
        const compacted = compactPinnOddsEvent({ ...ev, sport_name: obj.sport_name }, true);
        if (compacted) sportBatch.push(compacted);
      }
      sportBatch.sort((a, b) => scorePinnOddsEvent(b) - scorePinnOddsEvent(a));
      out.push(...sportBatch.slice(0, sid === 1 ? 140 : 50));
    }
    if (out.length > 0 || !hitRateLimit) {
      prematchEvents = out;
      setCached('pinnodds_prematch_cache', prematchEvents, 3_600_000); // 60 min TTL for prematch fixtures
    }
  }

  if (hitRateLimit) {
    const errSample = extractSettledErrorSample(resultsList) as { retry_after_ms?: unknown } | null;
    const retryAfter = Number(errSample?.retry_after_ms);
    const cooldownMs =
      Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(Math.max(retryAfter + 5_000, 60_000), 900_000)
        : 900_000;
    setCached('pinnodds_429_cooldown', Date.now() + cooldownMs, cooldownMs);
  }

  const totalCount = liveEvents.length + prematchEvents.length;
  const pinnErr =
    totalCount > 0
      ? null
      : hitRateLimit
        ? 'HTTP 429: PinnOdds rate limit reached (cooldown 15m)'
        : summarizeSettledErrors(resultsList) || (staleBundle ? null : 'PinnOdds returned 0 events');

  const httpStatus = extractSettledHttpStatus(resultsList, totalCount > 0);
  const sample = liveEvents[0] ?? prematchEvents[0] ?? extractSettledErrorSample(resultsList);

  if (totalCount > 0) {
    const bundle = { configured: true, liveEvents, prematchEvents };
    setCached('pinnodds_bundle_stale', bundle, 21_600_000); // 6h stale fallback
    updateFeedTelemetry('pinnodds', {
      configured: true,
      status: 'ok',
      httpStatus: 200,
      latencyMs: Date.now() - t0,
      itemCount: totalCount,
      error: pinnErr,
      rawSample: sample,
    });
    return bundle;
  }

  if (staleBundle) {
    updateFeedTelemetry('pinnodds', {
      configured: true,
      status: 'ok',
      httpStatus: hitRateLimit ? 429 : (httpStatus ?? 200),
      latencyMs: Date.now() - t0,
      itemCount: staleBundle.liveEvents.length + staleBundle.prematchEvents.length,
      error: pinnErr,
      rawSample: staleBundle.liveEvents[0] ?? staleBundle.prematchEvents[0] ?? sample,
    });
    return staleBundle;
  }

  updateFeedTelemetry('pinnodds', {
    configured: true,
    status: 'degraded',
    httpStatus: hitRateLimit ? 429 : httpStatus,
    latencyMs: Date.now() - t0,
    itemCount: 0,
    error: pinnErr,
    rawSample: sample ?? (pinnErr ? { error: pinnErr } : null),
  });
  return { configured: true, liveEvents: [], prematchEvents: [] };
}

const SHARPAPI_BASE = 'https://api.sharpapi.io/api/v1';

interface SharpApiBundle {
  configured: boolean;
  odds: unknown[];
}

async function fetchSharpApiQuery(
  apiKey: string,
  queryPath: string,
  timeoutMs = 8500
): Promise<{ status: number; data: unknown[]; error: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${SHARPAPI_BASE}${queryPath}`, {
      headers: {
        'X-API-Key': apiKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      if (parsed && typeof parsed === 'object') {
        const p = parsed as { error?: unknown; message?: unknown };
        if (typeof p.error === 'string' && p.error.trim()) {
          msg = p.error.trim();
        } else if (p.error && typeof p.error === 'object') {
          const nested = p.error as { message?: unknown; code?: unknown; detail?: unknown };
          const parts = [nested.code, nested.message || nested.detail]
            .filter((v) => typeof v === 'string' && v.trim())
            .map((v) => String(v).trim());
          msg = parts.length > 0 ? parts.join(': ') : JSON.stringify(p.error);
        } else if (typeof p.message === 'string' && p.message.trim()) {
          msg = p.message.trim();
        }
      }
      return { status: res.status, data: [], error: msg };
    }
    const items =
      parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown }).data)
        ? ((parsed as { data: unknown[] }).data)
        : Array.isArray(parsed)
          ? parsed
          : [];
    return { status: res.status, data: items, error: null };
  } catch (err) {
    return {
      status: 0,
      data: [],
      error: err instanceof Error ? err.message : 'Network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSharpApiBundle(): Promise<SharpApiBundle> {
  const apiKey = cleanEnvKey('SHARPAPI_API_KEY');
  if (!apiKey) {
    updateFeedTelemetry('sharpapi', {
      configured: false,
      status: 'unconfigured',
      itemCount: 0,
      error: null,
    });
    return { configured: false, odds: [] };
  }

  const cached = getCached('sharpapi_bundle') as SharpApiBundle | null;
  if (cached) return cached;

  const cooldownUntil = getCached('sharpapi_429_cooldown') as number | null;
  const staleBundle = getCached('sharpapi_bundle_stale') as SharpApiBundle | null;
  if (cooldownUntil && Date.now() < cooldownUntil) {
    return staleBundle ?? { configured: true, odds: [] };
  }

  const t0 = Date.now();
  // Sequential, consolidated queries avoid bursting SharpAPI's per-second rate limit (HTTP 429)
  const queries = [
    '/odds?is_live=true&limit=100',
    '/odds?sport=soccer&market=moneyline&limit=120',
    '/odds?sport=basketball&market=moneyline&limit=80',
    '/odds?sport=tennis&market=moneyline&limit=60',
    '/odds?sport=hockey&market=moneyline&limit=40',
  ];

  const seen = new Set<string>();
  const odds: unknown[] = [];
  let hitRateLimit = false;
  let lastHttpStatus: number | null = null;
  let lastErr: string | null = null;

  for (let i = 0; i < queries.length; i++) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const r = await fetchSharpApiQuery(apiKey, queries[i]);
    if (r.status > 0) lastHttpStatus = r.status;
    if (r.status === 429) {
      hitRateLimit = true;
      if (r.error && !lastErr) lastErr = r.error;
      break;
    }
    if (r.error && !lastErr) lastErr = r.error;
    for (const item of r.data) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (obj.is_active === false) continue;
      const dec = Number(obj.odds_decimal);
      if (!Number.isFinite(dec) || dec <= 1.01) continue;
      const id = String(obj.id || `${obj.event_id}:${obj.sportsbook}:${obj.market_type}:${obj.selection_type}`);
      if (seen.has(id)) continue;
      seen.add(id);
      odds.push(obj);
    }
  }

  if (hitRateLimit) {
    setCached('sharpapi_429_cooldown', Date.now() + 90_000, 90_000);
  }

  if (odds.length > 0) {
    const bundle: SharpApiBundle = { configured: true, odds };
    setCached('sharpapi_bundle', bundle, 120_000);
    setCached('sharpapi_bundle_stale', bundle, 3_600_000);
    updateFeedTelemetry('sharpapi', {
      configured: true,
      status: 'ok',
      httpStatus: 200,
      latencyMs: Date.now() - t0,
      itemCount: odds.length,
      error: hitRateLimit ? 'Rate limited (partial results)' : null,
      rawSample: odds[0] ?? null,
    });
    return bundle;
  }

  if (staleBundle) {
    updateFeedTelemetry('sharpapi', {
      configured: true,
      status: 'ok',
      httpStatus: hitRateLimit ? 429 : (lastHttpStatus ?? 200),
      latencyMs: Date.now() - t0,
      itemCount: staleBundle.odds.length,
      error: lastErr,
      rawSample: staleBundle.odds[0] ?? null,
    });
    return staleBundle;
  }

  updateFeedTelemetry('sharpapi', {
    configured: true,
    status: 'degraded',
    httpStatus: hitRateLimit ? 429 : lastHttpStatus,
    latencyMs: Date.now() - t0,
    itemCount: 0,
    error: lastErr || 'No active odds returned',
    rawSample: lastErr ? { error: lastErr } : null,
  });
  return { configured: true, odds: [] };
}

const ESPN_LEAGUE_MAP: Record<string, { path: string; name: string; country: string; sport: string }> = {
  'premier-league': { path: 'soccer/eng.1', name: 'Premier League', country: 'England', sport: 'football' },
  championship: { path: 'soccer/eng.2', name: 'EFL Championship', country: 'England', sport: 'football' },
  laliga: { path: 'soccer/esp.1', name: 'LaLiga EA Sports', country: 'Spain', sport: 'football' },
  'serie-a': { path: 'soccer/ita.1', name: 'Serie A', country: 'Italy', sport: 'football' },
  bundesliga: { path: 'soccer/ger.1', name: 'Bundesliga', country: 'Germany', sport: 'football' },
  'ligue-1': { path: 'soccer/fra.1', name: 'Ligue 1', country: 'France', sport: 'football' },
  eredivisie: { path: 'soccer/ned.1', name: 'Eredivisie', country: 'Netherlands', sport: 'football' },
  'primeira-liga': { path: 'soccer/por.1', name: 'Primeira Liga', country: 'Portugal', sport: 'football' },
  'super-lig': { path: 'soccer/tur.1', name: 'Super Lig', country: 'Turkey', sport: 'football' },
  'pro-league': { path: 'soccer/bel.1', name: 'Belgian Pro League', country: 'Belgium', sport: 'football' },
  premiership: { path: 'soccer/sco.1', name: 'Scottish Premiership', country: 'Scotland', sport: 'football' },
  'champions-league': { path: 'soccer/uefa.champions', name: 'UEFA Champions League', country: 'Europe', sport: 'football' },
  'europa-league': { path: 'soccer/uefa.europa', name: 'UEFA Europa League', country: 'Europe', sport: 'football' },
  'conference-league': { path: 'soccer/uefa.europa.conf', name: 'UEFA Conference League', country: 'Europe', sport: 'football' },
  'kenya-pl': { path: 'soccer/ken.1', name: 'FKF Premier League', country: 'Kenya', sport: 'football' },
  'uganda-pl': { path: 'soccer/uga.1', name: 'Uganda Premier League', country: 'Uganda', sport: 'football' },
  'nigeria-npfl': { path: 'soccer/nga.1', name: 'Nigeria NPFL', country: 'Nigeria', sport: 'football' },
  'ghana-pl': { path: 'soccer/gha.1', name: 'Ghana Premier League', country: 'Ghana', sport: 'football' },
  'south-africa-psl': { path: 'soccer/rsa.1', name: 'South Africa PSL', country: 'South Africa', sport: 'football' },
  'caf-champions': { path: 'soccer/caf.champions', name: 'CAF Champions League', country: 'Africa', sport: 'football' },
  'brasileirao': { path: 'soccer/bra.1', name: 'Brasileirao Serie A', country: 'Brazil', sport: 'football' },
  'liga-profesional': { path: 'soccer/arg.1', name: 'Liga Profesional', country: 'Argentina', sport: 'football' },
  'liga-mx': { path: 'soccer/mex.1', name: 'Liga MX', country: 'Mexico', sport: 'football' },
  'saudi-pro': { path: 'soccer/ksa.1', name: 'Saudi Pro League', country: 'Saudi Arabia', sport: 'football' },
  'j1-league': { path: 'soccer/jpn.1', name: 'J1 League', country: 'Japan', sport: 'football' },
  'a-league': { path: 'soccer/aus.1', name: 'A-League Men', country: 'Australia', sport: 'football' },
};

function formatDateYmd(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

async function fetchSportsbookBundle() {
  const cached = getCached('sportsbook_bundle');
  if (cached) return cached;

  const d0 = formatDateYmd(0);
  const d1 = formatDateYmd(1);
  const d2 = formatDateYmd(2);

  const espnFeeds: Array<{
    leagueId: string;
    leagueName: string;
    country: string;
    sportSlug: string;
    sportName: string;
    url: string;
  }> = [];

  const soccerLeagues: Array<{
    id: string;
    name: string;
    country: string;
    multiDay?: boolean;
  }> = [
    // Flagship European & International
    { id: 'eng.1', name: 'Premier League', country: 'England', multiDay: true },
    { id: 'eng.2', name: 'EFL Championship', country: 'England' },
    { id: 'eng.fa', name: 'FA Cup', country: 'England' },
    { id: 'eng.league_cup', name: 'EFL Cup', country: 'England' },
    { id: 'esp.1', name: 'LaLiga EA Sports', country: 'Spain', multiDay: true },
    { id: 'esp.2', name: 'LaLiga 2', country: 'Spain' },
    { id: 'ita.1', name: 'Serie A', country: 'Italy', multiDay: true },
    { id: 'ita.2', name: 'Serie B', country: 'Italy' },
    { id: 'ger.1', name: 'Bundesliga', country: 'Germany', multiDay: true },
    { id: 'ger.2', name: '2. Bundesliga', country: 'Germany' },
    { id: 'fra.1', name: 'Ligue 1', country: 'France', multiDay: true },
    { id: 'fra.2', name: 'Ligue 2', country: 'France' },
    { id: 'ned.1', name: 'Eredivisie', country: 'Netherlands', multiDay: true },
    { id: 'por.1', name: 'Primeira Liga', country: 'Portugal', multiDay: true },
    { id: 'tur.1', name: 'Super Lig', country: 'Turkey', multiDay: true },
    { id: 'bel.1', name: 'Belgian Pro League', country: 'Belgium' },
    { id: 'sco.1', name: 'Scottish Premiership', country: 'Scotland' },
    { id: 'uefa.champions', name: 'UEFA Champions League', country: 'Europe', multiDay: true },
    { id: 'uefa.europa', name: 'UEFA Europa League', country: 'Europe', multiDay: true },
    { id: 'uefa.europa.conf', name: 'UEFA Conference League', country: 'Europe' },
    // African National & Continental Leagues
    { id: 'ken.1', name: 'FKF Premier League', country: 'Kenya', multiDay: true },
    { id: 'uga.1', name: 'Uganda Premier League', country: 'Uganda', multiDay: true },
    { id: 'nga.1', name: 'Nigeria NPFL', country: 'Nigeria', multiDay: true },
    { id: 'gha.1', name: 'Ghana Premier League', country: 'Ghana' },
    { id: 'rsa.1', name: 'South Africa PSL', country: 'South Africa', multiDay: true },
    { id: 'caf.champions', name: 'CAF Champions League', country: 'Africa' },
    { id: 'caf.nations', name: 'AFCON / CAF Nations', country: 'Africa' },
    { id: 'fifa.worldq.caf', name: 'CAF World Cup Qualifiers', country: 'Africa' },
    // Americas
    { id: 'usa.1', name: 'MLS', country: 'USA', multiDay: true },
    { id: 'bra.1', name: 'Brasileirao Serie A', country: 'Brazil', multiDay: true },
    { id: 'arg.1', name: 'Liga Profesional', country: 'Argentina' },
    { id: 'mex.1', name: 'Liga MX', country: 'Mexico' },
    { id: 'col.1', name: 'Liga Dimayor', country: 'Colombia' },
    { id: 'chi.1', name: 'Primera Division', country: 'Chile' },
    { id: 'conmebol.libertadores', name: 'Copa Libertadores', country: 'South America' },
    // Major Domestic & Continental Cups
    { id: 'ita.coppa_italia', name: 'Coppa Italia', country: 'Italy' },
    { id: 'esp.copa_del_rey', name: 'Copa del Rey', country: 'Spain' },
    { id: 'por.taca.portugal', name: 'Taça de Portugal', country: 'Portugal' },
    { id: 'ger.dfb_pokal', name: 'DFB-Pokal', country: 'Germany' },
    { id: 'fra.coupe_de_france', name: 'Coupe de France', country: 'France' },
    { id: 'uefa.wchampions', name: 'UEFA Women Champions League', country: 'Europe' },
    // Asia, Oceania & International
    { id: 'ksa.1', name: 'Saudi Pro League', country: 'Saudi Arabia', multiDay: true },
    { id: 'jpn.1', name: 'J1 League', country: 'Japan' },
    { id: 'chn.1', name: 'Chinese Super League', country: 'China' },
    { id: 'aus.1', name: 'A-League Men', country: 'Australia' },
    { id: 'fifa.friendly', name: 'International Friendlies', country: 'International' },
  ];

  for (const lg of soccerLeagues) {
    espnFeeds.push({
      leagueId: `espn-${lg.id}`,
      leagueName: lg.name,
      country: lg.country,
      sportSlug: 'football',
      sportName: 'Football',
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.id}/scoreboard`,
    });
    if (lg.multiDay) {
      for (const d of [d1, d2]) {
        espnFeeds.push({
          leagueId: `espn-${lg.id}`,
          leagueName: lg.name,
          country: lg.country,
          sportSlug: 'football',
          sportName: 'Football',
          url: `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.id}/scoreboard?dates=${d}`,
        });
      }
    }
  }

  // Global active soccer scoreboard (captures all live international & cup fixtures worldwide with scores & live minutes)
  espnFeeds.push({
    leagueId: 'espn-soccer-all',
    leagueName: 'Global Live Football',
    country: 'International',
    sportSlug: 'football',
    sportName: 'Football',
    url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard',
  });

  espnFeeds.push(
    {
      leagueId: 'espn-nba',
      leagueName: 'NBA',
      country: 'USA',
      sportSlug: 'basketball',
      sportName: 'Basketball',
      url: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard',
    },
    {
      leagueId: 'espn-ncaab',
      leagueName: 'NCAA Basketball',
      country: 'USA',
      sportSlug: 'basketball',
      sportName: 'Basketball',
      url: 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?groups=50',
    },
    {
      leagueId: 'espn-ncaaw',
      leagueName: 'NCAA Women Basketball',
      country: 'USA',
      sportSlug: 'basketball',
      sportName: 'Basketball',
      url: 'https://site.api.espn.com/apis/site/v2/sports/basketball/womens-college-basketball/scoreboard',
    },
    {
      leagueId: 'espn-nhl',
      leagueName: 'NHL',
      country: 'USA',
      sportSlug: 'hockey',
      sportName: 'Ice Hockey',
      url: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard',
    },
    {
      leagueId: 'espn-nfl',
      leagueName: 'NFL',
      country: 'USA',
      sportSlug: 'american_football',
      sportName: 'American Football',
      url: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
    },
    {
      leagueId: 'espn-mlb',
      leagueName: 'MLB',
      country: 'USA',
      sportSlug: 'baseball',
      sportName: 'Baseball',
      url: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard',
    }
  );

  for (const d of [d0, d1]) {
    espnFeeds.push(
      {
        leagueId: 'espn-nba',
        leagueName: 'NBA',
        country: 'USA',
        sportSlug: 'basketball',
        sportName: 'Basketball',
        url: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${d}`,
      },
      {
        leagueId: 'espn-ncaab',
        leagueName: 'NCAA Basketball',
        country: 'USA',
        sportSlug: 'basketball',
        sportName: 'Basketball',
        url: `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=${d}`,
      },
      {
        leagueId: 'espn-nhl',
        leagueName: 'NHL',
        country: 'USA',
        sportSlug: 'hockey',
        sportName: 'Ice Hockey',
        url: `https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=${d}`,
      },
      {
        leagueId: 'espn-nfl',
        leagueName: 'NFL',
        country: 'USA',
        sportSlug: 'american_football',
        sportName: 'American Football',
        url: `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${d}`,
      },
      {
        leagueId: 'espn-mlb',
        leagueName: 'MLB',
        country: 'USA',
        sportSlug: 'baseball',
        sportName: 'Baseball',
        url: `https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard?dates=${d}`,
      }
    );
  }

  espnFeeds.push(
    {
      leagueId: 'espn-atp',
      leagueName: 'ATP Tour',
      country: 'International',
      sportSlug: 'tennis',
      sportName: 'Tennis',
      url: 'https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard',
    },
    {
      leagueId: 'espn-wta',
      leagueName: 'WTA Tour',
      country: 'International',
      sportSlug: 'tennis',
      sportName: 'Tennis',
      url: 'https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard',
    }
  );

  const fetchEspnBatched = async () => {
    const settled: PromiseSettledResult<unknown>[] = [];
    const batchSize = 18;
    for (let i = 0; i < espnFeeds.length; i += batchSize) {
      const chunk = espnFeeds.slice(i, i + batchSize);
      const res = await Promise.allSettled(chunk.map((f) => fetchJsonWithTimeout(f.url, {}, 8500)));
      settled.push(...res);
    }
    return settled;
  };

  const tBundleStart = Date.now();
  const [
    pinnOddsBundle,
    sharpApiBundle,
    moviBundle,
    fanlineBundle,
    apiFootballBundle,
    sportsApiProBundle,
    espnSettled,
    ssFootball,
    ssBasketball,
    ssTennis,
    ssCricket,
  ] = await Promise.all([
    fetchPinnOddsBundle().catch(() => ({
      configured: Boolean(cleanEnvKey('PINNODDS_API_KEY')),
      liveEvents: [],
      prematchEvents: [],
    })),
    fetchSharpApiBundle().catch(() => ({
      configured: Boolean(cleanEnvKey('SHARPAPI_API_KEY')),
      odds: [],
    })),
    fetchMoviOddsPayloads().catch(() => ({ payloads: [], configured: false })),
    fetchFanlinePayloads().catch(() => ({ payloads: [], configured: false })),
    fetchApiFootballBundle().catch(() => ({
      configured: false,
      liveFixtures: [],
      todayFixtures: [],
      liveOdds: [],
      todayOdds: [],
    })),
    fetchSportsApiProBundle().catch(() => ({
      configured: false,
      leagues: [],
      v4Matches: [],
      v4OddsMax: {},
      v2Feeds: {},
    })),
    fetchEspnBatched(),
    fetchJsonWithTimeout('https://sportscore.com/api/widget/matches/?sport=football&limit=150&src=winpari', {}, 8500).catch(() => null),
    fetchJsonWithTimeout('https://sportscore.com/api/widget/matches/?sport=basketball&limit=60&src=winpari', {}, 7500).catch(() => null),
    fetchJsonWithTimeout('https://sportscore.com/api/widget/matches/?sport=tennis&limit=60&src=winpari', {}, 7500).catch(() => null),
    fetchJsonWithTimeout('https://sportscore.com/api/widget/matches/?sport=cricket&limit=40&src=winpari', {}, 7500).catch(() => null),
  ]);

  const espnPayloads = espnSettled
    .map((r, i) => (r.status === 'fulfilled' && r.value ? { meta: espnFeeds[i], payload: r.value } : null))
    .filter(Boolean);

  const espnEventCount = espnPayloads.reduce((sum, e) => {
    const evs = (e?.payload as { events?: unknown[] } | undefined)?.events;
    return sum + (Array.isArray(evs) ? evs.length : 0);
  }, 0);
  updateFeedTelemetry('espn', {
    configured: true,
    status: espnPayloads.length > 0 ? 'ok' : 'degraded',
    httpStatus: espnPayloads.length > 0 ? 200 : extractSettledHttpStatus(espnSettled),
    latencyMs: Date.now() - tBundleStart,
    itemCount: espnEventCount,
    error: espnPayloads.length > 0 ? null : 'ESPN scoreboards unavailable',
  });

  const ssFeeds = [ssFootball, ssBasketball, ssTennis, ssCricket];
  const ssCount = ssFeeds.reduce<number>((sum, p) => {
    const matches = (p as { matches?: unknown[] } | null)?.matches;
    return sum + (Array.isArray(matches) ? matches.length : 0);
  }, 0);
  const ssReachable = ssFeeds.some(Boolean);
  updateFeedTelemetry('sportscore', {
    configured: true,
    status: ssReachable ? 'ok' : 'degraded',
    httpStatus: ssReachable ? 200 : 'NETWORK_ERR',
    latencyMs: Date.now() - tBundleStart,
    itemCount: ssCount,
    error: ssReachable ? null : 'SportScore widget unavailable',
  });

  const st = loadServerState();

  const bundle = {
    fetchedAt: new Date().toISOString(),
    controls: st.controls,
    telemetry: Object.values(feedTelemetry),
    pinnodds: pinnOddsBundle,
    sharpapi: sharpApiBundle,
    moviodds: moviBundle.payloads,
    fanline: fanlineBundle.payloads,
    apifootball: apiFootballBundle,
    sportsapipro: sportsApiProBundle,
    espn: espnPayloads,
    sportscore: {
      football: ssFootball,
      basketball: ssBasketball,
      tennis: ssTennis,
      cricket: ssCricket,
    },
  };

  setCached('sportsbook_bundle', bundle, 20_000);
  return bundle;
}

// Per-IP sliding-window rate limiter on /api/*
const rateMap = new Map<string, number[]>();
function apiRateLimiter(req: Request, res: Response, next: NextFunction) {
  if (req.path === '/stream/sportsbook' || req.path === '/health') {
    next();
    return;
  }
  const ip = req.ip || 'local';
  const now = Date.now();
  const windowMs = 60_000;
  const maxReqs = 140;
  const hits = (rateMap.get(ip) || []).filter((t) => now - t < windowMs);
  if (hits.length >= maxReqs) {
    res.status(429).json({ error: 'Too many requests. Please wait a few seconds.' });
    return;
  }
  hits.push(now);
  rateMap.set(ip, hits);
  next();
}

function getBearerAuth(req: Request) {
  const hdr = req.headers.authorization || '';
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
  return verifySessionToken(token);
}

function resolveActorRoles(auth: ReturnType<typeof getBearerAuth>, st = loadServerState()): string[] {
  if (!auth) return [];
  const snap = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
  const phone = String(snap?.phone || auth.phone || '');
  const base = Array.isArray(snap?.roles)
    ? snap.roles.map(String)
    : Array.isArray(auth.roles)
      ? auth.roles.map(String)
      : ['user'];
  const set = new Set<string>(base);
  set.add('user');
  if (phone === '255626615508') set.add('admin');
  return Array.from(set);
}

function isUserSuspended(snap: Record<string, unknown> | undefined): boolean {
  if (!snap || typeof snap !== 'object') return false;
  if (String(snap.phone || '') === '255626615508') return false;
  return snap.suspended === true;
}

function isAdminAuth(auth: ReturnType<typeof getBearerAuth>): boolean {
  if (!auth) return false;
  const st = loadServerState();
  if (isUserSuspended(st.userSnapshots[auth.uid])) return false;
  const roles = resolveActorRoles(auth, st);
  return roles.some((r) => ADMIN_STAFF_ROLES.includes(r as StaffRole));
}

function requireStaffRoles(
  req: Request,
  res: Response,
  allowedRoles: StaffRole[]
): { auth: NonNullable<ReturnType<typeof getBearerAuth>>; roles: string[]; st: ServerPersistState } | null {
  const auth = getBearerAuth(req);
  if (!auth) {
    res.status(401).json({ error: 'Please log in first (Unauthorized).' });
    return null;
  }
  const st = loadServerState();
  if (isUserSuspended(st.userSnapshots[auth.uid])) {
    res.status(403).json({ error: 'Your account has been suspended.' });
    return null;
  }
  const roles = resolveActorRoles(auth, st);
  if (roles.includes('admin') || allowedRoles.some((r) => roles.includes(r))) {
    return { auth, roles, st };
  }
  res.status(403).json({ error: `${allowedRoles.join(' / ')} permission required.` });
  return null;
}

function recordAdminAudit(
  st: ServerPersistState,
  actorPhone: string,
  actorRoles: string[],
  action: string,
  target: string,
  detail: string
) {
  const entry: AdminAuditLogEntry = {
    id: `adm-${crypto.randomBytes(4).toString('hex')}`,
    actorPhone,
    actorRoles,
    action,
    target,
    detail: detail.slice(0, 220),
    createdAt: new Date().toISOString(),
  };
  st.adminAuditLog.unshift(entry);
  if (st.adminAuditLog.length > 150) st.adminAuditLog.length = 150;
}

function buildPublicSiteConfig(st: ServerPersistState) {
  return {
    maintenanceMode: Boolean(st.controls.maintenanceMode),
    maintenanceMessage: st.controls.maintenanceMessage || 'System is under brief maintenance. We will be back shortly.',
    disabledCountries: Array.isArray(st.controls.disabledCountries) ? st.controls.disabledCountries : [],
    disabledPaymentMethods: Array.isArray(st.controls.disabledPaymentMethods) ? st.controls.disabledPaymentMethods : [],
    fxRatesOverride: st.controls.fxRatesOverride || {},
    oddsOverrides: st.controls.oddsOverrides || {},
    tronConfig: st.tronConfig,
  };
}

function bumpUserServerVersion(snap: Record<string, unknown>) {
  snap.serverVersion = (Number(snap.serverVersion || 0) || 0) + 1;
}

function evaluateServerMatchLeg(
  marketName: string,
  label: string,
  hs: number,
  as: number,
  matchLabel?: string
): 'won' | 'lost' | 'void' | 'pending' {
  return evaluateMatchLeg(marketName, label, hs, as, { matchLabel });
}

function hasPendingLegForMatch(
  st: ServerPersistState,
  matchId: string,
  matchLabel?: string
): boolean {
  for (const snap of Object.values(st.userSnapshots)) {
    const bets = Array.isArray(snap.bets) ? (snap.bets as BetRow[]) : [];
    for (const bet of bets) {
      if (bet.status !== 'pending') continue;
      if ((bet.legs || []).some((l) => l.result === 'pending' && matchesSameFixture(l, matchId, matchLabel))) {
        return true;
      }
    }
  }
  return false;
}

function settleMatchAcrossUsers(
  st: ServerPersistState,
  matchId: string,
  matchLabel: string,
  hs: number,
  as: number,
  source: 'auto' | 'manual',
  voidMatch = false
): { betsSettled: number; scoreStr: string } {
  const scoreStr = voidMatch ? 'VOID' : `${hs}-${as}`;
  const nowIso = new Date().toISOString();
  let betsSettled = 0;

  for (const snap of Object.values(st.userSnapshots)) {
    const bets = Array.isArray(snap.bets) ? (snap.bets as BetRow[]) : [];
    let snapTouched = false;
    for (const bet of bets) {
      if (bet.status !== 'pending') continue;
      let betTouched = false;
      for (const leg of bet.legs || []) {
        if (leg.result === 'pending' && matchesSameFixture(leg, matchId, matchLabel)) {
          const outcome = voidMatch
            ? 'void'
            : evaluateServerMatchLeg(leg.marketName, leg.selectionLabel, hs, as, leg.matchLabel || matchLabel);
          if (outcome !== 'pending') {
            leg.result = outcome;
            betTouched = true;
          }
        }
      }
      if (!betTouched) continue;
      snapTouched = true;

      const hasLost = bet.legs.some((l) => l.result === 'lost');
      const allResolved = bet.legs.every((l) => l.result !== 'pending');
      if (hasLost && allResolved) {
        bet.status = 'lost';
        bet.payout = 0;
        bet.settledAt = nowIso;
        betsSettled += 1;
      } else if (allResolved) {
        const activeLegs = bet.legs.filter((l) => l.result === 'won');
        let payoutAmt = 0;
        if (activeLegs.length === 0) {
          // All legs voided -> refund original cash stake
          payoutAmt = bet.freeBetAmount > 0 ? 0 : bet.stake;
        } else if (activeLegs.length === bet.legs.length) {
          payoutAmt = bet.finalPayout;
        } else {
          const adjOdds = activeLegs.reduce((prod, l) => prod * l.price, 1);
          const factor = bet.totalOdds > 0 ? adjOdds / bet.totalOdds : 1;
          payoutAmt = Math.round(bet.finalPayout * factor * 100) / 100;
        }
        bet.status = 'won';
        bet.payout = payoutAmt;
        bet.settledAt = nowIso;
        betsSettled += 1;

        if (payoutAmt > 0) {
          const wallet = (snap.wallet as Record<string, unknown> | undefined) || { balance: 0 };
          const before = Number(wallet.balance || 0);
          const after = Math.round((before + payoutAmt) * 100) / 100;
          wallet.balance = after;
          snap.wallet = wallet;

          const userCurr = String(snap.currency || wallet.currency || 'USD').toUpperCase();
          const stmts = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
          stmts.unshift({
            id: `st-${crypto.randomBytes(5).toString('hex')}`,
            type: activeLegs.length === 0 ? 'casino_refund' : 'bet_win',
            amount: payoutAmt,
            balanceBefore: before,
            balanceAfter: after,
            reference: bet.betCode,
            description:
              activeLegs.length === 0
                ? `Void Refund #${bet.betCode}`
                : `${source === 'auto' ? 'Auto-' : ''}Settled Win #${bet.betCode}`,
            createdAt: nowIso,
          });
          snap.statements = stmts.slice(0, 150);

          const notifs = Array.isArray(snap.notifications) ? (snap.notifications as Array<Record<string, unknown>>) : [];
          notifs.unshift({
            id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
            title: activeLegs.length === 0 ? `Ticket #${bet.betCode} Refunded` : `WON #${bet.betCode}!`,
            body: `${userCurr} ${payoutAmt.toLocaleString()} credited (${matchLabel}: ${scoreStr}).`,
            type: 'win',
            read: false,
            createdAt: nowIso,
          });
          snap.notifications = notifs.slice(0, 60);
        }
      }
    }
    if (snapTouched) bumpUserServerVersion(snap);
  }

  return { betsSettled, scoreStr };
}

function runAutoSettlementScan(bundle: Record<string, unknown>) {
  const st = loadServerState();
  const espnArr = (bundle.espn as Array<{ payload?: { events?: Array<Record<string, unknown>> } }>) || [];
  let changed = false;

  const tryAutoSettle = (matchId: string, matchLabel: string, hs: number, as: number) => {
    const alreadyLogged = st.settlementAudit.some((a) => a.matchId === matchId);
    const hasPending = hasPendingLegForMatch(st, matchId, matchLabel);
    if (alreadyLogged && !hasPending) return;

    const { betsSettled, scoreStr } = settleMatchAcrossUsers(st, matchId, matchLabel, hs, as, 'auto', false);
    if (!alreadyLogged || betsSettled > 0) {
      st.settlementAudit.unshift({
        id: `set-${crypto.randomBytes(4).toString('hex')}`,
        matchId,
        matchLabel,
        score: scoreStr,
        betsSettled,
        source: 'auto',
        settledAt: new Date().toISOString(),
      });
      if (st.settlementAudit.length > 60) st.settlementAudit.length = 60;
      changed = true;
    }
  };

  for (const entry of espnArr) {
    const events = entry?.payload?.events || [];
    for (const ev of events) {
      const comps = (ev.competitions as Array<Record<string, unknown>>) || [];
      const comp = comps[0];
      if (!comp) continue;
      const state = String(((comp.status as Record<string, unknown>)?.type as Record<string, unknown>)?.state || '').toLowerCase();
      if (state !== 'post') continue;

      const rawId = String(ev.id || '');
      if (!rawId) continue;
      const matchId = `espn-${rawId}`;

      const competitors = (comp.competitors as Array<Record<string, unknown>>) || [];
      const h = competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
      const a = competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
      const hs = Number.parseInt(String(h?.score ?? '0'), 10) || 0;
      const as = Number.parseInt(String(a?.score ?? '0'), 10) || 0;
      const hName = String((h?.team as Record<string, unknown>)?.displayName || 'Home');
      const aName = String((a?.team as Record<string, unknown>)?.displayName || 'Away');
      tryAutoSettle(matchId, `${hName} vs ${aName}`, hs, as);
    }
  }

  const apifObj = (bundle.apifootball as { todayFixtures?: Array<Record<string, unknown>> }) || {};
  for (const item of apifObj.todayFixtures || []) {
    const fixture = (item.fixture as Record<string, unknown>) || {};
    const status = (fixture.status as Record<string, unknown>) || {};
    const shortSt = String(status.short || '').toUpperCase();
    if (!['FT', 'AET', 'PEN'].includes(shortSt) || !fixture.id) continue;

    const matchId = `apif-${String(fixture.id)}`;
    const teams = (item.teams as Record<string, unknown>) || {};
    const goals = (item.goals as Record<string, unknown>) || {};
    const hName = String((teams.home as Record<string, unknown>)?.name || 'Home');
    const aName = String((teams.away as Record<string, unknown>)?.name || 'Away');
    const hs = Number(goals.home ?? 0) || 0;
    const as = Number(goals.away ?? 0) || 0;
    tryAutoSettle(matchId, `${hName} vs ${aName}`, hs, as);
  }

  const sapObj = (bundle.sportsapipro as { v4Matches?: Array<Record<string, unknown>> }) || {};
  for (const m of sapObj.v4Matches || []) {
    const rawId = m?.id != null ? String(m.id) : '';
    const numSt = typeof m.status === 'number' ? m.status : Number.parseInt(String(m.status ?? ''), 10);
    const stLower = String(m.status ?? '').toLowerCase();
    const isFinished = (!Number.isNaN(numSt) && numSt >= 8) || stLower === 'finished' || stLower === 'ended';
    if (!rawId || !isFinished) continue;

    const matchId = `sap-${rawId}`;
    const hName = String(m.homeTeam || 'Home');
    const aName = String(m.awayTeam || 'Away');
    const hs = Number(m.homeScore ?? 0) || 0;
    const as = Number(m.awayScore ?? 0) || 0;
    tryAutoSettle(matchId, `${hName} vs ${aName}`, hs, as);
  }

  // Also scan SportScore finished fixtures (real final scores across football, basketball, tennis, cricket)
  const ssObj = (bundle.sportscore as Record<string, { matches?: Array<Record<string, unknown>> } | null>) || {};
  for (const sportKey of ['football', 'basketball', 'tennis', 'cricket']) {
    const ssList = ssObj[sportKey]?.matches;
    if (!Array.isArray(ssList)) continue;
    for (const item of ssList) {
      const rawStatus = String(item?.status || '').toLowerCase();
      if (rawStatus !== 'finished' && rawStatus !== 'ended') continue;
      const hName = String(item?.home || '').trim();
      const aName = String(item?.away || '').trim();
      if (!hName || !aName) continue;
      const hsRaw = String(item?.home_score ?? '').trim();
      const asRaw = String(item?.away_score ?? '').trim();
      if (!/^\d+$/.test(hsRaw) || !/^\d+$/.test(asRaw)) continue;
      const urlParts = String(item?.url || '').split('/').filter(Boolean);
      const widgetMatchId = urlParts[urlParts.length - 1] || '';
      const slug = (widgetMatchId || `${item?.home_slug || hName}-${item?.away_slug || aName}`)
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);
      if (!slug) continue;
      tryAutoSettle(`ss-${slug}`, `${hName} vs ${aName}`, Number.parseInt(hsRaw, 10), Number.parseInt(asRaw, 10));
    }
  }

  if (changed) saveServerState();
}

const IS_VERCEL = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

export interface CreateAppOptions {
  withWebSockets?: boolean;
  serveStatic?: boolean;
}

export async function createExpressApp(options: CreateAppOptions = {}) {
  const withWebSockets = options.withWebSockets ?? !IS_VERCEL;
  const serveStatic = options.serveStatic ?? !IS_VERCEL;
  const app = express();
  const server = withWebSockets ? http.createServer(app) : null;
  const crashRoom = withWebSockets ? new CrashRoomServer('aviator') : null;
  const jetxRoom = withWebSockets ? new CrashRoomServer('jetx') : null;

  if (server && crashRoom && jetxRoom) {
    server.on('upgrade', (req, socket, head) => {
      const rawUrl = req.url || '';
      const pathname = rawUrl.split('?')[0];
      if (pathname === '/ws/crash') {
        const url = new URL(rawUrl, 'http://localhost');
        const room = url.searchParams.get('room');
        if (room === 'jetx') {
          jetxRoom.handleUpgrade(req, socket, head);
        } else {
          crashRoom.handleUpgrade(req, socket, head);
        }
      }
    });
  }

  app.set('trust proxy', 1);
  app.use(
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Iframe-safe security headers (#44)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=()');
    res.setHeader('Content-Security-Policy', 'frame-ancestors *');
    next();
  });

  app.use('/api', apiRateLimiter);

  app.get('/api/health', (_req, res) => {
    const st = loadServerState();
    res.json({
      ok: true,
      service: 'winpari-web',
      syncedUsers: Object.keys(st.userSnapshots).length,
      crashPlayers:
        (crashRoom?.getSnapshot().connectedPlayers ?? 0) + (jetxRoom?.getSnapshot().connectedPlayers ?? 0),
      feeds: {
        pinnodds: Boolean(cleanEnvKey('PINNODDS_API_KEY')),
        sharpapi: Boolean(cleanEnvKey('SHARPAPI_API_KEY')),
        moviodds: Boolean(cleanEnvKey('MOVIODDS_API_KEY')),
        fanline: Boolean(cleanEnvKey('FANLINEWIRE_API_KEY')),
        apifootball: Boolean(cleanEnvKey('API_FOOTBALL_KEY')),
        sportsapipro: Boolean(getSportsApiProKey()),
      },
      payments: {
        abliner: Boolean(cleanEnvKey('ABLINER_API_KEY')),
        ablinerWebhookConfigured: Boolean(cleanEnvKey('ABLINER_WEBHOOK_SECRET')),
      },
    });
  });

  // Aggregated real sports & odds endpoint (PinnOdds + MoviOdds + FanLineWire + API-Football + SportsAPI Pro + ESPN + SportScore)
  app.get('/api/feeds/sportsbook', async (_req, res) => {
    try {
      const bundle = (await fetchSportsbookBundle()) as Record<string, unknown>;
      runAutoSettlementScan(bundle);
      const st = loadServerState();
      res.json({ ok: true, ...bundle, customMatches: st.customMatches || [] });
    } catch {
      const st = loadServerState();
      res.status(503).json({
        ok: false,
        error: 'Live sports feed unavailable',
        pinnodds: { configured: Boolean(cleanEnvKey('PINNODDS_API_KEY')), liveEvents: [], prematchEvents: [] },
        sharpapi: { configured: Boolean(cleanEnvKey('SHARPAPI_API_KEY')), odds: [] },
        moviodds: [],
        fanline: [],
        apifootball: { configured: false, liveFixtures: [], todayFixtures: [], liveOdds: [], todayOdds: [] },
        sportsapipro: { configured: false, leagues: [], v4Matches: [], v4OddsMax: {}, v2Feeds: {} },
        espn: [],
        sportscore: {},
        customMatches: st.customMatches || [],
        controls: st.controls,
      });
    }
  });

  // Real-time SSE sportsbook live score & odds delta push (#1)
  app.get('/api/stream/sportsbook', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const pushHeartbeat = async () => {
      try {
        const bundle = (await fetchSportsbookBundle()) as Record<string, unknown>;
        const st = loadServerState();
        const pinn = bundle.pinnodds as { liveEvents?: unknown[]; prematchEvents?: unknown[] } | undefined;
        const sharp = bundle.sharpapi as { odds?: unknown[] } | undefined;
        const payload = {
          ts: new Date().toISOString(),
          controls: st.controls,
          siteConfig: buildPublicSiteConfig(st),
          promos: st.promoCampaigns.filter((p) => p.active !== false),
          jackpotPools: st.jackpotConfigs,
          announcements: st.announcements.filter((a) => a.active),
          movioddsCount: Array.isArray(bundle.moviodds) ? bundle.moviodds.length : 0,
          pinnoddsCount: (pinn?.liveEvents?.length ?? 0) + (pinn?.prematchEvents?.length ?? 0),
          sharpapiCount: Array.isArray(sharp?.odds) ? sharp.odds.length : 0,
        };
        res.write(`event: sportsbook-sync\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        res.write(`event: ping\ndata: {"ok":true}\n\n`);
      }
    };

    pushHeartbeat();
    const timer = setInterval(pushHeartbeat, 10_000);
    req.on('close', () => {
      clearInterval(timer);
    });
  });

  // PinnOdds proxy (https://pinnodds.com)
  app.get('/api/feeds/pinnodds', async (_req, res) => {
    try {
      const out = await fetchPinnOddsBundle();
      res.json({ ...out, source: 'pinnodds', error: feedTelemetry.pinnodds.error });
    } catch {
      res.json({
        configured: Boolean(cleanEnvKey('PINNODDS_API_KEY')),
        liveEvents: [],
        prematchEvents: [],
        source: 'pinnodds',
        error: feedTelemetry.pinnodds.error,
      });
    }
  });

  // SharpAPI proxy (https://docs.sharpapi.io/en/)
  app.get('/api/feeds/sharpapi', async (req, res) => {
    const apiKey = cleanEnvKey('SHARPAPI_API_KEY');
    if (!apiKey) {
      res.json({ configured: false, odds: [], source: 'sharpapi', error: 'SHARPAPI_API_KEY not configured' });
      return;
    }
    const sport = String(req.query.sport || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const league = String(req.query.league || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const market = String(req.query.market || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const isLive = req.query.is_live === 'true' ? 'true' : req.query.is_live === 'false' ? 'false' : '';
    const limitNum = Math.max(1, Math.min(200, Number(req.query.limit) || 50));

    // When called without custom filters, serve the cached aggregated bundle
    if (!sport && !league && !market && !isLive) {
      const bundle = await fetchSharpApiBundle();
      res.json({ ...bundle, source: 'sharpapi', error: feedTelemetry.sharpapi.error });
      return;
    }

    const params = new URLSearchParams();
    if (sport) params.set('sport', sport);
    if (league) params.set('league', league);
    if (market) params.set('market', market);
    if (isLive) params.set('is_live', isLive);
    params.set('limit', String(limitNum));

    const cacheKey = `sharpapi_q_${params.toString()}`;
    const hit = getCached(cacheKey);
    if (hit) {
      res.json(hit);
      return;
    }

    const r = await fetchSharpApiQuery(apiKey, `/odds?${params.toString()}`);
    const out = {
      configured: true,
      odds: r.data,
      source: 'sharpapi',
      error: r.error,
    };
    if (r.status >= 200 && r.status < 300) {
      setCached(cacheKey, out, 30_000);
    }
    res.status(r.status >= 200 && r.status < 500 && r.status !== 0 ? (r.status === 429 ? 429 : 200) : 502).json(out);
  });

  app.get('/api/feeds/pinnodds/event/:id', async (req, res) => {
    const apiKey = cleanEnvKey('PINNODDS_API_KEY');
    if (!apiKey) {
      res.json({ configured: false, ok: false, event: null });
      return;
    }
    const rawId = String(req.params.id || '').replace(/^pinn-/, '').trim();
    if (!/^\d+$/.test(rawId)) {
      res.status(400).json({ configured: true, ok: false, error: 'Invalid PinnOdds event ID' });
      return;
    }
    const mode = req.query.mode === 'prematch' ? 'prematch' : 'live';
    const cacheKey = `pinnodds_ev_${mode}_${rawId}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json({ configured: true, ok: true, event: cached });
      return;
    }
    try {
      const endpoint =
        mode === 'prematch'
          ? `${PINNODDS_BASE}/kit/v1/prematch/markets?event_id=${encodeURIComponent(rawId)}&include_specials=nested`
          : `${PINNODDS_BASE}/kit/v1/details?event_id=${encodeURIComponent(rawId)}&include_specials=nested`;
      const data = (await fetchJsonWithTimeout(endpoint, { 'x-api-key': apiKey }, 8000)) as {
        events?: unknown[];
      };
      const ev = Array.isArray(data?.events) ? data.events[0] ?? null : null;
      if (ev) setCached(cacheKey, ev, 90_000);
      res.json({ configured: true, ok: Boolean(ev), event: ev });
    } catch {
      res.json({ configured: true, ok: false, event: null });
    }
  });

  // MoviOdds proxy
  app.get('/api/feeds/moviodds', async (_req, res) => {
    const out = await fetchMoviOddsPayloads();
    res.json({ payloads: out.payloads, source: 'moviodds', configured: out.configured, error: feedTelemetry.moviodds.error });
  });

  // FanLine Wire proxy
  app.get('/api/feeds/fanline', async (_req, res) => {
    const out = await fetchFanlinePayloads();
    res.json({ payloads: out.payloads, data: out.payloads[0] ?? null, source: 'fanline', configured: out.configured, error: feedTelemetry.fanline.error });
  });

  // API-Football v3 proxy (dashboard.api-football.com)
  app.get('/api/feeds/apifootball', async (_req, res) => {
    try {
      const out = await fetchApiFootballBundle();
      res.json({ ...out, source: 'apifootball', error: feedTelemetry.apifootball.error });
    } catch {
      res.json({
        configured: Boolean(cleanEnvKey('API_FOOTBALL_KEY')),
        liveFixtures: [],
        todayFixtures: [],
        liveOdds: [],
        todayOdds: [],
        source: 'apifootball',
        error: feedTelemetry.apifootball.error,
      });
    }
  });

  // SportsAPI Pro V2 + V4 proxy (https://api.sportsapipro.com)
  app.get('/api/feeds/sportsapipro', async (_req, res) => {
    try {
      const out = await fetchSportsApiProBundle();
      res.json({ ...out, source: 'sportsapipro', error: feedTelemetry.sportsapipro.error });
    } catch {
      res.json({
        configured: Boolean(getSportsApiProKey()),
        leagues: [],
        v4Matches: [],
        v4OddsMax: {},
        v2Feeds: {},
        source: 'sportsapipro',
        error: feedTelemetry.sportsapipro.error,
      });
    }
  });

  app.get('/api/feeds/sportsapipro/status', async (_req, res) => {
    const apiKey = getSportsApiProKey();
    if (!apiKey) {
      res.json({ configured: false, ok: false });
      return;
    }
    try {
      const data = await fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/football/status`, { 'x-api-key': apiKey }, 6000);
      res.json({ configured: true, ok: true, data });
    } catch {
      res.json({ configured: true, ok: false });
    }
  });

  app.get('/api/feeds/sportsapipro/match/:id/odds', async (req, res) => {
    const apiKey = getSportsApiProKey();
    if (!apiKey) {
      res.json({ configured: false, ok: false, data: null });
      return;
    }
    const id = encodeURIComponent(req.params.id.replace(/^sap-(v[24]-)?/, ''));
    const sport = toSportsApiProSlug(String(req.query.sport || 'football'));
    const cacheKey = `sap_odds_${sport}_${id}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json({ configured: true, ok: true, data: cached });
      return;
    }
    try {
      const [v4Res, v2Res] = await Promise.allSettled([
        fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v4/${encodeURIComponent(sport)}/match/${id}/odds?geoCode=GB`, { 'x-api-key': apiKey }, 7000),
        fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/${encodeURIComponent(sport)}/match/${id}/odds/all`, { 'x-api-key': apiKey }, 7000),
      ]);
      const data = {
        v4: v4Res.status === 'fulfilled' ? v4Res.value : null,
        v2: v2Res.status === 'fulfilled' ? v2Res.value : null,
      };
      setCached(cacheKey, data, 45_000);
      res.json({ configured: true, ok: true, data });
    } catch {
      res.json({ configured: true, ok: false, data: null });
    }
  });

  app.get('/api/feeds/sportsapipro/match/:id/stats', async (req, res) => {
    const apiKey = getSportsApiProKey();
    if (!apiKey) {
      res.json({ configured: false, ok: false, data: null });
      return;
    }
    const id = encodeURIComponent(req.params.id.replace(/^sap-(v[24]-)?/, ''));
    const sport = toSportsApiProSlug(String(req.query.sport || 'football'));
    const cacheKey = `sap_stats_${sport}_${id}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json({ configured: true, ok: true, data: cached });
      return;
    }
    try {
      const [statsRes, incRes] = await Promise.allSettled([
        fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/${encodeURIComponent(sport)}/match/${id}/statistics`, { 'x-api-key': apiKey }, 7000),
        fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v2/${encodeURIComponent(sport)}/match/${id}/incidents`, { 'x-api-key': apiKey }, 7000),
      ]);
      const data = {
        statistics: statsRes.status === 'fulfilled' ? statsRes.value : null,
        incidents: incRes.status === 'fulfilled' ? incRes.value : null,
      };
      setCached(cacheKey, data, 25_000);
      res.json({ configured: true, ok: true, data });
    } catch {
      res.json({ configured: true, ok: false, data: null });
    }
  });

  app.get('/api/feeds/sportsapipro/league/:id/standings', async (req, res) => {
    const apiKey = getSportsApiProKey();
    if (!apiKey) {
      res.json({ configured: false, ok: false, data: null });
      return;
    }
    const id = encodeURIComponent(req.params.id);
    const cacheKey = `sap_standings_${id}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json({ configured: true, ok: true, data: cached });
      return;
    }
    try {
      const data = await fetchJsonWithTimeout(`${SPORTSAPIPRO_BASE}/v4/football/league/${id}/standings`, { 'x-api-key': apiKey }, 7500);
      setCached(cacheKey, data, 300_000);
      res.json({ configured: true, ok: true, data });
    } catch {
      res.json({ configured: true, ok: false, data: null });
    }
  });

  // SportScore matches proxy
  app.get('/api/feeds/sportscore/matches', async (req, res) => {
    const sport = String(req.query.sport || 'football');
    const limit = Math.min(50, Math.max(5, Number(req.query.limit || 40) || 40));
    const cacheKey = `ss_matches_${sport}_${limit}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json({ data: cached, ok: true });
      return;
    }

    try {
      const data = await fetchJsonWithTimeout(
        `https://sportscore.com/api/widget/matches/?sport=${encodeURIComponent(sport)}&limit=${limit}&src=winpari`,
        {},
        8000
      );
      setCached(cacheKey, data, 30_000);
      res.json({ data, ok: true });
    } catch {
      res.json({ data: [], ok: false });
    }
  });

  // SportScore match detail proxy (includes lineups, stats & H2H #38, #39)
  app.get('/api/feeds/sportscore/match/:id', async (req, res) => {
    const id = encodeURIComponent(req.params.id);
    const sport = encodeURIComponent(String(req.query.sport || 'football'));
    const cacheKey = `ss_match_${sport}_${id}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json({ data: cached, ok: true });
      return;
    }

    try {
      const data = await fetchJsonWithTimeout(
        `https://sportscore.com/api/widget/match/?sport=${sport}&id=${id}&src=winpari`,
        {},
        8000
      );
      setCached(cacheKey, data, 25_000);
      res.json({ data, ok: true });
    } catch {
      res.json({ data: null, ok: false });
    }
  });

  // Standings & Top Scorers proxies
  app.get('/api/feeds/sportscore/standings', async (req, res) => {
    const league = String(req.query.league || 'premier-league').toLowerCase();
    const cacheKey = `standings_${league}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json({ data: cached, ok: true });
      return;
    }

    try {
      const ssData = (await fetchJsonWithTimeout(
        `https://sportscore.com/api/widget/standings/?sport=football&slug=${encodeURIComponent(league)}&src=winpari`,
        {},
        6500
      )) as Record<string, unknown>;
      const rows = (ssData?.standings as unknown[]) || (ssData?.table as unknown[]) || [];
      if (Array.isArray(rows) && rows.length > 0) {
        setCached(cacheKey, rows, 120_000);
        res.json({ data: rows, ok: true });
        return;
      }
    } catch {
      // fallback
    }

    const espnCfg = ESPN_LEAGUE_MAP[league] ?? ESPN_LEAGUE_MAP['premier-league'];
    try {
      const espnData = (await fetchJsonWithTimeout(
        `https://site.api.espn.com/apis/v2/sports/${espnCfg.path}/standings`,
        {},
        8000
      )) as Record<string, unknown>;
      const children = (espnData.children as Array<Record<string, unknown>>) || [];
      const standingsObj = (children[0]?.standings as Record<string, unknown>) || (espnData.standings as Record<string, unknown>);
      const entries = (standingsObj?.entries as Array<Record<string, unknown>>) || [];
      if (entries.length > 0) {
        const rows = entries.map((entry, idx) => {
          const team = (entry.team as Record<string, unknown>) || {};
          const stats = (entry.stats as Array<Record<string, unknown>>) || [];
          const statVal = (name: string) => {
            const found = stats.find((s) => s.name === name);
            return Number(found?.value ?? 0) || 0;
          };
          return {
            position: statVal('rank') || idx + 1,
            team_name: String(team.displayName || team.name || 'Team'),
            played: statVal('gamesPlayed'),
            won: statVal('wins'),
            drawn: statVal('ties'),
            lost: statVal('losses'),
            gd: statVal('pointDifferential'),
            points: statVal('points'),
          };
        });
        setCached(cacheKey, rows, 120_000);
        res.json({ data: rows, ok: true });
        return;
      }
    } catch {
      // ignore
    }
    res.json({ data: [], ok: false });
  });

  app.get('/api/feeds/sportscore/topscorers', async (req, res) => {
    const league = String(req.query.league || 'premier-league').toLowerCase();
    const cacheKey = `topscorers_${league}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json({ data: cached, ok: true });
      return;
    }

    try {
      const ssData = (await fetchJsonWithTimeout(
        `https://sportscore.com/api/widget/topscorers/?sport=football&slug=${encodeURIComponent(league)}&limit=20&stat=goals&src=winpari`,
        {},
        6500
      )) as Record<string, unknown>;
      const scorers = (ssData?.scorers as unknown[]) || (ssData?.topscorers as unknown[]) || [];
      if (Array.isArray(scorers) && scorers.length > 0) {
        setCached(cacheKey, scorers, 120_000);
        res.json({ data: scorers, ok: true });
        return;
      }
    } catch {
      // fallback
    }

    const espnCfg = ESPN_LEAGUE_MAP[league] ?? ESPN_LEAGUE_MAP['premier-league'];
    try {
      const espnData = (await fetchJsonWithTimeout(
        `https://site.api.espn.com/apis/v2/sports/${espnCfg.path}/statistics`,
        {},
        8500
      )) as Record<string, unknown>;
      const statsArr = (espnData.stats as Array<Record<string, unknown>>) || [];
      const goalCat = statsArr.find((s) => String(s.name || '').toLowerCase().includes('goal')) ?? statsArr[0];
      const leaders = (goalCat?.leaders as Array<Record<string, unknown>>) || [];
      if (leaders.length > 0) {
        const rows = leaders.slice(0, 20).map((l) => {
          const athlete = (l.athlete as Record<string, unknown>) || {};
          const team = (athlete.team as Record<string, unknown>) || (l.team as Record<string, unknown>) || {};
          return {
            player_name: String(athlete.displayName || athlete.shortName || 'Player'),
            team_name: String(team.displayName || team.name || ''),
            goals: Number(l.value ?? 0) || 0,
          };
        });
        setCached(cacheKey, rows, 120_000);
        res.json({ data: rows, ok: true });
        return;
      }
    } catch {
      // ignore
    }
    res.json({ data: [], ok: false });
  });

  // --- Server-Side Sync, Auth, OTP & Active Sessions (#12, #13, #20) ---
  app.post('/api/auth/session', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawUserId = String(body.userId || '').trim();
    const phone = String(body.phone || '').replace(/\D/g, '');
    const pin = String(body.pin || '');
    const mode = String(body.mode || 'login');
    const reqCountry = body.country ? getCountryByCode(String(body.country)).code : undefined;
    const reqCurrency = body.currency ? String(body.currency).trim().toUpperCase() : undefined;
    const deviceLabel = String(req.headers['user-agent'] || 'Web Browser').slice(0, 80);

    if (!phone || !/^\d{4}$/.test(pin)) {
      res.status(400).json({ error: 'Invalid credentials payload' });
      return;
    }

    const st = loadServerState();
    const resolvedUserId =
      rawUserId ||
      st.phoneToUserId[phone] ||
      Object.values(st.userSnapshots).find((s) => String(s.phone || '').endsWith(phone.slice(-9)))?.id?.toString() ||
      '';

    if (mode === 'login') {
      if (!resolvedUserId) {
        res.status(401).json({ error: 'Account not found. Please register.' });
        return;
      }
      const existingPinHash = st.pinHashes[resolvedUserId];
      if (existingPinHash && !verifyPinServer(pin, resolvedUserId, existingPinHash)) {
        res.status(401).json({ error: 'Incorrect PIN' });
        return;
      }
      if (!existingPinHash && !rawUserId) {
        res.status(401).json({ error: 'Account not synced yet. Please register or try again.' });
        return;
      }
    }

    const finalUserId = resolvedUserId || `usr-${crypto.randomBytes(6).toString('hex')}`;
    const existingSnap = st.userSnapshots[finalUserId] as Record<string, unknown> | undefined;
    if (isUserSuspended(existingSnap)) {
      res.status(403).json({
        error: String(existingSnap?.suspensionReason || 'Your account has been suspended. Please contact support.'),
      });
      return;
    }

    const existingPinHash = st.pinHashes[finalUserId];
    if (!existingPinHash || mode === 'register') {
      st.pinHashes[finalUserId] = hashPinServer(pin, finalUserId);
    }
    st.phoneToUserId[phone] = finalUserId;

    const defaultRoles = phone === '255626615508' ? ['user', 'admin'] : ['user'];
    if (!st.userSnapshots[finalUserId] && reqCountry) {
      const savedCurr =
        reqCurrency && SUPPORTED_CURRENCIES.some((c) => c.code === reqCurrency)
          ? reqCurrency
          : getCountryByCode(reqCountry).currency;
      st.userSnapshots[finalUserId] = {
        id: finalUserId,
        phone,
        country: reqCountry,
        currency: savedCurr,
        roles: defaultRoles,
        suspended: false,
        suspensionReason: null,
        serverVersion: 1,
        createdAt: new Date().toISOString(),
        wallet: {
          balance: 0,
          bonusBalance: 0,
          lockedBalance: 0,
          currency: savedCurr,
          country: reqCountry,
        },
        bets: [],
        statements: [],
        vouchers: [],
      };
    }

    const snapObj = st.userSnapshots[finalUserId] as Record<string, unknown> | undefined;
    const effectiveRoles = Array.isArray(snapObj?.roles)
      ? Array.from(new Set([...(snapObj.roles as string[]), ...(phone === '255626615508' ? ['admin'] : [])]))
      : defaultRoles;
    if (snapObj) {
      snapObj.roles = effectiveRoles;
    }

    const sessionId = `ses-${crypto.randomBytes(6).toString('hex')}`;
    st.sessions.unshift({
      sessionId,
      userId: finalUserId,
      deviceLabel,
      ipMask: maskIp(req.ip),
      createdAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      revoked: false,
    });
    if (st.sessions.length > 200) st.sessions.length = 200;
    saveServerState();

    const token = issueSessionToken(finalUserId, sessionId, phone, effectiveRoles);
    res.json({
      token,
      sessionId,
      userId: finalUserId,
      snapshot: snapObj ?? null,
    });
  });

  app.get('/api/auth/sessions', (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const st = loadServerState();
    const list = st.sessions
      .filter((s) => s.userId === auth.uid)
      .slice(0, 12)
      .map((s) => ({ ...s, isCurrent: s.sessionId === auth.sid }));
    res.json({ sessions: list });
  });

  app.post('/api/auth/sessions/revoke', (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const targetId = String((req.body || {}).sessionId || '');
    const st = loadServerState();
    const found = st.sessions.find((s) => s.sessionId === targetId && s.userId === auth.uid);
    if (found) {
      found.revoked = true;
      saveServerState();
    }
    res.json({ ok: true });
  });

  app.delete('/api/auth/account', (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const st = loadServerState();
    delete st.userSnapshots[auth.uid];
    delete st.pinHashes[auth.uid];
    if (st.phoneToUserId[auth.phone] === auth.uid) {
      delete st.phoneToUserId[auth.phone];
    }
    st.sessions = st.sessions.filter((s) => s.userId !== auth.uid);
    saveServerState();
    res.json({ ok: true });
  });

  app.post('/api/auth/otp/send', (req, res) => {
    const phone = String((req.body || {}).phone || '').replace(/\D/g, '');
    if (phone.length < 9) {
      res.status(400).json({ error: 'Enter a valid phone number' });
      return;
    }
    const { otp, expiresInSec } = createOtpForPhone(phone);
    res.json({
      ok: true,
      provider: 'sandbox-otp',
      expiresInSec,
      sandboxOtp: process.env.NODE_ENV !== 'production' ? otp : undefined,
    });
  });

  app.post('/api/auth/otp/reset-pin', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const phone = String(body.phone || '').replace(/\D/g, '');
    const otp = String(body.otp || '');
    const newPin = String(body.newPin || '');
    if (!/^\d{4}$/.test(newPin)) {
      res.status(400).json({ error: 'New PIN must be 4 digits' });
      return;
    }
    if (!verifyOtpForPhone(phone, otp)) {
      res.status(400).json({ error: 'Invalid or expired OTP' });
      return;
    }
    const st = loadServerState();
    const uid = st.phoneToUserId[phone];
    if (uid) {
      st.pinHashes[uid] = hashPinServer(newPin, uid);
      saveServerState();
    }
    res.json({ ok: true, updatedUserId: uid || null });
  });

  app.post('/api/sync/push', (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const userRecord = (req.body || {}).user as Record<string, unknown> | undefined;
    if (!userRecord || userRecord.id !== auth.uid) {
      res.status(400).json({ error: 'Invalid sync user payload' });
      return;
    }
    const st = loadServerState();
    const existing = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
    if (isUserSuspended(existing)) {
      res.status(403).json({ error: 'Your account is suspended' });
      return;
    }

    const serverRoles = Array.isArray(existing?.roles)
      ? (existing.roles as string[])
      : auth.phone === '255626615508'
        ? ['user', 'admin']
        : ['user'];

    const existingVer = Number(existing?.serverVersion || 0) || 0;
    const clientVer = Number(userRecord.serverVersion || 0) || 0;
    if (existing && existingVer > clientVer) {
      // Server-side admin action updated wallet/bets/kyc more recently; keep authoritative server state
      st.userSnapshots[auth.uid] = {
        ...userRecord,
        ...existing,
        pinHash: undefined,
        roles: serverRoles,
        suspended: Boolean(existing.suspended),
        suspensionReason: existing.suspensionReason ?? null,
        savedSlips: userRecord.savedSlips ?? existing.savedSlips ?? [],
        aviatorRounds: userRecord.aviatorRounds ?? existing.aviatorRounds ?? [],
        casinoPlays: userRecord.casinoPlays ?? existing.casinoPlays ?? [],
        virtualBets: userRecord.virtualBets ?? existing.virtualBets ?? [],
      };
      saveServerState();
      res.json({ ok: true, stale: true, user: st.userSnapshots[auth.uid], syncedAt: new Date().toISOString() });
      return;
    }

    st.userSnapshots[auth.uid] = {
      ...userRecord,
      pinHash: undefined,
      roles: serverRoles,
      suspended: Boolean(existing?.suspended),
      suspensionReason: existing?.suspensionReason ?? null,
      serverVersion: Math.max(1, existingVer, clientVer),
    };
    st.phoneToUserId[String(userRecord.phone || auth.phone)] = auth.uid;
    saveServerState();
    res.json({ ok: true, syncedAt: new Date().toISOString() });
  });

  app.get('/api/sync/pull', (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const st = loadServerState();
    const snap = st.userSnapshots[auth.uid] ?? null;
    res.json({ user: snap, snapshot: snap });
  });

  // --- Authoritative Server-Side Bet Placement & Validation ---
  app.post('/api/bets/place', async (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Please sign in to your account first' });
      return;
    }

    const st = loadServerState();
    const snap = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
    if (!snap || typeof snap !== 'object') {
      res.status(409).json({ error: 'Account not synced with server. Please try again.' });
      return;
    }
    if (isUserSuspended(snap)) {
      res.status(403).json({ error: String(snap.suspensionReason || 'Your account is suspended.') });
      return;
    }
    const actorRoles = resolveActorRoles(auth, st);
    if (st.controls.maintenanceMode && !actorRoles.some((r) => ADMIN_STAFF_ROLES.includes(r as StaffRole))) {
      res.status(503).json({ error: st.controls.maintenanceMessage || 'Platform is undergoing scheduled maintenance.' });
      return;
    }
    const userCountryCheck = String(snap.country || 'US').toUpperCase();
    if ((st.controls.disabledCountries || []).includes(userCountryCheck)) {
      res.status(403).json({ error: `Wagering in ${userCountryCheck} is temporarily unavailable.` });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawSelections = Array.isArray(body.selections) ? body.selections : [];
    const betMode = String(body.betMode || BetMode.MULTIPLE) as BetMode;
    const stake = Number(body.stake || 0);
    const systemK = body.systemK != null ? Number(body.systemK) : null;
    const voucherId = body.voucherId ? String(body.voucherId) : null;
    const oddsChangePref = (['all', 'higher', 'ask'].includes(String(body.oddsChangePref))
      ? String(body.oddsChangePref)
      : 'higher') as 'all' | 'higher' | 'ask';

    if (rawSelections.length === 0 || rawSelections.length > 30) {
      res.status(400).json({ error: 'Select between 1 and 30 matches' });
      return;
    }

    const cleanSelections: Selection[] = [];
    for (const item of rawSelections) {
      if (!item || typeof item !== 'object') {
        res.status(400).json({ error: 'Invalid selection in betslip' });
        return;
      }
      const s = item as Record<string, unknown>;
      let price = Number(s.price);
      const matchId = String(s.matchId || '').trim();
      const oddId = String(s.oddId || '').trim();
      const matchLabel = String(s.matchLabel || '').trim();
      const marketName = String(s.marketName || '').trim();
      const label = String(s.label || '').trim();

      // Apply server-side admin 1X2 / ML odds override if present
      const ov = st.controls.oddsOverrides?.[matchId];
      if (ov && (marketName.toUpperCase() === '1X2' || marketName.toUpperCase() === 'ML' || marketName.toUpperCase() === 'MONEYLINE')) {
        if (label === '1' && ov.odd1 && ov.odd1 >= 1.01) price = ov.odd1;
        else if (label === 'X' && ov.oddX && ov.oddX >= 1.01) price = ov.oddX;
        else if (label === '2' && ov.odd2 && ov.odd2 >= 1.01) price = ov.odd2;
      }

      if (!matchId || !oddId || !matchLabel || !marketName || !label || !Number.isFinite(price) || price < 1.01 || price > 5000) {
        res.status(400).json({ error: 'Invalid selection or odds data' });
        return;
      }
      cleanSelections.push({
        oddId,
        matchId,
        matchLabel,
        marketName,
        label,
        price: Math.round(price * 100) / 100,
        kickoff: s.kickoff ? String(s.kickoff) : null,
        sportName: s.sportName ? String(s.sportName).trim().slice(0, 40) : null,
      });
    }

    // Server-side Responsible Gambling check (Self-Exclusion, Cool-Off, Daily Loss Limit)
    const snapLimits = (snap.limits as Record<string, unknown> | undefined) || {};
    const nowTs = Date.now();
    if (snapLimits.permanentSelfExcluded) {
      res.status(403).json({ error: 'Your account is on Permanent Self-Exclusion.' });
      return;
    }
    if (typeof snapLimits.selfExcludedUntil === 'string' && Date.parse(snapLimits.selfExcludedUntil) > nowTs) {
      res.status(403).json({ error: 'Your account is currently on Self-Exclusion.' });
      return;
    }
    if (typeof snapLimits.coolOffUntil === 'string' && Date.parse(snapLimits.coolOffUntil) > nowTs) {
      res.status(403).json({ error: 'Your account is in a Cool-Off period.' });
      return;
    }
    const dailyLossLimit = Number(snapLimits.dailyLossLimit || 0);
    if (dailyLossLimit > 0) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const stmts = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
      let stakedToday = 0;
      let returnedToday = 0;
      for (const sRow of stmts) {
        if (!String(sRow.createdAt || '').startsWith(todayStr)) continue;
        const tp = String(sRow.type || '');
        if (tp === 'bet_stake' || tp === 'aviator_stake' || tp === 'casino_stake') stakedToday += Math.abs(Number(sRow.amount || 0));
        else if (tp === 'bet_win' || tp === 'cashout' || tp === 'aviator_win' || tp === 'casino_win' || tp === 'casino_refund') returnedToday += Math.abs(Number(sRow.amount || 0));
      }
      if (Math.max(0, stakedToday - returnedToday) >= dailyLossLimit) {
        res.status(403).json({ error: 'Daily loss limit reached.' });
        return;
      }
    }

    // Check frozen matches/markets & finished fixtures from latest sportsbook bundle
    const frozenMatches = new Set(st.controls.frozenMatchIds || []);
    const frozenMarkets = new Set((st.controls.frozenMarkets || []).map((m) => m.toUpperCase()));

    const finishedMatchIds = new Set<string>();
    const suspendedMatchIds = new Set<string>();
    const liveStateByMatchId = new Map<string, { status: string; homeScore: number; awayScore: number }>();
    const bundle = (getCached('sportsbook_bundle') || (await fetchSportsbookBundle().catch(() => null))) as Record<string, unknown> | null;
    if (bundle) {
      const espnArr = (bundle.espn as Array<{ payload?: { events?: Array<Record<string, unknown>> } }>) || [];
      for (const entry of espnArr) {
        for (const ev of entry?.payload?.events || []) {
          const id = `espn-${String(ev.id || '')}`;
          const comps = (ev.competitions as Array<Record<string, unknown>>) || [];
          const comp = comps[0] || {};
          const stType = ((comp.status as Record<string, unknown>)?.type as Record<string, unknown>) || {};
          const stateStr = String(stType.state || '').toLowerCase();
          if (stateStr === 'post') {
            finishedMatchIds.add(id);
          } else if (stateStr === 'in') {
            const competitors = (comp.competitors as Array<Record<string, unknown>>) || [];
            const h = competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
            const a = competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
            liveStateByMatchId.set(id, {
              status: 'live',
              homeScore: Number.parseInt(String(h?.score ?? '0'), 10) || 0,
              awayScore: Number.parseInt(String(a?.score ?? '0'), 10) || 0,
            });
          }
        }
      }
      const apif = (bundle.apifootball as {
        liveFixtures?: Array<Record<string, unknown>>;
        todayFixtures?: Array<Record<string, unknown>>;
        liveOdds?: Array<Record<string, unknown>>;
      }) || {};
      for (const item of [...(apif.liveFixtures || []), ...(apif.todayFixtures || [])]) {
        const fx = (item.fixture as Record<string, unknown>) || {};
        const shortSt = String(((fx.status as Record<string, unknown>)?.short) || '').toUpperCase();
        const apifId = `apif-${String(fx.id || '')}`;
        if (['FT', 'AET', 'PEN', 'CANC', 'ABD'].includes(shortSt)) {
          finishedMatchIds.add(apifId);
        } else if (['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE'].includes(shortSt)) {
          const goals = (item.goals as Record<string, unknown>) || {};
          liveStateByMatchId.set(apifId, {
            status: 'live',
            homeScore: Number(goals.home ?? 0) || 0,
            awayScore: Number(goals.away ?? 0) || 0,
          });
        }
      }
      for (const lo of apif.liveOdds || []) {
        if (lo.stopped || lo.blocked) {
          suspendedMatchIds.add(`apif-${String(lo.fixtureId || '')}`);
        }
      }
      const finishedTeamKeys = new Set<string>();
      const ssObj = (bundle.sportscore as Record<string, { matches?: Array<Record<string, unknown>> } | null>) || {};
      for (const sportKey of ['football', 'basketball', 'tennis', 'cricket']) {
        const ssList = ssObj[sportKey]?.matches;
        if (!Array.isArray(ssList)) continue;
        for (const item of ssList) {
          const rawStatus = String(item?.status || '').toLowerCase();
          const statusText = String(item?.status_text || '').toLowerCase();
          const isEnded =
            rawStatus === 'finished' ||
            rawStatus === 'ended' ||
            rawStatus === 'cancelled' ||
            rawStatus === 'postponed' ||
            /\b(cancelled|canceled|abandoned|postponed|ft|aet|pen)\b/.test(statusText);
          const hName = String(item?.home || '').trim();
          const aName = String(item?.away || '').trim();
          if (!isEnded || !hName || !aName) continue;
          const urlParts = String(item?.url || '').split('/').filter(Boolean);
          const widgetMatchId = urlParts[urlParts.length - 1] || '';
          const slug = (widgetMatchId || `${item?.home_slug || hName}-${item?.away_slug || aName}`)
            .replace(/[^a-z0-9]+/gi, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 48);
          if (slug) finishedMatchIds.add(`ss-${slug}`);
          const tk = teamMatchKeyFromLabel(`${hName} vs ${aName}`);
          if (tk) finishedTeamKeys.add(tk);
        }
      }
      const sap = (bundle.sportsapipro as { v4Matches?: Array<Record<string, unknown>> }) || {};
      for (const m of sap.v4Matches || []) {
        const rawId = m?.id != null ? String(m.id) : '';
        if (!rawId || !m.inplay) continue;
        liveStateByMatchId.set(`sap-${rawId}`, {
          status: 'live',
          homeScore: Number(m.homeScore ?? 0) || 0,
          awayScore: Number(m.awayScore ?? 0) || 0,
        });
      }
      for (const entry of espnArr) {
        for (const ev of entry?.payload?.events || []) {
          const comps = (ev.competitions as Array<Record<string, unknown>>) || [];
          const comp = comps[0] || {};
          const stType = ((comp.status as Record<string, unknown>)?.type as Record<string, unknown>) || {};
          if (String(stType.state || '').toLowerCase() !== 'post') continue;
          const competitors = (comp.competitors as Array<Record<string, unknown>>) || [];
          const h = competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
          const a = competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
          const hName = String((h?.team as Record<string, unknown>)?.displayName || '');
          const aName = String((a?.team as Record<string, unknown>)?.displayName || '');
          const tk = teamMatchKeyFromLabel(`${hName} vs ${aName}`);
          if (tk) finishedTeamKeys.add(tk);
        }
      }
      for (const sel of cleanSelections) {
        const selKey = teamMatchKeyFromLabel(sel.matchLabel);
        if (finishedMatchIds.has(sel.matchId) || (selKey && finishedTeamKeys.has(selKey))) {
          res.status(409).json({ error: `Match "${sel.matchLabel}" has already ended.` });
          return;
        }
      }
    }

    for (const sel of cleanSelections) {
      if (frozenMatches.has(sel.matchId) || suspendedMatchIds.has(sel.matchId) || frozenMarkets.has(sel.marketName.toUpperCase())) {
        res.status(409).json({ error: `Market for "${sel.matchLabel}" is suspended.` });
        return;
      }
      if (finishedMatchIds.has(sel.matchId)) {
        res.status(409).json({ error: `Match "${sel.matchLabel}" has already ended.` });
        return;
      }
      const clientExpectedPrice = body.clientExpectedPrices && typeof body.clientExpectedPrices === 'object'
        ? Number((body.clientExpectedPrices as Record<string, unknown>)[sel.oddId])
        : sel.price;
      if (Number.isFinite(clientExpectedPrice) && Math.abs(sel.price - clientExpectedPrice) >= 0.01) {
        if (oddsChangePref === 'ask') {
          res.status(409).json({
            error: 'Odds have changed. Confirm the updated odds before placing your bet.',
            code: 'ODDS_CHANGED',
            updatedSelections: cleanSelections,
          });
          return;
        }
        if (oddsChangePref === 'higher' && sel.price < clientExpectedPrice) {
          res.status(409).json({
            error: 'Odds dropped below your selected price.',
            code: 'ODDS_DROPPED',
            updatedSelections: cleanSelections,
          });
          return;
        }
      }
    }

    const country = String(snap.country || 'US').toUpperCase();
    const countrySpec = getCountryByCode(country);
    const userCurrency = String(snap.currency || countrySpec.currency || 'USD').toUpperCase();
    const presetLimits = DEFAULT_COUNTRY_LIMITS[countrySpec.code];
    const betLimits =
      presetLimits && userCurrency === countrySpec.currency
        ? presetLimits
        : CurrencyConverter.limitsForCurrency(userCurrency);
    const minBet = betLimits.minBet;
    const maxBet = betLimits.maxBet;
    const wallet = (snap.wallet as Record<string, unknown>) || { balance: 0 };
    const vouchers = Array.isArray(snap.vouchers) ? (snap.vouchers as Array<Record<string, unknown>>) : [];

    let freeBetAmount = 0;
    let effectiveStake = stake;
    let matchedVoucher: Record<string, unknown> | undefined;

    if (voucherId) {
      matchedVoucher = vouchers.find((v) => v.id === voucherId && !v.used);
      if (!matchedVoucher) {
        res.status(400).json({ error: 'Free Bet is no longer available' });
        return;
      }
      if (cleanSelections.length < Number(matchedVoucher.minLegs || 1)) {
        res.status(400).json({ error: `Free Bet requires at least ${matchedVoucher.minLegs} legs` });
        return;
      }
      freeBetAmount = Number(matchedVoucher.amount || 0);
      effectiveStake = freeBetAmount;
    } else {
      if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
        res.status(400).json({ error: `Stake must be between ${minBet} and ${maxBet}` });
        return;
      }
      const curBalance = Number(wallet.balance || 0);
      if (stake > curBalance) {
        res.status(400).json({ error: 'Insufficient balance' });
        return;
      }
    }

    // Recompute payout strictly on the server
    const payout =
      betMode === BetMode.SYSTEM && systemK != null
        ? SystemBetCalculator.calculateSystemPayout(effectiveStake, cleanSelections, systemK, DEFAULT_PAYOUT_CONFIG)
        : PayoutCalculator.calculatePayout(
            effectiveStake,
            cleanSelections,
            DEFAULT_PAYOUT_CONFIG,
            betMode === BetMode.BET_BUILDER,
            freeBetAmount
          );

    if (matchedVoucher) {
      matchedVoucher.used = true;
      matchedVoucher.usedAt = new Date().toISOString();
    } else {
      wallet.balance = Math.round((Number(wallet.balance || 0) - effectiveStake) * 100) / 100;
      snap.wallet = wallet;
    }

    const prefix = TicketCodeHelper.countryPrefix(country);
    const betCode = TicketCodeHelper.generateTicketId();
    const verificationCode = TicketCodeHelper.buildVerificationCode(prefix, betCode);
    const nowIso = new Date().toISOString();

    const twoUpClientMap =
      body.twoUpEligibleByOddId && typeof body.twoUpEligibleByOddId === 'object'
        ? (body.twoUpEligibleByOddId as Record<string, unknown>)
        : {};

    const legs: BetLeg[] = cleanSelections.map((s) => {
      const liveState = liveStateByMatchId.get(s.matchId) ?? null;
      const serverAllowed = TwoUpHelper.canOfferOnMatch(liveState, s.marketName, s.label);
      const clientAllowed = twoUpClientMap[s.oddId] !== false;
      return {
        id: `leg-${crypto.randomBytes(5).toString('hex')}`,
        matchId: s.matchId,
        matchLabel: s.matchLabel,
        marketName: s.marketName,
        selectionLabel: s.label,
        price: s.price,
        result: 'pending',
        kickoff: s.kickoff ?? null,
        twoUpEligible: serverAllowed && clientAllowed,
        sportName: s.sportName ?? null,
      };
    });

    const bet: BetRow = {
      id: `bet-${crypto.randomBytes(6).toString('hex')}`,
      betCode,
      verificationCode,
      countryPrefix: prefix,
      currency: userCurrency,
      holderLabel: TicketCodeHelper.maskPhone(String(snap.phone || auth.phone)),
      status: 'pending',
      stake: effectiveStake,
      totalOdds: Math.round(payout.totalOdds * 100) / 100,
      potentialPayout: payout.rawPayout,
      bonusPct: payout.bonusPct,
      winBonus: payout.winBonus,
      taxRate: payout.taxRate,
      taxAmount: payout.tax,
      finalPayout: payout.payout,
      payout: 0,
      betMode,
      systemK,
      freeBetAmount,
      cashedOutAmount: null,
      placedAt: nowIso,
      settledAt: null,
      legs,
    };

    const betsArr = Array.isArray(snap.bets) ? (snap.bets as BetRow[]) : [];
    betsArr.unshift(bet);
    snap.bets = betsArr;
    bumpUserServerVersion(snap);
    saveServerState();

    res.json({
      ok: true,
      bet,
      newBalance: Number(wallet.balance || 0),
    });
  });

  app.get('/api/bets/verify/:code', (req, res) => {
    const clean = String(req.params.code || '').trim().toUpperCase();
    if (!clean || clean.length < 4) {
      res.status(400).json({ error: 'Enter a valid ticket code' });
      return;
    }
    const st = loadServerState();
    for (const snap of Object.values(st.userSnapshots)) {
      const bets = Array.isArray(snap.bets) ? (snap.bets as BetRow[]) : [];
      const b = bets.find(
        (x) =>
          String(x.verificationCode || '').toUpperCase() === clean ||
          String(x.betCode || '').toUpperCase() === clean
      );
      if (b) {
        res.json({
          ok: true,
          slip: {
            ticketId: b.betCode || b.id.slice(0, 8),
            verificationCode: b.verificationCode,
            countryCode: b.countryPrefix,
            countryName: TicketCodeHelper.countryNameFromPrefix(b.countryPrefix),
            currency: b.currency || String(snap.currency || 'USD'),
            holderLabel: b.holderLabel,
            status: b.status,
            stake: b.stake,
            totalOdds: b.totalOdds,
            winBonus: b.winBonus,
            taxAmount: b.taxAmount,
            finalPayout: b.finalPayout,
            payout: b.payout,
            betMode: b.betMode,
            freeBetAmount: b.freeBetAmount,
            placedAt: b.placedAt,
            settledAt: b.settledAt,
            legs: b.legs,
          },
        });
        return;
      }
    }
    res.status(404).json({ error: 'Ticket not found' });
  });

  app.get('/api/agent/stats', (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const st = loadServerState();
    const me = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
    const promoCode = String(me?.agentPromoCode || '').trim().toUpperCase();
    if (!promoCode) {
      res.json({ registrations: 0, depositingUsers: 0 });
      return;
    }
    const users = Object.values(st.userSnapshots);
    const regs = users.filter((u) => String(u.referredByPromo || '').toUpperCase() === promoCode);
    const depositors = regs.filter((u) =>
      Array.isArray(u.statements) && u.statements.some((s) => (s as Record<string, unknown>).type === 'deposit')
    );
    res.json({ registrations: regs.length, depositingUsers: depositors.length });
  });

  // --- Server-Side Booking Codes (Share & Load without login) ---
  app.post('/api/booking/create', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const selections = Array.isArray(body.selections) ? body.selections.slice(0, 30) : [];
    const stake = Math.max(0, Number(body.stake || 0));
    if (selections.length === 0) {
      res.status(400).json({ error: 'Betslip has no selections' });
      return;
    }
    const st = loadServerState();
    if (!st.bookingCodes) st.bookingCodes = {};
    const requested = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    let code = requested;
    if (!code) {
      code = TicketCodeHelper.generateBookingCode();
      let attempts = 0;
      while (st.bookingCodes[code] && attempts < 12) {
        code = TicketCodeHelper.generateBookingCode();
        attempts += 1;
      }
    }
    st.bookingCodes[code] = {
      code,
      stake,
      selections,
      createdAt: new Date().toISOString(),
    };
    saveServerState();
    res.json({ ok: true, code });
  });

  app.get('/api/booking/:code', (req, res) => {
    const clean = String(req.params.code || '')
      .trim()
      .toUpperCase()
      .replace('WINPARI:BOOK:', '')
      .replace(/[^A-Z0-9]/g, '');
    const st = loadServerState();
    const booking = st.bookingCodes?.[clean];
    if (!booking) {
      res.status(404).json({ error: 'Booking code not found' });
      return;
    }
    res.json({ ok: true, booking });
  });

  // --- Abliner Payment Gateway Integration (USSD Push for TZ/UG, Mastercard for all countries) ---
  const ABLINER_BASE_URL = 'https://abliner.net/api/v1';

  const buildAblinerHeaders = (
    rawBody: string,
    idempotencyKey?: string,
    includeJsonContentType = true
  ): Record<string, string> => {
    const apiKey = cleanEnvKey('ABLINER_API_KEY');
    const secret = cleanEnvKey('ABLINER_WEBHOOK_SECRET');
    const ts = String(Math.floor(Date.now() / 1000));
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'x-abliner-timestamp': ts,
    };
    if (includeJsonContentType) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    if (secret) {
      headers['x-abliner-signature'] = crypto
        .createHmac('sha256', secret)
        .update(`${ts}.${rawBody}`)
        .digest('hex');
    }
    return headers;
  };

  const validateSafeHttpsUrl = (rawUrl: unknown): string | null => {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:') return null;
      return parsed.href.slice(0, 1024);
    } catch {
      return null;
    }
  };

  const resolvePublicCallbackUrl = (req: Request): string | null => {
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl) {
      try {
        const parsed = new URL(appUrl);
        if (parsed.protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(parsed.hostname)) {
          return `${parsed.origin}/api/payments/webhook`;
        }
      } catch {
        // fallback to request headers
      }
    }
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (proto === 'https' && host && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
      return `https://${host}/api/payments/webhook`;
    }
    return null;
  };

  const verifyAblinerWebhookSignature = (req: Request): boolean => {
    const secret = cleanEnvKey('ABLINER_WEBHOOK_SECRET');
    if (!secret) return false;
    const tsHeader = String(
      req.headers['x-webhook-timestamp'] || req.headers['x-abliner-timestamp'] || ''
    ).trim();
    const sigHeader = String(
      req.headers['x-webhook-signature'] || req.headers['x-abliner-signature'] || ''
    )
      .trim()
      .toLowerCase();
    if (!tsHeader || !sigHeader || !/^[a-f0-9]{64}$/.test(sigHeader)) return false;

    const tsSec = Number(tsHeader);
    if (!Number.isFinite(tsSec) || Math.abs(Math.floor(Date.now() / 1000) - tsSec) > 300) {
      return false;
    }
    const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body || {});
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(`${tsHeader}.${rawBody}`)
      .digest('hex');

    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(sigHeader, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  const resolveAblinerOutcome = (rawStatus: string, eventName = ''): 'completed' | 'failed' | 'pending' => {
    const stLower = rawStatus.trim().toLowerCase();
    const evLower = eventName.trim().toLowerCase();
    if (
      stLower === 'completed' ||
      stLower === 'complete' ||
      stLower === 'success' ||
      stLower === 'successful' ||
      stLower === 'succeeded' ||
      stLower === 'paid' ||
      stLower === 'settled' ||
      evLower === 'transaction.completed' ||
      evLower === 'transaction.succeeded' ||
      evLower === 'deposit.completed' ||
      evLower === 'payment.completed'
    ) {
      return 'completed';
    }
    if (
      stLower === 'failed' ||
      stLower === 'fail' ||
      stLower === 'cancelled' ||
      stLower === 'canceled' ||
      stLower === 'expired' ||
      stLower === 'rejected' ||
      stLower === 'declined' ||
      stLower === 'error' ||
      stLower === 'insufficient_funds' ||
      stLower === 'insufficient' ||
      stLower === 'no_funds' ||
      evLower === 'transaction.failed' ||
      evLower === 'deposit.failed' ||
      evLower === 'payment.failed'
    ) {
      return 'failed';
    }
    return 'pending';
  };

  const classifyPaymentFailure = (
    rawStatus: string,
    rawReason = '',
    httpStatus = 0
  ): { code: PaymentFailureCode; message: string } => {
    const combined = `${rawStatus} ${rawReason}`.trim().toLowerCase();
    if (
      httpStatus === 402 ||
      /insufficient|no[\s_-]*fund|low[\s_-]*balance|not[\s_-]*enough|balance[\s_-]*too[\s_-]*low|exceeds?[\s_-]*balance|nsf|hauna salio|salio halitoshi/.test(combined)
    ) {
      return {
        code: 'insufficient_funds',
        message: 'Insufficient funds on your account. Please top up your mobile wallet or card and try again.',
      };
    }
    if (/cancel|abort|user[\s_-]*denied|rejected[\s_-]*by[\s_-]*user|stopped|dismissed|imeghairiwa/.test(combined)) {
      return {
        code: 'cancelled',
        message: 'Payment was cancelled before completion. No money was deducted.',
      };
    }
    if (/timed?[\s_-]*out|timeout/.test(combined)) {
      return {
        code: 'timeout',
        message: 'Payment confirmation timed out. Please try again.',
      };
    }
    if (/expire/.test(combined)) {
      return {
        code: 'expired',
        message: 'Payment request expired before it was confirmed. Please start a new deposit.',
      };
    }
    if (/invalid[\s_-]*card|expired[\s_-]*card|bad[\s_-]*card|cvv|cvc|security[\s_-]*code|wrong[\s_-]*pin|invalid[\s_-]*pin|incorrect[\s_-]*pin/.test(combined)) {
      return {
        code: 'invalid_card',
        message: 'Your card details or PIN were rejected. Please verify them and try again.',
      };
    }
    if (/decline|do[\s_-]*not[\s_-]*honor|blocked|restricted|fraud|reject/.test(combined)) {
      return {
        code: 'declined',
        message: 'Transaction was declined by your bank or mobile provider. Please try another method or contact your provider.',
      };
    }
    const cleanSnippet = rawReason.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    return {
      code: 'gateway_error',
      message: cleanSnippet || 'Deposit failed. Please check your account balance and try again.',
    };
  };

  const recordPaymentFailureNotification = (
    st: ServerPersistState,
    intent: typeof st.paymentIntents[number],
    code: PaymentFailureCode,
    reason: string
  ) => {
    const target =
      (intent.userId && intent.userId !== 'guest' ? st.userSnapshots[intent.userId] : undefined) ??
      (intent.phone
        ? Object.values(st.userSnapshots).find((u) => String(u.phone || '') === intent.phone)
        : undefined) ??
      null;
    if (!target || typeof target !== 'object') return;
    const nowIso = new Date().toISOString();
    const notifs = Array.isArray(target.notifications) ? (target.notifications as Array<Record<string, unknown>>) : [];
    const title =
      code === 'insufficient_funds'
        ? 'Deposit Failed — Insufficient Funds'
        : code === 'cancelled'
          ? 'Deposit Cancelled'
          : code === 'declined'
            ? 'Deposit Declined'
            : code === 'expired' || code === 'timeout'
              ? 'Deposit Timed Out'
              : 'Deposit Failed';
    notifs.unshift({
      id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
      title,
      body: `${intent.currency} ${intent.amount.toLocaleString()} (${intent.txRef}): ${reason}`,
      type: 'wallet',
      read: false,
      createdAt: nowIso,
    });
    target.notifications = notifs.slice(0, 60);
    bumpUserServerVersion(target);
  };

  const creditCompletedPaymentIntent = (
    st: ServerPersistState,
    intent: typeof st.paymentIntents[number],
    description: string,
    notifTitle: string
  ): { credited: boolean; bonusAwarded: number; target: Record<string, unknown> | null } => {
    const target =
      (intent.userId && intent.userId !== 'guest' ? st.userSnapshots[intent.userId] : undefined) ??
      (intent.phone
        ? Object.values(st.userSnapshots).find((u) => String(u.phone || '') === intent.phone)
        : undefined) ??
      null;

    if (st.claimedRefs[intent.txRef]) {
      return { credited: false, bonusAwarded: 0, target };
    }

    const nowIso = new Date().toISOString();
    st.claimedRefs[intent.txRef] = { userId: intent.userId, amount: intent.amount, claimedAt: nowIso };
    if (!target || typeof target !== 'object') {
      return { credited: false, bonusAwarded: 0, target: null };
    }

    const targetCurr = String(
      target.currency || (target.wallet as Record<string, unknown> | undefined)?.currency || intent.currency
    ).toUpperCase();
    const wallet = (target.wallet as Record<string, unknown> | undefined) || {
      balance: 0,
      bonusBalance: 0,
      lockedBalance: 0,
      currency: targetCurr,
      withdrawalUnlocked: true,
    };
    const creditAmt =
      targetCurr === intent.currency.toUpperCase()
        ? intent.amount
        : CurrencyConverter.convert(intent.amount, intent.currency, targetCurr);
    const before = Number(wallet.balance || 0);
    const after = Math.round((before + creditAmt) * 100) / 100;
    wallet.balance = after;
    wallet.withdrawalUnlocked = true;
    target.wallet = wallet;

    const stmts = Array.isArray(target.statements) ? (target.statements as Array<Record<string, unknown>>) : [];
    stmts.unshift({
      id: `st-${crypto.randomBytes(5).toString('hex')}`,
      type: 'deposit',
      amount: creditAmt,
      balanceBefore: before,
      balanceAfter: after,
      reference: intent.txRef,
      description,
      createdAt: nowIso,
    });

    let bonusAwarded = 0;
    const cleanPromo = String(intent.promoCode || '').trim().toUpperCase();
    const activeCampaigns = (st.promoCampaigns || []).filter((c) => c.active !== false);
    const depositCount = stmts.filter((s) => s.type === 'deposit').length;
    const matchedCampaign =
      (cleanPromo ? activeCampaigns.find((c) => c.code === cleanPromo) : undefined) ??
      (depositCount === 1 ? activeCampaigns[0] : undefined);
    const campaign =
      matchedCampaign &&
      (matchedCampaign.maxRedemptions == null ||
        (matchedCampaign.redemptionsCount ?? 0) < matchedCampaign.maxRedemptions)
        ? matchedCampaign
        : undefined;

    const minDepLocal = campaign ? CurrencyConverter.convertFromTzs(campaign.minDeposit, targetCurr) : 0;
    const maxBonusLocal = campaign ? CurrencyConverter.convertFromTzs(campaign.maxBonus, targetCurr) : 0;
    if (campaign && creditAmt >= minDepLocal) {
      bonusAwarded = Math.min(maxBonusLocal, Math.round(((creditAmt * campaign.matchPct) / 100) * 100) / 100);
      if (bonusAwarded > 0) {
        wallet.bonusBalance = Math.round((Number(wallet.bonusBalance || 0) + bonusAwarded) * 100) / 100;
        const bpList = Array.isArray(target.bonusProgress) ? (target.bonusProgress as Array<Record<string, unknown>>) : [];
        bpList.unshift({
          id: `bp-${crypto.randomBytes(5).toString('hex')}`,
          code: campaign.code,
          title: campaign.title,
          bonusAmount: bonusAwarded,
          currency: targetCurr,
          rolloverRequired: Math.round(bonusAwarded * campaign.rolloverMultiple * 100) / 100,
          rolloverCompleted: 0,
          status: 'active',
          expiresAt: new Date(Date.now() + campaign.validDays * 86_400_000).toISOString(),
        });
        target.bonusProgress = bpList;
        campaign.redemptionsCount = (campaign.redemptionsCount ?? 0) + 1;
        stmts.unshift({
          id: `st-${crypto.randomBytes(5).toString('hex')}`,
          type: 'bonus_credit',
          amount: bonusAwarded,
          balanceBefore: after,
          balanceAfter: after,
          reference: campaign.code,
          description: campaign.title,
          createdAt: nowIso,
        });
      }
    }

    target.statements = stmts.slice(0, 150);

    const notifs = Array.isArray(target.notifications) ? (target.notifications as Array<Record<string, unknown>>) : [];
    if (bonusAwarded > 0 && campaign) {
      notifs.unshift({
        id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
        title: 'Bonus Credited!',
        body: `You received ${targetCurr} ${bonusAwarded.toLocaleString()} from ${campaign.title}.`,
        type: 'bonus',
        read: false,
        createdAt: nowIso,
      });
    }
    notifs.unshift({
      id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
      title: notifTitle,
      body: `${targetCurr} ${creditAmt.toLocaleString()} credited to your balance (${intent.txRef}).`,
      type: 'wallet',
      read: false,
      createdAt: nowIso,
    });
    target.notifications = notifs.slice(0, 60);
    bumpUserServerVersion(target);
    return { credited: true, bonusAwarded, target };
  };

  const handleAblinerDeposit = async (req: Request, res: Response) => {
    const stCheck = loadServerState();
    const authDep = getBearerAuth(req);
    const depRoles = resolveActorRoles(authDep, stCheck);
    if (stCheck.controls.maintenanceMode && !depRoles.some((r) => ADMIN_STAFF_ROLES.includes(r as StaffRole))) {
      res.status(503).json({ error: stCheck.controls.maintenanceMessage || 'Platform is undergoing scheduled maintenance.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (authDep && body.userId && String(body.userId) !== authDep.uid) {
      res.status(403).json({ error: 'Authenticated session mismatch' });
      return;
    }

    const rawAmount = Number(body.amount || 0);
    const wholeAmount = Math.round(rawAmount);
    const countryInput = String(body.country || '').trim().toUpperCase();
    const currencyInput = String(body.currency || '').trim().toUpperCase();
    const promoCode = String(body.promoCode || '').trim().toUpperCase().slice(0, 24) || null;
    const countrySpec = countryInput
      ? getCountryByCode(countryInput)
      : getCountryByCurrency(currencyInput || 'USD');
    const effectiveCurrency =
      currencyInput && SUPPORTED_CURRENCIES.some((c) => c.code === currencyInput)
        ? currencyInput
        : countrySpec.currency;

    const requestedMethod: 'ussd' | 'card' =
      String(body.method || 'ussd').trim().toLowerCase() === 'card' ? 'card' : 'ussd';

    if ((stCheck.controls.disabledCountries || []).includes(countrySpec.code)) {
      res.status(403).json({ error: `Deposits in ${countrySpec.countryName} are temporarily disabled.` });
      return;
    }
    if ((stCheck.controls.disabledPaymentMethods || []).includes(requestedMethod)) {
      res.status(403).json({
        error: `Payment method (${requestedMethod === 'card' ? 'Mastercard / Card' : 'Mobile Money'}) is temporarily disabled.`,
      });
      return;
    }
    const reqUid = authDep?.uid || String(body.userId || '');
    if (reqUid && isUserSuspended(stCheck.userSnapshots[reqUid])) {
      res.status(403).json({ error: 'Your account is suspended.' });
      return;
    }

    // Strict country enforcement: only Tanzania (TZ) & Uganda (UG) support USSD Push; all others Mastercard only
    if (requestedMethod === 'ussd' && !PaymentRouting.supportsUssdPush(countrySpec.code)) {
      res.status(400).json({
        error: `USSD Push is available in Tanzania and Uganda only. For ${countrySpec.countryName}, use Mastercard.`,
      });
      return;
    }

    const presetLimits = DEFAULT_COUNTRY_LIMITS[countrySpec.code];
    const limits =
      presetLimits && effectiveCurrency === countrySpec.currency
        ? presetLimits
        : CurrencyConverter.limitsForCurrency(effectiveCurrency);
    if (!Number.isFinite(rawAmount) || wholeAmount < limits.minDeposit || wholeAmount > limits.maxDeposit) {
      res.status(400).json({
        error: `Amount must be between ${effectiveCurrency} ${limits.minDeposit.toLocaleString()} and ${limits.maxDeposit.toLocaleString()}`,
      });
      return;
    }

    const rawPhone = String(body.phone || '');
    const normalizedPhone = CountryHelper.normalizePhoneForCountry(rawPhone, countrySpec) || rawPhone.replace(/\D/g, '');
    if (requestedMethod === 'ussd') {
      const validUssdPhone =
        countrySpec.code === 'TZ'
          ? /^255[67]\d{8}$/.test(normalizedPhone)
          : /^2567\d{8}$/.test(normalizedPhone);
      if (!validUssdPhone) {
        res.status(400).json({
          error: `Enter a valid ${countrySpec.countryName} phone number for USSD Push`,
        });
        return;
      }
    }

    const userId = authDep ? authDep.uid : String(body.userId || 'guest').slice(0, 64);
    const sanitizedCardLast4 =
      requestedMethod === 'card' && typeof body.cardLast4 === 'string' && /^\d{4}$/.test(body.cardLast4.trim())
        ? body.cardLast4.trim()
        : null;
    const sanitizedCardBrand =
      requestedMethod === 'card' && typeof body.cardBrand === 'string'
        ? body.cardBrand.trim().slice(0, 24)
        : null;
    if (requestedMethod === 'card' && body.cardLast4 && !sanitizedCardLast4) {
      res.status(400).json({
        error: 'Invalid card details provided. Please check your card number and try again.',
        failureCode: 'invalid_card',
        failureReason: 'Invalid card details provided. Please check your card number and try again.',
      });
      return;
    }

    const network =
      requestedMethod === 'card'
        ? sanitizedCardBrand
          ? `${sanitizedCardBrand}${sanitizedCardLast4 ? ` •••• ${sanitizedCardLast4}` : ''}`
          : 'Mastercard / Visa'
        : String(body.network || (countrySpec.code === 'UG' ? 'MTN / Airtel UG' : 'M-Pesa / Mixx / Airtel')).slice(0, 64);

    // Abliner mobile money supports TZS/UGX; Abliner card supports TZS/UGX/USD
    const gatewayCurrency =
      requestedMethod === 'ussd'
        ? countrySpec.code === 'UG'
          ? 'UGX'
          : 'TZS'
        : effectiveCurrency === 'TZS' || effectiveCurrency === 'UGX' || effectiveCurrency === 'USD'
          ? effectiveCurrency
          : 'USD';
    const gatewayAmount =
      effectiveCurrency === gatewayCurrency
        ? wholeAmount
        : Math.max(gatewayCurrency === 'USD' ? 1 : 500, CurrencyConverter.convert(wholeAmount, effectiveCurrency, gatewayCurrency));

    const txRef = `WP${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const ablinerApiKey = cleanEnvKey('ABLINER_API_KEY');
    const liveGateway = Boolean(ablinerApiKey);

    let paymentUrl: string | null = null;
    let providerRef: string | null = null;
    let providerStatus: string | null = liveGateway ? 'pending' : 'sandbox_pending';

    if (liveGateway) {
      try {
        const callbackUrl = resolvePublicCallbackUrl(req);
        const ablinerPayload: Record<string, unknown> = {
          amount: gatewayAmount,
          method: requestedMethod === 'card' ? 'card' : 'mobile',
          currency: gatewayCurrency,
          reference: txRef,
        };
        if (requestedMethod === 'ussd') {
          ablinerPayload.phone = normalizedPhone;
        }
        if (callbackUrl) {
          ablinerPayload.callback_url = callbackUrl;
        }
        const rawPayload = JSON.stringify(ablinerPayload);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        try {
          const ablinerRes = await fetch(`${ABLINER_BASE_URL}/deposits`, {
            method: 'POST',
            headers: buildAblinerHeaders(rawPayload, txRef),
            body: rawPayload,
            signal: controller.signal,
          });
          const ablinerText = await ablinerRes.text();
          let ablinerJson: Record<string, unknown> = {};
          if (ablinerText && !ablinerText.trimStart().startsWith('<')) {
            try {
              ablinerJson = JSON.parse(ablinerText) as Record<string, unknown>;
            } catch {
              ablinerJson = {};
            }
          }
          if (!ablinerRes.ok) {
            const snippet = ablinerText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
            const rawErrMsg = String(
              ablinerJson.message || ablinerJson.error || ablinerJson.reason || snippet || `Abliner HTTP ${ablinerRes.status}`
            );
            const classified = classifyPaymentFailure(String(ablinerJson.code || ablinerJson.status || ''), rawErrMsg, ablinerRes.status);
            const httpOut =
              classified.code === 'insufficient_funds'
                ? 402
                : classified.code === 'invalid_card'
                  ? 400
                  : 502;
            const stFail = loadServerState();
            const failedIntent: typeof stFail.paymentIntents[number] = {
              txRef,
              userId,
              phone: normalizedPhone,
              amount: wholeAmount,
              country: countrySpec.code,
              currency: effectiveCurrency,
              gatewayAmount,
              gatewayCurrency,
              promoCode,
              method: requestedMethod,
              cardBrand: sanitizedCardBrand,
              cardLast4: sanitizedCardLast4,
              gateway: 'ABLINER',
              network,
              status: 'failed',
              failureCode: classified.code,
              failureReason: classified.message,
              paymentUrl: null,
              providerRef: null,
              providerStatus: String(ablinerJson.status || `http_${ablinerRes.status}`),
              createdAt: new Date().toISOString(),
              completedAt: new Date().toISOString(),
            };
            stFail.paymentIntents.unshift(failedIntent);
            if (stFail.paymentIntents.length > 200) stFail.paymentIntents.length = 200;
            recordPaymentFailureNotification(stFail, failedIntent, classified.code, classified.message);
            saveServerState();
            res.status(httpOut).json({
              ok: false,
              error: classified.message,
              failureCode: classified.code,
              failureReason: classified.message,
              intent: failedIntent,
            });
            return;
          }
          const dataObj = ((ablinerJson.data as Record<string, unknown>) || ablinerJson) as Record<string, unknown>;
          const rawProvId = dataObj.id ?? dataObj.transaction_id ?? dataObj.tx_id;
          providerRef = rawProvId ? String(rawProvId) : null;
          providerStatus = dataObj.status ? String(dataObj.status) : 'pending';
          paymentUrl = validateSafeHttpsUrl(
            dataObj.payment_url ?? dataObj.checkout_url ?? dataObj.redirect_url ?? dataObj.url
          );
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const classified = classifyPaymentFailure(
          isAbort ? 'timeout' : 'error',
          err instanceof Error ? err.message : 'Payment gateway unavailable'
        );
        res.status(502).json({
          ok: false,
          error: classified.message,
          failureCode: classified.code,
          failureReason: classified.message,
        });
        return;
      }
    }

    const st = loadServerState();
    const intent: typeof st.paymentIntents[number] = {
      txRef,
      userId,
      phone: normalizedPhone,
      amount: wholeAmount,
      country: countrySpec.code,
      currency: effectiveCurrency,
      gatewayAmount,
      gatewayCurrency,
      promoCode,
      method: requestedMethod,
      cardBrand: sanitizedCardBrand,
      cardLast4: sanitizedCardLast4,
      gateway: 'ABLINER',
      network,
      status: 'pending',
      failureCode: null,
      failureReason: null,
      paymentUrl,
      providerRef,
      providerStatus,
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    st.paymentIntents.unshift(intent);
    if (st.paymentIntents.length > 200) st.paymentIntents.length = 200;
    saveServerState();

    const message =
      requestedMethod === 'card'
        ? liveGateway && paymentUrl
          ? `Card checkout started for ${effectiveCurrency} ${wholeAmount.toLocaleString()}. Complete 3D-Secure verification to finish.`
          : `Card payment request submitted for ${effectiveCurrency} ${wholeAmount.toLocaleString()} (${txRef}).`
        : `USSD Push sent to ${normalizedPhone} for ${effectiveCurrency} ${wholeAmount.toLocaleString()}. Enter your PIN to confirm.`;

    res.json({ ok: true, intent, liveGateway, message });
  };

  app.post('/api/payments/deposit', handleAblinerDeposit);
  app.post('/api/payments/stk-push', handleAblinerDeposit);

  app.post('/api/payments/webhook', (req, res) => {
    const hasSecret = Boolean(cleanEnvKey('ABLINER_WEBHOOK_SECRET'));
    const liveGateway = Boolean(cleanEnvKey('ABLINER_API_KEY'));
    const isProd = process.env.NODE_ENV === 'production';

    if (hasSecret) {
      if (!verifyAblinerWebhookSignature(req)) {
        res.status(401).json({ error: 'Invalid Abliner webhook signature' });
        return;
      }
    } else if (liveGateway || isProd) {
      res.status(401).json({ error: 'ABLINER_WEBHOOK_SECRET required for payment webhook confirmation' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const dataObj = (body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : {}) as Record<string, unknown>;
    const txRef = String(body.txRef || dataObj.reference || body.reference || '').trim();
    const providerId = String(dataObj.id || body.id || '').trim();
    const eventName = String(body.event || '').toLowerCase();
    const rawStatus = String(body.status || dataObj.status || '').trim().toLowerCase();

    const st = loadServerState();
    const intent = st.paymentIntents.find(
      (p) => (txRef && p.txRef === txRef) || (providerId && p.providerRef === providerId)
    );
    if (!intent) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }

    if (intent.status !== 'pending') {
      res.json({ ok: true, intent, duplicate: true });
      return;
    }

    const outcome = resolveAblinerOutcome(rawStatus, eventName);
    intent.providerStatus = rawStatus || eventName || intent.providerStatus;
    if (outcome === 'pending') {
      saveServerState();
      res.json({ ok: true, intent });
      return;
    }

    intent.status = outcome;
    intent.completedAt = new Date().toISOString();

    if (outcome === 'completed') {
      intent.failureCode = null;
      intent.failureReason = null;
      const desc =
        intent.method === 'card'
          ? `Card Deposit${intent.cardLast4 ? ` (•••• ${intent.cardLast4})` : ''}`
          : `Mobile Money Deposit (${intent.network})`;
      creditCompletedPaymentIntent(st, intent, desc, 'Deposit Successful');
    } else if (outcome === 'failed') {
      const rawReason = String(
        body.reason ||
          body.failureReason ||
          body.failure_reason ||
          body.message ||
          body.error ||
          dataObj.reason ||
          dataObj.failure_reason ||
          dataObj.status_reason ||
          dataObj.error ||
          dataObj.message ||
          ''
      );
      const classified = classifyPaymentFailure(rawStatus || String(body.failureCode || ''), rawReason);
      intent.failureCode = classified.code;
      intent.failureReason = classified.message;
      recordPaymentFailureNotification(st, intent, classified.code, classified.message);
    }

    saveServerState();
    res.json({ ok: true, intent });
  });

  app.get('/api/payments/status/:txRef', async (req, res) => {
    const st = loadServerState();
    const intent = st.paymentIntents.find((p) => p.txRef === req.params.txRef);
    if (!intent) {
      res.status(404).json({ error: 'Not found' });
      return;
    }

    const auth = getBearerAuth(req);
    if (auth && intent.userId !== 'guest' && auth.uid !== intent.userId && !isAdminAuth(auth)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const liveGateway = Boolean(cleanEnvKey('ABLINER_API_KEY'));
    let bonusAwarded = 0;

    if (intent.status === 'pending' && liveGateway) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const ablinerRes = await fetch(`${ABLINER_BASE_URL}/transactions?limit=30`, {
            headers: buildAblinerHeaders('', undefined, false),
            signal: controller.signal,
          });
          if (ablinerRes.ok) {
            const ablinerText = await ablinerRes.text();
            let parsed: unknown = {};
            if (ablinerText && !ablinerText.trimStart().startsWith('<')) {
              try {
                parsed = JSON.parse(ablinerText);
              } catch {
                parsed = {};
              }
            }
            const parsedObj = (parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}) as Record<string, unknown>;
            const txList = Array.isArray(parsed)
              ? (parsed as Array<Record<string, unknown>>)
              : Array.isArray(parsedObj.data)
                ? (parsedObj.data as Array<Record<string, unknown>>)
                : Array.isArray(parsedObj.transactions)
                  ? (parsedObj.transactions as Array<Record<string, unknown>>)
                  : [];
            const match = txList.find(
              (tx) =>
                (intent.providerRef && String(tx.id || '') === intent.providerRef) ||
                String(tx.reference || '') === intent.txRef
            );
            if (match) {
              const stStr = String(match.status || '').toLowerCase();
              intent.providerStatus = stStr;
              const outcome = resolveAblinerOutcome(stStr);
              if (outcome === 'completed') {
                intent.status = 'completed';
                intent.failureCode = null;
                intent.failureReason = null;
                intent.completedAt = new Date().toISOString();
                const desc =
                  intent.method === 'card'
                    ? `Card Deposit${intent.cardLast4 ? ` (•••• ${intent.cardLast4})` : ''}`
                    : `Mobile Money Deposit (${intent.network})`;
                const creditRes = creditCompletedPaymentIntent(st, intent, desc, 'Deposit Successful');
                bonusAwarded = creditRes.bonusAwarded;
                saveServerState();
              } else if (outcome === 'failed') {
                const rawReason = String(
                  match.failure_reason ||
                    match.reason ||
                    match.status_reason ||
                    match.error ||
                    match.message ||
                    match.description ||
                    ''
                );
                const classified = classifyPaymentFailure(stStr, rawReason);
                intent.status = 'failed';
                intent.failureCode = classified.code;
                intent.failureReason = classified.message;
                intent.completedAt = new Date().toISOString();
                recordPaymentFailureNotification(st, intent, classified.code, classified.message);
                saveServerState();
              }
            }
          }
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // ignore transient Abliner poll failure
      }
    }

    const creditedOnServer = Boolean(st.claimedRefs[intent.txRef]);
    const rawSnap = auth && auth.uid === intent.userId ? st.userSnapshots[auth.uid] : null;
    const snapshot = rawSnap ? { ...rawSnap, pinHash: undefined } : null;
    res.json({ intent, liveGateway, creditedOnServer, bonusAwarded, snapshot });
  });

  // --- Public Platform Config, Promos & Jackpot Pools ---
  app.get('/api/site/config', (_req, res) => {
    const st = loadServerState();
    res.json({
      ok: true,
      config: buildPublicSiteConfig(st),
      promos: st.promoCampaigns.filter((p) => p.active !== false),
      jackpotPools: st.jackpotConfigs,
    });
  });

  app.get('/api/promos', (_req, res) => {
    const st = loadServerState();
    res.json({ ok: true, promos: st.promoCampaigns.filter((p) => p.active !== false) });
  });

  app.get('/api/jackpot/pools', (_req, res) => {
    const st = loadServerState();
    res.json({ ok: true, pools: st.jackpotConfigs });
  });

  // --- Jackpot Pool Submissions ---
  app.get('/api/jackpot/entries', (_req, res) => {
    const st = loadServerState();
    res.json({ entries: st.jackpotSubmissions.slice(0, 30) });
  });

  app.post('/api/jackpot/submit', (req, res) => {
    const st = loadServerState();
    if (st.controls.maintenanceMode) {
      res.status(503).json({ error: st.controls.maintenanceMessage || 'Platform is undergoing scheduled maintenance.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const userId = String(body.userId || 'guest');
    if (isUserSuspended(st.userSnapshots[userId])) {
      res.status(403).json({ error: 'Your account is suspended.' });
      return;
    }
    const phoneMask = String(body.phoneMask || 'WinPari Player');
    const poolId = String(body.poolId || 'jp-13-midweek');
    const poolCfg = st.jackpotConfigs.find((p) => p.id === poolId);
    if (poolCfg && poolCfg.status !== 'open') {
      res.status(409).json({ error: 'This Jackpot pool is currently closed.' });
      return;
    }
    const stake = Number(body.stake || 1000);
    const picks = (body.picks || {}) as Record<string, string>;
    if (Object.keys(picks).length < 5) {
      res.status(400).json({ error: 'Pick all Jackpot fixtures first' });
      return;
    }
    const entry = {
      id: `jp-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId,
      phoneMask,
      poolId,
      picks,
      stake,
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    };
    st.jackpotSubmissions.unshift(entry);
    if (st.jackpotSubmissions.length > 200) st.jackpotSubmissions.length = 200;
    saveServerState();
    res.json({ ok: true, entry });
  });

  // --- Support Ticketing (#48) ---
  app.get('/api/support/tickets', (req, res) => {
    const auth = getBearerAuth(req);
    const st = loadServerState();
    const isStaff = isAdminAuth(auth);
    if (isStaff && req.query.all === '1') {
      res.json({ tickets: st.supportTickets });
      return;
    }
    const uid = auth?.uid || String(req.query.userId || '');
    const tickets = st.supportTickets.filter((t) => !uid || t.userId === uid);
    res.json({ tickets: tickets.slice(0, 40) });
  });

  app.post('/api/support/tickets', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const subject = String(body.subject || '').trim().slice(0, 120);
    const category = String(body.category || 'general').slice(0, 40);
    const message = String(body.message || '').trim().slice(0, 1000);
    const userId = String(body.userId || 'guest');
    const userPhone = String(body.userPhone || 'Guest');
    if (!subject || !message) {
      res.status(400).json({ error: 'Enter a subject and message' });
      return;
    }
    const now = new Date().toISOString();
    const st = loadServerState();
    const ticket = {
      id: `SUP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      userId,
      userPhone,
      subject,
      category,
      status: 'open' as const,
      messages: [{ sender: 'user' as const, text: message, createdAt: now }],
      createdAt: now,
      updatedAt: now,
    };
    st.supportTickets.unshift(ticket);
    if (st.supportTickets.length > 250) st.supportTickets.length = 250;
    saveServerState();
    res.json({ ok: true, ticket });
  });

  app.post('/api/support/tickets/:id/reply', (req, res) => {
    const auth = getBearerAuth(req);
    const body = (req.body || {}) as Record<string, unknown>;
    const text = String(body.message || '').trim().slice(0, 1000);
    const isStaff = isAdminAuth(auth);
    const sender = isStaff && body.asAgent ? 'agent' : 'user';
    if (!text) {
      res.status(400).json({ error: 'Enter a reply message' });
      return;
    }
    const st = loadServerState();
    const ticket = st.supportTickets.find((t) => t.id === req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    if (sender === 'user' && auth && ticket.userId !== 'guest' && ticket.userId !== auth.uid && !isStaff) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const now = new Date().toISOString();
    ticket.messages.push({ sender, text, createdAt: now });
    if (sender === 'agent') {
      ticket.status = body.close ? 'closed' : 'answered';
    } else if (ticket.status === 'answered') {
      ticket.status = 'open';
    }
    ticket.updatedAt = now;
    saveServerState();
    res.json({ ok: true, ticket });
  });

  app.post('/api/support/tickets/:id/status', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'support', 'finance', 'trader']);
    if (!ctx) return;
    const { st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const nextStatus = String(body.status || '').toLowerCase();
    if (!['open', 'answered', 'closed'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid ticket status' });
      return;
    }
    const ticket = st.supportTickets.find((t) => t.id === req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    ticket.status = nextStatus as 'open' | 'answered' | 'closed';
    ticket.updatedAt = new Date().toISOString();
    saveServerState();
    res.json({ ok: true, ticket });
  });

  // --- Admin Controls, Announcements, Risk Insights & Audit (#41, #42, #43, #45, #46, #49) ---
  app.get('/api/sportsbook/announcements', (_req, res) => {
    const st = loadServerState();
    const now = Date.now();
    const active = st.announcements.filter((a) => {
      if (!a.active) return false;
      const s = Date.parse(a.startsAt);
      const e = Date.parse(a.endsAt);
      return (Number.isNaN(s) || s <= now) && (Number.isNaN(e) || e >= now);
    });
    res.json({ announcements: active, all: st.announcements });
  });

  app.get('/api/admin/insights', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader', 'finance', 'support']);
    if (!ctx) return;
    const { st, roles } = ctx;
    res.json({
      insights: computeAdminInsights(),
      controls: st.controls,
      announcements: st.announcements,
      supportTickets: st.supportTickets.slice(0, 40),
      promoCampaigns: st.promoCampaigns,
      jackpotConfigs: st.jackpotConfigs,
      actorRoles: roles,
    });
  });

  // --- #3 & #4 Full User Management & Role-Based Staff Access (RBAC) ---
  app.get('/api/admin/users', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader', 'finance', 'support']);
    if (!ctx) return;
    const { st } = ctx;
    const users = Object.values(st.userSnapshots).map((snap) => {
      const wallet = (snap.wallet as Record<string, unknown> | undefined) || {};
      const vouchers = Array.isArray(snap.vouchers) ? (snap.vouchers as Array<Record<string, unknown>>) : [];
      const bets = Array.isArray(snap.bets) ? snap.bets : [];
      const statements = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
      const kyc = (snap.kyc as Record<string, unknown> | undefined) || {};
      const totalDepositedNative = statements
        .filter((s) => s.type === 'deposit')
        .reduce((sum, s) => sum + Math.abs(Number(s.amount || 0)), 0);
      const depositsCount = statements.filter((s) => s.type === 'deposit').length;
      const phoneStr = String(snap.phone || '');
      const rolesArr = Array.isArray(snap.roles) ? snap.roles.map(String) : ['user'];
      if (phoneStr === '255626615508' && !rolesArr.includes('admin')) rolesArr.push('admin');
      return {
        userId: String(snap.id || ''),
        phone: phoneStr,
        country: String(snap.country || 'US'),
        currency: String(snap.currency || wallet.currency || 'USD').toUpperCase(),
        balance: Number(wallet.balance || 0),
        bonusBalance: Number(wallet.bonusBalance || 0),
        activeVouchers: vouchers.filter((v) => !v.used).length,
        betsCount: bets.length,
        totalDepositedNative: Math.round(totalDepositedNative * 100) / 100,
        depositsCount,
        kycStatus: String(kyc.kycStatus || wallet.kycStatus || 'not_verified'),
        roles: rolesArr,
        suspended: snap.suspended === true,
        suspensionReason: snap.suspensionReason ? String(snap.suspensionReason) : null,
        createdAt: String(snap.createdAt || ''),
      };
    });
    res.json({ users });
  });

  app.get('/api/admin/users/:userId/detail', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader', 'finance', 'support']);
    if (!ctx) return;
    const { st } = ctx;
    const snap = st.userSnapshots[req.params.userId] as Record<string, unknown> | undefined;
    if (!snap) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const wallet = (snap.wallet as Record<string, unknown> | undefined) || {};
    const bets = Array.isArray(snap.bets) ? snap.bets.slice(0, 50) : [];
    const statements = Array.isArray(snap.statements) ? snap.statements.slice(0, 40) : [];
    const vouchers = Array.isArray(snap.vouchers) ? snap.vouchers.slice(0, 20) : [];
    const kyc = (snap.kyc as Record<string, unknown> | undefined) || {};
    const sessions = st.sessions.filter((s) => s.userId === req.params.userId).slice(0, 12);
    const paymentIntents = st.paymentIntents.filter((p) => p.userId === req.params.userId).slice(0, 20);
    res.json({
      ok: true,
      user: {
        userId: String(snap.id || ''),
        phone: String(snap.phone || ''),
        country: String(snap.country || 'US'),
        currency: String(snap.currency || wallet.currency || 'USD').toUpperCase(),
        balance: Number(wallet.balance || 0),
        bonusBalance: Number(wallet.bonusBalance || 0),
        roles: Array.isArray(snap.roles) ? snap.roles : ['user'],
        suspended: snap.suspended === true,
        suspensionReason: snap.suspensionReason ?? null,
        kyc,
        createdAt: String(snap.createdAt || ''),
      },
      bets,
      statements,
      vouchers,
      sessions,
      paymentIntents,
    });
  });

  app.get('/api/admin/bets', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader', 'finance', 'support']);
    if (!ctx) return;
    const { st } = ctx;
    const statusFilter = String(req.query.status || 'all').trim().toLowerCase();
    const query = String(req.query.q || '').trim().toLowerCase();
    const rawLimit = Number(req.query.limit || 300);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), 1000) : 300;

    let pendingCount = 0;
    let wonCount = 0;
    let lostCount = 0;
    let voidCount = 0;
    let cashedOutCount = 0;
    let totalStakedUsd = 0;
    let totalPaidOutUsd = 0;
    let pendingLiabilityUsd = 0;

    const rows: Array<{
      id: string;
      userId: string;
      userPhone: string;
      userCountry: string;
      userCurrency: string;
      betCode: string | null;
      verificationCode: string;
      holderLabel: string;
      status: string;
      betMode: string;
      systemK: number | null;
      stake: number;
      totalOdds: number;
      potentialPayout: number;
      finalPayout: number;
      payout: number;
      freeBetAmount: number;
      cashedOutAmount: number | null;
      placedAt: string;
      settledAt: string | null;
      legs: BetLeg[];
    }> = [];

    for (const snap of Object.values(st.userSnapshots)) {
      const wallet = (snap.wallet as Record<string, unknown> | undefined) || {};
      const userId = String(snap.id || '');
      const userPhone = String(snap.phone || '');
      const userCountry = String(snap.country || 'US').toUpperCase();
      const userCurrency = String(snap.currency || wallet.currency || 'USD').toUpperCase();
      const bets = Array.isArray(snap.bets) ? (snap.bets as BetRow[]) : [];

      for (const b of bets) {
        if (!b || typeof b !== 'object') continue;
        const betStatus = String(b.status || 'pending').toLowerCase();
        const betCurrency = String(b.currency || userCurrency || 'USD').toUpperCase();
        const stakeNum = Number(b.stake || 0);
        const potNum = Number(b.finalPayout || b.potentialPayout || 0);
        const paidNum = Number(b.payout || b.cashedOutAmount || 0);
        totalStakedUsd += CurrencyConverter.convert(stakeNum, betCurrency, 'USD');
        totalPaidOutUsd += CurrencyConverter.convert(paidNum, betCurrency, 'USD');

        if (betStatus === 'pending') {
          pendingCount += 1;
          pendingLiabilityUsd += CurrencyConverter.convert(potNum, betCurrency, 'USD');
        } else if (betStatus === 'won') {
          wonCount += 1;
        } else if (betStatus === 'lost') {
          lostCount += 1;
        } else if (betStatus === 'void') {
          voidCount += 1;
        } else if (betStatus === 'cashed_out') {
          cashedOutCount += 1;
        }

        if (statusFilter !== 'all' && betStatus !== statusFilter) continue;

        const legs = Array.isArray(b.legs) ? b.legs : [];
        if (query) {
          const hay = [
            b.id,
            b.betCode || '',
            b.verificationCode || '',
            b.holderLabel || '',
            userPhone,
            userCountry,
            b.betMode || '',
            ...legs.flatMap((l) => [l.matchLabel || '', l.marketName || '', l.selectionLabel || '', l.sportName || '']),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(query)) continue;
        }

        rows.push({
          id: String(b.id || ''),
          userId,
          userPhone,
          userCountry,
          userCurrency: betCurrency,
          betCode: b.betCode ? String(b.betCode) : null,
          verificationCode: String(b.verificationCode || ''),
          holderLabel: String(b.holderLabel || ''),
          status: betStatus,
          betMode: String(b.betMode || 'multiple'),
          systemK: b.systemK != null ? Number(b.systemK) : null,
          stake: stakeNum,
          totalOdds: Number(b.totalOdds || 0),
          potentialPayout: Number(b.potentialPayout || 0),
          finalPayout: potNum,
          payout: Number(b.payout || 0),
          freeBetAmount: Number(b.freeBetAmount || 0),
          cashedOutAmount: b.cashedOutAmount != null ? Number(b.cashedOutAmount) : null,
          placedAt: String(b.placedAt || ''),
          settledAt: b.settledAt ? String(b.settledAt) : null,
          legs,
        });
      }
    }

    rows.sort((a, b) => Date.parse(b.placedAt || '') - Date.parse(a.placedAt || ''));

    res.json({
      bets: rows.slice(0, limit),
      summary: {
        totalBets: pendingCount + wonCount + lostCount + voidCount + cashedOutCount,
        filteredCount: rows.length,
        pendingCount,
        wonCount,
        lostCount,
        voidCount,
        cashedOutCount,
        totalStakedUsd: Math.round(totalStakedUsd * 100) / 100,
        totalPaidOutUsd: Math.round(totalPaidOutUsd * 100) / 100,
        pendingLiabilityUsd: Math.round(pendingLiabilityUsd * 100) / 100,
      },
    });
  });

  app.post('/api/admin/users/:userId/roles', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const target = st.userSnapshots[req.params.userId] as Record<string, unknown> | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const rawRoles = Array.isArray(body.roles) ? body.roles.map((r) => String(r).toLowerCase()) : [];
    const allowed: StaffRole[] = ['user', 'admin', 'trader', 'finance', 'support'];
    const nextSet = new Set<string>(['user']);
    for (const r of rawRoles) {
      if (allowed.includes(r as StaffRole)) nextSet.add(r);
    }
    if (String(target.phone || '') === '255626615508') {
      nextSet.add('admin');
    }
    const nextRoles = Array.from(nextSet);
    target.roles = nextRoles;
    bumpUserServerVersion(target);
    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      'ROLE_UPDATE',
      String(target.phone || req.params.userId),
      `Roles updated to [${nextRoles.join(', ')}]`
    );
    saveServerState();
    res.json({ ok: true, roles: nextRoles });
  });

  app.post('/api/admin/users/:userId/status', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'support']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const target = st.userSnapshots[req.params.userId] as Record<string, unknown> | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (String(target.phone || '') === '255626615508') {
      res.status(400).json({ error: 'Super Admin cannot be suspended' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const suspended = Boolean(body.suspended);
    const reason = String(body.reason || (suspended ? 'Suspended by administrator' : '')).trim().slice(0, 160);
    target.suspended = suspended;
    target.suspensionReason = suspended ? reason : null;
    if (suspended) {
      for (const s of st.sessions) {
        if (s.userId === req.params.userId) s.revoked = true;
      }
    }
    bumpUserServerVersion(target);
    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      suspended ? 'USER_SUSPEND' : 'USER_UNSUSPEND',
      String(target.phone || req.params.userId),
      suspended ? reason : 'Account reactivated'
    );
    saveServerState();
    res.json({ ok: true, suspended, suspensionReason: target.suspensionReason });
  });

  app.post('/api/admin/users/:userId/balance', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const target = st.userSnapshots[req.params.userId] as Record<string, unknown> | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const adjType = String(body.type || 'credit') === 'debit' ? 'debit' : 'credit';
    const amount = Math.round(Number(body.amount || 0) * 100) / 100;
    const reason = String(body.reason || 'Admin balance adjustment').trim().slice(0, 140);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Enter a valid amount (> 0)' });
      return;
    }
    const targetCurr = String(target.currency || (target.wallet as Record<string, unknown> | undefined)?.currency || 'USD').toUpperCase();
    const wallet = (target.wallet as Record<string, unknown> | undefined) || {
      balance: 0,
      bonusBalance: 0,
      lockedBalance: 0,
      currency: targetCurr,
    };
    const before = Number(wallet.balance || 0);
    if (adjType === 'debit' && amount > before) {
      res.status(400).json({ error: 'Debit amount exceeds available balance' });
      return;
    }
    const after = Math.round((adjType === 'credit' ? before + amount : before - amount) * 100) / 100;
    wallet.balance = after;
    target.wallet = wallet;

    const nowIso = new Date().toISOString();
    const stmts = Array.isArray(target.statements) ? (target.statements as Array<Record<string, unknown>>) : [];
    stmts.unshift({
      id: `st-${crypto.randomBytes(5).toString('hex')}`,
      type: adjType === 'credit' ? 'deposit' : 'withdrawal',
      amount: adjType === 'credit' ? amount : -amount,
      balanceBefore: before,
      balanceAfter: after,
      reference: `ADM-ADJ-${Date.now().toString(36).toUpperCase()}`,
      description: `Admin ${adjType === 'credit' ? 'Credit' : 'Debit'}: ${reason}`,
      createdAt: nowIso,
    });
    target.statements = stmts.slice(0, 150);

    const notifs = Array.isArray(target.notifications) ? (target.notifications as Array<Record<string, unknown>>) : [];
    notifs.unshift({
      id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
      title: adjType === 'credit' ? 'Balance Credited' : 'Balance Adjustment',
      body: `${adjType === 'credit' ? '+' : '-'}${targetCurr} ${amount.toLocaleString()} · ${reason}`,
      type: 'wallet',
      read: false,
      createdAt: nowIso,
    });
    target.notifications = notifs.slice(0, 60);

    bumpUserServerVersion(target);
    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      adjType === 'credit' ? 'BALANCE_CREDIT' : 'BALANCE_DEBIT',
      String(target.phone || req.params.userId),
      `${targetCurr} ${amount.toLocaleString()} · ${reason}`
    );
    saveServerState();
    res.json({ ok: true, balance: after, currency: targetCurr });
  });

  // --- Full Deposits Ledger & Abliner Payment Intent Resolution ---
  app.get('/api/admin/deposits', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { st } = ctx;

    const intents = st.paymentIntents.map((p) => {
      const curr = (p.currency || 'USD').toUpperCase();
      return {
        ...p,
        usdAmount: Math.round(CurrencyConverter.convert(p.amount, curr, 'USD') * 100) / 100,
      };
    });

    const ledgerDeposits: Array<{
      id: string;
      userId: string;
      phone: string;
      country: string;
      currency: string;
      amount: number;
      usdAmount: number;
      reference: string;
      description: string;
      createdAt: string;
    }> = [];

    for (const snap of Object.values(st.userSnapshots)) {
      const uidStr = String(snap.id || '');
      const phoneStr = String(snap.phone || '');
      const countryStr = String(snap.country || 'US');
      const currStr = String(snap.currency || (snap.wallet as Record<string, unknown> | undefined)?.currency || 'USD').toUpperCase();
      const stmts = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
      for (const s of stmts) {
        if (s.type !== 'deposit') continue;
        const amt = Math.abs(Number(s.amount || 0));
        ledgerDeposits.push({
          id: String(s.id || ''),
          userId: uidStr,
          phone: phoneStr,
          country: countryStr,
          currency: currStr,
          amount: amt,
          usdAmount: Math.round(CurrencyConverter.convert(amt, currStr, 'USD') * 100) / 100,
          reference: String(s.reference || ''),
          description: String(s.description || 'Deposit'),
          createdAt: String(s.createdAt || ''),
        });
      }
    }
    ledgerDeposits.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const summary = {
      totalIntents: intents.length,
      pendingCount: intents.filter((i) => i.status === 'pending').length,
      completedCount: intents.filter((i) => i.status === 'completed').length,
      failedCount: intents.filter((i) => i.status === 'failed').length,
      pendingUsd: Math.round(intents.filter((i) => i.status === 'pending').reduce((s, i) => s + i.usdAmount, 0) * 100) / 100,
      completedUsd: Math.round(
        (intents.filter((i) => i.status === 'completed').reduce((s, i) => s + i.usdAmount, 0) ||
          ledgerDeposits.reduce((s, d) => s + d.usdAmount, 0)) * 100
      ) / 100,
      ledgerCount: ledgerDeposits.length,
    };

    res.json({ ok: true, intents, ledgerDeposits: ledgerDeposits.slice(0, 150), summary });
  });

  app.post('/api/admin/deposits/:txRef/resolve', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const txRef = String(req.params.txRef || '').trim();
    const action = String((req.body || {}).action || 'approve') === 'fail' ? 'fail' : 'approve';
    const intent = st.paymentIntents.find((p) => p.txRef === txRef);
    if (!intent) {
      res.status(404).json({ error: 'Deposit transaction not found' });
      return;
    }
    if (intent.status !== 'pending') {
      res.status(409).json({ error: `Transaction already has status: ${intent.status}` });
      return;
    }

    const nowIso = new Date().toISOString();
    if (action === 'fail') {
      intent.status = 'failed';
      intent.providerStatus = 'admin_failed';
      intent.completedAt = nowIso;
      recordAdminAudit(st, auth.phone, actorRoles, 'DEPOSIT_FAILED', txRef, `${intent.currency} ${intent.amount} marked failed`);
      saveServerState();
      res.json({ ok: true, intent });
      return;
    }

    if (st.claimedRefs[txRef]) {
      res.status(409).json({ error: 'Transaction already approved (idempotency)' });
      return;
    }

    intent.status = 'completed';
    intent.providerStatus = 'admin_approved';
    intent.completedAt = nowIso;
    creditCompletedPaymentIntent(st, intent, `Approved Deposit (${intent.network})`, 'Deposit Approved');

    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      'DEPOSIT_APPROVE',
      txRef,
      `Approved ${intent.currency} ${intent.amount} for ${intent.phone}`
    );
    saveServerState();
    res.json({ ok: true, intent });
  });

  // --- TRON (TRC-20) Manual Deposit Config, Screenshot Proof Submission & Admin Approval ---
  const validateImageDataUrl = (raw: unknown, maxLen = 2_800_000): { ok: true; value: string } | { ok: false; error: string } => {
    const str = String(raw || '').trim();
    if (!str) return { ok: false, error: 'Image is required' };
    if (str.length > maxLen) {
      return { ok: false, error: 'Screenshot file is too large (max ~2 MB after compression)' };
    }
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(str)) {
      return { ok: false, error: 'Only PNG, JPG, or WebP screenshot images are accepted' };
    }
    return { ok: true, value: str };
  };

  app.get('/api/payments/tron/config', (_req, res) => {
    const st = loadServerState();
    res.json({ ok: true, config: st.tronConfig });
  });

  app.get('/api/payments/tron/my-deposits', (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Please sign in first' });
      return;
    }
    const st = loadServerState();
    const list = (st.tronDeposits || []).filter((d) => d.userId === auth.uid).slice(0, 25);
    res.json({ ok: true, deposits: list });
  });

  app.post('/api/payments/tron/submit', (req, res) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Please sign in to submit a TRON deposit' });
      return;
    }
    const st = loadServerState();
    if (st.controls.maintenanceMode) {
      res.status(503).json({ error: st.controls.maintenanceMessage || 'Platform is undergoing scheduled maintenance.' });
      return;
    }
    const userSnap = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
    if (isUserSuspended(userSnap)) {
      res.status(403).json({ error: String(userSnap?.suspensionReason || 'Your account is suspended.') });
      return;
    }
    if (!st.tronConfig?.enabled || !st.tronConfig.walletAddress?.trim()) {
      res.status(400).json({ error: 'TRON deposits are currently unavailable. Please contact support.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const currency = String(body.currency || userSnap?.currency || 'USD').trim().toUpperCase().slice(0, 6);
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Enter a valid deposit amount' });
      return;
    }
    const usdAmount = Math.round(CurrencyConverter.convert(amount, currency, 'USD') * 100) / 100;
    const minUsd = Number(st.tronConfig.minUsd || 1);
    const maxUsd = Number(st.tronConfig.maxUsd || 100000);
    if (usdAmount < minUsd) {
      res.status(400).json({ error: `Minimum TRON deposit is $${minUsd} USD equivalent` });
      return;
    }
    if (usdAmount > maxUsd) {
      res.status(400).json({ error: `Maximum TRON deposit is $${maxUsd.toLocaleString()} USD equivalent` });
      return;
    }

    const screenshotCheck = validateImageDataUrl(body.screenshotDataUrl);
    if (!screenshotCheck.ok) {
      res.status(400).json({ error: screenshotCheck.error });
      return;
    }

    const assetRaw = String(body.asset || 'USDT-TRC20').toUpperCase();
    const asset: 'USDT-TRC20' | 'TRX' = assetRaw === 'TRX' ? 'TRX' : 'USDT-TRC20';
    const txHash = String(body.txHash || '').trim().slice(0, 128);
    const note = String(body.note || '').trim().slice(0, 240);
    const promoCode = String(body.promoCode || '').trim().toUpperCase().slice(0, 32) || null;

    if (!Array.isArray(st.tronDeposits)) st.tronDeposits = [];
    const deposit: TronDepositSubmission = {
      id: `TRN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      userId: auth.uid,
      userPhone: String(userSnap?.phone || auth.phone || 'Player'),
      country: String(userSnap?.country || 'US').toUpperCase(),
      currency,
      amount: Math.round(amount * 100) / 100,
      usdAmount,
      asset,
      txHash,
      screenshotDataUrl: screenshotCheck.value,
      note,
      promoCode,
      walletAddressUsed: st.tronConfig.walletAddress,
      status: 'pending',
      rejectionReason: null,
      reviewedBy: null,
      reviewedAt: null,
      creditedAmount: null,
      bonusAwarded: null,
      createdAt: new Date().toISOString(),
    };

    st.tronDeposits.unshift(deposit);
    if (st.tronDeposits.length > 250) st.tronDeposits.length = 250;
    saveServerState();
    res.json({ ok: true, deposit });
  });

  app.get('/api/admin/tron', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { st } = ctx;
    const deposits = Array.isArray(st.tronDeposits) ? st.tronDeposits : [];
    const pending = deposits.filter((d) => d.status === 'pending');
    const approved = deposits.filter((d) => d.status === 'approved');
    const rejected = deposits.filter((d) => d.status === 'rejected');
    res.json({
      ok: true,
      config: st.tronConfig,
      deposits,
      summary: {
        totalCount: deposits.length,
        pendingCount: pending.length,
        approvedCount: approved.length,
        rejectedCount: rejected.length,
        pendingUsd: Math.round(pending.reduce((s, d) => s + d.usdAmount, 0) * 100) / 100,
        approvedUsd: Math.round(approved.reduce((s, d) => s + d.usdAmount, 0) * 100) / 100,
      },
    });
  });

  app.post('/api/admin/tron/config', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;

    const walletAddress = String(body.walletAddress ?? st.tronConfig.walletAddress ?? '').trim().slice(0, 96);
    const enabled = body.enabled !== undefined ? Boolean(body.enabled) : st.tronConfig.enabled;
    if (enabled && walletAddress.length < 16) {
      res.status(400).json({ error: 'Enter a valid TRON wallet address before enabling deposits' });
      return;
    }

    const networkLabel = String(body.networkLabel ?? st.tronConfig.networkLabel ?? 'TRON (TRC-20)').trim().slice(0, 60) || 'TRON (TRC-20)';
    const acceptedAssets = String(body.acceptedAssets ?? st.tronConfig.acceptedAssets ?? 'USDT (TRC-20) & TRX').trim().slice(0, 60) || 'USDT (TRC-20) & TRX';
    const minUsd = Math.max(1, Math.min(100000, Number(body.minUsd ?? st.tronConfig.minUsd) || 5));
    const maxUsd = Math.max(minUsd, Math.min(1000000, Number(body.maxUsd ?? st.tronConfig.maxUsd) || 50000));
    const instructions = String(body.instructions ?? st.tronConfig.instructions ?? '').trim().slice(0, 500);

    let qrImageDataUrl: string | null = st.tronConfig.qrImageDataUrl ?? null;
    if (body.qrImageDataUrl === null || body.qrImageDataUrl === '') {
      qrImageDataUrl = null;
    } else if (typeof body.qrImageDataUrl === 'string' && body.qrImageDataUrl.trim()) {
      const qrCheck = validateImageDataUrl(body.qrImageDataUrl, 1_500_000);
      if (!qrCheck.ok) {
        res.status(400).json({ error: `QR image invalid: ${qrCheck.error}` });
        return;
      }
      qrImageDataUrl = qrCheck.value;
    }

    st.tronConfig = {
      enabled,
      walletAddress,
      networkLabel,
      acceptedAssets,
      minUsd,
      maxUsd,
      instructions,
      qrImageDataUrl,
      updatedAt: new Date().toISOString(),
    };

    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      'TRON_CONFIG_UPDATE',
      'tron_deposit',
      `enabled=${enabled} addr=${walletAddress ? `${walletAddress.slice(0, 8)}...${walletAddress.slice(-6)}` : 'empty'} min=$${minUsd} max=$${maxUsd}`
    );
    saveServerState();
    res.json({ ok: true, config: st.tronConfig });
  });

  app.post('/api/admin/tron/deposits/:id/review', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const depId = String(req.params.id || '').trim();
    const dep = (st.tronDeposits || []).find((d) => d.id === depId);
    if (!dep) {
      res.status(404).json({ error: 'TRON deposit submission not found' });
      return;
    }
    if (dep.status !== 'pending') {
      res.status(409).json({ error: `Deposit already reviewed (${dep.status})` });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const action = String(body.action || 'approve') === 'reject' ? 'reject' : 'approve';
    const nowIso = new Date().toISOString();

    const target =
      (dep.userId && dep.userId !== 'guest' ? st.userSnapshots[dep.userId] : undefined) ??
      (dep.userPhone
        ? Object.values(st.userSnapshots).find((u) => String(u.phone || '') === dep.userPhone)
        : undefined) ??
      null;

    if (action === 'reject') {
      const reason = String(body.reason || 'Payment proof could not be verified').trim().slice(0, 200);
      dep.status = 'rejected';
      dep.rejectionReason = reason;
      dep.reviewedBy = auth.phone;
      dep.reviewedAt = nowIso;

      if (target && typeof target === 'object') {
        const notifs = Array.isArray(target.notifications) ? (target.notifications as Array<Record<string, unknown>>) : [];
        notifs.unshift({
          id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
          title: 'TRON Deposit Rejected',
          body: `${dep.currency} ${dep.amount.toLocaleString()} (${dep.id}) rejected: ${reason}`,
          read: false,
          createdAt: nowIso,
        });
        target.notifications = notifs.slice(0, 60);
        bumpUserServerVersion(target);
      }

      recordAdminAudit(st, auth.phone, actorRoles, 'TRON_DEPOSIT_REJECT', dep.id, `${dep.currency} ${dep.amount} · ${reason}`);
      saveServerState();
      res.json({ ok: true, deposit: dep });
      return;
    }

    // Approve & credit user wallet atomically
    if (st.claimedRefs[dep.id]) {
      res.status(409).json({ error: 'This deposit was already credited' });
      return;
    }

    const overrideCredit = Number(body.creditAmount);
    const creditBaseAmount =
      Number.isFinite(overrideCredit) && overrideCredit > 0 ? Math.round(overrideCredit * 100) / 100 : dep.amount;

    const fakeIntent = {
      txRef: dep.id,
      userId: dep.userId,
      phone: dep.userPhone,
      amount: creditBaseAmount,
      currency: dep.currency,
      promoCode: dep.promoCode || null,
      country: dep.country,
      method: 'card' as const,
      gateway: 'TRON_MANUAL',
      network: dep.asset,
      status: 'completed' as const,
      createdAt: dep.createdAt,
      completedAt: nowIso,
    };

    const creditRes = creditCompletedPaymentIntent(
      st,
      fakeIntent,
      `TRON Deposit Approved (${dep.asset})${dep.txHash ? ` · ${dep.txHash.slice(0, 12)}` : ''}`,
      'TRON Deposit Approved'
    );

    dep.status = 'approved';
    dep.reviewedBy = auth.phone;
    dep.reviewedAt = nowIso;
    dep.creditedAmount = creditBaseAmount;
    dep.bonusAwarded = creditRes.bonusAwarded;

    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      'TRON_DEPOSIT_APPROVE',
      dep.id,
      `Credited ${dep.currency} ${creditBaseAmount.toLocaleString()} ($${dep.usdAmount.toFixed(2)}) for ${dep.userPhone}`
    );
    saveServerState();
    res.json({ ok: true, deposit: dep, credited: creditRes.credited, bonusAwarded: creditRes.bonusAwarded });
  });

  // --- Server-Wide KYC Queue & Review ---
  app.get('/api/admin/kyc-queue', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'support', 'finance']);
    if (!ctx) return;
    const { st } = ctx;
    const queue = Object.values(st.userSnapshots)
      .map((snap) => {
        const kyc = (snap.kyc as Record<string, unknown> | undefined) || {};
        if (kyc.kycStatus !== 'pending') return null;
        return {
          userId: String(snap.id || ''),
          phone: String(snap.phone || ''),
          country: String(snap.country || 'US'),
          docType: String(kyc.docType || 'national_id'),
          docNumber: String(kyc.docNumber || ''),
          submittedAt: String(kyc.submittedAt || ''),
        };
      })
      .filter(Boolean);
    res.json({ ok: true, queue });
  });

  app.post('/api/admin/kyc/:userId/review', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'support']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const target = st.userSnapshots[req.params.userId] as Record<string, unknown> | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const approve = Boolean(body.approve);
    const reason = String(body.reason || 'Documents did not meet requirements').trim().slice(0, 160);
    const nowIso = new Date().toISOString();
    const kyc = (target.kyc as Record<string, unknown> | undefined) || {};
    kyc.kycStatus = approve ? 'verified' : 'rejected';
    kyc.verifiedAt = approve ? nowIso : null;
    kyc.rejectionReason = approve ? null : reason;
    target.kyc = kyc;
    const wallet = (target.wallet as Record<string, unknown> | undefined) || {};
    wallet.kycStatus = kyc.kycStatus;
    target.wallet = wallet;

    const notifs = Array.isArray(target.notifications) ? (target.notifications as Array<Record<string, unknown>>) : [];
    notifs.unshift({
      id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
      title: approve ? 'KYC Verified' : 'KYC Rejected',
      body: approve ? 'Your account has been fully verified.' : reason,
      type: 'kyc',
      read: false,
      createdAt: nowIso,
    });
    target.notifications = notifs.slice(0, 60);
    bumpUserServerVersion(target);
    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      approve ? 'KYC_VERIFY' : 'KYC_REJECT',
      String(target.phone || req.params.userId),
      approve ? 'Verified' : reason
    );
    saveServerState();
    res.json({ ok: true, kycStatus: kyc.kycStatus });
  });

  app.post('/api/admin/grant-bonus', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance', 'support']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const targetUserId = String(body.userId || '').trim();
    const rawPhone = String(body.phone || '').replace(/\D/g, '');
    const grantType = String(body.grantType || 'freebet') === 'bonus_cash' ? 'bonus_cash' : 'freebet';
    const rawAmount = Number(body.amount || 0);
    const inputCurrency = String(body.currency || 'USD').trim().toUpperCase();
    const validDays = Math.max(1, Math.min(90, Math.round(Number(body.validDays || 7))));
    const minOdds = Math.max(1.01, Math.min(20, Number(body.minOdds || 1.4)));
    const minLegs = Math.max(1, Math.min(20, Math.round(Number(body.minLegs || 2))));
    const rolloverMultiple = Math.max(1, Math.min(20, Math.round(Number(body.rolloverMultiple || 5))));
    const title = String(body.title || (grantType === 'freebet' ? 'Official Free Bet Grant' : 'Official Bonus Cash')).trim().slice(0, 80);
    const reason = String(body.reason || 'Admin promotional reward').trim().slice(0, 140);

    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      res.status(400).json({ error: 'Enter a valid reward amount (> 0)' });
      return;
    }

    const target =
      (targetUserId ? st.userSnapshots[targetUserId] : undefined) ??
      Object.values(st.userSnapshots).find((s) => {
        const p = String(s.phone || '').replace(/\D/g, '');
        return rawPhone && (p === rawPhone || (rawPhone.length >= 8 && p.endsWith(rawPhone.slice(-8))));
      });

    if (!target || typeof target !== 'object') {
      res.status(404).json({ error: 'User not found on server. Make sure they are registered.' });
      return;
    }

    const targetCurr = String(target.currency || (target.wallet as Record<string, unknown> | undefined)?.currency || 'USD').toUpperCase();
    const convertedAmount =
      inputCurrency === targetCurr
        ? Math.round(rawAmount * 100) / 100
        : CurrencyConverter.convert(rawAmount, inputCurrency, targetCurr);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + validDays * 86_400_000).toISOString();

    const notifs = Array.isArray(target.notifications) ? (target.notifications as Array<Record<string, unknown>>) : [];
    const stmts = Array.isArray(target.statements) ? (target.statements as Array<Record<string, unknown>>) : [];
    const wallet = (target.wallet as Record<string, unknown> | undefined) || { balance: 0, bonusBalance: 0, currency: targetCurr };

    if (grantType === 'freebet') {
      const vouchers = Array.isArray(target.vouchers) ? (target.vouchers as Array<Record<string, unknown>>) : [];
      vouchers.unshift({
        id: `fb-${crypto.randomBytes(5).toString('hex')}`,
        title,
        amount: convertedAmount,
        currency: targetCurr,
        minOdds,
        minLegs,
        expiresAt,
        used: false,
        usedAt: null,
        issuedBy: 'Admin',
        reason,
      });
      target.vouchers = vouchers;
      notifs.unshift({
        id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
        title: `Free Bet: ${title}`,
        body: `You received a ${targetCurr} ${convertedAmount.toLocaleString()} Free Bet (Min ${minLegs} legs @ ${minOdds.toFixed(2)}). ${reason}`,
        type: 'bonus',
        read: false,
        createdAt: nowIso,
      });
    } else {
      const prevBonus = Number(wallet.bonusBalance || 0);
      wallet.bonusBalance = Math.round((prevBonus + convertedAmount) * 100) / 100;
      target.wallet = wallet;

      const bp = Array.isArray(target.bonusProgress) ? (target.bonusProgress as Array<Record<string, unknown>>) : [];
      bp.unshift({
        id: `bp-${crypto.randomBytes(5).toString('hex')}`,
        code: 'ADMIN-GRANT',
        title,
        bonusAmount: convertedAmount,
        currency: targetCurr,
        rolloverRequired: Math.round(convertedAmount * rolloverMultiple * 100) / 100,
        rolloverCompleted: 0,
        status: 'active',
        expiresAt,
        issuedBy: 'Admin',
        reason,
      });
      target.bonusProgress = bp;

      const bal = Number(wallet.balance || 0);
      stmts.unshift({
        id: `st-${crypto.randomBytes(5).toString('hex')}`,
        type: 'bonus_credit',
        amount: convertedAmount,
        balanceBefore: bal,
        balanceAfter: bal,
        reference: 'ADMIN-BONUS',
        description: `${title} (${rolloverMultiple}x rollover) · ${reason}`,
        createdAt: nowIso,
      });
      target.statements = stmts.slice(0, 150);

      notifs.unshift({
        id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
        title: `Bonus Cash: ${title}`,
        body: `You received ${targetCurr} ${convertedAmount.toLocaleString()} in Bonus Balance (${rolloverMultiple}x rollover). ${reason}`,
        type: 'bonus',
        read: false,
        createdAt: nowIso,
      });
    }

    target.notifications = notifs.slice(0, 60);
    bumpUserServerVersion(target);
    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      grantType === 'freebet' ? 'GRANT_FREEBET' : 'GRANT_BONUS',
      String(target.phone || target.id || ''),
      `${targetCurr} ${convertedAmount} (${title})`
    );
    saveServerState();

    res.json({
      ok: true,
      grantType,
      grantedAmount: convertedAmount,
      targetCurrency: targetCurr,
      targetPhone: String(target.phone || ''),
      targetUserId: String(target.id || ''),
    });
  });

  // --- #8 Live Feeds Health Monitor & Manual Odds Overrides ---
  app.get('/api/admin/feeds/health', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!ctx) return;
    const { st } = ctx;
    const bundleHit = cache.get('sportsbook_bundle');
    const cacheAgeSec = bundleHit ? Math.max(0, Math.round((20_000 - (bundleHit.expiresAt - Date.now())) / 1000)) : null;
    res.json({
      ok: true,
      feeds: Object.values(feedTelemetry),
      cacheAgeSec,
      oddsOverrides: st.controls.oddsOverrides || {},
    });
  });

  app.post('/api/admin/feeds/refresh', async (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    for (const key of [
      'sportsbook_bundle',
      'pinnodds_live_cache',
      'pinnodds_prematch_cache',
      'sharpapi_bundle',
      'moviodds_payloads',
      'fanline_payloads',
      'apifootball_live',
      'sportsapipro_bundle',
    ]) {
      cache.delete(key);
    }
    const bundle = (await fetchSportsbookBundle().catch(() => null)) as Record<string, unknown> | null;
    recordAdminAudit(st, auth.phone, actorRoles, 'FEED_REFRESH', 'sportsbook_bundle', 'Manual feed cache refresh');
    saveServerState();
    res.json({
      ok: Boolean(bundle),
      fetchedAt: bundle?.fetchedAt ?? new Date().toISOString(),
      feeds: Object.values(feedTelemetry),
    });
  });

  app.post('/api/admin/controls/odds-override', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const matchId = String(body.matchId || '').trim();
    if (!matchId) {
      res.status(400).json({ error: 'matchId is required' });
      return;
    }
    if (!st.controls.oddsOverrides) st.controls.oddsOverrides = {};
    if (body.clear) {
      delete st.controls.oddsOverrides[matchId];
      recordAdminAudit(st, auth.phone, actorRoles, 'ODDS_OVERRIDE_CLEAR', matchId, 'Cleared manual 1X2 override');
    } else {
      const clampOdd = (v: unknown) => {
        const n = Number(v);
        if (!Number.isFinite(n) || n < 1.01) return undefined;
        return Math.round(Math.min(500, n) * 100) / 100;
      };
      const odd1 = clampOdd(body.odd1);
      const oddX = clampOdd(body.oddX);
      const odd2 = clampOdd(body.odd2);
      if (!odd1 && !oddX && !odd2) {
        res.status(400).json({ error: 'Enter at least one valid odd (>= 1.01)' });
        return;
      }
      st.controls.oddsOverrides[matchId] = {
        ...(st.controls.oddsOverrides[matchId] || {}),
        ...(odd1 ? { odd1 } : {}),
        ...(oddX ? { oddX } : {}),
        ...(odd2 ? { odd2 } : {}),
        updatedAt: new Date().toISOString(),
      };
      recordAdminAudit(
        st,
        auth.phone,
        actorRoles,
        'ODDS_OVERRIDE',
        matchId,
        `1=${odd1 ?? '-'} X=${oddX ?? '-'} 2=${odd2 ?? '-'}`
      );
    }
    cache.delete('sportsbook_bundle');
    saveServerState();
    res.json({ ok: true, oddsOverrides: st.controls.oddsOverrides });
  });

  // --- #16 Maintenance Mode, Country / Payment Controls, FX Overrides & Trading Controls ---
  app.post('/api/admin/controls', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader', 'finance']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const isSuper = actorRoles.includes('admin');

    const touchesPlatformLock =
      body.maintenanceMode !== undefined ||
      body.maintenanceMessage !== undefined ||
      body.disabledCountries !== undefined ||
      body.disabledPaymentMethods !== undefined ||
      body.fxRatesOverride !== undefined;

    if (touchesPlatformLock && !isSuper) {
      res.status(403).json({ error: 'Super Admin role required for Maintenance/Country/FX controls' });
      return;
    }

    if (Array.isArray(body.frozenMatchIds)) st.controls.frozenMatchIds = body.frozenMatchIds.map(String);
    if (Array.isArray(body.frozenMarkets)) st.controls.frozenMarkets = body.frozenMarkets.map(String);
    if (body.leagueMarginsPct && typeof body.leagueMarginsPct === 'object') {
      st.controls.leagueMarginsPct = body.leagueMarginsPct as Record<string, number>;
    }
    if (body.instantWithdrawLimitTzs != null) {
      st.controls.instantWithdrawLimitTzs = Math.max(0, Number(body.instantWithdrawLimitTzs) || 50_000);
    }
    if (body.maintenanceMode !== undefined) {
      st.controls.maintenanceMode = Boolean(body.maintenanceMode);
    }
    if (typeof body.maintenanceMessage === 'string') {
      st.controls.maintenanceMessage = body.maintenanceMessage.trim().slice(0, 240);
    }
    if (Array.isArray(body.disabledCountries)) {
      st.controls.disabledCountries = Array.from(
        new Set(body.disabledCountries.map((c) => String(c).trim().toUpperCase()).filter(Boolean))
      );
    }
    if (Array.isArray(body.disabledPaymentMethods)) {
      st.controls.disabledPaymentMethods = body.disabledPaymentMethods
        .map((m) => String(m).trim().toLowerCase())
        .filter((m): m is 'ussd' | 'card' => m === 'ussd' || m === 'card');
    }
    if (body.fxRatesOverride && typeof body.fxRatesOverride === 'object') {
      const cleanFx: Record<string, number> = {};
      for (const [k, v] of Object.entries(body.fxRatesOverride as Record<string, unknown>)) {
        const num = Number(v);
        if (k.trim() && Number.isFinite(num) && num > 0) {
          cleanFx[k.trim().toUpperCase()] = num;
        }
      }
      st.controls.fxRatesOverride = cleanFx;
    }

    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      'CONTROLS_UPDATE',
      touchesPlatformLock ? 'platform_config' : 'trading_controls',
      `maint=${st.controls.maintenanceMode} blockedCountries=${st.controls.disabledCountries.length} frozenMatches=${st.controls.frozenMatchIds.length}`
    );
    cache.delete('sportsbook_bundle');
    saveServerState();
    res.json({ ok: true, controls: st.controls });
  });

  // --- #9 Promo Code & Campaign Builder ---
  app.get('/api/admin/promos', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance', 'support']);
    if (!ctx) return;
    res.json({ ok: true, promos: ctx.st.promoCampaigns });
  });

  app.post('/api/admin/promos', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const code = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    const title = String(body.title || '').trim().slice(0, 80);
    if (code.length < 2 || !title) {
      res.status(400).json({ error: 'Enter a promo code (min 2 chars) and offer title' });
      return;
    }
    const id = String(body.id || `bc-${code.toLowerCase()}`);
    const matchPct = Math.max(0, Math.min(500, Number(body.matchPct ?? 100)));
    const maxBonus = Math.max(0, Number(body.maxBonus ?? 100_000));
    const minDeposit = Math.max(0, Number(body.minDeposit ?? 2_000));
    const rolloverMultiple = Math.max(1, Math.min(30, Math.round(Number(body.rolloverMultiple ?? 5))));
    const validDays = Math.max(1, Math.min(365, Math.round(Number(body.validDays ?? 14))));
    const minLegs = Math.max(1, Math.min(20, Math.round(Number(body.minLegs ?? 3))));
    const minOdds = Math.max(1.01, Math.min(10, Number(body.minOdds ?? 1.4)));
    const active = body.active !== undefined ? Boolean(body.active) : true;
    const maxRedemptions =
      body.maxRedemptions != null && Number(body.maxRedemptions) > 0
        ? Math.round(Number(body.maxRedemptions))
        : null;

    const existingIdx = st.promoCampaigns.findIndex((p) => p.id === id || p.code === code);
    const existing = existingIdx >= 0 ? st.promoCampaigns[existingIdx] : null;
    const campaign: BonusCampaign = {
      id: existing?.id || id,
      code,
      title,
      description: String(body.description || `${matchPct}% up to TZS ${maxBonus.toLocaleString()}`).slice(0, 180),
      type: String(body.type || 'deposit_match'),
      matchPct,
      maxBonus,
      minDeposit,
      rolloverMultiple,
      minLegs,
      minOdds,
      validDays,
      active,
      maxRedemptions,
      redemptionsCount: existing?.redemptionsCount ?? 0,
    };

    if (existingIdx >= 0) {
      st.promoCampaigns[existingIdx] = campaign;
    } else {
      st.promoCampaigns.unshift(campaign);
    }

    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      existingIdx >= 0 ? 'PROMO_UPDATE' : 'PROMO_CREATE',
      code,
      `${matchPct}% · active=${active}`
    );
    saveServerState();
    res.json({ ok: true, promo: campaign, promos: st.promoCampaigns });
  });

  app.delete('/api/admin/promos/:id', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const idx = st.promoCampaigns.findIndex((p) => p.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Promo not found' });
      return;
    }
    const [removed] = st.promoCampaigns.splice(idx, 1);
    recordAdminAudit(st, auth.phone, actorRoles, 'PROMO_DELETE', removed.code, removed.title);
    saveServerState();
    res.json({ ok: true, promos: st.promoCampaigns });
  });

  // --- #10 Super Jackpot Pool Manager ---
  app.get('/api/admin/jackpot', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!ctx) return;
    res.json({
      ok: true,
      configs: ctx.st.jackpotConfigs,
      submissions: ctx.st.jackpotSubmissions.slice(0, 100),
    });
  });

  app.post('/api/admin/jackpot/config', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const id = String(body.id || '').trim();
    const cfg = st.jackpotConfigs.find((p) => p.id === id);
    if (!cfg) {
      res.status(404).json({ error: 'Jackpot pool not found' });
      return;
    }
    if (typeof body.titleSw === 'string' && body.titleSw.trim()) cfg.titleSw = body.titleSw.trim().slice(0, 80);
    if (typeof body.titleEn === 'string' && body.titleEn.trim()) cfg.titleEn = body.titleEn.trim().slice(0, 80);
    if (body.prizeTzs != null && Number(body.prizeTzs) > 0) cfg.prizeTzs = Math.round(Number(body.prizeTzs));
    if (body.ticketPriceTzs != null && Number(body.ticketPriceTzs) > 0) cfg.ticketPriceTzs = Math.round(Number(body.ticketPriceTzs));
    if (body.status === 'open' || body.status === 'locked' || body.status === 'settled') {
      cfg.status = body.status;
    }
    if (typeof body.closesAt === 'string' && body.closesAt) cfg.closesAt = body.closesAt;

    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      'JACKPOT_CONFIG',
      cfg.id,
      `prize=${cfg.prizeTzs} TZS · price=${cfg.ticketPriceTzs} · status=${cfg.status}`
    );
    saveServerState();
    res.json({ ok: true, config: cfg, configs: st.jackpotConfigs });
  });

  app.post('/api/admin/jackpot/settle', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const poolId = String(body.poolId || '').trim();
    const rawResults = (body.results && typeof body.results === 'object' ? body.results : {}) as Record<string, unknown>;
    const cfg = st.jackpotConfigs.find((p) => p.id === poolId);
    if (!cfg) {
      res.status(404).json({ error: 'Jackpot pool not found' });
      return;
    }

    const cleanResults: Record<string, '1' | 'X' | '2'> = {};
    for (const [k, v] of Object.entries(rawResults)) {
      const val = String(v).trim().toUpperCase();
      if (val === '1' || val === 'X' || val === '2') cleanResults[k] = val;
    }
    const resultKeys = Object.keys(cleanResults);
    if (resultKeys.length === 0) {
      res.status(400).json({ error: 'Enter official outcomes (1/X/2) before settling Jackpot' });
      return;
    }

    cfg.results = cleanResults;
    cfg.status = 'settled';
    cfg.settledAt = new Date().toISOString();

    const poolSubs = st.jackpotSubmissions.filter((s) => s.poolId === poolId);
    let maxMatches = 0;
    const scored = poolSubs.map((sub) => {
      let correct = 0;
      for (const mid of resultKeys) {
        if (String(sub.picks[mid] || '').toUpperCase() === cleanResults[mid]) correct += 1;
      }
      if (correct > maxMatches) maxMatches = correct;
      return { sub, correct };
    });

    const fullWinners = scored.filter((x) => x.correct === resultKeys.length);
    const winners = fullWinners.length > 0 ? fullWinners : [];
    const prizePerWinnerTzs = winners.length > 0 ? Math.round(cfg.prizeTzs / winners.length) : 0;

    for (const { sub, correct } of scored) {
      const isWinner = fullWinners.some((w) => w.sub.id === sub.id);
      sub.correctCount = correct;
      sub.totalMatches = resultKeys.length;
      sub.status = isWinner ? 'won' : 'lost';
      sub.payoutAwarded = isWinner ? prizePerWinnerTzs : 0;

      if (isWinner && prizePerWinnerTzs > 0) {
        const snap = st.userSnapshots[sub.userId] as Record<string, unknown> | undefined;
        if (snap) {
          const userCurr = String(snap.currency || (snap.wallet as Record<string, unknown> | undefined)?.currency || 'USD').toUpperCase();
          const payoutLocal = CurrencyConverter.convertFromTzs(prizePerWinnerTzs, userCurr);
          const wallet = (snap.wallet as Record<string, unknown> | undefined) || { balance: 0, bonusBalance: 0, currency: userCurr };
          const before = Number(wallet.balance || 0);
          const after = Math.round((before + payoutLocal) * 100) / 100;
          wallet.balance = after;
          snap.wallet = wallet;

          const stmts = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
          stmts.unshift({
            id: `st-${crypto.randomBytes(5).toString('hex')}`,
            type: 'bet_win',
            amount: payoutLocal,
            balanceBefore: before,
            balanceAfter: after,
            reference: sub.id,
            description: `Super Jackpot Win (${correct}/${resultKeys.length})`,
            createdAt: new Date().toISOString(),
          });
          snap.statements = stmts.slice(0, 150);

          const notifs = Array.isArray(snap.notifications) ? (snap.notifications as Array<Record<string, unknown>>) : [];
          notifs.unshift({
            id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
            title: 'SUPER JACKPOT WINNER!',
            body: `Congratulations! You won ${userCurr} ${payoutLocal.toLocaleString()} on ${cfg.titleEn}!`,
            type: 'win',
            read: false,
            createdAt: new Date().toISOString(),
          });
          snap.notifications = notifs.slice(0, 60);
          bumpUserServerVersion(snap);
        }
      }
    }

    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      'JACKPOT_SETTLE',
      poolId,
      `graded=${poolSubs.length} winners=${winners.length} topScore=${maxMatches}/${resultKeys.length}`
    );
    saveServerState();
    res.json({
      ok: true,
      config: cfg,
      gradedCount: poolSubs.length,
      winnersCount: winners.length,
      maxMatches,
    });
  });

  app.post('/api/admin/announcements', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'support']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const textSw = String(body.textSw || '').trim();
    const textEn = String(body.textEn || textSw).trim();
    if (!textSw) {
      res.status(400).json({ error: 'Announcement text cannot be empty' });
      return;
    }
    const ann = {
      id: `ann-${Date.now().toString(36)}`,
      textSw,
      textEn,
      startsAt: String(body.startsAt || new Date().toISOString()),
      endsAt: String(body.endsAt || new Date(Date.now() + 7 * 86_400_000).toISOString()),
      active: true,
    };
    st.announcements.unshift(ann);
    recordAdminAudit(st, auth.phone, actorRoles, 'ANNOUNCEMENT_PUBLISH', ann.id, textEn.slice(0, 80));
    saveServerState();
    res.json({ ok: true, announcement: ann, announcements: st.announcements });
  });

  // --- #5 Exact-Score Match Settlement & Match Voiding across all server users ---
  const handleAdminMatchSettlement = (req: Request, res: Response) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!ctx) return;
    const { auth, roles: actorRoles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const matchId = String(body.matchId || '').trim();
    const matchLabel = String(body.matchLabel || 'Match').trim();
    const voidMatch = Boolean(body.voidMatch);
    const hs = Math.max(0, Math.round(Number(body.homeScore ?? 0)));
    const as = Math.max(0, Math.round(Number(body.awayScore ?? 0)));
    const scoreStr = voidMatch ? 'VOID' : body.score ? String(body.score) : `${hs}-${as}`;

    if (!matchId) {
      res.status(400).json({ error: 'matchId is required' });
      return;
    }

    const nowIso = new Date().toISOString();
    const { betsSettled } = settleMatchAcrossUsers(st, matchId, matchLabel, hs, as, 'manual', voidMatch);

    st.settlementAudit.unshift({
      id: `set-${crypto.randomBytes(4).toString('hex')}`,
      matchId,
      matchLabel,
      score: scoreStr,
      betsSettled: Math.max(betsSettled, Number(body.betsSettled || 0)),
      source: 'manual',
      settledAt: nowIso,
    });
    if (st.settlementAudit.length > 60) st.settlementAudit.length = 60;

    recordAdminAudit(
      st,
      auth.phone,
      actorRoles,
      voidMatch ? 'MATCH_VOID' : 'MATCH_SETTLE',
      matchId,
      `${matchLabel} (${scoreStr}) · serverBetsSettled=${betsSettled}`
    );
    saveServerState();
    res.json({ ok: true, betsSettled, score: scoreStr, settlementAudit: st.settlementAudit });
  };

  app.post('/api/admin/matches/settle', handleAdminMatchSettlement);
  app.post('/api/admin/settlement-audit', handleAdminMatchSettlement);

  // --- Custom Admin Matches CRUD (date, kickoff, 2H start, FT end, HT/FT scores, goal scorers, sport, league, country) ---
  const TWO_WAY_ADMIN_SPORTS = new Set([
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

  const SPORT_LABELS_MAP: Record<string, string> = {
    football: 'Football',
    basketball: 'Basketball',
    tennis: 'Tennis',
    volleyball: 'Volleyball',
    baseball: 'Baseball',
    hockey: 'Hockey',
    cricket: 'Cricket',
    american_football: 'American Football',
    combat: 'Combat',
    efootball: 'eFootball',
    table_tennis: 'Table Tennis',
  };

  function buildCustomAdminMatch(
    existingId: string | null,
    body: Record<string, unknown>
  ): { match?: MatchRow; error?: string } {
    const homeTeam = String(body.homeTeam || '').trim().slice(0, 80);
    const awayTeam = String(body.awayTeam || '').trim().slice(0, 80);
    if (!homeTeam || !awayTeam) {
      return { error: 'Home team and away team names are required.' };
    }
    const sportSlug = String(body.sportSlug || 'football').trim().toLowerCase().replace(/[^a-z0-9_]/g, '') || 'football';
    const sportName = SPORT_LABELS_MAP[sportSlug] || String(body.sportName || sportSlug).trim().slice(0, 40) || 'Football';
    const leagueName = String(body.leagueName || 'International League').trim().slice(0, 80);
    const country = String(body.country || '').trim().slice(0, 60) || null;

    const rawDate = String(body.playDate || '').trim();
    const rawStart = String(body.startTime || '').trim();
    let kickoff = new Date().toISOString();
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      const timePart = /^\d{2}:\d{2}$/.test(rawStart) ? rawStart : '15:00';
      const parsed = new Date(`${rawDate}T${timePart}:00`);
      if (!Number.isNaN(parsed.getTime())) kickoff = parsed.toISOString();
    } else if (typeof body.kickoff === 'string' && !Number.isNaN(Date.parse(body.kickoff))) {
      kickoff = new Date(body.kickoff).toISOString();
    }

    const statusRaw = String(body.status || 'scheduled').trim().toLowerCase();
    const status = statusRaw === 'live' || statusRaw === 'finished' ? statusRaw : 'scheduled';
    const defaultPeriod = status === 'finished' ? 'FT' : status === 'live' ? (sportSlug === 'basketball' ? 'Q1' : '1H') : null;
    const livePeriod = String(body.livePeriod || '').trim().slice(0, 20) || defaultPeriod;

    const parseNonNegInt = (val: unknown): number | null => {
      if (val === '' || val === null || val === undefined) return null;
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) return null;
      return Math.min(999, Math.round(n));
    };

    const homeScore = parseNonNegInt(body.homeScore) ?? 0;
    const awayScore = parseNonNegInt(body.awayScore) ?? 0;
    const htHomeScore = parseNonNegInt(body.htHomeScore);
    const htAwayScore = parseNonNegInt(body.htAwayScore);
    const secondHalfStart = String(body.secondHalfStart || '').trim().slice(0, 32) || null;
    const ftEndedAt = String(body.ftEndedAt || '').trim().slice(0, 32) || null;

    const rawGoals = Array.isArray(body.goalEvents) ? body.goalEvents : [];
    const goalEvents = rawGoals
      .slice(0, 40)
      .map((g, idx) => {
        if (!g || typeof g !== 'object') return null;
        const go = g as Record<string, unknown>;
        const playerName = String(go.playerName || '').trim().slice(0, 60);
        const minute = String(go.minute || '').trim().slice(0, 12);
        if (!playerName && !minute) return null;
        const team: 'home' | 'away' = go.team === 'away' ? 'away' : 'home';
        const tRaw = String(go.type || 'goal').toLowerCase();
        const type: 'goal' | 'penalty' | 'own_goal' =
          tRaw === 'penalty' ? 'penalty' : tRaw === 'own_goal' ? 'own_goal' : 'goal';
        return {
          id: String(go.id || `gl-${Date.now()}-${idx}`),
          team,
          minute,
          playerName: playerName || 'Goal',
          type,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const id = existingId || `adm-m-${crypto.randomBytes(4).toString('hex')}`;
    const leagueSlug = leagueName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'custom';
    const isTwoWay = TWO_WAY_ADMIN_SPORTS.has(sportSlug);

    const parseOddVal = (v: unknown): number | null => {
      if (v === '' || v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 1.01 && n <= 1000 ? Number(n.toFixed(2)) : null;
    };

    const odd1 = parseOddVal(body.odd1);
    const oddX = isTwoWay ? null : parseOddVal(body.oddX);
    const odd2 = parseOddVal(body.odd2);

    const markets: MatchRow['markets'] = [];
    if (odd1 && odd2 && (isTwoWay || oddX)) {
      const odds: MatchRow['markets'][number]['odds'] = [
        { id: `${id}-1`, label: '1', price: odd1, status: status === 'finished' ? 'suspended' : 'open' },
      ];
      if (!isTwoWay && oddX) {
        odds.push({ id: `${id}-x`, label: 'X', price: oddX, status: status === 'finished' ? 'suspended' : 'open' });
      }
      odds.push({ id: `${id}-2`, label: '2', price: odd2, status: status === 'finished' ? 'suspended' : 'open' });
      markets.push({
        id: `${id}-${isTwoWay ? 'ml' : '1x2'}`,
        code: isTwoWay ? 'ML' : '1X2',
        name: isTwoWay ? 'Winner' : '1X2',
        odds,
      });
    }

    const match: MatchRow = {
      id,
      kickoff,
      status,
      homeScore,
      awayScore,
      htHomeScore,
      htAwayScore,
      secondHalfStart,
      ftEndedAt,
      goalEvents,
      isCustomAdminMatch: true,
      liveMinute: status === 'live' && body.liveMinute != null && Number.isFinite(Number(body.liveMinute)) ? Number(body.liveMinute) : null,
      livePeriod,
      liveClock: null,
      league: {
        id: `adm-lg-${sportSlug}-${leagueSlug}`,
        name: leagueName,
        country,
        sport: { slug: sportSlug, name: sportName },
      },
      home: { name: homeTeam, shortName: homeTeam.slice(0, 3).toUpperCase() },
      away: { name: awayTeam, shortName: awayTeam.slice(0, 3).toUpperCase() },
      markets,
      stats: null,
    };

    return { match };
  }

  app.get('/api/admin/matches', (req, res) => {
    const authCtx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!authCtx) return;
    res.json({ ok: true, matches: authCtx.st.customMatches || [] });
  });

  app.post('/api/admin/matches', (req, res) => {
    const authCtx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!authCtx) return;
    const { auth, roles, st } = authCtx;
    const result = buildCustomAdminMatch(null, (req.body || {}) as Record<string, unknown>);
    if (!result.match) {
      res.status(400).json({ ok: false, error: result.error || 'Invalid match data' });
      return;
    }
    if (!Array.isArray(st.customMatches)) st.customMatches = [];
    st.customMatches.unshift(result.match);
    recordAdminAudit(
      st,
      auth.phone,
      roles,
      'CUSTOM_MATCH_CREATE',
      result.match.id,
      `${result.match.home.name} vs ${result.match.away.name} (${result.match.league.sport.name} · ${result.match.league.name})`
    );
    saveServerState();
    res.json({ ok: true, match: result.match, matches: st.customMatches });
  });

  app.put('/api/admin/matches/:id', (req, res) => {
    const authCtx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!authCtx) return;
    const { auth, roles, st } = authCtx;
    const targetId = String(req.params.id || '').trim();
    if (!Array.isArray(st.customMatches)) st.customMatches = [];
    const idx = st.customMatches.findIndex((m) => m.id === targetId);
    if (idx < 0) {
      res.status(404).json({ ok: false, error: 'Custom match not found' });
      return;
    }
    const result = buildCustomAdminMatch(targetId, (req.body || {}) as Record<string, unknown>);
    if (!result.match) {
      res.status(400).json({ ok: false, error: result.error || 'Invalid match data' });
      return;
    }
    st.customMatches[idx] = result.match;
    recordAdminAudit(
      st,
      auth.phone,
      roles,
      'CUSTOM_MATCH_UPDATE',
      result.match.id,
      `${result.match.home.name} vs ${result.match.away.name} (${result.match.status} ${result.match.homeScore}-${result.match.awayScore})`
    );
    saveServerState();
    res.json({ ok: true, match: result.match, matches: st.customMatches });
  });

  app.delete('/api/admin/matches/:id', (req, res) => {
    const authCtx = requireStaffRoles(req, res, ['admin', 'trader']);
    if (!authCtx) return;
    const { auth, roles, st } = authCtx;
    const targetId = String(req.params.id || '').trim();
    if (!Array.isArray(st.customMatches)) st.customMatches = [];
    const prev = st.customMatches.find((m) => m.id === targetId);
    if (!prev) {
      res.status(404).json({ ok: false, error: 'Custom match not found' });
      return;
    }
    st.customMatches = st.customMatches.filter((m) => m.id !== targetId);
    recordAdminAudit(
      st,
      auth.phone,
      roles,
      'CUSTOM_MATCH_DELETE',
      targetId,
      `${prev.home.name} vs ${prev.away.name}`
    );
    saveServerState();
    res.json({ ok: true, matches: st.customMatches });
  });

  // --- Banner Management (Admin CRUD, Secure Server File Storage & Public Live Retrieval) ---
  const BANNER_UPLOADS_DIR = IS_VERCEL
    ? path.join(os.tmpdir(), 'winpari-banner-uploads')
    : path.resolve(process.cwd(), 'data', 'banner-uploads');
  const BANNER_FILE_RE = /^bnr-[a-f0-9]{16,32}\.(png|jpg|jpeg|webp)$/;
  const BANNER_UPLOAD_PREFIX = '/api/banners/uploads/';
  const VALID_BANNER_PLACEMENTS = new Set<string>(BANNER_PLACEMENTS.map((p) => p.id));
  const MAX_BANNER_BYTES = 3 * 1024 * 1024; // 3 MB binary cap

  let bannerFlushTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleBannerFlush = () => {
    if (bannerFlushTimer) return;
    bannerFlushTimer = setTimeout(() => {
      bannerFlushTimer = null;
      saveServerState();
    }, 5000);
  };

  const trackCooldown = new Map<string, number>();

  const ensureBannerUploadsDir = () => {
    if (!fs.existsSync(BANNER_UPLOADS_DIR)) {
      fs.mkdirSync(BANNER_UPLOADS_DIR, { recursive: true, mode: 0o750 });
    }
  };

  const detectImageMimeFromBytes = (buf: Buffer): { mime: string; ext: 'png' | 'jpg' | 'webp' } | null => {
    if (buf.length < 12) return null;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return { mime: 'image/png', ext: 'png' };
    }
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { mime: 'image/jpeg', ext: 'jpg' };
    }
    // WebP: RIFF....WEBP
    if (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return { mime: 'image/webp', ext: 'webp' };
    }
    return null;
  };

  const isBannerCurrentlyLive = (b: PromoBanner, nowMs: number): boolean => {
    if (!b.is_active) return false;
    if (b.start_at) {
      const startMs = Date.parse(b.start_at);
      if (Number.isFinite(startMs) && startMs > nowMs) return false;
    }
    if (b.expires_at) {
      const endMs = Date.parse(b.expires_at);
      if (Number.isFinite(endMs) && endMs <= nowMs) return false;
    }
    return true;
  };

  const parseOptionalIsoDate = (raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } => {
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      return { ok: true, value: null };
    }
    const str = String(raw).trim();
    const ms = Date.parse(str);
    if (!Number.isFinite(ms)) {
      return { ok: false, error: 'Invalid date/time format' };
    }
    return { ok: true, value: new Date(ms).toISOString() };
  };

  const removeOrphanBannerUpload = (url: string | null | undefined, banners: PromoBanner[]) => {
    if (!url || !url.startsWith(BANNER_UPLOAD_PREFIX)) return;
    const filename = url.slice(BANNER_UPLOAD_PREFIX.length);
    if (!BANNER_FILE_RE.test(filename)) return;
    const stillUsed = banners.some((b) => b.image_url === url || b.mobile_image_url === url);
    if (stillUsed) return;
    const resolved = path.resolve(BANNER_UPLOADS_DIR, filename);
    if (!resolved.startsWith(BANNER_UPLOADS_DIR + path.sep)) return;
    try {
      if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
    } catch {
      // ignore cleanup failures
    }
  };

  const sortAdminBanners = (list: PromoBanner[]): PromoBanner[] =>
    [...list].sort((a, b) => {
      if (a.placement !== b.placement) return a.placement.localeCompare(b.placement);
      if (a.display_order !== b.display_order) return a.display_order - b.display_order;
      return Date.parse(b.created_at) - Date.parse(a.created_at);
    });

  // Public: serve uploaded banner images with strict filename & path confinement
  app.get('/api/banners/uploads/:filename', (req, res) => {
    const filename = String(req.params.filename || '').trim();
    if (!BANNER_FILE_RE.test(filename)) {
      res.status(400).json({ ok: false, error: 'Invalid image filename' });
      return;
    }
    const resolved = path.resolve(BANNER_UPLOADS_DIR, filename);
    if (!resolved.startsWith(BANNER_UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ ok: false, error: 'Banner image not found' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const mime =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // Public: retrieve ONLY active banners within start/expiry window
  app.get('/api/banners', (req, res) => {
    const st = loadServerState();
    const nowMs = Date.now();
    const placementRaw = String(req.query.placement || '').trim().toLowerCase();
    const filterPlacement = placementRaw && VALID_BANNER_PLACEMENTS.has(placementRaw)
      ? (placementRaw as BannerPlacement)
      : null;

    if (placementRaw && !filterPlacement) {
      res.json({ ok: true, banners: [] });
      return;
    }

    const banners = (st.banners || [])
      .filter((b) => isBannerCurrentlyLive(b, nowMs))
      .filter((b) => !filterPlacement || b.placement === filterPlacement)
      .sort((a, b) => {
        if (a.display_order !== b.display_order) return a.display_order - b.display_order;
        return Date.parse(b.created_at) - Date.parse(a.created_at);
      });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, banners });
  });

  // Public: track banner impression or click (rate-limited, non-blocking persist)
  app.post('/api/banners/:id/track', (req, res) => {
    const st = loadServerState();
    const banner = (st.banners || []).find((b) => b.id === req.params.id);
    if (!banner || !isBannerCurrentlyLive(banner, Date.now())) {
      res.status(404).json({ ok: false, error: 'Banner not found or inactive' });
      return;
    }
    const event = String((req.body as Record<string, unknown> | undefined)?.event || '').trim().toLowerCase();
    if (event !== 'impression' && event !== 'click') {
      res.status(400).json({ ok: false, error: 'Invalid tracking event' });
      return;
    }
    const ip = req.ip || 'unknown';
    const key = `${ip}:${banner.id}:${event}`;
    const now = Date.now();
    const cooldownMs = event === 'impression' ? 30_000 : 2_000;
    const prev = trackCooldown.get(key) ?? 0;
    if (now - prev >= cooldownMs) {
      trackCooldown.set(key, now);
      if (trackCooldown.size > 5000) {
        for (const [k, ts] of trackCooldown.entries()) {
          if (now - ts > 60_000) trackCooldown.delete(k);
        }
      }
      if (event === 'impression') {
        banner.impressions = (Number(banner.impressions) || 0) + 1;
      } else {
        banner.clicks = (Number(banner.clicks) || 0) + 1;
      }
      scheduleBannerFlush();
    }
    res.json({ ok: true });
  });

  // Admin: list all banners (active, inactive, scheduled, expired)
  app.get('/api/admin/banners', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    res.json({ ok: true, banners: sortAdminBanners(ctx.st.banners || []) });
  });

  // Admin: secure image upload stored on server disk (PNG/JPG/WebP, magic-byte verified, <= 3 MB)
  app.post('/api/admin/banners/upload', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const rawDataUrl = String(body.dataUrl || '').trim();
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(rawDataUrl);
    if (!match) {
      res.status(400).json({ ok: false, error: 'Only PNG, JPG, or WebP images are supported.' });
      return;
    }
    const base64Clean = match[2].replace(/\s+/g, '');
    let buf: Buffer;
    try {
      buf = Buffer.from(base64Clean, 'base64');
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid base64 image payload.' });
      return;
    }
    if (buf.length === 0) {
      res.status(400).json({ ok: false, error: 'Uploaded image is empty.' });
      return;
    }
    if (buf.length > MAX_BANNER_BYTES) {
      res.status(413).json({ ok: false, error: 'Image is too large. Maximum allowed size is 3 MB.' });
      return;
    }
    const detected = detectImageMimeFromBytes(buf);
    if (!detected) {
      res.status(400).json({ ok: false, error: 'File contents do not match a valid PNG, JPG, or WebP image.' });
      return;
    }

    ensureBannerUploadsDir();
    const filename = `bnr-${crypto.randomBytes(12).toString('hex')}.${detected.ext}`;
    const resolved = path.resolve(BANNER_UPLOADS_DIR, filename);
    if (!resolved.startsWith(BANNER_UPLOADS_DIR + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid upload destination.' });
      return;
    }
    try {
      fs.writeFileSync(resolved, buf, { mode: 0o640 });
    } catch {
      res.status(500).json({ ok: false, error: 'Failed to store image on server.' });
      return;
    }

    const url = `${BANNER_UPLOAD_PREFIX}${filename}`;
    recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'BANNER_UPLOAD', filename, `${detected.mime} · ${buf.length}B`);
    saveServerState();
    res.status(201).json({ ok: true, url, mime: detected.mime, sizeBytes: buf.length });
  });

  const validateBannerPayload = (body: Record<string, unknown>, existing?: PromoBanner) => {
    const title = String(body.title ?? existing?.title ?? '').trim().slice(0, 120);
    if (!title) return { ok: false as const, error: 'Banner title is required.' };

    const description = String(body.description ?? existing?.description ?? '').trim().slice(0, 260);
    const imageUrl = String(body.image_url ?? body.imageUrl ?? existing?.image_url ?? '').trim();
    if (!isSafeBannerImageUrl(imageUrl)) {
      return { ok: false as const, error: 'Enter a valid desktop image URL (https://, http://, or uploaded path).' };
    }

    const rawMobile = body.mobile_image_url !== undefined ? body.mobile_image_url : body.mobileImageUrl;
    const mobileImageUrl =
      rawMobile === undefined
        ? (existing?.mobile_image_url ?? null)
        : String(rawMobile || '').trim() || null;
    if (mobileImageUrl && !isSafeBannerImageUrl(mobileImageUrl)) {
      return { ok: false as const, error: 'Enter a valid mobile image URL (https://, http://, or uploaded path).' };
    }

    const rawDest = body.destination_url !== undefined ? body.destination_url : body.destinationUrl;
    const destinationUrl =
      rawDest === undefined ? (existing?.destination_url ?? '') : String(rawDest || '').trim();
    if (destinationUrl && !isSafeBannerDestinationUrl(destinationUrl)) {
      return { ok: false as const, error: 'Destination URL must be a valid internal route or https:// / http:// link.' };
    }

    const placementRaw = String(body.placement ?? existing?.placement ?? 'homepage').trim().toLowerCase();
    if (!VALID_BANNER_PLACEMENTS.has(placementRaw)) {
      return { ok: false as const, error: 'Select a valid display location.' };
    }

    const rawOrder = body.display_order !== undefined ? body.display_order : body.displayOrder;
    const displayOrder =
      rawOrder === undefined
        ? (existing?.display_order ?? 1)
        : Math.max(0, Math.min(9999, Math.round(Number(rawOrder) || 0)));

    const rawActive = body.is_active !== undefined ? body.is_active : body.isActive;
    const isActive = rawActive === undefined ? (existing?.is_active ?? true) : Boolean(rawActive);

    const startParsed = parseOptionalIsoDate(body.start_at !== undefined ? body.start_at : body.startAt !== undefined ? body.startAt : existing?.start_at);
    if (!startParsed.ok) return { ok: false as const, error: `Start date: ${startParsed.error}` };

    const expiresParsed = parseOptionalIsoDate(body.expires_at !== undefined ? body.expires_at : body.expiresAt !== undefined ? body.expiresAt : existing?.expires_at);
    if (!expiresParsed.ok) return { ok: false as const, error: `Expiry date: ${expiresParsed.error}` };

    if (startParsed.value && expiresParsed.value && Date.parse(expiresParsed.value) <= Date.parse(startParsed.value)) {
      return { ok: false as const, error: 'Expiry date must be after the start date.' };
    }

    return {
      ok: true as const,
      data: {
        title,
        description,
        image_url: imageUrl,
        mobile_image_url: mobileImageUrl,
        destination_url: destinationUrl,
        placement: placementRaw as BannerPlacement,
        display_order: displayOrder,
        is_active: isActive,
        start_at: startParsed.value,
        expires_at: expiresParsed.value,
      },
    };
  };

  // Admin: create banner
  app.post('/api/admin/banners', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    const parsed = validateBannerPayload((req.body || {}) as Record<string, unknown>);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }
    const nowIso = new Date().toISOString();
    const banner: PromoBanner = {
      id: `bnr-${crypto.randomBytes(6).toString('hex')}`,
      ...parsed.data,
      impressions: 0,
      clicks: 0,
      created_at: nowIso,
      updated_at: nowIso,
    };
    if (!Array.isArray(ctx.st.banners)) ctx.st.banners = [];
    ctx.st.banners.push(banner);
    recordAdminAudit(
      ctx.st,
      ctx.auth.phone,
      ctx.roles,
      'BANNER_CREATE',
      banner.id,
      `${banner.placement} · ${banner.title}`
    );
    saveServerState();
    res.status(201).json({ ok: true, banner, banners: sortAdminBanners(ctx.st.banners) });
  });

  // Admin: update banner
  app.put('/api/admin/banners/:id', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    if (!Array.isArray(ctx.st.banners)) ctx.st.banners = [];
    const idx = ctx.st.banners.findIndex((b) => b.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ ok: false, error: 'Banner not found' });
      return;
    }
    const existing = ctx.st.banners[idx];
    const parsed = validateBannerPayload((req.body || {}) as Record<string, unknown>, existing);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }
    const updated: PromoBanner = {
      ...existing,
      ...parsed.data,
      updated_at: new Date().toISOString(),
    };
    ctx.st.banners[idx] = updated;
    if (existing.image_url !== updated.image_url) {
      removeOrphanBannerUpload(existing.image_url, ctx.st.banners);
    }
    if (existing.mobile_image_url && existing.mobile_image_url !== updated.mobile_image_url) {
      removeOrphanBannerUpload(existing.mobile_image_url, ctx.st.banners);
    }
    recordAdminAudit(
      ctx.st,
      ctx.auth.phone,
      ctx.roles,
      'BANNER_UPDATE',
      updated.id,
      `${updated.placement} · ${updated.title} · active=${updated.is_active}`
    );
    saveServerState();
    res.json({ ok: true, banner: updated, banners: sortAdminBanners(ctx.st.banners) });
  });

  // Admin: quick activate/deactivate toggle
  app.patch('/api/admin/banners/:id/toggle', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    if (!Array.isArray(ctx.st.banners)) ctx.st.banners = [];
    const banner = ctx.st.banners.find((b) => b.id === req.params.id);
    if (!banner) {
      res.status(404).json({ ok: false, error: 'Banner not found' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    banner.is_active = body.is_active !== undefined ? Boolean(body.is_active) : !banner.is_active;
    banner.updated_at = new Date().toISOString();
    recordAdminAudit(
      ctx.st,
      ctx.auth.phone,
      ctx.roles,
      'BANNER_TOGGLE',
      banner.id,
      `${banner.title} · active=${banner.is_active}`
    );
    saveServerState();
    res.json({ ok: true, banner, banners: sortAdminBanners(ctx.st.banners) });
  });

  // Admin: delete banner & remove unused local upload files
  app.delete('/api/admin/banners/:id', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    if (!Array.isArray(ctx.st.banners)) ctx.st.banners = [];
    const idx = ctx.st.banners.findIndex((b) => b.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ ok: false, error: 'Banner not found' });
      return;
    }
    const [removed] = ctx.st.banners.splice(idx, 1);
    removeOrphanBannerUpload(removed.image_url, ctx.st.banners);
    removeOrphanBannerUpload(removed.mobile_image_url, ctx.st.banners);
    recordAdminAudit(
      ctx.st,
      ctx.auth.phone,
      ctx.roles,
      'BANNER_DELETE',
      removed.id,
      `${removed.placement} · ${removed.title}`
    );
    saveServerState();
    res.json({ ok: true, banners: sortAdminBanners(ctx.st.banners) });
  });

  // --- Quick Filter Strip (Public read + Admin-only CRUD / reorder / toggle / restore defaults) ---
  app.get('/api/quick-filter-strip', (_req, res) => {
    const st = loadServerState();
    const config = normalizeStoredQuickFilterStrip(st.quickFilterStrip);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, config });
  });

  app.get('/api/admin/quick-filter-strip', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    const config = normalizeStoredQuickFilterStrip(ctx.st.quickFilterStrip);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, config });
  });

  app.put('/api/admin/quick-filter-strip', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    const parsed = sanitizeQuickFilterStripInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }
    const nowIso = new Date().toISOString();
    ctx.st.quickFilterStrip = {
      ...parsed.data,
      updatedAt: nowIso,
      updatedBy: ctx.auth.phone,
    };
    recordAdminAudit(
      ctx.st,
      ctx.auth.phone,
      ctx.roles,
      'QUICK_FILTER_STRIP_UPDATE',
      'home_quick_strip',
      `stripEnabled=${ctx.st.quickFilterStrip.stripEnabled} tiles=${ctx.st.quickFilterStrip.tiles.length} visible=${ctx.st.quickFilterStrip.tiles.filter((t) => t.enabled).length}`
    );
    saveServerState();
    res.json({ ok: true, config: ctx.st.quickFilterStrip });
  });

  app.post('/api/admin/quick-filter-strip/reset', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    const nowIso = new Date().toISOString();
    ctx.st.quickFilterStrip = {
      ...createDefaultQuickFilterStripConfig(),
      updatedAt: nowIso,
      updatedBy: ctx.auth.phone,
    };
    recordAdminAudit(
      ctx.st,
      ctx.auth.phone,
      ctx.roles,
      'QUICK_FILTER_STRIP_RESET',
      'home_quick_strip',
      'Restored default 4 quick filter tiles'
    );
    saveServerState();
    res.json({ ok: true, config: ctx.st.quickFilterStrip });
  });

  registerAgentDepositRoutes(app, {
    getBearerAuth,
    requireStaffRoles,
    recordAdminAudit,
    bumpUserServerVersion,
    creditCompletedPaymentIntent: (st, intent, description, notifTitle) =>
      creditCompletedPaymentIntent(st, intent as unknown as typeof st.paymentIntents[number], description, notifTitle),
  });

  registerCashoutAndWalletRoutes(app, {
    getBearerAuth,
    requireStaffRoles,
    recordAdminAudit,
    bumpUserServerVersion,
    fetchSportsbookBundle,
  });

  registerCasinoRoutes(app, {
    getBearerAuth,
    requireStaffRoles,
    recordAdminAudit,
  });

  registerWithdrawalRoutes(app, {
    getBearerAuth,
    requireStaffRoles,
    recordAdminAudit,
    bumpUserServerVersion,
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.originalUrl.startsWith('/api')) {
      const eObj = err as { type?: string; status?: number; message?: string };
      const status = eObj?.type === 'entity.parse.failed' || eObj?.status === 400 ? 400 : 500;
      res.status(status).json({
        ok: false,
        error: eObj?.message || 'Internal server error',
      });
      return;
    }
    next(err);
  });

  if (serveStatic) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, allowedHosts: true, hmr: false, ws: false },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return { app, server };
}

async function startServer() {
  const { server } = await createExpressApp({ withWebSockets: true, serveStatic: true });
  if (!server) return;
  server.listen(PORT, HOST, () => {
    console.log(`WinPari server running at http://${HOST}:${PORT}`);
  });
}

if (!IS_VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start WinPari server:', err);
    process.exit(1);
  });
}
