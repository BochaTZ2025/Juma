import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Edit3, Plus, Trash2, Trophy, X } from 'lucide-react';
import {
  MarketViewHelper,
  SPORTS_CATALOG,
  TimeFormatter,
  getCountryFlag,
  getSportDisplay,
} from '../domain/businessLogic';
import type { League, MatchGoalEvent, MatchRow } from '../domain/types';
import { safeReadJson } from '../utils/safeFetch';

interface AdminMatchManagerProps {
  leagues: League[];
  canEdit: boolean;
  authHeaders: () => Record<string, string>;
  onMatchesChanged: () => Promise<void> | void;
  showToast: (msg: string) => void;
}

const SPORT_OPTIONS = SPORTS_CATALOG.filter((s) => s.id !== 'all');

function todayDateInput(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isoToDateAndTime(iso?: string | null): { date: string; time: string } {
  if (!iso) return { date: todayDateInput(), time: '15:00' };
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return { date: todayDateInput(), time: '15:00' };
  const dt = new Date(ms);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

export const AdminMatchManager: React.FC<AdminMatchManagerProps> = ({
  leagues,
  canEdit,
  authHeaders,
  onMatchesChanged,
  showToast,
}) => {
  const [customMatches, setCustomMatches] = useState<MatchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form fields
  const [sportSlug, setSportSlug] = useState('football');
  const [country, setCountry] = useState('Tanzania');
  const [leagueName, setLeagueName] = useState('NBC Premier League');
  const [homeTeam, setHomeTeam] = useState('');
  const [awayTeam, setAwayTeam] = useState('');
  const [playDate, setPlayDate] = useState(todayDateInput);
  const [startTime, setStartTime] = useState('16:00');
  const [secondHalfStart, setSecondHalfStart] = useState('');
  const [ftEndedAt, setFtEndedAt] = useState('');
  const [status, setStatus] = useState<'scheduled' | 'live' | 'finished'>('scheduled');
  const [livePeriod, setLivePeriod] = useState('');
  const [homeScore, setHomeScore] = useState('0');
  const [awayScore, setAwayScore] = useState('0');
  const [htHomeScore, setHtHomeScore] = useState('');
  const [htAwayScore, setHtAwayScore] = useState('');
  const [odd1, setOdd1] = useState('1.95');
  const [oddX, setOddX] = useState('3.25');
  const [odd2, setOdd2] = useState('3.60');
  const [goalEvents, setGoalEvents] = useState<MatchGoalEvent[]>([]);

  // Quick goal event input row
  const [goalTeam, setGoalTeam] = useState<'home' | 'away'>('home');
  const [goalMinute, setGoalMinute] = useState('');
  const [goalPlayer, setGoalPlayer] = useState('');
  const [goalType, setGoalType] = useState<'goal' | 'penalty' | 'own_goal'>('goal');

  const isTwoWay = MarketViewHelper.isTwoWaySport(sportSlug);

  const uniqueLeagueNames = useMemo(
    () => Array.from(new Set(leagues.map((l) => l.name).filter(Boolean))).slice(0, 60),
    [leagues]
  );

  const uniqueCountries = useMemo(
    () => Array.from(new Set(leagues.map((l) => l.country || '').filter(Boolean))).slice(0, 60),
    [leagues]
  );

  const loadCustomMatches = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/matches', { headers: authHeaders() });
      if (!res.ok) return;
      const data = await safeReadJson<{ matches?: MatchRow[] }>(res);
      if (Array.isArray(data.matches)) setCustomMatches(data.matches);
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void loadCustomMatches();
  }, [loadCustomMatches]);

  const resetForm = () => {
    setEditingId(null);
    setSportSlug('football');
    setCountry('Tanzania');
    setLeagueName('NBC Premier League');
    setHomeTeam('');
    setAwayTeam('');
    setPlayDate(todayDateInput());
    setStartTime('16:00');
    setSecondHalfStart('');
    setFtEndedAt('');
    setStatus('scheduled');
    setLivePeriod('');
    setHomeScore('0');
    setAwayScore('0');
    setHtHomeScore('');
    setHtAwayScore('');
    setOdd1('1.95');
    setOddX('3.25');
    setOdd2('3.60');
    setGoalEvents([]);
    setGoalMinute('');
    setGoalPlayer('');
    setGoalTeam('home');
    setGoalType('goal');
  };

  const startEdit = (m: MatchRow) => {
    const dt = isoToDateAndTime(m.kickoff);
    setEditingId(m.id);
    setSportSlug(m.league.sport.slug || 'football');
    setCountry(m.league.country || '');
    setLeagueName(m.league.name || '');
    setHomeTeam(m.home.name || '');
    setAwayTeam(m.away.name || '');
    setPlayDate(dt.date);
    setStartTime(dt.time);
    setSecondHalfStart(m.secondHalfStart || '');
    setFtEndedAt(m.ftEndedAt || '');
    const normSt = m.status === 'live' || m.status === 'finished' ? m.status : 'scheduled';
    setStatus(normSt);
    setLivePeriod(m.livePeriod || '');
    setHomeScore(String(m.homeScore ?? 0));
    setAwayScore(String(m.awayScore ?? 0));
    setHtHomeScore(m.htHomeScore != null ? String(m.htHomeScore) : '');
    setHtAwayScore(m.htAwayScore != null ? String(m.htAwayScore) : '');
    const mainMk = m.markets.find((mk) => MarketViewHelper.isWinnerMarketCode(mk.code));
    setOdd1(String(mainMk?.odds.find((o) => o.label === '1')?.price ?? ''));
    setOddX(String(mainMk?.odds.find((o) => o.label === 'X')?.price ?? ''));
    setOdd2(String(mainMk?.odds.find((o) => o.label === '2')?.price ?? ''));
    setGoalEvents(Array.isArray(m.goalEvents) ? m.goalEvents : []);
  };

  const addGoalEvent = () => {
    const minuteClean = goalMinute.trim();
    const playerClean = goalPlayer.trim();
    if (!minuteClean && !playerClean) {
      showToast('Enter a goal minute or scorer name.');
      return;
    }
    const formattedMin = minuteClean
      ? minuteClean.endsWith("'")
        ? minuteClean
        : `${minuteClean}'`
      : '';
    setGoalEvents((prev) => [
      ...prev,
      {
        id: `gl-${Date.now()}-${prev.length}`,
        team: goalTeam,
        minute: formattedMin,
        playerName: playerClean || 'Goal',
        type: goalType,
      },
    ]);
    setGoalMinute('');
    setGoalPlayer('');
  };

  const removeGoalEvent = (id: string) => {
    setGoalEvents((prev) => prev.filter((g) => g.id !== id));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!homeTeam.trim() || !awayTeam.trim()) {
      showToast('Enter both home and away team names.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        sportSlug,
        country: country.trim(),
        leagueName: leagueName.trim() || 'International League',
        homeTeam: homeTeam.trim(),
        awayTeam: awayTeam.trim(),
        playDate,
        startTime,
        secondHalfStart: secondHalfStart.trim(),
        ftEndedAt: ftEndedAt.trim(),
        status,
        livePeriod: livePeriod.trim(),
        homeScore: Number(homeScore) || 0,
        awayScore: Number(awayScore) || 0,
        htHomeScore: htHomeScore === '' ? null : Number(htHomeScore),
        htAwayScore: htAwayScore === '' ? null : Number(htAwayScore),
        goalEvents,
        odd1: odd1 === '' ? null : Number(odd1),
        oddX: isTwoWay || oddX === '' ? null : Number(oddX),
        odd2: odd2 === '' ? null : Number(odd2),
      };

      const url = editingId
        ? `/api/admin/matches/${encodeURIComponent(editingId)}`
        : '/api/admin/matches';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string; matches?: MatchRow[] }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save match');
      }
      if (Array.isArray(data.matches)) setCustomMatches(data.matches);
      showToast(editingId ? 'Match updated & synced!' : 'Match added & published!');
      resetForm();
      await onMatchesChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save match');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (m: MatchRow) => {
    try {
      const res = await fetch(`/api/admin/matches/${encodeURIComponent(m.id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string; matches?: MatchRow[] }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to delete match');
      }
      if (Array.isArray(data.matches)) setCustomMatches(data.matches);
      if (editingId === m.id) resetForm();
      showToast('Match removed.');
      await onMatchesChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-black">
              <Trophy className="h-4 w-4 text-[#10e682]" />
              {editingId ? 'Edit Match Details' : 'Add Match (All Sports)'}
            </h3>
            <p className="text-[11px] text-[var(--wp-muted)]">
              Create or update matches with date, kickoff, 2nd half start, FT ended time, HT/FT scores, goal scorers, sport, league & country.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-1.5 text-xs font-bold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
            >
              <X className="h-3.5 w-3.5" />
              Cancel Edit
            </button>
          )}
        </div>

        {/* Row 1: Sport, Country, League */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>Sport / Match Type</span>
            <select
              value={sportSlug}
              onChange={(e) => setSportSlug(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-semibold text-[var(--wp-text)]"
            >
              {SPORT_OPTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.icon} {s.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>Country</span>
            <input
              type="text"
              list="admin-country-suggestions"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="e.g. Tanzania, England, USA"
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
            <datalist id="admin-country-suggestions">
              {uniqueCountries.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>League / Competition</span>
            <input
              type="text"
              list="admin-league-suggestions"
              value={leagueName}
              onChange={(e) => setLeagueName(e.target.value)}
              placeholder="e.g. Premier League, NBA"
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
            <datalist id="admin-league-suggestions">
              {uniqueLeagueNames.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </label>
        </div>

        {/* Row 2: Teams */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>Home Team Name</span>
            <input
              type="text"
              required
              value={homeTeam}
              onChange={(e) => setHomeTeam(e.target.value)}
              placeholder="e.g. Simba SC"
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>Away Team Name</span>
            <input
              type="text"
              required
              value={awayTeam}
              onChange={(e) => setAwayTeam(e.target.value)}
              placeholder="e.g. Young Africans"
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
          </label>
        </div>

        {/* Row 3: Date & Times */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3 w-3" /> Date of Play
            </span>
            <input
              type="date"
              value={playDate}
              onChange={(e) => setPlayDate(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> Start Time (KO)
            </span>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>2nd Half Start</span>
            <input
              type="time"
              value={secondHalfStart}
              onChange={(e) => setSecondHalfStart(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>FT Ended Time</span>
            <input
              type="time"
              value={ftEndedAt}
              onChange={(e) => setFtEndedAt(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
          </label>
        </div>

        {/* Row 4: Status, Period, FT Score, HT Score */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'scheduled' | 'live' | 'finished')}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-semibold text-[var(--wp-text)]"
            >
              <option value="scheduled">Upcoming</option>
              <option value="live">Live</option>
              <option value="finished">Finished (FT)</option>
            </select>
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>Period</span>
            <input
              type="text"
              value={livePeriod}
              onChange={(e) => setLivePeriod(e.target.value)}
              placeholder={sportSlug === 'basketball' ? 'Q1 / HT' : '1H / HT / 2H / FT'}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-semibold text-[var(--wp-text)]"
            />
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>FT Home Score</span>
            <input
              type="number"
              min="0"
              value={homeScore}
              onChange={(e) => setHomeScore(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-bold tabular-nums text-[var(--wp-text)]"
            />
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>FT Away Score</span>
            <input
              type="number"
              min="0"
              value={awayScore}
              onChange={(e) => setAwayScore(e.target.value)}
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-bold tabular-nums text-[var(--wp-text)]"
            />
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>HT Home (opt.)</span>
            <input
              type="number"
              min="0"
              value={htHomeScore}
              onChange={(e) => setHtHomeScore(e.target.value)}
              placeholder="—"
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-bold tabular-nums text-[var(--wp-text)]"
            />
          </label>

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>HT Away (opt.)</span>
            <input
              type="number"
              min="0"
              value={htAwayScore}
              onChange={(e) => setHtAwayScore(e.target.value)}
              placeholder="—"
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-bold tabular-nums text-[var(--wp-text)]"
            />
          </label>
        </div>

        {/* Row 5: Odds */}
        <div className={`grid gap-2.5 ${isTwoWay ? 'grid-cols-2 sm:w-2/3' : 'grid-cols-3'}`}>
          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>Odds 1 (Home)</span>
            <input
              type="number"
              step="0.01"
              min="1.01"
              value={odd1}
              onChange={(e) => setOdd1(e.target.value)}
              placeholder="1.95"
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-bold tabular-nums text-[var(--wp-text)]"
            />
          </label>

          {!isTwoWay && (
            <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
              <span>Odds X (Draw)</span>
              <input
                type="number"
                step="0.01"
                min="1.01"
                value={oddX}
                onChange={(e) => setOddX(e.target.value)}
                placeholder="3.25"
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-bold tabular-nums text-[var(--wp-text)]"
              />
            </label>
          )}

          <label className="space-y-1 text-[11px] font-bold text-[var(--wp-muted)]">
            <span>Odds 2 (Away)</span>
            <input
              type="number"
              step="0.01"
              min="1.01"
              value={odd2}
              onChange={(e) => setOdd2(e.target.value)}
              placeholder="3.60"
              className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-2.5 py-2 text-xs font-bold tabular-nums text-[var(--wp-text)]"
            />
          </label>
        </div>

        {/* Row 6: Goals Scored / Goal Scorers Timeline */}
        <div className="space-y-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)]/60 p-3">
          <div className="text-[11px] font-black text-[var(--wp-text)]">
            ⚽ Goal Scorers / Time Goals Scored (Optional)
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[110px_88px_1fr_110px_auto]">
            <select
              value={goalTeam}
              onChange={(e) => setGoalTeam(e.target.value as 'home' | 'away')}
              className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 py-1.5 text-xs font-semibold text-[var(--wp-text)]"
            >
              <option value="home">Home</option>
              <option value="away">Away</option>
            </select>
            <input
              type="text"
              value={goalMinute}
              onChange={(e) => setGoalMinute(e.target.value)}
              placeholder="Min (e.g. 23)"
              className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 py-1.5 text-xs font-semibold tabular-nums text-[var(--wp-text)]"
            />
            <input
              type="text"
              value={goalPlayer}
              onChange={(e) => setGoalPlayer(e.target.value)}
              placeholder="Scorer name"
              className="col-span-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--wp-text)] sm:col-span-1"
            />
            <select
              value={goalType}
              onChange={(e) => setGoalType(e.target.value as 'goal' | 'penalty' | 'own_goal')}
              className="rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2 py-1.5 text-xs font-semibold text-[var(--wp-text)]"
            >
              <option value="goal">Goal</option>
              <option value="penalty">Penalty</option>
              <option value="own_goal">Own Goal</option>
            </select>
            <button
              type="button"
              onClick={addGoalEvent}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#16A34A]/20 px-3 py-1.5 text-xs font-black text-[#22C55E] hover:bg-[#16A34A]/30"
            >
              <Plus className="h-3.5 w-3.5" /> Add Goal
            </button>
          </div>

          {goalEvents.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {goalEvents.map((g) => (
                <span
                  key={g.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1 text-[11px] font-semibold"
                >
                  <span>⚽</span>
                  {g.minute && <span className="font-black text-[var(--wp-gold)] tabular-nums">{g.minute}</span>}
                  <span>{g.playerName}</span>
                  <span className="text-[10px] text-[var(--wp-muted)]">
                    ({g.team === 'home' ? 'H' : 'A'}
                    {g.type === 'penalty' ? ' · P' : g.type === 'own_goal' ? ' · OG' : ''})
                  </span>
                  <button
                    type="button"
                    onClick={() => removeGoalEvent(g.id)}
                    className="ml-0.5 text-[var(--wp-muted)] hover:text-[#EF4444]"
                    aria-label="Remove goal"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={!canEdit || saving}
          className="h-10 w-full rounded-lg bg-[#10e682] text-xs font-black text-[#0b0c0d] transition hover:bg-[#00d97e] disabled:opacity-50"
        >
          {saving ? 'Saving…' : editingId ? 'Update Match & Sync Live' : 'Add & Publish Match'}
        </button>
      </form>

      {/* Saved Custom Matches List */}
      <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-black uppercase tracking-wide text-[var(--wp-muted)]">
            Admin-Added Matches ({customMatches.length})
          </h4>
          {loading && <span className="text-[11px] text-[var(--wp-muted)]">Refreshing…</span>}
        </div>
        {customMatches.length === 0 ? (
          <p className="text-xs text-[var(--wp-muted)]">
            No custom matches added yet. Use the form above to publish a match across any sport and league.
          </p>
        ) : (
          <div className="space-y-2">
            {customMatches.map((m) => {
              const sport = getSportDisplay(m.league.sport.slug || m.league.sport.name);
              const { date, time } = TimeFormatter.kickoffDateAndTime(m.kickoff);
              return (
                <div
                  key={m.id}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-[var(--wp-muted)]">
                      <span className="inline-flex items-center gap-1 rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[var(--wp-text)]">
                        {sport.icon} {sport.label}
                      </span>
                      <span>
                        {m.league.country ? `${getCountryFlag(m.league.country)} ${m.league.country} · ` : ''}
                        {m.league.name}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 uppercase ${
                          m.status === 'live'
                            ? 'bg-[#EF4444]/20 text-[#EF4444]'
                            : m.status === 'finished'
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'bg-sky-500/20 text-sky-400'
                        }`}
                      >
                        {m.status}
                        {m.livePeriod ? ` · ${m.livePeriod}` : ''}
                      </span>
                    </div>
                    <div className="font-black text-[var(--wp-text)]">
                      {m.home.name}{' '}
                      <span className="mx-1 font-mono text-[var(--wp-gold)] tabular-nums">
                        {m.homeScore}-{m.awayScore}
                      </span>{' '}
                      {m.away.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold text-[var(--wp-muted)] tabular-nums">
                      <span>{date} · KO {time}</span>
                      {m.htHomeScore != null && m.htAwayScore != null && (
                        <span>HT {m.htHomeScore}-{m.htAwayScore}</span>
                      )}
                      {m.secondHalfStart && <span>2H {m.secondHalfStart}</span>}
                      {m.ftEndedAt && <span>FT End {m.ftEndedAt}</span>}
                      {m.goalEvents && m.goalEvents.length > 0 && (
                        <span>⚽ {m.goalEvents.length} goal{m.goalEvents.length > 1 ? 's' : ''}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => startEdit(m)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1.5 text-[11px] font-bold hover:border-[#10e682] disabled:opacity-45"
                    >
                      <Edit3 className="h-3 w-3" /> Edit
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => void handleDelete(m)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1.5 text-[11px] font-bold text-[#EF4444] hover:bg-[#EF4444]/20 disabled:opacity-45"
                    >
                      <Trash2 className="h-3 w-3" /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
