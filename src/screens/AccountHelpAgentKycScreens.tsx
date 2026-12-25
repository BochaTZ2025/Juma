import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  ChevronRight,
  Copy,
  Crown,
  Eye,
  Gift,
  HelpCircle,
  Laptop,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  Phone,
  Receipt,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Wallet,
} from 'lucide-react';
import { localEngine } from '../data/localEngine';
import { readServerToken } from '../data/storage';
import { CountryHelper, CurrencyConverter, MoneyFormatter, TimeFormatter, getCountryByCode } from '../domain/businessLogic';
import { validateKycDocumentFormat } from '../domain/jackpotAndPromos';
import { Lang, type OddsFormat, isSessionAdmin } from '../domain/types';
import { useApp } from '../state/AppContext';
import { safeReadJson, safeReadJsonOrNull } from '../utils/safeFetch';
import { UserSupportChat } from '../components/ProfessionalSupportChat';

interface ServerSessionRow {
  sessionId: string;
  deviceLabel: string;
  ipMask: string;
  createdAt: string;
  lastActiveAt: string;
  revoked: boolean;
  isCurrent?: boolean;
}

interface SupportTicketRow {
  id: string;
  userPhone: string;
  subject: string;
  category: string;
  status: 'open' | 'answered' | 'closed';
  messages: Array<{ sender: 'user' | 'agent'; text: string; createdAt: string }>;
  createdAt: string;
  updatedAt: string;
}

export const AccountScreen: React.FC = () => {
  const {
    session,
    wallet,
    bets,
    vouchers,
    kycInfo,
    securitySettings,
    updateSecuritySettings,
    oddsFormat,
    setOddsFormat,
    highContrastOdds,
    setHighContrastOdds,
    pushAlertsEnabled,
    togglePushAlerts,
    lang,
    signOut,
    deleteAccount,
    navigate,
    showToast,
  } = useApp();
  const sw = lang === Lang.SW;

  const [pinDraft, setPinDraft] = useState(securitySettings.securityPin);
  const [sessions, setSessions] = useState<ServerSessionRow[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);

  const loadSessions = useCallback(async () => {
    const token = readServerToken();
    if (!token) {
      setSessionsLoaded(true);
      return;
    }
    try {
      const res = await fetch('/api/auth/sessions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await safeReadJson<{ sessions?: ServerSessionRow[] }>(res);
        setSessions(data.sessions ?? []);
      }
    } catch {
      // ignore offline
    } finally {
      setSessionsLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (session) loadSessions();
  }, [session, loadSessions]);

  const handleRevokeSession = async (sessionId: string) => {
    const token = readServerToken();
    if (!token) return;
    try {
      const res = await fetch('/api/auth/sessions/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ sessionId }),
      });
      if (res.ok) {
        setSessions((prev) => prev.map((s) => (s.sessionId === sessionId ? { ...s, revoked: true } : s)));
        showToast(sw ? 'Kifaa kimeondolewa' : 'Device session revoked');
      }
    } catch {
      showToast(sw ? 'Imeshindikana kuondoa kifaa' : 'Failed to revoke session');
    }
  };

  if (!session) {
    return (
      <div className="mx-auto max-w-md px-4 py-10 space-y-5 text-center">
        <div className="wp-card rounded-2xl border-[var(--wp-primary)]/25 bg-gradient-to-br from-[#142019] via-[#0F1813] to-[#080D0B] p-6 text-white space-y-4">
          <h1 className="text-xl font-black">{sw ? 'Akaunti ya WinPari' : 'WinPari Account'}</h1>
          <p className="text-xs text-[#9BAAA1]">
            {sw
              ? 'Ingia au jiunge katika nchi na sarafu yako upate Welcome Free Bet + Bonasi 100%!'
              : 'Sign in or join with your country & currency for a Welcome Free Bet + 100% Bonus!'}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => navigate('auth?mode=login')}
              className="wp-btn-primary min-h-[44px] rounded-xl py-3 text-xs"
            >
              {sw ? 'INGIA' : 'LOG IN'}
            </button>
            <button
              type="button"
              onClick={() => navigate('auth?mode=register')}
              className="wp-btn-secondary min-h-[44px] rounded-xl py-3 text-xs font-black"
            >
              {sw ? 'JIUNGE SASA' : 'JOIN NOW'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const admin = isSessionAdmin(session);
  const country = getCountryByCode(session.country);
  const instantLimitLocal = CurrencyConverter.convertFromTzs(
    kycInfo.kycStatus === 'verified' ? 250_000 : 25_000,
    session.currency
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-3 py-4 pb-28 lg:pb-10">
      {/* Account Hero */}
      <div className="wp-card rounded-2xl border-[var(--wp-primary)]/25 bg-gradient-to-br from-[#142019] via-[#0F1813] to-[#080D0B] p-4 sm:p-5 text-white space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs text-[#9BAAA1]">
              {country.flag} {country.countryName} · {session.currency}
            </div>
            <div className="text-lg font-black">{CountryHelper.formatDisplayPhone(session.phone)}</div>
          </div>
          <span className="rounded-lg border border-[#00D982]/30 bg-[#00D982]/12 px-3 py-1 text-[11px] font-extrabold text-[#20F59A]">
            KYC: {kycInfo.kycStatus.toUpperCase()}
          </span>
        </div>

        {/* Country-Specific Trust & Protection Statement */}
        <div className="rounded-xl border border-[#00D982]/25 bg-[#0C1410]/80 p-3 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-black text-[#20F59A]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{CountryHelper.trustedBadge(session.country, lang)}</span>
          </div>
          <p className="text-[11px] leading-relaxed text-[#CBD5E1]">
            {CountryHelper.trustedStatement(session.country, session.currency, lang)}
          </p>
          <div className="flex flex-wrap justify-between gap-2 pt-1 text-[11px] text-[#9BAAA1]">
            <span>Weekly Cashback: <strong className="text-white">5%</strong></span>
            <span>Instant Payout: <strong className="text-[#20F59A] wp-tabular">{MoneyFormatter.money(instantLimitLocal, session.currency)}</strong></span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-white/8 bg-[#0C1410]/90 p-3">
            <div className="text-[11px] text-[#9BAAA1]">{sw ? 'Salio' : 'Balance'}</div>
            <div className="text-base font-black text-[#20F59A] wp-tabular">
              {MoneyFormatter.money(wallet?.balance ?? 0, session.currency)}
            </div>
          </div>
          <div className="rounded-xl border border-white/8 bg-[#0C1410]/90 p-3">
            <div className="text-[11px] text-[#9BAAA1]">{sw ? 'Tiketi / Free Bets' : 'Tickets / Free Bets'}</div>
            <div className="text-base font-black text-[#EAB308] wp-tabular">
              {bets.length} · {vouchers.filter((v) => !v.used).length} FB
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => navigate('wallet?tab=deposit')}
            className="wp-btn-primary flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs"
          >
            <Wallet className="h-4 w-4" />
            {sw ? 'Weka Pesa' : 'Deposit'}
          </button>
          <button
            type="button"
            onClick={() => navigate('wallet?tab=withdraw')}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/6 py-2.5 text-xs font-extrabold text-white transition hover:bg-white/10"
          >
            {sw ? 'Toa Pesa' : 'Withdraw'}
          </button>
        </div>
      </div>

      {/* Menu Links */}
      <div className="wp-card divide-y divide-[var(--wp-border)] overflow-hidden rounded-2xl">
        {[
          { label: sw ? 'Bets Zangu & Cash Out' : 'My Bets & Cash Out', icon: Receipt, onClick: () => navigate('my-bets') },
          { label: 'Super Jackpot 13/17', icon: Crown, onClick: () => navigate('jackpot') },
          { label: sw ? `Uthibitisho wa KYC (${kycInfo.kycStatus})` : `KYC Verification (${kycInfo.kycStatus})`, icon: ShieldCheck, onClick: () => navigate('kyc') },
          { label: sw ? 'Wakala & Kamisheni' : 'Agent & Referral Program', icon: Users, onClick: () => navigate('agent') },
          { label: sw ? 'Ofa na Zawadi' : 'Promotions & Cashback', icon: Gift, onClick: () => navigate('promotions') },
          { label: sw ? 'Msaada na Live Support Tickets' : 'Help & Support Tickets', icon: HelpCircle, onClick: () => navigate('help') },
          ...(admin
            ? [{ label: 'Admin Console (Staff Only)', icon: ShieldCheck, onClick: () => navigate('admin') }]
            : []),
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-bold hover:bg-[var(--wp-surface-variant)]"
            >
              <span className="flex items-center gap-3">
                <Icon className="h-4 w-4 text-[var(--wp-success)]" />
                {item.label}
              </span>
              <ChevronRight className="h-4 w-4 text-[var(--wp-muted)]" />
            </button>
          );
        })}
      </div>

      {/* Betting Display & Alerts Preferences (#32, #34, #40) */}
      <div className="wp-card rounded-2xl p-4 space-y-3">
        <div className="text-sm font-black">{sw ? 'Mpangilio wa Muonekano na Taarifa' : 'Display & Alert Preferences'}</div>

        <div>
          <div className="mb-1.5 text-xs font-bold text-[var(--wp-muted)]">{sw ? 'Aina ya Odds' : 'Odds Format'}</div>
          <div className="grid grid-cols-3 gap-2">
            {([
              { id: 'decimal' as OddsFormat, label: 'Decimal (2.10)' },
              { id: 'fractional' as OddsFormat, label: 'Fractional (11/10)' },
              { id: 'american' as OddsFormat, label: 'American (+110)' },
            ]).map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                onClick={() => {
                  setOddsFormat(fmt.id);
                  showToast(`Odds format: ${fmt.id}`);
                }}
                className={`rounded-lg border py-2 text-[11px] font-extrabold ${
                  oddsFormat === fmt.id
                    ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/15 text-[var(--wp-success)]'
                    : 'border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-muted)]'
                }`}
              >
                {fmt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-xl bg-[var(--wp-bg)] px-3 py-2.5 text-xs font-bold">
          <span className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-[#EAB308]" />
            {sw ? 'High Contrast Odds (Mwonekano Mkali)' : 'High Contrast Odds'}
          </span>
          <input
            type="checkbox"
            checked={highContrastOdds}
            onChange={(e) => setHighContrastOdds(e.target.checked)}
            className="h-4 w-4 accent-[#16A34A]"
          />
        </label>

        <div className="flex items-center justify-between rounded-xl bg-[var(--wp-bg)] px-3 py-2.5 text-xs font-bold">
          <span className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-[#22C55E]" />
            {sw ? 'Arifa za Magoli & Ushindi' : 'Goal & Settlement Push Alerts'}
          </span>
          <button
            type="button"
            onClick={() => void togglePushAlerts()}
            className={`min-h-[34px] rounded-lg px-3 py-1 text-[11px] font-black transition ${
              pushAlertsEnabled
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)]'
            }`}
          >
            {pushAlertsEnabled ? (sw ? 'IMEWASHWA' : 'ENABLED') : sw ? 'WASHA' : 'ENABLE'}
          </button>
        </div>
      </div>

      {/* Security PIN Lock */}
      <div className="wp-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Lock className="h-4 w-4 text-[var(--wp-gold)]" />
            {sw ? 'Usalama wa Pochi (PIN ya tarakimu 4)' : 'Wallet Lock (4-Digit Security PIN)'}
          </div>
          <input
            type="checkbox"
            checked={securitySettings.lockWalletAndBets}
            onChange={(e) =>
              updateSecuritySettings({
                ...securitySettings,
                lockWalletAndBets: e.target.checked,
              })
            }
            className="h-4 w-4 accent-[#16A34A]"
          />
        </div>
        <div className="flex gap-2">
          <input
            type="password"
            maxLength={4}
            value={pinDraft}
            onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder={sw ? 'PIN ya tarakimu 4' : '4-digit PIN'}
            className="flex-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={pinDraft.length !== 4}
            onClick={() => {
              updateSecuritySettings({
                ...securitySettings,
                pinEnabled: true,
                securityPin: pinDraft,
              });
              showToast(sw ? 'Security PIN imehifadhiwa' : 'Security PIN saved');
            }}
            className="wp-btn-primary min-h-[40px] rounded-lg px-4 py-2 text-xs disabled:opacity-50"
          >
            {sw ? 'Hifadhi' : 'Save'}
          </button>
        </div>
      </div>

      {/* Active Device Sessions (#20) */}
      <div className="wp-card rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-bold">
            <Laptop className="h-4 w-4 text-[#38BDF8]" />
            {sw ? 'Vifaa Vilivyoingia' : 'Active Device Sessions'}
          </span>
          <button
            type="button"
            onClick={() => void loadSessions()}
            className="text-[11px] font-bold text-[var(--wp-success)] hover:underline"
          >
            Refresh
          </button>
        </div>
        {!sessionsLoaded ? (
          <p className="text-xs text-[var(--wp-muted)]">{sw ? 'Inapakia vifaa…' : 'Loading sessions…'}</p>
        ) : sessions.length === 0 ? (
          <p className="text-xs text-[var(--wp-muted)]">{sw ? 'Hakuna rekodi ya vifaa vya server bado.' : 'No active server device sessions recorded yet.'}</p>
        ) : (
          <div className="space-y-2">
            {sessions.map((s) => (
              <div key={s.sessionId} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--wp-bg)] p-2.5 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-bold">
                    {s.deviceLabel} {s.isCurrent ? (sw ? '· (Kifaa Hiki)' : '· (This Device)') : ''}
                  </div>
                  <div className="text-[11px] text-[var(--wp-muted)]">
                    IP: {s.ipMask} · {TimeFormatter.statementDate(s.lastActiveAt)}
                  </div>
                </div>
                {s.revoked ? (
                  <span className="shrink-0 rounded bg-[#EF4444]/15 px-2 py-0.5 text-[10px] font-bold text-[#EF4444]">
                    Revoked
                  </span>
                ) : !s.isCurrent ? (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSession(s.sessionId)}
                    className="shrink-0 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1 text-[11px] font-bold text-[#EF4444]"
                  >
                    Revoke
                  </button>
                ) : (
                  <span className="shrink-0 rounded bg-[#16A34A]/20 px-2 py-0.5 text-[10px] font-bold text-[#22C55E]">
                    Active
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={signOut}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] py-3 text-xs font-extrabold"
        >
          <LogOut className="h-4 w-4" />
          {sw ? 'Toka' : 'Log Out'}
        </button>
        <button
          type="button"
          onClick={() => {
            deleteAccount();
            showToast(sw ? 'Akaunti imefutwa' : 'Account deleted');
          }}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 py-3 text-xs font-extrabold text-[#EF4444]"
        >
          <Trash2 className="h-4 w-4" />
          {sw ? 'Futa Akaunti' : 'Delete Account'}
        </button>
      </div>
    </div>
  );
};

export const HelpScreen: React.FC = () => {
  const { session, siteSettings, lang, setVerifyModalOpen, showToast } = useApp();
  const sw = lang === Lang.SW;
  const phone = (siteSettings.supportPhone || '').trim();
  const email = (siteSettings.supportEmail || 'support@winpari.com').trim();
  const digits = phone.replace(/\D/g, '');
  const wa = digits.startsWith('0') ? `255${digits.slice(1)}` : digits;

  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('payments');
  const [message, setMessage] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  const loadTickets = useCallback(async () => {
    try {
      const uid = session?.userId || 'guest';
      const token = readServerToken();
      const res = await fetch(`/api/support/tickets?userId=${encodeURIComponent(uid)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await safeReadJson<{ tickets?: SupportTicketRow[] }>(res);
        setTickets(data.tickets ?? []);
      }
    } catch {
      // ignore offline
    }
  }, [session?.userId]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setSending(true);
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: session?.userId || 'guest',
          userPhone: session?.phone || 'Guest',
          subject: subject.trim(),
          category,
          message: message.trim(),
        }),
      });
      const data = await safeReadJson<{ ticket?: SupportTicketRow; error?: string }>(res);
      if (!res.ok || !data.ticket) throw new Error(data.error || (sw ? 'Imeshindikana' : 'Failed to open ticket'));
      setTickets((prev) => [data.ticket!, ...prev]);
      setSubject('');
      setMessage('');
      showToast(sw ? `Tiketi #${data.ticket.id} imefunguliwa!` : `Ticket #${data.ticket.id} opened!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Failed');
    } finally {
      setSending(false);
    }
  };

  const replyTicket = async (id: string) => {
    const text = (replyDrafts[id] || '').trim();
    if (!text) return;
    const token = readServerToken();
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(id)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ message: text }),
      });
      const data = await safeReadJson<{ ticket?: SupportTicketRow }>(res);
      if (res.ok && data.ticket) {
        setTickets((prev) => prev.map((t) => (t.id === id ? data.ticket! : t)));
        setReplyDrafts((prev) => ({ ...prev, [id]: '' }));
      }
    } catch {
      showToast(sw ? 'Imeshindikana kutuma jibu' : 'Failed to send reply');
    }
  };

  const faqs = [
    {
      q: sw ? 'Ninawekaje pesa kwenye WinPari?' : 'How do I deposit money?',
      a: sw
        ? 'Nenda Pochi -> Weka Pesa, chagua sarafu yako na uthibitishe kupitia Mastercard / Visa au Mobile Money (Tanzania & Uganda).'
        : 'Go to Wallet -> Deposit, choose your amount and confirm via Mastercard / Visa or Mobile Money (Tanzania & Uganda).',
    },
    {
      q: sw ? 'Cash Out inafanyaje kazi?' : 'How does Cash Out work?',
      a: sw
        ? 'Kwenye tiketi zinazoendelea (Pending), bonyeza kitufe cha njano cha Cash Out kufunga faida yako kabla mechi hazijaisha.'
        : 'On pending tickets without lost legs, click the yellow Cash Out button to lock profit early.',
    },
    {
      q: sw ? 'Nahakikije tiketi ya mtu mwingine?' : 'How can I verify a bet ticket?',
      a: sw
        ? 'Tumia Verify Bet kuweka Verification Code ya herufi 13 kuona uhalali wa tiketi.'
        : 'Open Verify Bet and enter the 13-character Verification Code to check ticket authenticity.',
    },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-3 py-4 pb-28 lg:pb-10">
      <h1 className="text-lg font-black">{sw ? 'Msaada na Huduma kwa Wateja' : 'Help & Support Center'}</h1>

      <div className={`grid gap-2.5 ${phone ? 'grid-cols-3' : 'grid-cols-1'}`}>
        {phone && wa && (
          <a
            href={`https://wa.me/${wa}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 text-xs font-bold hover:border-[#16A34A]"
          >
            <MessageCircle className="h-5 w-5 text-[#22C55E]" />
            WhatsApp
          </a>
        )}
        {phone && (
          <a
            href={`tel:${phone}`}
            className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 text-xs font-bold hover:border-[#16A34A]"
          >
            <Phone className="h-5 w-5 text-[#EAB308]" />
            {phone}
          </a>
        )}
        <a
          href={`mailto:${email}`}
          className="flex flex-col items-center gap-1.5 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 text-xs font-bold hover:border-[#16A34A]"
        >
          <Mail className="h-5 w-5 text-[#38BDF8]" />
          {email}
        </a>
      </div>

      <button
        type="button"
        onClick={() => setVerifyModalOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#EAB308] py-3 text-xs font-black text-[#2D1B06]"
      >
        <ShieldCheck className="h-4 w-4" />
        {sw ? 'Hakiki Tiketi' : 'Verify Bet Slip'}
      </button>

      {/* Professional Live Support Chat */}
      <UserSupportChat
        sw={sw}
        tickets={tickets}
        subject={subject}
        setSubject={setSubject}
        category={category}
        setCategory={setCategory}
        message={message}
        setMessage={setMessage}
        sending={sending}
        onSubmitTicket={submitTicket}
        replyDrafts={replyDrafts}
        setReplyDrafts={setReplyDrafts}
        onReplyTicket={replyTicket}
      />

      <div className="space-y-2.5">
        {faqs.map((f) => (
          <div
            key={f.q}
            className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-1.5"
          >
            <div className="text-sm font-bold">{f.q}</div>
            <p className="text-xs text-[var(--wp-muted)]">{f.a}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

export const AgentScreen: React.FC = () => {
  const { lang, session, navigate, refreshAll, showToast } = useApp();
  const sw = lang === Lang.SW;
  const agent = localEngine.getAgentDashboard();
  const [customCode, setCustomCode] = useState('');
  const [serverStats, setServerStats] = useState<{ registrations: number; depositingUsers: number } | null>(null);

  useEffect(() => {
    const token = readServerToken();
    if (!session || !agent.isAgent || !token) return;
    fetch('/api/agent/stats', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? safeReadJsonOrNull<{ ok?: boolean; registrations?: number; depositingUsers?: number }>(r) : null))
      .then((d: { ok?: boolean; registrations?: number; depositingUsers?: number } | null) => {
        if (d?.ok) {
          setServerStats({
            registrations: Number(d.registrations || 0),
            depositingUsers: Number(d.depositingUsers || 0),
          });
        }
      })
      .catch(() => {});
  }, [session, agent.isAgent]);

  if (!session) {
    return (
      <div className="mx-auto max-w-md px-4 py-12 text-center space-y-4">
        <h1 className="text-xl font-black">{sw ? 'Mpango wa Wakala' : 'Agent & Referral Program'}</h1>
        <button
          type="button"
          onClick={() => navigate('auth?mode=login')}
          className="wp-btn-primary min-h-[44px] rounded-xl px-6 py-3 text-sm"
        >
          {sw ? 'INGIA KWANZA' : 'LOG IN FIRST'}
        </button>
      </div>
    );
  }

  const shareReferral = async () => {
    const shareText = `Join WinPari with my promo code ${agent.promoCode} and get a Welcome Free Bet + 100% Bonus in your currency! ${agent.referralUrl || ''}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'WinPari Referral Invite',
          text: shareText,
          url: agent.referralUrl || undefined,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    navigator.clipboard?.writeText(shareText);
    showToast(sw ? 'Kiungo cha mwaliko kimenakiliwa!' : 'Referral invite link copied!');
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-3 py-4 pb-28 lg:pb-10">
      <button
        type="button"
        onClick={() => navigate('account')}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--wp-muted)]"
      >
        <ArrowLeft className="h-4 w-4" />
        {sw ? 'Akaunti' : 'Account'}
      </button>

      <h1 className="text-lg font-black">{sw ? 'Dashibodi ya Wakala' : 'Agent Dashboard'}</h1>

      {!agent.isAgent ? (
        <div className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-5 space-y-3">
          <p className="text-sm font-bold">
            {sw
              ? 'Pata kamisheni ya hadi 25% kwa kila rafiki anayejisajili na kuweka amana kwa promo code yako!'
              : 'Earn up to 25% commission for every player who joins and deposits with your promo code!'}
          </p>
          <input
            type="text"
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
            placeholder={sw ? 'Promo code yako (mf. DARWIN)' : 'Your promo code (e.g. DARWIN)'}
            className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2.5 text-sm"
          />
          <button
            type="button"
            onClick={() => {
              const code = localEngine.activateAgentPromo(customCode);
              refreshAll();
              showToast(sw ? `Promo Code imeamilishwa: ${code}` : `Promo Code activated: ${code}`);
            }}
            className="wp-btn-primary min-h-[44px] w-full rounded-xl py-3 text-xs"
          >
            {sw ? 'WASHA AKAUNTI YA WAKALA' : 'ACTIVATE AGENT ACCOUNT'}
          </button>
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
            <div className="text-xs text-[var(--wp-muted)]">
              Promo Code · Commission {agent.commissionPct}%
            </div>
            <div className="flex items-center justify-between">
              <span className="text-2xl font-black text-[var(--wp-success)]">{agent.promoCode}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void shareReferral()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#EAB308] px-3 py-2 text-xs font-black text-[#2D1B06]"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  {sw ? 'Shiriki' : 'Share'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(agent.promoCode);
                    showToast(sw ? `Imenakiliwa: ${agent.promoCode}` : `Copied: ${agent.promoCode}`);
                  }}
                  className="rounded-lg bg-[var(--wp-surface-variant)] p-2"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
            {agent.referralUrl && (
              <div className="flex items-center justify-between rounded-lg bg-[var(--wp-bg)] px-3 py-2 text-xs">
                <span className="truncate">{agent.referralUrl}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(agent.referralUrl!);
                    showToast(sw ? 'Referral link imenakiliwa' : 'Referral link copied');
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {[
              { k: sw ? 'Waliosajiliwa' : 'Registered Players', v: String(Math.max(agent.registrations, serverStats?.registrations ?? 0)) },
              { k: sw ? 'Waliodeposit' : 'Depositing Users', v: String(Math.max(agent.depositingUsers, serverStats?.depositingUsers ?? 0)) },
              { k: sw ? 'Inayosubiri' : 'Pending Commission', v: MoneyFormatter.money(agent.commissionPending, session.currency) },
              { k: sw ? 'Iliyoidhinishwa' : 'Approved Commission', v: MoneyFormatter.money(agent.commissionApproved, session.currency) },
            ].map((s) => (
              <div
                key={s.k}
                className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3"
              >
                <div className="text-[11px] text-[var(--wp-muted)]">{s.k}</div>
                <div className="mt-0.5 text-base font-black">{s.v}</div>
              </div>
            ))}
          </div>

          {/* Referral Reward Tiers */}
          <div className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2 text-xs">
            <div className="font-black">{sw ? 'Viwango vya Kamisheni ya Wakala' : 'Agent Commission Tiers'}</div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-[var(--wp-bg)] p-2.5">
                <div className="font-black text-[#EAB308]">15%</div>
                <div className="text-[10px] text-[var(--wp-muted)]">1–10 Players</div>
              </div>
              <div className="rounded-lg bg-[var(--wp-bg)] p-2.5">
                <div className="font-black text-[#22C55E]">20%</div>
                <div className="text-[10px] text-[var(--wp-muted)]">11–50 Players</div>
              </div>
              <div className="rounded-lg bg-[var(--wp-bg)] p-2.5">
                <div className="font-black text-[#38BDF8]">25%</div>
                <div className="text-[10px] text-[var(--wp-muted)]">50+ Active Players</div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export const KycScreen: React.FC = () => {
  const { lang, kycInfo, navigate, refreshAll, showToast } = useApp();
  const sw = lang === Lang.SW;
  const [docType, setDocType] = useState<'national_id' | 'passport' | 'driving_licence'>('national_id');
  const [docNumber, setDocNumber] = useState('');
  const [frontPreview, setFrontPreview] = useState<string | null>(null);
  const [backPreview, setBackPreview] = useState<string | null>(null);

  const canSubmit = kycInfo.kycStatus === 'not_verified' || kycInfo.kycStatus === 'rejected';
  const formatCheck = docNumber.trim() ? validateKycDocumentFormat(docType, docNumber) : null;

  const readFileAsDataUrl = (file: File, cb: (url: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') cb(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-4 pb-28 min-h-[82vh]">
      <button
        type="button"
        onClick={() => navigate('account')}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
      >
        <ArrowLeft className="h-4 w-4" />
        {sw ? 'Akaunti' : 'Account'}
      </button>

      <div className="wp-card rounded-2xl border-[var(--wp-primary)]/25 bg-gradient-to-br from-[#142019] via-[var(--wp-card)] to-[var(--wp-surface)] p-4 sm:p-5 flex items-center justify-between gap-3">
        <div>
          <ShieldCheck className="h-8 w-8 text-[var(--wp-primary)]" />
          <h1 className="mt-1 text-xl font-black text-[var(--wp-text)]">KYC Verification</h1>
          <p className="text-xs text-[var(--wp-muted)]">
            {sw ? 'Uthibitisho wa kitambulisho chako.' : 'Verify your identity document to unlock higher payout limits.'}
          </p>
        </div>
        <span className="shrink-0 rounded-lg border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/12 px-3 py-1.5 text-xs font-extrabold text-[var(--wp-primary)]">
          {kycInfo.kycStatus.toUpperCase()}
        </span>
      </div>

      {kycInfo.kycStatus === 'pending' && (
        <div className="wp-card rounded-2xl p-4 space-y-1">
          <div className="font-bold text-[var(--wp-text)]">{sw ? 'Nyaraka zimepokelewa' : 'Documents Received'}</div>
          <p className="text-xs text-[var(--wp-muted)]">
            {sw
              ? 'Nyaraka zako zinakaguliwa. Tafadhali subiri uamuzi wa admin.'
              : 'Your documents are under review. Please wait for verification approval.'}
          </p>
          {kycInfo.submittedAt && (
            <div className="text-[11px] text-[var(--wp-muted)]">
              {sw ? 'Zimetumwa:' : 'Submitted:'} {TimeFormatter.statementDate(kycInfo.submittedAt)}
            </div>
          )}
        </div>
      )}

      {kycInfo.kycStatus === 'verified' && (
        <div className="wp-card rounded-2xl border-[var(--wp-primary)] bg-[var(--wp-primary)]/10 p-4 space-y-1">
          <div className="font-bold text-[var(--wp-primary)]">{sw ? 'Akaunti imethibitishwa' : 'Account Verified'}</div>
          <p className="text-xs text-[var(--wp-muted)]">
            {sw ? 'Uthibitisho wa kitambulisho chako umekamilika.' : 'Your identity verification is complete.'}
          </p>
        </div>
      )}

      {kycInfo.kycStatus === 'rejected' && (
        <div className="rounded-xl bg-[#EF4444]/15 p-4 text-xs">
          <div className="font-bold">{sw ? 'Ombi limekataliwa' : 'Verification Rejected'}</div>
          {kycInfo.rejectionReason && <p className="mt-1">{kycInfo.rejectionReason}</p>}
        </div>
      )}

      {canSubmit && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'national_id' as const, label: 'National ID' },
              { id: 'passport' as const, label: 'Passport' },
              { id: 'driving_licence' as const, label: sw ? 'Leseni' : 'Driving Licence' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setDocType(t.id);
                  setFrontPreview(null);
                  setBackPreview(null);
                }}
                className={`min-h-[42px] rounded-xl border py-2.5 text-xs font-extrabold transition ${
                  docType === t.id
                    ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                    : 'border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-text)] hover:border-[var(--wp-primary)]/40'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div>
            <input
              type="text"
              value={docNumber}
              onChange={(e) => setDocNumber(e.target.value)}
              placeholder={
                docType === 'national_id'
                  ? 'National ID / NIDA / NIN / SSN'
                  : docType === 'passport'
                    ? 'Passport Number (e.g. AB123456)'
                    : 'Driving Licence Number'
              }
              className="wp-input min-h-[44px] w-full rounded-xl px-3 py-2.5 text-sm"
            />
            {formatCheck && (
              <p className={`mt-1 text-[11px] font-bold ${formatCheck.valid ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`}>
                {formatCheck.message}
              </p>
            )}
          </div>

          <label className="block cursor-pointer rounded-2xl border border-dashed border-[var(--wp-border)] bg-[var(--wp-surface)] p-5 text-center transition hover:border-[var(--wp-primary)]">
            <span className="mb-2 block text-xs font-bold text-[var(--wp-text)]">
              {docType === 'passport'
                ? sw ? 'Ukurasa wa picha ya pasipoti' : 'Passport Photo Page'
                : sw ? 'Mbele ya Kitambulisho' : 'Front of ID Document'}
            </span>
            {frontPreview ? (
              <img src={frontPreview} alt="Front" className="mx-auto h-32 rounded-lg object-cover" />
            ) : (
              <span className="text-xs text-[var(--wp-muted)]">{sw ? 'Bofya kuchagua picha' : 'Tap to upload image'}</span>
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) readFileAsDataUrl(f, setFrontPreview);
              }}
            />
          </label>

          {docType !== 'passport' && (
            <label className="block cursor-pointer rounded-2xl border border-dashed border-[var(--wp-border)] bg-[var(--wp-surface)] p-5 text-center transition hover:border-[var(--wp-primary)]">
              <span className="mb-2 block text-xs font-bold text-[var(--wp-text)]">
                {sw ? 'Nyuma ya Kitambulisho' : 'Back of ID Document'}
              </span>
              {backPreview ? (
                <img src={backPreview} alt="Back" className="mx-auto h-32 rounded-lg object-cover" />
              ) : (
                <span className="text-xs text-[var(--wp-muted)]">{sw ? 'Bofya kuchagua picha' : 'Tap to upload image'}</span>
              )}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) readFileAsDataUrl(f, setBackPreview);
                }}
              />
            </label>
          )}

          <button
            type="button"
            onClick={() => {
              const check = validateKycDocumentFormat(docType, docNumber);
              if (!check.valid) {
                showToast(check.message);
                return;
              }
              if (!frontPreview || (docType !== 'passport' && !backPreview)) {
                showToast(
                  sw
                    ? 'Pakia picha zote za kitambulisho zinazohitajika.'
                    : 'Please upload all required ID document images.'
                );
                return;
              }
              localEngine.submitKyc(docType, docNumber, frontPreview, backPreview);
              refreshAll();
              showToast(sw ? 'Nyaraka za KYC zimetumwa!' : 'KYC documents submitted!');
            }}
            className="wp-btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-xl text-xs"
          >
            <Upload className="h-4 w-4" />
            SUBMIT DOCUMENTS
          </button>
        </div>
      )}

      <div className="flex items-start gap-2 text-xs text-[var(--wp-muted)]">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          {sw
            ? 'Nyaraka zako ni za faragha. Zinaonekana kwako na admin anayezikagua pekee.'
            : 'Your documents are encrypted and private, visible only to you and the verification team.'}
        </span>
      </div>
    </div>
  );
};
