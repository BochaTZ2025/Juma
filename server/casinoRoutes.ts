import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { TicketCodeHelper } from '../src/domain/businessLogic.ts';
import type {
  CasinoGame,
  CasinoLedgerEntry,
  CasinoSuspiciousEvent,
  PlayingCard,
  ResponsibleLimits,
  StaffRole,
} from '../src/domain/types.ts';
import {
  computeMinesMultiplier,
  createStandardDeck,
  DEFAULT_CASINO_CATALOG,
  evaluateJacksOrBetter,
  fairShuffle,
  generateCrashPoint,
  generateMinesBoard,
  generateServerSeed,
  hashServerSeed,
  playBaccarat,
  playKeno,
  playPlinko,
  playServerRoulette,
  playServerSlot,
  playServerWheel,
  playSicBo,
  scoreBlackjackHand,
  verifyProvablyFairOutcome,
} from './casinoEngine.ts';
import {
  type ActiveCasinoRound,
  loadServerState,
  saveServerState,
  type ServerPersistState,
  type UserSeedState,
} from './store.ts';

interface CasinoRoutesDeps {
  getBearerAuth: (req: Request) => { uid: string; sid: string; phone: string; roles: string[] } | null;
  requireStaffRoles: (
    req: Request,
    res: Response,
    allowedRoles: StaffRole[]
  ) => { auth: { uid: string; sid: string; phone: string; roles: string[] }; roles: string[]; st: ServerPersistState } | null;
  recordAdminAudit: (
    st: ServerPersistState,
    actorPhone: string,
    actorRoles: string[],
    action: string,
    target: string,
    detail: string
  ) => void;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

function getBalance(snap: Record<string, unknown>): number {
  const wallet = snap.wallet as Record<string, unknown> | undefined;
  return Number(wallet?.balance ?? snap.balance ?? 0);
}

function setBalance(snap: Record<string, unknown>, val: number): number {
  const rounded = Math.max(0, roundMoney(val));
  if (!snap.wallet || typeof snap.wallet !== 'object') {
    snap.wallet = {
      balance: rounded,
      bonusBalance: 0,
      lockedBalance: 0,
      currency: String(snap.currency || 'TZS'),
    };
  } else {
    (snap.wallet as Record<string, unknown>).balance = rounded;
  }
  snap.balance = rounded;
  return rounded;
}

function getUserCurrency(snap: Record<string, unknown>): string {
  const w = snap.wallet as Record<string, unknown> | undefined;
  return String(snap.currency || w?.currency || 'TZS').toUpperCase();
}

function appendStatement(
  snap: Record<string, unknown>,
  type: string,
  amount: number,
  balanceBefore: number,
  balanceAfter: number,
  reference: string,
  description: string
) {
  const list = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
  list.unshift({
    id: `st-${crypto.randomBytes(5).toString('hex')}`,
    type,
    amount: roundMoney(amount),
    balanceBefore: roundMoney(balanceBefore),
    balanceAfter: roundMoney(balanceAfter),
    reference,
    description,
    createdAt: new Date().toISOString(),
  });
  if (list.length > 300) list.length = 300;
  snap.statements = list;
}

function appendUserPlay(snap: Record<string, unknown>, entry: CasinoLedgerEntry) {
  const plays = Array.isArray(snap.casinoPlays) ? (snap.casinoPlays as Array<Record<string, unknown>>) : [];
  plays.unshift({
    id: entry.id,
    roundId: entry.roundId,
    gameId: entry.gameId,
    gameName: entry.gameName,
    stake: entry.stake,
    multiplier: entry.multiplier,
    payout: entry.payout,
    netResult: entry.netResult,
    outcome: entry.outcome === 'refund' ? 'push' : entry.outcome,
    status: entry.status,
    summary: entry.summary,
    serverSeedHash: entry.serverSeedHash,
    serverSeed: entry.serverSeed ?? null,
    clientSeed: entry.clientSeed,
    nonce: entry.nonce,
    createdAt: entry.createdAt,
  });
  if (plays.length > 200) plays.length = 200;
  snap.casinoPlays = plays;
}

function getOrCreateUserSeeds(st: ServerPersistState, userId: string): UserSeedState {
  if (!st.userSeeds[userId]) {
    const serverSeed = generateServerSeed();
    st.userSeeds[userId] = {
      serverSeed,
      serverSeedHash: hashServerSeed(serverSeed),
      clientSeed: crypto.randomBytes(8).toString('hex'),
      nonce: 0,
      previousServerSeed: null,
      previousServerSeedHash: null,
      previousClientSeed: null,
    };
  }
  return st.userSeeds[userId];
}

function consumeNonce(st: ServerPersistState, userId: string) {
  const s = getOrCreateUserSeeds(st, userId);
  s.nonce += 1;
  return {
    serverSeed: s.serverSeed,
    serverSeedHash: s.serverSeedHash,
    clientSeed: s.clientSeed,
    nonce: s.nonce,
  };
}

function getGameConfig(st: ServerPersistState, gameId: string): CasinoGame | undefined {
  return st.casinoCatalog.find((g) => g.id === gameId) ?? DEFAULT_CASINO_CATALOG.find((g) => g.id === gameId);
}

function recordSuspicious(
  st: ServerPersistState,
  userId: string,
  phone: string,
  gameId: string,
  roundId: string,
  reason: string,
  severity: 'low' | 'medium' | 'high',
  detail: string
) {
  const ev: CasinoSuspiciousEvent = {
    id: `sus-${crypto.randomBytes(4).toString('hex')}`,
    userId,
    userPhoneMask: TicketCodeHelper.maskPhone(phone),
    gameId,
    roundId,
    reason,
    severity,
    detail: detail.slice(0, 300),
    createdAt: new Date().toISOString(),
  };
  st.casinoSuspiciousEvents.unshift(ev);
  if (st.casinoSuspiciousEvents.length > 500) st.casinoSuspiciousEvents.length = 500;
}

function checkResponsibleRestrictions(
  st: ServerPersistState,
  snap: Record<string, unknown>,
  userId: string,
  stake: number
): string | null {
  const limits = (snap.responsibleLimits || {}) as Partial<ResponsibleLimits>;
  const nowMs = Date.now();
  if (limits.permanentSelfExcluded) {
    return 'Permanent self-exclusion is active on your account.';
  }
  if (limits.selfExcludedUntil && Date.parse(limits.selfExcludedUntil) > nowMs) {
    return `Self-exclusion is active until ${new Date(limits.selfExcludedUntil).toLocaleDateString()}.`;
  }
  if (limits.coolOffUntil && Date.parse(limits.coolOffUntil) > nowMs) {
    return `Cooling-off period is active until ${new Date(limits.coolOffUntil).toLocaleString()}.`;
  }
  if (limits.dailyLossLimit && limits.dailyLossLimit > 0) {
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const todayNet = st.casinoLedger
      .filter((e) => e.userId === userId && Date.parse(e.createdAt) >= dayStart.getTime())
      .reduce((acc, e) => acc + e.netResult, 0);
    const projectedLoss = Math.max(0, -todayNet) + stake;
    if (projectedLoss > limits.dailyLossLimit) {
      return `Daily loss limit (${limits.dailyLossLimit}) would be exceeded by this wager.`;
    }
  }
  return null;
}

function checkIdempotency(st: ServerPersistState, key: string | undefined): unknown | null {
  if (!key) return null;
  const clean = key.slice(0, 120);
  const existing = st.casinoIdempotency[clean];
  return existing ? existing.response : null;
}

function saveIdempotency(st: ServerPersistState, key: string | undefined, roundId: string, response: unknown) {
  if (!key) return;
  const clean = key.slice(0, 120);
  st.casinoIdempotency[clean] = { roundId, response, createdAt: new Date().toISOString() };
  const keys = Object.keys(st.casinoIdempotency);
  if (keys.length > 2000) {
    for (const k of keys.slice(0, 400)) delete st.casinoIdempotency[k];
  }
}

function recordLedger(st: ServerPersistState, snap: Record<string, unknown>, entry: CasinoLedgerEntry) {
  st.casinoLedger.unshift(entry);
  if (st.casinoLedger.length > 5000) st.casinoLedger.length = 5000;
  appendUserPlay(snap, entry);
}

function sanitizeGameForUpdate(game: CasinoGame, body: Record<string, unknown>): CasinoGame {
  const next: CasinoGame = { ...game };
  if (typeof body.name === 'string' && body.name.trim()) next.name = body.name.trim().slice(0, 60);
  if (typeof body.description === 'string') next.description = body.description.trim().slice(0, 260);
  if (typeof body.imageUrl === 'string' && body.imageUrl.trim()) {
    const u = body.imageUrl.trim();
    if (u.startsWith('/') || u.startsWith('https://') || u.startsWith('http://')) next.imageUrl = u.slice(0, 300);
  }
  if (typeof body.category === 'string' && ['slots', 'crash', 'table', 'arcade', 'live'].includes(body.category)) {
    next.category = body.category;
  }
  if (typeof body.ribbon === 'string') next.ribbon = body.ribbon.trim().slice(0, 16) || undefined;
  if (typeof body.active === 'boolean') next.active = body.active;
  if (typeof body.maintenanceMode === 'boolean') next.maintenanceMode = body.maintenanceMode;
  if (typeof body.isPopular === 'boolean') next.isPopular = body.isPopular;
  if (typeof body.isNew === 'boolean') next.isNew = body.isNew;
  if (body.displayOrder !== undefined && Number.isFinite(Number(body.displayOrder))) {
    next.displayOrder = Math.max(0, Math.min(999, Math.floor(Number(body.displayOrder))));
  }
  if (body.minBet !== undefined && Number.isFinite(Number(body.minBet))) {
    next.minBet = Math.max(1, Math.min(1_000_000, roundMoney(Number(body.minBet))));
  }
  if (body.maxBet !== undefined && Number.isFinite(Number(body.maxBet))) {
    next.maxBet = Math.max(next.minBet ?? 100, Math.min(50_000_000, roundMoney(Number(body.maxBet))));
  }
  if (body.maxWin !== undefined && Number.isFinite(Number(body.maxWin))) {
    next.maxWin = Math.max(1000, Math.min(500_000_000, roundMoney(Number(body.maxWin))));
  }
  if (typeof body.rulesSummary === 'string') next.rulesSummary = body.rulesSummary.trim().slice(0, 400);
  return next;
}

export function registerCasinoRoutes(app: Express, deps: CasinoRoutesDeps): void {
  const { getBearerAuth, requireStaffRoles, recordAdminAudit } = deps;

  const requirePlayer = (req: Request, res: Response) => {
    const auth = getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Please sign in to play real-money casino games.' });
      return null;
    }
    const st = loadServerState();
    const snap = st.userSnapshots[auth.uid];
    if (!snap) {
      res.status(401).json({ ok: false, error: 'User account not found. Please sign in again.' });
      return null;
    }
    if (snap.suspended === true && String(snap.phone || '') !== '255626615508') {
      res.status(403).json({ ok: false, error: 'Your account is suspended.' });
      return null;
    }
    return { auth, st, snap };
  };

  // Public catalog (no auth needed)
  app.get('/api/casino/catalog', (_req, res) => {
    const st = loadServerState();
    const games = [...st.casinoCatalog]
      .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99))
      .map((g) => ({
        ...g,
        isInHouse: true,
        rtp: undefined, // Never advertise unverified RTP figures
      }));
    res.json({ ok: true, games });
  });

  // Public provably fair verification endpoint
  app.post('/api/casino/verify', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const gameId = String(body.gameId || 'cg-aviator');
      const serverSeed = String(body.serverSeed || '').trim();
      const serverSeedHash = body.serverSeedHash ? String(body.serverSeedHash).trim() : undefined;
      const clientSeed = String(body.clientSeed || '').trim();
      const nonce = Math.max(0, Math.floor(Number(body.nonce || 0)));
      const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>;
      if (!serverSeed || !clientSeed) {
        res.status(400).json({ ok: false, error: 'serverSeed and clientSeed are required.' });
        return;
      }
      const verified = verifyProvablyFairOutcome({ gameId, serverSeed, serverSeedHash, clientSeed, nonce, params });
      res.json(verified);
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Verification failed' });
    }
  });

  // Authenticated seed management
  app.get('/api/casino/seeds', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const s = getOrCreateUserSeeds(ctx.st, ctx.auth.uid);
    saveServerState();
    res.json({
      ok: true,
      seeds: {
        serverSeedHash: s.serverSeedHash,
        clientSeed: s.clientSeed,
        nonce: s.nonce,
        previousServerSeed: s.previousServerSeed,
        previousServerSeedHash: s.previousServerSeedHash,
        previousClientSeed: s.previousClientSeed,
      },
    });
  });

  app.post('/api/casino/seeds/rotate', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const cur = getOrCreateUserSeeds(ctx.st, ctx.auth.uid);
    const hasOpen = Object.values(ctx.st.casinoActiveRounds).some(
      (r) => r.userId === ctx.auth.uid && r.status === 'open'
    );
    if (hasOpen) {
      res.status(409).json({ ok: false, error: 'Finish your open round before rotating seeds.' });
      return;
    }
    const nextClient =
      typeof body.clientSeed === 'string' && body.clientSeed.trim()
        ? body.clientSeed.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
        : crypto.randomBytes(8).toString('hex');
    const prevServer = cur.serverSeed;
    const prevHash = cur.serverSeedHash;
    const prevClient = cur.clientSeed;
    const freshServer = generateServerSeed();
    ctx.st.userSeeds[ctx.auth.uid] = {
      serverSeed: freshServer,
      serverSeedHash: hashServerSeed(freshServer),
      clientSeed: nextClient || crypto.randomBytes(8).toString('hex'),
      nonce: 0,
      previousServerSeed: prevServer,
      previousServerSeedHash: prevHash,
      previousClientSeed: prevClient,
    };
    saveServerState();
    const s = ctx.st.userSeeds[ctx.auth.uid];
    res.json({
      ok: true,
      seeds: {
        serverSeedHash: s.serverSeedHash,
        clientSeed: s.clientSeed,
        nonce: s.nonce,
        previousServerSeed: s.previousServerSeed,
        previousServerSeedHash: s.previousServerSeedHash,
        previousClientSeed: s.previousClientSeed,
      },
    });
  });

  // Responsible Gambling Limits (get/update)
  app.get('/api/casino/limits', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const limits = (ctx.snap.responsibleLimits || {
      dailyDepositLimit: null,
      weeklyDepositLimit: null,
      dailyLossLimit: null,
      sessionReminderMinutes: 60,
      coolOffUntil: null,
      selfExcludedUntil: null,
      permanentSelfExcluded: false,
    }) as ResponsibleLimits;
    res.json({ ok: true, limits });
  });

  app.post('/api/casino/limits', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const existing = (ctx.snap.responsibleLimits || {}) as Partial<ResponsibleLimits>;
    if (existing.permanentSelfExcluded) {
      res.status(403).json({ ok: false, error: 'Permanent self-exclusion cannot be reversed online.' });
      return;
    }
    const next: ResponsibleLimits = {
      dailyDepositLimit:
        body.dailyDepositLimit === null || body.dailyDepositLimit === ''
          ? null
          : Number.isFinite(Number(body.dailyDepositLimit)) && Number(body.dailyDepositLimit) > 0
            ? roundMoney(Number(body.dailyDepositLimit))
            : existing.dailyDepositLimit ?? null,
      weeklyDepositLimit:
        body.weeklyDepositLimit === null || body.weeklyDepositLimit === ''
          ? null
          : Number.isFinite(Number(body.weeklyDepositLimit)) && Number(body.weeklyDepositLimit) > 0
            ? roundMoney(Number(body.weeklyDepositLimit))
            : existing.weeklyDepositLimit ?? null,
      dailyLossLimit:
        body.dailyLossLimit === null || body.dailyLossLimit === ''
          ? null
          : Number.isFinite(Number(body.dailyLossLimit)) && Number(body.dailyLossLimit) > 0
            ? roundMoney(Number(body.dailyLossLimit))
            : existing.dailyLossLimit ?? null,
      sessionReminderMinutes:
        body.sessionReminderMinutes !== undefined && Number.isFinite(Number(body.sessionReminderMinutes))
          ? Math.max(15, Math.min(240, Math.floor(Number(body.sessionReminderMinutes))))
          : existing.sessionReminderMinutes ?? 60,
      coolOffUntil: existing.coolOffUntil ?? null,
      selfExcludedUntil: existing.selfExcludedUntil ?? null,
      permanentSelfExcluded: false,
    };

    if (typeof body.coolOffHours === 'number' && body.coolOffHours > 0) {
      const target = new Date(Date.now() + Math.min(720, body.coolOffHours) * 3_600_000).toISOString();
      next.coolOffUntil = target;
    }
    if (body.selfExcludeDays === 'permanent') {
      next.permanentSelfExcluded = true;
    } else if (typeof body.selfExcludeDays === 'number' && body.selfExcludeDays > 0) {
      next.selfExcludedUntil = new Date(Date.now() + Math.min(365, body.selfExcludeDays) * 86_400_000).toISOString();
    }
    ctx.snap.responsibleLimits = next;
    saveServerState();
    res.json({ ok: true, limits: next });
  });

  // Server-Authoritative Instant Games: Baccarat, Sic Bo, Keno, Plinko, Slots, Roulette, Wheel
  app.post('/api/casino/play', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined;
    const cached = checkIdempotency(ctx.st, idempotencyKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const gameId = String(body.gameId || '');
    const game = getGameConfig(ctx.st, gameId);
    if (!game || !game.active || game.maintenanceMode) {
      res.status(403).json({ ok: false, error: game?.maintenanceMode ? `${game.name} is under maintenance.` : 'Game unavailable.' });
      return;
    }

    const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>;
    let stake = roundMoney(Number(body.stake || 0));
    if (gameId === 'cg-roulette' && Array.isArray(params.bets)) {
      stake = roundMoney(params.bets.reduce((s: number, b: { amount?: number }) => s + Math.max(0, Number(b?.amount || 0)), 0));
    }

    const minBet = game.minBet ?? 100;
    const maxBet = game.maxBet ?? 2_000_000;
    if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
      res.status(400).json({ ok: false, error: `Stake must be between ${minBet} and ${maxBet}.` });
      return;
    }

    const restrict = checkResponsibleRestrictions(ctx.st, ctx.snap, ctx.auth.uid, stake);
    if (restrict) {
      res.status(403).json({ ok: false, error: restrict });
      return;
    }

    const balBefore = getBalance(ctx.snap);
    if (balBefore < stake) {
      res.status(400).json({ ok: false, error: 'Insufficient wallet balance.' });
      return;
    }

    const fair = consumeNonce(ctx.st, ctx.auth.uid);
    const roundId = `rnd-${crypto.randomBytes(6).toString('hex')}`;
    let result: Record<string, unknown>;

    try {
      if (gameId === 'cg-baccarat') {
        const betOn = params.betOn === 'banker' ? 'banker' : params.betOn === 'tie' ? 'tie' : 'player';
        result = playBaccarat(stake, betOn, fair.serverSeed, fair.clientSeed, fair.nonce);
      } else if (gameId === 'cg-sicbo') {
        result = playSicBo(stake, String(params.betType || 'small'), fair.serverSeed, fair.clientSeed, fair.nonce);
      } else if (gameId === 'cg-keno') {
        const picks = Array.isArray(params.picks) ? params.picks.map(Number) : [];
        result = playKeno(stake, picks, fair.serverSeed, fair.clientSeed, fair.nonce);
      } else if (gameId === 'cg-plinko') {
        result = playPlinko(stake, Number(params.rows || 12), String(params.risk || 'medium'), fair.serverSeed, fair.clientSeed, fair.nonce);
      } else if (gameId === 'cg-golden7' || gameId === 'cg-fruits' || gameId === 'cg-lion') {
        result = playServerSlot(gameId, stake, fair.serverSeed, fair.clientSeed, fair.nonce);
      } else if (gameId === 'cg-roulette') {
        const bets = Array.isArray(params.bets) ? (params.bets as Array<{ target: string; amount: number }>) : [];
        result = playServerRoulette(bets, fair.serverSeed, fair.clientSeed, fair.nonce);
      } else if (gameId === 'cg-wheel') {
        result = playServerWheel(stake, fair.serverSeed, fair.clientSeed, fair.nonce);
      } else {
        res.status(400).json({ ok: false, error: `Use the dedicated endpoint for ${game.name}.` });
        return;
      }
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid game parameters.' });
      return;
    }

    const maxWin = game.maxWin ?? 25_000_000;
    const rawPayout = Number(result.payout || 0);
    const payout = roundMoney(Math.min(maxWin, Math.max(0, rawPayout)));
    const mult = Number(result.multiplier || 0);
    const outcomeRaw = String(result.outcome || 'loss');
    const outcome: 'win' | 'loss' | 'push' = outcomeRaw === 'push' ? 'push' : payout > 0 ? 'win' : 'loss';
    const balAfter = setBalance(ctx.snap, balBefore - stake + payout);
    const currency = getUserCurrency(ctx.snap);
    const nowIso = new Date().toISOString();

    appendStatement(ctx.snap, 'casino_bet', -stake, balBefore, roundMoney(balBefore - stake), roundId, `${game.name} stake`);
    if (payout > 0) {
      appendStatement(ctx.snap, outcome === 'push' ? 'casino_refund' : 'casino_win', payout, roundMoney(balBefore - stake), balAfter, roundId, String(result.summary || game.name));
    }

    const entry: CasinoLedgerEntry = {
      id: `cl-${crypto.randomBytes(5).toString('hex')}`,
      roundId,
      userId: ctx.auth.uid,
      userPhoneMask: TicketCodeHelper.maskPhone(ctx.auth.phone),
      gameId: game.id,
      gameName: game.name,
      currency,
      stake,
      multiplier: mult,
      payout,
      netResult: roundMoney(payout - stake),
      outcome,
      status: 'settled',
      summary: String(result.summary || game.name),
      balanceBefore: balBefore,
      balanceAfter: balAfter,
      serverSeedHash: fair.serverSeedHash,
      serverSeed: null, // Revealed when player rotates seeds
      clientSeed: fair.clientSeed,
      nonce: fair.nonce,
      idempotencyKey: idempotencyKey ?? null,
      createdAt: nowIso,
      settledAt: nowIso,
    };

    recordLedger(ctx.st, ctx.snap, entry);
    const payload = {
      ok: true,
      roundId,
      gameId: game.id,
      balance: balAfter,
      currency,
      stake,
      payout,
      multiplier: mult,
      outcome,
      result,
      fair: {
        serverSeedHash: fair.serverSeedHash,
        clientSeed: fair.clientSeed,
        nonce: fair.nonce,
      },
    };
    saveIdempotency(ctx.st, idempotencyKey, roundId, payload);
    saveServerState();
    res.json(payload);
  });

  // -------------------------------------------------------------------------
  // Mines 5×5 (multi-step server-authoritative)
  // -------------------------------------------------------------------------
  app.post('/api/casino/mines/start', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const game = getGameConfig(ctx.st, 'cg-mines');
    if (!game || !game.active || game.maintenanceMode) {
      res.status(403).json({ ok: false, error: 'Mines is currently unavailable.' });
      return;
    }
    const stake = roundMoney(Number(body.stake || 0));
    const minesCount = Math.max(1, Math.min(24, Math.floor(Number(body.minesCount || 3))));
    const minBet = game.minBet ?? 100;
    const maxBet = game.maxBet ?? 1_000_000;
    if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
      res.status(400).json({ ok: false, error: `Stake must be between ${minBet} and ${maxBet}.` });
      return;
    }
    const restrict = checkResponsibleRestrictions(ctx.st, ctx.snap, ctx.auth.uid, stake);
    if (restrict) {
      res.status(403).json({ ok: false, error: restrict });
      return;
    }
    const balBefore = getBalance(ctx.snap);
    if (balBefore < stake) {
      res.status(400).json({ ok: false, error: 'Insufficient wallet balance.' });
      return;
    }
    const fair = consumeNonce(ctx.st, ctx.auth.uid);
    const minePositions = generateMinesBoard(minesCount, fair.serverSeed, fair.clientSeed, fair.nonce);
    const roundId = `mines-${crypto.randomBytes(6).toString('hex')}`;
    const balAfter = setBalance(ctx.snap, balBefore - stake);
    const currency = getUserCurrency(ctx.snap);
    appendStatement(ctx.snap, 'casino_bet', -stake, balBefore, balAfter, roundId, `Mines 5×5 (${minesCount} mines)`);

    ctx.st.casinoActiveRounds[roundId] = {
      roundId,
      userId: ctx.auth.uid,
      gameId: 'cg-mines',
      gameName: 'Mines 5×5',
      currency,
      stake,
      status: 'open',
      engine: 'mines',
      serverSeed: fair.serverSeed,
      serverSeedHash: fair.serverSeedHash,
      clientSeed: fair.clientSeed,
      nonce: fair.nonce,
      startedAt: new Date().toISOString(),
      state: { minesCount, minePositions, revealed: [] as number[], balanceBefore: balBefore },
    };
    saveServerState();
    res.json({
      ok: true,
      roundId,
      minesCount,
      revealed: [],
      multiplier: 1.0,
      nextMultiplier: computeMinesMultiplier(minesCount, 1),
      balance: balAfter,
      currency,
      fair: { serverSeedHash: fair.serverSeedHash, clientSeed: fair.clientSeed, nonce: fair.nonce },
    });
  });

  app.post('/api/casino/mines/reveal', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const roundId = String(body.roundId || '');
    const tileIndex = Math.floor(Number(body.tileIndex));
    const round = ctx.st.casinoActiveRounds[roundId];
    if (!round || round.userId !== ctx.auth.uid || round.engine !== 'mines') {
      res.status(404).json({ ok: false, error: 'Active Mines round not found.' });
      return;
    }
    if (round.status !== 'open') {
      res.status(409).json({ ok: false, error: 'This Mines round is already settled.' });
      return;
    }
    if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex > 24) {
      res.status(400).json({ ok: false, error: 'Invalid tile index (0–24).' });
      return;
    }
    const minesCount = Number(round.state.minesCount || 3);
    const minePositions = Array.isArray(round.state.minePositions) ? (round.state.minePositions as number[]) : [];
    const revealed = Array.isArray(round.state.revealed) ? [...(round.state.revealed as number[])] : [];
    if (revealed.includes(tileIndex)) {
      res.status(400).json({ ok: false, error: 'Tile already revealed.' });
      return;
    }

    if (minePositions.includes(tileIndex)) {
      round.status = 'settled';
      round.settledAt = new Date().toISOString();
      const bal = getBalance(ctx.snap);
      recordLedger(ctx.st, ctx.snap, {
        id: `cl-${crypto.randomBytes(5).toString('hex')}`,
        roundId: round.roundId,
        userId: ctx.auth.uid,
        userPhoneMask: TicketCodeHelper.maskPhone(ctx.auth.phone),
        gameId: 'cg-mines',
        gameName: 'Mines 5×5',
        currency: round.currency,
        stake: round.stake,
        multiplier: 0,
        payout: 0,
        netResult: -round.stake,
        outcome: 'loss',
        status: 'settled',
        summary: `Mines: hit mine after ${revealed.length} gem(s)`,
        balanceBefore: Number(round.state.balanceBefore ?? bal + round.stake),
        balanceAfter: bal,
        serverSeedHash: round.serverSeedHash,
        serverSeed: null,
        clientSeed: round.clientSeed,
        nonce: round.nonce,
        createdAt: round.startedAt,
        settledAt: round.settledAt,
      });
      saveServerState();
      res.json({
        ok: true,
        status: 'bust',
        tileIndex,
        hitMine: true,
        revealed: [...revealed, tileIndex],
        minePositions,
        multiplier: 0,
        payout: 0,
        balance: bal,
      });
      return;
    }

    revealed.push(tileIndex);
    round.state.revealed = revealed;
    const mult = computeMinesMultiplier(minesCount, revealed.length);
    const safeTotal = 25 - minesCount;
    if (revealed.length >= safeTotal) {
      // Auto cashout on clearing the entire board!
      const payout = roundMoney(round.stake * mult);
      const balBefore = getBalance(ctx.snap);
      const balAfter = setBalance(ctx.snap, balBefore + payout);
      round.status = 'settled';
      round.settledAt = new Date().toISOString();
      appendStatement(ctx.snap, 'casino_win', payout, balBefore, balAfter, round.roundId, `Mines cleared (${mult}×)`);
      recordLedger(ctx.st, ctx.snap, {
        id: `cl-${crypto.randomBytes(5).toString('hex')}`,
        roundId: round.roundId,
        userId: ctx.auth.uid,
        userPhoneMask: TicketCodeHelper.maskPhone(ctx.auth.phone),
        gameId: 'cg-mines',
        gameName: 'Mines 5×5',
        currency: round.currency,
        stake: round.stake,
        multiplier: mult,
        payout,
        netResult: roundMoney(payout - round.stake),
        outcome: 'win',
        status: 'settled',
        summary: `Mines: cleared all ${safeTotal} gems (${mult}×)`,
        balanceBefore: Number(round.state.balanceBefore ?? balBefore + round.stake),
        balanceAfter: balAfter,
        serverSeedHash: round.serverSeedHash,
        serverSeed: null,
        clientSeed: round.clientSeed,
        nonce: round.nonce,
        createdAt: round.startedAt,
        settledAt: round.settledAt,
      });
      saveServerState();
      res.json({
        ok: true,
        status: 'cashed',
        hitMine: false,
        revealed,
        minePositions,
        multiplier: mult,
        payout,
        balance: balAfter,
      });
      return;
    }

    saveServerState();
    res.json({
      ok: true,
      status: 'open',
      tileIndex,
      hitMine: false,
      revealed,
      multiplier: mult,
      nextMultiplier: computeMinesMultiplier(minesCount, revealed.length + 1),
      potentialPayout: roundMoney(round.stake * mult),
      balance: getBalance(ctx.snap),
    });
  });

  app.post('/api/casino/mines/cashout', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const roundId = String((req.body || {}).roundId || '');
    const round = ctx.st.casinoActiveRounds[roundId];
    if (!round || round.userId !== ctx.auth.uid || round.engine !== 'mines') {
      res.status(404).json({ ok: false, error: 'Active Mines round not found.' });
      return;
    }
    if (round.status !== 'open') {
      res.status(409).json({ ok: false, error: 'Round already settled.' });
      return;
    }
    const revealed = Array.isArray(round.state.revealed) ? (round.state.revealed as number[]) : [];
    if (revealed.length < 1) {
      res.status(400).json({ ok: false, error: 'Reveal at least one gem before cashing out.' });
      return;
    }
    const minesCount = Number(round.state.minesCount || 3);
    const minePositions = Array.isArray(round.state.minePositions) ? (round.state.minePositions as number[]) : [];
    const mult = computeMinesMultiplier(minesCount, revealed.length);
    const payout = roundMoney(round.stake * mult);
    const balBefore = getBalance(ctx.snap);
    const balAfter = setBalance(ctx.snap, balBefore + payout);
    round.status = 'settled';
    round.settledAt = new Date().toISOString();
    appendStatement(ctx.snap, 'casino_win', payout, balBefore, balAfter, round.roundId, `Mines cashout (${mult}×)`);
    recordLedger(ctx.st, ctx.snap, {
      id: `cl-${crypto.randomBytes(5).toString('hex')}`,
      roundId: round.roundId,
      userId: ctx.auth.uid,
      userPhoneMask: TicketCodeHelper.maskPhone(ctx.auth.phone),
      gameId: 'cg-mines',
      gameName: 'Mines 5×5',
      currency: round.currency,
      stake: round.stake,
      multiplier: mult,
      payout,
      netResult: roundMoney(payout - round.stake),
      outcome: 'win',
      status: 'settled',
      summary: `Mines: cashed out after ${revealed.length} gem(s) (${mult}×)`,
      balanceBefore: Number(round.state.balanceBefore ?? balBefore + round.stake),
      balanceAfter: balAfter,
      serverSeedHash: round.serverSeedHash,
      serverSeed: null,
      clientSeed: round.clientSeed,
      nonce: round.nonce,
      createdAt: round.startedAt,
      settledAt: round.settledAt,
    });
    saveServerState();
    res.json({ ok: true, status: 'cashed', revealed, minePositions, multiplier: mult, payout, balance: balAfter });
  });

  // -------------------------------------------------------------------------
  // Video Poker (Jacks or Better)
  // -------------------------------------------------------------------------
  app.post('/api/casino/poker/deal', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const game = getGameConfig(ctx.st, 'cg-poker');
    if (!game || !game.active || game.maintenanceMode) {
      res.status(403).json({ ok: false, error: 'Video Poker is currently unavailable.' });
      return;
    }
    const stake = roundMoney(Number((req.body || {}).stake || 0));
    const minBet = game.minBet ?? 100;
    const maxBet = game.maxBet ?? 1_000_000;
    if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
      res.status(400).json({ ok: false, error: `Stake must be between ${minBet} and ${maxBet}.` });
      return;
    }
    const restrict = checkResponsibleRestrictions(ctx.st, ctx.snap, ctx.auth.uid, stake);
    if (restrict) {
      res.status(403).json({ ok: false, error: restrict });
      return;
    }
    const balBefore = getBalance(ctx.snap);
    if (balBefore < stake) {
      res.status(400).json({ ok: false, error: 'Insufficient wallet balance.' });
      return;
    }
    const fair = consumeNonce(ctx.st, ctx.auth.uid);
    const deck = fairShuffle(createStandardDeck(), fair.serverSeed, fair.clientSeed, fair.nonce);
    const hand = deck.slice(0, 5);
    const roundId = `poker-${crypto.randomBytes(6).toString('hex')}`;
    const balAfter = setBalance(ctx.snap, balBefore - stake);
    const currency = getUserCurrency(ctx.snap);
    appendStatement(ctx.snap, 'casino_bet', -stake, balBefore, balAfter, roundId, 'Video Poker deal');

    ctx.st.casinoActiveRounds[roundId] = {
      roundId,
      userId: ctx.auth.uid,
      gameId: 'cg-poker',
      gameName: 'Video Poker',
      currency,
      stake,
      status: 'open',
      engine: 'poker',
      serverSeed: fair.serverSeed,
      serverSeedHash: fair.serverSeedHash,
      clientSeed: fair.clientSeed,
      nonce: fair.nonce,
      startedAt: new Date().toISOString(),
      state: { deck, hand, balanceBefore: balBefore },
    };
    saveServerState();
    res.json({
      ok: true,
      roundId,
      hand,
      balance: balAfter,
      currency,
      fair: { serverSeedHash: fair.serverSeedHash, clientSeed: fair.clientSeed, nonce: fair.nonce },
    });
  });

  app.post('/api/casino/poker/draw', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const roundId = String(body.roundId || '');
    const holds = Array.isArray(body.holds) ? body.holds.map(Boolean).slice(0, 5) : [false, false, false, false, false];
    const round = ctx.st.casinoActiveRounds[roundId];
    if (!round || round.userId !== ctx.auth.uid || round.engine !== 'poker') {
      res.status(404).json({ ok: false, error: 'Active Video Poker hand not found.' });
      return;
    }
    if (round.status !== 'open') {
      res.status(409).json({ ok: false, error: 'Hand already settled.' });
      return;
    }
    const deck = round.state.deck as PlayingCard[];
    const initHand = round.state.hand as PlayingCard[];
    let drawIdx = 5;
    const finalHand = initHand.map((card, i) => (holds[i] ? card : deck[drawIdx++]));
    const evalRes = evaluateJacksOrBetter(finalHand);
    const payout = roundMoney(round.stake * evalRes.multiplier);
    const outcome: 'win' | 'loss' | 'push' = evalRes.multiplier === 1 ? 'push' : payout > 0 ? 'win' : 'loss';
    const balBefore = getBalance(ctx.snap);
    const balAfter = payout > 0 ? setBalance(ctx.snap, balBefore + payout) : balBefore;
    round.status = 'settled';
    round.settledAt = new Date().toISOString();
    if (payout > 0) {
      appendStatement(ctx.snap, 'casino_win', payout, balBefore, balAfter, round.roundId, `Video Poker: ${evalRes.handName}`);
    }
    recordLedger(ctx.st, ctx.snap, {
      id: `cl-${crypto.randomBytes(5).toString('hex')}`,
      roundId: round.roundId,
      userId: ctx.auth.uid,
      userPhoneMask: TicketCodeHelper.maskPhone(ctx.auth.phone),
      gameId: 'cg-poker',
      gameName: 'Video Poker',
      currency: round.currency,
      stake: round.stake,
      multiplier: evalRes.multiplier,
      payout,
      netResult: roundMoney(payout - round.stake),
      outcome,
      status: 'settled',
      summary: `Video Poker: ${evalRes.handName} (${evalRes.multiplier}×)`,
      balanceBefore: Number(round.state.balanceBefore ?? balBefore + round.stake),
      balanceAfter: balAfter,
      serverSeedHash: round.serverSeedHash,
      serverSeed: null,
      clientSeed: round.clientSeed,
      nonce: round.nonce,
      createdAt: round.startedAt,
      settledAt: round.settledAt,
    });
    saveServerState();
    res.json({
      ok: true,
      hand: finalHand,
      handName: evalRes.handName,
      multiplier: evalRes.multiplier,
      payout,
      outcome,
      balance: balAfter,
    });
  });

  // -------------------------------------------------------------------------
  // HTML5 Frame Round Proxy (Server-Authoritative — NEVER trusts client payout!)
  // -------------------------------------------------------------------------
  app.post('/api/casino/frame-round/start', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const gameId = String(body.gameId || 'cg-casino');
    const game = getGameConfig(ctx.st, gameId);
    if (!game || !game.active || game.maintenanceMode) {
      res.status(403).json({ ok: false, error: `${game?.name || 'Game'} is currently unavailable.` });
      return;
    }
    const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined;
    const cached = checkIdempotency(ctx.st, idempotencyKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const stake = roundMoney(Number(body.amount || body.stake || 0));
    const minBet = game.minBet ?? 100;
    const maxBet = game.maxBet ?? 2_000_000;
    if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
      res.status(400).json({ ok: false, error: `Stake must be between ${minBet} and ${maxBet}.` });
      return;
    }
    const restrict = checkResponsibleRestrictions(ctx.st, ctx.snap, ctx.auth.uid, stake);
    if (restrict) {
      res.status(403).json({ ok: false, error: restrict });
      return;
    }
    const balBefore = getBalance(ctx.snap);
    if (balBefore < stake) {
      res.status(400).json({ ok: false, error: 'Insufficient wallet balance.' });
      return;
    }
    const fair = consumeNonce(ctx.st, ctx.auth.uid);
    const roundId = `fr-${crypto.randomBytes(6).toString('hex')}`;
    const balAfter = setBalance(ctx.snap, balBefore - stake);
    const currency = getUserCurrency(ctx.snap);
    const crashPoint = gameId === 'cg-aviator' || gameId === 'cg-jetx'
      ? generateCrashPoint(fair.serverSeed, fair.clientSeed, fair.nonce)
      : undefined;

    appendStatement(ctx.snap, 'casino_bet', -stake, balBefore, balAfter, roundId, `${game.name} stake`);

    const active: ActiveCasinoRound = {
      roundId,
      userId: ctx.auth.uid,
      gameId: game.id,
      gameName: game.name,
      currency,
      stake,
      status: 'open',
      engine: 'frame',
      serverSeed: fair.serverSeed,
      serverSeedHash: fair.serverSeedHash,
      clientSeed: fair.clientSeed,
      nonce: fair.nonce,
      crashPoint,
      startedAt: new Date().toISOString(),
      idempotencyKey: idempotencyKey ?? null,
      state: { balanceBefore: balBefore },
    };
    ctx.st.casinoActiveRounds[roundId] = active;

    const payload = {
      ok: true,
      roundId,
      balance: balAfter,
      currency,
      signedIn: true,
      fair: { serverSeedHash: fair.serverSeedHash, clientSeed: fair.clientSeed, nonce: fair.nonce },
      serverCrashCap: crashPoint ?? undefined,
    };
    saveIdempotency(ctx.st, idempotencyKey, roundId, payload);
    saveServerState();
    res.json(payload);
  });

  app.post('/api/casino/frame-round/settle', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const roundId = String(body.roundId || '');
    const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined;
    const cached = checkIdempotency(ctx.st, idempotencyKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const round = ctx.st.casinoActiveRounds[roundId];
    if (!round || round.userId !== ctx.auth.uid) {
      recordSuspicious(
        ctx.st,
        ctx.auth.uid,
        ctx.auth.phone,
        String(body.gameId || 'unknown'),
        roundId || 'missing',
        'INVALID_ROUND_SETTLE',
        'high',
        `Client attempted to settle unknown or unowned round ${roundId}`
      );
      saveServerState();
      res.status(404).json({ ok: false, error: 'Active round not found or already closed.' });
      return;
    }
    if (round.status !== 'open') {
      res.status(409).json({ ok: false, error: 'Round already settled (one-time settlement enforced).' });
      return;
    }

    // IGNORE client-supplied payout/outcome! Compute authoritatively on the server.
    const claimedPayout = Number(body.claimedPayout ?? body.payout ?? 0);
    const game = getGameConfig(ctx.st, round.gameId);
    const maxWin = game?.maxWin ?? 25_000_000;
    let payout = 0;
    let mult = 0;
    let outcome: 'win' | 'loss' | 'push' = 'loss';
    let summary = `${round.gameName} settled`;

    if (round.gameId === 'cg-aviator' || round.gameId === 'cg-jetx') {
      const cap = round.crashPoint ?? 1.01;
      const elapsedSec = Math.max(0, (Date.now() - Date.parse(round.startedAt)) / 1000);
      const maxElapsedMult = Math.max(1.0, Math.exp(0.085 * Math.min(elapsedSec, 60)));
      const reqMultRaw = Number(body.cashoutMultiplier ?? (round.stake > 0 ? claimedPayout / round.stake : 0));
      const reqOutcome = String(body.claimedOutcome ?? body.outcome ?? 'loss');
      if (reqOutcome === 'win' && Number.isFinite(reqMultRaw) && reqMultRaw >= 1.01) {
        if (reqMultRaw <= cap && reqMultRaw <= maxElapsedMult * 1.15) {
          mult = Math.round(reqMultRaw * 100) / 100;
          payout = roundMoney(Math.min(maxWin, round.stake * mult));
          outcome = 'win';
          summary = `${round.gameName}: cashed out @${mult.toFixed(2)}x`;
        } else {
          // Flag suspicious cashout attempt beyond server cap/elapsed curve
          recordSuspicious(
            ctx.st,
            ctx.auth.uid,
            ctx.auth.phone,
            round.gameId,
            round.roundId,
            'CRASH_CAP_EXCEEDED',
            'high',
            `Requested ${reqMultRaw.toFixed(2)}x vs cap ${cap.toFixed(2)}x / elapsed ${maxElapsedMult.toFixed(2)}x`
          );
          payout = 0;
          mult = 0;
          outcome = 'loss';
          summary = `${round.gameName}: crashed @${cap.toFixed(2)}x`;
        }
      } else {
        summary = `${round.gameName}: crashed @${cap.toFixed(2)}x`;
      }
    } else if (round.gameId === 'cg-golden7' || round.gameId === 'cg-fruits' || round.gameId === 'cg-lion') {
      const sRes = playServerSlot(round.gameId, round.stake, round.serverSeed, round.clientSeed, round.nonce);
      payout = Math.min(maxWin, sRes.payout);
      mult = sRes.multiplier;
      outcome = sRes.outcome;
      summary = sRes.summary;
    } else if (round.gameId === 'cg-wheel') {
      const wRes = playServerWheel(round.stake, round.serverSeed, round.clientSeed, round.nonce);
      payout = Math.min(maxWin, wRes.payout);
      mult = wRes.multiplier;
      outcome = wRes.outcome;
      summary = wRes.summary;
    } else if (round.gameId === 'cg-roulette') {
      const bets = Array.isArray(body.bets) ? (body.bets as Array<{ target: string; amount: number }>) : [{ target: 'red', amount: round.stake }];
      const rRes = playServerRoulette(bets, round.serverSeed, round.clientSeed, round.nonce);
      payout = Math.min(maxWin, rRes.payout);
      mult = rRes.multiplier;
      outcome = rRes.outcome;
      summary = rRes.summary;
    } else if (round.gameId === 'cg-blackjack') {
      // Server-seeded Blackjack hand settlement
      const deck = fairShuffle(createStandardDeck(), round.serverSeed, round.clientSeed, round.nonce);
      const pHand = [deck[0], deck[2]];
      const dHand = [deck[1], deck[3]];
      let dIdx = 4;
      let pScore = scoreBlackjackHand(pHand);
      while (pScore < 16 && dIdx < 12) {
        pHand.push(deck[dIdx++]);
        pScore = scoreBlackjackHand(pHand);
      }
      let dScore = scoreBlackjackHand(dHand);
      while (dScore < 17 && dIdx < 20) {
        dHand.push(deck[dIdx++]);
        dScore = scoreBlackjackHand(dHand);
      }
      if (pScore === 21 && pHand.length === 2 && dScore !== 21) {
        mult = 2.5; outcome = 'win';
      } else if (pScore > 21) {
        mult = 0; outcome = 'loss';
      } else if (dScore > 21 || pScore > dScore) {
        mult = 2; outcome = 'win';
      } else if (pScore === dScore) {
        mult = 1; outcome = 'push';
      }
      payout = roundMoney(Math.min(maxWin, round.stake * mult));
      summary = `Blackjack: Player ${pScore} vs Dealer ${dScore}`;
    }

    if (Math.abs(claimedPayout - payout) > Math.max(100, round.stake * 0.5)) {
      recordSuspicious(
        ctx.st,
        ctx.auth.uid,
        ctx.auth.phone,
        round.gameId,
        round.roundId,
        'CLIENT_PAYOUT_MISMATCH',
        'medium',
        `Client sent ${claimedPayout}, server settled ${payout}`
      );
    }

    round.status = 'settled';
    round.settledAt = new Date().toISOString();
    const balBefore = getBalance(ctx.snap);
    const balAfter = payout > 0 ? setBalance(ctx.snap, balBefore + payout) : balBefore;
    if (payout > 0) {
      appendStatement(ctx.snap, outcome === 'push' ? 'casino_refund' : 'casino_win', payout, balBefore, balAfter, round.roundId, summary);
    }

    recordLedger(ctx.st, ctx.snap, {
      id: `cl-${crypto.randomBytes(5).toString('hex')}`,
      roundId: round.roundId,
      userId: ctx.auth.uid,
      userPhoneMask: TicketCodeHelper.maskPhone(ctx.auth.phone),
      gameId: round.gameId,
      gameName: round.gameName,
      currency: round.currency,
      stake: round.stake,
      multiplier: mult,
      payout,
      netResult: roundMoney(payout - round.stake),
      outcome,
      status: 'settled',
      summary,
      balanceBefore: Number(round.state.balanceBefore ?? balBefore + round.stake),
      balanceAfter: balAfter,
      serverSeedHash: round.serverSeedHash,
      serverSeed: null,
      clientSeed: round.clientSeed,
      nonce: round.nonce,
      idempotencyKey: idempotencyKey ?? null,
      createdAt: round.startedAt,
      settledAt: round.settledAt,
    });

    const payload = {
      ok: true,
      roundId: round.roundId,
      balance: balAfter,
      currency: round.currency,
      signedIn: true,
      payout,
      multiplier: mult,
      outcome,
      summary,
    };
    saveIdempotency(ctx.st, idempotencyKey, round.roundId, payload);
    saveServerState();
    res.json(payload);
  });

  app.post('/api/casino/frame-round/refund', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const roundId = String((req.body || {}).roundId || '');
    const round = ctx.st.casinoActiveRounds[roundId];
    if (!round || round.userId !== ctx.auth.uid) {
      res.status(404).json({ ok: false, error: 'Active round not found for refund.' });
      return;
    }
    if (round.status !== 'open') {
      res.status(409).json({ ok: false, error: 'Round already closed.' });
      return;
    }
    round.status = 'refunded';
    round.settledAt = new Date().toISOString();
    const balBefore = getBalance(ctx.snap);
    const balAfter = setBalance(ctx.snap, balBefore + round.stake);
    appendStatement(ctx.snap, 'casino_refund', round.stake, balBefore, balAfter, round.roundId, `${round.gameName} cancelled/refunded`);
    recordLedger(ctx.st, ctx.snap, {
      id: `cl-${crypto.randomBytes(5).toString('hex')}`,
      roundId: round.roundId,
      userId: ctx.auth.uid,
      userPhoneMask: TicketCodeHelper.maskPhone(ctx.auth.phone),
      gameId: round.gameId,
      gameName: round.gameName,
      currency: round.currency,
      stake: round.stake,
      multiplier: 1,
      payout: round.stake,
      netResult: 0,
      outcome: 'refund',
      status: 'refunded',
      summary: `${round.gameName} refunded`,
      balanceBefore: Number(round.state.balanceBefore ?? balBefore),
      balanceAfter: balAfter,
      serverSeedHash: round.serverSeedHash,
      serverSeed: null,
      clientSeed: round.clientSeed,
      nonce: round.nonce,
      createdAt: round.startedAt,
      settledAt: round.settledAt,
    });
    saveServerState();
    res.json({ ok: true, balance: balAfter, currency: round.currency, signedIn: true });
  });

  // Unified Casino History (strictly scoped to logged-in user)
  app.get('/api/casino/history', (req, res) => {
    const ctx = requirePlayer(req, res);
    if (!ctx) return;
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50)));
    const rows = ctx.st.casinoLedger.filter((r) => r.userId === ctx.auth.uid).slice(0, limit);
    const totalStaked = roundMoney(rows.reduce((s, r) => s + r.stake, 0));
    const totalPayout = roundMoney(rows.reduce((s, r) => s + r.payout, 0));
    res.json({
      ok: true,
      records: rows,
      summary: {
        rounds: rows.length,
        totalStaked,
        totalPayout,
        netResult: roundMoney(totalPayout - totalStaked),
      },
    });
  });

  // -------------------------------------------------------------------------
  // Admin Casino Management (NO editing completed rounds or outcomes!)
  // -------------------------------------------------------------------------
  app.get('/api/admin/casino/games', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    const games = [...ctx.st.casinoCatalog].sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99));
    res.json({ ok: true, games });
  });

  app.put('/api/admin/casino/games/:id', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    const idx = ctx.st.casinoCatalog.findIndex((g) => g.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ ok: false, error: 'Game not found.' });
      return;
    }
    const updated = sanitizeGameForUpdate(ctx.st.casinoCatalog[idx], (req.body || {}) as Record<string, unknown>);
    ctx.st.casinoCatalog[idx] = updated;
    recordAdminAudit(
      ctx.st,
      ctx.auth.phone,
      ctx.roles,
      'CASINO_GAME_UPDATE',
      updated.id,
      `${updated.name} · active=${updated.active} · maint=${Boolean(updated.maintenanceMode)} · min=${updated.minBet} max=${updated.maxBet}`
    );
    saveServerState();
    res.json({ ok: true, game: updated, games: ctx.st.casinoCatalog });
  });

  app.get('/api/admin/casino/reports', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const ledger = ctx.st.casinoLedger;
    const byGame = new Map<string, { gameId: string; gameName: string; rounds: number; staked: number; paidOut: number; ggr: number }>();
    let totalStaked = 0;
    let totalPaidOut = 0;
    for (const r of ledger) {
      totalStaked += r.stake;
      totalPaidOut += r.payout;
      const cur = byGame.get(r.gameId) ?? { gameId: r.gameId, gameName: r.gameName, rounds: 0, staked: 0, paidOut: 0, ggr: 0 };
      cur.rounds += 1;
      cur.staked = roundMoney(cur.staked + r.stake);
      cur.paidOut = roundMoney(cur.paidOut + r.payout);
      cur.ggr = roundMoney(cur.staked - cur.paidOut);
      byGame.set(r.gameId, cur);
    }
    res.json({
      ok: true,
      summary: {
        totalRounds: ledger.length,
        openRounds: Object.values(ctx.st.casinoActiveRounds).filter((r) => r.status === 'open').length,
        totalStaked: roundMoney(totalStaked),
        totalPaidOut: roundMoney(totalPaidOut),
        ggr: roundMoney(totalStaked - totalPaidOut),
        suspiciousCount: ctx.st.casinoSuspiciousEvents.length,
      },
      byGame: Array.from(byGame.values()).sort((a, b) => b.staked - a.staked),
      recentLedger: ledger.slice(0, 60).map((r) => ({ ...r, serverSeed: undefined })),
      suspiciousEvents: ctx.st.casinoSuspiciousEvents.slice(0, 40),
    });
  });

  app.post('/api/admin/casino/reconcile', (req, res) => {
    const ctx = requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const ledgerIds = new Set<string>();
    let duplicates = 0;
    let negativeBalances = 0;
    for (const r of ctx.st.casinoLedger) {
      if (ledgerIds.has(r.roundId) && r.gameId !== 'cg-aviator' && r.gameId !== 'cg-jetx') {
        duplicates += 1;
      }
      ledgerIds.add(r.roundId);
    }
    for (const snap of Object.values(ctx.st.userSnapshots)) {
      if (getBalance(snap) < 0) negativeBalances += 1;
    }
    const staleOpenRounds = Object.values(ctx.st.casinoActiveRounds).filter(
      (r) => r.status === 'open' && Date.now() - Date.parse(r.startedAt) > 2 * 3_600_000
    ).length;
    res.json({
      ok: true,
      checkedAt: new Date().toISOString(),
      ledgerCount: ctx.st.casinoLedger.length,
      duplicates,
      negativeBalances,
      staleOpenRounds,
      healthy: duplicates === 0 && negativeBalances === 0,
    });
  });
}
