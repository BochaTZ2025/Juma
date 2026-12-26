import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Globe,
  History,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  RECIPIENT_FIELD_LABELS,
  type AgentPayoutRecord,
  type CountryPaymentMethod,
  type ExchangeRateRecord,
  type FeePolicy,
  type InternationalPayoutSetting,
  type RecipientFieldKey,
  type WithdrawalAgent,
  type WithdrawalCountry,
  type WithdrawalFeeRecord,
  type WithdrawalMethodCategory,
  type WithdrawalRecord,
  type WithdrawalStatus,
  type WithdrawalStatusHistoryEntry,
} from '../domain/withdrawalTypes';
import { TimeFormatter } from '../domain/businessLogic';
import { safeReadJson } from '../utils/safeFetch';
import { PaymentLogoBadge } from './PaymentLogoBadge';

interface AdminWithdrawalManagerProps {
  authHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
  onDataChanged?: () => void;
}

type SubTab = 'queue' | 'agents' | 'methods' | 'countries' | 'fx';

interface WithdrawalQueueItem extends WithdrawalRecord {
  history?: WithdrawalStatusHistoryEntry[];
  feeRecord?: WithdrawalFeeRecord | null;
  agentPayoutRecord?: AgentPayoutRecord | null;
}

interface QueueCounts {
  pending: number;
  approved: number;
  processing: number;
  paid: number;
  rejected: number;
  cancelled: number;
  failed: number;
}

interface ActionDialogState {
  withdrawalId: string;
  toStatus: WithdrawalStatus;
  note: string;
  payoutReference: string;
  payoutEvidence: string;
  rejectionReason: string;
  releaseOnFailure: boolean;
}

interface AgentHistoryState {
  agent: WithdrawalAgent;
  withdrawals: WithdrawalRecord[];
  payoutRecords: AgentPayoutRecord[];
  summary: {
    assignedCount: number;
    paidCount: number;
    totalPaidVolume: number;
    totalFeesEarned: number;
  };
}

const METHOD_CATEGORIES: Array<{ value: WithdrawalMethodCategory; label: string }> = [
  { value: 'mobile_money', label: 'Mobile Money' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'local_provider', label: 'Local Payout Provider' },
  { value: 'international_bank', label: 'International Bank Wire' },
  { value: 'international_wallet', label: 'International Wallet' },
];

const ALL_RECIPIENT_FIELDS = Object.keys(RECIPIENT_FIELD_LABELS) as RecipientFieldKey[];

const QUEUE_STATUS_TABS: Array<{ id: WithdrawalStatus; label: string; tone: string }> = [
  { id: 'pending', label: 'Pending', tone: 'text-amber-300' },
  { id: 'approved', label: 'Approved — Awaiting Payment', tone: 'text-sky-300' },
  { id: 'processing', label: 'Processing', tone: 'text-sky-200' },
  { id: 'paid', label: 'Paid', tone: 'text-[#4ef5b0]' },
  { id: 'rejected', label: 'Rejected', tone: 'text-rose-300' },
  { id: 'cancelled', label: 'Cancelled', tone: 'text-rose-200' },
  { id: 'failed', label: 'Failed', tone: 'text-orange-300' },
];

function statusBadge(status: WithdrawalStatus): string {
  switch (status) {
    case 'paid':
      return 'border-[#00D982]/40 bg-[#00D982]/15 text-[#4ef5b0]';
    case 'approved':
    case 'processing':
      return 'border-sky-400/40 bg-sky-500/15 text-sky-300';
    case 'failed':
      return 'border-orange-400/40 bg-orange-500/15 text-orange-300';
    case 'rejected':
    case 'cancelled':
      return 'border-rose-400/40 bg-rose-500/15 text-rose-300';
    default:
      return 'border-amber-400/40 bg-amber-500/15 text-amber-300';
  }
}

export const AdminWithdrawalManager: React.FC<AdminWithdrawalManagerProps> = ({
  authHeaders,
  onToast,
  onDataChanged,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('queue');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [queue, setQueue] = useState<WithdrawalQueueItem[]>([]);
  const [counts, setCounts] = useState<QueueCounts>({
    pending: 0,
    approved: 0,
    processing: 0,
    paid: 0,
    rejected: 0,
    cancelled: 0,
    failed: 0,
  });
  const [scopedAgent, setScopedAgent] = useState<{ id: string; name: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<WithdrawalStatus>('pending');
  const [countryFilter, setCountryFilter] = useState<string>('');
  const [actionDialog, setActionDialog] = useState<ActionDialogState | null>(null);
  const [detailModal, setDetailModal] = useState<WithdrawalQueueItem | null>(null);
  const [agentHistoryModal, setAgentHistoryModal] = useState<AgentHistoryState | null>(null);

  const [countries, setCountries] = useState<WithdrawalCountry[]>([]);
  const [methods, setMethods] = useState<CountryPaymentMethod[]>([]);
  const [agents, setAgents] = useState<WithdrawalAgent[]>([]);
  const [exchangeRates, setExchangeRates] = useState<ExchangeRateRecord[]>([]);
  const [intlSettings, setIntlSettings] = useState<InternationalPayoutSetting | null>(null);
  const [configError, setConfigError] = useState<string>('');

  // Country form
  const [countryForm, setCountryForm] = useState({
    code: '',
    name: '',
    flag: '🌍',
    currency: '',
    enabled: true,
    internationalEnabled: true,
    legalRestricted: false,
    restrictionNote: '',
    defaultProcessingEta: '15–60 min',
  });

  // Method form
  const [methodCountryFilter, setMethodCountryFilter] = useState<string>('');
  const [methodForm, setMethodForm] = useState({
    id: '',
    countryCode: 'TZ',
    name: '',
    providerName: '',
    category: 'mobile_money' as WithdrawalMethodCategory,
    isInternational: false,
    receivingCurrency: 'TZS',
    active: true,
    providerVerified: false,
    percentageFee: '1',
    fixedFee: '0',
    minAmount: '1000',
    maxAmount: '1000000',
    dailyLimit: '5000000',
    processingEta: '15–60 min',
    instructions: '',
    requiredFields: ['accountName', 'phone'] as RecipientFieldKey[],
  });

  // Agent form
  const [agentForm, setAgentForm] = useState({
    id: '',
    name: '',
    country: 'TZ',
    network: 'M-Pesa',
    userId: '',
    phone: '',
    accountNumber: '',
    email: '',
    authorizedCountries: ['TZ'] as string[],
    authorizedMethodIds: [] as string[],
    agentFeePercentage: '0.5',
    agentFixedFee: '0',
    minTxAmount: '1000',
    maxTxAmount: '5000000',
    dailyPayoutLimit: '10000000',
    active: true,
  });

  // FX form
  const [fxForm, setFxForm] = useState({
    baseCurrency: 'TZS',
    quoteCurrency: 'USD',
    rate: '',
    source: 'admin_config' as 'admin_config' | 'verified_feed',
  });

  // Policy & Intl settings draft
  const [intlDraft, setIntlDraft] = useState({
    enabled: true,
    allowCustomerAgentSelection: true,
    defaultFeePolicy: 'absorb_agent_fee' as FeePolicy,
    defaultConversionFeePct: '1.5',
    minUsdEquivalent: '10',
    maxUsdEquivalent: '10000',
    fxSource: 'admin_config' as 'admin_config' | 'verified_feed',
  });

  const loadQueue = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (countryFilter) params.set('country', countryFilter);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const resp = await fetch(`/api/admin/withdrawals/list${qs}`, {
      headers: { ...authHeaders() },
    });
    const data = await safeReadJson<{
      ok?: boolean;
      error?: string;
      withdrawals?: WithdrawalQueueItem[];
      counts?: QueueCounts;
      scopedToAgent?: { id: string; name: string } | null;
    }>(resp);
    if (!resp.ok || !data?.ok) {
      throw new Error(data?.error || 'Could not load withdrawal queue.');
    }
    setQueue(data.withdrawals || []);
    if (data.counts) setCounts(data.counts);
    setScopedAgent(data.scopedToAgent || null);
  }, [authHeaders, statusFilter, countryFilter]);

  const loadConfig = useCallback(async () => {
    const resp = await fetch('/api/admin/withdrawals/config', {
      headers: { ...authHeaders() },
    });
    const data = await safeReadJson<{
      ok?: boolean;
      error?: string;
      countries?: WithdrawalCountry[];
      methods?: CountryPaymentMethod[];
      agents?: WithdrawalAgent[];
      exchangeRates?: ExchangeRateRecord[];
      internationalSettings?: InternationalPayoutSetting;
    }>(resp);
    if (!resp.ok || !data?.ok) {
      if (resp.status === 403) {
        setConfigError('Scoped agent view: configuration settings require Admin or Finance role.');
        return;
      }
      throw new Error(data?.error || 'Could not load withdrawal configuration.');
    }
    setConfigError('');
    setCountries(data.countries || []);
    setMethods(data.methods || []);
    setAgents(data.agents || []);
    setExchangeRates(data.exchangeRates || []);
    if (data.internationalSettings) {
      setIntlSettings(data.internationalSettings);
      setIntlDraft({
        enabled: data.internationalSettings.enabled,
        allowCustomerAgentSelection: data.internationalSettings.allowCustomerAgentSelection !== false,
        defaultFeePolicy: data.internationalSettings.defaultFeePolicy || 'absorb_agent_fee',
        defaultConversionFeePct: String(data.internationalSettings.defaultConversionFeePct),
        minUsdEquivalent: String(data.internationalSettings.minUsdEquivalent),
        maxUsdEquivalent: String(data.internationalSettings.maxUsdEquivalent),
        fxSource: data.internationalSettings.fxSource,
      });
    }
  }, [authHeaders]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([loadQueue(), loadConfig()]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load withdrawal data.');
    } finally {
      setLoading(false);
    }
  }, [loadQueue, loadConfig, onToast]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    void loadQueue().catch((err) => {
      onToast(err instanceof Error ? err.message : 'Failed to filter withdrawals.');
    });
  }, [statusFilter, countryFilter, loadQueue, onToast]);

  const handleTransitionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionDialog) return;
    setBusyId(actionDialog.withdrawalId);
    try {
      const resp = await fetch(`/api/admin/withdrawals/${encodeURIComponent(actionDialog.withdrawalId)}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          toStatus: actionDialog.toStatus,
          note: actionDialog.note || undefined,
          payoutReference: actionDialog.payoutReference || undefined,
          payoutEvidence: actionDialog.payoutEvidence || undefined,
          rejectionReason: actionDialog.rejectionReason || undefined,
          releaseOnFailure: actionDialog.releaseOnFailure,
        }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string; releasedFunds?: boolean }>(resp);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Status update failed.');
      }
      onToast(
        `Withdrawal marked ${actionDialog.toStatus.toUpperCase()}${data.releasedFunds ? ' (reserved funds released once)' : ''}.`
      );
      setActionDialog(null);
      await loadQueue();
      onDataChanged?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const quickTransition = async (wd: WithdrawalQueueItem, toStatus: WithdrawalStatus, note: string) => {
    setBusyId(wd.id);
    try {
      const resp = await fetch(`/api/admin/withdrawals/${encodeURIComponent(wd.id)}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ toStatus, note }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Transition rejected.');
      }
      onToast(`Withdrawal moved to ${toStatus.toUpperCase()}.`);
      await loadQueue();
      onDataChanged?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Transition failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRecoverFailed = async (wd: WithdrawalQueueItem) => {
    setBusyId(wd.id);
    try {
      const resp = await fetch(`/api/admin/withdrawals/${encodeURIComponent(wd.id)}/release-failed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ note: 'Recovered failed payout via admin dashboard.' }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Failed to release reserved funds.');
      }
      onToast('Failed withdrawal recovered — reserved funds released back to wallet once.');
      await loadQueue();
      onDataChanged?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Recovery failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAssignAgent = async (withdrawalId: string, agentId: string) => {
    if (!agentId) return;
    setBusyId(withdrawalId);
    try {
      const resp = await fetch(`/api/admin/withdrawals/${encodeURIComponent(withdrawalId)}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Could not assign agent.');
      }
      onToast('Agent assigned to withdrawal.');
      await loadQueue();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenAgentHistory = async (agentId: string) => {
    setBusyId(agentId);
    try {
      const resp = await fetch(`/api/admin/withdrawals/agents/${encodeURIComponent(agentId)}/history`, {
        headers: { ...authHeaders() },
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string } & AgentHistoryState>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Could not load agent history.');
      setAgentHistoryModal({
        agent: data.agent,
        withdrawals: data.withdrawals || [],
        payoutRecords: data.payoutRecords || [],
        summary: data.summary,
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load agent history.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (agentForm.authorizedCountries.length === 0 || agentForm.authorizedMethodIds.length === 0) {
      onToast('Select at least one authorized country and one payment method.');
      return;
    }
    setBusyId('agent-form');
    try {
      const resp = await fetch('/api/admin/withdrawals/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          id: agentForm.id || undefined,
          name: agentForm.name,
          country: agentForm.country,
          network: agentForm.network,
          userId: agentForm.userId || undefined,
          phone: agentForm.phone,
          accountNumber: agentForm.accountNumber,
          email: agentForm.email || undefined,
          authorizedCountries: agentForm.authorizedCountries,
          authorizedMethodIds: agentForm.authorizedMethodIds,
          agentFeePercentage: Number(agentForm.agentFeePercentage || 0),
          agentFixedFee: Number(agentForm.agentFixedFee || 0),
          minTxAmount: Number(agentForm.minTxAmount || 0),
          maxTxAmount: Number(agentForm.maxTxAmount || 0),
          dailyPayoutLimit: Number(agentForm.dailyPayoutLimit || 0),
          active: agentForm.active,
        }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Could not save agent.');
      onToast(`Withdrawal Agent ${agentForm.name} saved.`);
      setAgentForm({
        id: '',
        name: '',
        country: 'TZ',
        network: 'M-Pesa',
        userId: '',
        phone: '',
        accountNumber: '',
        email: '',
        authorizedCountries: ['TZ'],
        authorizedMethodIds: [],
        agentFeePercentage: '0.5',
        agentFixedFee: '0',
        minTxAmount: '1000',
        maxTxAmount: '5000000',
        dailyPayoutLimit: '10000000',
        active: true,
      });
      await loadConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save agent.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAgentActive = async (agent: WithdrawalAgent) => {
    setBusyId(agent.id);
    try {
      const resp = await fetch('/api/admin/withdrawals/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ ...agent, active: !agent.active }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Could not update agent.');
      onToast(`${agent.name} ${!agent.active ? 'activated' : 'deactivated'}.`);
      await loadConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update agent.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleCountry = async (country: WithdrawalCountry, patch: Partial<WithdrawalCountry>) => {
    setBusyId(country.code);
    try {
      const resp = await fetch(`/api/admin/withdrawals/countries/${encodeURIComponent(country.code)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(patch),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Country update failed.');
      onToast(`${country.name} updated.`);
      await loadConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Country update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCountry = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('country-form');
    try {
      const resp = await fetch('/api/admin/withdrawals/countries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          code: countryForm.code,
          name: countryForm.name,
          flag: countryForm.flag,
          currency: countryForm.currency,
          enabled: countryForm.enabled,
          internationalEnabled: countryForm.internationalEnabled,
          legalRestricted: countryForm.legalRestricted,
          restrictionNote: countryForm.restrictionNote || undefined,
          defaultProcessingEta: countryForm.defaultProcessingEta,
        }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Could not save country.');
      onToast(`Country ${countryForm.code.toUpperCase()} saved.`);
      setCountryForm({
        code: '',
        name: '',
        flag: '🌍',
        currency: '',
        enabled: true,
        internationalEnabled: true,
        legalRestricted: false,
        restrictionNote: '',
        defaultProcessingEta: '15–60 min',
      });
      await loadConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save country.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleMethod = async (method: CountryPaymentMethod, patch: Partial<CountryPaymentMethod>) => {
    setBusyId(method.id);
    try {
      const resp = await fetch(`/api/admin/withdrawals/methods/${encodeURIComponent(method.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(patch),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Method update failed.');
      onToast(`${method.name} updated.`);
      await loadConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Method update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('method-form');
    try {
      const resp = await fetch('/api/admin/withdrawals/methods', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          id: methodForm.id || undefined,
          countryCode: methodForm.countryCode,
          name: methodForm.name,
          providerName: methodForm.providerName || methodForm.name,
          category: methodForm.category,
          isInternational: methodForm.isInternational || methodForm.category.startsWith('international_'),
          receivingCurrency: methodForm.receivingCurrency,
          active: methodForm.active,
          providerVerified: methodForm.providerVerified,
          percentageFee: Number(methodForm.percentageFee || 0),
          fixedFee: Number(methodForm.fixedFee || 0),
          minAmount: Number(methodForm.minAmount || 0),
          maxAmount: Number(methodForm.maxAmount || 0),
          dailyLimit: Number(methodForm.dailyLimit || 0),
          processingEta: methodForm.processingEta,
          instructions: methodForm.instructions,
          requiredFields: methodForm.requiredFields,
        }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Could not save method.');
      onToast(`Method ${methodForm.name} saved.`);
      setMethodForm((prev) => ({ ...prev, id: '', name: '', providerName: '', instructions: '' }));
      await loadConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save method.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveFxRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('fx-form');
    try {
      const resp = await fetch('/api/admin/withdrawals/exchange-rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          baseCurrency: fxForm.baseCurrency,
          quoteCurrency: fxForm.quoteCurrency,
          rate: Number(fxForm.rate),
          source: fxForm.source,
        }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Could not save exchange rate.');
      onToast(`Recorded FX rate ${fxForm.baseCurrency.toUpperCase()}/${fxForm.quoteCurrency.toUpperCase()} = ${fxForm.rate}.`);
      setFxForm((prev) => ({ ...prev, rate: '' }));
      await loadConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save exchange rate.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveIntlSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('intl-form');
    try {
      const resp = await fetch('/api/admin/withdrawals/international-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          enabled: intlDraft.enabled,
          allowCustomerAgentSelection: intlDraft.allowCustomerAgentSelection,
          defaultFeePolicy: intlDraft.defaultFeePolicy,
          defaultConversionFeePct: Number(intlDraft.defaultConversionFeePct || 0),
          minUsdEquivalent: Number(intlDraft.minUsdEquivalent || 0),
          maxUsdEquivalent: Number(intlDraft.maxUsdEquivalent || 0),
          fxSource: intlDraft.fxSource,
        }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(resp);
      if (!resp.ok || !data?.ok) throw new Error(data?.error || 'Could not update policy settings.');
      onToast('Withdrawal policy & international settings updated.');
      await loadConfig();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update settings.');
    } finally {
      setBusyId(null);
    }
  };

  const filteredMethods = useMemo(
    () => (methodCountryFilter ? methods.filter((m) => m.countryCode === methodCountryFilter) : methods),
    [methods, methodCountryFilter]
  );

  const eligibleAgentsFor = useCallback(
    (wd: WithdrawalQueueItem) =>
      agents.filter(
        (a) =>
          a.active &&
          (a.authorizedCountries.includes(wd.countryCode) || a.authorizedCountries.includes('*')) &&
          (a.authorizedMethodIds.includes(wd.methodId) || a.authorizedMethodIds.includes('*'))
      ),
    [agents]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#00D982]/30 bg-[#00D982]/10 text-[#4ef5b0]">
            <Globe className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-black tracking-tight text-white">Withdrawal Management & FX</h2>
            <p className="text-xs text-[var(--wp-muted)]">
              {scopedAgent
                ? `Scoped Agent View: ${scopedAgent.name} — assigned authorized payouts only`
                : 'Every withdrawal starts Pending · Strict workflow · Scoped agents · Immutable fee & FX records'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white hover:border-[#00D982]/40 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'queue', label: 'Withdrawal Queue', count: counts.pending, icon: <Clock className="h-3.5 w-3.5" /> },
            { id: 'agents', label: 'Withdrawal Agents', count: agents.filter((a) => a.active).length, icon: <UserCheck className="h-3.5 w-3.5" /> },
            { id: 'methods', label: 'Methods', count: methods.filter((m) => m.active).length, icon: <Building2 className="h-3.5 w-3.5" /> },
            { id: 'countries', label: 'Countries', count: countries.filter((c) => c.enabled).length, icon: <Globe className="h-3.5 w-3.5" /> },
            { id: 'fx', label: 'FX & Fee Policy', icon: <ArrowRightLeft className="h-3.5 w-3.5" /> },
          ] as Array<{ id: SubTab; label: string; count?: number; icon: React.ReactNode }>
        ).map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                active
                  ? 'border-[#00D982]/50 bg-[#00D982]/15 text-[#4ef5b0]'
                  : 'border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:border-white/25 hover:text-white'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {typeof t.count === 'number' && <span className="tabular-nums opacity-80">({t.count})</span>}
            </button>
          );
        })}
      </div>

      {configError && subTab !== 'queue' && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs font-semibold text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{configError}</span>
        </div>
      )}

      {/* ==================== QUEUE WITH EXACT 6 REQUIRED TABS (+ FAILED) ==================== */}
      {subTab === 'queue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {QUEUE_STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                    active
                      ? 'border-[#00D982]/55 bg-[#00D982]/15 text-white'
                      : 'border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:border-white/20 hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`tabular-nums ${tab.tone}`}>({counts[tab.id]})</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
            >
              <option value="">All countries</option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.flag} {c.name} ({c.code})
                </option>
              ))}
            </select>
            {countryFilter && (
              <button
                type="button"
                onClick={() => setCountryFilter('')}
                className="rounded-lg border border-white/15 px-2.5 py-2 text-xs font-bold text-[var(--wp-muted)] hover:text-white"
              >
                Clear country
              </button>
            )}
          </div>

          {queue.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--wp-border)] bg-[var(--wp-surface)] p-8 text-center text-sm text-[var(--wp-muted)]">
              No withdrawal requests in <strong>{QUEUE_STATUS_TABS.find((t) => t.id === statusFilter)?.label}</strong>.
            </div>
          ) : (
            <div className="space-y-3">
              {queue.map((wd) => {
                const isBusy = busyId === wd.id;
                const assignable = eligibleAgentsFor(wd);
                return (
                  <div
                    key={wd.id}
                    className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base">{wd.countryFlag}</span>
                          <PaymentLogoBadge provider={wd.methodName} size="xs" />
                          <span className="text-sm font-black text-white">{wd.methodName}</span>
                          <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase ${statusBadge(wd.status)}`}>
                            {wd.status}
                          </span>
                          {wd.isInternational && (
                            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                              International
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--wp-muted)]">
                          Ref: <span className="font-mono font-bold text-[#4ef5b0]">{wd.withdrawalRef || wd.id}</span> ·{' '}
                          Customer: <strong className="text-white/90">{wd.customerName || '—'}</strong> ({wd.userId}) ·{' '}
                          <span className="text-white/85">{wd.userPhone}</span> · {TimeFormatter.ticketTime(wd.createdAt)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-black tabular-nums text-[#4ef5b0]">
                          Net: {wd.receivingCurrency} {wd.netAmountReceived.toLocaleString()}
                        </div>
                        <div className="text-[11px] tabular-nums text-[var(--wp-muted)]">
                          Requested: {wd.originalCurrency} {wd.originalAmount.toLocaleString()} · Fee:{' '}
                          {wd.withdrawalFeeOriginal.toLocaleString()}
                          {wd.agentFeeOriginal ? ` · Agent fee: ${wd.agentFeeOriginal.toLocaleString()}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {Object.entries(wd.recipientDetails || {}).map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-white/90"
                        >
                          <span className="text-[var(--wp-muted)]">{RECIPIENT_FIELD_LABELS[k as RecipientFieldKey]?.label || k}: </span>
                          <span className="font-semibold">{v}</span>
                        </div>
                      ))}
                    </div>

                    {(wd.payoutReference || wd.rejectionReason) && (
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px]">
                        {wd.payoutReference && (
                          <div>
                            <span className="text-[var(--wp-muted)]">Payout Ref: </span>
                            <span className="font-mono font-bold text-[#4ef5b0]">{wd.payoutReference}</span>
                            {wd.payoutEvidence && <span className="ml-2 text-white/75">({wd.payoutEvidence})</span>}
                          </div>
                        )}
                        {wd.rejectionReason && (
                          <div className="text-rose-300">
                            <span className="font-bold">Rejection Reason: </span>
                            {wd.rejectionReason}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {!scopedAgent && ['pending', 'approved', 'processing'].includes(wd.status) && (
                          <select
                            value={wd.assignedAgentId || ''}
                            disabled={isBusy}
                            onChange={(e) => void handleAssignAgent(wd.id, e.target.value)}
                            className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-[11px] font-bold text-white"
                          >
                            <option value="">
                              {assignable.length > 0 ? 'Assign authorized agent…' : 'No eligible agent'}
                            </option>
                            {assignable.map((ag) => (
                              <option key={ag.id} value={ag.id}>
                                {ag.name} ({ag.network || ag.country})
                              </option>
                            ))}
                          </select>
                        )}
                        {wd.assignedAgentName && (
                          <span className="text-[11px] text-[var(--wp-muted)]">
                            Agent: <strong className="text-white/90">{wd.assignedAgentName}</strong>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailModal(wd)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-bold text-white/85 hover:border-[#00D982]/40"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View Request
                        </button>
                        {wd.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void quickTransition(wd, 'approved', 'Approved — awaiting payment processing')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#00D982]/40 bg-[#00D982]/15 px-3 py-1.5 text-xs font-extrabold text-[#4ef5b0] hover:bg-[#00D982]/25 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setActionDialog({
                                  withdrawalId: wd.id,
                                  toStatus: 'rejected',
                                  note: '',
                                  payoutReference: '',
                                  payoutEvidence: '',
                                  rejectionReason: '',
                                  releaseOnFailure: true,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-extrabold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </>
                        )}
                        {wd.status === 'approved' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void quickTransition(wd, 'processing', 'Started payout transfer')}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-extrabold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                            >
                              Mark Processing
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setActionDialog({
                                  withdrawalId: wd.id,
                                  toStatus: 'cancelled',
                                  note: '',
                                  payoutReference: '',
                                  payoutEvidence: '',
                                  rejectionReason: '',
                                  releaseOnFailure: true,
                                })
                              }
                              className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-extrabold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                            >
                              Cancel & Release
                            </button>
                          </>
                        )}
                        {wd.status === 'processing' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setActionDialog({
                                  withdrawalId: wd.id,
                                  toStatus: 'paid',
                                  note: '',
                                  payoutReference: '',
                                  payoutEvidence: '',
                                  rejectionReason: '',
                                  releaseOnFailure: false,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[#00D982]/50 bg-[#00D982]/20 px-3 py-1.5 text-xs font-extrabold text-[#4ef5b0] hover:bg-[#00D982]/30 disabled:opacity-50"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Mark Paid
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setActionDialog({
                                  withdrawalId: wd.id,
                                  toStatus: 'failed',
                                  note: '',
                                  payoutReference: '',
                                  payoutEvidence: '',
                                  rejectionReason: '',
                                  releaseOnFailure: true,
                                })
                              }
                              className="rounded-lg border border-orange-400/40 bg-orange-500/15 px-3 py-1.5 text-xs font-extrabold text-orange-300 hover:bg-orange-500/25 disabled:opacity-50"
                            >
                              Mark Failed
                            </button>
                          </>
                        )}
                        {wd.status === 'failed' && wd.fundsReserved && !wd.fundsReleased && !wd.fundsPaidOut && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRecoverFailed(wd)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#00D982]/40 bg-[#00D982]/15 px-3 py-1.5 text-xs font-extrabold text-[#4ef5b0] disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Recover Funds
                          </button>
                        )}
                      </div>
                    </div>

                    {actionDialog?.withdrawalId === wd.id && (
                      <form
                        onSubmit={handleTransitionSubmit}
                        className="rounded-xl border border-[#00D982]/30 bg-[var(--wp-bg)] p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black uppercase text-white">
                            Confirm transition → {actionDialog.toStatus}
                          </span>
                          <button type="button" onClick={() => setActionDialog(null)} className="text-[var(--wp-muted)] hover:text-white">
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        {actionDialog.toStatus === 'paid' && (
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              required
                              placeholder="Provider Payout Reference / Receipt ID *"
                              value={actionDialog.payoutReference}
                              onChange={(e) =>
                                setActionDialog((d) => (d ? { ...d, payoutReference: e.target.value } : d))
                              }
                              className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2 text-xs text-white"
                            />
                            <input
                              type="text"
                              placeholder="Receipt URL or verification note (optional)"
                              value={actionDialog.payoutEvidence}
                              onChange={(e) =>
                                setActionDialog((d) => (d ? { ...d, payoutEvidence: e.target.value } : d))
                              }
                              className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2 text-xs text-white"
                            />
                          </div>
                        )}
                        {actionDialog.toStatus === 'rejected' && (
                          <input
                            type="text"
                            required
                            placeholder="Rejection reason (required, shown to customer) *"
                            value={actionDialog.rejectionReason}
                            onChange={(e) =>
                              setActionDialog((d) => (d ? { ...d, rejectionReason: e.target.value } : d))
                            }
                            className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2 text-xs text-white"
                          />
                        )}
                        {actionDialog.toStatus === 'failed' && (
                          <label className="flex items-center gap-2 text-xs text-white/90">
                            <input
                              type="checkbox"
                              checked={actionDialog.releaseOnFailure}
                              onChange={(e) =>
                                setActionDialog((d) => (d ? { ...d, releaseOnFailure: e.target.checked } : d))
                              }
                            />
                            Release reserved funds back to customer wallet immediately (uncheck to recover later)
                          </label>
                        )}
                        <input
                          type="text"
                          placeholder="Internal audit note (optional)"
                          value={actionDialog.note}
                          onChange={(e) => setActionDialog((d) => (d ? { ...d, note: e.target.value } : d))}
                          className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2 text-xs text-white"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setActionDialog(null)}
                            className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-[var(--wp-muted)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={isBusy}
                            className="rounded-lg bg-[#00D982] px-3.5 py-1.5 text-xs font-black text-black disabled:opacity-50"
                          >
                            {isBusy ? 'Saving…' : `Confirm ${actionDialog.toStatus.toUpperCase()}`}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================== WITHDRAWAL AGENTS ==================== */}
      {subTab === 'agents' && !configError && (
        <div className="space-y-4">
          <form onSubmit={handleSaveAgent} className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-[#4ef5b0]">
                <UserCheck className="h-4 w-4" />
                {agentForm.id ? `Edit Withdrawal Agent (${agentForm.id})` : 'Add Withdrawal Agent'}
              </div>
              {agentForm.id && (
                <button
                  type="button"
                  onClick={() =>
                    setAgentForm({
                      id: '',
                      name: '',
                      country: 'TZ',
                      network: 'M-Pesa',
                      userId: '',
                      phone: '',
                      accountNumber: '',
                      email: '',
                      authorizedCountries: ['TZ'],
                      authorizedMethodIds: [],
                      agentFeePercentage: '0.5',
                      agentFixedFee: '0',
                      minTxAmount: '1000',
                      maxTxAmount: '5000000',
                      dailyPayoutLimit: '10000000',
                      active: true,
                    })
                  }
                  className="text-[11px] font-bold text-[var(--wp-muted)] hover:text-white"
                >
                  Cancel edit
                </button>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <input
                type="text"
                required
                placeholder="Agent Name *"
                value={agentForm.name}
                onChange={(e) => setAgentForm((f) => ({ ...f, name: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <select
                value={agentForm.country}
                onChange={(e) => setAgentForm((f) => ({ ...f, country: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              >
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.name} ({c.code})
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Primary Network (e.g. M-Pesa)"
                value={agentForm.network}
                onChange={(e) => setAgentForm((f) => ({ ...f, network: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="Private Phone (never public)"
                value={agentForm.phone}
                onChange={(e) => setAgentForm((f) => ({ ...f, phone: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="Private Account No. (admin only)"
                value={agentForm.accountNumber}
                onChange={(e) => setAgentForm((f) => ({ ...f, accountNumber: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="Agent User ID (optional)"
                value={agentForm.userId}
                onChange={(e) => setAgentForm((f) => ({ ...f, userId: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="email"
                placeholder="Email (optional)"
                value={agentForm.email}
                onChange={(e) => setAgentForm((f) => ({ ...f, email: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                step="0.05"
                placeholder="Agent Fee %"
                value={agentForm.agentFeePercentage}
                onChange={(e) => setAgentForm((f) => ({ ...f, agentFeePercentage: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Agent Fixed Fee"
                value={agentForm.agentFixedFee}
                onChange={(e) => setAgentForm((f) => ({ ...f, agentFixedFee: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                placeholder="Min Tx Amount"
                value={agentForm.minTxAmount}
                onChange={(e) => setAgentForm((f) => ({ ...f, minTxAmount: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                placeholder="Max Tx Amount"
                value={agentForm.maxTxAmount}
                onChange={(e) => setAgentForm((f) => ({ ...f, maxTxAmount: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                placeholder="Daily Payout Capacity"
                value={agentForm.dailyPayoutLimit}
                onChange={(e) => setAgentForm((f) => ({ ...f, dailyPayoutLimit: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--wp-muted)]">Authorized Countries:</div>
              <div className="flex flex-wrap gap-1.5">
                {countries.map((c) => {
                  const sel = agentForm.authorizedCountries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() =>
                        setAgentForm((f) => ({
                          ...f,
                          authorizedCountries: sel
                            ? f.authorizedCountries.filter((x) => x !== c.code)
                            : [...f.authorizedCountries, c.code],
                        }))
                      }
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                        sel
                          ? 'border-[#00D982]/40 bg-[#00D982]/15 text-[#4ef5b0]'
                          : 'border-white/10 text-[var(--wp-muted)]'
                      }`}
                    >
                      {c.flag} {c.code}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--wp-muted)]">Authorized Payment Networks / Methods:</div>
              <div className="flex flex-wrap gap-1.5">
                {methods.map((m) => {
                  const sel = agentForm.authorizedMethodIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setAgentForm((f) => ({
                          ...f,
                          authorizedMethodIds: sel
                            ? f.authorizedMethodIds.filter((x) => x !== m.id)
                            : [...f.authorizedMethodIds, m.id],
                        }))
                      }
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                        sel
                          ? 'border-sky-400/40 bg-sky-500/15 text-sky-300'
                          : 'border-white/10 text-[var(--wp-muted)]'
                      }`}
                    >
                      {m.countryCode}: {m.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-white/90">
                <input
                  type="checkbox"
                  checked={agentForm.active}
                  onChange={(e) => setAgentForm((f) => ({ ...f, active: e.target.checked }))}
                />
                Active
              </label>
              <button
                type="submit"
                disabled={busyId === 'agent-form'}
                className="rounded-lg bg-[#00D982] px-4 py-1.5 text-xs font-black text-black disabled:opacity-50"
              >
                {agentForm.id ? 'Update Agent' : 'Save Agent'}
              </button>
            </div>
          </form>

          {agents.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--wp-border)] bg-[var(--wp-surface)] p-6 text-center text-xs text-[var(--wp-muted)]">
              No withdrawal agents configured yet. Requests remain in Admin/Finance queue until agents are added.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {agents.map((ag) => (
                <div
                  key={ag.id}
                  className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-black text-white">{ag.name}</div>
                      <div className="font-mono text-[10px] text-[var(--wp-muted)]">
                        ID: {ag.id} · {ag.country || 'TZ'} · {ag.network || 'Multi-network'}
                      </div>
                      <div className="text-[11px] text-white/80">
                        {ag.phone || '—'} {ag.accountNumber ? `· Acct: ${ag.accountNumber}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === ag.id}
                      onClick={() => void handleToggleAgentActive(ag)}
                      className={`rounded-lg border px-2.5 py-1 text-[10px] font-extrabold ${
                        ag.active
                          ? 'border-[#00D982]/40 bg-[#00D982]/15 text-[#4ef5b0]'
                          : 'border-white/15 bg-white/5 text-[var(--wp-muted)]'
                      }`}
                    >
                      {ag.active ? 'Active' : 'Inactive'}
                    </button>
                  </div>
                  <div className="text-[11px] text-[var(--wp-muted)]">
                    Agent Fee: <strong className="text-white">{ag.agentFeePercentage ?? 0}% + {(ag.agentFixedFee ?? 0).toLocaleString()}</strong> · Tx:{' '}
                    {(ag.minTxAmount ?? 0).toLocaleString()}–{(ag.maxTxAmount ?? 0).toLocaleString()}
                  </div>
                  <div className="text-[11px] text-[var(--wp-muted)]">
                    Daily: <strong className="text-white">{ag.dailyPaidOut.toLocaleString()}</strong> / {ag.dailyPayoutLimit.toLocaleString()} ·
                    Total Fees Earned: <strong className="text-[#4ef5b0]">{(ag.totalAgentFeesEarned ?? 0).toLocaleString()}</strong>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setAgentForm({
                          id: ag.id,
                          name: ag.name,
                          country: ag.country || 'TZ',
                          network: ag.network || '',
                          userId: ag.userId || '',
                          phone: ag.phone || '',
                          accountNumber: ag.accountNumber || '',
                          email: ag.email || '',
                          authorizedCountries: ag.authorizedCountries,
                          authorizedMethodIds: ag.authorizedMethodIds,
                          agentFeePercentage: String(ag.agentFeePercentage ?? 0),
                          agentFixedFee: String(ag.agentFixedFee ?? 0),
                          minTxAmount: String(ag.minTxAmount ?? 0),
                          maxTxAmount: String(ag.maxTxAmount ?? 0),
                          dailyPayoutLimit: String(ag.dailyPayoutLimit ?? 0),
                          active: ag.active,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[10px] font-bold text-white/90 hover:border-[#00D982]/40"
                    >
                      <Edit3 className="h-3 w-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busyId === ag.id}
                      onClick={() => void handleOpenAgentHistory(ag.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1 text-[10px] font-bold text-sky-300"
                    >
                      <History className="h-3 w-3" />
                      History & Fees
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== METHODS ==================== */}
      {subTab === 'methods' && !configError && (
        <div className="space-y-4">
          <form onSubmit={handleSaveMethod} className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-[#4ef5b0]">
                <Plus className="h-4 w-4" />
                {methodForm.id ? `Edit Method (${methodForm.id})` : 'Add Payment Method'}
              </div>
              {methodForm.id && (
                <button
                  type="button"
                  onClick={() => setMethodForm((f) => ({ ...f, id: '', name: '', providerName: '', instructions: '' }))}
                  className="text-[11px] font-bold text-[var(--wp-muted)] hover:text-white"
                >
                  Cancel edit
                </button>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <select
                value={methodForm.countryCode}
                onChange={(e) => setMethodForm((f) => ({ ...f, countryCode: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              >
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.name} ({c.code})
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Method Name (e.g. M-Pesa)"
                value={methodForm.name}
                onChange={(e) => setMethodForm((f) => ({ ...f, name: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="Provider Name"
                value={methodForm.providerName}
                onChange={(e) => setMethodForm((f) => ({ ...f, providerName: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <select
                value={methodForm.category}
                onChange={(e) =>
                  setMethodForm((f) => ({
                    ...f,
                    category: e.target.value as WithdrawalMethodCategory,
                    isInternational: e.target.value.startsWith('international_'),
                  }))
                }
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              >
                {METHOD_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Receiving Currency"
                value={methodForm.receivingCurrency}
                onChange={(e) => setMethodForm((f) => ({ ...f, receivingCurrency: e.target.value.toUpperCase() }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                step="0.05"
                placeholder="Customer % Fee"
                value={methodForm.percentageFee}
                onChange={(e) => setMethodForm((f) => ({ ...f, percentageFee: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Customer Fixed Fee"
                value={methodForm.fixedFee}
                onChange={(e) => setMethodForm((f) => ({ ...f, fixedFee: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="Processing ETA"
                value={methodForm.processingEta}
                onChange={(e) => setMethodForm((f) => ({ ...f, processingEta: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                placeholder="Min Amount"
                value={methodForm.minAmount}
                onChange={(e) => setMethodForm((f) => ({ ...f, minAmount: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                placeholder="Max Amount"
                value={methodForm.maxAmount}
                onChange={(e) => setMethodForm((f) => ({ ...f, maxAmount: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                placeholder="Daily Limit"
                value={methodForm.dailyLimit}
                onChange={(e) => setMethodForm((f) => ({ ...f, dailyLimit: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="Processing instructions"
                value={methodForm.instructions}
                onChange={(e) => setMethodForm((f) => ({ ...f, instructions: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="text-[11px] font-bold text-[var(--wp-muted)]">Required Fields:</span>
              {ALL_RECIPIENT_FIELDS.map((fk) => {
                const selected = methodForm.requiredFields.includes(fk);
                return (
                  <button
                    key={fk}
                    type="button"
                    onClick={() =>
                      setMethodForm((f) => ({
                        ...f,
                        requiredFields: selected
                          ? f.requiredFields.filter((x) => x !== fk)
                          : [...f.requiredFields, fk],
                      }))
                    }
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                      selected
                        ? 'border-[#00D982]/40 bg-[#00D982]/15 text-[#4ef5b0]'
                        : 'border-white/10 text-[var(--wp-muted)]'
                    }`}
                  >
                    {fk}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-white/90">
              <div className="flex gap-4">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={methodForm.active}
                    onChange={(e) => setMethodForm((f) => ({ ...f, active: e.target.checked }))}
                  />
                  Active
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={methodForm.providerVerified}
                    onChange={(e) => setMethodForm((f) => ({ ...f, providerVerified: e.target.checked }))}
                  />
                  Provider Verified
                </label>
              </div>
              <button
                type="submit"
                disabled={busyId === 'method-form'}
                className="rounded-lg bg-[#00D982] px-4 py-1.5 text-xs font-black text-black disabled:opacity-50"
              >
                {methodForm.id ? 'Update Method' : 'Save Method'}
              </button>
            </div>
          </form>

          <select
            value={methodCountryFilter}
            onChange={(e) => setMethodCountryFilter(e.target.value)}
            className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
          >
            <option value="">All countries ({methods.length})</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.name} ({c.code})
              </option>
            ))}
          </select>

          <div className="space-y-2">
            {filteredMethods.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3"
              >
                <div className="flex items-center gap-3">
                  <PaymentLogoBadge provider={m.name} size="sm" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-black text-white">
                        {m.countryCode}
                      </span>
                      <span className="text-sm font-black text-white">{m.name}</span>
                      {m.isInternational && (
                        <span className="rounded-full border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                          International
                        </span>
                      )}
                      {!m.providerVerified && (
                        <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          Unverified
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--wp-muted)]">
                      {m.providerName} · <strong className="text-white/90">{m.receivingCurrency}</strong> · Fee:{' '}
                      {m.percentageFee}% + {m.fixedFee} · {m.minAmount.toLocaleString()}–{m.maxAmount.toLocaleString()} · Daily:{' '}
                      {m.dailyLimit.toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setMethodForm({
                        id: m.id,
                        countryCode: m.countryCode,
                        name: m.name,
                        providerName: m.providerName,
                        category: m.category,
                        isInternational: m.isInternational,
                        receivingCurrency: m.receivingCurrency,
                        active: m.active,
                        providerVerified: m.providerVerified,
                        percentageFee: String(m.percentageFee),
                        fixedFee: String(m.fixedFee),
                        minAmount: String(m.minAmount),
                        maxAmount: String(m.maxAmount),
                        dailyLimit: String(m.dailyLimit),
                        processingEta: m.processingEta,
                        instructions: m.instructions,
                        requiredFields: m.requiredFields,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white/90"
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => void handleToggleMethod(m, { active: !m.active })}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-extrabold ${
                      m.active
                        ? 'border-[#00D982]/40 bg-[#00D982]/15 text-[#4ef5b0]'
                        : 'border-white/15 bg-white/5 text-[var(--wp-muted)]'
                    }`}
                  >
                    {m.active ? 'Active' : 'Inactive'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== COUNTRIES ==================== */}
      {subTab === 'countries' && !configError && (
        <div className="space-y-4">
          <form onSubmit={handleSaveCountry} className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-[#4ef5b0]">
              <Plus className="h-4 w-4" /> Add / Update Country
            </div>
            <div className="grid gap-2 sm:grid-cols-5">
              <input
                type="text"
                required
                placeholder="ISO (e.g. TZ)"
                value={countryForm.code}
                onChange={(e) => setCountryForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              />
              <input
                type="text"
                required
                placeholder="Country Name"
                value={countryForm.name}
                onChange={(e) => setCountryForm((f) => ({ ...f, name: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              />
              <input
                type="text"
                placeholder="Flag emoji"
                value={countryForm.flag}
                onChange={(e) => setCountryForm((f) => ({ ...f, flag: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Currency (e.g. TZS)"
                value={countryForm.currency}
                onChange={(e) => setCountryForm((f) => ({ ...f, currency: e.target.value.toUpperCase() }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              />
              <input
                type="text"
                placeholder="Default ETA"
                value={countryForm.defaultProcessingEta}
                onChange={(e) => setCountryForm((f) => ({ ...f, defaultProcessingEta: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-white/90">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={countryForm.enabled}
                  onChange={(e) => setCountryForm((f) => ({ ...f, enabled: e.target.checked }))}
                />
                Enabled
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={countryForm.internationalEnabled}
                  onChange={(e) => setCountryForm((f) => ({ ...f, internationalEnabled: e.target.checked }))}
                />
                International Allowed
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={countryForm.legalRestricted}
                  onChange={(e) => setCountryForm((f) => ({ ...f, legalRestricted: e.target.checked }))}
                />
                Legal Restricted
              </label>
              <input
                type="text"
                placeholder="Restriction note (optional)"
                value={countryForm.restrictionNote}
                onChange={(e) => setCountryForm((f) => ({ ...f, restrictionNote: e.target.value }))}
                className="min-w-[200px] flex-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-1.5 text-xs text-white"
              />
              <button
                type="submit"
                disabled={busyId === 'country-form'}
                className="rounded-lg bg-[#00D982] px-4 py-1.5 text-xs font-black text-black disabled:opacity-50"
              >
                Save Country
              </button>
            </div>
          </form>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {countries.map((c) => (
              <div
                key={c.code}
                className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3.5 space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xl">{c.flag}</span>
                  <div>
                    <div className="text-sm font-black text-white">{c.name}</div>
                    <div className="text-[11px] text-[var(--wp-muted)]">
                      {c.code} · {c.currency} · {c.defaultProcessingEta}
                    </div>
                  </div>
                </div>
                {c.restrictionNote && <div className="text-[10px] text-amber-300">{c.restrictionNote}</div>}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={busyId === c.code}
                    onClick={() => void handleToggleCountry(c, { enabled: !c.enabled })}
                    className={`rounded-lg border px-2.5 py-1 text-[10px] font-extrabold ${
                      c.enabled
                        ? 'border-[#00D982]/40 bg-[#00D982]/15 text-[#4ef5b0]'
                        : 'border-white/15 bg-white/5 text-[var(--wp-muted)]'
                    }`}
                  >
                    {c.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === c.code}
                    onClick={() => void handleToggleCountry(c, { internationalEnabled: !c.internationalEnabled })}
                    className={`rounded-lg border px-2.5 py-1 text-[10px] font-extrabold ${
                      c.internationalEnabled
                        ? 'border-sky-400/40 bg-sky-500/15 text-sky-300'
                        : 'border-white/15 bg-white/5 text-[var(--wp-muted)]'
                    }`}
                  >
                    Intl: {c.internationalEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === c.code}
                    onClick={() => void handleToggleCountry(c, { legalRestricted: !c.legalRestricted })}
                    className={`rounded-lg border px-2.5 py-1 text-[10px] font-extrabold ${
                      c.legalRestricted
                        ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                        : 'border-white/15 bg-white/5 text-[var(--wp-muted)]'
                    }`}
                  >
                    {c.legalRestricted ? 'Restricted' : 'Allowed'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ==================== FX & FEE POLICY ==================== */}
      {subTab === 'fx' && !configError && (
        <div className="space-y-4">
          <form onSubmit={handleSaveIntlSettings} className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-black uppercase tracking-wider text-[#4ef5b0]">
                Withdrawal Policy & International Settings
              </div>
              {intlSettings && (
                <span className="text-[10px] text-[var(--wp-muted)]">
                  Updated by {intlSettings.updatedBy} · {TimeFormatter.ticketTime(intlSettings.updatedAt)}
                </span>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <label className="space-y-1 text-[11px] text-[var(--wp-muted)]">
                <span>Explicit Fee Policy</span>
                <select
                  value={intlDraft.defaultFeePolicy}
                  onChange={(e) =>
                    setIntlDraft((d) => ({ ...d, defaultFeePolicy: e.target.value as FeePolicy }))
                  }
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
                >
                  <option value="absorb_agent_fee">Platform absorbs agent fee (no double charge)</option>
                  <option value="pass_through_agent_fee">Pass agent fee through to customer</option>
                </select>
              </label>
              <label className="space-y-1 text-[11px] text-[var(--wp-muted)]">
                <span>FX Conversion Fee (%)</span>
                <input
                  type="number"
                  step="0.05"
                  value={intlDraft.defaultConversionFeePct}
                  onChange={(e) => setIntlDraft((d) => ({ ...d, defaultConversionFeePct: e.target.value }))}
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
                />
              </label>
              <label className="space-y-1 text-[11px] text-[var(--wp-muted)]">
                <span>Min / Max USD Equivalent</span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    value={intlDraft.minUsdEquivalent}
                    onChange={(e) => setIntlDraft((d) => ({ ...d, minUsdEquivalent: e.target.value }))}
                    className="w-1/2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2 py-2 text-xs font-bold text-white"
                  />
                  <input
                    type="number"
                    value={intlDraft.maxUsdEquivalent}
                    onChange={(e) => setIntlDraft((d) => ({ ...d, maxUsdEquivalent: e.target.value }))}
                    className="w-1/2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2 py-2 text-xs font-bold text-white"
                  />
                </div>
              </label>
              <label className="space-y-1 text-[11px] text-[var(--wp-muted)]">
                <span>FX Rate Source</span>
                <select
                  value={intlDraft.fxSource}
                  onChange={(e) =>
                    setIntlDraft((d) => ({ ...d, fxSource: e.target.value as 'admin_config' | 'verified_feed' }))
                  }
                  className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
                >
                  <option value="admin_config">Admin Configured</option>
                  <option value="verified_feed">Verified Feed</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-4 text-xs text-white/90">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={intlDraft.enabled}
                    onChange={(e) => setIntlDraft((d) => ({ ...d, enabled: e.target.checked }))}
                  />
                  Enable International Withdrawals
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={intlDraft.allowCustomerAgentSelection}
                    onChange={(e) => setIntlDraft((d) => ({ ...d, allowCustomerAgentSelection: e.target.checked }))}
                  />
                  Allow Customer Agent Selection
                </label>
              </div>
              <button
                type="submit"
                disabled={busyId === 'intl-form'}
                className="rounded-lg bg-[#00D982] px-4 py-1.5 text-xs font-black text-black disabled:opacity-50"
              >
                Save Policy
              </button>
            </div>
          </form>

          <form onSubmit={handleSaveFxRate} className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
            <div className="text-xs font-black uppercase tracking-wider text-[#4ef5b0]">
              Record Exchange Rate (Append-Only Audit)
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <input
                type="text"
                required
                placeholder="Base (e.g. TZS)"
                value={fxForm.baseCurrency}
                onChange={(e) => setFxForm((f) => ({ ...f, baseCurrency: e.target.value.toUpperCase() }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              />
              <input
                type="text"
                required
                placeholder="Quote (e.g. USD)"
                value={fxForm.quoteCurrency}
                onChange={(e) => setFxForm((f) => ({ ...f, quoteCurrency: e.target.value.toUpperCase() }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              />
              <input
                type="number"
                required
                step="0.000001"
                placeholder="Rate (1 base = X quote)"
                value={fxForm.rate}
                onChange={(e) => setFxForm((f) => ({ ...f, rate: e.target.value }))}
                className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-bold text-white"
              />
              <button
                type="submit"
                disabled={busyId === 'fx-form'}
                className="rounded-lg bg-[#00D982] px-4 py-2 text-xs font-black text-black disabled:opacity-50"
              >
                Record Rate
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-[10px] uppercase tracking-wider text-[var(--wp-muted)]">
                <tr>
                  <th className="px-4 py-2.5">Pair</th>
                  <th className="px-4 py-2.5">Rate</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5">Set By</th>
                  <th className="px-4 py-2.5">Effective At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {exchangeRates.slice(0, 40).map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-black text-white">
                      {r.baseCurrency}/{r.quoteCurrency}
                    </td>
                    <td className="px-4 py-2 font-mono tabular-nums text-[#4ef5b0]">{r.rate}</td>
                    <td className="px-4 py-2 text-[var(--wp-muted)]">{r.source}</td>
                    <td className="px-4 py-2 text-[var(--wp-muted)]">{r.setBy}</td>
                    <td className="px-4 py-2 text-[var(--wp-muted)]">{TimeFormatter.ticketTime(r.effectiveAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== FULL REQUEST DETAIL MODAL ==================== */}
      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#00D982]/35 bg-[#0c1210] p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#4ef5b0]">Full Withdrawal Record</div>
                <div className="font-mono text-base font-black text-white">
                  {detailModal.withdrawalRef || detailModal.id}
                </div>
              </div>
              <button type="button" onClick={() => setDetailModal(null)} className="text-[var(--wp-muted)] hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3 space-y-1.5">
                <div className="text-[10px] font-bold uppercase text-[var(--wp-muted)]">Customer & Destination</div>
                <div>Name: <strong className="text-white">{detailModal.customerName || '—'}</strong></div>
                <div>ID: <span className="font-mono text-white/85">{detailModal.userId}</span></div>
                <div>Phone: <span className="text-white/85">{detailModal.userPhone}</span></div>
                <div>Method: <strong className="text-white">{detailModal.countryFlag} {detailModal.methodName}</strong></div>
                {Object.entries(detailModal.recipientDetails || {}).map(([k, v]) => (
                  <div key={k}>
                    {RECIPIENT_FIELD_LABELS[k as RecipientFieldKey]?.label || k}:{' '}
                    <span className="font-mono font-bold text-white">{v}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3 space-y-1.5">
                <div className="text-[10px] font-bold uppercase text-[var(--wp-muted)]">Locked Financial & Fee Snapshot</div>
                <div>Requested: <strong className="tabular-nums text-white">{detailModal.originalCurrency} {detailModal.originalAmount.toLocaleString()}</strong></div>
                <div>Fee Policy: <span className="font-mono text-white/90">{detailModal.feePolicy || 'absorb_agent_fee'}</span></div>
                <div>Customer Fee: <span className="tabular-nums text-amber-300">{detailModal.withdrawalFeeOriginal.toLocaleString()} ({detailModal.percentageFeePct}% + {detailModal.fixedFeeOriginal})</span></div>
                <div>Agent Fee: <span className="tabular-nums text-white/85">{(detailModal.agentFeeOriginal ?? 0).toLocaleString()} ({detailModal.agentFeeChargedToCustomer ? 'charged to customer' : 'platform absorbed'})</span></div>
                <div>FX Rate: <span className="font-mono text-white">1 {detailModal.originalCurrency} = {detailModal.exchangeRateUsed} {detailModal.receivingCurrency}</span></div>
                <div>Net Payout: <strong className="tabular-nums text-[#4ef5b0]">{detailModal.receivingCurrency} {detailModal.netAmountReceived.toLocaleString()}</strong></div>
                <div>Funds State: <strong className="text-white">{detailModal.fundsPaidOut ? 'Paid Out (Debited)' : detailModal.fundsReleased ? 'Released (Refunded)' : 'Reserved'}</strong></div>
              </div>
            </div>

            {detailModal.agentPayoutRecord && (
              <div className="rounded-xl border border-[#00D982]/25 bg-[#00D982]/10 p-3 text-xs space-y-1">
                <div className="text-[10px] font-bold uppercase text-[#4ef5b0]">Agent Payout Record</div>
                <div>
                  Agent: <strong>{detailModal.agentPayoutRecord.agentName}</strong> · Ref:{' '}
                  <span className="font-mono text-white">{detailModal.agentPayoutRecord.payoutReference}</span> · Fee Earned:{' '}
                  <strong>{detailModal.agentPayoutRecord.currency} {detailModal.agentPayoutRecord.agentFeeEarned.toLocaleString()}</strong> · Confirmed by:{' '}
                  {detailModal.agentPayoutRecord.confirmedBy}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3 space-y-1.5">
              <div className="text-[10px] font-bold uppercase text-[var(--wp-muted)]">Immutable Status Audit History</div>
              {(detailModal.history || []).map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 py-1.5 text-[11px] last:border-b-0">
                  <div>
                    <span className="font-bold text-white uppercase">
                      {h.fromStatus ? `${h.fromStatus} → ` : ''}
                      {h.toStatus}
                    </span>
                    <span className="ml-2 text-[var(--wp-muted)]">{h.note}</span>
                    {h.evidenceRef && <span className="ml-2 font-mono text-[#4ef5b0]">[{h.evidenceRef}]</span>}
                  </div>
                  <div className="text-[10px] text-[var(--wp-muted)]">
                    {h.actorRole} ({h.actorPhone}) · {TimeFormatter.ticketTime(h.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== AGENT HISTORY & FEES MODAL ==================== */}
      {agentHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-sky-400/35 bg-[#0c1210] p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">Agent Transaction History</div>
                <div className="text-base font-black text-white">{agentHistoryModal.agent.name}</div>
              </div>
              <button type="button" onClick={() => setAgentHistoryModal(null)} className="text-[var(--wp-muted)] hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
              <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3">
                <div className="text-[10px] text-[var(--wp-muted)]">Assigned</div>
                <div className="text-lg font-black text-white">{agentHistoryModal.summary.assignedCount}</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3">
                <div className="text-[10px] text-[var(--wp-muted)]">Paid Out</div>
                <div className="text-lg font-black text-[#4ef5b0]">{agentHistoryModal.summary.paidCount}</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3">
                <div className="text-[10px] text-[var(--wp-muted)]">Paid Volume</div>
                <div className="text-sm font-black tabular-nums text-white">{agentHistoryModal.summary.totalPaidVolume.toLocaleString()}</div>
              </div>
              <div className="rounded-xl border border-white/10 bg-[var(--wp-bg)] p-3">
                <div className="text-[10px] text-[var(--wp-muted)]">Total Fees Earned</div>
                <div className="text-sm font-black tabular-nums text-[#4ef5b0]">{agentHistoryModal.summary.totalFeesEarned.toLocaleString()}</div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase text-[var(--wp-muted)]">Payout Records</div>
              {agentHistoryModal.payoutRecords.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-[var(--wp-muted)]">
                  No completed agent payouts recorded yet.
                </div>
              ) : (
                agentHistoryModal.payoutRecords.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[var(--wp-bg)] px-3 py-2 text-xs">
                    <div>
                      <span className="font-mono font-bold text-[#4ef5b0]">{p.payoutReference}</span> · {p.currency}{' '}
                      {p.grossAmount.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-[var(--wp-muted)]">
                      Fee earned: <strong className="text-white">{p.agentFeeEarned.toLocaleString()}</strong> ·{' '}
                      {TimeFormatter.ticketTime(p.createdAt)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
