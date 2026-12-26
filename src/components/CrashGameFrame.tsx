import React, { useCallback, useEffect, useRef } from 'react';
import { LogIn, Plus, Wallet } from 'lucide-react';
import {
  CasinoAudioManager,
  type CasinoLoopType,
  type CasinoSoundEffect,
} from '../audio/casinoSoundEngine';
import { localEngine } from '../data/localEngine';
import { readServerToken } from '../data/storage';
import { MoneyFormatter } from '../domain/businessLogic';
import { Lang } from '../domain/types';
import { useApp } from '../state/AppContext';

export type CasinoHtmlAsset =
  | 'aviator.html'
  | 'jetx.html'
  | 'golden777.html'
  | 'fruit-fiesta.html'
  | 'safari-lion.html'
  | 'royal-roulette.html'
  | 'vip-blackjack.html'
  | 'lucky-wheel.html'
  | 'winpari-casino.html';

const ASSET_TITLES: Record<CasinoHtmlAsset, string> = {
  'aviator.html': 'Aviator HTML5 Crash',
  'jetx.html': 'JetX HTML5 Crash',
  'golden777.html': 'Golden 777 HTML5 Slot',
  'fruit-fiesta.html': 'Fruit Fiesta HTML5 Slot',
  'safari-lion.html': 'Safari Lion HTML5 Slot',
  'royal-roulette.html': 'Royal Roulette HTML5 Table',
  'vip-blackjack.html': 'Royal Blackjack HTML5 Table',
  'lucky-wheel.html': 'Lucky Wheel HTML5 Fortune',
  'winpari-casino.html': 'WinPari HTML5 Casino Lobby',
};

interface CrashGameFrameProps {
  assetFileName: CasinoHtmlAsset;
  backgroundHex: string;
  soundEnabled: boolean;
  className?: string;
}

function syncLocalWalletBalance(balance: number) {
  try {
    const raw = localEngine.getWallet();
    if (raw) {
      raw.balance = Math.max(0, Math.round(balance * 100) / 100);
    }
  } catch {
    // ignore
  }
}

export const CrashGameFrame: React.FC<CrashGameFrameProps> = ({
  assetFileName,
  backgroundHex,
  soundEnabled,
  className = 'w-full h-[78vh] min-h-[580px]',
}) => {
  const { lang, session, wallet, navigate, refreshAll, showToast } = useApp();
  const sw = lang === Lang.SW;
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const activeRoundsRef = useRef<Map<string, string>>(new Map());

  const postSync = useCallback(() => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      const curSession = localEngine.getSession();
      const curWallet = localEngine.getWallet();
      const limits = localEngine.getCountryLimits(curSession?.country, curSession?.currency);
      const prefs = CasinoAudioManager.getPrefs();
      const effectiveSound = soundEnabled && prefs.masterEnabled && !prefs.muted;
      win.postMessage(
        {
          type: 'winpari-wallet-sync',
          balance: curWallet?.balance ?? 0,
          currency: curSession?.currency ?? 'TZS',
          signedIn: Boolean(curSession),
          minBet: Math.min(100, limits.minBet),
          maxBet: limits.maxBet,
        },
        window.location.origin
      );
      win.postMessage({ type: 'winpari-sound', enabled: effectiveSound }, window.location.origin);
      win.postMessage({ type: 'winpari-audio-prefs', prefs }, window.location.origin);
    } catch {
      // ignore cross-frame errors
    }
  }, [soundEnabled]);

  useEffect(() => {
    const unsub = CasinoAudioManager.subscribe((prefs) => {
      try {
        const win = iframeRef.current?.contentWindow;
        if (!win) return;
        win.postMessage({ type: 'winpari-audio-prefs', prefs }, window.location.origin);
        win.postMessage(
          { type: 'winpari-sound', enabled: prefs.masterEnabled && !prefs.muted && prefs.sfxEnabled },
          window.location.origin
        );
      } catch {
        // ignore
      }
    });
    return () => {
      unsub();
      CasinoAudioManager.stopAllLoops();
    };
  }, []);

  useEffect(() => {
    postSync();
  }, [soundEnabled, wallet?.balance, session?.userId, session?.currency, postSync]);

  useEffect(() => {
    const onMessage = async (ev: MessageEvent) => {
      const win = iframeRef.current?.contentWindow;
      if (!win || ev.source !== win) return;
      if (ev.origin !== window.location.origin && ev.origin !== 'null') return;
      const d = ev.data as Record<string, unknown> | null;
      if (!d || typeof d !== 'object') return;

      if (d.type === 'winpari-request-sync') {
        postSync();
        return;
      }
      if (d.type === 'winpari-audio-effect') {
        const effectName = typeof d.effect === 'string' ? d.effect : typeof d.name === 'string' ? d.name : '';
        if (effectName) {
          const opts = (d.opts && typeof d.opts === 'object' ? (d.opts as Record<string, unknown>) : {}) || {};
          const pitchVal = typeof opts.pitch === 'number' ? opts.pitch : typeof d.pitch === 'number' ? d.pitch : undefined;
          const intensityVal =
            typeof opts.intensity === 'number'
              ? opts.intensity
              : typeof d.intensity === 'number'
                ? d.intensity
                : undefined;
          CasinoAudioManager.unlock();
          CasinoAudioManager.playEffect(effectName as CasinoSoundEffect, {
            pitch: pitchVal,
            intensity: intensityVal,
          });
        }
        return;
      }
      if (d.type === 'winpari-audio-loop') {
        if (d.action === 'stopAll') {
          CasinoAudioManager.stopAllLoops();
          return;
        }
        const loopName = typeof d.loopId === 'string' ? d.loopId : typeof d.name === 'string' ? d.name : '';
        if (loopName) {
          const loop = loopName as CasinoLoopType;
          const intensityVal =
            typeof d.intensity === 'number' ? d.intensity : typeof d.value === 'number' ? d.value : 0;
          if (d.action === 'start') {
            CasinoAudioManager.unlock();
            CasinoAudioManager.startLoop(loop);
          } else if (d.action === 'intensity') {
            CasinoAudioManager.updateLoopIntensity(loop, intensityVal);
          } else if (d.action === 'stop') {
            CasinoAudioManager.stopLoop(loop);
          }
        }
        return;
      }
      if (d.type === 'winpari-open-deposit') {
        if (localEngine.getSession()) navigate('wallet?tab=deposit');
        else navigate('auth?mode=login');
        return;
      }
      if (d.type === 'winpari-open-login') {
        navigate('auth?mode=login');
        return;
      }
      if (d.type === 'winpari-toast' && typeof d.message === 'string') {
        showToast(d.message);
        return;
      }

      if (d.type === 'winpari-tx') {
        const txId = String(d.txId || '');
        const action = String(d.action || '');
        const gameId = String(d.gameId || 'cg-casino');
        const roundKey = String(d.roundId || gameId);
        const token = readServerToken();

        const reply = (payload: Record<string, unknown>) => {
          try {
            win.postMessage({ type: 'winpari-tx-reply', txId, ...payload }, window.location.origin);
          } catch {
            // ignore
          }
        };

        if (!token || !localEngine.getSession()) {
          const msg = sw ? 'Tafadhali ingia kwenye akaunti kucheza kwa pesa halisi.' : 'Please sign in to play with real money.';
          showToast(msg);
          reply({ ok: false, error: msg, balance: 0, currency: 'TZS', signedIn: false });
          return;
        }

        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        };

        try {
          if (action === 'debit') {
            const resp = await fetch('/api/casino/frame-round/start', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                gameId,
                amount: Number(d.amount || 0),
                idempotencyKey: d.idempotencyKey || txId,
              }),
            });
            const data = (await resp.json()) as Record<string, unknown>;
            if (!resp.ok || !data.ok) {
              throw new Error(String(data.error || 'Could not start round'));
            }
            const serverRoundId = String(data.roundId || '');
            if (serverRoundId) {
              activeRoundsRef.current.set(roundKey, serverRoundId);
              activeRoundsRef.current.set(gameId, serverRoundId);
            }
            const newBalance = Number(data.balance ?? 0);
            syncLocalWalletBalance(newBalance);
            await refreshAll();
            reply({
              ok: true,
              balance: newBalance,
              currency: String(data.currency || localEngine.getSession()?.currency || 'TZS'),
              signedIn: true,
              roundId: serverRoundId,
              fair: data.fair,
              serverCrashCap: data.serverCrashCap,
            });
            return;
          }

          if (action === 'refund') {
            const serverRoundId =
              activeRoundsRef.current.get(roundKey) ||
              activeRoundsRef.current.get(gameId) ||
              String(d.roundId || '');
            if (!serverRoundId) throw new Error('No open round found to refund.');
            const resp = await fetch('/api/casino/frame-round/refund', {
              method: 'POST',
              headers,
              body: JSON.stringify({ roundId: serverRoundId }),
            });
            const data = (await resp.json()) as Record<string, unknown>;
            if (!resp.ok || !data.ok) throw new Error(String(data.error || 'Refund failed'));
            activeRoundsRef.current.delete(roundKey);
            activeRoundsRef.current.delete(gameId);
            const newBalance = Number(data.balance ?? 0);
            syncLocalWalletBalance(newBalance);
            await refreshAll();
            reply({
              ok: true,
              balance: newBalance,
              currency: String(data.currency || localEngine.getSession()?.currency || 'TZS'),
              signedIn: true,
            });
            return;
          }

          if (action === 'settle') {
            const serverRoundId =
              activeRoundsRef.current.get(roundKey) ||
              activeRoundsRef.current.get(gameId) ||
              String(d.roundId || '');
            if (!serverRoundId) throw new Error('No active server round to settle.');
            const resp = await fetch('/api/casino/frame-round/settle', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                roundId: serverRoundId,
                gameId,
                idempotencyKey: d.idempotencyKey || txId,
                // Passed ONLY for anomaly logging; server NEVER trusts client payout/outcome
                claimedPayout: Number(d.claimedPayout ?? d.payout ?? 0),
                claimedOutcome: String(d.claimedOutcome ?? d.outcome ?? 'loss'),
                cashoutMultiplier:
                  typeof d.cashoutMultiplier === 'number'
                    ? d.cashoutMultiplier
                    : Number(d.stake || 0) > 0
                      ? Number(d.payout || 0) / Number(d.stake || 1)
                      : 0,
              }),
            });
            const data = (await resp.json()) as Record<string, unknown>;
            if (!resp.ok || !data.ok) throw new Error(String(data.error || 'Settlement failed'));
            activeRoundsRef.current.delete(roundKey);
            activeRoundsRef.current.delete(gameId);
            const newBalance = Number(data.balance ?? 0);
            syncLocalWalletBalance(newBalance);
            await refreshAll();
            reply({
              ok: true,
              balance: newBalance,
              currency: String(data.currency || localEngine.getSession()?.currency || 'TZS'),
              signedIn: true,
              payout: data.payout,
              multiplier: data.multiplier,
              outcome: data.outcome,
              summary: data.summary,
            });
            return;
          }

          reply({ ok: false, error: 'Unsupported action' });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Transaction failed';
          const curSession = localEngine.getSession();
          const curWallet = localEngine.getWallet();
          showToast(msg);
          reply({
            ok: false,
            error: msg,
            balance: curWallet?.balance ?? 0,
            currency: curSession?.currency ?? 'TZS',
            signedIn: Boolean(curSession),
          });
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [navigate, postSync, refreshAll, showToast, sw]);

  const balance = wallet?.balance ?? 0;
  const currency = session?.currency ?? 'TZS';

  return (
    <div className="space-y-2">
      {!session ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          <span className="font-bold text-amber-200">
            {sw ? 'Ingia au jisajili kucheza kwa pesa halisi za akaunti yako.' : 'Sign in or register to play with real account funds.'}
          </span>
          <button
            type="button"
            onClick={() => navigate('auth?mode=login')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-black text-slate-950 hover:bg-amber-300"
          >
            <LogIn className="h-3.5 w-3.5" />
            Login / Register
          </button>
        </div>
      ) : balance <= 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-emerald-200">
            <Wallet className="h-3.5 w-3.5 text-emerald-400" />
            {sw
              ? `Salio lako ni ${MoneyFormatter.money(balance, currency)}. Weka pesa kucheza.`
              : `Your balance is ${MoneyFormatter.money(balance, currency)}. Deposit to play.`}
          </span>
          <button
            type="button"
            onClick={() => navigate('wallet?tab=deposit')}
            className="wp-btn-primary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px]"
          >
            <Plus className="h-3.5 w-3.5" />
            Deposit
          </button>
        </div>
      ) : null}

      <div
        className={`overflow-hidden rounded-2xl border border-[var(--wp-border)] shadow-2xl ${className}`}
        style={{ backgroundColor: backgroundHex }}
      >
        <iframe
          ref={iframeRef}
          src={`/assets/${assetFileName}`}
          title={ASSET_TITLES[assetFileName]}
          className="h-full w-full border-0"
          allow="autoplay"
          onLoad={postSync}
        />
      </div>
    </div>
  );
};
