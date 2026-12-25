import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  computeServerCashoutQuote,
  computeWalletBucketsFromSnapshot,
  findCurrentPriceForLeg,
  fromMinorUnits,
  normalizeVerifiedEventStatus,
  toMinorUnits,
  type LegCurrentOddSnapshot,
} from './cashoutEngine.ts';
import { loadServerState, saveServerState, type ServerPersistState } from './store.ts';
import type {
  BetRow,
  MatchRow,
  SportsbookCashoutAuditRecord,
  StaffRole,
  WalletBucketCategory,
  WalletLedgerEntry,
} from '../src/domain/types.ts';

interface CashoutAndWalletRoutesDeps {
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
    targetId: string,
    details: string
  ) => void;
  bumpUserServerVersion: (snap: Record<string, unknown>) => void;
  fetchSportsbookBundle: () => Promise<unknown>;
  queryPaymentProviderStatus?: (txRef: string, providerRef?: string | null) => Promise<{
    found: boolean;
    status: string;
    reason?: string;
    raw?: string;
  }>;
}

// Per-bet in-memory concurrency lock (prevents simultaneous double cash-out in single Node worker;
// production multi-instance deployment MUST use PostgreSQL SELECT ... FOR UPDATE — see migrations/001_financial_ledger.sql)
const activeCashoutLocks = new Set<string>();
const quoteRateMap = new Map<string, number[]>();

function maskPhone(phone?: string | null): string {
  const s = String(phone || '');
  if (s.length <= 5) return '***';
  return `${s.slice(0, 4)}***${s.slice(-3)}`;
}

function appendCashoutAudit(st: ServerPersistState, entry: Omit<SportsbookCashoutAuditRecord, 'id' | 'createdAt'>) {
  if (!Array.isArray(st.cashoutAudit)) st.cashoutAudit = [];
  st.cashoutAudit.unshift({
    id: `coa-${crypto.randomBytes(5).toString('hex')}`,
    ...entry,
    createdAt: new Date().toISOString(),
  });
  if (st.cashoutAudit.length > 600) st.cashoutAudit.length = 600;
}

function appendWalletLedger(st: ServerPersistState, entry: Omit<WalletLedgerEntry, 'id' | 'createdAt'>) {
  if (!Array.isArray(st.walletLedger)) st.walletLedger = [];
  st.walletLedger.unshift({
    id: `wle-${crypto.randomBytes(5).toString('hex')}`,
    ...entry,
    createdAt: new Date().toISOString(),
  });
  if (st.walletLedger.length > 1200) st.walletLedger.length = 1200;
}

function extractMatchesFromBundle(bundle: unknown, customMatches: MatchRow[]): Map<string, MatchRow> {
  const map = new Map<string, MatchRow>();
  for (const m of customMatches || []) {
    if (m?.id) map.set(m.id, m);
  }
  if (!bundle || typeof bundle !== 'object') return map;
  const b = bundle as Record<string, unknown>;

  // Also index normalized matches arrays if present
  const directLists = [b.matches, b.liveMatches, b.upcomingMatches];
  for (const list of directLists) {
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && typeof item === 'object' && 'id' in item) {
          const mr = item as MatchRow;
          if (!map.has(mr.id)) map.set(mr.id, mr);
        }
      }
    }
  }

  // Index PinnOdds live/prematch events by id
  const pinn = b.pinnodds as Record<string, unknown> | undefined;
  if (pinn) {
    for (const arr of [pinn.liveEvents, pinn.prematchEvents]) {
      if (!Array.isArray(arr)) continue;
      for (const ev of arr) {
        if (!ev || typeof ev !== 'object') continue;
        const e = ev as Record<string, unknown>;
        const rawId = String(e.event_id || e.id || '').trim();
        if (!rawId) continue;
        const isLive = arr === pinn.liveEvents;
        const statusStr = String(e.status || (isLive ? 'live' : 'scheduled')).toLowerCase();
        const oddsItems: MatchRow['markets'][number]['odds'] = [];
        const periods = (e.periods as Record<string, Record<string, unknown>> | undefined) || {};
        const num0 = periods.num_0 || {};
        const ml = (num0.money_line as Record<string, unknown> | undefined) || {};
        if (Number(ml.home) > 1.01) {
          oddsItems.push({ id: `pinn-${rawId}-1`, label: '1', price: Number(ml.home), status: 'active' });
        }
        if (Number(ml.draw) > 1.01) {
          oddsItems.push({ id: `pinn-${rawId}-x`, label: 'X', price: Number(ml.draw), status: 'active' });
        }
        if (Number(ml.away) > 1.01) {
          oddsItems.push({ id: `pinn-${rawId}-2`, label: '2', price: Number(ml.away), status: 'active' });
        }
        const synthetic: MatchRow = {
          id: rawId.startsWith('pinn-') ? rawId : `pinn-${rawId}`,
          league: {
            id: String(e.league_id || 'pinn'),
            name: String(e.league_name || 'Sportsbook'),
            country: '',
            sport: { slug: String(e.sport_id || 'football'), name: 'Football' },
          },
          home: { name: String(e.home || 'Home'), shortName: null },
          away: { name: String(e.away || 'Away'), shortName: null },
          kickoff: String(e.starts || ''),
          status: statusStr,
          homeScore: Number(e.home_score ?? 0),
          awayScore: Number(e.away_score ?? 0),
          liveMinute: null,
          livePeriod: null,
          markets: oddsItems.length > 0 ? [{ id: `pinn-${rawId}-1x2`, code: '1X2', name: '1X2', odds: oddsItems }] : [],
          stats: null,
        };
        if (!map.has(synthetic.id)) map.set(synthetic.id, synthetic);
        if (!map.has(rawId)) map.set(rawId, synthetic);
      }
    }
  }

  return map;
}

function checkRateLimit(userId: string, maxPerMin = 40): boolean {
  const now = Date.now();
  const cutoff = now - 60_000;
  const list = (quoteRateMap.get(userId) || []).filter((t) => t > cutoff);
  if (list.length >= maxPerMin) {
    quoteRateMap.set(userId, list);
    return false;
  }
  list.push(now);
  quoteRateMap.set(userId, list);
  return true;
}

function findUserBet(snap: Record<string, unknown>, betId: string): { list: BetRow[]; idx: number; bet: BetRow } | null {
  const list = Array.isArray(snap.bets) ? (snap.bets as BetRow[]) : [];
  const idx = list.findIndex((b) => b.id === betId);
  if (idx === -1) return null;
  return { list, idx, bet: list[idx] };
}

function syncWalletObject(
  snap: Record<string, unknown>,
  patch: Partial<{ depositBalance: number; withdrawalBalance: number; winningsBalance: number; bonusBalance: number; lockedBalance: number }>
) {
  const current = computeWalletBucketsFromSnapshot(snap);
  const depositBalance = fromMinorUnits(toMinorUnits(Math.max(0, patch.depositBalance ?? current.depositBalance)));
  const withdrawalBalance = fromMinorUnits(toMinorUnits(Math.max(0, patch.withdrawalBalance ?? current.withdrawalBalance)));
  const winningsBalance = fromMinorUnits(toMinorUnits(Math.max(0, patch.winningsBalance ?? current.winningsBalance)));
  const bonusBalance = fromMinorUnits(toMinorUnits(Math.max(0, patch.bonusBalance ?? current.bonusBalance)));
  const lockedBalance = fromMinorUnits(toMinorUnits(Math.max(0, patch.lockedBalance ?? current.lockedBalance)));
  const balance = fromMinorUnits(toMinorUnits(depositBalance) + toMinorUnits(withdrawalBalance) + toMinorUnits(winningsBalance));
  const totalAccountValue = fromMinorUnits(toMinorUnits(balance) + toMinorUnits(bonusBalance) + toMinorUnits(lockedBalance));

  const wallet = ((snap.wallet as Record<string, unknown> | undefined) || {}) as Record<string, unknown>;
  snap.wallet = {
    ...wallet,
    balance,
    depositBalance,
    withdrawalBalance,
    winningsBalance,
    bonusBalance,
    lockedBalance,
    totalAccountValue,
    currency: current.currency,
  };
  return computeWalletBucketsFromSnapshot(snap);
}

export function registerCashoutAndWalletRoutes(app: Express, deps: CashoutAndWalletRoutesDeps): void {
  // --- 1. Server-Authoritative Cash-Out Quote ---
  app.post('/api/bets/:betId/cashout/quote', async (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!checkRateLimit(auth.uid, 45)) {
      res.status(429).json({ error: 'Too many cash-out quote requests. Please wait a moment.' });
      return;
    }

    const st = loadServerState();
    const snap = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
    if (!snap) {
      res.status(404).json({ error: 'Account snapshot not found' });
      return;
    }
    if (snap.suspended === true) {
      res.status(403).json({ error: 'Account is suspended' });
      return;
    }

    const betId = String(req.params.betId || '').trim();
    const found = findUserBet(snap, betId);
    if (!found) {
      res.status(404).json({ error: 'Bet not found or does not belong to this account' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const fractionPct = Math.min(100, Math.max(10, Math.round(Number(body.fractionPct ?? 100))));

    // Verify real match statuses & live odds from server feed + customMatches
    let matchMap = new Map<string, MatchRow>();
    try {
      const bundle = await deps.fetchSportsbookBundle();
      matchMap = extractMatchesFromBundle(bundle, st.customMatches || []);
    } catch {
      matchMap = extractMatchesFromBundle(null, st.customMatches || []);
    }

    const legSnapshots: Record<string, LegCurrentOddSnapshot> = {};
    const frozenSet = new Set(st.controls?.frozenMatchIds || []);
    const nowMs = Date.now();

    for (const leg of found.bet.legs || []) {
      const match = matchMap.get(leg.matchId) || null;
      const status = normalizeVerifiedEventStatus(match, nowMs);
      const marketSuspended =
        frozenSet.has(leg.matchId) ||
        (st.controls?.frozenMarkets || []).some(
          (fm) => fm.toLowerCase() === leg.marketName.trim().toLowerCase()
        );
      legSnapshots[leg.matchId] = {
        legId: leg.id,
        matchId: leg.matchId,
        eventStatus: status,
        currentPrice: findCurrentPriceForLeg(leg, match),
        oddsUpdatedAtMs: match ? nowMs : null,
        marketSuspended,
        providerSupportsCashout: true,
      };
    }

    const quote = computeServerCashoutQuote({
      bet: { ...found.bet, currency: String(found.bet.currency || snap.currency || 'TZS') },
      fractionPct,
      legSnapshots,
      nowMs,
    });
    quote.userId = auth.uid;

    if (!st.cashoutQuotes || typeof st.cashoutQuotes !== 'object') st.cashoutQuotes = {};
    if (quote.eligible) {
      st.cashoutQuotes[quote.quoteId] = quote;
      // Prune old quotes (> 200 entries)
      const qKeys = Object.keys(st.cashoutQuotes);
      if (qKeys.length > 250) {
        const sorted = qKeys
          .map((k) => ({ k, ts: Date.parse(st.cashoutQuotes[k]?.createdAt || '') || 0 }))
          .sort((a, b) => a.ts - b.ts);
        for (const old of sorted.slice(0, qKeys.length - 200)) {
          delete st.cashoutQuotes[old.k];
        }
      }
    }

    appendCashoutAudit(st, {
      betId: found.bet.id,
      betCode: found.bet.betCode || null,
      userId: auth.uid,
      userPhoneMask: maskPhone(auth.phone),
      quoteId: quote.eligible ? quote.quoteId : null,
      idempotencyKey: null,
      action: quote.eligible ? 'quote_issued' : 'quote_rejected',
      currency: quote.currency,
      stake: quote.stake,
      quotedAmount: quote.amount,
      settledAmount: 0,
      reason: quote.reason || `Fair-value ${quote.fractionPct}% quote issued`,
      txRef: null,
      actor: 'system',
    });

    saveServerState();
    res.json({ ok: true, quote });
  });

  // --- 2. Server-Authoritative Cash-Out Acceptance (Idempotent + Locked + Atomic) ---
  app.post('/api/bets/:betId/cashout/accept', async (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const betId = String(req.params.betId || '').trim();
    const quoteId = String(body.quoteId || '').trim();
    const idempotencyKey = String(req.headers['idempotency-key'] || body.idempotencyKey || '').trim().slice(0, 128);

    if (!quoteId) {
      res.status(400).json({ error: 'Valid server quoteId is required' });
      return;
    }
    if (!idempotencyKey || idempotencyKey.length < 8) {
      res.status(400).json({ error: 'Valid idempotencyKey is required to prevent duplicate payouts' });
      return;
    }

    const st = loadServerState();
    if (!st.cashoutIdempotency || typeof st.cashoutIdempotency !== 'object') st.cashoutIdempotency = {};

    // Check idempotency key FIRST (return exact prior confirmed response safely)
    const prior = st.cashoutIdempotency[idempotencyKey];
    if (prior) {
      appendCashoutAudit(st, {
        betId,
        betCode: null,
        userId: auth.uid,
        userPhoneMask: maskPhone(auth.phone),
        quoteId,
        idempotencyKey,
        action: 'duplicate',
        currency: 'TZS',
        stake: 0,
        quotedAmount: 0,
        settledAmount: 0,
        reason: 'Duplicate idempotency key replayed — blocked second payout',
        txRef: null,
        actor: auth.phone,
      });
      saveServerState();
      res.json({ ...(prior.response as Record<string, unknown>), duplicate: true });
      return;
    }

    // Concurrency lock per betId
    if (activeCashoutLocks.has(betId)) {
      res.status(409).json({ error: 'Another cash-out request is currently processing for this bet.' });
      return;
    }
    activeCashoutLocks.add(betId);

    try {
      const snap = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
      if (!snap) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      if (snap.suspended === true) {
        res.status(403).json({ error: 'Account is suspended' });
        return;
      }

      const found = findUserBet(snap, betId);
      if (!found) {
        res.status(404).json({ error: 'Bet not found or does not belong to this account' });
        return;
      }

      const bet = found.bet;
      if (bet.status !== 'pending') {
        res.status(409).json({ error: `Cannot cash out — bet status is already ${bet.status}` });
        return;
      }

      const quote = st.cashoutQuotes?.[quoteId];
      if (!quote || quote.betId !== bet.id || quote.userId !== auth.uid) {
        res.status(404).json({ error: 'Cash-out quote not found or does not belong to this bet.' });
        return;
      }
      if (quote.used) {
        res.status(409).json({ error: 'This cash-out quote has already been used.' });
        return;
      }
      const nowMs = Date.now();
      if (Date.parse(quote.expiresAt) <= nowMs) {
        quote.used = true;
        appendCashoutAudit(st, {
          betId: bet.id,
          betCode: bet.betCode || null,
          userId: auth.uid,
          userPhoneMask: maskPhone(auth.phone),
          quoteId: quote.quoteId,
          idempotencyKey,
          action: 'expired',
          currency: quote.currency,
          stake: quote.stake,
          quotedAmount: quote.amount,
          settledAmount: 0,
          reason: 'Quote expired before user accepted',
          txRef: null,
          actor: auth.phone,
        });
        saveServerState();
        res.status(409).json({ code: 'QUOTE_EXPIRED', error: 'Cash-out offer expired. Please request a fresh quote.' });
        return;
      }

      // Re-verify event statuses & odds right before payout!
      let matchMap = new Map<string, MatchRow>();
      try {
        const bundle = await deps.fetchSportsbookBundle();
        matchMap = extractMatchesFromBundle(bundle, st.customMatches || []);
      } catch {
        matchMap = extractMatchesFromBundle(null, st.customMatches || []);
      }

      const frozenSet = new Set(st.controls?.frozenMatchIds || []);
      const legSnapshots: Record<string, LegCurrentOddSnapshot> = {};
      for (const leg of bet.legs || []) {
        const match = matchMap.get(leg.matchId) || null;
        legSnapshots[leg.matchId] = {
          legId: leg.id,
          matchId: leg.matchId,
          eventStatus: normalizeVerifiedEventStatus(match, nowMs),
          currentPrice: findCurrentPriceForLeg(leg, match),
          oddsUpdatedAtMs: match ? nowMs : null,
          marketSuspended:
            frozenSet.has(leg.matchId) ||
            (st.controls?.frozenMarkets || []).some(
              (fm) => fm.toLowerCase() === leg.marketName.trim().toLowerCase()
            ),
          providerSupportsCashout: true,
        };
      }

      const recheck = computeServerCashoutQuote({
        bet: { ...bet, currency: quote.currency },
        fractionPct: quote.fractionPct,
        legSnapshots,
        nowMs,
      });

      if (!recheck.eligible) {
        quote.used = true;
        appendCashoutAudit(st, {
          betId: bet.id,
          betCode: bet.betCode || null,
          userId: auth.uid,
          userPhoneMask: maskPhone(auth.phone),
          quoteId: quote.quoteId,
          idempotencyKey,
          action: 'failed',
          currency: quote.currency,
          stake: quote.stake,
          quotedAmount: quote.amount,
          settledAmount: 0,
          reason: recheck.reason,
          txRef: null,
          actor: 'system',
        });
        saveServerState();
        res.status(409).json({ code: 'NOT_ELIGIBLE', error: recheck.reason });
        return;
      }

      // If price shifted more than 2% against quote, reject and ask user to re-confirm fresh quote
      const diffPct = quote.amount > 0 ? Math.abs(recheck.amount - quote.amount) / quote.amount : 1;
      if (diffPct > 0.02) {
        quote.used = true;
        recheck.userId = auth.uid;
        st.cashoutQuotes[recheck.quoteId] = recheck;
        appendCashoutAudit(st, {
          betId: bet.id,
          betCode: bet.betCode || null,
          userId: auth.uid,
          userPhoneMask: maskPhone(auth.phone),
          quoteId: quote.quoteId,
          idempotencyKey,
          action: 'odds_changed',
          currency: quote.currency,
          stake: quote.stake,
          quotedAmount: quote.amount,
          settledAmount: 0,
          reason: `Odds changed: old ${quote.amount} vs fresh ${recheck.amount}`,
          txRef: null,
          actor: 'system',
        });
        saveServerState();
        res.status(409).json({
          code: 'ODDS_CHANGED',
          error: 'Cash-out offer changed due to live odds movement. Please confirm the new amount.',
          freshQuote: recheck,
        });
        return;
      }

      // NEVER pay more than min(quote.amount, recheck.amount)
      const payoutMinor = Math.min(toMinorUnits(quote.amount), toMinorUnits(recheck.amount));
      const potentialMinor = toMinorUnits(bet.finalPayout > 0 ? bet.finalPayout : bet.potentialPayout);
      if (payoutMinor <= 0 || payoutMinor >= potentialMinor) {
        res.status(409).json({ error: 'Authorized cash-out payout failed bounds check.' });
        return;
      }
      const payoutAmount = fromMinorUnits(payoutMinor);
      const txRef = `CSH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const nowIso = new Date(nowMs).toISOString();

      // Mark quote used & update bet atomically
      quote.used = true;
      const isFull = quote.fractionPct >= 100;
      const updatedBet: BetRow = { ...bet };
      if (isFull) {
        updatedBet.status = 'cashed_out';
        updatedBet.payout = fromMinorUnits(toMinorUnits(Number(bet.partialCashoutsTotal || 0)) + payoutMinor);
        updatedBet.cashedOutAmount = payoutAmount;
        updatedBet.settledAt = nowIso;
      } else {
        const nextPartial = fromMinorUnits(toMinorUnits(Number(bet.partialCashoutsTotal || 0)) + payoutMinor);
        updatedBet.partialCashoutsTotal = nextPartial;
        updatedBet.cashedOutAmount = nextPartial;
      }
      found.list[found.idx] = updatedBet;

      // Credit winningsBalance bucket atomically (immutable ledger)
      const bucketsBefore = computeWalletBucketsFromSnapshot(snap);
      const bucketsAfter = syncWalletObject(snap, {
        winningsBalance: fromMinorUnits(toMinorUnits(bucketsBefore.winningsBalance) + payoutMinor),
      });

      appendWalletLedger(st, {
        userId: auth.uid,
        bucket: 'winnings',
        category: 'winnings',
        direction: 'credit',
        amount: payoutAmount,
        currency: bucketsAfter.currency,
        balanceBefore: bucketsBefore.winningsBalance,
        balanceAfter: bucketsAfter.winningsBalance,
        reference: txRef,
        source: 'sportsbook_cashout',
        description: `${isFull ? 'Full' : `Partial (${quote.fractionPct}%)`} Cash-Out for Ticket #${bet.betCode || bet.id.slice(0, 8)}`,
      });

      const statements = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
      statements.unshift({
        id: txRef,
        type: 'cashout',
        amount: payoutAmount,
        balanceBefore: bucketsBefore.balance,
        balanceAfter: bucketsAfter.balance,
        reference: bet.betCode || bet.id,
        description: `${isFull ? 'Full' : `Partial (${quote.fractionPct}%)`} Cash-Out · Quote ${quote.quoteId}`,
        createdAt: nowIso,
      });
      snap.statements = statements.slice(0, 300);

      const notifs = Array.isArray(snap.notifications) ? (snap.notifications as Array<Record<string, unknown>>) : [];
      notifs.unshift({
        id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
        title: 'Cash-Out Confirmed',
        body: `${bucketsAfter.currency} ${payoutAmount.toLocaleString()} credited for Ticket #${bet.betCode || bet.id.slice(0, 8)} (Ref: ${txRef}).`,
        read: false,
        createdAt: nowIso,
      });
      snap.notifications = notifs.slice(0, 60);

      appendCashoutAudit(st, {
        betId: bet.id,
        betCode: bet.betCode || null,
        userId: auth.uid,
        userPhoneMask: maskPhone(auth.phone),
        quoteId: quote.quoteId,
        idempotencyKey,
        action: 'accepted',
        currency: bucketsAfter.currency,
        stake: bet.stake,
        quotedAmount: quote.amount,
        settledAmount: payoutAmount,
        reason: `${isFull ? 'Full' : `${quote.fractionPct}% partial`} cash-out confirmed`,
        txRef,
        actor: auth.phone,
      });

      deps.bumpUserServerVersion(snap);

      const responsePayload = {
        ok: true,
        txRef,
        bet: updatedBet,
        settledAmount: payoutAmount,
        currency: bucketsAfter.currency,
        wallet: bucketsAfter,
        receipt: {
          txRef,
          betId: bet.id,
          betCode: bet.betCode || bet.id.slice(0, 8),
          quoteId: quote.quoteId,
          stake: bet.stake,
          amount: payoutAmount,
          fractionPct: quote.fractionPct,
          currency: bucketsAfter.currency,
          settledAt: nowIso,
        },
      };

      st.cashoutIdempotency[idempotencyKey] = { betId: bet.id, response: responsePayload, createdAt: nowIso };
      const iKeys = Object.keys(st.cashoutIdempotency);
      if (iKeys.length > 500) {
        delete st.cashoutIdempotency[iKeys[0]];
      }

      saveServerState();
      res.json(responsePayload);
    } finally {
      activeCashoutLocks.delete(betId);
    }
  });

  // --- 3. Player Cash-Out History ---
  app.get('/api/bets/cashout/history', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    const list = (Array.isArray(st.cashoutAudit) ? st.cashoutAudit : [])
      .filter((r) => r.userId === auth.uid && (r.action === 'accepted' || r.action === 'refund' || r.action === 'failed' || r.action === 'expired'))
      .slice(0, 60);
    res.json({ ok: true, history: list });
  });

  // --- 4. Separate 4-Bucket Wallet Balances & Filtered Ledger ---
  app.get('/api/wallet/buckets', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    const snap = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
    if (!snap) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    const buckets = computeWalletBucketsFromSnapshot(snap);
    const category = String(req.query.category || 'all').trim().toLowerCase() as WalletBucketCategory | 'all';
    const ledger = (Array.isArray(st.walletLedger) ? st.walletLedger : [])
      .filter((l) => l.userId === auth.uid && (category === 'all' || l.category === category))
      .slice(0, 120);

    res.json({ ok: true, buckets, ledger });
  });

  // Transfer eligible Winnings -> Withdrawal Balance (immutable ledger + atomic check)
  app.post('/api/wallet/transfer', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const amount = Number(body.amount);
    const fromBucket = String(body.from || 'winnings').toLowerCase();
    const toBucket = String(body.to || 'withdrawal').toLowerCase();
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Enter a valid positive transfer amount' });
      return;
    }
    if (fromBucket !== 'winnings' || toBucket !== 'withdrawal') {
      res.status(400).json({
        error: 'Only verified Winnings can be transferred directly to Withdrawal Balance. Bonus funds require wagering completion.',
      });
      return;
    }

    const st = loadServerState();
    const snap = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
    if (!snap) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }

    const before = computeWalletBucketsFromSnapshot(snap);
    const moveMinor = toMinorUnits(amount);
    if (moveMinor > toMinorUnits(before.winningsBalance)) {
      res.status(400).json({ error: 'Insufficient Winnings Balance for this transfer' });
      return;
    }

    const txRef = `TRF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const after = syncWalletObject(snap, {
      winningsBalance: fromMinorUnits(toMinorUnits(before.winningsBalance) - moveMinor),
      withdrawalBalance: fromMinorUnits(toMinorUnits(before.withdrawalBalance) + moveMinor),
    });

    appendWalletLedger(st, {
      userId: auth.uid,
      bucket: 'winnings',
      category: 'transfers',
      direction: 'debit',
      amount: fromMinorUnits(moveMinor),
      currency: after.currency,
      balanceBefore: before.winningsBalance,
      balanceAfter: after.winningsBalance,
      reference: txRef,
      source: 'internal_transfer',
      description: 'Moved from Winnings Balance to Withdrawal Balance',
    });
    appendWalletLedger(st, {
      userId: auth.uid,
      bucket: 'withdrawal',
      category: 'transfers',
      direction: 'credit',
      amount: fromMinorUnits(moveMinor),
      currency: after.currency,
      balanceBefore: before.withdrawalBalance,
      balanceAfter: after.withdrawalBalance,
      reference: txRef,
      source: 'internal_transfer',
      description: 'Received from Winnings Balance',
    });

    deps.bumpUserServerVersion(snap);
    saveServerState();
    res.json({ ok: true, txRef, buckets: after });
  });

  // --- 5. Customer / Staff Payment Intent Recovery & Backoff Status Refresh ---
  app.post('/api/payments/intents/:txRef/refresh', async (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    const txRef = String(req.params.txRef || '').trim();
    const intent = st.paymentIntents.find((p) => p.txRef === txRef);
    if (!intent) {
      res.status(404).json({ error: 'Payment transaction not found' });
      return;
    }
    const isStaff = auth.roles.some((r) => ['admin', 'super_admin', 'finance'].includes(r));
    if (intent.userId !== auth.uid && !isStaff) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const nowMs = Date.now();
    const attempts = Number(intent.recoveryAttempts || 0);
    if (!isStaff && intent.nextRetryAt && Date.parse(intent.nextRetryAt) > nowMs) {
      const waitSec = Math.ceil((Date.parse(intent.nextRetryAt) - nowMs) / 1000);
      res.status(429).json({
        error: `Please wait ${waitSec}s before checking provider status again.`,
        intent,
      });
      return;
    }

    // Controlled exponential backoff: 5s, 15s, 45s, 120s, max 300s
    const backoffSec = Math.min(300, 5 * Math.pow(3, Math.min(attempts, 4)));
    intent.recoveryAttempts = attempts + 1;
    intent.nextRetryAt = new Date(nowMs + backoffSec * 1000).toISOString();
    intent.updatedAt = new Date(nowMs).toISOString();

    if (intent.status === 'pending' && attempts >= 5) {
      intent.status = 'under_review';
      intent.lastProviderResponse = 'Moved to Under Review after repeated pending status checks';
    } else if ((intent.status === 'pending' || intent.status === 'processing') && deps.queryPaymentProviderStatus) {
      try {
        const resProv = await deps.queryPaymentProviderStatus(intent.txRef, intent.providerRef);
        intent.lastProviderResponse = resProv.raw || `${resProv.status}${resProv.reason ? `: ${resProv.reason}` : ''}`;
        if (resProv.found) {
          intent.providerStatus = resProv.status;
          const stLow = resProv.status.toLowerCase();
          if (stLow === 'expired') intent.status = 'expired';
          else if (stLow === 'reversed' || stLow === 'refunded') intent.status = 'reversed';
          else if (stLow === 'processing') intent.status = 'processing';
        }
      } catch {
        intent.lastProviderResponse = 'Provider timeout — will retry with backoff';
      }
    } else {
      intent.lastProviderResponse = intent.lastProviderResponse || `Checked status: ${intent.status}`;
    }

    saveServerState();
    res.json({ ok: true, intent, creditedOnServer: Boolean(st.claimedRefs[intent.txRef]) });
  });

  // --- 6. Record Casino Audio Asset Load Failures (bounded, sanitized) ---
  app.post('/api/telemetry/audio-error', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const game = String(body.game || 'unknown').replace(/[^\w\s-]/g, '').slice(0, 40);
    const asset = String(body.asset || 'synth').replace(/[^\w./:-]/g, '').slice(0, 120);
    const message = String(body.message || 'Audio load error').replace(/[<>]/g, '').slice(0, 200);
    const st = loadServerState();
    if (!Array.isArray(st.audioErrors)) st.audioErrors = [];
    st.audioErrors.unshift({
      id: `aud-${crypto.randomBytes(4).toString('hex')}`,
      game,
      asset,
      message,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 120),
      createdAt: new Date().toISOString(),
    });
    if (st.audioErrors.length > 150) st.audioErrors.length = 150;
    saveServerState();
    res.json({ ok: true });
  });

  // --- 7. Admin Cash-Out Audit & Exceptional Manual Adjustment ---
  app.get('/api/admin/cashout/audit', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { st } = ctx;
    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const betIdFilter = String(req.query.betId || '').trim().toLowerCase();
    const userFilter = String(req.query.user || '').trim().toLowerCase();

    const all = Array.isArray(st.cashoutAudit) ? st.cashoutAudit : [];
    const filtered = all.filter((r) => {
      if (statusFilter !== 'all' && r.action !== statusFilter) return false;
      if (betIdFilter && !r.betId.toLowerCase().includes(betIdFilter) && !(r.betCode || '').toLowerCase().includes(betIdFilter)) {
        return false;
      }
      if (userFilter && !r.userId.toLowerCase().includes(userFilter) && !r.userPhoneMask.toLowerCase().includes(userFilter)) {
        return false;
      }
      return true;
    });

    res.json({
      ok: true,
      audit: filtered.slice(0, 200),
      summary: {
        total: all.length,
        accepted: all.filter((r) => r.action === 'accepted').length,
        rejected: all.filter((r) => r.action === 'quote_rejected').length,
        expired: all.filter((r) => r.action === 'expired').length,
        duplicate: all.filter((r) => r.action === 'duplicate').length,
        oddsChanged: all.filter((r) => r.action === 'odds_changed').length,
        failed: all.filter((r) => r.action === 'failed').length,
        refunds: all.filter((r) => r.action === 'refund').length,
      },
    });
  });

  app.post('/api/admin/cashout/:betId/manual-adjust', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles, st } = ctx;
    const body = (req.body || {}) as Record<string, unknown>;
    const reason = String(body.reason || '').trim();
    const amount = Number(body.amount);
    const userId = String(body.userId || '').trim();
    if (reason.length < 10) {
      res.status(400).json({ error: 'Manual adjustment requires a detailed reason (at least 10 characters).' });
      return;
    }
    if (!Number.isFinite(amount) || amount === 0) {
      res.status(400).json({ error: 'Adjustment amount must be non-zero.' });
      return;
    }
    const snap = st.userSnapshots[userId] as Record<string, unknown> | undefined;
    if (!snap) {
      res.status(404).json({ error: 'Target user not found' });
      return;
    }

    const before = computeWalletBucketsFromSnapshot(snap);
    const adjMinor = toMinorUnits(amount);
    const nextWinnings = Math.max(0, toMinorUnits(before.winningsBalance) + adjMinor);
    const txRef = `ADJ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const after = syncWalletObject(snap, { winningsBalance: fromMinorUnits(nextWinnings) });

    appendWalletLedger(st, {
      userId,
      bucket: 'winnings',
      category: 'adjustments',
      direction: amount > 0 ? 'credit' : 'debit',
      amount: Math.abs(fromMinorUnits(adjMinor)),
      currency: after.currency,
      balanceBefore: before.winningsBalance,
      balanceAfter: after.winningsBalance,
      reference: txRef,
      source: 'admin_manual_adjustment',
      description: reason,
    });

    appendCashoutAudit(st, {
      betId: String(req.params.betId || ''),
      betCode: null,
      userId,
      userPhoneMask: maskPhone(String(snap.phone || '')),
      quoteId: null,
      idempotencyKey: null,
      action: 'manual_adjust',
      currency: after.currency,
      stake: 0,
      quotedAmount: 0,
      settledAmount: fromMinorUnits(adjMinor),
      reason,
      txRef,
      actor: auth.phone,
    });

    deps.recordAdminAudit(st, auth.phone, roles, 'CASHOUT_MANUAL_ADJUST', String(req.params.betId || ''), `${txRef} ${amount} · ${reason}`);
    deps.bumpUserServerVersion(snap);
    saveServerState();
    res.json({ ok: true, txRef, buckets: after });
  });

  // --- 8. Admin Monitoring & Payment Recovery Dashboard ---
  app.get('/api/admin/monitoring', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { st } = ctx;
    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const refFilter = String(req.query.ref || '').trim().toLowerCase();

    const intents = st.paymentIntents.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (refFilter && !p.txRef.toLowerCase().includes(refFilter) && !(p.providerRef || '').toLowerCase().includes(refFilter)) {
        return false;
      }
      return true;
    });

    let totalDepositBalances = 0;
    let totalBonusLiabilities = 0;
    let totalWinningsLiabilities = 0;
    let totalWithdrawalBalances = 0;
    let totalLockedBalances = 0;
    let totalMismatchCount = 0;

    for (const snap of Object.values(st.userSnapshots)) {
      const b = computeWalletBucketsFromSnapshot(snap as Record<string, unknown>);
      totalDepositBalances += b.depositBalance;
      totalBonusLiabilities += b.bonusBalance;
      totalWinningsLiabilities += b.winningsBalance;
      totalWithdrawalBalances += b.withdrawalBalance;
      totalLockedBalances += b.lockedBalance;
      const sumCheck = b.depositBalance + b.withdrawalBalance + b.winningsBalance;
      if (Math.abs(sumCheck - b.balance) > 0.05) totalMismatchCount += 1;
    }

    const countsByStatus = {
      pending: st.paymentIntents.filter((p) => p.status === 'pending').length,
      processing: st.paymentIntents.filter((p) => p.status === 'processing').length,
      completed: st.paymentIntents.filter((p) => p.status === 'completed').length,
      failed: st.paymentIntents.filter((p) => p.status === 'failed').length,
      expired: st.paymentIntents.filter((p) => p.status === 'expired').length,
      reversed: st.paymentIntents.filter((p) => p.status === 'reversed').length,
      under_review: st.paymentIntents.filter((p) => p.status === 'under_review').length,
    };

    res.json({
      ok: true,
      storageWarning:
        'Concurrent production real-money transactions require PostgreSQL (see migrations/001_financial_ledger.sql). Current runtime uses JSON file persistence.',
      paymentCounts: countsByStatus,
      recoveryAttemptsTotal: st.paymentIntents.reduce((s, p) => s + Number(p.recoveryAttempts || 0), 0),
      payments: intents.slice(0, 120),
      liabilities: {
        depositBalances: Math.round(totalDepositBalances * 100) / 100,
        withdrawalBalances: Math.round(totalWithdrawalBalances * 100) / 100,
        bonusLiabilities: Math.round(totalBonusLiabilities * 100) / 100,
        winningsLiabilities: Math.round(totalWinningsLiabilities * 100) / 100,
        lockedBalances: Math.round(totalLockedBalances * 100) / 100,
        reconciliationMismatches: totalMismatchCount,
      },
      recentCashouts: (Array.isArray(st.cashoutAudit) ? st.cashoutAudit : []).slice(0, 60),
      bettingErrors: (Array.isArray(st.bettingErrors) ? st.bettingErrors : []).slice(0, 60),
      audioErrors: (Array.isArray(st.audioErrors) ? st.audioErrors : []).slice(0, 60),
    });
  });

  app.post('/api/admin/payments/:txRef/review', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles, st } = ctx;
    const txRef = String(req.params.txRef || '').trim();
    const intent = st.paymentIntents.find((p) => p.txRef === txRef);
    if (!intent) {
      res.status(404).json({ error: 'Payment intent not found' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const nextStatus = String(body.status || '').toLowerCase();
    const evidence = String(body.evidence || '').trim();
    const note = String(body.note || '').trim().slice(0, 260);
    if (!['under_review', 'failed', 'expired', 'reversed'].includes(nextStatus)) {
      res.status(400).json({ error: 'Allowed audited review statuses: under_review, failed, expired, reversed. Completing a payment requires verified provider settlement evidence.' });
      return;
    }
    if (evidence.length < 4) {
      res.status(400).json({ error: 'Provide a provider reference or evidence note before updating payment status.' });
      return;
    }

    intent.status = nextStatus as typeof intent.status;
    intent.reviewEvidence = evidence;
    intent.reviewedBy = auth.phone;
    intent.lastProviderResponse = note || evidence;
    intent.updatedAt = new Date().toISOString();

    deps.recordAdminAudit(st, auth.phone, roles, 'PAYMENT_REVIEW_UPDATE', txRef, `${nextStatus} · evidence=${evidence}`);
    saveServerState();
    res.json({ ok: true, intent });
  });
}
