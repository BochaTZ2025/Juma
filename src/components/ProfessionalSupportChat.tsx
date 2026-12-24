import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  Clock,
  Headphones,
  MessageSquare,
  MessageSquarePlus,
  Search,
  Send,
  User,
} from 'lucide-react';
import { TimeFormatter } from '../domain/businessLogic';
import { safeReadJson } from '../utils/safeFetch';

export interface SupportChatTicket {
  id: string;
  userId?: string;
  userPhone: string;
  subject: string;
  category: string;
  status: 'open' | 'answered' | 'closed';
  messages: Array<{ sender: 'user' | 'agent'; text: string; createdAt: string }>;
  createdAt: string;
  updatedAt?: string;
}

const QUICK_REPLIES = [
  'Thank you for reaching out. We are checking this now.',
  'Your TRON deposit proof is under review and will be credited shortly.',
  'Your account balance has been credited. Please refresh your wallet.',
  'Could you please share your ticket ID or transaction hash?',
];

function formatRelativeShort(iso?: string): string {
  if (!iso) return '';
  const diffMin = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return TimeFormatter.statementDate(iso).split(',')[0];
}

function getInitials(label: string): string {
  const clean = label.replace(/[^a-zA-Z0-9 ]/g, '').trim();
  if (!clean) return 'WP';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(-2).toUpperCase();
}

interface AdminSupportInboxProps {
  tickets: SupportChatTicket[];
  authHeaders: () => Record<string, string>;
  onTicketUpdated: (ticket: SupportChatTicket) => void;
  onToast: (msg: string) => void;
}

export const AdminSupportInbox: React.FC<AdminSupportInboxProps> = ({
  tickets,
  authHeaders,
  onTicketUpdated,
  onToast,
}) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'answered' | 'closed'>('all');
  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState<string>(tickets[0]?.id || '');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (filter !== 'all' && t.status !== filter) return false;
      if (!q) return true;
      return `${t.id} ${t.subject} ${t.userPhone} ${t.category}`.toLowerCase().includes(q);
    });
  }, [tickets, filter, search]);

  useEffect(() => {
    if (!activeId && filtered.length > 0) {
      setActiveId(filtered[0].id);
    } else if (activeId && !tickets.some((t) => t.id === activeId) && filtered.length > 0) {
      setActiveId(filtered[0].id);
    }
  }, [filtered, activeId, tickets]);

  const activeTicket = useMemo(
    () => tickets.find((t) => t.id === activeId) ?? filtered[0] ?? null,
    [tickets, activeId, filtered]
  );

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeTicket?.id, activeTicket?.messages?.length]);

  const sendReply = async (closeAfter = false) => {
    if (!activeTicket || !draft.trim() || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(activeTicket.id)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ message: draft.trim(), asAgent: true, close: closeAfter }),
      });
      const data = await safeReadJson<{ ticket?: SupportChatTicket; error?: string }>(res);
      if (!res.ok || !data.ticket) throw new Error(data.error || 'Failed to send reply');
      onTicketUpdated(data.ticket);
      setDraft('');
      onToast(closeAfter ? 'Reply sent and conversation closed' : 'Reply sent to player');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send reply');
    } finally {
      setSending(false);
    }
  };

  const updateStatus = async (status: 'open' | 'answered' | 'closed') => {
    if (!activeTicket) return;
    try {
      const res = await fetch(`/api/support/tickets/${encodeURIComponent(activeTicket.id)}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ status }),
      });
      const data = await safeReadJson<{ ticket?: SupportChatTicket }>(res);
      if (res.ok && data.ticket) {
        onTicketUpdated(data.ticket);
        onToast(`Status updated to ${status}`);
      }
    } catch {
      onToast('Could not update status');
    }
  };

  const openCount = tickets.filter((t) => t.status === 'open').length;

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
      {/* Left Conversation List */}
      <div className="flex flex-col border-b border-[var(--wp-border)] lg:col-span-4 lg:border-b-0 lg:border-r">
        <div className="space-y-3 border-b border-[var(--wp-border)] p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--wp-text)]">Support Inbox</h2>
            <span className="text-[11px] font-medium text-[var(--wp-muted)] tabular-nums">
              {openCount} open · {tickets.length} total
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--wp-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search conversations…"
              className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] pl-8 pr-3 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--wp-bg)] p-0.5">
            {(['all', 'open', 'answered', 'closed'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setFilter(s)}
                className={`rounded-md py-1 text-[11px] font-semibold capitalize transition ${
                  filter === s
                    ? 'bg-[var(--wp-surface-variant)] text-[var(--wp-text)]'
                    : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto max-h-[300px] lg:max-h-[480px] divide-y divide-[var(--wp-border)]">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 px-4 text-center">
              <MessageSquare className="h-6 w-6 text-[var(--wp-muted)] opacity-50" />
              <div className="text-xs font-semibold text-[var(--wp-text)]">No conversations found</div>
              <div className="text-[11px] text-[var(--wp-muted)]">Player messages from Help Center appear here.</div>
            </div>
          ) : (
            filtered.map((t) => {
              const lastMsg = t.messages[t.messages.length - 1];
              const isSelected = activeTicket?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveId(t.id)}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition ${
                    isSelected ? 'bg-[var(--wp-primary)]/10' : 'hover:bg-[var(--wp-bg)]/50'
                  }`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--wp-surface-variant)] text-[11px] font-bold text-[var(--wp-text)]">
                    {getInitials(t.userPhone)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-[var(--wp-text)]">{t.subject}</span>
                      <span className="shrink-0 text-[10px] text-[var(--wp-muted)] tabular-nums">
                        {formatRelativeShort(lastMsg?.createdAt || t.createdAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--wp-muted)]">
                      {lastMsg ? `${lastMsg.sender === 'agent' ? 'You: ' : ''}${lastMsg.text}` : 'No messages yet'}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px] text-[var(--wp-muted)]">
                      <span className="tabular-nums">{t.userPhone}</span>
                      <span>·</span>
                      <span className="capitalize">{t.category}</span>
                      <span>·</span>
                      <span
                        className={`font-semibold capitalize ${
                          t.status === 'open'
                            ? 'text-amber-400'
                            : t.status === 'answered'
                              ? 'text-emerald-400'
                              : 'text-[var(--wp-muted)]'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Conversation Thread */}
      <div className="flex flex-col lg:col-span-8">
        {!activeTicket ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
            <Headphones className="h-8 w-8 text-[var(--wp-muted)] opacity-40" />
            <div className="text-sm font-semibold text-[var(--wp-text)]">Select a conversation</div>
            <p className="max-w-xs text-xs text-[var(--wp-muted)]">
              Choose a player ticket on the left to review full history and reply professionally.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--wp-border)] px-5 py-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--wp-surface-variant)] text-xs font-bold text-[var(--wp-text)]">
                  {getInitials(activeTicket.userPhone)}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-[var(--wp-text)]">{activeTicket.subject}</div>
                  <div className="text-[11px] text-[var(--wp-muted)] tabular-nums">
                    {activeTicket.userPhone} · {activeTicket.id} · {activeTicket.category}
                  </div>
                </div>
              </div>

              <select
                value={activeTicket.status}
                onChange={(e) => void updateStatus(e.target.value as 'open' | 'answered' | 'closed')}
                aria-label="Ticket status"
                className="h-8 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 text-xs font-semibold capitalize text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              >
                <option value="open">Open</option>
                <option value="answered">Answered</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            {/* Messages Timeline */}
            <div className="flex-1 space-y-3 overflow-y-auto bg-[var(--wp-bg)]/35 p-5 max-h-[380px]">
              {activeTicket.messages.map((m, idx) => {
                const isAgent = m.sender === 'agent';
                return (
                  <div key={`${activeTicket.id}-${idx}`} className={`flex items-end gap-2.5 ${isAgent ? 'justify-end' : 'justify-start'}`}>
                    {!isAgent && (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--wp-surface-variant)] text-[10px] font-bold text-[var(--wp-muted)]">
                        <User className="h-3.5 w-3.5" />
                      </div>
                    )}
                    <div className={`max-w-[78%] space-y-1 ${isAgent ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          isAgent
                            ? 'rounded-br-sm bg-[var(--wp-primary)] text-white'
                            : 'rounded-bl-sm border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-text)]'
                        }`}
                      >
                        {m.text}
                      </div>
                      <div
                        className={`flex items-center gap-1 px-1 text-[10px] text-[var(--wp-muted)] tabular-nums ${
                          isAgent ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        <span>{isAgent ? 'Support Team' : activeTicket.userPhone}</span>
                        <span>·</span>
                        <span>{TimeFormatter.statementDate(m.createdAt)}</span>
                        {isAgent && <CheckCheck className="h-3 w-3 text-emerald-400" />}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={threadEndRef} />
            </div>

            {/* Quick Replies + Composer */}
            <div className="border-t border-[var(--wp-border)] p-4 space-y-2.5">
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                {QUICK_REPLIES.map((qr) => (
                  <button
                    key={qr}
                    type="button"
                    onClick={() => setDraft(qr)}
                    className="shrink-0 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1 text-[11px] text-[var(--wp-muted)] hover:border-[var(--wp-primary)] hover:text-[var(--wp-text)] whitespace-nowrap"
                  >
                    {qr.length > 38 ? `${qr.slice(0, 38)}…` : qr}
                  </button>
                ))}
              </div>

              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendReply(false);
                    }
                  }}
                  placeholder="Write a reply… (Enter to send, Shift+Enter for new line)"
                  className="flex-1 resize-none rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
                />
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    disabled={sending || !draft.trim()}
                    onClick={() => void sendReply(false)}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--wp-primary)] px-4 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                  {activeTicket.status !== 'closed' && (
                    <button
                      type="button"
                      disabled={sending || !draft.trim()}
                      onClick={() => void sendReply(true)}
                      className="h-7 rounded-lg border border-[var(--wp-border)] px-3 text-[10px] font-semibold text-[var(--wp-muted)] hover:text-[var(--wp-text)] disabled:opacity-50 whitespace-nowrap"
                    >
                      Send & Close
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

interface UserSupportChatProps {
  sw: boolean;
  tickets: SupportChatTicket[];
  subject: string;
  setSubject: (v: string) => void;
  category: string;
  setCategory: (v: string) => void;
  message: string;
  setMessage: (v: string) => void;
  sending: boolean;
  onSubmitTicket: (e: React.FormEvent) => void;
  replyDrafts: Record<string, string>;
  setReplyDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onReplyTicket: (id: string) => void;
}

export const UserSupportChat: React.FC<UserSupportChatProps> = ({
  sw,
  tickets,
  subject,
  setSubject,
  category,
  setCategory,
  message,
  setMessage,
  sending,
  onSubmitTicket,
  replyDrafts,
  setReplyDrafts,
  onReplyTicket,
}) => {
  const [activeId, setActiveId] = useState<string>(tickets[0]?.id || 'new');

  useEffect(() => {
    if (tickets.length > 0 && activeId === 'new') return;
    if (activeId !== 'new' && !tickets.some((t) => t.id === activeId)) {
      setActiveId(tickets[0]?.id || 'new');
    }
  }, [tickets, activeId]);

  const activeTicket = activeId === 'new' ? null : tickets.find((t) => t.id === activeId) ?? null;

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--wp-border)] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--wp-primary)]/15 text-[var(--wp-primary)]">
            <Headphones className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-[var(--wp-text)]">
              {sw ? 'Mazungumzo na Msaada' : 'Live Support Conversations'}
            </div>
            <div className="text-[11px] text-[var(--wp-muted)]">
              {sw ? 'Timu yetu hujibu haraka kwenye tiketi zote' : 'Direct messaging with our support team'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveId('new')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            activeId === 'new'
              ? 'bg-[var(--wp-primary)] text-white'
              : 'border border-[var(--wp-border)] text-[var(--wp-text)] hover:border-[var(--wp-primary)]'
          }`}
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
          {sw ? 'Ujumbe Mpya' : 'New Message'}
        </button>
      </div>

      {/* Existing conversation selector strip */}
      {tickets.length > 0 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-[var(--wp-border)] bg-[var(--wp-bg)]/40 px-4 py-2.5">
          {tickets.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveId(t.id)}
              className={`shrink-0 rounded-lg border px-3 py-1.5 text-left transition ${
                activeId === t.id
                  ? 'border-[var(--wp-primary)] bg-[var(--wp-primary)]/10 text-[var(--wp-text)]'
                  : 'border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              <div className="max-w-[160px] truncate text-xs font-bold">{t.subject}</div>
              <div className="mt-0.5 text-[10px] capitalize opacity-80">
                {t.status} · {formatRelativeShort(t.updatedAt || t.createdAt)}
              </div>
            </button>
          ))}
        </div>
      )}

      {!activeTicket ? (
        <form onSubmit={onSubmitTicket} className="space-y-3 p-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={sw ? 'Kichwa cha tatizo…' : 'Subject (e.g. TRON deposit confirmation)…'}
              className="h-10 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none sm:col-span-2"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-10 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-semibold text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
            >
              <option value="payments">Payments / TRON</option>
              <option value="bets">{sw ? 'Tiketi / Cash Out' : 'Tickets / Cash Out'}</option>
              <option value="kyc">{sw ? 'KYC / Akaunti' : 'KYC / Account'}</option>
              <option value="general">{sw ? 'Mengineyo' : 'General'}</option>
            </select>
          </div>
          <textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={sw ? 'Andika ujumbe wako hapa…' : 'Describe your question or issue…'}
            className="w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2.5 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !subject.trim() || !message.trim()}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--wp-primary)] text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sending
              ? sw ? 'INATUMA…' : 'Sending…'
              : sw ? 'Anzisha Mazungumzo' : 'Start Conversation'}
          </button>
        </form>
      ) : (
        <div className="flex flex-col">
          <div className="flex items-center justify-between border-b border-[var(--wp-border)] px-4 py-2.5 text-xs">
            <div className="font-bold text-[var(--wp-text)]">{activeTicket.subject}</div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold capitalize text-[var(--wp-muted)]">
              <Clock className="h-3 w-3" />
              <span
                className={
                  activeTicket.status === 'answered'
                    ? 'text-emerald-400'
                    : activeTicket.status === 'open'
                      ? 'text-amber-400'
                      : 'text-[var(--wp-muted)]'
                }
              >
                {activeTicket.status}
              </span>
            </div>
          </div>

          <div className="max-h-72 space-y-3 overflow-y-auto bg-[var(--wp-bg)]/35 p-4">
            {activeTicket.messages.map((m, idx) => {
              const isMe = m.sender === 'user';
              return (
                <div key={`${activeTicket.id}-${idx}`} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                  <div className="max-w-[82%] space-y-1">
                    <div
                      className={`rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                        isMe
                          ? 'rounded-br-sm bg-[var(--wp-primary)] text-white'
                          : 'rounded-bl-sm border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-text)]'
                      }`}
                    >
                      {m.text}
                    </div>
                    <div className={`px-1 text-[10px] text-[var(--wp-muted)] tabular-nums ${isMe ? 'text-right' : 'text-left'}`}>
                      {isMe ? (sw ? 'Wewe' : 'You') : 'Support Team'} · {TimeFormatter.statementDate(m.createdAt)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {activeTicket.status !== 'closed' && (
            <div className="flex gap-2 border-t border-[var(--wp-border)] p-3">
              <input
                type="text"
                value={replyDrafts[activeTicket.id] || ''}
                onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [activeTicket.id]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void onReplyTicket(activeTicket.id);
                  }
                }}
                placeholder={sw ? 'Andika jibu…' : 'Write a message…'}
                className="h-10 flex-1 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void onReplyTicket(activeTicket.id)}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--wp-primary)] px-4 text-white hover:brightness-110"
                aria-label="Send reply"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
