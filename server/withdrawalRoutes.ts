import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { StaffRole } from '../src/domain/types.ts';
import {
  ALLOWED_WITHDRAWAL_TRANSITIONS,
  canTransitionWithdrawal,
  computeWithdrawalQuote,
  createSeedExchangeRates,
  createSeedInternationalSettings,
  createSeedWithdrawalCountries,
  createSeedWithdrawalMethods,
  isAgentAuthorizedFor,
  roundMoney,
  validateRecipientDetails,
  type AgentAssignment,
  type AgentPayoutRecord,
  type CountryPaymentMethod,
  type ExchangeRateRecord,
  type FeePolicy,
  type InternationalPayoutSetting,
  type RecipientFieldKey,
  type SavedRecipientAccount,
  type WithdrawalAgent,
  type WithdrawalCountry,
  type WithdrawalFeeRecord,
  type WithdrawalFeeSetting,
  type WithdrawalMethodCategory,
  type WithdrawalRecord,
  type WithdrawalStatus,
  type WithdrawalStatusHistoryEntry,
} from '../src/domain/withdrawalTypes.ts';
import { loadServerState, saveServerState, type ServerPersistState } from './store.ts';

interface WithdrawalRoutesDeps {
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
}

export function ensureWithdrawalState(st: ServerPersistState): void {
  if (!Array.isArray(st.withdrawalCountries) || st.withdrawalCountries.length === 0) {
    st.withdrawalCountries = createSeedWithdrawalCountries();
  }
  if (!Array.isArray(st.withdrawalMethods) || st.withdrawalMethods.length === 0) {
    st.withdrawalMethods = createSeedWithdrawalMethods();
  }
  if (!Array.isArray(st.withdrawalAgents)) {
    st.withdrawalAgents = [];
  }
  if (!Array.isArray(st.withdrawalFeeSettings)) {
    st.withdrawalFeeSettings = [];
  }
  if (!st.internationalPayoutSettings) {
    st.internationalPayoutSettings = createSeedInternationalSettings();
  } else {
    if (typeof st.internationalPayoutSettings.allowCustomerAgentSelection !== 'boolean') {
      st.internationalPayoutSettings.allowCustomerAgentSelection = true;
    }
    if (
      st.internationalPayoutSettings.defaultFeePolicy !== 'absorb_agent_fee' &&
      st.internationalPayoutSettings.defaultFeePolicy !== 'pass_through_agent_fee'
    ) {
      st.internationalPayoutSettings.defaultFeePolicy = 'absorb_agent_fee';
    }
  }
  if (!Array.isArray(st.exchangeRateRecords) || st.exchangeRateRecords.length === 0) {
    st.exchangeRateRecords = createSeedExchangeRates();
  }
  if (!Array.isArray(st.withdrawals)) {
    st.withdrawals = [];
  }
  if (!Array.isArray(st.withdrawalStatusHistory)) {
    st.withdrawalStatusHistory = [];
  }
  if (!Array.isArray(st.withdrawalFeeRecords)) {
    st.withdrawalFeeRecords = [];
  }
  if (!Array.isArray(st.agentPayoutRecords)) {
    st.agentPayoutRecords = [];
  }
  if (!Array.isArray(st.savedRecipientAccounts)) {
    st.savedRecipientAccounts = [];
  }
  if (!Array.isArray(st.agentAssignments)) {
    st.agentAssignments = [];
  }
}

function makeWithdrawalRef(): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `WPW-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function getUserWalletBalances(snap: Record<string, unknown>): { balance: number; lockedBalance: number; currency: string } {
  const wallet = (snap.wallet && typeof snap.wallet === 'object' ? snap.wallet : {}) as Record<string, unknown>;
  const balance = roundMoney(Number(wallet.balance ?? snap.balance ?? 0));
  const lockedBalance = roundMoney(Number(wallet.lockedBalance ?? 0));
  const currency = String(wallet.currency || snap.currency || 'TZS').toUpperCase();
  return { balance: Math.max(0, balance), lockedBalance: Math.max(0, lockedBalance), currency };
}

function setUserWalletBalances(snap: Record<string, unknown>, balance: number, lockedBalance: number): void {
  const b = Math.max(0, roundMoney(balance));
  const l = Math.max(0, roundMoney(lockedBalance));
  if (!snap.wallet || typeof snap.wallet !== 'object') {
    snap.wallet = { balance: b, bonusBalance: 0, lockedBalance: l, currency: String(snap.currency || 'TZS').toUpperCase() };
  } else {
    const w = snap.wallet as Record<string, unknown>;
    w.balance = b;
    w.lockedBalance = l;
  }
  snap.balance = b;
}

function pushStatement(
  snap: Record<string, unknown>,
  type: string,
  amount: number,
  balanceBefore: number,
  balanceAfter: number,
  reference: string,
  description: string
): void {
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

function pushNotification(snap: Record<string, unknown>, title: string, body: string): void {
  const list = Array.isArray(snap.notifications) ? (snap.notifications as Array<Record<string, unknown>>) : [];
  list.unshift({
    id: `nt-${crypto.randomBytes(5).toString('hex')}`,
    title,
    body,
    read: false,
    createdAt: new Date().toISOString(),
  });
  if (list.length > 100) list.length = 100;
  snap.notifications = list;
}

function getUserDailyWithdrawn(st: ServerPersistState, userId: string, methodId: string): number {
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  return roundMoney(
    (st.withdrawals || [])
      .filter(
        (w) =>
          w.userId === userId &&
          w.methodId === methodId &&
          !['rejected', 'cancelled', 'failed'].includes(w.status) &&
          Date.parse(w.createdAt) >= dayAgo
      )
      .reduce((sum, w) => sum + w.originalAmount, 0)
  );
}

function appendStatusHistory(
  st: ServerPersistState,
  withdrawalId: string,
  fromStatus: WithdrawalStatus | null,
  toStatus: WithdrawalStatus,
  actorPhone: string,
  actorRole: string,
  note: string,
  evidenceRef?: string | null
): WithdrawalStatusHistoryEntry {
  const entry: WithdrawalStatusHistoryEntry = {
    id: `wsh-${crypto.randomBytes(5).toString('hex')}`,
    withdrawalId,
    fromStatus,
    toStatus,
    actorPhone,
    actorRole,
    note: note.trim().slice(0, 300),
    evidenceRef: evidenceRef ? evidenceRef.trim().slice(0, 160) : null,
    createdAt: new Date().toISOString(),
  };
  if (!st.withdrawalStatusHistory) st.withdrawalStatusHistory = [];
  st.withdrawalStatusHistory.push(entry);
  if (st.withdrawalStatusHistory.length > 4000) {
    st.withdrawalStatusHistory = st.withdrawalStatusHistory.slice(-4000);
  }
  return entry;
}

function eligibleMethodsForCountry(st: ServerPersistState, country: WithdrawalCountry): CountryPaymentMethod[] {
  const intlEnabled = Boolean(st.internationalPayoutSettings?.enabled && country.internationalEnabled);
  return (st.withdrawalMethods || []).filter((m) => {
    if (!m.active) return false;
    if (!m.isInternational) return m.countryCode === country.code;
    if (!intlEnabled) return false;
    // International methods scoped to the country OR shared cross-border templates
    return m.countryCode === country.code || m.countryCode === 'TZ' || m.countryCode === 'GB';
  });
}

function isStaffAdminOrFinance(roles: string[]): boolean {
  return roles.includes('super_admin') || roles.includes('admin') || roles.includes('finance');
}

function findScopedAgent(st: ServerPersistState, auth: { uid: string; phone: string }): WithdrawalAgent | null {
  return (
    (st.withdrawalAgents || []).find(
      (a) => a.active && ((a.userId && a.userId === auth.uid) || (a.phone && a.phone === auth.phone))
    ) || null
  );
}

export function transitionWithdrawalRecord(input: {
  st: ServerPersistState;
  withdrawalId: string;
  toStatus: WithdrawalStatus;
  actorPhone: string;
  actorRole: string;
  note?: string;
  payoutReference?: string;
  payoutEvidence?: string;
  rejectionReason?: string;
  releaseOnFailure?: boolean;
  bumpUserServerVersion?: (snap: Record<string, unknown>) => void;
}): { ok: true; withdrawal: WithdrawalRecord; releasedFunds: boolean } | { ok: false; status: number; error: string } {
  const { st, withdrawalId, toStatus, actorPhone, actorRole } = input;
  ensureWithdrawalState(st);

  const wd = st.withdrawals!.find((w) => w.id === withdrawalId);
  if (!wd) return { ok: false, status: 404, error: 'Withdrawal record not found.' };

  if (!canTransitionWithdrawal(wd.status, toStatus)) {
    return {
      ok: false,
      status: 409,
      error: `Invalid transition from '${wd.status}' to '${toStatus}'. Allowed: ${
        ALLOWED_WITHDRAWAL_TRANSITIONS[wd.status].join(', ') || 'none (terminal state)'
      }.`,
    };
  }

  if (toStatus === 'paid') {
    if (wd.fundsPaidOut) {
      return { ok: false, status: 409, error: 'Withdrawal has already been paid out.' };
    }
    const ref = String(input.payoutReference || '').trim();
    const evidence = String(input.payoutEvidence || '').trim();
    if (!ref && !evidence) {
      return { ok: false, status: 400, error: 'Payout reference or evidence is required to mark Paid.' };
    }
    wd.payoutReference = ref || null;
    wd.payoutEvidence = evidence || null;
  }

  if (toStatus === 'rejected' && !String(input.rejectionReason || input.note || '').trim()) {
    return { ok: false, status: 400, error: 'A rejection reason is required.' };
  }

  const prevStatus = wd.status;
  const nowIso = new Date().toISOString();
  const snap = st.userSnapshots[wd.userId];
  let releasedFunds = false;

  // Release reserved funds EXACTLY ONCE when rejected, cancelled, or failed with releaseOnFailure
  const shouldRelease =
    (toStatus === 'rejected' || toStatus === 'cancelled' || (toStatus === 'failed' && input.releaseOnFailure !== false)) &&
    wd.fundsReserved &&
    !wd.fundsReleased &&
    !wd.fundsPaidOut;

  if (shouldRelease && snap) {
    const { balance, lockedBalance } = getUserWalletBalances(snap);
    const releaseAmt = Math.min(wd.totalDebitedOriginal, lockedBalance);
    const newBal = roundMoney(balance + wd.totalDebitedOriginal);
    const newLocked = roundMoney(Math.max(0, lockedBalance - releaseAmt));
    setUserWalletBalances(snap, newBal, newLocked);
    pushStatement(
      snap,
      'withdrawal_refund',
      wd.totalDebitedOriginal,
      balance,
      newBal,
      wd.id,
      `Withdrawal ${toStatus}: reserved funds released (${wd.methodName})`
    );
    pushNotification(
      snap,
      `Withdrawal ${toStatus.charAt(0).toUpperCase() + toStatus.slice(1)}`,
      `${wd.originalCurrency} ${wd.totalDebitedOriginal.toLocaleString()} has been returned to your wallet balance.${
        input.rejectionReason ? ` Reason: ${input.rejectionReason}` : ''
      }`
    );
    input.bumpUserServerVersion?.(snap);
    wd.fundsReleased = true;
    wd.fundsReserved = false;
    releasedFunds = true;
  } else if (toStatus === 'paid' && !wd.fundsPaidOut && snap) {
    const { balance, lockedBalance } = getUserWalletBalances(snap);
    const newLocked = roundMoney(Math.max(0, lockedBalance - wd.totalDebitedOriginal));
    setUserWalletBalances(snap, balance, newLocked);
    pushStatement(
      snap,
      'withdrawal_paid',
      -wd.totalDebitedOriginal,
      balance,
      balance,
      wd.payoutReference || wd.id,
      `Withdrawal paid: ${wd.receivingCurrency} ${wd.netAmountReceived.toLocaleString()} via ${wd.methodName}`
    );
    pushNotification(
      snap,
      'Withdrawal Paid',
      `Your withdrawal of ${wd.receivingCurrency} ${wd.netAmountReceived.toLocaleString()} via ${wd.methodName} has been sent. Ref: ${
        wd.payoutReference || wd.id
      }.`
    );
    input.bumpUserServerVersion?.(snap);
    wd.fundsPaidOut = true;
    wd.fundsReserved = false;
    wd.paidAt = nowIso;

    // Increment assigned agent's daily paid out counter and record immutable AgentPayoutRecord
    if (wd.assignedAgentId) {
      const ag = (st.withdrawalAgents || []).find((a) => a.id === wd.assignedAgentId);
      const feeEarned = roundMoney(wd.agentFeeOriginal ?? 0);
      if (ag) {
        ag.dailyPaidOut = roundMoney((ag.dailyPaidOut || 0) + wd.originalAmount);
        ag.totalAgentFeesEarned = roundMoney((ag.totalAgentFeesEarned || 0) + feeEarned);
        ag.totalTransactions = (ag.totalTransactions || 0) + 1;
        ag.updatedAt = nowIso;
      }
      if (!st.agentPayoutRecords!.some((p) => p.withdrawalId === wd.id)) {
        const payoutRec: AgentPayoutRecord = {
          id: `apr-${crypto.randomBytes(5).toString('hex')}`,
          withdrawalId: wd.id,
          agentId: wd.assignedAgentId,
          agentName: wd.assignedAgentName || ag?.name || 'Agent',
          countryCode: wd.countryCode,
          methodId: wd.methodId,
          currency: wd.originalCurrency,
          grossAmount: wd.originalAmount,
          agentFeeEarned: feeEarned,
          receivingCurrency: wd.receivingCurrency,
          netSentReceiving: wd.netAmountReceived,
          payoutReference: wd.payoutReference || wd.id,
          confirmedBy: actorPhone,
          createdAt: nowIso,
        };
        st.agentPayoutRecords!.unshift(payoutRec);
      }
    }
  } else if (snap && (toStatus === 'approved' || toStatus === 'processing')) {
    pushNotification(
      snap,
      `Withdrawal ${toStatus === 'approved' ? 'Approved' : 'Processing'}`,
      `Your withdrawal ${wd.withdrawalRef || wd.id} (${wd.receivingCurrency} ${wd.netAmountReceived.toLocaleString()}) is now ${toStatus}.`
    );
    input.bumpUserServerVersion?.(snap);
  }

  wd.status = toStatus;
  wd.updatedAt = nowIso;
  if (input.rejectionReason) wd.rejectionReason = input.rejectionReason.trim().slice(0, 300);

  appendStatusHistory(
    st,
    wd.id,
    prevStatus,
    toStatus,
    actorPhone,
    actorRole,
    input.note || input.rejectionReason || `Status changed to ${toStatus}`,
    wd.payoutReference
  );

  return { ok: true, withdrawal: wd, releasedFunds };
}

export function releaseFailedWithdrawalFunds(input: {
  st: ServerPersistState;
  withdrawalId: string;
  actorPhone: string;
  actorRole: string;
  note?: string;
  bumpUserServerVersion?: (snap: Record<string, unknown>) => void;
}): { ok: true; withdrawal: WithdrawalRecord; releasedFunds: true } | { ok: false; status: number; error: string } {
  const { st, withdrawalId, actorPhone, actorRole } = input;
  ensureWithdrawalState(st);
  const wd = st.withdrawals!.find((w) => w.id === withdrawalId);
  if (!wd) return { ok: false, status: 404, error: 'Withdrawal record not found.' };
  if (wd.status !== 'failed') {
    return { ok: false, status: 409, error: 'Only failed withdrawals can use failed-payout recovery.' };
  }
  if (wd.fundsPaidOut) {
    return { ok: false, status: 409, error: 'Withdrawal was already paid out and cannot be refunded.' };
  }
  if (wd.fundsReleased || !wd.fundsReserved) {
    return { ok: false, status: 409, error: 'Reserved funds for this failed withdrawal were already released.' };
  }
  const snap = st.userSnapshots[wd.userId];
  if (!snap) {
    return { ok: false, status: 404, error: 'Customer wallet not found.' };
  }
  const { balance, lockedBalance } = getUserWalletBalances(snap);
  const releaseAmt = Math.min(wd.totalDebitedOriginal, lockedBalance);
  const newBal = roundMoney(balance + wd.totalDebitedOriginal);
  const newLocked = roundMoney(Math.max(0, lockedBalance - releaseAmt));
  setUserWalletBalances(snap, newBal, newLocked);
  wd.fundsReleased = true;
  wd.fundsReserved = false;
  wd.updatedAt = new Date().toISOString();

  pushStatement(
    snap,
    'withdrawal_refund',
    wd.totalDebitedOriginal,
    balance,
    newBal,
    wd.id,
    `Failed payout recovered: reserved funds released (${wd.methodName})`
  );
  pushNotification(
    snap,
    'Failed Withdrawal Refunded',
    `${wd.originalCurrency} ${wd.totalDebitedOriginal.toLocaleString()} from failed payout ${wd.withdrawalRef || wd.id} has been returned to your wallet.`
  );
  input.bumpUserServerVersion?.(snap);
  appendStatusHistory(
    st,
    wd.id,
    'failed',
    'failed',
    actorPhone,
    actorRole,
    input.note || 'Failed payout recovered: reserved funds released back to wallet.'
  );
  return { ok: true, withdrawal: wd, releasedFunds: true };
}

export function registerWithdrawalRoutes(app: Express, deps: WithdrawalRoutesDeps): void {
  // Public: list enabled countries, eligible methods (incl. international), and active FX summary
  app.get('/api/withdrawals/countries', (_req, res) => {
    const st = loadServerState();
    ensureWithdrawalState(st);
    const countries = (st.withdrawalCountries || []).filter((c) => c.enabled && !c.legalRestricted);
    const agents = (st.withdrawalAgents || []).filter((a) => a.active);
    const allowAgentSelect = Boolean(st.internationalPayoutSettings?.allowCustomerAgentSelection ?? true);
    const payload = countries.map((country) => {
      const methods = eligibleMethodsForCountry(st, country).map((m) => ({
        ...m,
        // NEVER expose private agent phone, email, accountNumber, userId, or capacity info publicly
        availableAgents: allowAgentSelect
          ? agents
              .filter((a) => isAgentAuthorizedFor(a, country.code, m.id))
              .map((a) => ({ id: a.id, name: a.name, network: a.network || m.name }))
          : [],
      }));
      return {
        ...country,
        methods,
      };
    });
    res.json({
      ok: true,
      countries: payload,
      internationalEnabled: Boolean(st.internationalPayoutSettings?.enabled),
      allowCustomerAgentSelection: allowAgentSelect,
      defaultFeePolicy: st.internationalPayoutSettings?.defaultFeePolicy || 'absorb_agent_fee',
      fxSource: st.internationalPayoutSettings?.fxSource || 'admin_config',
      defaultConversionFeePct: st.internationalPayoutSettings?.defaultConversionFeePct ?? 1.5,
    });
  });

  // Server-authoritative withdrawal fee & FX quote (never trusts client amounts/rates/fees)
  app.post('/api/withdrawals/quote', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    ensureWithdrawalState(st);
    const snap = st.userSnapshots[auth.uid];
    if (!snap) {
      res.status(404).json({ ok: false, error: 'Account not found' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const countryCode = String(body.countryCode || '').toUpperCase().trim();
    const methodId = String(body.methodId || '').trim();
    const amount = Number(body.amount || 0);
    const preferredAgentId = body.agentId ? String(body.agentId).trim() : '';

    const country = (st.withdrawalCountries || []).find((c) => c.code === countryCode);
    if (!country) {
      res.status(404).json({ ok: false, error: 'Selected country is not supported.' });
      return;
    }
    const method = (st.withdrawalMethods || []).find((m) => m.id === methodId);
    if (!method) {
      res.status(404).json({ ok: false, error: 'Selected payment method is not supported.' });
      return;
    }
    if (!method.isInternational && method.countryCode !== country.code) {
      res.status(400).json({ ok: false, error: 'Payment method does not belong to selected country.' });
      return;
    }

    let agent: WithdrawalAgent | null = null;
    if (preferredAgentId) {
      const candidate = (st.withdrawalAgents || []).find((a) => a.id === preferredAgentId);
      if (!candidate || !isAgentAuthorizedFor(candidate, country.code, method.id)) {
        res.status(400).json({ ok: false, error: 'Selected agent is not authorized for this country and method.' });
        return;
      }
      agent = candidate;
    }

    const { balance, currency } = getUserWalletBalances(snap);
    const result = computeWithdrawalQuote({
      country,
      method,
      originalCurrency: currency,
      originalAmount: amount,
      rates: st.exchangeRateRecords || [],
      intlSettings: st.internationalPayoutSettings!,
      agent,
    });
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }

    const dailyUsed = getUserDailyWithdrawn(st, auth.uid, method.id);
    const dailyRemaining = method.dailyLimit > 0 ? Math.max(0, roundMoney(method.dailyLimit - dailyUsed)) : null;

    res.json({
      ok: true,
      quote: result.quote,
      walletBalance: balance,
      dailyUsed,
      dailyRemaining,
      sufficientBalance: balance >= result.quote.totalDebitedOriginal,
    });
  });

  // Customer: submit withdrawal request (starts PENDING, atomically reserves funds, idempotent)
  app.post('/api/withdrawals/submit', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    ensureWithdrawalState(st);
    const snap = st.userSnapshots[auth.uid];
    if (!snap || snap.suspended === true) {
      res.status(403).json({ ok: false, error: 'Account is unavailable for withdrawals.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const idempotencyKey = String(body.idempotencyKey || req.header('Idempotency-Key') || '').trim();
    if (idempotencyKey.length < 6 || idempotencyKey.length > 128) {
      res.status(400).json({ ok: false, error: 'A valid idempotencyKey is required to prevent duplicate withdrawals.' });
      return;
    }

    // Return existing withdrawal if idempotency key already submitted
    const existing = (st.withdrawals || []).find((w) => w.idempotencyKey === idempotencyKey && w.userId === auth.uid);
    if (existing) {
      res.json({ ok: true, idempotentReplay: true, withdrawal: existing });
      return;
    }

    const countryCode = String(body.countryCode || '').toUpperCase().trim();
    const methodId = String(body.methodId || '').trim();
    const amount = Number(body.amount || 0);
    const preferredAgentId = body.agentId ? String(body.agentId).trim() : '';
    const recipientRaw = (body.recipientDetails && typeof body.recipientDetails === 'object'
      ? body.recipientDetails
      : {}) as Record<string, unknown>;

    const country = (st.withdrawalCountries || []).find((c) => c.code === countryCode);
    if (!country || !country.enabled || country.legalRestricted) {
      res.status(400).json({
        ok: false,
        error: country?.restrictionNote || 'Withdrawals are not available for the selected country.',
      });
      return;
    }
    const method = (st.withdrawalMethods || []).find((m) => m.id === methodId);
    if (!method || !method.active) {
      res.status(400).json({ ok: false, error: 'Selected withdrawal method is not active.' });
      return;
    }
    if (!method.isInternational && method.countryCode !== country.code) {
      res.status(400).json({ ok: false, error: 'Selected method does not match the selected country.' });
      return;
    }

    const recipientCheck = validateRecipientDetails(method, recipientRaw);
    if (!recipientCheck.ok) {
      res.status(400).json({ ok: false, error: recipientCheck.error });
      return;
    }

    let agent: WithdrawalAgent | null = null;
    if (preferredAgentId) {
      const candidate = (st.withdrawalAgents || []).find((a) => a.id === preferredAgentId);
      if (!candidate || !isAgentAuthorizedFor(candidate, country.code, method.id)) {
        res.status(400).json({ ok: false, error: 'Selected agent is not authorized for this country and method.' });
        return;
      }
      agent = candidate;
    } else {
      // Auto-assign first active eligible agent if available
      agent = (st.withdrawalAgents || []).find((a) => isAgentAuthorizedFor(a, country.code, method.id)) || null;
    }

    const { balance, lockedBalance, currency } = getUserWalletBalances(snap);
    const quoteRes = computeWithdrawalQuote({
      country,
      method,
      originalCurrency: currency,
      originalAmount: amount,
      rates: st.exchangeRateRecords || [],
      intlSettings: st.internationalPayoutSettings!,
      agent,
    });
    if (!quoteRes.ok) {
      res.status(400).json({ ok: false, error: quoteRes.error });
      return;
    }
    const q = quoteRes.quote;

    if (method.dailyLimit > 0) {
      const used = getUserDailyWithdrawn(st, auth.uid, method.id);
      if (used + q.totalDebitedOriginal > method.dailyLimit) {
        res.status(400).json({
          ok: false,
          error: `Daily limit exceeded for ${method.name}. Remaining: ${currency} ${roundMoney(
            Math.max(0, method.dailyLimit - used)
          ).toLocaleString()}.`,
        });
        return;
      }
    }

    if (balance < q.totalDebitedOriginal) {
      res.status(400).json({ ok: false, error: 'Insufficient available wallet balance.' });
      return;
    }

    // Reserve funds atomically inside server state
    const newBal = roundMoney(balance - q.totalDebitedOriginal);
    const newLocked = roundMoney(lockedBalance + q.totalDebitedOriginal);
    setUserWalletBalances(snap, newBal, newLocked);

    const nowIso = new Date().toISOString();
    const wdId = `wd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const withdrawalRef = makeWithdrawalRef();
    const customerName = String(snap.name || snap.fullName || snap.displayName || recipientCheck.clean.accountName || auth.phone || 'Customer')
      .trim()
      .slice(0, 140);

    const record: WithdrawalRecord = {
      id: wdId,
      withdrawalRef,
      idempotencyKey,
      userId: auth.uid,
      customerName,
      userPhone: String(snap.phone || auth.phone || ''),
      countryCode: country.code,
      countryName: country.name,
      countryFlag: country.flag,
      methodId: method.id,
      methodName: method.name,
      providerName: method.providerName,
      isInternational: method.isInternational,
      status: 'pending',
      originalCurrency: q.originalCurrency,
      originalAmount: q.originalAmount,
      receivingCurrency: q.receivingCurrency,
      exchangeRateRecordId: q.exchangeRateRecordId,
      exchangeRateUsed: q.exchangeRateUsed,
      exchangeRateSource: q.exchangeRateSource,
      conversionFeePct: q.conversionFeePct,
      conversionFeeReceiving: q.conversionFeeReceiving,
      percentageFeePct: q.percentageFeePct,
      fixedFeeOriginal: q.fixedFeeOriginal,
      withdrawalFeeOriginal: q.withdrawalFeeOriginal,
      feePolicy: q.feePolicy,
      agentFeePercentagePct: q.agentFeePercentagePct,
      agentFixedFeeOriginal: q.agentFixedFeeOriginal,
      agentFeeOriginal: q.agentFeeOriginal,
      agentFeeChargedToCustomer: q.agentFeeChargedToCustomer,
      totalDebitedOriginal: q.totalDebitedOriginal,
      netAmountReceived: q.netAmountReceived,
      processingEta: q.processingEta,
      recipientDetails: recipientCheck.clean,
      assignedAgentId: agent?.id || null,
      assignedAgentName: agent?.name || null,
      fundsReserved: true,
      fundsReleased: false,
      fundsPaidOut: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    st.withdrawals!.unshift(record);
    if (st.withdrawals!.length > 2000) st.withdrawals!.length = 2000;

    // Immutable per-withdrawal fee record (historical fees never change)
    const feeRec: WithdrawalFeeRecord = {
      id: `wfr-${crypto.randomBytes(5).toString('hex')}`,
      withdrawalId: wdId,
      countryCode: country.code,
      methodId: method.id,
      agentId: agent?.id || null,
      currency: q.originalCurrency,
      requestedAmount: q.originalAmount,
      feePolicy: q.feePolicy,
      customerFeePct: q.percentageFeePct,
      customerFixedFee: q.fixedFeeOriginal,
      customerFeeTotal: q.withdrawalFeeOriginal,
      agentFeePct: q.agentFeePercentagePct,
      agentFixedFee: q.agentFixedFeeOriginal,
      agentFeeTotal: q.agentFeeOriginal,
      agentFeeChargedToCustomer: q.agentFeeChargedToCustomer,
      conversionFeePct: q.conversionFeePct,
      conversionFeeReceiving: q.conversionFeeReceiving,
      receivingCurrency: q.receivingCurrency,
      totalFeesChargedOriginal: q.totalFeesChargedOriginal,
      netPayoutReceiving: q.netAmountReceived,
      createdAt: nowIso,
    };
    st.withdrawalFeeRecords!.unshift(feeRec);

    if (agent) {
      const assignment: AgentAssignment = {
        id: `aa-${crypto.randomBytes(4).toString('hex')}`,
        withdrawalId: wdId,
        agentId: agent.id,
        countryCode: country.code,
        methodId: method.id,
        assignedBy: preferredAgentId ? 'customer' : 'auto',
        active: true,
        createdAt: nowIso,
      };
      st.agentAssignments!.unshift(assignment);
    }

    appendStatusHistory(
      st,
      wdId,
      null,
      'pending',
      auth.phone,
      'player',
      `Submitted ${withdrawalRef} via ${method.name} (${country.code}). Funds reserved. Pending admin review.`
    );
    pushStatement(
      snap,
      'withdrawal_reserve',
      -q.totalDebitedOriginal,
      balance,
      newBal,
      withdrawalRef,
      `Withdrawal reserved (${country.name} · ${method.name}) — Pending Admin Review`
    );
    pushNotification(
      snap,
      'Withdrawal Pending Admin Review',
      `Request ${withdrawalRef} for ${q.receivingCurrency} ${q.netAmountReceived.toLocaleString()} via ${method.name} has been received and is pending admin review.`
    );
    deps.bumpUserServerVersion(snap);
    saveServerState();

    res.status(201).json({
      ok: true,
      withdrawal: record,
      feeRecord: feeRec,
      wallet: { balance: newBal, lockedBalance: newLocked, currency },
    });
  });

  // Customer: saved recipient accounts (strictly scoped to auth.uid)
  app.get('/api/withdrawals/saved-accounts', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    ensureWithdrawalState(st);
    const items = (st.savedRecipientAccounts || []).filter((a) => a.userId === auth.uid);
    res.json({ ok: true, accounts: items });
  });

  app.post('/api/withdrawals/saved-accounts', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    ensureWithdrawalState(st);
    const b = (req.body || {}) as Record<string, unknown>;
    const label = String(b.label || '').replace(/[<>]/g, '').trim().slice(0, 80);
    const countryCode = String(b.countryCode || '').toUpperCase().trim();
    const methodId = String(b.methodId || '').trim();
    const method = (st.withdrawalMethods || []).find((m) => m.id === methodId);
    if (!method || label.length < 2) {
      res.status(400).json({ ok: false, error: 'Valid label and payment method are required.' });
      return;
    }
    const check = validateRecipientDetails(
      method,
      (b.recipientDetails && typeof b.recipientDetails === 'object' ? b.recipientDetails : {}) as Record<string, unknown>
    );
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    const existingMine = (st.savedRecipientAccounts || []).filter((a) => a.userId === auth.uid);
    if (existingMine.length >= 20) {
      res.status(400).json({ ok: false, error: 'Maximum of 20 saved recipient accounts reached.' });
      return;
    }
    const acc: SavedRecipientAccount = {
      id: `sra-${crypto.randomBytes(5).toString('hex')}`,
      userId: auth.uid,
      label,
      countryCode,
      methodId,
      recipientDetails: check.clean,
      createdAt: new Date().toISOString(),
    };
    st.savedRecipientAccounts!.unshift(acc);
    saveServerState();
    res.status(201).json({ ok: true, account: acc });
  });

  app.delete('/api/withdrawals/saved-accounts/:id', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    ensureWithdrawalState(st);
    const idx = (st.savedRecipientAccounts || []).findIndex(
      (a) => a.id === req.params.id && a.userId === auth.uid
    );
    if (idx < 0) {
      res.status(404).json({ ok: false, error: 'Saved account not found.' });
      return;
    }
    st.savedRecipientAccounts!.splice(idx, 1);
    saveServerState();
    res.json({ ok: true });
  });

  // Customer: list own withdrawal history with status timelines
  app.get('/api/withdrawals/my', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    ensureWithdrawalState(st);
    const items = (st.withdrawals || [])
      .filter((w) => w.userId === auth.uid)
      .slice(0, 100)
      .map((w) => ({
        ...w,
        history: (st.withdrawalStatusHistory || []).filter((h) => h.withdrawalId === w.id),
      }));
    res.json({ ok: true, withdrawals: items });
  });

  // Admin / Finance: full config overview
  app.get('/api/admin/withdrawals/config', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    res.json({
      ok: true,
      countries: ctx.st.withdrawalCountries,
      methods: ctx.st.withdrawalMethods,
      agents: ctx.st.withdrawalAgents,
      feeSettings: ctx.st.withdrawalFeeSettings,
      internationalSettings: ctx.st.internationalPayoutSettings,
      exchangeRates: (ctx.st.exchangeRateRecords || []).slice(0, 150),
    });
  });

  // Admin: add or update country
  app.post('/api/admin/withdrawals/countries', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const b = (req.body || {}) as Record<string, unknown>;
    const code = String(b.code || '').toUpperCase().trim().slice(0, 8);
    const name = String(b.name || '').trim().slice(0, 100);
    const currency = String(b.currency || '').toUpperCase().trim().slice(0, 8);
    const flag = String(b.flag || '🏳️').trim().slice(0, 16);
    if (!/^[A-Z]{2,8}$/.test(code) || name.length < 2 || !/^[A-Z]{3,8}$/.test(currency)) {
      res.status(400).json({ ok: false, error: 'Valid ISO code, country name, and currency are required.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const idx = ctx.st.withdrawalCountries!.findIndex((c) => c.code === code);
    const entry: WithdrawalCountry = {
      code,
      name,
      flag,
      currency,
      enabled: Boolean(b.enabled),
      internationalEnabled: Boolean(b.internationalEnabled),
      legalRestricted: Boolean(b.legalRestricted),
      restrictionNote: b.restrictionNote ? String(b.restrictionNote).trim().slice(0, 240) : undefined,
      defaultProcessingEta: String(b.defaultProcessingEta || '15–60 min').trim().slice(0, 80),
      updatedAt: nowIso,
    };
    if (idx >= 0) ctx.st.withdrawalCountries![idx] = entry;
    else ctx.st.withdrawalCountries!.push(entry);
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'WITHDRAWAL_COUNTRY_SAVE', code, `${name} (${currency}) enabled=${entry.enabled} intl=${entry.internationalEnabled}`);
    saveServerState();
    res.json({ ok: true, country: entry });
  });

  app.put('/api/admin/withdrawals/countries/:code', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const code = String(req.params.code || '').toUpperCase();
    const country = ctx.st.withdrawalCountries!.find((c) => c.code === code);
    if (!country) {
      res.status(404).json({ ok: false, error: 'Country not found.' });
      return;
    }
    const b = (req.body || {}) as Record<string, unknown>;
    if (typeof b.name === 'string' && b.name.trim()) country.name = b.name.trim().slice(0, 100);
    if (typeof b.flag === 'string' && b.flag.trim()) country.flag = b.flag.trim().slice(0, 16);
    if (typeof b.currency === 'string' && /^[A-Z]{3,8}$/.test(b.currency.toUpperCase())) country.currency = b.currency.toUpperCase();
    if (typeof b.enabled === 'boolean') country.enabled = b.enabled;
    if (typeof b.internationalEnabled === 'boolean') country.internationalEnabled = b.internationalEnabled;
    if (typeof b.legalRestricted === 'boolean') country.legalRestricted = b.legalRestricted;
    if (typeof b.restrictionNote === 'string') country.restrictionNote = b.restrictionNote.trim().slice(0, 240);
    if (typeof b.defaultProcessingEta === 'string' && b.defaultProcessingEta.trim()) country.defaultProcessingEta = b.defaultProcessingEta.trim().slice(0, 80);
    country.updatedAt = new Date().toISOString();
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'WITHDRAWAL_COUNTRY_UPDATE', code, `enabled=${country.enabled} intl=${country.internationalEnabled} restricted=${country.legalRestricted}`);
    saveServerState();
    res.json({ ok: true, country });
  });

  // Admin: add or update payment method
  app.post('/api/admin/withdrawals/methods', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const b = (req.body || {}) as Record<string, unknown>;
    const countryCode = String(b.countryCode || '').toUpperCase().trim();
    const name = String(b.name || '').trim().slice(0, 120);
    const providerName = String(b.providerName || name).trim().slice(0, 120);
    const receivingCurrency = String(b.receivingCurrency || 'USD').toUpperCase().trim();
    if (!countryCode || name.length < 2) {
      res.status(400).json({ ok: false, error: 'Country code and method name are required.' });
      return;
    }
    const id = b.id ? String(b.id).trim() : `wd-${countryCode.toLowerCase()}-${crypto.randomBytes(3).toString('hex')}`;
    const code = String(b.code || name.toLowerCase().replace(/[^a-z0-9]+/g, '_')).slice(0, 48);
    const category = (['mobile_money', 'bank_transfer', 'international_bank', 'international_wallet', 'local_provider'].includes(String(b.category))
      ? String(b.category)
      : 'mobile_money') as WithdrawalMethodCategory;
    const minAmount = Math.max(0, roundMoney(Number(b.minAmount ?? 100)));
    const maxAmount = Math.max(minAmount, roundMoney(Number(b.maxAmount ?? 1_000_000)));
    const method: CountryPaymentMethod = {
      id,
      countryCode,
      code,
      name,
      providerName,
      category,
      isInternational: Boolean(b.isInternational || category.startsWith('international_')),
      receivingCurrency,
      active: Boolean(b.active),
      providerVerified: Boolean(b.providerVerified),
      percentageFee: Math.max(0, Math.min(25, Number(b.percentageFee ?? 0))),
      fixedFee: Math.max(0, roundMoney(Number(b.fixedFee ?? 0))),
      minAmount,
      maxAmount,
      dailyLimit: Math.max(0, roundMoney(Number(b.dailyLimit ?? 0))),
      processingEta: String(b.processingEta || '15–60 min').trim().slice(0, 80),
      instructions: String(b.instructions || '').trim().slice(0, 500),
      requiredFields: Array.isArray(b.requiredFields) && b.requiredFields.length > 0
        ? (b.requiredFields as RecipientFieldKey[])
        : category === 'mobile_money'
          ? ['accountName', 'phone']
          : category === 'international_wallet'
            ? ['accountName', 'walletEmail']
            : category === 'international_bank'
              ? ['accountName', 'bankName', 'iban', 'swiftBic', 'bankCountry']
              : ['bankName', 'accountName', 'accountNumber'],
      updatedAt: new Date().toISOString(),
    };
    const idx = ctx.st.withdrawalMethods!.findIndex((m) => m.id === id);
    if (idx >= 0) ctx.st.withdrawalMethods![idx] = method;
    else ctx.st.withdrawalMethods!.push(method);
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'WITHDRAWAL_METHOD_SAVE', id, `${countryCode} ${name} active=${method.active} fee=${method.percentageFee}%+${method.fixedFee}`);
    saveServerState();
    res.json({ ok: true, method });
  });

  app.put('/api/admin/withdrawals/methods/:id', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const method = ctx.st.withdrawalMethods!.find((m) => m.id === req.params.id);
    if (!method) {
      res.status(404).json({ ok: false, error: 'Payment method not found.' });
      return;
    }
    const b = (req.body || {}) as Record<string, unknown>;
    if (typeof b.active === 'boolean') method.active = b.active;
    if (typeof b.providerVerified === 'boolean') method.providerVerified = b.providerVerified;
    if (typeof b.percentageFee === 'number') method.percentageFee = Math.max(0, Math.min(25, b.percentageFee));
    if (typeof b.fixedFee === 'number') method.fixedFee = Math.max(0, roundMoney(b.fixedFee));
    if (typeof b.minAmount === 'number') method.minAmount = Math.max(0, roundMoney(b.minAmount));
    if (typeof b.maxAmount === 'number') method.maxAmount = Math.max(method.minAmount, roundMoney(b.maxAmount));
    if (typeof b.dailyLimit === 'number') method.dailyLimit = Math.max(0, roundMoney(b.dailyLimit));
    if (typeof b.processingEta === 'string' && b.processingEta.trim()) method.processingEta = b.processingEta.trim().slice(0, 80);
    if (typeof b.instructions === 'string') method.instructions = b.instructions.trim().slice(0, 500);
    method.updatedAt = new Date().toISOString();
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'WITHDRAWAL_METHOD_UPDATE', method.id, `active=${method.active} fee=${method.percentageFee}%+${method.fixedFee}`);
    saveServerState();
    res.json({ ok: true, method });
  });

  // Admin: add or update withdrawal agent with country & method authorization scopes
  app.post('/api/admin/withdrawals/agents', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const b = (req.body || {}) as Record<string, unknown>;
    const name = String(b.name || '').trim().slice(0, 120);
    const phone = String(b.phone || '').trim().slice(0, 40);
    if (name.length < 2) {
      res.status(400).json({ ok: false, error: 'Agent name is required.' });
      return;
    }
    const id = b.id ? String(b.id).trim() : `wag-${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const existing = ctx.st.withdrawalAgents!.find((a) => a.id === id);
    const agent: WithdrawalAgent = {
      id,
      name,
      userId: b.userId ? String(b.userId).trim() : existing?.userId,
      country: b.country ? String(b.country).toUpperCase().trim().slice(0, 8) : existing?.country || 'TZ',
      network: b.network ? String(b.network).trim().slice(0, 80) : existing?.network || '',
      phone,
      accountNumber: typeof b.accountNumber === 'string' ? b.accountNumber.trim().slice(0, 160) : existing?.accountNumber || '',
      email: b.email ? String(b.email).trim().slice(0, 160) : existing?.email,
      authorizedCountries: Array.isArray(b.authorizedCountries)
        ? b.authorizedCountries.map((c) => String(c).toUpperCase().trim()).filter(Boolean)
        : existing?.authorizedCountries || [],
      authorizedMethodIds: Array.isArray(b.authorizedMethodIds)
        ? b.authorizedMethodIds.map((m) => String(m).trim()).filter(Boolean)
        : existing?.authorizedMethodIds || [],
      agentFeePercentage: Math.max(0, Math.min(25, Number(b.agentFeePercentage ?? existing?.agentFeePercentage ?? 0))),
      agentFixedFee: Math.max(0, roundMoney(Number(b.agentFixedFee ?? existing?.agentFixedFee ?? 0))),
      percentageFeeOverride: typeof b.percentageFeeOverride === 'number' ? Math.max(0, Math.min(25, b.percentageFeeOverride)) : null,
      fixedFeeOverride: typeof b.fixedFeeOverride === 'number' ? Math.max(0, roundMoney(b.fixedFeeOverride)) : null,
      minTxAmount: Math.max(0, roundMoney(Number(b.minTxAmount ?? existing?.minTxAmount ?? 0))),
      maxTxAmount: Math.max(0, roundMoney(Number(b.maxTxAmount ?? existing?.maxTxAmount ?? 0))),
      dailyPayoutLimit: Math.max(0, roundMoney(Number(b.dailyPayoutLimit ?? existing?.dailyPayoutLimit ?? 0))),
      dailyPaidOut: existing?.dailyPaidOut || 0,
      totalAgentFeesEarned: existing?.totalAgentFeesEarned || 0,
      totalTransactions: existing?.totalTransactions || 0,
      active: b.active !== undefined ? Boolean(b.active) : true,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    const idx = ctx.st.withdrawalAgents!.findIndex((a) => a.id === id);
    if (idx >= 0) ctx.st.withdrawalAgents![idx] = agent;
    else ctx.st.withdrawalAgents!.push(agent);
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'WITHDRAWAL_AGENT_SAVE', id, `${name} countries=[${agent.authorizedCountries.join(',')}] active=${agent.active}`);
    saveServerState();
    res.json({ ok: true, agent });
  });

  // Admin / Finance: view an agent's transaction history, payout records, and total fees earned
  app.get('/api/admin/withdrawals/agents/:id/history', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const agent = (ctx.st.withdrawalAgents || []).find((a) => a.id === req.params.id);
    if (!agent) {
      res.status(404).json({ ok: false, error: 'Withdrawal agent not found.' });
      return;
    }
    const withdrawals = (ctx.st.withdrawals || []).filter((w) => w.assignedAgentId === agent.id);
    const payoutRecords = (ctx.st.agentPayoutRecords || []).filter((p) => p.agentId === agent.id);
    const totalFeesEarned = roundMoney(payoutRecords.reduce((s, p) => s + p.agentFeeEarned, 0));
    const totalPaidVolume = roundMoney(payoutRecords.reduce((s, p) => s + p.grossAmount, 0));
    res.json({
      ok: true,
      agent,
      withdrawals: withdrawals.slice(0, 100),
      payoutRecords: payoutRecords.slice(0, 100),
      summary: {
        assignedCount: withdrawals.length,
        paidCount: payoutRecords.length,
        totalPaidVolume,
        totalFeesEarned,
      },
    });
  });

  // Admin / Finance: record a new immutable exchange rate
  app.post('/api/admin/withdrawals/exchange-rates', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const b = (req.body || {}) as Record<string, unknown>;
    const baseCurrency = String(b.baseCurrency || '').toUpperCase().trim().slice(0, 8);
    const quoteCurrency = String(b.quoteCurrency || '').toUpperCase().trim().slice(0, 8);
    const rate = Number(b.rate || 0);
    if (!/^[A-Z]{3,8}$/.test(baseCurrency) || !/^[A-Z]{3,8}$/.test(quoteCurrency) || !Number.isFinite(rate) || rate <= 0) {
      res.status(400).json({ ok: false, error: 'Valid baseCurrency, quoteCurrency, and positive rate are required.' });
      return;
    }
    const rec: ExchangeRateRecord = {
      id: `fx-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
      baseCurrency,
      quoteCurrency,
      rate: Math.round(rate * 1_000_000) / 1_000_000,
      source: b.source === 'verified_feed' ? 'verified_feed' : 'admin_config',
      setBy: ctx.auth.phone,
      effectiveAt: new Date().toISOString(),
    };
    // Append-only: never mutates historical withdrawals
    ctx.st.exchangeRateRecords!.unshift(rec);
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'FX_RATE_SET', rec.id, `${baseCurrency}/${quoteCurrency} = ${rec.rate}`);
    saveServerState();
    res.status(201).json({ ok: true, rate: rec });
  });

  // Admin: update international payout settings
  app.put('/api/admin/withdrawals/international-settings', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const cur = ctx.st.internationalPayoutSettings!;
    const b = (req.body || {}) as Record<string, unknown>;
    if (typeof b.enabled === 'boolean') cur.enabled = b.enabled;
    if (typeof b.allowCustomerAgentSelection === 'boolean') {
      cur.allowCustomerAgentSelection = b.allowCustomerAgentSelection;
    }
    if (b.defaultFeePolicy === 'absorb_agent_fee' || b.defaultFeePolicy === 'pass_through_agent_fee') {
      cur.defaultFeePolicy = b.defaultFeePolicy as FeePolicy;
    }
    if (typeof b.defaultConversionFeePct === 'number') {
      cur.defaultConversionFeePct = Math.max(0, Math.min(15, b.defaultConversionFeePct));
    }
    if (typeof b.minUsdEquivalent === 'number') cur.minUsdEquivalent = Math.max(0, roundMoney(b.minUsdEquivalent));
    if (typeof b.maxUsdEquivalent === 'number') cur.maxUsdEquivalent = Math.max(cur.minUsdEquivalent, roundMoney(b.maxUsdEquivalent));
    if (b.fxSource === 'admin_config' || b.fxSource === 'verified_feed') cur.fxSource = b.fxSource;
    cur.updatedBy = ctx.auth.phone;
    cur.updatedAt = new Date().toISOString();
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'INTL_PAYOUT_SETTINGS_UPDATE', 'default', `enabled=${cur.enabled} fxFee=${cur.defaultConversionFeePct}% policy=${cur.defaultFeePolicy}`);
    saveServerState();
    res.json({ ok: true, settings: cur });
  });

  // Admin / Finance / Scoped Withdrawal Agent: list queue (agents only see authorized assigned items)
  app.get('/api/admin/withdrawals/list', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    ensureWithdrawalState(st);
    const isStaff = isStaffAdminOrFinance(auth.roles || []);
    const scopedAgent = findScopedAgent(st, auth);
    if (!isStaff && !scopedAgent) {
      res.status(403).json({ ok: false, error: 'Access denied.' });
      return;
    }

    const statusFilter = String(req.query.status || '').toLowerCase().trim();
    const countryFilter = String(req.query.country || '').toUpperCase().trim();

    const allRows = !isStaff && scopedAgent
      ? (st.withdrawals || []).filter(
          (w) =>
            w.assignedAgentId === scopedAgent.id &&
            isAgentAuthorizedFor(scopedAgent, w.countryCode, w.methodId)
        )
      : (st.withdrawals || []).slice();

    let rows = allRows.slice();
    if (statusFilter) rows = rows.filter((w) => w.status === statusFilter);
    if (countryFilter) rows = rows.filter((w) => w.countryCode === countryFilter);

    const withHistory = rows.slice(0, 200).map((w) => ({
      ...w,
      history: (st.withdrawalStatusHistory || []).filter((h) => h.withdrawalId === w.id),
      feeRecord: (st.withdrawalFeeRecords || []).find((f) => f.withdrawalId === w.id) || null,
      agentPayoutRecord: (st.agentPayoutRecords || []).find((p) => p.withdrawalId === w.id) || null,
    }));

    res.json({
      ok: true,
      withdrawals: withHistory,
      scopedToAgent: !isStaff && scopedAgent ? { id: scopedAgent.id, name: scopedAgent.name } : null,
      counts: {
        pending: allRows.filter((w) => w.status === 'pending').length,
        approved: allRows.filter((w) => w.status === 'approved').length,
        processing: allRows.filter((w) => w.status === 'processing').length,
        paid: allRows.filter((w) => w.status === 'paid').length,
        rejected: allRows.filter((w) => w.status === 'rejected').length,
        cancelled: allRows.filter((w) => w.status === 'cancelled').length,
        failed: allRows.filter((w) => w.status === 'failed').length,
      },
    });
  });

  // Admin: assign or reassign authorized agent (cannot edit paid/terminal withdrawals)
  app.post('/api/admin/withdrawals/:id/assign', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const wd = ctx.st.withdrawals!.find((w) => w.id === req.params.id);
    if (!wd) {
      res.status(404).json({ ok: false, error: 'Withdrawal not found.' });
      return;
    }
    if (['paid', 'rejected', 'cancelled', 'failed'].includes(wd.status)) {
      res.status(409).json({ ok: false, error: `Cannot reassign agent on a ${wd.status} withdrawal.` });
      return;
    }
    const agentId = String((req.body || {}).agentId || '').trim();
    const agent = ctx.st.withdrawalAgents!.find((a) => a.id === agentId);
    if (!agent || !isAgentAuthorizedFor(agent, wd.countryCode, wd.methodId)) {
      res.status(400).json({ ok: false, error: 'Agent is inactive or not authorized for this country and method.' });
      return;
    }
    // Deactivate previous assignment
    for (const a of ctx.st.agentAssignments || []) {
      if (a.withdrawalId === wd.id) a.active = false;
    }
    wd.assignedAgentId = agent.id;
    wd.assignedAgentName = agent.name;
    wd.updatedAt = new Date().toISOString();
    ctx.st.agentAssignments!.unshift({
      id: `aa-${crypto.randomBytes(4).toString('hex')}`,
      withdrawalId: wd.id,
      agentId: agent.id,
      countryCode: wd.countryCode,
      methodId: wd.methodId,
      assignedBy: ctx.auth.phone,
      active: true,
      createdAt: wd.updatedAt,
    });
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'WITHDRAWAL_ASSIGN_AGENT', wd.id, `assigned to ${agent.name} (${agent.id})`);
    saveServerState();
    res.json({ ok: true, withdrawal: wd });
  });

  // Admin / Finance: recover a failed withdrawal by releasing reserved funds exact-once
  app.post('/api/admin/withdrawals/:id/release-failed', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    ensureWithdrawalState(ctx.st);
    const result = releaseFailedWithdrawalFunds({
      st: ctx.st,
      withdrawalId: req.params.id,
      actorPhone: ctx.auth.phone,
      actorRole: ctx.roles[0] || 'admin',
      note: typeof (req.body || {}).note === 'string' ? (req.body as Record<string, string>).note : undefined,
      bumpUserServerVersion: deps.bumpUserServerVersion,
    });
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    deps.recordAdminAudit(ctx.st, ctx.auth.phone, ctx.roles, 'WITHDRAWAL_FAILED_RECOVER', req.params.id, 'released reserved funds once');
    saveServerState();
    res.json({ ok: true, withdrawal: result.withdrawal, releasedFunds: true });
  });

  // Admin / Finance / Scoped Agent: execute workflow status transition
  app.post('/api/admin/withdrawals/:id/transition', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ ok: false, error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    ensureWithdrawalState(st);
    const isStaff = isStaffAdminOrFinance(auth.roles || []);
    const scopedAgent = findScopedAgent(st, auth);
    if (!isStaff && !scopedAgent) {
      res.status(403).json({ ok: false, error: 'Not authorized to manage withdrawals.' });
      return;
    }

    const wd = st.withdrawals!.find((w) => w.id === req.params.id);
    if (!wd) {
      res.status(404).json({ ok: false, error: 'Withdrawal not found.' });
      return;
    }
    if (!isStaff && scopedAgent) {
      if (wd.assignedAgentId !== scopedAgent.id || !isAgentAuthorizedFor(scopedAgent, wd.countryCode, wd.methodId)) {
        res.status(403).json({ ok: false, error: 'You are not authorized for this withdrawal.' });
        return;
      }
    }

    const b = (req.body || {}) as Record<string, unknown>;
    const toStatus = String(b.toStatus || '').toLowerCase().trim() as WithdrawalStatus;
    const result = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus,
      actorPhone: auth.phone,
      actorRole: isStaff ? (auth.roles[0] || 'admin') : 'agent',
      note: typeof b.note === 'string' ? b.note : undefined,
      payoutReference: typeof b.payoutReference === 'string' ? b.payoutReference : undefined,
      payoutEvidence: typeof b.payoutEvidence === 'string' ? b.payoutEvidence : undefined,
      rejectionReason: typeof b.rejectionReason === 'string' ? b.rejectionReason : undefined,
      releaseOnFailure: b.releaseOnFailure !== false,
      bumpUserServerVersion: deps.bumpUserServerVersion,
    });
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }

    deps.recordAdminAudit(
      st,
      auth.phone,
      isStaff ? auth.roles : ['agent'],
      `WITHDRAWAL_${toStatus.toUpperCase()}`,
      wd.id,
      `releasedFunds=${result.releasedFunds} ref=${wd.payoutReference || ''}`
    );
    saveServerState();
    res.json({ ok: true, withdrawal: result.withdrawal, releasedFunds: result.releasedFunds });
  });
}
