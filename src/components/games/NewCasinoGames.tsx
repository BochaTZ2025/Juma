import React, { useCallback, useState } from 'react';
import { Bomb, Coins, Dices, Gem, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import { CasinoAudioManager } from '../../audio/casinoSoundEngine';
import { readServerToken } from '../../data/storage';
import { MoneyFormatter } from '../../domain/businessLogic';
import type { PlayingCard } from '../../domain/types';
import { useApp } from '../../state/AppContext';

export interface ServerGameProps {
  onBalanceSync: (balance: number) => void;
  onOpenFairness: (info?: { gameId: string; serverSeedHash?: string; clientSeed?: string; nonce?: number }) => void;
  minBet?: number;
  maxBet?: number;
}

function makeKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function casinoPost<T = Record<string, unknown>>(path: string, body: Record<string, unknown>): Promise<T> {
  const token = readServerToken();
  if (!token) throw new Error('Please sign in to play with real money.');
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = (await resp.json()) as T & { ok?: boolean; error?: string };
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || 'Game request failed');
  }
  return data;
}

const StakeBar: React.FC<{
  stake: string;
  setStake: (v: string) => void;
  currency: string;
  disabled?: boolean;
  potentialMultiplier?: number;
}> = ({ stake, setStake, currency, disabled, potentialMultiplier }) => {
  const { session, wallet } = useApp();
  const balance = session ? (wallet?.balance ?? 0) : 0;
  const stakeNum = Number(stake) || 0;
  const overBalance = Boolean(session && stakeNum > balance);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-semibold text-[#9BAAA1]">
        <span>
          Stake ({currency})
          {session && (
            <span className="ml-2 font-normal text-white/60 tabular-nums">
              Bal: {MoneyFormatter.money(balance, currency)}
            </span>
          )}
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              CasinoAudioManager.unlock();
              CasinoAudioManager.playEffect('chip');
              setStake(String(Math.max(100, Math.round(stakeNum / 2))));
            }}
            className="min-h-[28px] rounded-md border border-white/10 bg-[#142019] px-2 text-[10px] font-bold text-[#4ef5b0] hover:border-[#00D982]/60 disabled:opacity-40"
          >
            ½
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              CasinoAudioManager.unlock();
              CasinoAudioManager.playEffect('chip');
              setStake(String(Math.max(100, stakeNum * 2)));
            }}
            className="min-h-[28px] rounded-md border border-white/10 bg-[#142019] px-2 text-[10px] font-bold text-[#4ef5b0] hover:border-[#00D982]/60 disabled:opacity-40"
          >
            2×
          </button>
          {[100, 500, 1000, 5000].map((v) => (
            <button
              key={v}
              type="button"
              disabled={disabled}
              onClick={() => {
                CasinoAudioManager.unlock();
                CasinoAudioManager.playEffect('chip');
                setStake(String(v));
              }}
              className="min-h-[28px] rounded-md border border-white/10 bg-[#142019] px-2 text-[10px] font-bold text-white hover:border-[#00D982]/60 disabled:opacity-40"
            >
              {v >= 1000 ? `${v / 1000}k` : v}
            </button>
          ))}
        </div>
      </div>
      <input
        type="number"
        aria-label={`Stake amount in ${currency}`}
        value={stake}
        disabled={disabled}
        onChange={(e) => setStake(e.target.value)}
        className={`wp-input h-11 w-full rounded-xl px-3 text-sm font-black tabular-nums disabled:opacity-50 ${
          overBalance ? 'border-rose-500/70 focus:border-rose-500' : ''
        }`}
        min={1}
      />
      <div className="flex items-center justify-between text-[11px]">
        {overBalance ? (
          <span className="font-semibold text-rose-400">Insufficient balance for this stake</span>
        ) : (
          <span className="text-[#9BAAA1]">Server-verified payout</span>
        )}
        {potentialMultiplier && stakeNum > 0 && (
          <span className="tabular-nums font-semibold text-[#4ef5b0]">
            Est: {MoneyFormatter.money(stakeNum * potentialMultiplier, currency)}
          </span>
        )}
      </div>
    </div>
  );
};

const CardView: React.FC<{ card: PlayingCard; held?: boolean; onClick?: () => void }> = ({
  card,
  held,
  onClick,
}) => {
  const red = card.suit === '♥' || card.suit === '♦';
  return (
    <button
      type="button"
      onClick={() => {
        if (onClick) {
          CasinoAudioManager.unlock();
          CasinoAudioManager.playEffect('click');
          onClick();
        }
      }}
      className={`wp-card-deal relative flex h-24 w-16 flex-col items-center justify-between rounded-xl border-2 bg-white p-1.5 shadow-lg transition sm:h-28 sm:w-20 ${
        held ? 'border-[#00D982] -translate-y-1.5 ring-2 ring-[#00D982]/40' : 'border-slate-200'
      } ${onClick ? 'cursor-pointer hover:-translate-y-1' : 'cursor-default'}`}
    >
      <span className={`self-start text-xs font-black ${red ? 'text-red-600' : 'text-slate-900'}`}>
        {card.rank}
      </span>
      <span className={`text-2xl leading-none ${red ? 'text-red-600' : 'text-slate-900'}`}>{card.suit}</span>
      <span className={`self-end text-xs font-black ${red ? 'text-red-600' : 'text-slate-900'}`}>
        {card.rank}
      </span>
      {held && (
        <span className="absolute -bottom-2 rounded bg-[#00D982] px-1.5 py-0.5 text-[9px] font-black text-[#04120B]">
          HOLD
        </span>
      )}
    </button>
  );
};

// ---------------------------------------------------------------------------
// 1. Mines 5×5
// ---------------------------------------------------------------------------
export const MinesGame: React.FC<ServerGameProps> = ({ onBalanceSync, onOpenFairness }) => {
  const { session, refreshAll, showToast } = useApp();
  const currency = session?.currency || 'TZS';
  const [stake, setStake] = useState('500');
  const [minesCount, setMinesCount] = useState(3);
  const [roundId, setRoundId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<number[]>([]);
  const [minePositions, setMinePositions] = useState<number[]>([]);
  const [multiplier, setMultiplier] = useState(1.0);
  const [nextMultiplier, setNextMultiplier] = useState(1.09);
  const [status, setStatus] = useState<'idle' | 'open' | 'bust' | 'cashed'>('idle');
  const [lastPayout, setLastPayout] = useState(0);
  const [seedHash, setSeedHash] = useState('');
  const [busy, setBusy] = useState(false);

  const startRound = async () => {
    CasinoAudioManager.unlock();
    setBusy(true);
    try {
      const data = await casinoPost<{
        roundId: string;
        balance: number;
        multiplier: number;
        nextMultiplier: number;
        fair: { serverSeedHash: string };
      }>('/api/casino/mines/start', { stake: Number(stake), minesCount });
      CasinoAudioManager.playEffect('betConfirm');
      setRoundId(data.roundId);
      setRevealed([]);
      setMinePositions([]);
      setMultiplier(data.multiplier);
      setNextMultiplier(data.nextMultiplier);
      setStatus('open');
      setLastPayout(0);
      setSeedHash(data.fair.serverSeedHash);
      onBalanceSync(data.balance);
      void refreshAll();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to start Mines');
    } finally {
      setBusy(false);
    }
  };

  const pickTile = async (idx: number) => {
    if (status !== 'open' || !roundId || busy || revealed.includes(idx)) return;
    CasinoAudioManager.unlock();
    setBusy(true);
    try {
      const data = await casinoPost<{
        status: 'open' | 'bust' | 'cashed';
        revealed: number[];
        minePositions?: number[];
        multiplier: number;
        nextMultiplier?: number;
        payout?: number;
        balance: number;
      }>('/api/casino/mines/reveal', { roundId, tileIndex: idx });
      setRevealed(data.revealed);
      setMultiplier(data.multiplier);
      if (data.nextMultiplier) setNextMultiplier(data.nextMultiplier);
      if (data.minePositions) setMinePositions(data.minePositions);
      if (data.status === 'bust') {
        CasinoAudioManager.playEffect('mineBoom');
        setStatus('bust');
        setLastPayout(0);
        showToast('Boom! You hit a mine.');
      } else if (data.status === 'cashed') {
        CasinoAudioManager.playEffect('jackpot');
        setStatus('cashed');
        setLastPayout(data.payout || 0);
        showToast(`Cleared! Won ${MoneyFormatter.money(data.payout || 0, currency)}`);
      } else {
        CasinoAudioManager.playEffect('diamondReveal');
      }
      onBalanceSync(data.balance);
      if (data.status !== 'open') void refreshAll();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error revealing tile');
    } finally {
      setBusy(false);
    }
  };

  const cashOut = async () => {
    if (status !== 'open' || !roundId || revealed.length < 1 || busy) return;
    setBusy(true);
    try {
      const data = await casinoPost<{
        revealed: number[];
        minePositions: number[];
        multiplier: number;
        payout: number;
        balance: number;
      }>('/api/casino/mines/cashout', { roundId });
      CasinoAudioManager.playEffect('cashout');
      setStatus('cashed');
      setMinePositions(data.minePositions);
      setMultiplier(data.multiplier);
      setLastPayout(data.payout);
      onBalanceSync(data.balance);
      void refreshAll();
      showToast(`Cashed out ${MoneyFormatter.money(data.payout, currency)} (${data.multiplier}×)`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Cashout failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 rounded-2xl border border-[var(--wp-border)] bg-[#0D1612] p-4 lg:grid-cols-[290px_1fr]">
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#101914] p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-black text-white">Mines 5×5</span>
          <button
            type="button"
            onClick={() => onOpenFairness({ gameId: 'cg-mines', serverSeedHash: seedHash })}
            className="inline-flex items-center gap-1 rounded-md border border-[#00D982]/30 bg-[#00D982]/10 px-2 py-0.5 text-[10px] font-bold text-[#20F59A]"
          >
            <ShieldCheck className="h-3 w-3" /> Fair
          </button>
        </div>
        <StakeBar stake={stake} setStake={setStake} currency={currency} disabled={status === 'open'} />
        <label className="block space-y-1 text-[11px] font-bold text-[#9BAAA1]">
          <span>Mines ({minesCount})</span>
          <input
            type="range"
            min={1}
            max={24}
            value={minesCount}
            disabled={status === 'open'}
            onChange={(e) => setMinesCount(Number(e.target.value))}
            className="w-full accent-[#00D982]"
          />
        </label>
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#080D0B] p-2.5 text-[11px]">
          <div>
            <div className="text-[#9BAAA1]">Current</div>
            <div className="font-black text-[#20F59A] tabular-nums">{multiplier.toFixed(2)}×</div>
          </div>
          <div>
            <div className="text-[#9BAAA1]">Next Gem</div>
            <div className="font-black text-white tabular-nums">{nextMultiplier.toFixed(2)}×</div>
          </div>
        </div>
        {status === 'open' ? (
          <button
            type="button"
            disabled={busy || revealed.length < 1}
            onClick={cashOut}
            className="wp-btn-primary w-full rounded-xl py-2.5 text-xs disabled:opacity-50"
          >
            Cash Out {MoneyFormatter.money(Number(stake) * multiplier, currency)}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={startRound}
            className="wp-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 fill-current" /> Start Round
          </button>
        )}
        {status === 'cashed' && (
          <div className="rounded-lg border border-[#00D982]/40 bg-[#00D982]/10 p-2 text-center text-xs font-black text-[#20F59A]">
            Won {MoneyFormatter.money(lastPayout, currency)}
          </div>
        )}
        {status === 'bust' && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-center text-xs font-black text-red-300">
            Hit a mine — Try again
          </div>
        )}
      </div>

      <div className="grid grid-cols-5 gap-2 sm:gap-2.5">
        {Array.from({ length: 25 }, (_, i) => {
          const isRev = revealed.includes(i);
          const isMine = minePositions.includes(i);
          const showMine = isMine && (status === 'bust' || status === 'cashed');
          return (
            <button
              key={i}
              type="button"
              disabled={status !== 'open' || isRev || busy}
              onClick={() => pickTile(i)}
              className={`flex aspect-square items-center justify-center rounded-xl border text-lg font-black transition active:scale-95 ${
                showMine
                  ? 'border-red-500/60 bg-red-950/60 text-red-400'
                  : isRev
                    ? 'border-[#00D982]/70 bg-[#00D982]/15 text-[#20F59A]'
                    : 'border-white/10 bg-[#142019] hover:border-[#00D982]/50 hover:bg-[#1B2C22]'
              }`}
            >
              {showMine ? <Bomb className="h-6 w-6" /> : isRev ? <Gem className="h-6 w-6" /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Plinko (8/12/16 rows)
// ---------------------------------------------------------------------------
export const PlinkoGame: React.FC<ServerGameProps> = ({ onBalanceSync, onOpenFairness }) => {
  const { session, refreshAll, showToast } = useApp();
  const currency = session?.currency || 'TZS';
  const [stake, setStake] = useState('500');
  const [rows, setRows] = useState<8 | 12 | 16>(12);
  const [risk, setRisk] = useState<'low' | 'medium' | 'high'>('medium');
  const [lastResult, setLastResult] = useState<{
    bucket: number;
    multiplier: number;
    payout: number;
    path: number[];
    hash: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const dropBall = useCallback(async () => {
    CasinoAudioManager.unlock();
    setBusy(true);
    try {
      const data = await casinoPost<{
        balance: number;
        payout: number;
        multiplier: number;
        result: { bucket: number; path: number[] };
        fair: { serverSeedHash: string };
      }>('/api/casino/play', {
        gameId: 'cg-plinko',
        stake: Number(stake),
        idempotencyKey: makeKey(),
        params: { rows, risk },
      });
      CasinoAudioManager.playEffect('plinkoPeg');
      setTimeout(() => CasinoAudioManager.playEffect('plinkoPeg', { pitch: 1.15 }), 120);
      setTimeout(() => {
        if (data.multiplier >= 1) CasinoAudioManager.playEffect('win');
        else CasinoAudioManager.playEffect('loss');
      }, 280);
      setLastResult({
        bucket: data.result.bucket,
        multiplier: data.multiplier,
        payout: data.payout,
        path: data.result.path,
        hash: data.fair.serverSeedHash,
      });
      onBalanceSync(data.balance);
      void refreshAll();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Drop failed');
    } finally {
      setBusy(false);
    }
  }, [stake, rows, risk, onBalanceSync, refreshAll, showToast]);

  return (
    <div className="grid gap-4 rounded-2xl border border-[var(--wp-border)] bg-[#0D1612] p-4 lg:grid-cols-[290px_1fr]">
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#101914] p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-black text-white">Plinko</span>
          <button
            type="button"
            onClick={() => onOpenFairness({ gameId: 'cg-plinko', serverSeedHash: lastResult?.hash })}
            className="inline-flex items-center gap-1 rounded-md border border-[#00D982]/30 bg-[#00D982]/10 px-2 py-0.5 text-[10px] font-bold text-[#20F59A]"
          >
            <ShieldCheck className="h-3 w-3" /> Fair
          </button>
        </div>
        <StakeBar stake={stake} setStake={setStake} currency={currency} disabled={busy} />
        <div className="space-y-1">
          <span className="text-[11px] font-bold text-[#9BAAA1]">Rows</span>
          <div className="grid grid-cols-3 gap-1.5">
            {([8, 12, 16] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRows(r)}
                className={`rounded-lg py-1.5 text-xs font-black ${
                  rows === r ? 'bg-[#00D982] text-[#04120B]' : 'border border-white/10 bg-[#080D0B] text-[#9BAAA1]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1">
          <span className="text-[11px] font-bold text-[#9BAAA1]">Risk</span>
          <div className="grid grid-cols-3 gap-1.5">
            {(['low', 'medium', 'high'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRisk(r)}
                className={`rounded-lg py-1.5 text-xs font-black capitalize ${
                  risk === r ? 'bg-[#00D982] text-[#04120B]' : 'border border-white/10 bg-[#080D0B] text-[#9BAAA1]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={dropBall}
          className="wp-btn-primary w-full rounded-xl py-2.5 text-xs disabled:opacity-50"
        >
          {busy ? 'Dropping…' : 'Drop Ball'}
        </button>
      </div>

      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-[#080D0B] p-5">
        <div className="flex flex-col items-center gap-2">
          {Array.from({ length: Math.min(rows, 10) }, (_, r) => (
            <div key={r} className="flex gap-3">
              {Array.from({ length: r + 3 }, (_, c) => (
                <span key={c} className="h-2 w-2 rounded-full bg-white/30" />
              ))}
            </div>
          ))}
        </div>
        {lastResult ? (
          <div className="mt-4 w-full max-w-sm rounded-xl border border-[#00D982]/40 bg-[#101914] p-4 text-center">
            <div className="text-xs font-bold text-[#9BAAA1]">Landed Slot #{lastResult.bucket + 1}</div>
            <div className={`text-3xl font-black tabular-nums ${lastResult.multiplier >= 1 ? 'text-[#20F59A]' : 'text-amber-300'}`}>
              {lastResult.multiplier}×
            </div>
            <div className="mt-1 text-xs font-bold text-white">
              Payout: {MoneyFormatter.money(lastResult.payout, currency)}
            </div>
          </div>
        ) : (
          <p className="mt-3 text-xs text-[#9BAAA1]">Press Drop Ball to run a server-verified peg drop.</p>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Baccarat (Punto Banco)
// ---------------------------------------------------------------------------
export const BaccaratGame: React.FC<ServerGameProps> = ({ onBalanceSync, onOpenFairness }) => {
  const { session, refreshAll, showToast } = useApp();
  const currency = session?.currency || 'TZS';
  const [stake, setStake] = useState('1000');
  const [betOn, setBetOn] = useState<'player' | 'banker' | 'tie'>('player');
  const [res, setRes] = useState<{
    playerCards: PlayingCard[];
    bankerCards: PlayingCard[];
    playerTotal: number;
    bankerTotal: number;
    winner: string;
    payout: number;
    outcome: string;
    hash: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const deal = async () => {
    CasinoAudioManager.unlock();
    setBusy(true);
    try {
      const data = await casinoPost<{
        balance: number;
        payout: number;
        outcome: string;
        result: {
          playerCards: PlayingCard[];
          bankerCards: PlayingCard[];
          playerTotal: number;
          bankerTotal: number;
          winner: string;
        };
        fair: { serverSeedHash: string };
      }>('/api/casino/play', {
        gameId: 'cg-baccarat',
        stake: Number(stake),
        idempotencyKey: makeKey(),
        params: { betOn },
      });
      CasinoAudioManager.playEffect('cardDeal');
      setTimeout(() => {
        if (data.outcome === 'win') CasinoAudioManager.playEffect('win');
        else if (data.outcome === 'push') CasinoAudioManager.playEffect('push');
        else CasinoAudioManager.playEffect('loss');
      }, 220);
      setRes({ ...data.result, payout: data.payout, outcome: data.outcome, hash: data.fair.serverSeedHash });
      onBalanceSync(data.balance);
      void refreshAll();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Deal failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 rounded-2xl border border-[var(--wp-border)] bg-[#0D1612] p-4 lg:grid-cols-[290px_1fr]">
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#101914] p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-black text-white">Baccarat</span>
          <button
            type="button"
            onClick={() => onOpenFairness({ gameId: 'cg-baccarat', serverSeedHash: res?.hash })}
            className="inline-flex items-center gap-1 rounded-md border border-[#00D982]/30 bg-[#00D982]/10 px-2 py-0.5 text-[10px] font-bold text-[#20F59A]"
          >
            <ShieldCheck className="h-3 w-3" /> Fair
          </button>
        </div>
        <StakeBar stake={stake} setStake={setStake} currency={currency} disabled={busy} />
        <div className="grid grid-cols-3 gap-1.5">
          {[
            { id: 'player', label: 'Player 2×' },
            { id: 'banker', label: 'Banker 1.95×' },
            { id: 'tie', label: 'Tie 9×' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                CasinoAudioManager.playEffect('chip');
                setBetOn(opt.id as 'player' | 'banker' | 'tie');
              }}
              className={`rounded-lg px-1 py-2 text-[10px] font-black ${
                betOn === opt.id ? 'bg-[#00D982] text-[#04120B]' : 'border border-white/10 bg-[#080D0B] text-[#9BAAA1]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={deal}
          className="wp-btn-primary w-full rounded-xl py-2.5 text-xs disabled:opacity-50"
        >
          {busy ? 'Dealing…' : 'Deal Hand'}
        </button>
      </div>

      <div className="flex flex-col items-center justify-center gap-5 rounded-xl border border-white/10 bg-gradient-to-b from-[#0C261B] to-[#080D0B] p-5">
        {res ? (
          <>
            <div className="grid w-full grid-cols-2 gap-4 text-center">
              <div className="space-y-2">
                <div className="text-xs font-black uppercase text-sky-300">Player ({res.playerTotal})</div>
                <div className="flex flex-wrap justify-center gap-2">
                  {res.playerCards.map((c, i) => <CardView key={i} card={c} />)}
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-xs font-black uppercase text-amber-300">Banker ({res.bankerTotal})</div>
                <div className="flex flex-wrap justify-center gap-2">
                  {res.bankerCards.map((c, i) => <CardView key={i} card={c} />)}
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-[#00D982]/40 bg-[#101914] px-5 py-2.5 text-center">
              <div className="text-sm font-black uppercase text-[#20F59A]">
                Winner: {res.winner} · {res.outcome.toUpperCase()}
              </div>
              <div className="text-xs font-bold text-white">
                Payout: {MoneyFormatter.money(res.payout, currency)}
              </div>
            </div>
          </>
        ) : (
          <p className="text-xs text-[#9BAAA1]">Choose Player, Banker, or Tie and press Deal Hand.</p>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Sic Bo (3 Dice)
// ---------------------------------------------------------------------------
export const SicBoGame: React.FC<ServerGameProps> = ({ onBalanceSync, onOpenFairness }) => {
  const { session, refreshAll, showToast } = useApp();
  const currency = session?.currency || 'TZS';
  const [stake, setStake] = useState('500');
  const [betType, setBetType] = useState('small');
  const [res, setRes] = useState<{ dice: number[]; total: number; isTriple: boolean; payout: number; hash: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const roll = async () => {
    CasinoAudioManager.unlock();
    setBusy(true);
    try {
      const data = await casinoPost<{
        balance: number;
        payout: number;
        result: { dice: number[]; total: number; isTriple: boolean };
        fair: { serverSeedHash: string };
      }>('/api/casino/play', {
        gameId: 'cg-sicbo',
        stake: Number(stake),
        idempotencyKey: makeKey(),
        params: { betType },
      });
      CasinoAudioManager.playEffect('diceRoll');
      setTimeout(() => {
        if (data.payout > 0) CasinoAudioManager.playEffect('win');
        else CasinoAudioManager.playEffect('loss');
      }, 250);
      setRes({ ...data.result, payout: data.payout, hash: data.fair.serverSeedHash });
      onBalanceSync(data.balance);
      void refreshAll();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Roll failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 rounded-2xl border border-[var(--wp-border)] bg-[#0D1612] p-4 lg:grid-cols-[290px_1fr]">
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#101914] p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-black text-white">Sic Bo</span>
          <button
            type="button"
            onClick={() => onOpenFairness({ gameId: 'cg-sicbo', serverSeedHash: res?.hash })}
            className="inline-flex items-center gap-1 rounded-md border border-[#00D982]/30 bg-[#00D982]/10 px-2 py-0.5 text-[10px] font-bold text-[#20F59A]"
          >
            <ShieldCheck className="h-3 w-3" /> Fair
          </button>
        </div>
        <StakeBar stake={stake} setStake={setStake} currency={currency} disabled={busy} />
        <div className="grid grid-cols-2 gap-1.5">
          {[
            { id: 'small', label: 'Small 4–10 (2×)' },
            { id: 'big', label: 'Big 11–17 (2×)' },
            { id: 'odd', label: 'Odd (2×)' },
            { id: 'even', label: 'Even (2×)' },
            { id: 'any_triple', label: 'Any Triple (31×)' },
            { id: 'total_10', label: 'Total 10 (7×)' },
          ].map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => {
                CasinoAudioManager.playEffect('chip');
                setBetType(b.id);
              }}
              className={`rounded-lg px-2 py-2 text-[10px] font-black ${
                betType === b.id ? 'bg-[#00D982] text-[#04120B]' : 'border border-white/10 bg-[#080D0B] text-[#9BAAA1]'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={roll}
          className="wp-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs disabled:opacity-50"
        >
          <Dices className="h-4 w-4" /> {busy ? 'Rolling…' : 'Roll Dice'}
        </button>
      </div>

      <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-white/10 bg-[#080D0B] p-6">
        <div className="flex gap-3">
          {(res?.dice || [1, 2, 3]).map((d, i) => (
            <div
              key={i}
              className="flex h-20 w-20 items-center justify-center rounded-2xl border-2 border-[#00D982]/40 bg-[#142019] text-4xl font-black text-white shadow-xl"
            >
              {d}
            </div>
          ))}
        </div>
        {res ? (
          <div className="text-center">
            <div className="text-lg font-black text-[#20F59A]">
              Total: {res.total} {res.isTriple ? '· TRIPLE!' : ''}
            </div>
            <div className="text-xs font-bold text-white">Payout: {MoneyFormatter.money(res.payout, currency)}</div>
          </div>
        ) : (
          <p className="text-xs text-[#9BAAA1]">Select a wager and roll the 3 dice.</p>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 5. Keno (1–40, pick up to 10)
// ---------------------------------------------------------------------------
export const KenoGame: React.FC<ServerGameProps> = ({ onBalanceSync, onOpenFairness }) => {
  const { session, refreshAll, showToast } = useApp();
  const currency = session?.currency || 'TZS';
  const [stake, setStake] = useState('500');
  const [picks, setPicks] = useState<number[]>([3, 7, 14, 22, 35]);
  const [drawn, setDrawn] = useState<number[]>([]);
  const [hits, setHits] = useState<number[]>([]);
  const [lastInfo, setLastInfo] = useState<{ mult: number; payout: number; hash: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleNum = (n: number) => {
    CasinoAudioManager.unlock();
    CasinoAudioManager.playEffect('kenoPop');
    setPicks((prev) =>
      prev.includes(n) ? prev.filter((x) => x !== n) : prev.length < 10 ? [...prev, n] : prev
    );
  };

  const play = async () => {
    if (picks.length < 1) {
      showToast('Pick at least 1 number.');
      return;
    }
    setBusy(true);
    try {
      const data = await casinoPost<{
        balance: number;
        payout: number;
        multiplier: number;
        result: { drawn: number[]; hits: number[] };
        fair: { serverSeedHash: string };
      }>('/api/casino/play', {
        gameId: 'cg-keno',
        stake: Number(stake),
        idempotencyKey: makeKey(),
        params: { picks },
      });
      setDrawn(data.result.drawn);
      setHits(data.result.hits);
      setLastInfo({ mult: data.multiplier, payout: data.payout, hash: data.fair.serverSeedHash });
      if (data.payout > 0) CasinoAudioManager.playEffect('win');
      else CasinoAudioManager.playEffect('loss');
      onBalanceSync(data.balance);
      void refreshAll();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Keno draw failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 rounded-2xl border border-[var(--wp-border)] bg-[#0D1612] p-4 lg:grid-cols-[290px_1fr]">
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#101914] p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-black text-white">Keno</span>
          <button
            type="button"
            onClick={() => onOpenFairness({ gameId: 'cg-keno', serverSeedHash: lastInfo?.hash })}
            className="inline-flex items-center gap-1 rounded-md border border-[#00D982]/30 bg-[#00D982]/10 px-2 py-0.5 text-[10px] font-bold text-[#20F59A]"
          >
            <ShieldCheck className="h-3 w-3" /> Fair
          </button>
        </div>
        <StakeBar stake={stake} setStake={setStake} currency={currency} disabled={busy} />
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#9BAAA1]">Selected: {picks.length}/10</span>
          <button type="button" onClick={() => setPicks([])} className="inline-flex items-center gap-1 font-bold text-[#00D982]">
            <RotateCcw className="h-3 w-3" /> Clear
          </button>
        </div>
        <button
          type="button"
          disabled={busy || picks.length < 1}
          onClick={play}
          className="wp-btn-primary w-full rounded-xl py-2.5 text-xs disabled:opacity-50"
        >
          {busy ? 'Drawing…' : 'Draw 10 Numbers'}
        </button>
        {lastInfo && (
          <div className="rounded-lg border border-[#00D982]/30 bg-[#080D0B] p-2.5 text-center text-xs">
            <div className="font-black text-[#20F59A]">
              {hits.length}/{picks.length} hits · {lastInfo.mult}×
            </div>
            <div className="font-bold text-white">Payout: {MoneyFormatter.money(lastInfo.payout, currency)}</div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-8 gap-1.5 sm:gap-2">
        {Array.from({ length: 40 }, (_, i) => {
          const n = i + 1;
          const isPick = picks.includes(n);
          const isHit = hits.includes(n);
          const isDrawn = drawn.includes(n);
          return (
            <button
              key={n}
              type="button"
              onClick={() => toggleNum(n)}
              className={`flex aspect-square items-center justify-center rounded-lg border text-xs font-black transition ${
                isHit
                  ? 'border-[#20F59A] bg-[#00D982] text-[#04120B]'
                  : isPick
                    ? 'border-[#00D982]/70 bg-[#00D982]/20 text-[#20F59A]'
                    : isDrawn
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                      : 'border-white/10 bg-[#142019] text-white/80 hover:border-[#00D982]/40'
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 6. Video Poker (Jacks or Better)
// ---------------------------------------------------------------------------
export const VideoPokerGame: React.FC<ServerGameProps> = ({ onBalanceSync, onOpenFairness }) => {
  const { session, refreshAll, showToast } = useApp();
  const currency = session?.currency || 'TZS';
  const [stake, setStake] = useState('500');
  const [roundId, setRoundId] = useState<string | null>(null);
  const [hand, setHand] = useState<PlayingCard[]>([]);
  const [holds, setHolds] = useState<boolean[]>([false, false, false, false, false]);
  const [phase, setPhase] = useState<'idle' | 'hold' | 'done'>('idle');
  const [resultText, setResultText] = useState('');
  const [payout, setPayout] = useState(0);
  const [seedHash, setSeedHash] = useState('');
  const [busy, setBusy] = useState(false);

  const deal = async () => {
    CasinoAudioManager.unlock();
    setBusy(true);
    try {
      const data = await casinoPost<{
        roundId: string;
        hand: PlayingCard[];
        balance: number;
        fair: { serverSeedHash: string };
      }>('/api/casino/poker/deal', { stake: Number(stake) });
      CasinoAudioManager.playEffect('cardDeal');
      setRoundId(data.roundId);
      setHand(data.hand);
      setHolds([false, false, false, false, false]);
      setPhase('hold');
      setResultText('Tap cards to HOLD, then press Draw');
      setPayout(0);
      setSeedHash(data.fair.serverSeedHash);
      onBalanceSync(data.balance);
      void refreshAll();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Deal failed');
    } finally {
      setBusy(false);
    }
  };

  const draw = async () => {
    if (!roundId || phase !== 'hold') return;
    setBusy(true);
    try {
      const data = await casinoPost<{
        hand: PlayingCard[];
        handName: string;
        multiplier: number;
        payout: number;
        balance: number;
      }>('/api/casino/poker/draw', { roundId, holds });
      CasinoAudioManager.playEffect('cardShuffle');
      setTimeout(() => {
        if (data.multiplier > 1) CasinoAudioManager.playEffect('win');
        else if (data.multiplier === 1) CasinoAudioManager.playEffect('push');
        else CasinoAudioManager.playEffect('loss');
      }, 200);
      setHand(data.hand);
      setPhase('done');
      setPayout(data.payout);
      setResultText(`${data.handName} (${data.multiplier}×)`);
      onBalanceSync(data.balance);
      void refreshAll();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Draw failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 rounded-2xl border border-[var(--wp-border)] bg-[#0D1612] p-4 lg:grid-cols-[290px_1fr]">
      <div className="space-y-3 rounded-xl border border-white/10 bg-[#101914] p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-black text-white">Video Poker</span>
          <button
            type="button"
            onClick={() => onOpenFairness({ gameId: 'cg-poker', serverSeedHash: seedHash })}
            className="inline-flex items-center gap-1 rounded-md border border-[#00D982]/30 bg-[#00D982]/10 px-2 py-0.5 text-[10px] font-bold text-[#20F59A]"
          >
            <ShieldCheck className="h-3 w-3" /> Fair
          </button>
        </div>
        <StakeBar stake={stake} setStake={setStake} currency={currency} disabled={phase === 'hold'} />
        {phase === 'hold' ? (
          <button
            type="button"
            disabled={busy}
            onClick={draw}
            className="wp-btn-primary w-full rounded-xl py-2.5 text-xs disabled:opacity-50"
          >
            Draw Replacements
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={deal}
            className="wp-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs disabled:opacity-50"
          >
            <Coins className="h-4 w-4" /> Deal 5 Cards
          </button>
        )}
        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 rounded-lg bg-[#080D0B] p-2 text-[10px] text-[#9BAAA1]">
          <span>Royal Flush</span><span className="text-right font-bold text-[#20F59A]">250×</span>
          <span>Straight Flush</span><span className="text-right font-bold text-white">50×</span>
          <span>4 of a Kind</span><span className="text-right font-bold text-white">25×</span>
          <span>Full House</span><span className="text-right font-bold text-white">9×</span>
          <span>Flush / Straight</span><span className="text-right font-bold text-white">6× / 4×</span>
          <span>Jacks or Better</span><span className="text-right font-bold text-white">1×</span>
        </div>
      </div>

      <div className="flex flex-col items-center justify-center gap-5 rounded-xl border border-white/10 bg-gradient-to-b from-[#0C261B] to-[#080D0B] p-5">
        {hand.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-2 sm:gap-3">
            {hand.map((card, i) => (
              <CardView
                key={i}
                card={card}
                held={holds[i]}
                onClick={
                  phase === 'hold'
                    ? () => {
                        CasinoAudioManager.playEffect('click');
                        setHolds((prev) => prev.map((v, idx) => (idx === i ? !v : v)));
                      }
                    : undefined
                }
              />
            ))}
          </div>
        ) : (
          <p className="text-xs text-[#9BAAA1]">Jacks or Better · Tap Deal 5 Cards to begin.</p>
        )}
        {resultText && (
          <div className="rounded-xl border border-[#00D982]/40 bg-[#101914] px-4 py-2 text-center text-xs font-black text-[#20F59A]">
            {resultText}
            {phase === 'done' && payout > 0 ? ` · Won ${MoneyFormatter.money(payout, currency)}` : ''}
          </div>
        )}
      </div>
    </div>
  );
};
