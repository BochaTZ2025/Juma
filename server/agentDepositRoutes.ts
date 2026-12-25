import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { CurrencyConverter, getCountryByCode } from '../src/domain/businessLogic.ts';
import type { AgentDepositSubmission, CountryPaymentAgent, StaffRole } from '../src/domain/types.ts';
import { loadServerState, saveServerState, type ServerPersistState } from './store.ts';

interface PaymentIntentLike {
  txRef: string;
  userId: string;
  phone: string;
  amount: number;
  currency: string;
  promoCode: string | null;
  country: string;
  method: 'ussd' | 'card';
  gateway: string;
  network: string;
  status: 'completed';
  createdAt: string;
  completedAt: string;
}

interface AgentDepositRoutesDeps {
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
  creditCompletedPaymentIntent: (
    st: ServerPersistState,
    intent: PaymentIntentLike,
    description: string,
    notifTitle: string
  ) => { credited: boolean; bonusAwarded: number; target: Record<string, unknown> | null };
}

const MAX_SCREENSHOT_DATA_URL_LEN = 2_800_000;
const MAX_SCREENSHOT_BYTES = 2_100_000;
const DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

function validateScreenshotDataUrl(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const str = String(raw || '').trim();
  if (!str) return { ok: false, error: 'Payment screenshot proof is required' };
  if (str.length > MAX_SCREENSHOT_DATA_URL_LEN) {
    return { ok: false, error: 'Screenshot file is too large (max ~2 MB after compression)' };
  }
  const match = DATA_URL_RE.exec(str);
  if (!match) {
    return { ok: false, error: 'Only PNG, JPG, or WebP screenshot images are accepted' };
  }
  const mime = match[1].toLowerCase();
  let buf: Buffer;
  try {
    buf = Buffer.from(match[2], 'base64');
  } catch {
    return { ok: false, error: 'Invalid base64 image data' };
  }
  if (buf.length < 16 || buf.length > MAX_SCREENSHOT_BYTES) {
    return { ok: false, error: 'Screenshot file size is invalid or exceeds 2 MB limit' };
  }
  // Verify image magic bytes match declared image MIME type
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp =
    buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';

  const matchesMime =
    ((mime === 'jpeg' || mime === 'jpg') && isJpeg) ||
    (mime === 'png' && isPng) ||
    (mime === 'webp' && isWebp);

  if (!matchesMime) {
    return { ok: false, error: 'Uploaded file contents do not match a valid PNG, JPG, or WebP image' };
  }

  return { ok: true, value: str };
}

function sanitizeAgentPublic(agent: CountryPaymentAgent): CountryPaymentAgent {
  return {
    id: agent.id,
    country: agent.country,
    currency: agent.currency,
    agentName: agent.agentName,
    providerName: agent.providerName,
    accountName: agent.accountName,
    accountNumber: agent.accountNumber,
    phone: agent.phone || '',
    minAmount: agent.minAmount,
    maxAmount: agent.maxAmount,
    instructions: agent.instructions,
    active: agent.active,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
  };
}

function validateAgentPayload(raw: Record<string, unknown>): { ok: true; data: Omit<CountryPaymentAgent, 'id' | 'createdAt' | 'updatedAt'> } | { ok: false; error: string } {
  const countryRaw = String(raw.country || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(countryRaw)) {
    return { ok: false, error: 'Select a valid 2-letter country code (e.g. NG, TZ, KE)' };
  }
  const spec = getCountryByCode(countryRaw);
  const currencyRaw = String(raw.currency || spec.currency || 'USD').trim().toUpperCase().slice(0, 6);
  if (!/^[A-Z]{3,5}$/.test(currencyRaw)) {
    return { ok: false, error: 'Invalid currency code' };
  }
  const agentName = String(raw.agentName || '').trim().slice(0, 80);
  const providerName = String(raw.providerName || '').trim().slice(0, 60);
  const accountName = String(raw.accountName || '').trim().slice(0, 100);
  const accountNumber = String(raw.accountNumber || '').trim().slice(0, 60);
  const phone = String(raw.phone || '').trim().slice(0, 32);
  const instructions = String(raw.instructions || '').trim().slice(0, 500);
  const minAmount = Number(raw.minAmount);
  const maxAmount = Number(raw.maxAmount);
  const active = raw.active !== false;

  if (agentName.length < 2) return { ok: false, error: 'Agent name is required' };
  if (providerName.length < 2) return { ok: false, error: 'Bank or payment provider name is required (e.g. OPay, Access Bank, M-Pesa)' };
  if (accountName.length < 2) return { ok: false, error: 'Account holder name is required' };
  if (accountNumber.length < 4) return { ok: false, error: 'Valid account number or wallet ID is required' };
  if (!Number.isFinite(minAmount) || minAmount <= 0) return { ok: false, error: 'Minimum deposit amount must be greater than 0' };
  if (!Number.isFinite(maxAmount) || maxAmount < minAmount) return { ok: false, error: 'Maximum amount must be greater than or equal to minimum amount' };

  return {
    ok: true,
    data: {
      country: countryRaw,
      currency: currencyRaw,
      agentName,
      providerName,
      accountName,
      accountNumber,
      phone,
      minAmount: Math.round(minAmount * 100) / 100,
      maxAmount: Math.round(maxAmount * 100) / 100,
      instructions:
        instructions ||
        `Transfer the exact amount to the ${providerName} account above, take a clear screenshot of the completed receipt, and submit it below for verification.`,
      active,
    },
  };
}

function getActiveCountryAgents(st: ServerPersistState, countryFilter?: string): CountryPaymentAgent[] {
  const list = Array.isArray(st.paymentAgents) ? st.paymentAgents : [];
  const filtered = list.filter((a) => {
    if (!a.active) return false;
    if (countryFilter && a.country.toUpperCase() !== countryFilter.toUpperCase()) return false;
    return true;
  });
  return filtered
    .sort((a, b) => a.country.localeCompare(b.country) || a.agentName.localeCompare(b.agentName))
    .map(sanitizeAgentPublic);
}

export function registerAgentDepositRoutes(app: Express, deps: AgentDepositRoutesDeps): void {
  // Public: list active payment agents (optionally filtered by ?country=NG)
  app.get('/api/payments/agents', (req, res) => {
    const st = loadServerState();
    const countryParam = String(req.query.country || '').trim().toUpperCase();
    const countryFilter = /^[A-Z]{2}$/.test(countryParam) ? countryParam : undefined;
    const allActive = getActiveCountryAgents(st);
    const availableCountries = Array.from(new Set(allActive.map((a) => a.country))).sort();
    const agents = countryFilter ? allActive.filter((a) => a.country === countryFilter) : allActive;

    res.json({
      ok: true,
      agents,
      availableCountries,
    });
  });

  // Player: list own agent deposit submissions
  app.get('/api/payments/agent-deposit/my-deposits', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const st = loadServerState();
    const list = (Array.isArray(st.agentDeposits) ? st.agentDeposits : [])
      .filter((d) => d.userId === auth.uid)
      .slice(0, 40);
    res.json({ ok: true, deposits: list });
  });

  // Player: submit payment proof screenshot to a country agent
  app.post('/api/payments/agent-deposit/submit', (req, res) => {
    const auth = deps.getBearerAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Please sign in before submitting a deposit screenshot' });
      return;
    }
    const st = loadServerState();
    const snap = st.userSnapshots[auth.uid] as Record<string, unknown> | undefined;
    if (snap && snap.suspended === true) {
      res.status(403).json({ error: 'Account is suspended' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const agentId = String(body.agentId || '').trim();
    const agent = (Array.isArray(st.paymentAgents) ? st.paymentAgents : []).find((a) => a.id === agentId && a.active);
    if (!agent) {
      res.status(404).json({ error: 'Selected payment agent is not available. Please pick an active agent.' });
      return;
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Enter a valid positive deposit amount' });
      return;
    }
    const roundedAmount = Math.round(amount * 100) / 100;
    if (roundedAmount < agent.minAmount || roundedAmount > agent.maxAmount) {
      res.status(400).json({
        error: `Amount must be between ${agent.currency} ${agent.minAmount.toLocaleString()} and ${agent.currency} ${agent.maxAmount.toLocaleString()}`,
      });
      return;
    }

    const screenshotCheck = validateScreenshotDataUrl(body.screenshotDataUrl);
    if (!screenshotCheck.ok) {
      res.status(400).json({ error: screenshotCheck.error });
      return;
    }

    const senderName = String(body.senderName || '').trim().slice(0, 100);
    if (senderName.length < 2) {
      res.status(400).json({ error: 'Please enter the sender name used for the transfer' });
      return;
    }

    const reference = String(body.reference || '').trim().slice(0, 80);
    const note = String(body.note || '').trim().slice(0, 300);
    const promoCode = String(body.promoCode || '').trim().toUpperCase().slice(0, 32) || null;
    const usdAmount = Math.max(
      0.01,
      Math.round(CurrencyConverter.convert(roundedAmount, agent.currency, 'USD') * 100) / 100
    );

    // Prevent excessive pending spam from a single user (max 10 open pending proofs)
    const pendingByUser = (Array.isArray(st.agentDeposits) ? st.agentDeposits : []).filter(
      (d) => d.userId === auth.uid && d.status === 'pending'
    ).length;
    if (pendingByUser >= 10) {
      res.status(429).json({ error: 'You have too many pending deposit proofs. Please wait for review.' });
      return;
    }

    const deposit: AgentDepositSubmission = {
      id: `AGD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      userId: auth.uid,
      userPhone: auth.phone,
      agentId: agent.id,
      agentName: agent.agentName,
      providerName: agent.providerName,
      accountNameUsed: agent.accountName,
      accountNumberUsed: agent.accountNumber,
      country: agent.country,
      currency: agent.currency,
      amount: roundedAmount,
      usdAmount,
      senderName,
      reference,
      screenshotDataUrl: screenshotCheck.value,
      note,
      promoCode,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    if (!Array.isArray(st.agentDeposits)) st.agentDeposits = [];
    st.agentDeposits.unshift(deposit);
    if (st.agentDeposits.length > 300) st.agentDeposits.length = 300;

    if (snap && typeof snap === 'object') {
      const notifs = Array.isArray(snap.notifications) ? (snap.notifications as Array<Record<string, unknown>>) : [];
      notifs.unshift({
        id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
        title: 'Agent Deposit Proof Submitted',
        body: `Your ${agent.currency} ${roundedAmount.toLocaleString()} transfer proof to ${agent.agentName} (${agent.providerName}) is pending verification.`,
        read: false,
        createdAt: deposit.createdAt,
      });
      snap.notifications = notifs.slice(0, 60);
      deps.bumpUserServerVersion(snap);
    }

    saveServerState();
    res.status(201).json({ ok: true, deposit });
  });

  // Admin/Finance: list all agents + deposit proof submissions + summary KPIs
  app.get('/api/admin/payment-agents', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { st } = ctx;
    const agents = (Array.isArray(st.paymentAgents) ? st.paymentAgents : [])
      .slice()
      .sort((a, b) => a.country.localeCompare(b.country) || a.agentName.localeCompare(b.agentName));
    const deposits = (Array.isArray(st.agentDeposits) ? st.agentDeposits : []).slice();
    const pending = deposits.filter((d) => d.status === 'pending');
    const approved = deposits.filter((d) => d.status === 'approved');
    const rejected = deposits.filter((d) => d.status === 'rejected');

    res.json({
      ok: true,
      agents,
      deposits,
      summary: {
        totalAgents: agents.length,
        activeAgents: agents.filter((a) => a.active).length,
        countriesCount: new Set(agents.filter((a) => a.active).map((a) => a.country)).size,
        pendingCount: pending.length,
        pendingUsd: Math.round(pending.reduce((s, d) => s + Number(d.usdAmount || 0), 0) * 100) / 100,
        approvedCount: approved.length,
        approvedUsd: Math.round(approved.reduce((s, d) => s + Number(d.usdAmount || 0), 0) * 100) / 100,
        rejectedCount: rejected.length,
      },
    });
  });

  // Admin/Finance: create country payment agent
  app.post('/api/admin/payment-agents', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles, st } = ctx;
    const check = validateAgentPayload((req.body || {}) as Record<string, unknown>);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const nowIso = new Date().toISOString();
    const agent: CountryPaymentAgent = {
      id: `agt-${crypto.randomBytes(4).toString('hex')}`,
      ...check.data,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    if (!Array.isArray(st.paymentAgents)) st.paymentAgents = [];
    st.paymentAgents.push(agent);

    deps.recordAdminAudit(
      st,
      auth.phone,
      roles,
      'PAYMENT_AGENT_CREATE',
      agent.id,
      `${agent.country} · ${agent.agentName} (${agent.providerName} ${agent.accountNumber})`
    );
    saveServerState();
    res.status(201).json({ ok: true, agent });
  });

  // Admin/Finance: update country payment agent
  app.put('/api/admin/payment-agents/:id', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles, st } = ctx;
    const id = String(req.params.id || '').trim();
    const agents = Array.isArray(st.paymentAgents) ? st.paymentAgents : [];
    const idx = agents.findIndex((a) => a.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Payment agent not found' });
      return;
    }

    const existing = agents[idx];
    const body = (req.body || {}) as Record<string, unknown>;
    const mergedRaw = { ...existing, ...body };
    const check = validateAgentPayload(mergedRaw);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const updated: CountryPaymentAgent = {
      ...existing,
      ...check.data,
      updatedAt: new Date().toISOString(),
    };
    agents[idx] = updated;

    deps.recordAdminAudit(
      st,
      auth.phone,
      roles,
      'PAYMENT_AGENT_UPDATE',
      updated.id,
      `${updated.country} · ${updated.agentName} active=${updated.active}`
    );
    saveServerState();
    res.json({ ok: true, agent: updated });
  });

  // Admin/Finance: delete country payment agent
  app.delete('/api/admin/payment-agents/:id', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles, st } = ctx;
    const id = String(req.params.id || '').trim();
    if (!Array.isArray(st.paymentAgents)) st.paymentAgents = [];
    const idx = st.paymentAgents.findIndex((a) => a.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Payment agent not found' });
      return;
    }
    const [removed] = st.paymentAgents.splice(idx, 1);
    deps.recordAdminAudit(
      st,
      auth.phone,
      roles,
      'PAYMENT_AGENT_DELETE',
      removed.id,
      `${removed.country} · ${removed.agentName} (${removed.providerName})`
    );
    saveServerState();
    res.json({ ok: true, removedId: removed.id });
  });

  // Admin/Finance: approve or reject (failed / not received) an agent deposit screenshot proof
  app.post('/api/admin/agent-deposits/:id/review', (req, res) => {
    const ctx = deps.requireStaffRoles(req, res, ['admin', 'finance']);
    if (!ctx) return;
    const { auth, roles, st } = ctx;
    const depId = String(req.params.id || '').trim();
    const dep = (Array.isArray(st.agentDeposits) ? st.agentDeposits : []).find((d) => d.id === depId);
    if (!dep) {
      res.status(404).json({ error: 'Agent deposit submission not found' });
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
      const reason = String(body.reason || 'Payment not received or could not be verified')
        .trim()
        .slice(0, 260);
      dep.status = 'rejected';
      dep.rejectionReason = reason;
      dep.reviewedBy = auth.phone;
      dep.reviewedAt = nowIso;

      if (target && typeof target === 'object') {
        const notifs = Array.isArray(target.notifications)
          ? (target.notifications as Array<Record<string, unknown>>)
          : [];
        notifs.unshift({
          id: `ntf-${crypto.randomBytes(4).toString('hex')}`,
          title: 'Agent Deposit Not Approved',
          body: `${dep.currency} ${dep.amount.toLocaleString()} via ${dep.agentName} (${dep.id}): ${reason}`,
          read: false,
          createdAt: nowIso,
        });
        target.notifications = notifs.slice(0, 60);
        deps.bumpUserServerVersion(target);
      }

      deps.recordAdminAudit(
        st,
        auth.phone,
        roles,
        'AGENT_DEPOSIT_REJECT',
        dep.id,
        `${dep.country} ${dep.currency} ${dep.amount} · ${reason}`
      );
      saveServerState();
      res.json({ ok: true, deposit: dep });
      return;
    }

    // Approve & credit user wallet atomically (prevent double-credit)
    if (st.claimedRefs[dep.id]) {
      res.status(409).json({ error: 'This deposit was already credited' });
      return;
    }

    const overrideCredit = Number(body.creditAmount);
    const creditBaseAmount =
      Number.isFinite(overrideCredit) && overrideCredit > 0
        ? Math.round(overrideCredit * 100) / 100
        : dep.amount;

    const fakeIntent: PaymentIntentLike = {
      txRef: dep.id,
      userId: dep.userId,
      phone: dep.userPhone,
      amount: creditBaseAmount,
      currency: dep.currency,
      promoCode: dep.promoCode || null,
      country: dep.country,
      method: 'card',
      gateway: 'AGENT_MANUAL',
      network: `${dep.providerName} · ${dep.agentName}`,
      status: 'completed',
      createdAt: dep.createdAt,
      completedAt: nowIso,
    };

    const creditRes = deps.creditCompletedPaymentIntent(
      st,
      fakeIntent,
      `Agent Deposit Approved (${dep.agentName} · ${dep.providerName})${dep.reference ? ` · Ref ${dep.reference}` : ''}`,
      'Agent Deposit Approved'
    );

    dep.status = 'approved';
    dep.reviewedBy = auth.phone;
    dep.reviewedAt = nowIso;
    dep.creditedAmount = creditBaseAmount;
    dep.bonusAwarded = creditRes.bonusAwarded;

    deps.recordAdminAudit(
      st,
      auth.phone,
      roles,
      'AGENT_DEPOSIT_APPROVE',
      dep.id,
      `Credited ${dep.currency} ${creditBaseAmount.toLocaleString()} ($${dep.usdAmount.toFixed(2)}) via ${dep.agentName} for ${dep.userPhone}`
    );
    saveServerState();
    res.json({ ok: true, deposit: dep, credited: creditRes.credited, bonusAwarded: creditRes.bonusAwarded });
  });
}
