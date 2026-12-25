import React, { useEffect, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { readServerToken } from '../data/storage';
import type { ResponsibleLimits } from '../domain/types';

interface ResponsibleGamblingPanelProps {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const ResponsibleGamblingPanel: React.FC<ResponsibleGamblingPanelProps> = ({
  open,
  onClose,
  onToast,
}) => {
  const [limits, setLimits] = useState<ResponsibleLimits | null>(null);
  const [dailyDeposit, setDailyDeposit] = useState('');
  const [weeklyDeposit, setWeeklyDeposit] = useState('');
  const [dailyLoss, setDailyLoss] = useState('');
  const [reminderMin, setReminderMin] = useState('60');
  const [confirmExclude, setConfirmExclude] = useState<null | number | 'permanent'>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const token = readServerToken();
    if (!token) return;
    fetch('/api/casino/limits', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.limits) {
          const l = d.limits as ResponsibleLimits;
          setLimits(l);
          setDailyDeposit(l.dailyDepositLimit ? String(l.dailyDepositLimit) : '');
          setWeeklyDeposit(l.weeklyDepositLimit ? String(l.weeklyDepositLimit) : '');
          setDailyLoss(l.dailyLossLimit ? String(l.dailyLossLimit) : '');
          setReminderMin(String(l.sessionReminderMinutes ?? 60));
        }
      })
      .catch(() => undefined);
  }, [open]);

  if (!open) return null;

  const saveLimits = async (extra: Record<string, unknown> = {}) => {
    const token = readServerToken();
    if (!token) {
      onToast('Sign in to save responsible gambling limits.');
      return;
    }
    setBusy(true);
    try {
      const resp = await fetch('/api/casino/limits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          dailyDepositLimit: dailyDeposit === '' ? null : Number(dailyDeposit),
          weeklyDepositLimit: weeklyDeposit === '' ? null : Number(weeklyDeposit),
          dailyLossLimit: dailyLoss === '' ? null : Number(dailyLoss),
          sessionReminderMinutes: Number(reminderMin || 60),
          ...extra,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Failed to update limits');
      setLimits(data.limits as ResponsibleLimits);
      setConfirmExclude(null);
      onToast('Responsible gambling settings updated.');
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--wp-border)] bg-[#0D1612] text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--wp-border)] px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-[#EAB308]" />
            <div>
              <h2 className="text-sm font-black">Responsible Gambling</h2>
              <p className="text-[11px] text-[#9BAAA1]">Limits, reminders, cooling-off &amp; self-exclusion (18+)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 hover:border-[#00D982]/50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-4 text-xs">
          {limits?.permanentSelfExcluded && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/15 p-3 font-bold text-red-200">
              Permanent self-exclusion is active on this account. Contact support if you need assistance.
            </div>
          )}
          {limits?.selfExcludedUntil && Date.parse(limits.selfExcludedUntil) > Date.now() && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 font-bold text-amber-200">
              Self-excluded until {new Date(limits.selfExcludedUntil).toLocaleDateString()}.
            </div>
          )}
          {limits?.coolOffUntil && Date.parse(limits.coolOffUntil) > Date.now() && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 font-bold text-amber-200">
              Cooling-off active until {new Date(limits.coolOffUntil).toLocaleString()}.
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-bold text-[#9BAAA1]">Daily Deposit Limit</span>
              <input
                type="number"
                value={dailyDeposit}
                onChange={(e) => setDailyDeposit(e.target.value)}
                placeholder="No limit"
                className="wp-input w-full rounded-lg px-3 py-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-[#9BAAA1]">Weekly Deposit Limit</span>
              <input
                type="number"
                value={weeklyDeposit}
                onChange={(e) => setWeeklyDeposit(e.target.value)}
                placeholder="No limit"
                className="wp-input w-full rounded-lg px-3 py-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-[#9BAAA1]">Daily Casino Loss Limit</span>
              <input
                type="number"
                value={dailyLoss}
                onChange={(e) => setDailyLoss(e.target.value)}
                placeholder="No limit"
                className="wp-input w-full rounded-lg px-3 py-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-[#9BAAA1]">Session Reminder (minutes)</span>
              <select
                value={reminderMin}
                onChange={(e) => setReminderMin(e.target.value)}
                className="wp-input w-full rounded-lg px-3 py-2 text-xs"
              >
                <option value="15">Every 15 min</option>
                <option value="30">Every 30 min</option>
                <option value="60">Every 60 min</option>
                <option value="120">Every 120 min</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            disabled={busy || Boolean(limits?.permanentSelfExcluded)}
            onClick={() => saveLimits()}
            className="wp-btn-primary w-full rounded-xl py-2.5 text-xs disabled:opacity-50"
          >
            Save Limits &amp; Reminder
          </button>

          <div className="space-y-2 rounded-xl border border-white/10 bg-[#101914] p-3">
            <div className="font-black text-white">Cooling-Off Period</div>
            <p className="text-[11px] text-[#9BAAA1]">Temporarily pause all real-money casino wagering.</p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: '24 Hours', hours: 24 },
                { label: '7 Days', hours: 168 },
                { label: '30 Days', hours: 720 },
              ].map((opt) => (
                <button
                  key={opt.hours}
                  type="button"
                  disabled={busy || Boolean(limits?.permanentSelfExcluded)}
                  onClick={() => saveLimits({ coolOffHours: opt.hours })}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-bold text-amber-200 hover:bg-amber-500/20"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-red-500/30 bg-red-500/5 p-3">
            <div className="font-black text-red-200">Self-Exclusion</div>
            <p className="text-[11px] text-[#9BAAA1]">Lock casino access for a longer break. Permanent exclusion cannot be undone online.</p>
            {confirmExclude === null ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmExclude(30)}
                  className="rounded-lg border border-red-500/40 px-3 py-1.5 font-bold text-red-200 hover:bg-red-500/15"
                >
                  30 Days
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmExclude(180)}
                  className="rounded-lg border border-red-500/40 px-3 py-1.5 font-bold text-red-200 hover:bg-red-500/15"
                >
                  6 Months
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmExclude('permanent')}
                  className="rounded-lg bg-red-600 px-3 py-1.5 font-bold text-white hover:bg-red-500"
                >
                  Permanent
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-red-950/60 p-2.5">
                <span className="font-bold text-red-200">
                  Confirm {confirmExclude === 'permanent' ? 'permanent' : `${confirmExclude}-day`} self-exclusion?
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmExclude(null)}
                    className="rounded-md border border-white/15 px-2.5 py-1 font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => saveLimits({ selfExcludeDays: confirmExclude })}
                    className="rounded-md bg-red-600 px-2.5 py-1 font-bold text-white"
                  >
                    Confirm
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-[#080D0B] p-3 text-[11px] leading-relaxed text-[#9BAAA1]">
            <div className="font-black text-white">Fair Play &amp; Transparency</div>
            All 14 WinPari casino titles are in-house provably fair games using HMAC-SHA256 server seeds — they are not hosted by external certified third-party game studios. Play strictly within your budget. Gambling is 18+ only.
          </div>
        </div>
      </div>
    </div>
  );
};
