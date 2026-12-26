import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { TicketCodeHelper, getCountryByCode } from '../src/domain/businessLogic.ts';
import type { CasinoLedgerEntry } from '../src/domain/types.ts';
import { generateCrashPoint, generateServerSeed, hashServerSeed } from './casinoEngine.ts';
import { loadServerState, saveServerState, verifySessionToken } from './store.ts';

interface RoomPlayerBet {
  id: string;
  userId: string;
  playerMask: string;
  countryFlag: string;
  stake: number;
  currency: string;
  autoCashout: number | null;
  cashedOutAt: number | null;
  payout: number;
  settled: boolean;
}

interface RoomChatMessage {
  id: string;
  sender: string;
  text: string;
  type: 'chat' | 'win' | 'rain';
  createdAt: string;
}

interface RainDrop {
  id: string;
  amount: number;
  currency: string;
  remainingClaims: number;
  claimedBy: string[];
  expiresAt: number;
}

interface AuthedWs extends WebSocket {
  auth?: { uid: string; phone: string; country: string; currency: string } | null;
  lastChatAt?: number;
}

function getUserBalance(snap: Record<string, unknown>): number {
  const wallet = snap.wallet as Record<string, unknown> | undefined;
  return Number(wallet?.balance ?? snap.balance ?? 0);
}

function setUserBalance(snap: Record<string, unknown>, newBalance: number): number {
  const rounded = Math.max(0, Math.round(newBalance * 100) / 100);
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

function appendUserStatement(
  snap: Record<string, unknown>,
  type: string,
  amount: number,
  balanceBefore: number,
  balanceAfter: number,
  reference: string,
  description: string
) {
  const statements = Array.isArray(snap.statements) ? (snap.statements as Array<Record<string, unknown>>) : [];
  statements.unshift({
    id: `st-${crypto.randomBytes(5).toString('hex')}`,
    type,
    amount,
    balanceBefore,
    balanceAfter,
    reference,
    description,
    createdAt: new Date().toISOString(),
  });
  if (statements.length > 250) statements.length = 250;
  snap.statements = statements;
}

function appendUserCasinoPlay(snap: Record<string, unknown>, entry: CasinoLedgerEntry) {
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

export class CrashRoomServer {
  private readonly roomIdPrefix: string;
  private readonly gameId: string;
  private readonly gameName: string;
  private wss: WebSocketServer;
  private phase: 'waiting' | 'flying' | 'crashed' = 'waiting';
  private roundId = '';
  private roundNonce = 0;
  private serverSeed = '';
  private serverSeedHash = '';
  private clientSeed = 'winpari-public-crash';
  private crashPoint = 2.0;
  private startedAtMs = 0;
  private phaseEndsAtMs = 0;
  private currentMult = 1.0;
  private history: Array<{ roundId: string; crashPoint: number; seedHash: string; revealedSeed: string; nonce: number }> = [];
  private bets: RoomPlayerBet[] = [];
  private chat: RoomChatMessage[] = [
    {
      id: 'chat-welcome',
      sender: 'WinPari Host',
      text: 'Live provably fair multiplayer room ready. Sign in to place real-money bets and chat.',
      type: 'chat',
      createdAt: new Date().toISOString(),
    },
  ];
  private activeRain: RainDrop | null = null;
  private loopTimer: ReturnType<typeof setInterval>;

  constructor(roomKey: 'aviator' | 'jetx' = 'aviator') {
    this.roomIdPrefix = roomKey;
    this.gameId = roomKey === 'jetx' ? 'cg-jetx' : 'cg-aviator';
    this.gameName = roomKey === 'jetx' ? 'JetX' : 'Aviator';
    this.wss = new WebSocketServer({ noServer: true });
    this.startWaitingPhase();

    this.wss.on('connection', (rawWs, req) => {
      const ws = rawWs as AuthedWs;
      ws.auth = this.resolveWsAuth(req);
      ws.lastChatAt = 0;
      this.sendStateTo(ws);
      if (ws.auth) {
        const st = loadServerState();
        const snap = st.userSnapshots[ws.auth.uid];
        ws.send(
          JSON.stringify({
            type: 'auth_status',
            payload: {
              authenticated: true,
              balance: snap ? getUserBalance(snap) : 0,
              currency: ws.auth.currency,
            },
          })
        );
      } else {
        ws.send(JSON.stringify({ type: 'auth_status', payload: { authenticated: false } }));
      }
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
          this.handleClientMessage(ws, msg);
        } catch {
          // ignore malformed messages
        }
      });
    });

    this.loopTimer = setInterval(() => this.tick(), 100);
  }

  private resolveWsAuth(req: IncomingMessage): AuthedWs['auth'] {
    try {
      const url = new URL(req.url || '/ws/crash', 'http://localhost');
      const token = url.searchParams.get('token') || '';
      const hdr = req.headers.authorization || '';
      const bearer = token || (hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '');
      const verified = verifySessionToken(bearer || undefined);
      if (!verified) return null;
      const st = loadServerState();
      const snap = st.userSnapshots[verified.uid];
      if (!snap || snap.suspended === true) return null;
      return {
        uid: verified.uid,
        phone: String(snap.phone || verified.phone || ''),
        country: String(snap.country || 'TZ'),
        currency: String(snap.currency || (snap.wallet as Record<string, unknown> | undefined)?.currency || 'TZS').toUpperCase(),
      };
    } catch {
      return null;
    }
  }

  public handleUpgrade(req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) {
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss.emit('connection', ws, req);
    });
  }

  private sendError(ws: WebSocket, error: string) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'error', payload: { error } }));
    }
  }

  private sendWalletSync(ws: AuthedWs, balance: number) {
    if (ws.readyState === WebSocket.OPEN && ws.auth) {
      ws.send(
        JSON.stringify({
          type: 'wallet_sync',
          payload: { balance, currency: ws.auth.currency },
        })
      );
    }
  }

  private startWaitingPhase() {
    this.roundNonce += 1;
    const seed = generateServerSeed();
    const hash = hashServerSeed(seed);
    const crashPoint = generateCrashPoint(seed, this.clientSeed, this.roundNonce);
    this.phase = 'waiting';
    this.roundId = `${this.roomIdPrefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    this.serverSeed = seed;
    this.serverSeedHash = hash;
    this.crashPoint = crashPoint;
    this.currentMult = 1.0;
    this.phaseEndsAtMs = Date.now() + 5500;
    this.bets = [];

    // Broadcast occasional real rain drop only when real players are connected
    if (!this.activeRain && this.wss.clients.size > 0 && crypto.randomInt(0, 10) === 0) {
      this.activeRain = {
        id: `rain-${Date.now().toString(36)}`,
        amount: 250,
        currency: 'TZS',
        remainingClaims: 5,
        claimedBy: [],
        expiresAt: Date.now() + 45_000,
      };
      this.pushChat({
        id: `chat-rain-${Date.now()}`,
        sender: 'WinPari Rain',
        text: `Free Bet Rain dropped (${this.activeRain.remainingClaims} claims left). Signed-in players may claim once.`,
        type: 'rain',
        createdAt: new Date().toISOString(),
      });
    }

    this.broadcast({ type: 'state', payload: this.getSnapshot() });
  }

  private startFlyingPhase() {
    this.phase = 'flying';
    this.startedAtMs = Date.now();
    this.currentMult = 1.0;
    this.broadcast({ type: 'takeoff', payload: this.getSnapshot() });
  }

  private settleBetRecord(bet: RoomPlayerBet, mult: number, crashed: boolean) {
    if (bet.settled) return;
    bet.settled = true;
    const st = loadServerState();
    const snap = st.userSnapshots[bet.userId];
    if (!snap) return;

    const nowIso = new Date().toISOString();
    const balanceBefore = getUserBalance(snap);
    let balanceAfter = balanceBefore;
    let payout = 0;

    if (!crashed) {
      bet.cashedOutAt = mult;
      // Floor in minor currency units so payout never exceeds mathematically earned stake * multiplier
      const stakeMinor = Math.round(bet.stake * 100);
      payout = Math.floor(stakeMinor * mult) / 100;
      bet.payout = payout;
      balanceAfter = setUserBalance(snap, balanceBefore + payout);
      appendUserStatement(
        snap,
        'casino_win',
        payout,
        balanceBefore,
        balanceAfter,
        this.roundId,
        `${this.gameName} cashout @${mult.toFixed(2)}x`
      );
    }

    const entry: CasinoLedgerEntry = {
      id: `cl-${crypto.randomBytes(5).toString('hex')}`,
      roundId: this.roundId,
      userId: bet.userId,
      userPhoneMask: bet.playerMask,
      gameId: this.gameId,
      gameName: this.gameName,
      currency: bet.currency,
      stake: bet.stake,
      multiplier: crashed ? 0 : mult,
      payout,
      netResult: Math.round((payout - bet.stake) * 100) / 100,
      outcome: crashed ? 'loss' : 'win',
      status: 'settled',
      summary: crashed
        ? `${this.gameName}: crashed @${this.crashPoint.toFixed(2)}x`
        : `${this.gameName}: cashed out @${mult.toFixed(2)}x`,
      balanceBefore,
      balanceAfter,
      serverSeedHash: this.serverSeedHash,
      serverSeed: crashed ? this.serverSeed : null,
      clientSeed: this.clientSeed,
      nonce: this.roundNonce,
      createdAt: nowIso,
      settledAt: nowIso,
    };

    st.casinoLedger.unshift(entry);
    if (st.casinoLedger.length > 3000) st.casinoLedger.length = 3000;
    appendUserCasinoPlay(snap, entry);
    saveServerState();

    // Notify owning client of updated balance
    for (const rawClient of this.wss.clients) {
      const c = rawClient as AuthedWs;
      if (c.auth?.uid === bet.userId) {
        this.sendWalletSync(c, balanceAfter);
      }
    }
  }

  private tick() {
    const now = Date.now();
    if (this.activeRain && (now > this.activeRain.expiresAt || this.activeRain.remainingClaims <= 0)) {
      this.activeRain = null;
    }

    if (this.phase === 'waiting') {
      if (now >= this.phaseEndsAtMs) {
        this.startFlyingPhase();
      } else if (Math.floor((this.phaseEndsAtMs - now) / 100) % 5 === 0) {
        this.broadcast({ type: 'tick', payload: this.getSnapshot() });
      }
      return;
    }

    if (this.phase === 'flying') {
      const elapsedSec = (now - this.startedAtMs) / 1000;
      const mult = Math.round(Math.max(1.0, Math.exp(0.085 * elapsedSec)) * 100) / 100;

      // Auto-cashout real players who reached their target before crash
      for (const bet of this.bets) {
        if (!bet.settled && bet.autoCashout != null && mult >= bet.autoCashout && bet.autoCashout < this.crashPoint) {
          this.settleBetRecord(bet, bet.autoCashout, false);
        }
      }

      if (mult >= this.crashPoint) {
        this.currentMult = this.crashPoint;
        this.phase = 'crashed';
        this.phaseEndsAtMs = now + 3200;

        // Mark all uncashed real bets as settled losses & reveal seed
        for (const bet of this.bets) {
          if (!bet.settled) {
            this.settleBetRecord(bet, 0, true);
          }
        }
        // Backfill revealed seed on ledger entries for this round
        const st = loadServerState();
        for (const row of st.casinoLedger) {
          if (row.roundId === this.roundId) row.serverSeed = this.serverSeed;
          else break;
        }
        saveServerState();

        this.history.unshift({
          roundId: this.roundId,
          crashPoint: this.crashPoint,
          seedHash: this.serverSeedHash,
          revealedSeed: this.serverSeed,
          nonce: this.roundNonce,
        });
        if (this.history.length > 20) this.history.length = 20;

        this.broadcast({
          type: 'crash',
          payload: {
            ...this.getSnapshot(),
            revealedSeed: this.serverSeed,
          },
        });
      } else {
        this.currentMult = mult;
        this.broadcast({ type: 'tick', payload: this.getSnapshot() });
      }
      return;
    }

    if (this.phase === 'crashed' && now >= this.phaseEndsAtMs) {
      this.startWaitingPhase();
    }
  }

  private pushChat(msg: RoomChatMessage) {
    this.chat.push(msg);
    if (this.chat.length > 40) this.chat.shift();
  }

  private handleClientMessage(ws: AuthedWs, msg: Record<string, unknown>) {
    const type = String(msg.type || '');

    if (type === 'ping') {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'pong',
            payload: {
              ts: Date.now(),
              phase: this.phase,
              roundId: this.roundId,
              multiplier: this.currentMult,
            },
          })
        );
      }
      return;
    }

    if (type === 'join_bet') {
      if (!ws.auth) {
        this.sendError(ws, 'Please sign in to place a bet.');
        return;
      }
      if (this.phase !== 'waiting') {
        this.sendError(ws, 'Betting is closed for this round.');
        return;
      }
      const st = loadServerState();
      const gameCfg = st.casinoCatalog.find((g) => g.id === this.gameId);
      if (gameCfg && (!gameCfg.active || gameCfg.maintenanceMode)) {
        this.sendError(ws, `${this.gameName} is currently unavailable.`);
        return;
      }
      const snap = st.userSnapshots[ws.auth.uid];
      if (!snap || snap.suspended === true) {
        this.sendError(ws, 'Account unavailable for wagering.');
        return;
      }
      // Responsible gambling check
      const limits = (snap.responsibleLimits || {}) as Record<string, unknown>;
      const nowMs = Date.now();
      if (limits.permanentSelfExcluded === true) {
        this.sendError(ws, 'Self-exclusion is active on your account.');
        return;
      }
      if (limits.selfExcludedUntil && Date.parse(String(limits.selfExcludedUntil)) > nowMs) {
        this.sendError(ws, 'Self-exclusion is active on your account.');
        return;
      }
      if (limits.coolOffUntil && Date.parse(String(limits.coolOffUntil)) > nowMs) {
        this.sendError(ws, 'Cooling-off period is active on your account.');
        return;
      }

      const betId = `${this.roundId}-${ws.auth.uid}-${crypto.randomBytes(2).toString('hex')}`;
      const existingForUser = this.bets.filter((b) => b.userId === ws.auth!.uid);
      if (existingForUser.length >= 2) {
        this.sendError(ws, 'Maximum 2 bets per round.');
        return;
      }

      const minBet = gameCfg?.minBet ?? 100;
      const maxBet = gameCfg?.maxBet ?? 2_000_000;
      const stake = Math.round(Number(msg.stake || 0) * 100) / 100;
      if (!Number.isFinite(stake) || stake < minBet || stake > maxBet) {
        this.sendError(ws, `Stake must be between ${minBet} and ${maxBet}.`);
        return;
      }

      const bal = getUserBalance(snap);
      if (bal < stake) {
        this.sendError(ws, 'Insufficient wallet balance.');
        return;
      }

      const autoRaw = msg.autoCashout != null ? Number(msg.autoCashout) : null;
      const autoCashout = autoRaw != null && Number.isFinite(autoRaw) && autoRaw >= 1.05 && autoRaw <= 50 ? Math.round(autoRaw * 100) / 100 : null;

      const after = setUserBalance(snap, bal - stake);
      appendUserStatement(
        snap,
        'casino_bet',
        -stake,
        bal,
        after,
        this.roundId,
        `${this.gameName} bet placed`
      );
      saveServerState();

      const bet: RoomPlayerBet = {
        id: betId,
        userId: ws.auth.uid,
        playerMask: TicketCodeHelper.maskPhone(ws.auth.phone),
        countryFlag: getCountryByCode(ws.auth.country).flag,
        stake,
        currency: ws.auth.currency,
        autoCashout,
        cashedOutAt: null,
        payout: 0,
        settled: false,
      };
      this.bets.unshift(bet);
      this.sendWalletSync(ws, after);
      ws.send(JSON.stringify({ type: 'bet_accepted', payload: { betId, stake, roundId: this.roundId } }));
      this.broadcast({ type: 'tick', payload: this.getSnapshot() });
      return;
    }

    if (type === 'cashout') {
      if (!ws.auth) {
        this.sendError(ws, 'Please sign in first.');
        return;
      }
      if (this.phase !== 'flying') {
        this.sendError(ws, 'Round is not flying.');
        return;
      }
      const reqRoundId = msg.roundId ? String(msg.roundId) : '';
      if (reqRoundId && reqRoundId !== this.roundId) {
        this.sendError(ws, 'Cash-out round ID does not match active round.');
        return;
      }
      const betId = String(msg.betId || '');
      const bet = this.bets.find((b) => (betId ? b.id === betId : b.userId === ws.auth!.uid) && b.userId === ws.auth!.uid && !b.settled);
      if (!bet) {
        this.sendError(ws, 'No active bet found to cash out.');
        return;
      }
      if (this.currentMult >= this.crashPoint) {
        this.sendError(ws, 'Too late — round crashed.');
        return;
      }
      const mult = this.currentMult;
      this.settleBetRecord(bet, mult, false);
      if (mult >= 3) {
        this.pushChat({
          id: `chat-win-${Date.now()}`,
          sender: bet.playerMask,
          text: `Cashed out @${mult.toFixed(2)}x (+${bet.currency} ${Math.round(bet.payout).toLocaleString()})`,
          type: 'win',
          createdAt: new Date().toISOString(),
        });
      }
      ws.send(
        JSON.stringify({
          type: 'cashout_confirmed',
          payload: { betId: bet.id, multiplier: mult, payout: bet.payout, roundId: this.roundId },
        })
      );
      this.broadcast({ type: 'tick', payload: this.getSnapshot() });
      return;
    }

    if (type === 'chat') {
      if (!ws.auth) {
        this.sendError(ws, 'Please sign in to chat.');
        return;
      }
      const now = Date.now();
      if (ws.lastChatAt && now - ws.lastChatAt < 1500) {
        this.sendError(ws, 'Please wait a moment before sending another message.');
        return;
      }
      const text = String(msg.text || '')
        .replace(/[<>]/g, '')
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim()
        .slice(0, 140);
      if (!text) return;
      ws.lastChatAt = now;
      this.pushChat({
        id: `chat-${now}-${crypto.randomBytes(2).toString('hex')}`,
        sender: TicketCodeHelper.maskPhone(ws.auth.phone),
        text,
        type: 'chat',
        createdAt: new Date().toISOString(),
      });
      this.broadcast({ type: 'tick', payload: this.getSnapshot() });
      return;
    }

    if (type === 'claim_rain') {
      if (!ws.auth) {
        this.sendError(ws, 'Please sign in to claim Free Bet Rain.');
        return;
      }
      if (!this.activeRain || this.activeRain.remainingClaims <= 0 || Date.now() > this.activeRain.expiresAt) {
        this.sendError(ws, 'No active Rain Drop available.');
        return;
      }
      if (this.activeRain.claimedBy.includes(ws.auth.uid)) {
        this.sendError(ws, 'You already claimed this Rain Drop.');
        return;
      }
      const st = loadServerState();
      const snap = st.userSnapshots[ws.auth.uid];
      if (!snap || snap.suspended === true) {
        this.sendError(ws, 'Account unavailable.');
        return;
      }
      this.activeRain.claimedBy.push(ws.auth.uid);
      this.activeRain.remainingClaims -= 1;

      const amt = this.activeRain.amount;
      const before = getUserBalance(snap);
      const after = setUserBalance(snap, before + amt);
      appendUserStatement(
        snap,
        'bonus',
        amt,
        before,
        after,
        this.activeRain.id,
        `${this.gameName} Free Bet Rain claim`
      );
      saveServerState();

      this.sendWalletSync(ws, after);
      ws.send(
        JSON.stringify({
          type: 'rain_claimed',
          payload: {
            rainId: this.activeRain.id,
            amount: amt,
            currency: this.activeRain.currency,
            balance: after,
          },
        })
      );
      this.broadcast({ type: 'tick', payload: this.getSnapshot() });
    }
  }

  public getSnapshot(forUid?: string) {
    const myActiveBets = forUid
      ? this.bets
          .filter((b) => b.userId === forUid)
          .map((b) => ({
            id: b.id,
            roundId: this.roundId,
            stake: b.stake,
            currency: b.currency,
            autoCashout: b.autoCashout,
            cashedOutAt: b.cashedOutAt,
            payout: b.payout,
            settled: b.settled,
          }))
      : undefined;

    return {
      room: this.roomIdPrefix,
      gameId: this.gameId,
      roundId: this.roundId,
      nonce: this.roundNonce,
      phase: this.phase,
      multiplier: this.currentMult,
      countdownMs: this.phase === 'waiting' ? Math.max(0, this.phaseEndsAtMs - Date.now()) : 0,
      serverSeedHash: this.serverSeedHash,
      clientSeed: this.clientSeed,
      revealedSeed: this.phase === 'crashed' ? this.serverSeed : null,
      history: this.history,
      bets: this.bets.slice(0, 25).map((b) => ({
        id: b.id,
        playerMask: b.playerMask,
        countryFlag: b.countryFlag,
        stake: b.stake,
        currency: b.currency,
        cashedOutAt: b.cashedOutAt,
        payout: b.payout,
      })),
      ...(myActiveBets !== undefined ? { myActiveBets } : {}),
      chat: this.chat.slice(-25),
      activeRain: this.activeRain
        ? {
            id: this.activeRain.id,
            amount: this.activeRain.amount,
            currency: this.activeRain.currency,
            remainingClaims: this.activeRain.remainingClaims,
          }
        : null,
      connectedPlayers: this.wss.clients.size,
    };
  }

  private sendStateTo(ws: AuthedWs) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'state', payload: this.getSnapshot(ws.auth?.uid) }));
    }
  }

  private broadcast(msg: unknown) {
    const raw = JSON.stringify(msg);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  }

  public dispose() {
    clearInterval(this.loopTimer);
    this.wss.close();
  }
}
