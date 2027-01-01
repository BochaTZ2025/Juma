import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  CalendarClock,
  CheckCircle2,
  Copy,
  Edit3,
  Gift,
  Printer,
  QrCode,
  Radio,
  RefreshCw,
  Save,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { BookingShareModal } from '../components/BetVerificationModals';
import { TeamBadge } from '../components/MatchComponents';
import { localEngine } from '../data/localEngine';
import { readServerToken } from '../data/storage';
import {
  BetBuilderHelper,
  Cut1Helper,
  MatchFilterHelper,
  MatchTimeFormatter,
  MoneyFormatter,
  OddsFormatter,
  PayoutCalculator,
  SystemBetCalculator,
  TimeFormatter,
  TwoUpHelper,
  getCountryFlag,
  getSportDisplay,
} from '../domain/businessLogic';
import { BetMode, Lang, type MatchRow, type OddsChangePreference, type Selection } from '../domain/types';
import { useApp } from '../state/AppContext';
import { decodeQrFromFile } from '../utils/qrAndReceipt';
import { safeReadJson, safeReadJsonOrNull } from '../utils/safeFetch';

function resolveLiveMatchForSelection(
  sel: Selection,
  byId: Map<string, MatchRow>,
  byTeams: Map<string, MatchRow>
): MatchRow | null {
  const direct = byId.get(sel.matchId);
  if (direct) return direct;
  const normalizedLabel = sel.matchLabel.toLowerCase().replace(/\s+/g, ' ').trim();
  return byTeams.get(normalizedLabel) ?? null;
}

export const BetSlipScreen: React.FC = () => {
  const {
    lang,
    session,
    wallet,
    matches,
    selections,
    stake,
    setStake,
    betMode,
    setBetMode,
    quickStakes,
    saveQuickStakes,
    savedSlips,
    vouchers,
    payoutConfig,
    oddsFormat,
    oddsDirections,
    oddsChangePref,
    setOddsChangePref,
    quickBetEnabled,
    setQuickBetEnabled,
    removeSelection,
    clearSelections,
    replaceSelections,
    activeBookingCode,
    regenerateBookingCode,
    applyLoadedBooking,
    refreshAll,
    navigate,
    showToast,
  } = useApp();
  const sw = lang === Lang.SW;
  const currency = session?.currency || 'USD';

  const [bookingCodeInput, setBookingCodeInput] = useState('');
  const [selectedSystemK, setSelectedSystemK] = useState<number | null>(null);
  const [selectedVoucherId, setSelectedVoucherId] = useState<string | null>(null);
  const [taxExpanded, setTaxExpanded] = useState(false);
  const [showEditPresets, setShowEditPresets] = useState(false);
  const [presetInput, setPresetInput] = useState(quickStakes.join(', '));
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [busyPlace, setBusyPlace] = useState(false);
  const [oddsAlerts, setOddsAlerts] = useState<string[]>([]);
  const [confirmedReceipt, setConfirmedReceipt] = useState<{
    betCode: string;
    verificationCode: string;
    stake: number;
    totalOdds: number;
    finalPayout: number;
    legsCount: number;
    placedAt: string;
  } | null>(null);
  const qrInputRef = useRef<HTMLInputElement | null>(null);

  const { matchesById, matchesByTeams } = useMemo(() => {
    const idMap = new Map<string, MatchRow>();
    const teamMap = new Map<string, MatchRow>();
    for (const m of matches) {
      idMap.set(m.id, m);
      const label = `${m.home.name} vs ${m.away.name}`.toLowerCase().replace(/\s+/g, ' ').trim();
      if (!teamMap.has(label)) {
        teamMap.set(label, m);
      }
    }
    return { matchesById: idMap, matchesByTeams: teamMap };
  }, [matches]);

  const liveLegsCount = useMemo(() => {
    let count = 0;
    for (const sel of selections) {
      const m = resolveLiveMatchForSelection(sel, matchesById, matchesByTeams);
      if (m && MatchFilterHelper.isLive(m)) count += 1;
    }
    return count;
  }, [selections, matchesById, matchesByTeams]);

  const systemOptions = useMemo(() => SystemBetCalculator.optionsFor(selections), [selections]);
  const activeSystemOption =
    systemOptions.find((o) => o.k === selectedSystemK) ?? systemOptions[0] ?? null;

  const usableVouchers = useMemo(() => {
    const now = Date.now();
    return vouchers.filter(
      (v) =>
        !v.used &&
        Date.parse(v.expiresAt) > now &&
        selections.length >= v.minLegs
    );
  }, [vouchers, selections.length]);

  const selectedVoucher = usableVouchers.find((v) => v.id === selectedVoucherId) ?? null;
  const effectiveStake = selectedVoucher ? selectedVoucher.amount : stake;
  const cut1Eligible = useMemo(
    () => betMode === BetMode.MULTIPLE && Cut1Helper.isTicketEligible(selections),
    [betMode, selections]
  );
  const cut1QualifiedLegs = useMemo(
    () => selections.filter((s) => s.price >= 1.25).length,
    [selections]
  );

  const payout = useMemo(() => {
    if (betMode === BetMode.SYSTEM && activeSystemOption) {
      return SystemBetCalculator.calculateSystemPayout(
        effectiveStake,
        selections,
        activeSystemOption.k,
        payoutConfig
      );
    }
    return PayoutCalculator.calculatePayout(
      effectiveStake,
      selections,
      payoutConfig,
      betMode === BetMode.BET_BUILDER,
      selectedVoucher ? selectedVoucher.amount : 0
    );
  }, [betMode, activeSystemOption, effectiveStake, selections, payoutConfig, selectedVoucher]);

  const limits = localEngine.getCountryLimits(session?.country, session?.currency);
  const balance = wallet?.balance ?? 0;
  const stakeError =
    selectedVoucher != null
      ? null
      : effectiveStake < limits.minBet
        ? sw
          ? `Kiasi cha chini ni ${currency} ${MoneyFormatter.intComma(limits.minBet)}`
          : `Minimum stake is ${currency} ${MoneyFormatter.intComma(limits.minBet)}`
        : effectiveStake > limits.maxBet
          ? sw
            ? `Kiasi cha juu ni ${currency} ${MoneyFormatter.intComma(limits.maxBet)}`
            : `Maximum stake is ${currency} ${MoneyFormatter.intComma(limits.maxBet)}`
          : null;

  const handleLoadCode = async (code: string) => {
    const clean = code
      .trim()
      .toUpperCase()
      .replace('WINPARI:BOOK:', '')
      .replace(/[^A-Z0-9]/g, '');
    if (!clean) return;
    let loaded = localEngine.loadBookingCode(clean);
    if (!loaded) {
      try {
        const res = await fetch(`/api/booking/${encodeURIComponent(clean)}`);
        if (res.ok) {
          const data = await safeReadJson<{
            ok?: boolean;
            booking?: { stake?: number; selections?: Selection[] };
          }>(res);
          if (data.ok && data.booking && Array.isArray(data.booking.selections) && data.booking.selections.length > 0) {
            loaded = {
              stake: Number(data.booking.stake || 0),
              selections: data.booking.selections,
            };
          }
        }
      } catch {
        // network error handled below
      }
    }
    if (!loaded || loaded.selections.length === 0) {
      showToast(sw ? 'Booking code haijapatikana.' : 'Booking code not found.');
      return;
    }
    applyLoadedBooking(clean, loaded.selections, loaded.stake > 0 ? loaded.stake : undefined);
    showToast(
      sw
        ? `Mkeka umepakiwa (${loaded.selections.length} mechi)`
        : `Betslip loaded (${loaded.selections.length} selections)`
    );
  };

  const ensureBookingCode = (): string => {
    const code =
      activeBookingCode ||
      localEngine.createBookingCode(selections, effectiveStake, false);
    fetch('/api/booking/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, selections, stake: effectiveStake }),
    }).catch(() => {});
    return code;
  };

  const handleQrFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const raw = await decodeQrFromFile(file);
    if (!raw) {
      showToast(sw ? 'QR code haikusomeka kwenye picha hii' : 'Could not read a QR code from this image');
      return;
    }
    const clean = raw.replace('WINPARI:BOOK:', '').trim();
    setBookingCodeInput(clean);
    void handleLoadCode(clean);
  };

  const handleRefreshOdds = () => {
    const updated = localEngine.refreshLiveOddsForSelections(selections);
    const diffs: string[] = [];
    updated.forEach((u, i) => {
      const prev = selections[i];
      if (prev && Math.abs(prev.price - u.price) > 0.005) {
        diffs.push(`${u.matchLabel}: ${prev.price.toFixed(2)} -> ${u.price.toFixed(2)}`);
      }
    });
    if (diffs.length > 0) {
      replaceSelections(updated);
      setOddsAlerts(diffs);
      showToast(sw ? 'Odds zimesasishwa!' : 'Odds updated!');
    } else {
      setOddsAlerts([]);
      showToast(sw ? 'Odds zote bado ziko sawa.' : 'All odds are still up to date.');
    }
  };

  const handlePlaceBet = async () => {
    if (!session) {
      navigate('auth?mode=login');
      return;
    }
    const token = readServerToken();
    if (!token) {
      localEngine.signOut();
      refreshAll();
      showToast(sw ? 'Tafadhali ingia tena kuthibitisha akaunti yako.' : 'Your session expired. Please sign in again to place your bet.');
      navigate('auth?mode=login');
      return;
    }

    setBusyPlace(true);
    try {
      const clientExpectedPrices: Record<string, number> = {};
      const twoUpEligibleByOddId: Record<string, boolean> = {};
      for (const s of selections) {
        clientExpectedPrices[s.oddId] = s.price;
        const lm = resolveLiveMatchForSelection(s, matchesById, matchesByTeams);
        twoUpEligibleByOddId[s.oddId] = TwoUpHelper.canOfferOnMatch(lm, s.marketName, s.label);
      }
      const syncedSelections = localEngine.refreshLiveOddsForSelections(selections);
      await localEngine.flushServerSync();

      const res = await fetch('/api/bets/place', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          selections: syncedSelections,
          betMode,
          stake: effectiveStake,
          systemK: betMode === BetMode.SYSTEM ? activeSystemOption?.k ?? null : null,
          voucherId: selectedVoucher?.id ?? null,
          oddsChangePref,
          clientExpectedPrices,
          twoUpEligibleByOddId,
        }),
      });

      const data = (await safeReadJsonOrNull<{
        ok?: boolean;
        error?: string;
        code?: string;
        updatedSelections?: Selection[];
        bet?: Parameters<typeof localEngine.applyServerBet>[0];
        newBalance?: number;
      }>(res)) ?? {};

      if (res.status === 401) {
        localEngine.signOut();
        refreshAll();
        showToast(sw ? 'Muda wa akaunti umekwisha. Tafadhali ingia tena.' : 'Your session expired. Please sign in again to place your bet.');
        navigate('auth?mode=login');
        return;
      }

      if (!res.ok || !data.ok || !data.bet) {
        if (data.updatedSelections && Array.isArray(data.updatedSelections)) {
          const diffs: string[] = [];
          data.updatedSelections.forEach((u, i) => {
            const prev = selections[i];
            if (prev && Math.abs(prev.price - u.price) > 0.005) {
              diffs.push(`${u.matchLabel}: ${prev.price.toFixed(2)} → ${u.price.toFixed(2)}`);
            }
          });
          replaceSelections(data.updatedSelections);
          setOddsAlerts(diffs);
        }
        throw new Error(data.error || (sw ? 'Imeshindikana kuweka dau kwenye seva' : 'Failed to place bet on server'));
      }

      localEngine.applyServerBet(
        data.bet,
        typeof data.newBalance === 'number' ? data.newBalance : null,
        selectedVoucher?.id ?? null
      );
      setOddsAlerts([]);
      setConfirmedReceipt({
        betCode: String(data.bet.betCode || data.bet.id.slice(0, 8)),
        verificationCode: String(data.bet.verificationCode || ''),
        stake: Number(data.bet.stake || effectiveStake),
        totalOdds: Number(data.bet.totalOdds || payout.totalOdds),
        finalPayout: Number(data.bet.finalPayout || payout.payout),
        legsCount: Array.isArray(data.bet.legs) ? data.bet.legs.length : selections.length,
        placedAt: String(data.bet.placedAt || new Date().toISOString()),
      });
      clearSelections();
      setSelectedVoucherId(null);
      refreshAll();
      showToast(
        sw
          ? `Tiketi #${data.bet.betCode} imethibitishwa!`
          : `Bet placed successfully! Ticket #${data.bet.betCode}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Bet failed');
    } finally {
      setBusyPlace(false);
    }
  };

  const betBuilderGroups = useMemo(
    () => (betMode === BetMode.BET_BUILDER ? BetBuilderHelper.buildGroups(selections) : []),
    [betMode, selections]
  );

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-3 py-4 pb-28 sm:px-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-black tracking-tight">
            {sw ? 'Mkeka' : 'Betslip'} ({selections.length})
          </h1>
          {liveLegsCount > 0 && (
            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#22C55E] tabular-nums">
              <Radio className="h-3.5 w-3.5" />
              {liveLegsCount} LIVE
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickBetEnabled(!quickBetEnabled)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition ${
              quickBetEnabled
                ? 'bg-[#10e682] text-[#0b0c0d]'
                : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
            }`}
          >
            <Zap className="h-3.5 w-3.5 shrink-0" />
            1-Click {quickBetEnabled ? 'ON' : 'OFF'}
          </button>
          {selections.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleRefreshOdds}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 text-xs font-bold hover:border-[var(--wp-gold)]/60"
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                {sw ? 'Sasisha Odds' : 'Refresh Odds'}
              </button>
              <button
                type="button"
                onClick={clearSelections}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EF4444]/15 px-3 text-xs font-bold text-[#EF4444] hover:bg-[#EF4444]/25"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                {sw ? 'Futa Zote' : 'Clear All'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-1">
        {[
          { mode: BetMode.SINGLE, label: 'Single' },
          { mode: BetMode.MULTIPLE, label: 'Multiple' },
          { mode: BetMode.SYSTEM, label: 'System' },
          { mode: BetMode.BET_BUILDER, label: 'Builder' },
        ].map((m) => (
          <button
            key={m.mode}
            type="button"
            onClick={() => setBetMode(m.mode)}
            className={`min-h-[40px] rounded-lg py-2 text-xs font-extrabold transition ${
              betMode === m.mode
                ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)] shadow-xs'
                : 'text-[var(--wp-muted)] hover:bg-[var(--wp-surface-variant)] hover:text-[var(--wp-text)]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {confirmedReceipt && (
        <div className="wp-card wp-animate-confirm border border-[var(--wp-primary)]/45 bg-[var(--wp-primary)]/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-black text-[var(--wp-primary)]">
              <CheckCircle2 className="h-5 w-5" />
              Bet Placed Successfully
            </div>
            <button
              type="button"
              onClick={() => setConfirmedReceipt(null)}
              className="text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
              aria-label="Dismiss receipt"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div>
              <div className="text-[var(--wp-muted)]">Reference</div>
              <div className="font-mono font-black">#{confirmedReceipt.betCode}</div>
            </div>
            <div>
              <div className="text-[var(--wp-muted)]">Accepted Odds</div>
              <div className="font-black tabular-nums">{confirmedReceipt.totalOdds.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[var(--wp-muted)]">Stake</div>
              <div className="font-black tabular-nums">{currency} {MoneyFormatter.tsh(confirmedReceipt.stake)}</div>
            </div>
            <div>
              <div className="text-[var(--wp-muted)]">Potential Return</div>
              <div className="font-black text-[var(--wp-primary)] tabular-nums">{currency} {MoneyFormatter.tsh(confirmedReceipt.finalPayout)}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(confirmedReceipt.betCode);
                showToast(`Reference copied: ${confirmedReceipt.betCode}`);
              }}
              className="wp-btn-secondary inline-flex h-9 items-center gap-1.5 px-3 text-xs"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Ref
            </button>
            <button
              type="button"
              onClick={() => navigate('my-bets')}
              className="wp-btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-xs"
            >
              View in My Bets
            </button>
          </div>
        </div>
      )}

      {selections.length === 0 ? (
        <div className="space-y-4">
          {/* Booking Code Loader + QR Scan (when empty) */}
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3.5 space-y-3">
            <div className="text-xs font-bold text-[var(--wp-muted)]">
              {sw ? 'Pakia Mkeka kwa Booking Code au QR' : 'Load Betslip by Booking Code or QR'}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={bookingCodeInput}
                onChange={(e) => setBookingCodeInput(e.target.value.toUpperCase())}
                placeholder={sw ? 'Weka Booking Code (mf. WXHT5)' : 'Enter Booking Code (e.g. WXHT5)'}
                className="min-h-[44px] flex-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm font-bold focus:border-[var(--wp-primary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleLoadCode(bookingCodeInput)}
                disabled={!bookingCodeInput.trim()}
                className="wp-btn-primary min-h-[44px] whitespace-nowrap px-4 text-xs disabled:opacity-50"
              >
                {sw ? 'Pakia' : 'Load'}
              </button>
              <button
                type="button"
                onClick={() => qrInputRef.current?.click()}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)]"
                title="Scan QR Image"
                aria-label="Scan QR Image"
              >
                <QrCode className="h-4 w-4 text-[var(--wp-gold)]" />
              </button>
              <input
                ref={qrInputRef}
                type="file"
                accept="image/*"
                onChange={handleQrFile}
                className="hidden"
              />
            </div>

            {savedSlips.length > 0 && (
              <div className="no-scrollbar flex gap-2 overflow-x-auto pt-0.5">
                {savedSlips.map((slip) => (
                  <button
                    key={slip.id}
                    type="button"
                    onClick={() => {
                      if (slip.code) {
                        applyLoadedBooking(slip.code, slip.selections, slip.stake);
                      } else {
                        replaceSelections(slip.selections);
                        setStake(slip.stake);
                      }
                      showToast(sw ? `${slip.name} imepakiwa` : `${slip.name} loaded`);
                    }}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-3 text-xs font-bold"
                  >
                    <BookmarkCheck className="h-3.5 w-3.5 text-[var(--wp-success)]" />
                    {slip.code || slip.name} ({slip.selections.length})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="wp-card space-y-3 p-10 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-bg)] text-[var(--wp-primary)]">
              <Bookmark className="h-6 w-6" />
            </div>
            <div className="text-base font-black">{sw ? 'Mkeka wako hauna mechi' : 'Your betslip is empty'}</div>
            <p className="mx-auto max-w-sm text-xs leading-relaxed text-[var(--wp-muted)]">
              {sw
                ? 'Chagua odds kutoka ukurasa wa Sports au Live ili kuanza kuweka dau na kuona muda wa mechi au matokeo ya moja kwa moja.'
                : 'Tap any odds from Sports or Live to build your ticket and track live match scores.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('home')}
              className="wp-btn-primary min-h-[44px] px-6 py-2.5 text-xs"
            >
              {sw ? 'Chagua Mechi' : 'Browse Matches'}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.35fr_1fr] lg:items-start lg:gap-5">
          {/* LEFT COLUMN: Ticket Legs & Booking Code */}
          <div className="space-y-3.5">
            {/* Cut-1 Insurance Indicator */}
            {betMode === BetMode.MULTIPLE && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  cut1Eligible
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                    : 'border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    {cut1Eligible
                      ? sw
                        ? 'Cut-1 Insurance ACTIVE: Ikikata mechi 1, dau linarejeshwa kama Free Bet'
                        : 'Cut-1 Insurance ACTIVE: If 1 leg loses, stake is refunded as a Free Bet'
                      : sw
                        ? `Cut-1 Insurance: Ongeza mechi ${Math.max(0, 5 - cut1QualifiedLegs)} (@1.25+)`
                        : `Cut-1 Insurance: Add ${Math.max(0, 5 - cut1QualifiedLegs)} more leg(s) at @1.25+`}
                  </span>
                  <span className="tabular-nums font-black">{Math.min(cut1QualifiedLegs, 5)}/5</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--wp-surface-variant)]">
                  <div
                    className={`h-full transition-all ${cut1Eligible ? 'bg-emerald-500' : 'bg-[var(--wp-gold)]'}`}
                    style={{ width: `${Math.min(100, (cut1QualifiedLegs / 5) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {betMode === BetMode.BET_BUILDER && betBuilderGroups.length > 0 && (
              <div className="flex items-center gap-2 rounded-xl border border-[#EAB308]/35 bg-[#EAB308]/10 px-3.5 py-2.5 text-xs font-bold text-[#EAB308]">
                <Sparkles className="h-4 w-4 shrink-0" />
                {sw ? `Bet Builder Active (${betBuilderGroups.length} mechi)` : `Bet Builder Active (${betBuilderGroups.length} match)`}
              </div>
            )}

            {oddsAlerts.length > 0 && (
              <div className="rounded-xl border border-[#EAB308]/50 bg-[#EAB308]/10 p-3 text-xs text-[#EAB308]">
                <div className="flex items-center gap-1.5 font-extrabold">
                  <AlertTriangle className="h-4 w-4" />
                  {sw ? 'Mabadiliko ya Odds:' : 'Odds Changes:'}
                </div>
                {oddsAlerts.map((a, i) => (
                  <div key={i} className="mt-1 tabular-nums">
                    • {a}
                  </div>
                ))}
              </div>
            )}

            {/* Ticket Selections List */}
            <div className="wp-card divide-y divide-[var(--wp-border)] overflow-hidden">
              {selections.map((sel, index) => {
                const liveMatch = resolveLiveMatchForSelection(sel, matchesById, matchesByTeams);
                const isLive = Boolean(liveMatch && MatchFilterHelper.isLive(liveMatch));
                const isFinished = liveMatch?.status === 'finished';
                const kickoffIso = sel.kickoff || liveMatch?.kickoff || null;
                const { date: koDate, time: koTime } = TimeFormatter.kickoffDateAndTime(kickoffIso);

                const [parsedHome, parsedAway] = sel.matchLabel.split(/\s+vs\s+/i);
                const homeName = liveMatch?.home.name || parsedHome || sel.matchLabel;
                const awayName = liveMatch?.away.name || parsedAway || '';
                const sportSlug = liveMatch?.league.sport.slug || 'football';

                return (
                  <div key={sel.oddId} className="p-3.5 transition hover:bg-[var(--wp-surface-variant)]/35">
                    {/* Row 1: Leg number & League + Match Clock / Kickoff Time */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5 text-[var(--wp-muted)]">
                        <span className="font-black text-[var(--wp-text)] tabular-nums">#{index + 1}</span>
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[var(--wp-surface-variant)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--wp-text)]">
                          <span aria-hidden="true">{getSportDisplay(sel.sportName || sportSlug).icon}</span>
                          <span>{getSportDisplay(sel.sportName || sportSlug).shortLabel}</span>
                        </span>
                        {liveMatch ? (
                          <span className="inline-flex items-center gap-1 truncate font-semibold">
                            <span>·</span>
                            <span className="text-xs leading-none">{getCountryFlag(liveMatch.league.country || liveMatch.league.name)}</span>
                            <span>
                              {liveMatch.league.country ? `${liveMatch.league.country} · ` : ''}
                              {liveMatch.league.name}
                            </span>
                          </span>
                        ) : (
                          <span className="truncate font-semibold">· Sportsbook</span>
                        )}
                      </div>

                      {isLive && liveMatch ? (
                        <div className="flex items-center gap-2 font-extrabold tabular-nums">
                          <span className="inline-flex items-center gap-1 text-[#22C55E]">
                            <Radio className="h-3 w-3" />
                            LIVE
                          </span>
                          <span className="text-[var(--wp-muted)]">·</span>
                          <span className="text-[#22C55E]">
                            {liveMatch.livePeriod === 'HT'
                              ? 'HT'
                              : MatchTimeFormatter.formatLiveClockBadge(liveMatch)}
                          </span>
                        </div>
                      ) : isFinished && liveMatch ? (
                        <div className="flex items-center gap-1.5 font-bold text-[var(--wp-muted)] tabular-nums">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            FT · {liveMatch.homeScore}-{liveMatch.awayScore}
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1 font-semibold text-[var(--wp-muted)] tabular-nums">
                          <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                          <span>{koDate && koTime ? `${koDate} · ${koTime}` : sw ? 'Ratiba hivi karibuni' : 'Kickoff TBA'}</span>
                        </div>
                      )}
                    </div>

                    {/* Row 2: Teams + Live Result Scoreline */}
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        {awayName ? (
                          <div className="flex flex-wrap items-center gap-2 text-sm font-black leading-snug">
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <TeamBadge
                                name={homeName}
                                shortName={liveMatch?.home.shortName}
                                logoUrl={liveMatch?.home.logoUrl}
                                sportSlug={sportSlug}
                                size="sm"
                              />
                              <span className="truncate">{homeName}</span>
                            </span>
                            <span className="text-xs font-bold text-[var(--wp-muted)]">vs</span>
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <TeamBadge
                                name={awayName}
                                shortName={liveMatch?.away.shortName}
                                logoUrl={liveMatch?.away.logoUrl}
                                sportSlug={sportSlug}
                                size="sm"
                              />
                              <span className="truncate">{awayName}</span>
                            </span>
                          </div>
                        ) : (
                          <div className="truncate text-sm font-black">{sel.matchLabel}</div>
                        )}
                      </div>

                      {isLive && liveMatch && (
                        <div className="shrink-0 rounded-lg border border-[#22C55E]/35 bg-[#22C55E]/10 px-2.5 py-1 text-center tabular-nums">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-[#22C55E]">
                            {sportSlug === 'basketball' ? (sw ? 'Pointi' : 'Pts') : sw ? 'Matokeo' : 'Score'}
                          </div>
                          <div className="text-sm font-black text-[var(--wp-text)]">
                            {liveMatch.homeScore} - {liveMatch.awayScore}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Row 3: Selected Market / Pick + Odds + Remove */}
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--wp-border)]/60 pt-2">
                      <div className="min-w-0 flex-1 text-xs">
                        <span className="text-[var(--wp-muted)]">{sel.marketName}</span>
                        <span className="mx-1.5 text-[var(--wp-muted)]">·</span>
                        <span className="font-extrabold text-[var(--wp-text)]">{sel.label}</span>
                        {TwoUpHelper.canOfferOnMatch(liveMatch, sel.marketName, sel.label) && (
                          <span className="ml-2 inline-flex items-center rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-black text-emerald-400">
                            2-UP
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const dir = oddsDirections[sel.oddId];
                          return (
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-black tabular-nums ${
                                dir === 'up'
                                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                                  : dir === 'down'
                                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-400'
                                    : 'border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-gold)]'
                              }`}
                            >
                              {OddsFormatter.format(sel.price, oddsFormat)}
                              {dir === 'up' && <span className="text-[10px]">▲</span>}
                              {dir === 'down' && <span className="text-[10px]">▼</span>}
                            </span>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => removeSelection(sel.oddId)}
                          aria-label={sw ? `Ondoa ${sel.matchLabel}` : `Remove ${sel.matchLabel}`}
                          title={sw ? 'Ondoa chaguo' : 'Remove selection'}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[var(--wp-muted)] transition hover:bg-[#EF4444]/10 hover:text-[#EF4444]"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* System Options */}
            {betMode === BetMode.SYSTEM && (
              <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-[var(--wp-muted)]">
                  {sw ? 'Chagua Mfumo (System):' : 'Choose System:'}
                </div>
                {systemOptions.length === 0 ? (
                  <p className="text-xs text-[#EAB308]">
                    {sw
                      ? 'Inahitaji angalau mechi 3 tofauti kutumia System Bet.'
                      : 'Requires at least 3 selections from different matches for a System Bet.'}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {systemOptions.map((opt) => (
                      <button
                        key={opt.k}
                        type="button"
                        onClick={() => setSelectedSystemK(opt.k)}
                        className={`min-h-[40px] rounded-lg px-3.5 text-xs font-bold transition ${
                          activeSystemOption?.k === opt.k
                            ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                            : 'border border-[var(--wp-border)] bg-[var(--wp-surface-variant)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Generated 5-Char Booking Code + Loader / QR Scan */}
            <div className="wp-card space-y-3 p-3.5">
              {activeBookingCode && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--wp-primary)]/35 bg-[var(--wp-primary)]/10 px-3.5 py-2.5">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                      {sw ? 'Booking Code Yako (Herufi & Namba 5)' : 'Your Booking Code'}
                    </div>
                    <div className="font-mono text-xl font-black tracking-widest text-[var(--wp-primary)]">
                      {activeBookingCode}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const code = ensureBookingCode();
                        navigator.clipboard?.writeText(code);
                        showToast(sw ? `Booking code imenakiliwa: ${code}` : `Booking code copied: ${code}`);
                      }}
                      className="wp-btn-secondary inline-flex min-h-[36px] items-center gap-1 px-2.5 text-xs"
                    >
                      <Copy className="h-3.5 w-3.5 text-[var(--wp-primary)]" />
                      {sw ? 'Nakili' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareCode(ensureBookingCode())}
                      className="wp-btn-primary inline-flex min-h-[36px] items-center gap-1 px-2.5 text-xs"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      {sw ? 'Shiriki / QR' : 'Share'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = regenerateBookingCode();
                        if (next) showToast(sw ? `Booking code mpya: ${next}` : `New booking code: ${next}`);
                      }}
                      title={sw ? 'Tengeneza code mpya' : 'Generate new booking code'}
                      aria-label={sw ? 'Tengeneza code mpya' : 'Generate new booking code'}
                      className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={bookingCodeInput}
                  onChange={(e) => setBookingCodeInput(e.target.value.toUpperCase())}
                  placeholder={sw ? 'Pakia Booking Code (mf. WXHT5)' : 'Load Booking Code (e.g. WXHT5)'}
                  className="wp-input min-h-[44px] flex-1 px-3 py-2 text-xs font-bold"
                />
                <button
                  type="button"
                  onClick={() => handleLoadCode(bookingCodeInput)}
                  disabled={!bookingCodeInput.trim()}
                  className="wp-btn-primary min-h-[44px] whitespace-nowrap px-3.5 text-xs disabled:opacity-50"
                >
                  {sw ? 'Pakia' : 'Load'}
                </button>
                <button
                  type="button"
                  onClick={() => qrInputRef.current?.click()}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)]"
                  title="Scan QR Image"
                  aria-label="Scan QR Image"
                >
                  <QrCode className="h-4 w-4 text-[var(--wp-gold)]" />
                </button>
                <input
                  ref={qrInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleQrFile}
                  className="hidden"
                />
              </div>

              {savedSlips.length > 0 && (
                <div className="no-scrollbar flex gap-2 overflow-x-auto pt-0.5">
                  {savedSlips.map((slip) => (
                    <button
                      key={slip.id}
                      type="button"
                      onClick={() => {
                        if (slip.code) {
                          applyLoadedBooking(slip.code, slip.selections, slip.stake);
                        } else {
                          replaceSelections(slip.selections);
                          setStake(slip.stake);
                        }
                        showToast(sw ? `${slip.name} imepakiwa` : `${slip.name} loaded`);
                      }}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-2.5 text-[11px] font-bold"
                    >
                      <BookmarkCheck className="h-3 w-3 text-[var(--wp-success)]" />
                      {slip.code || slip.name} ({slip.selections.length})
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Sticky Stake, Payout & Actions */}
          <div className="space-y-3.5 lg:sticky lg:top-20">
            {/* Free Bet Vouchers */}
            {usableVouchers.length > 0 && (
              <div className="rounded-xl border border-[#22C55E]/40 bg-[#22C55E]/10 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#22C55E]">
                  <Gift className="h-4 w-4" />
                  {sw ? `Free Bet Inapatikana (${usableVouchers.length})` : `Free Bets Available (${usableVouchers.length})`}
                </div>
                <div className="flex flex-wrap gap-2">
                  {usableVouchers.map((v) => {
                    const active = selectedVoucherId === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVoucherId(active ? null : v.id)}
                        className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-bold ${
                          active ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]' : 'bg-[var(--wp-surface)] text-[var(--wp-text)]'
                        }`}
                      >
                        {v.title} ({currency} {MoneyFormatter.intComma(v.amount)})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Ticket Summary & Stake Card */}
            <div className="wp-card space-y-3.5 p-4">
              {/* Ticket Top Metrics */}
              <div className="grid grid-cols-3 divide-x divide-[var(--wp-border)] rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] py-2 text-center">
                <div className="px-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--wp-muted)]">
                    {sw ? 'Mechi' : 'Legs'}
                  </div>
                  <div className="text-sm font-black tabular-nums">{selections.length}</div>
                </div>
                <div className="px-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--wp-muted)]">Total Odds</div>
                  <div className="text-sm font-black text-[var(--wp-gold)] tabular-nums">
                    {payout.totalOdds.toFixed(2)}
                  </div>
                </div>
                <div className="px-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--wp-muted)]">
                    {sw ? 'Aina' : 'Type'}
                  </div>
                  <div className="truncate text-xs font-black pt-0.5">
                    {betMode === BetMode.SINGLE
                      ? 'Single'
                      : betMode === BetMode.MULTIPLE
                        ? 'Multi'
                        : betMode === BetMode.SYSTEM
                          ? activeSystemOption?.label || 'System'
                          : 'Builder'}
                  </div>
                </div>
              </div>

              {/* Stake Input & Quick Increment + Presets */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="wp-stake-input" className="text-xs font-bold">
                    {sw ? `Kiasi cha Dau (${currency})` : `Stake (${currency})`}
                  </label>
                  <div className="flex items-center gap-2">
                    {session && (
                      <span className="text-[11px] font-bold text-[var(--wp-muted)] tabular-nums">
                        {sw ? 'Salio:' : 'Bal:'} <strong className="text-[var(--wp-text)]">{MoneyFormatter.tsh(balance)}</strong>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPresetInput(quickStakes.join(', '));
                        setShowEditPresets(true);
                      }}
                      className="inline-flex min-h-[32px] items-center gap-1 text-xs font-bold text-[var(--wp-success)]"
                    >
                      <Edit3 className="h-3 w-3" />
                      Presets
                    </button>
                  </div>
                </div>

                <input
                  id="wp-stake-input"
                  type="number"
                  disabled={selectedVoucher != null}
                  value={selectedVoucher ? selectedVoucher.amount : stake}
                  onChange={(e) => setStake(Number(e.target.value) || 0)}
                  className="min-h-[48px] w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3.5 py-2.5 text-lg font-black tabular-nums focus:border-[var(--wp-primary)] focus:outline-none disabled:opacity-60"
                />

                {/* Quick Increments: +100, +500, Max */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={selectedVoucher != null}
                    onClick={() => setStake(Math.min(limits.maxBet, Math.max(0, stake) + 100))}
                    className="min-h-[36px] rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-xs font-extrabold tabular-nums hover:border-[var(--wp-gold)] disabled:opacity-50"
                  >
                    +100
                  </button>
                  <button
                    type="button"
                    disabled={selectedVoucher != null}
                    onClick={() => setStake(Math.min(limits.maxBet, Math.max(0, stake) + 500))}
                    className="min-h-[36px] rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-xs font-extrabold tabular-nums hover:border-[var(--wp-gold)] disabled:opacity-50"
                  >
                    +500
                  </button>
                  <button
                    type="button"
                    disabled={selectedVoucher != null}
                    onClick={() => {
                      const maxStake = session
                        ? Math.min(limits.maxBet, Math.floor(balance))
                        : limits.maxBet;
                      setStake(Math.max(limits.minBet, maxStake));
                    }}
                    className="min-h-[36px] rounded-lg border border-[#EAB308]/50 bg-[#EAB308]/15 text-xs font-black text-[#EAB308] hover:bg-[#EAB308]/25 disabled:opacity-50"
                  >
                    Max
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {quickStakes.map((qs) => (
                    <button
                      key={qs}
                      type="button"
                      disabled={selectedVoucher != null}
                      onClick={() => setStake(qs)}
                      className={`wp-tabular min-h-[40px] rounded-lg py-1.5 text-xs font-bold transition ${
                        stake === qs
                          ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)]'
                          : 'bg-[var(--wp-bg)] text-[var(--wp-text)] border border-[var(--wp-border)] hover:border-[var(--wp-primary)]/40'
                      }`}
                    >
                      {MoneyFormatter.intComma(qs)}
                    </button>
                  ))}
                </div>

                {stakeError && <p className="text-xs font-semibold text-[var(--wp-error)]">{stakeError}</p>}
              </div>

              {/* Odds Change Preferences */}
              <div className="space-y-1.5 border-t border-[var(--wp-border)] pt-3">
                <label htmlFor="wp-odds-pref" className="block text-[11px] font-bold text-[var(--wp-muted)]">
                  {sw ? 'Mapendeleo ya Mabadiliko ya Odds' : 'Odds Change Preferences'}
                </label>
                <select
                  id="wp-odds-pref"
                  value={oddsChangePref}
                  onChange={(e) => setOddsChangePref(e.target.value as OddsChangePreference)}
                  className="min-h-[40px] w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-1.5 text-xs font-bold text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
                >
                  <option value="all">
                    {sw ? 'Kubali mabadiliko yote ya odds' : 'Accept all odds changes'}
                  </option>
                  <option value="higher">
                    {sw ? 'Kubali odds za juu pekee' : 'Accept higher odds only'}
                  </option>
                  <option value="ask">
                    {sw ? 'Niulize kabla ya kuweka dau' : 'Ask me before placing'}
                  </option>
                </select>
              </div>

              {/* Financial Breakdown */}
              <div className="space-y-2 border-t border-[var(--wp-border)] pt-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--wp-muted)]">{sw ? 'Ushindi wa Awali' : 'Gross Return'}</span>
                  <span className="font-bold tabular-nums">
                    {currency} {MoneyFormatter.tsh(payout.rawPayout)}
                  </span>
                </div>
                {payout.bonusPct > 0 && (
                  <div className="flex justify-between text-[#EAB308]">
                    <span>Win Bonus ({payout.bonusPct}%)</span>
                    <span className="font-bold tabular-nums">
                      +{currency} {MoneyFormatter.tsh(payout.winBonus)}
                    </span>
                  </div>
                )}
                {payout.taxEnabled && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setTaxExpanded(!taxExpanded)}
                      className="flex w-full justify-between text-[var(--wp-muted)]"
                    >
                      <span>{sw ? `Kodi (${payout.taxRate}%)` : `Tax (${payout.taxRate}%)`} ▾</span>
                      <span className="tabular-nums">
                        -{currency} {MoneyFormatter.tsh(payout.tax)}
                      </span>
                    </button>
                    {taxExpanded && (
                      <p className="mt-1 text-[11px] text-[var(--wp-muted)] tabular-nums">
                        {sw
                          ? `Kodi ni ${payout.taxRate}% ya ${currency} ${MoneyFormatter.tsh(payout.taxable)} (faida pekee).`
                          : `Withholding tax is ${payout.taxRate}% of ${currency} ${MoneyFormatter.tsh(payout.taxable)} net winnings.`}
                      </p>
                    )}
                  </div>
                )}
                <div className="flex items-baseline justify-between border-t border-[var(--wp-border)]/60 pt-2">
                  <span className="text-sm font-black">{sw ? 'Malipo ya Ushindi' : 'Potential Payout'}</span>
                  <span className="text-xl font-black text-[var(--wp-success)] tabular-nums">
                    {currency} {MoneyFormatter.tsh(payout.payout)}
                  </span>
                </div>
              </div>

              {/* Submit / Login CTA */}
              {session ? (
                <div className="space-y-3 pt-1">
                  <button
                    type="button"
                    disabled={busyPlace || stakeError != null || (!selectedVoucher && effectiveStake > balance)}
                    onClick={() => void handlePlaceBet()}
                    className="wp-btn-primary h-12 w-full text-sm tracking-wide disabled:opacity-50"
                  >
                    {busyPlace
                      ? sw ? 'INAWEKWA…' : 'PLACING BET…'
                      : !selectedVoucher && effectiveStake > balance
                        ? sw ? 'SALIO HALITOSHI' : 'INSUFFICIENT BALANCE'
                        : selectedVoucher
                          ? sw
                            ? `TUMIA FREE BET ${currency} ${MoneyFormatter.tsh(effectiveStake)}`
                            : `USE FREE BET ${currency} ${MoneyFormatter.tsh(effectiveStake)}`
                          : sw
                            ? `WEKA DAU · ${currency} ${MoneyFormatter.tsh(effectiveStake)}`
                            : `PLACE BET · ${currency} ${MoneyFormatter.tsh(effectiveStake)}`}
                  </button>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--wp-muted)]">{sw ? 'Salio la Akaunti' : 'Account Balance'}</span>
                    <span className="font-extrabold tabular-nums">
                      {currency} {MoneyFormatter.tsh(balance)}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 border-t border-[var(--wp-border)] pt-2.5">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-[var(--wp-surface-variant)] px-2 text-[11px] font-bold text-[var(--wp-muted)] hover:text-white"
                    >
                      <Printer className="h-3.5 w-3.5 shrink-0" />
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareCode(ensureBookingCode())}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-[var(--wp-surface-variant)] px-2 text-[11px] font-bold text-[var(--wp-gold)]"
                    >
                      <Share2 className="h-3.5 w-3.5 shrink-0" />
                      Share
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const code = localEngine.createBookingCode(
                          selections,
                          effectiveStake,
                          true,
                          activeBookingCode ?? undefined
                        );
                        refreshAll();
                        setShareCode(code);
                        fetch('/api/booking/create', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ code, selections, stake: effectiveStake }),
                        }).catch(() => {});
                      }}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-[var(--wp-surface-variant)] px-2 text-[11px] font-bold text-[var(--wp-success)]"
                    >
                      <Save className="h-3.5 w-3.5 shrink-0" />
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 pt-1 text-center">
                  <button
                    type="button"
                    onClick={() => navigate('auth?mode=login')}
                    className="wp-btn-primary h-12 w-full text-sm"
                  >
                    {sw ? 'INGIA ILI KUWEKA DAU' : 'LOG IN TO PLACE BET'}
                  </button>
                  <p className="text-xs text-[var(--wp-muted)]">
                    {sw ? 'Huna akaunti?' : "Don't have an account?"}{' '}
                    <button
                      type="button"
                      onClick={() => navigate('auth?mode=register')}
                      className="font-bold text-[var(--wp-success)] underline"
                    >
                      {sw ? 'Jisajili Sasa' : 'Register Now'}
                    </button>
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--wp-border)] pt-2.5">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-[var(--wp-surface-variant)] px-2 text-[11px] font-bold text-[var(--wp-muted)] hover:text-white"
                    >
                      <Printer className="h-3.5 w-3.5 shrink-0" />
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareCode(ensureBookingCode())}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-[var(--wp-surface-variant)] px-2 text-[11px] font-bold text-[var(--wp-gold)]"
                    >
                      <Share2 className="h-3.5 w-3.5 shrink-0" />
                      Book / Share
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Quick Stakes Modal */}
      {showEditPresets && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm space-y-3 rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 shadow-2xl">
            <h3 className="text-base font-bold">
              {sw ? `Badili Quick Stakes (${currency})` : `Edit Quick Stakes (${currency})`}
            </h3>
            <p className="text-xs text-[var(--wp-muted)]">
              {sw
                ? 'Weka viasi vya haraka vikitenganishwa kwa koma (mf. 500, 1000, 5000, 10000).'
                : 'Enter preset stake amounts separated by commas (e.g. 500, 1000, 5000, 10000).'}
            </p>
            <input
              type="text"
              value={presetInput}
              onChange={(e) => setPresetInput(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm tabular-nums"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEditPresets(false)}
                className="min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold text-[var(--wp-muted)]"
              >
                {sw ? 'Ghairi' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = presetInput
                    .split(',')
                    .map((s) => Number.parseInt(s.replace(/\D/g, ''), 10))
                    .filter((n) => Number.isFinite(n));
                  saveQuickStakes(parsed);
                  setShowEditPresets(false);
                }}
                className="wp-btn-primary min-h-[40px] px-4 py-1.5 text-xs"
              >
                {sw ? 'Hifadhi' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      <BookingShareModal
        code={shareCode}
        selections={selections}
        stake={effectiveStake}
        payout={payout}
        currency={currency}
        onCopy={() => {
          if (shareCode) {
            navigator.clipboard?.writeText(shareCode);
            showToast(sw ? `Code imenakiliwa: ${shareCode}` : `Booking code copied: ${shareCode}`);
          }
        }}
        onShare={async () => {
          const msg = `${sw ? 'WinPari Mkeka' : 'WinPari Betslip'} · Booking Code: ${shareCode}\nTotal Odds: ${payout.totalOdds.toFixed(2)}\nPayout: ${currency} ${MoneyFormatter.tsh(payout.payout)}`;
          if (navigator.share) {
            await navigator.share({ title: 'WinPari Booking Code', text: msg }).catch(() => {});
          } else {
            await navigator.clipboard?.writeText(msg);
            showToast(sw ? 'Mkeka umenakiliwa!' : 'Betslip copied!');
          }
        }}
        onDismiss={() => setShareCode(null)}
      />
    </div>
  );
};
