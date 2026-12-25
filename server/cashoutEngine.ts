import crypto from 'node:crypto';
import type { BetLeg, BetRow, MatchRow, SportsbookCashoutQuote } from '../src/domain/types.ts';

export type VerifiedEventStatus =
  | 'scheduled'
  | 'starting'
  | 'live'
  | 'suspended'
  | 'delayed'
  | 'postponed'
  | 'cancelled'
  | 'abandoned'
  | 'finished'
  | 'settled'
  | 'unknown';

export const DEFAULT_CASHOUT_MARGIN = 0.08; // 8% configured house margin
export const DEFAULT_QUOTE_TTL_MS = 15_000; // 15-second quote expiry
export const MAX_ODDS_STALE_MS = 120_000; // 2-minute max odds staleness

/** Scale currency to integer minor units (e.g. cents) to avoid float errors. */
export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromMinorUnits(minor: number): number {
  if (!Number.isFinite(minor)) return 0;
  return Math.round(minor) / 100;
}

export function safeMoneyFloor(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.floor(amount * 100) / 100;
}

/** Normalize raw provider or match status into strict VerifiedEventStatus enum. */
export function normalizeVerifiedEventStatus(
  match: Partial<MatchRow> | null | undefined,
  nowMs = Date.now()
): VerifiedEventStatus {
  if (!match) return 'unknown';
  const raw = String(match.status || '').trim().toLowerCase();
  if (raw === 'settled') return 'settled';
  if (raw === 'finished' || raw === 'ft' || raw === 'ended' || raw === 'complete') return 'finished';
  if (raw === 'cancelled' || raw === 'canceled' || raw === 'void') return 'cancelled';
  if (raw === 'abandoned') return 'abandoned';
  if (raw === 'postponed' || raw === 'ppd') return 'postponed';
  if (raw === 'delayed' || raw === 'delay') return 'delayed';
  if (raw === 'suspended' || raw === 'halted' || raw === 'paused') return 'suspended';
  if (raw === 'live' || raw === 'inplay' || raw === 'in_play' || raw === '1h' || raw === '2h' || raw === 'ht') {
    return 'live';
  }
  if (raw === 'starting') return 'starting';
  if (raw === 'scheduled' || raw === 'upcoming' || raw === 'prematch' || raw === 'not_started' || raw === '') {
    const kickoffMs = match.kickoff ? Date.parse(match.kickoff) : NaN;
    if (Number.isFinite(kickoffMs) && kickoffMs <= nowMs && kickoffMs > nowMs - 10 * 60_000) {
      // Do NOT assume a match started just because kickoff passed without live feed confirmation!
      return 'starting';
    }
    return 'scheduled';
  }
  return 'unknown';
}

export interface LegCurrentOddSnapshot {
  legId: string;
  matchId: string;
  eventStatus: VerifiedEventStatus;
  currentPrice: number | null;
  oddsUpdatedAtMs: number | null;
  marketSuspended?: boolean;
  providerSupportsCashout?: boolean;
  providerCashoutQuote?: number | null;
}

export interface ComputeCashoutParams {
  bet: BetRow;
  fractionPct?: number;
  legSnapshots: Record<string, LegCurrentOddSnapshot>;
  marginPct?: number;
  allowPrematchProviderQuote?: boolean;
  nowMs?: number;
  quoteTtlMs?: number;
}

export function findCurrentPriceForLeg(leg: BetLeg, match: MatchRow | null | undefined): number | null {
  if (!match || !Array.isArray(match.markets) || match.markets.length === 0) return null;
  const mktNorm = leg.marketName.trim().toLowerCase();
  const lblNorm = leg.selectionLabel.trim().toLowerCase();
  for (const mkt of match.markets) {
    const om = String(mkt?.name || '').trim().toLowerCase();
    const oc = String(mkt?.code || '').trim().toLowerCase();
    if (om !== mktNorm && oc !== mktNorm) continue;
    if (!Array.isArray(mkt.odds)) continue;
    const candidate = mkt.odds.find((o) => String(o?.label || '').trim().toLowerCase() === lblNorm);
    if (!candidate) continue;
    const st = String(candidate.status || 'active').trim().toLowerCase();
    if (st && st !== 'active' && st !== 'open' && st !== 'available' && st !== 'live') {
      return null;
    }
    const p = Number(candidate.price);
    if (!Number.isFinite(p) || p < 1.01 || p > 5000) return null;
    return p;
  }
  return null;
}

/**
 * Server-authoritative Sportsbook Cash-Out Pricing Engine.
 *
 * Mathematical model (no arbitrary multipliers, no fake stake floors):
 * - Uses verified provider cash-out quote when explicitly supplied & valid.
 * - Otherwise computes exact fair live ticket value using accepted odds vs current verified market odds:
 *     FairValue = Stake * (product of WON accepted leg odds) * (product over PENDING legs of accepted_odd / current_odd)
 *     CashOutOffer = floor_minor_units(min(FairValue * (1 - margin), PotentialReturn * (1 - margin)))
 * - Hard invariants:
 *     1. NEVER exceeds potentialReturn (so TZS 1,000 @ 2.00 can NEVER produce TZS 10,000!).
 *     2. NEVER issues a fake live offer for scheduled/unstarted, delayed, postponed, cancelled, suspended, or finished events.
 *     3. NEVER uses a fixed stake multiplier floor.
 *     4. Uses integer minor-unit rounding for deterministic financial accuracy.
 */
export function computeServerCashoutQuote(params: ComputeCashoutParams): SportsbookCashoutQuote {
  const {
    bet,
    legSnapshots,
    marginPct = DEFAULT_CASHOUT_MARGIN,
    allowPrematchProviderQuote = false,
    nowMs = Date.now(),
    quoteTtlMs = DEFAULT_QUOTE_TTL_MS,
  } = params;

  const fractionPct = Math.min(100, Math.max(10, Math.round(Number(params.fractionPct ?? 100))));
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + quoteTtlMs).toISOString();
  const currency = String(bet.currency || 'TZS').toUpperCase();
  const stakeMinor = toMinorUnits(bet.stake);
  const potentialReturnMinor = toMinorUnits(bet.finalPayout > 0 ? bet.finalPayout : bet.potentialPayout);
  const eventStatuses: Record<string, string> = {};
  const legOddsSnapshot: Record<string, number> = {};

  const reject = (reason: string): SportsbookCashoutQuote => ({
    quoteId: `coq-rej-${crypto.randomBytes(4).toString('hex')}`,
    betId: bet.id,
    userId: '',
    currency,
    fractionPct,
    amount: 0,
    stake: fromMinorUnits(stakeMinor),
    potentialReturn: fromMinorUnits(potentialReturnMinor),
    eligible: false,
    reason,
    model: 'server_fair_value',
    marginPct,
    legOddsSnapshot,
    eventStatuses,
    createdAt,
    expiresAt,
    used: true,
  });

  if (bet.status !== 'pending') {
    return reject(`Cash-out unavailable — bet status is ${bet.status}.`);
  }
  if (stakeMinor <= 0 || potentialReturnMinor <= 0) {
    return reject('Cash-out unavailable — invalid ticket stake or payout.');
  }
  if (Number(bet.freeBetAmount || 0) > 0) {
    return reject('Cash-out unavailable for Free Bet tickets.');
  }
  if (!Array.isArray(bet.legs) || bet.legs.length === 0) {
    return reject('Cash-out unavailable — ticket has no valid selections.');
  }
  if (bet.legs.some((l) => l.result === 'lost')) {
    return reject('Cash-out unavailable — a selection on this ticket has already lost.');
  }

  let wonOddsProduct = 1.0;
  let pendingOddsRatioProduct = 1.0;
  let providerCashoutCandidate: number | null = null;
  let anyPendingLeg = false;

  for (const leg of bet.legs) {
    const snap = legSnapshots[leg.matchId] ?? legSnapshots[leg.id];
    const status = snap?.eventStatus ?? 'unknown';
    eventStatuses[leg.matchId] = status;

    if (leg.result === 'won') {
      const accepted = Number(leg.price);
      if (!Number.isFinite(accepted) || accepted < 1.01) {
        return reject('Cash-out unavailable — invalid accepted odds on a settled leg.');
      }
      wonOddsProduct *= accepted;
      legOddsSnapshot[leg.id] = accepted;
      continue;
    }

    if (leg.result === 'void') {
      // Voided leg contributes factor 1.0
      continue;
    }

    anyPendingLeg = true;

    if (snap?.providerSupportsCashout === false) {
      return reject('Cash-out is not supported by the provider for this selection.');
    }
    if (snap?.marketSuspended || status === 'suspended') {
      return reject('Cash-out suspended — market is currently suspended.');
    }
    if (status === 'cancelled' || status === 'abandoned') {
      return reject('Event cancelled or abandoned — eligible for stake refund under settlement rules, not cash-out.');
    }
    if (status === 'delayed' || status === 'postponed') {
      return reject('Cash-out suspended — event is delayed or postponed.');
    }
    if (status === 'finished' || status === 'settled') {
      return reject('Event has finished — waiting for official settlement.');
    }
    if (status === 'scheduled' || status === 'starting') {
      if (allowPrematchProviderQuote && typeof snap?.providerCashoutQuote === 'number' && snap.providerCashoutQuote > 0) {
        providerCashoutCandidate =
          providerCashoutCandidate == null
            ? snap.providerCashoutQuote
            : Math.min(providerCashoutCandidate, snap.providerCashoutQuote);
        continue;
      }
      return reject('Cash-out unavailable — event has not started.');
    }
    if (status !== 'live') {
      return reject('Cash-out unavailable — event status could not be verified.');
    }

    if (snap?.oddsUpdatedAtMs != null && nowMs - snap.oddsUpdatedAtMs > MAX_ODDS_STALE_MS) {
      return reject('Cash-out unavailable — live odds are stale.');
    }

    const acceptedPrice = Number(leg.price);
    const currentPrice = Number(snap?.currentPrice);
    if (!Number.isFinite(acceptedPrice) || acceptedPrice < 1.01) {
      return reject('Cash-out unavailable — invalid accepted odds.');
    }
    if (!Number.isFinite(currentPrice) || currentPrice < 1.01 || currentPrice > 5000) {
      return reject('Cash-out unavailable — current verified market odds are unavailable.');
    }

    legOddsSnapshot[leg.id] = currentPrice;
    pendingOddsRatioProduct *= acceptedPrice / currentPrice;
  }

  if (!anyPendingLeg) {
    return reject('All selections are already decided — waiting for official settlement.');
  }

  const safeMargin = Math.min(0.25, Math.max(0.02, Number(marginPct) || DEFAULT_CASHOUT_MARGIN));
  const remainingPotentialMinor = Math.max(
    0,
    potentialReturnMinor - toMinorUnits(Number(bet.partialCashoutsTotal || 0))
  );
  const maxAllowedMinor = Math.floor(remainingPotentialMinor * (1 - safeMargin));
  if (maxAllowedMinor <= 0) {
    return reject('Cash-out unavailable — remaining cash-out value is zero.');
  }

  let baseOfferMinor: number;
  let model: 'provider' | 'server_fair_value' = 'server_fair_value';
  if (providerCashoutCandidate != null && Number.isFinite(providerCashoutCandidate) && providerCashoutCandidate > 0) {
    model = 'provider';
    baseOfferMinor = Math.min(toMinorUnits(providerCashoutCandidate), maxAllowedMinor);
  } else {
    const fairValueMajor = fromMinorUnits(stakeMinor) * wonOddsProduct * pendingOddsRatioProduct;
    if (!Number.isFinite(fairValueMajor) || fairValueMajor <= 0) {
      return reject('Cash-out unavailable — fair value could not be priced.');
    }
    const marginedMinor = Math.floor(toMinorUnits(fairValueMajor) * (1 - safeMargin));
    baseOfferMinor = Math.min(marginedMinor, maxAllowedMinor);
  }

  const partialOfferMinor = Math.floor((baseOfferMinor * fractionPct) / 100);
  const finalAmount = fromMinorUnits(partialOfferMinor);

  // Absolute sanity cap: never allow cashout >= potentialReturn
  if (finalAmount <= 0 || partialOfferMinor >= potentialReturnMinor) {
    return reject('Cash-out unavailable — priced amount is out of valid bounds.');
  }
  // Minimum sensible payout check (50 TZS or equivalent >= 0.50 USD units)
  const minThreshold = currency === 'TZS' || currency === 'UGX' || currency === 'RWF' ? 50 : 0.5;
  if (finalAmount < minThreshold) {
    return reject(`Cash-out offer is below minimum (${currency} ${minThreshold}).`);
  }

  return {
    quoteId: `COQ-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
    betId: bet.id,
    userId: '',
    currency,
    fractionPct,
    amount: finalAmount,
    stake: fromMinorUnits(stakeMinor),
    potentialReturn: fromMinorUnits(potentialReturnMinor),
    eligible: true,
    reason: '',
    model,
    marginPct: safeMargin,
    legOddsSnapshot,
    eventStatuses,
    createdAt,
    expiresAt,
    used: false,
  };
}

/**
 * Compute eligible stake refund for cancelled / abandoned / voided events.
 * Never labels a refund as a cash-out.
 */
export function computeCancelledEventRefund(bet: BetRow, cancelledMatchIds: Set<string>): number {
  if (bet.status !== 'pending' || bet.freeBetAmount > 0) return 0;
  if (!Array.isArray(bet.legs) || bet.legs.length === 0) return 0;
  const allCancelledOrVoid = bet.legs.every(
    (l) => l.result === 'void' || cancelledMatchIds.has(l.matchId)
  );
  if (!allCancelledOrVoid) return 0;
  return safeMoneyFloor(bet.stake - Number(bet.partialCashoutsTotal || 0));
}

export function computeWalletBucketsFromSnapshot(snap: Record<string, unknown> | null | undefined) {
  const wallet = ((snap?.wallet as Record<string, unknown> | undefined) || {}) as Record<string, unknown>;
  const rawBalance = Math.max(0, Number(wallet.balance || 0));
  const rawBonus = Math.max(0, Number(wallet.bonusBalance || 0));
  const rawLocked = Math.max(0, Number(wallet.lockedBalance || 0));
  const currency = String(snap?.currency || wallet.currency || 'TZS').toUpperCase();

  // Derive or read explicit buckets while guaranteeing Deposit + Withdrawal + Winnings == available balance
  let depositBalance = Number(wallet.depositBalance);
  let withdrawalBalance = Number(wallet.withdrawalBalance);
  let winningsBalance = Number(wallet.winningsBalance);

  const hasExplicitBuckets =
    Number.isFinite(depositBalance) &&
    Number.isFinite(withdrawalBalance) &&
    Number.isFinite(winningsBalance) &&
    depositBalance >= 0 &&
    withdrawalBalance >= 0 &&
    winningsBalance >= 0;

  if (!hasExplicitBuckets) {
    // Backfill conservatively from statement ledger if available
    const statements = Array.isArray(snap?.statements) ? (snap!.statements as Array<Record<string, unknown>>) : [];
    let depSum = 0;
    let winSum = 0;
    let wdrSum = 0;
    for (const s of statements) {
      const t = String(s.type || '').toLowerCase();
      const amt = Math.abs(Number(s.amount || 0));
      if (t === 'deposit' || t === 'deposit_approved') depSum += amt;
      else if (t === 'bet_win' || t === 'cashout' || t === 'aviator_win' || t === 'casino_win' || t === 'refund' || t === 'bet_refund') {
        winSum += amt;
      } else if (t === 'withdrawal' || t === 'withdraw') wdrSum += amt;
    }
    const netWin = Math.max(0, winSum - wdrSum);
    const allocatedWin = Math.min(rawBalance, Math.round(netWin * 100) / 100);
    const remaining = Math.max(0, Math.round((rawBalance - allocatedWin) * 100) / 100);
    if (depSum > 0 && winSum === 0) {
      depositBalance = remaining;
      winningsBalance = 0;
      withdrawalBalance = 0;
    } else {
      winningsBalance = allocatedWin;
      depositBalance = remaining;
      withdrawalBalance = 0;
    }
  } else {
    // Keep bucket sum reconciled to authoritative available balance
    const sum = depositBalance + withdrawalBalance + winningsBalance;
    if (Math.abs(sum - rawBalance) > 0.01) {
      const diff = rawBalance - sum;
      if (diff > 0) {
        depositBalance = Math.round((depositBalance + diff) * 100) / 100;
      } else {
        // Deduct difference from deposit -> winnings -> withdrawal
        let rem = Math.abs(diff);
        const dTake = Math.min(depositBalance, rem);
        depositBalance -= dTake;
        rem -= dTake;
        const wTake = Math.min(winningsBalance, rem);
        winningsBalance -= wTake;
        rem -= wTake;
        const wdTake = Math.min(withdrawalBalance, rem);
        withdrawalBalance -= wdTake;
      }
    }
  }

  depositBalance = fromMinorUnits(toMinorUnits(Math.max(0, depositBalance)));
  withdrawalBalance = fromMinorUnits(toMinorUnits(Math.max(0, withdrawalBalance)));
  winningsBalance = fromMinorUnits(toMinorUnits(Math.max(0, winningsBalance)));
  const bonusBalance = fromMinorUnits(toMinorUnits(rawBonus));
  const lockedBalance = fromMinorUnits(toMinorUnits(rawLocked));

  // Total Account Value = Available (deposit + withdrawal + winnings) + bonus + locked (no double-counting!)
  const totalAccountValue = fromMinorUnits(
    toMinorUnits(depositBalance) +
      toMinorUnits(withdrawalBalance) +
      toMinorUnits(winningsBalance) +
      toMinorUnits(bonusBalance) +
      toMinorUnits(lockedBalance)
  );

  return {
    balance: fromMinorUnits(toMinorUnits(depositBalance) + toMinorUnits(withdrawalBalance) + toMinorUnits(winningsBalance)),
    depositBalance,
    withdrawalBalance,
    winningsBalance,
    bonusBalance,
    lockedBalance,
    totalAccountValue,
    currency,
  };
}
