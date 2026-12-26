import { describe, expect, it } from 'vitest';
import {
  canTransitionWithdrawal,
  computeWithdrawalQuote,
  createSeedExchangeRates,
  createSeedInternationalSettings,
  createSeedWithdrawalCountries,
  createSeedWithdrawalMethods,
  isAgentAuthorizedFor,
  resolveLatestRate,
  validateRecipientDetails,
  type WithdrawalAgent,
  type WithdrawalRecord,
} from '../withdrawalTypes';
import {
  ensureWithdrawalState,
  releaseFailedWithdrawalFunds,
  transitionWithdrawalRecord,
} from '../../../server/withdrawalRoutes';
import type { ServerPersistState } from '../../../server/store';

function createTestServerState(initialBalance = 500_000, currency = 'TZS'): {
  st: ServerPersistState;
  userId: string;
} {
  const userId = 'u-test-wd';
  const st = {
    users: {},
    userSnapshots: {
      [userId]: {
        userId,
        phone: '+255712345678',
        currency,
        balance: initialBalance,
        wallet: {
          balance: initialBalance,
          bonusBalance: 0,
          lockedBalance: 0,
          currency,
        },
        statements: [],
        notifications: [],
      },
    },
    adminAuditLogs: [],
  } as unknown as ServerPersistState;
  ensureWithdrawalState(st);
  return { st, userId };
}

function reserveWithdrawal(
  st: ServerPersistState,
  userId: string,
  opts: {
    id?: string;
    countryCode?: string;
    methodId?: string;
    amount?: number;
    agentId?: string | null;
  } = {}
): WithdrawalRecord {
  const snap = st.userSnapshots[userId];
  const wallet = snap.wallet as { balance: number; lockedBalance: number; currency: string };
  const country = st.withdrawalCountries!.find((c) => c.code === (opts.countryCode || 'TZ'))!;
  const method = st.withdrawalMethods!.find((m) => m.id === (opts.methodId || 'wd-tz-mpesa'))!;
  const qRes = computeWithdrawalQuote({
    country,
    method,
    originalCurrency: wallet.currency,
    originalAmount: opts.amount ?? 100_000,
    rates: st.exchangeRateRecords!,
    intlSettings: st.internationalPayoutSettings!,
  });
  if (!qRes.ok) throw new Error(qRes.error);
  const q = qRes.quote;
  wallet.balance = Math.round((wallet.balance - q.totalDebitedOriginal) * 100) / 100;
  wallet.lockedBalance = Math.round((wallet.lockedBalance + q.totalDebitedOriginal) * 100) / 100;
  snap.balance = wallet.balance;

  const rec: WithdrawalRecord = {
    id: opts.id || `wd-test-${Math.random().toString(36).slice(2, 8)}`,
    idempotencyKey: `idem-${Math.random().toString(36).slice(2, 10)}`,
    userId,
    userPhone: '+255712345678',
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
    totalDebitedOriginal: q.totalDebitedOriginal,
    netAmountReceived: q.netAmountReceived,
    processingEta: q.processingEta,
    recipientDetails: { accountName: 'Juma Test', phone: '+255712345678' },
    assignedAgentId: opts.agentId ?? null,
    assignedAgentName: null,
    fundsReserved: true,
    fundsReleased: false,
    fundsPaidOut: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  st.withdrawals!.unshift(rec);
  return rec;
}

describe('International Country-Based Withdrawal Engine', () => {
  it('1. Filters country-specific local withdrawal methods independently', () => {
    const methods = createSeedWithdrawalMethods();
    const tzLocal = methods.filter((m) => m.countryCode === 'TZ' && !m.isInternational && m.active);
    const keLocal = methods.filter((m) => m.countryCode === 'KE' && !m.isInternational && m.active);
    const ghLocal = methods.filter((m) => m.countryCode === 'GH' && !m.isInternational && m.active);

    expect(tzLocal.map((m) => m.code)).toEqual(
      expect.arrayContaining(['mpesa', 'airtel_money', 'mixx_yas', 'halopesa', 'bank_transfer'])
    );
    expect(keLocal.map((m) => m.code)).not.toContain('halopesa');
    expect(ghLocal.map((m) => m.code)).toEqual(expect.arrayContaining(['mtn_momo', 'telecel_cash', 'airteltigo']));
    // Unverified local provider in Nigeria stays inactive by default
    const ngLocal = methods.find((m) => m.id === 'wd-ng-local');
    expect(ngLocal?.active).toBe(false);
    expect(ngLocal?.providerVerified).toBe(false);
  });

  it('2. Blocks unsupported, disabled, or legally restricted countries', () => {
    const countries = createSeedWithdrawalCountries();
    const methods = createSeedWithdrawalMethods();
    const rates = createSeedExchangeRates();
    const intl = createSeedInternationalSettings();

    const us = countries.find((c) => c.code === 'US')!;
    const usMethod = methods.find((m) => m.id === 'wd-us-bank')!;
    expect(us.enabled).toBe(false);
    expect(us.legalRestricted).toBe(true);

    const res = computeWithdrawalQuote({
      country: us,
      method: usMethod,
      originalCurrency: 'USD',
      originalAmount: 100,
      rates,
      intlSettings: intl,
    });
    expect(res.ok).toBe(false);
  });

  it('3. Handles country local currencies accurately with identity rate 1', () => {
    const countries = createSeedWithdrawalCountries();
    const methods = createSeedWithdrawalMethods();
    const rates = createSeedExchangeRates();
    const intl = createSeedInternationalSettings();

    const tz = countries.find((c) => c.code === 'TZ')!;
    const mpesa = methods.find((m) => m.id === 'wd-tz-mpesa')!;
    const res = computeWithdrawalQuote({
      country: tz,
      method: mpesa,
      originalCurrency: 'TZS',
      originalAmount: 100_000,
      rates,
      intlSettings: intl,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.quote.exchangeRateUsed).toBe(1);
    expect(res.quote.conversionFeePct).toBe(0);
    // 1% of 100,000 (1,000) + fixed 500 = 1,500 fee => net 98,500
    expect(res.quote.withdrawalFeeOriginal).toBe(1500);
    expect(res.quote.netAmountReceived).toBe(98_500);
    expect(res.quote.receivingCurrency).toBe('TZS');
  });

  it('4. Resolves direct, inverse, and cross-via-USD FX rates accurately', () => {
    const rates = createSeedExchangeRates();

    const direct = resolveLatestRate(rates, 'TZS', 'USD');
    expect(direct?.rate).toBe(0.000385);

    const onlyBase = [
      {
        id: 'fx-1',
        baseCurrency: 'USD',
        quoteCurrency: 'KES',
        rate: 130,
        source: 'admin_config' as const,
        setBy: 'admin',
        effectiveAt: new Date().toISOString(),
      },
      {
        id: 'fx-2',
        baseCurrency: 'USD',
        quoteCurrency: 'EUR',
        rate: 0.9,
        source: 'admin_config' as const,
        setBy: 'admin',
        effectiveAt: new Date().toISOString(),
      },
    ];
    const inverse = resolveLatestRate(onlyBase, 'KES', 'USD');
    expect(inverse?.rate).toBeCloseTo(1 / 130, 5);

    const cross = resolveLatestRate(onlyBase, 'KES', 'EUR');
    expect(cross?.rate).toBeCloseTo((1 / 130) * 0.9, 5);
  });

  it('5. Computes percentage fee, fixed fee, and international FX conversion fee cleanly', () => {
    const countries = createSeedWithdrawalCountries();
    const methods = createSeedWithdrawalMethods();
    const rates = createSeedExchangeRates();
    const intl = createSeedInternationalSettings();

    const tz = countries.find((c) => c.code === 'TZ')!;
    const swiftUsd = methods.find((m) => m.id === 'wd-intl-swift-usd')!;
    const res = computeWithdrawalQuote({
      country: tz,
      method: swiftUsd,
      originalCurrency: 'TZS',
      originalAmount: 1_000_000,
      rates,
      intlSettings: intl,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // 1.5% of 1,000,000 = 15,000 fee => 985,000 * 0.000385 = 379.225 -> 379.23
    expect(res.quote.withdrawalFeeOriginal).toBe(15_000);
    expect(res.quote.conversionFeePct).toBe(1.5);
    expect(res.quote.grossConvertedReceiving).toBe(379.23);
    expect(res.quote.conversionFeeReceiving).toBe(5.69);
    expect(res.quote.netAmountReceived).toBe(373.54);
  });

  it('6. Enforces agent authorization scopes per country and method', () => {
    const agent: WithdrawalAgent = {
      id: 'ag-tz-mpesa',
      name: 'TZ M-Pesa Desk',
      phone: '+255700000001',
      authorizedCountries: ['TZ'],
      authorizedMethodIds: ['wd-tz-mpesa'],
      dailyPayoutLimit: 10_000_000,
      dailyPaidOut: 0,
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    expect(isAgentAuthorizedFor(agent, 'TZ', 'wd-tz-mpesa')).toBe(true);
    expect(isAgentAuthorizedFor(agent, 'TZ', 'wd-tz-bank')).toBe(false);
    expect(isAgentAuthorizedFor(agent, 'KE', 'wd-ke-mpesa')).toBe(false);
    expect(isAgentAuthorizedFor({ ...agent, active: false }, 'TZ', 'wd-tz-mpesa')).toBe(false);
  });

  it('7. Runs strict pending -> approved -> processing -> paid workflow requiring payout reference', () => {
    const { st, userId } = createTestServerState(500_000, 'TZS');
    st.withdrawalAgents!.push({
      id: 'ag-1',
      name: 'TZ Agent',
      phone: '+255700000009',
      authorizedCountries: ['TZ'],
      authorizedMethodIds: ['wd-tz-mpesa'],
      dailyPayoutLimit: 5_000_000,
      dailyPaidOut: 0,
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const wd = reserveWithdrawal(st, userId, { amount: 100_000, agentId: 'ag-1' });

    const r1 = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'approved',
      actorPhone: 'admin',
      actorRole: 'admin',
    });
    expect(r1.ok).toBe(true);

    const r2 = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'processing',
      actorPhone: 'admin',
      actorRole: 'admin',
    });
    expect(r2.ok).toBe(true);

    // Paying without reference/evidence must fail
    const noRef = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'paid',
      actorPhone: 'admin',
      actorRole: 'admin',
    });
    expect(noRef.ok).toBe(false);

    const paid = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'paid',
      actorPhone: 'admin',
      actorRole: 'admin',
      payoutReference: 'MPESA-REF-991122',
    });
    expect(paid.ok).toBe(true);
    expect(wd.fundsPaidOut).toBe(true);
    expect(wd.fundsReserved).toBe(false);
    expect(st.withdrawalAgents![0].dailyPaidOut).toBe(100_000);
    const wallet = st.userSnapshots[userId].wallet as { balance: number; lockedBalance: number };
    expect(wallet.balance).toBe(400_000);
    expect(wallet.lockedBalance).toBe(0);
  });

  it('8. Releases reserved funds EXACTLY ONCE on rejection and cancellation', () => {
    const { st, userId } = createTestServerState(300_000, 'TZS');
    const wdReject = reserveWithdrawal(st, userId, { id: 'wd-rej', amount: 100_000 });
    const wallet = st.userSnapshots[userId].wallet as { balance: number; lockedBalance: number };
    expect(wallet.balance).toBe(200_000);
    expect(wallet.lockedBalance).toBe(100_000);

    // Rejection requires a reason
    const missingReason = transitionWithdrawalRecord({
      st,
      withdrawalId: wdReject.id,
      toStatus: 'rejected',
      actorPhone: 'admin',
      actorRole: 'admin',
    });
    expect(missingReason.ok).toBe(false);

    const rej1 = transitionWithdrawalRecord({
      st,
      withdrawalId: wdReject.id,
      toStatus: 'rejected',
      actorPhone: 'admin',
      actorRole: 'admin',
      rejectionReason: 'Phone number mismatch',
    });
    expect(rej1.ok).toBe(true);
    expect(rej1.ok && rej1.releasedFunds).toBe(true);
    expect(wallet.balance).toBe(300_000);
    expect(wallet.lockedBalance).toBe(0);

    // Second rejection attempt must be rejected and never double-refund
    const rej2 = transitionWithdrawalRecord({
      st,
      withdrawalId: wdReject.id,
      toStatus: 'rejected',
      actorPhone: 'admin',
      actorRole: 'admin',
      rejectionReason: 'Duplicate click',
    });
    expect(rej2.ok).toBe(false);
    expect(wallet.balance).toBe(300_000);

    // Cancelled path from approved also releases once
    const wdCancel = reserveWithdrawal(st, userId, { id: 'wd-can', amount: 50_000 });
    transitionWithdrawalRecord({ st, withdrawalId: wdCancel.id, toStatus: 'approved', actorPhone: 'admin', actorRole: 'admin' });
    const can1 = transitionWithdrawalRecord({ st, withdrawalId: wdCancel.id, toStatus: 'cancelled', actorPhone: 'admin', actorRole: 'admin' });
    expect(can1.ok).toBe(true);
    expect(wallet.balance).toBe(300_000);
    expect(wallet.lockedBalance).toBe(0);
  });

  it('9. Prevents duplicate payouts and illegal state machine jumps', () => {
    const { st, userId } = createTestServerState(500_000, 'TZS');
    const wd = reserveWithdrawal(st, userId, { amount: 50_000 });

    // Cannot jump straight from pending -> paid
    expect(canTransitionWithdrawal('pending', 'paid')).toBe(false);
    const jump = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'paid',
      actorPhone: 'admin',
      actorRole: 'admin',
      payoutReference: 'SKIP-001',
    });
    expect(jump.ok).toBe(false);
    if (!jump.ok) expect(jump.status).toBe(409);

    transitionWithdrawalRecord({ st, withdrawalId: wd.id, toStatus: 'approved', actorPhone: 'admin', actorRole: 'admin' });
    transitionWithdrawalRecord({ st, withdrawalId: wd.id, toStatus: 'processing', actorPhone: 'admin', actorRole: 'admin' });
    transitionWithdrawalRecord({ st, withdrawalId: wd.id, toStatus: 'paid', actorPhone: 'admin', actorRole: 'admin', payoutReference: 'PAY-001' });

    const dup = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'paid',
      actorPhone: 'admin',
      actorRole: 'admin',
      payoutReference: 'PAY-002',
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.status).toBe(409);
  });

  it('10. Preserves immutable historical FX rate snapshots after newer rates are recorded', () => {
    const { st, userId } = createTestServerState(2_000_000, 'TZS');
    const wd = reserveWithdrawal(st, userId, {
      countryCode: 'TZ',
      methodId: 'wd-intl-swift-usd',
      amount: 1_000_000,
    });
    const originalRate = wd.exchangeRateUsed;
    const originalNet = wd.netAmountReceived;

    // Append a brand new FX rate afterwards
    st.exchangeRateRecords!.unshift({
      id: 'fx-new-future',
      baseCurrency: 'TZS',
      quoteCurrency: 'USD',
      rate: 0.0005,
      source: 'admin_config',
      setBy: 'admin',
      effectiveAt: new Date(Date.now() + 60_000).toISOString(),
    });

    // Historical withdrawal remains strictly unchanged
    expect(wd.exchangeRateUsed).toBe(originalRate);
    expect(wd.netAmountReceived).toBe(originalNet);
    // New quotes use the new rate
    const tz = st.withdrawalCountries!.find((c) => c.code === 'TZ')!;
    const swift = st.withdrawalMethods!.find((m) => m.id === 'wd-intl-swift-usd')!;
    const futureQuote = computeWithdrawalQuote({
      country: tz,
      method: swift,
      originalCurrency: 'TZS',
      originalAmount: 1_000_000,
      rates: st.exchangeRateRecords!,
      intlSettings: st.internationalPayoutSettings!,
    });
    expect(futureQuote.ok).toBe(true);
    if (futureQuote.ok) {
      expect(futureQuote.quote.exchangeRateUsed).toBe(0.0005);
      expect(futureQuote.quote.netAmountReceived).toBeGreaterThan(originalNet);
    }
  });

  it('11. Validates required recipient details and rejects missing or malformed fields', () => {
    const methods = createSeedWithdrawalMethods();
    const mpesa = methods.find((m) => m.id === 'wd-tz-mpesa')!;
    const swift = methods.find((m) => m.id === 'wd-intl-swift-usd')!;

    expect(validateRecipientDetails(mpesa, { accountName: 'Ali', phone: 'bad' }).ok).toBe(false);
    expect(validateRecipientDetails(mpesa, { accountName: 'Ali Hassan', phone: '+255712345678' }).ok).toBe(true);
    expect(validateRecipientDetails(swift, { accountName: 'Ali Hassan', bankName: 'CRDB' }).ok).toBe(false);
    expect(
      validateRecipientDetails(swift, {
        accountName: 'Ali Hassan',
        bankName: 'CRDB',
        iban: 'TZ12000123456789',
        swiftBic: 'CORUTZTZ',
        bankCountry: 'Tanzania',
      }).ok
    ).toBe(true);
  });

  it('12. Applies explicit fee policy without double-charging and rejects fees >= amount', () => {
    const countries = createSeedWithdrawalCountries();
    const methods = createSeedWithdrawalMethods();
    const rates = createSeedExchangeRates();
    const tz = countries.find((c) => c.code === 'TZ')!;
    const mpesa = methods.find((m) => m.id === 'wd-tz-mpesa')!;
    const agent: WithdrawalAgent = {
      id: 'ag-fee',
      name: 'Fee Agent',
      phone: '+255700000022',
      authorizedCountries: ['TZ'],
      authorizedMethodIds: ['wd-tz-mpesa'],
      agentFeePercentage: 0.5,
      agentFixedFee: 200,
      minTxAmount: 10_000,
      maxTxAmount: 500_000,
      dailyPayoutLimit: 5_000_000,
      dailyPaidOut: 0,
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Absorb policy: customer pays ONLY customer fee (1% + 500 = 1,500), agent fee (700) absorbed
    const absorbed = computeWithdrawalQuote({
      country: tz,
      method: mpesa,
      originalCurrency: 'TZS',
      originalAmount: 100_000,
      rates,
      intlSettings: { ...createSeedInternationalSettings(), defaultFeePolicy: 'absorb_agent_fee' },
      agent,
    });
    expect(absorbed.ok).toBe(true);
    if (absorbed.ok) {
      expect(absorbed.quote.withdrawalFeeOriginal).toBe(1500);
      expect(absorbed.quote.agentFeeOriginal).toBe(700);
      expect(absorbed.quote.agentFeeChargedToCustomer).toBe(false);
      expect(absorbed.quote.totalFeesChargedOriginal).toBe(1500);
      expect(absorbed.quote.netAmountReceived).toBe(98_500);
    }

    // Pass-through policy: customer pays 1,500 + 700 = 2,200 explicitly
    const passed = computeWithdrawalQuote({
      country: tz,
      method: mpesa,
      originalCurrency: 'TZS',
      originalAmount: 100_000,
      rates,
      intlSettings: { ...createSeedInternationalSettings(), defaultFeePolicy: 'pass_through_agent_fee' },
      agent,
    });
    expect(passed.ok).toBe(true);
    if (passed.ok) {
      expect(passed.quote.agentFeeChargedToCustomer).toBe(true);
      expect(passed.quote.totalFeesChargedOriginal).toBe(2200);
      expect(passed.quote.netAmountReceived).toBe(97_800);
    }

    // Agent min/max transaction validation
    expect(
      computeWithdrawalQuote({
        country: tz,
        method: mpesa,
        originalCurrency: 'TZS',
        originalAmount: 5_000,
        rates,
        intlSettings: createSeedInternationalSettings(),
        agent,
      }).ok
    ).toBe(false);

    // Fee exceeding requested amount must be rejected
    const tinyMethod = { ...mpesa, minAmount: 100, fixedFee: 500 };
    expect(
      computeWithdrawalQuote({
        country: tz,
        method: tinyMethod,
        originalCurrency: 'TZS',
        originalAmount: 400,
        rates,
        intlSettings: createSeedInternationalSettings(),
      }).ok
    ).toBe(false);
  });

  it('13. Prevents double approval (approved -> approved returns 409)', () => {
    const { st, userId } = createTestServerState(300_000, 'TZS');
    const wd = reserveWithdrawal(st, userId, { amount: 50_000 });
    const first = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'approved',
      actorPhone: 'admin',
      actorRole: 'admin',
    });
    expect(first.ok).toBe(true);

    const second = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'approved',
      actorPhone: 'admin',
      actorRole: 'admin',
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.status).toBe(409);
  });

  it('14. Records immutable AgentPayoutRecord and totalAgentFeesEarned on paid', () => {
    const { st, userId } = createTestServerState(500_000, 'TZS');
    st.withdrawalAgents!.push({
      id: 'ag-rec',
      name: 'Payout Desk',
      phone: '+255700000055',
      authorizedCountries: ['TZ'],
      authorizedMethodIds: ['wd-tz-mpesa'],
      agentFeePercentage: 0.5,
      agentFixedFee: 100,
      dailyPayoutLimit: 5_000_000,
      dailyPaidOut: 0,
      totalAgentFeesEarned: 0,
      totalTransactions: 0,
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const wd = reserveWithdrawal(st, userId, { amount: 100_000, agentId: 'ag-rec' });
    wd.agentFeeOriginal = 600;
    transitionWithdrawalRecord({ st, withdrawalId: wd.id, toStatus: 'approved', actorPhone: 'admin', actorRole: 'admin' });
    transitionWithdrawalRecord({ st, withdrawalId: wd.id, toStatus: 'processing', actorPhone: 'admin', actorRole: 'admin' });
    const paid = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'paid',
      actorPhone: 'admin',
      actorRole: 'admin',
      payoutReference: 'APR-REF-888',
    });
    expect(paid.ok).toBe(true);
    expect(st.agentPayoutRecords).toHaveLength(1);
    expect(st.agentPayoutRecords![0].agentFeeEarned).toBe(600);
    expect(st.agentPayoutRecords![0].payoutReference).toBe('APR-REF-888');
    expect(st.withdrawalAgents![0].totalAgentFeesEarned).toBe(600);
    expect(st.withdrawalAgents![0].totalTransactions).toBe(1);
  });

  it('15. Recovers failed payout funds EXACTLY ONCE when releaseOnFailure was deferred', () => {
    const { st, userId } = createTestServerState(200_000, 'TZS');
    const wallet = st.userSnapshots[userId].wallet as { balance: number; lockedBalance: number };
    const wd = reserveWithdrawal(st, userId, { amount: 80_000 });
    transitionWithdrawalRecord({ st, withdrawalId: wd.id, toStatus: 'approved', actorPhone: 'admin', actorRole: 'admin' });
    transitionWithdrawalRecord({ st, withdrawalId: wd.id, toStatus: 'processing', actorPhone: 'admin', actorRole: 'admin' });
    const failDeferred = transitionWithdrawalRecord({
      st,
      withdrawalId: wd.id,
      toStatus: 'failed',
      actorPhone: 'admin',
      actorRole: 'admin',
      releaseOnFailure: false,
      note: 'Network timeout — verify bank statement before refunding',
    });
    expect(failDeferred.ok).toBe(true);
    expect(wallet.balance).toBe(120_000);
    expect(wallet.lockedBalance).toBe(80_000);

    const rec1 = releaseFailedWithdrawalFunds({
      st,
      withdrawalId: wd.id,
      actorPhone: 'admin',
      actorRole: 'admin',
    });
    expect(rec1.ok).toBe(true);
    expect(wallet.balance).toBe(200_000);
    expect(wallet.lockedBalance).toBe(0);

    // Calling recovery a second time MUST fail with 409 and never double-credit
    const rec2 = releaseFailedWithdrawalFunds({
      st,
      withdrawalId: wd.id,
      actorPhone: 'admin',
      actorRole: 'admin',
    });
    expect(rec2.ok).toBe(false);
    if (!rec2.ok) expect(rec2.status).toBe(409);
    expect(wallet.balance).toBe(200_000);
  });

  it('16. Preserves historical fee snapshot even after admin modifies current method fees', () => {
    const { st, userId } = createTestServerState(500_000, 'TZS');
    const wd = reserveWithdrawal(st, userId, { amount: 100_000 });
    const originalFee = wd.withdrawalFeeOriginal;
    const originalNet = wd.netAmountReceived;

    // Admin increases method fees dramatically afterwards
    const mpesa = st.withdrawalMethods!.find((m) => m.id === 'wd-tz-mpesa')!;
    mpesa.percentageFee = 10;
    mpesa.fixedFee = 5_000;

    // Previously submitted withdrawal keeps exact original locked fee & net payout
    expect(wd.withdrawalFeeOriginal).toBe(originalFee);
    expect(wd.netAmountReceived).toBe(originalNet);
  });
});
