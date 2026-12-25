import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Globe,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { ACTIVE_COUNTRIES, TimeFormatter, getCountryByCode } from '../domain/businessLogic';
import type { AgentDepositSubmission, CountryPaymentAgent } from '../domain/types';
import { safeReadJson } from '../utils/safeFetch';
import { isSafeImageDataUrl } from './TronDepositPanel';

interface AdminAgentDepositManagerProps {
  authHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
  onDataChanged?: () => void;
}

interface AgentSummary {
  totalAgents: number;
  activeAgents: number;
  countriesCount: number;
  pendingCount: number;
  pendingUsd: number;
  approvedCount: number;
  approvedUsd: number;
  rejectedCount: number;
}

const REJECT_PRESETS = [
  'Payment not received',
  'Transfer failed or reversed',
  'Amount does not match screenshot',
  'Blurry or unreadable screenshot',
  'Wrong agent account used',
];

function defaultLimitsForCurrency(currency: string): { min: string; max: string } {
  const c = currency.toUpperCase();
  if (c === 'NGN') return { min: '1000', max: '5000000' };
  if (c === 'TZS' || c === 'UGX') return { min: '5000', max: '10000000' };
  if (c === 'KES') return { min: '100', max: '500000' };
  if (c === 'GHS') return { min: '10', max: '50000' };
  if (c === 'RWF') return { min: '1000', max: '2000000' };
  return { min: '10', max: '50000' };
}

export const AdminAgentDepositManager: React.FC<AdminAgentDepositManagerProps> = ({
  authHeaders,
  onToast,
  onDataChanged,
}) => {
  const [subTab, setSubTab] = useState<'proofs' | 'agents'>('proofs');
  const [agents, setAgents] = useState<CountryPaymentAgent[]>([]);
  const [deposits, setDeposits] = useState<AgentDepositSubmission[]>([]);
  const [summary, setSummary] = useState<AgentSummary | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters for proofs
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Screenshot review modal
  const [reviewing, setReviewing] = useState<AgentDepositSubmission | null>(null);
  const [creditOverride, setCreditOverride] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  // Add / Edit agent form
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [country, setCountry] = useState('NG');
  const [currency, setCurrency] = useState('NGN');
  const [agentName, setAgentName] = useState('');
  const [providerName, setProviderName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [minAmount, setMinAmount] = useState('1000');
  const [maxAmount, setMaxAmount] = useState('5000000');
  const [instructions, setInstructions] = useState('');
  const [active, setActive] = useState(true);
  const [savingAgent, setSavingAgent] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/payment-agents', { headers: authHeaders() });
      const data = await safeReadJson<{
        ok?: boolean;
        error?: string;
        agents?: CountryPaymentAgent[];
        deposits?: AgentDepositSubmission[];
        summary?: AgentSummary;
      }>(res);
      if (!res.ok) {
        onToast(data.error || 'Could not load country payment agents');
        return;
      }
      setAgents(Array.isArray(data.agents) ? data.agents : []);
      setDeposits(Array.isArray(data.deposits) ? data.deposits : []);
      setSummary(data.summary || null);
    } catch {
      onToast('Network error loading payment agents');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resetForm = () => {
    setEditingId(null);
    setCountry('NG');
    setCurrency('NGN');
    setAgentName('');
    setProviderName('');
    setAccountName('');
    setAccountNumber('');
    setPhone('');
    setMinAmount('1000');
    setMaxAmount('5000000');
    setInstructions('');
    setActive(true);
  };

  const openNewAgentForm = () => {
    resetForm();
    setSubTab('agents');
    setFormOpen(true);
  };

  const openEditAgentForm = (agt: CountryPaymentAgent) => {
    setEditingId(agt.id);
    setCountry(agt.country);
    setCurrency(agt.currency);
    setAgentName(agt.agentName);
    setProviderName(agt.providerName);
    setAccountName(agt.accountName);
    setAccountNumber(agt.accountNumber);
    setPhone(agt.phone || '');
    setMinAmount(String(agt.minAmount));
    setMaxAmount(String(agt.maxAmount));
    setInstructions(agt.instructions);
    setActive(agt.active);
    setSubTab('agents');
    setFormOpen(true);
  };

  const handleCountryChange = (newCode: string) => {
    setCountry(newCode);
    const spec = getCountryByCode(newCode);
    setCurrency(spec.currency);
    if (!editingId) {
      const lim = defaultLimitsForCurrency(spec.currency);
      setMinAmount(lim.min);
      setMaxAmount(lim.max);
    }
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAgent(true);
    try {
      const payload = {
        country,
        currency,
        agentName: agentName.trim(),
        providerName: providerName.trim(),
        accountName: accountName.trim(),
        accountNumber: accountNumber.trim(),
        phone: phone.trim(),
        minAmount: Number(minAmount),
        maxAmount: Number(maxAmount),
        instructions: instructions.trim(),
        active,
      };
      const url = editingId ? `/api/admin/payment-agents/${encodeURIComponent(editingId)}` : '/api/admin/payment-agents';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        onToast(data.error || 'Could not save payment agent');
        return;
      }
      onToast(editingId ? 'Payment agent updated' : `Added ${country} payment agent`);
      setFormOpen(false);
      resetForm();
      await loadData();
      onDataChanged?.();
    } catch {
      onToast('Network error saving agent');
    } finally {
      setSavingAgent(false);
    }
  };

  const handleToggleAgentActive = async (agt: CountryPaymentAgent) => {
    setBusyAgentId(agt.id);
    try {
      const res = await fetch(`/api/admin/payment-agents/${encodeURIComponent(agt.id)}`, {
        method: 'PUT',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !agt.active }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        onToast(data.error || 'Could not update agent status');
        return;
      }
      onToast(`${agt.agentName} ${!agt.active ? 'activated' : 'paused'}`);
      await loadData();
      onDataChanged?.();
    } finally {
      setBusyAgentId(null);
    }
  };

  const handleDeleteAgent = async (id: string) => {
    setBusyAgentId(id);
    try {
      const res = await fetch(`/api/admin/payment-agents/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        onToast(data.error || 'Could not delete agent');
        return;
      }
      onToast('Payment agent deleted');
      setConfirmDeleteId(null);
      await loadData();
      onDataChanged?.();
    } finally {
      setBusyAgentId(null);
    }
  };

  const handleReviewDeposit = async (action: 'approve' | 'reject') => {
    if (!reviewing) return;
    if (action === 'reject' && rejectReason.trim().length < 3) {
      onToast('Enter or select a reason so the user knows why it failed or was not received.');
      return;
    }
    setReviewBusy(true);
    try {
      const payload: Record<string, unknown> = { action };
      if (action === 'reject') {
        payload.reason = rejectReason.trim();
      } else if (creditOverride.trim()) {
        const parsed = Number(creditOverride);
        if (Number.isFinite(parsed) && parsed > 0) payload.creditAmount = parsed;
      }

      const res = await fetch(`/api/admin/agent-deposits/${encodeURIComponent(reviewing.id)}/review`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        onToast(data.error || 'Review failed');
        return;
      }
      onToast(
        action === 'approve'
          ? `Approved & credited ${reviewing.currency} ${(Number(creditOverride) > 0 ? Number(creditOverride) : reviewing.amount).toLocaleString()}`
          : `Marked ${reviewing.id} as rejected / not received`
      );
      setReviewing(null);
      setCreditOverride('');
      setRejectReason('');
      await loadData();
      onDataChanged?.();
    } catch {
      onToast('Network error submitting review');
    } finally {
      setReviewBusy(false);
    }
  };

  const filteredDeposits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deposits.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (countryFilter !== 'ALL' && d.country !== countryFilter) return false;
      if (!q) return true;
      return [d.id, d.userPhone, d.senderName, d.agentName, d.providerName, d.reference, d.accountNumberUsed]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [deposits, statusFilter, countryFilter, search]);

  const filterCountries = useMemo(() => {
    const set = new Set<string>([...agents.map((a) => a.country), ...deposits.map((d) => d.country)]);
    return Array.from(set).sort();
  }, [agents, deposits]);

  return (
    <div className="space-y-4">
      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="wp-card rounded-xl p-3.5">
          <div className="text-[11px] font-semibold text-[var(--wp-muted)]">Pending Proofs</div>
          <div className="mt-1 text-xl font-extrabold text-amber-400 tabular-nums">{summary?.pendingCount ?? 0}</div>
          <div className="mt-0.5 text-[11px] text-[var(--wp-muted)] tabular-nums">
            ${(summary?.pendingUsd ?? 0).toFixed(2)} USD waiting
          </div>
        </div>
        <div className="wp-card rounded-xl p-3.5">
          <div className="text-[11px] font-semibold text-[var(--wp-muted)]">Approved Deposits</div>
          <div className="mt-1 text-xl font-extrabold text-[var(--wp-primary)] tabular-nums">
            {summary?.approvedCount ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--wp-muted)] tabular-nums">
            ${(summary?.approvedUsd ?? 0).toFixed(2)} USD credited
          </div>
        </div>
        <div className="wp-card rounded-xl p-3.5">
          <div className="text-[11px] font-semibold text-[var(--wp-muted)]">Rejected / Not Received</div>
          <div className="mt-1 text-xl font-extrabold text-rose-400 tabular-nums">{summary?.rejectedCount ?? 0}</div>
          <div className="mt-0.5 text-[11px] text-[var(--wp-muted)]">Users notified</div>
        </div>
        <div className="wp-card rounded-xl p-3.5">
          <div className="text-[11px] font-semibold text-[var(--wp-muted)]">Active Country Agents</div>
          <div className="mt-1 text-xl font-extrabold text-[var(--wp-text)] tabular-nums">
            {summary?.activeAgents ?? 0} / {summary?.totalAgents ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--wp-muted)] tabular-nums">
            {summary?.countriesCount ?? 0} active {(summary?.countriesCount ?? 0) === 1 ? 'country' : 'countries'}
          </div>
        </div>
      </div>

      {/* Sub-tab Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-1">
          <button
            type="button"
            onClick={() => setSubTab('proofs')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              subTab === 'proofs'
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            Deposit Proofs ({summary?.pendingCount ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('agents')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              subTab === 'agents'
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            Manage Country Agents ({agents.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 text-xs font-semibold text-[var(--wp-text)] hover:border-[var(--wp-primary)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openNewAgentForm}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--wp-primary)] px-3.5 text-xs font-extrabold text-[var(--wp-primary-fg)] hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Country Agent
          </button>
        </div>
      </div>

      {/* ==================== SUB-TAB: PROOFS QUEUE ==================== */}
      {subTab === 'proofs' && (
        <div className="wp-card rounded-2xl p-4 space-y-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-0.5">
              {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-3 py-1.5 text-[11px] font-bold capitalize transition ${
                    statusFilter === st
                      ? 'bg-[var(--wp-surface)] text-[var(--wp-primary)]'
                      : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              aria-label="Filter by country"
              className="h-8 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-xs font-semibold text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
            >
              <option value="ALL">All Countries</option>
              {filterCountries.map((code) => {
                const spec = getCountryByCode(code);
                return (
                  <option key={code} value={code}>
                    {spec.flag} {spec.countryName}
                  </option>
                );
              })}
            </select>

            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--wp-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, phone, sender, agent, ref..."
                className="h-8 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] pr-3 pl-8 text-xs text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
              />
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-[var(--wp-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--wp-primary)]" />
              Loading deposit proofs...
            </div>
          ) : filteredDeposits.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--wp-muted)]">
              No {statusFilter === 'all' ? '' : statusFilter} agent deposit screenshots found.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredDeposits.map((dep) => {
                const safeImg = isSafeImageDataUrl(dep.screenshotDataUrl);
                const spec = getCountryByCode(dep.country);
                return (
                  <div
                    key={dep.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]/70 p-3"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {safeImg ? (
                        <button
                          type="button"
                          onClick={() => {
                            setReviewing(dep);
                            setCreditOverride(String(dep.amount));
                            setRejectReason(dep.rejectionReason || '');
                          }}
                          className="h-14 w-18 shrink-0 overflow-hidden rounded-lg border border-[var(--wp-border)] hover:border-[var(--wp-primary)]"
                        >
                          <img src={dep.screenshotDataUrl} alt={dep.id} className="h-full w-full object-cover" />
                        </button>
                      ) : (
                        <div className="flex h-14 w-18 shrink-0 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[10px] text-[var(--wp-muted)]">
                          No img
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-[var(--wp-text)] tabular-nums">
                            {dep.currency} {dep.amount.toLocaleString()}
                          </span>
                          <span className="text-xs text-[var(--wp-muted)] tabular-nums">
                            (${dep.usdAmount.toFixed(2)})
                          </span>
                          <span className="font-mono text-[10px] text-[var(--wp-muted)]">{dep.id}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--wp-muted)]">
                          {spec.flag} <strong className="text-[var(--wp-text)]">{dep.agentName}</strong> ({dep.providerName})
                          · User: <strong className="text-[var(--wp-text)]">{dep.userPhone}</strong>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--wp-muted)]">
                          Sender: {dep.senderName}
                          {dep.reference ? ` · Ref: ${dep.reference}` : ''} · {TimeFormatter.statementDate(dep.createdAt)}
                        </div>
                        {dep.status === 'rejected' && dep.rejectionReason && (
                          <div className="mt-1 text-[11px] text-rose-300">Reason: {dep.rejectionReason}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      {dep.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400">
                          <Clock className="h-3.5 w-3.5" />
                          Pending
                        </span>
                      )}
                      {dep.status === 'approved' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--wp-primary)]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approved
                        </span>
                      )}
                      {dep.status === 'rejected' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-400">
                          <XCircle className="h-3.5 w-3.5" />
                          Rejected
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setReviewing(dep);
                          setCreditOverride(String(dep.amount));
                          setRejectReason(dep.rejectionReason || '');
                        }}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition ${
                          dep.status === 'pending'
                            ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)] hover:brightness-110'
                            : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-text)] hover:border-[var(--wp-primary)]'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {dep.status === 'pending' ? 'Review Proof' : 'View'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== SUB-TAB: MANAGE AGENTS ==================== */}
      {subTab === 'agents' && (
        <div className="space-y-4">
          {formOpen && (
            <form
              onSubmit={(e) => void handleSaveAgent(e)}
              className="wp-card rounded-2xl border border-[var(--wp-primary)]/40 p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--wp-border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-[var(--wp-primary)]" />
                  <h3 className="text-sm font-extrabold text-[var(--wp-text)]">
                    {editingId ? 'Edit Country Payment Agent' : 'Add New Country Payment Agent'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    resetForm();
                  }}
                  className="text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Country *</label>
                  <select
                    value={country}
                    onChange={(e) => handleCountryChange(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-bold text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  >
                    {ACTIVE_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.countryName} ({c.currency})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Currency *</label>
                  <input
                    type="text"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                    maxLength={5}
                    required
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 font-mono text-xs font-bold uppercase text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Agent Name *</label>
                  <input
                    type="text"
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    placeholder="e.g. Lagos FastPay Agent"
                    required
                    maxLength={80}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-semibold text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Bank / Provider *</label>
                  <input
                    type="text"
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    placeholder="e.g. OPay, PalmPay, Access Bank, M-Pesa"
                    required
                    maxLength={60}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-semibold text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Account Holder Name *</label>
                  <input
                    type="text"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="Exact name on account"
                    required
                    maxLength={100}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-semibold text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Account / Wallet Number *</label>
                  <input
                    type="text"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder="e.g. 8012345678 or 0123456789"
                    required
                    maxLength={60}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 font-mono text-xs font-bold text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Min Deposit ({currency}) *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    value={minAmount}
                    onChange={(e) => setMinAmount(e.target.value)}
                    required
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-bold text-[var(--wp-text)] tabular-nums outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Max Deposit ({currency}) *</label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    value={maxAmount}
                    onChange={(e) => setMaxAmount(e.target.value)}
                    required
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-bold text-[var(--wp-text)] tabular-nums outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Agent WhatsApp / Phone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Optional e.g. +234..."
                    maxLength={32}
                    className="h-10 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 font-mono text-xs text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-[var(--wp-muted)]">Instructions for Players</label>
                <textarea
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Optional instructions (e.g. Send exact NGN amount, avoid writing betting words in transfer narration, upload clear receipt)."
                  maxLength={500}
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-[var(--wp-text)] outline-none focus:border-[var(--wp-primary)]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--wp-text)]">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="h-4 w-4 accent-[var(--wp-primary)]"
                  />
                  Active (visible to players in {getCountryByCode(country).countryName})
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFormOpen(false);
                      resetForm();
                    }}
                    className="h-9 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3.5 text-xs font-semibold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingAgent}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--wp-primary)] px-4 text-xs font-extrabold text-[var(--wp-primary-fg)] hover:brightness-110 disabled:opacity-60"
                  >
                    {savingAgent && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {editingId ? 'Save Changes' : 'Create Agent'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {agents.length === 0 ? (
            <div className="wp-card rounded-2xl p-8 text-center">
              <Building2 className="mx-auto h-8 w-8 text-[var(--wp-muted)]/60" />
              <div className="mt-2 text-sm font-bold text-[var(--wp-text)]">No country payment agents yet</div>
              <p className="mt-1 text-xs text-[var(--wp-muted)]">
                Add agents (for example Nigeria OPay / Access Bank, Tanzania M-Pesa, Kenya Safaricom) so players can pay them and upload screenshots.
              </p>
              <button
                type="button"
                onClick={openNewAgentForm}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--wp-primary)] px-4 text-xs font-extrabold text-[var(--wp-primary-fg)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add First Country Agent
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {agents.map((agt) => {
                const spec = getCountryByCode(agt.country);
                const busy = busyAgentId === agt.id;
                return (
                  <div
                    key={agt.id}
                    className={`wp-card rounded-2xl p-4 space-y-2.5 ${agt.active ? '' : 'opacity-65'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-base">{spec.flag}</span>
                          <span className="truncate text-sm font-extrabold text-[var(--wp-text)]">{agt.agentName}</span>
                        </div>
                        <div className="mt-0.5 text-xs font-semibold text-[var(--wp-primary)]">
                          {spec.countryName} · {agt.providerName}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-bold ${
                          agt.active ? 'text-[var(--wp-primary)]' : 'text-[var(--wp-muted)]'
                        }`}
                      >
                        {agt.active ? 'Active' : 'Paused'}
                      </span>
                    </div>

                    <div className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)]/75 px-3 py-2 text-xs">
                      <div className="font-mono text-sm font-extrabold text-[var(--wp-text)] tabular-nums">
                        {agt.accountNumber}
                      </div>
                      <div className="mt-0.5 text-[var(--wp-muted)]">{agt.accountName}</div>
                      {agt.phone && <div className="mt-0.5 font-mono text-[11px] text-[var(--wp-muted)]">Tel: {agt.phone}</div>}
                    </div>

                    <div className="text-[11px] text-[var(--wp-muted)] tabular-nums">
                      Limits: {agt.currency} {agt.minAmount.toLocaleString()} – {agt.currency} {agt.maxAmount.toLocaleString()}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--wp-border)] pt-2.5">
                      <button
                        type="button"
                        onClick={() => openEditAgentForm(agt)}
                        disabled={busy}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-[11px] font-bold text-[var(--wp-text)] hover:border-[var(--wp-primary)]"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleAgentActive(agt)}
                        disabled={busy}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-[11px] font-bold text-[var(--wp-text)] hover:border-[var(--wp-primary)]"
                      >
                        <Power className="h-3 w-3" />
                        {agt.active ? 'Pause' : 'Activate'}
                      </button>

                      {confirmDeleteId === agt.id ? (
                        <div className="ml-auto flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteAgent(agt.id)}
                            disabled={busy}
                            className="inline-flex h-8 items-center rounded-lg bg-rose-600 px-2.5 text-[11px] font-bold text-white hover:bg-rose-500"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex h-8 items-center rounded-lg border border-[var(--wp-border)] px-2 text-[11px] text-[var(--wp-muted)]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(agt.id)}
                          disabled={busy}
                          className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 text-[11px] font-bold text-rose-400 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== SCREENSHOT REVIEW MODAL ==================== */}
      {reviewing && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/85 p-3 sm:p-5"
          onClick={() => !reviewBusy && setReviewing(null)}
        >
          <div
            className="wp-card max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl p-4 sm:p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--wp-border)] pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-extrabold text-[var(--wp-text)]">
                    Agent Deposit Proof · {reviewing.id}
                  </h3>
                  <span
                    className={`text-xs font-bold capitalize ${
                      reviewing.status === 'approved'
                        ? 'text-[var(--wp-primary)]'
                        : reviewing.status === 'rejected'
                          ? 'text-rose-400'
                          : 'text-amber-400'
                    }`}
                  >
                    {reviewing.status}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-[var(--wp-muted)]">
                  {getCountryByCode(reviewing.country).flag} {reviewing.agentName} ({reviewing.providerName}) ·{' '}
                  {TimeFormatter.statementDate(reviewing.createdAt)}
                </div>
              </div>
              <button
                type="button"
                disabled={reviewBusy}
                onClick={() => setReviewing(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              {/* Screenshot viewer */}
              <div className="md:col-span-7 flex items-center justify-center rounded-xl border border-[var(--wp-border)] bg-black/50 p-2">
                {isSafeImageDataUrl(reviewing.screenshotDataUrl) ? (
                  <img
                    src={reviewing.screenshotDataUrl}
                    alt={`Payment proof ${reviewing.id}`}
                    className="max-h-[60vh] w-auto rounded-lg object-contain"
                  />
                ) : (
                  <div className="py-16 text-xs text-[var(--wp-muted)]">Screenshot image unavailable</div>
                )}
              </div>

              {/* Details & Actions */}
              <div className="md:col-span-5 space-y-3">
                <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]/80 p-3 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--wp-muted)]">Amount</span>
                    <span className="font-extrabold text-[var(--wp-text)] tabular-nums">
                      {reviewing.currency} {reviewing.amount.toLocaleString()} (${reviewing.usdAmount.toFixed(2)})
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--wp-muted)]">User Phone</span>
                    <span className="font-mono font-bold text-[var(--wp-text)]">{reviewing.userPhone}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--wp-muted)]">Sender Name</span>
                    <span className="font-bold text-[var(--wp-text)]">{reviewing.senderName}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--wp-muted)]">Agent Account</span>
                    <span className="font-mono text-[var(--wp-text)]">{reviewing.accountNumberUsed}</span>
                  </div>
                  {reviewing.reference && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--wp-muted)]">Reference</span>
                      <span className="font-mono text-[var(--wp-text)]">{reviewing.reference}</span>
                    </div>
                  )}
                  {reviewing.promoCode && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--wp-muted)]">Promo Code</span>
                      <span className="font-mono text-[var(--wp-primary)]">{reviewing.promoCode}</span>
                    </div>
                  )}
                  {reviewing.note && (
                    <div className="border-t border-[var(--wp-border)] pt-1.5 text-[11px] text-[var(--wp-muted)]">
                      Note: {reviewing.note}
                    </div>
                  )}
                </div>

                {reviewing.status === 'pending' ? (
                  <div className="space-y-3">
                    {/* Approve Block */}
                    <div className="rounded-xl border border-[var(--wp-primary)]/35 bg-[var(--wp-primary)]/8 p-3 space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-primary)]">
                        Approve & Credit Wallet
                      </div>
                      <label className="block text-[11px] text-[var(--wp-muted)]">
                        Credit Amount ({reviewing.currency})
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={creditOverride}
                        onChange={(e) => setCreditOverride(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-xs font-bold text-[var(--wp-text)] tabular-nums outline-none focus:border-[var(--wp-primary)]"
                      />
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => void handleReviewDeposit('approve')}
                        className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--wp-primary)] text-xs font-extrabold text-[var(--wp-primary-fg)] hover:brightness-110 disabled:opacity-60"
                      >
                        {reviewBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        Approve & Credit User
                      </button>
                    </div>

                    {/* Reject / Not Received Block */}
                    <div className="rounded-xl border border-rose-500/35 bg-rose-500/8 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-400">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Reject / Payment Not Received
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {REJECT_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setRejectReason(preset)}
                            className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                              rejectReason === preset
                                ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                                : 'border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Message sent to user (e.g. Payment not received yet, please verify your transfer receipt)..."
                        maxLength={260}
                        className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs text-[var(--wp-text)] outline-none focus:border-rose-400"
                      />
                      <button
                        type="button"
                        disabled={reviewBusy}
                        onClick={() => void handleReviewDeposit('reject')}
                        className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 text-xs font-extrabold text-white hover:bg-rose-500 disabled:opacity-60"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject & Notify User
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]/80 p-3 text-xs space-y-1">
                    <div>
                      <span className="text-[var(--wp-muted)]">Reviewed by: </span>
                      <span className="font-mono text-[var(--wp-text)]">{reviewing.reviewedBy || '—'}</span>
                    </div>
                    {reviewing.reviewedAt && (
                      <div>
                        <span className="text-[var(--wp-muted)]">Reviewed at: </span>
                        <span className="text-[var(--wp-text)]">{TimeFormatter.statementDate(reviewing.reviewedAt)}</span>
                      </div>
                    )}
                    {reviewing.status === 'approved' && (
                      <div className="font-bold text-[var(--wp-primary)]">
                        Credited {reviewing.currency} {(reviewing.creditedAmount ?? reviewing.amount).toLocaleString()}
                      </div>
                    )}
                    {reviewing.status === 'rejected' && reviewing.rejectionReason && (
                      <div className="font-semibold text-rose-300">Message sent: {reviewing.rejectionReason}</div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
