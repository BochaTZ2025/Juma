import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudRain,
  Maximize2,
  MessageSquare,
  Minimize2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { CasinoAudioManager, CasinoSoundEngine } from '../audio/casinoSoundEngine';
import { CasinoSoundPanel } from '../components/CasinoSoundPanel';
import { BannerCarousel } from '../components/BannerCarousel';
import { CrashGameFrame } from '../components/CrashGameFrame';
import { localEngine } from '../data/localEngine';
import { readServerToken } from '../data/storage';
import { AviatorLogic, MoneyFormatter, getCountryFlag } from '../domain/businessLogic';
import { type AviatorRound, Lang } from '../domain/types';
import { useApp } from '../state/AppContext';

interface WsBetRow {
  id: string;
  playerMask: string;
  countryFlag: string;
  stake: number;
  currency: string;
  cashedOutAt: number | null;
  payout: number;
}

interface WsMyActiveBet {
  id: string;
  roundId: string;
  stake: number;
  currency: string;
  autoCashout: number | null;
  cashedOutAt: number | null;
  payout: number;
  settled: boolean;
}

interface WsChatMessage {
  id: string;
  sender: string;
  text: string;
  type: 'chat' | 'win' | 'rain';
  createdAt: string;
}

interface WsRainDrop {
  id: string;
  amount: number;
  currency: string;
  remainingClaims: number;
}

interface ActiveRoundState {
  roundId: string;
  stake: number;
  panelIdx: 0 | 1;
  crashPoint: number;
  autoOn: boolean;
  autoMult: number;
  settled: boolean;
}

export interface CrashRoomScreenProps {
  gameKey?: 'aviator' | 'jetx';
}

export const AviatorScreen: React.FC<CrashRoomScreenProps> = ({ gameKey = 'aviator' }) => {
  const isJet = gameKey === 'jetx';
  const title = isJet ? 'JetX' : 'Aviator';
  const accentHex = isJet ? '#38BDF8' : '#E61E2A';
  const coverImg = isJet ? '/assets/img_casino_jetx.jpg' : '/assets/img_casino_aviator.jpg';
  const htmlAsset = isJet ? 'jetx.html' : 'aviator.html';
  const loopId = isJet ? 'jetxEngine' : 'aviatorEngine';
  const launchSfx = isJet ? 'jetLaunch' : 'takeoff';

  const {
    lang,
    session,
    wallet,
    aviatorStatus,
    casinoSoundEnabled,
    navigate,
    refreshAll,
    showToast,
  } = useApp();
  const sw = lang === Lang.SW;

  const defaultLow = aviatorStatus.minStake < 100;
  const [mode, setMode] = useState<'wallet' | 'arcade'>(() => (isJet ? 'arcade' : 'wallet'));
  useEffect(() => {
    setMode(isJet ? 'arcade' : 'wallet');
  }, [isJet]);
  const [phase, setPhase] = useState<'ready' | 'flying' | 'cashed' | 'crashed'>('ready');
  const [mult, setMult] = useState(1.0);
  const [crashPoint, setCrashPoint] = useState(1.0);
  const [activePanel, setActivePanel] = useState<0 | 1 | null>(null);
  const [activeRoundId, setActiveRoundId] = useState<string | null>(null);
  const [roundStake, setRoundStake] = useState(0);

  const [panelTab0, setPanelTab0] = useState<'bet' | 'auto'>('bet');
  const [panelTab1, setPanelTab1] = useState<'bet' | 'auto'>('bet');
  const [stake0, setStake0] = useState(() => (defaultLow ? '5' : '1000'));
  const [stake1, setStake1] = useState(() => (defaultLow ? '10' : '2000'));
  const [autoBet0, setAutoBet0] = useState(false);
  const [autoBet1, setAutoBet1] = useState(false);
  const [autoCashout0, setAutoCashout0] = useState(false);
  const [autoCashout1, setAutoCashout1] = useState(false);
  const [autoTarget0, setAutoTarget0] = useState('2.00');
  const [autoTarget1, setAutoTarget1] = useState('3.00');

  const [past, setPast] = useState<AviatorRound[]>(() => localEngine.getAviatorRounds());
  const [historyFilter, setHistoryFilter] = useState<'all' | 'cashed' | 'crashed'>('all');
  // Strictly populated from real server room history and settled rounds (no hardcoded fake multipliers)
  const [recentCrashChips, setRecentCrashChips] = useState<number[]>([]);
  const [verifyRound, setVerifyRound] = useState<{
    id: string;
    crashPoint: number;
    seedHash: string;
    revealedSeed?: string | null;
  } | null>(null);

  // Multiplayer WebSocket Room State + Reconnect Tracking
  const [wsState, setWsState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [roomPhase, setRoomPhase] = useState<'waiting' | 'flying' | 'crashed'>('waiting');
  const [roomCountdownMs, setRoomCountdownMs] = useState(0);
  const [roomMult, setRoomMult] = useState(1.0);
  const [roomPlayers, setRoomPlayers] = useState(0);
  const [roomBets, setRoomBets] = useState<WsBetRow[]>([]);
  const [recoveredBets, setRecoveredBets] = useState<WsMyActiveBet[]>([]);
  const [roomChat, setRoomChat] = useState<WsChatMessage[]>([]);
  const [roomSeedHash, setRoomSeedHash] = useState('');
  const [roomRevealedSeed, setRoomRevealedSeed] = useState<string | null>(null);
  const [activeRain, setActiveRain] = useState<WsRainDrop | null>(null);
  const [chatText, setChatText] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startMsRef = useRef(0);
  const liveMultRef = useRef(1.0);
  const activeRoundRef = useRef<ActiveRoundState | null>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastCountdownSecRef = useRef<number | null>(null);
  const lastTickChipRef = useRef<number>(0);

  const currency = session?.currency || 'TZS';
  const realBalance = session ? (wallet?.balance ?? 0) : 0;
  const presets = useMemo(
    () => (aviatorStatus.minStake < 100 ? [1, 5, 10, 50] : [500, 1000, 5000, 20000]),
    [aviatorStatus.minStake]
  );

  useEffect(() => {
    setPast(localEngine.getAviatorRounds());
  }, [session?.userId, phase]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      CasinoAudioManager.unlock();
      CasinoAudioManager.playEffect('click');
      if (!document.fullscreenElement && stageWrapRef.current) {
        await stageWrapRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      showToast('Fullscreen is not supported on this browser.');
    }
  }, [showToast]);

  // Connect to Shared Multiplayer Crash WebSocket with exponential backoff + heartbeat + myActiveBets recovery
  useEffect(() => {
    let disposed = false;
    let backoffMs = 1500;

    const clearTimers = () => {
      if (heartbeatRef.current) {
        window.clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      clearTimers();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = readServerToken();
      const q = new URLSearchParams({ room: gameKey });
      if (token) q.set('token', token);
      const wsUrl = `${proto}//${window.location.host}/ws/crash?${q.toString()}`;
      setWsState((prev) => (prev === 'connected' ? 'reconnecting' : prev));

      let ws: WebSocket | null = null;
      try {
        ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            ws?.close();
            return;
          }
          backoffMs = 1500;
          setWsState('connected');
          heartbeatRef.current = window.setInterval(() => {
            if (ws?.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 15_000);
        };

        ws.onclose = () => {
          clearTimers();
          if (disposed) return;
          setWsState('reconnecting');
          const delay = Math.min(12_000, backoffMs);
          backoffMs = Math.min(12_000, Math.round(backoffMs * 1.6));
          reconnectTimerRef.current = window.setTimeout(() => {
            setReconnectAttempt((n) => n + 1);
            connect();
          }, delay);
        };

        ws.onerror = () => {
          ws?.close();
        };

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data) as { type: string; payload: Record<string, unknown> };
            const p = msg.payload;
            if (!p) return;
            if (msg.type === 'pong') return;
            if (msg.type === 'error' && typeof p.error === 'string') {
              showToast(p.error);
              return;
            }
            if (msg.type === 'wallet_sync' && typeof p.balance === 'number') {
              const w = localEngine.getWallet();
              if (w) w.balance = p.balance;
              void refreshAll();
              return;
            }
            if (msg.type === 'rain_claimed') {
              if (typeof p.balance === 'number') {
                const w = localEngine.getWallet();
                if (w) w.balance = p.balance;
                void refreshAll();
              }
              showToast(`Free Bet Rain claimed (+${String(p.currency)} ${String(p.amount)})!`);
              return;
            }
            if (msg.type === 'auth_status') return;

            const nextPhase = (p.phase as 'waiting' | 'flying' | 'crashed') || 'waiting';
            setRoomPhase(nextPhase);
            setRoomMult(Number(p.multiplier || 1.0));
            setRoomCountdownMs(Math.max(0, Number(p.countdownMs || 0)));
            setRoomPlayers(Number(p.connectedPlayers ?? 0));
            if (Array.isArray(p.bets)) setRoomBets(p.bets as WsBetRow[]);
            if (Array.isArray(p.myActiveBets)) {
              setRecoveredBets((p.myActiveBets as WsMyActiveBet[]).filter((b) => !b.settled));
            }
            if (Array.isArray(p.chat)) setRoomChat(p.chat as WsChatMessage[]);
            if (typeof p.serverSeedHash === 'string') setRoomSeedHash(p.serverSeedHash);
            if (p.revealedSeed !== undefined) setRoomRevealedSeed((p.revealedSeed as string | null) ?? null);
            setActiveRain((p.activeRain as WsRainDrop | null) ?? null);
            if (Array.isArray(p.history) && p.history.length > 0) {
              setRecentCrashChips(
                (p.history as Array<{ crashPoint: number }>).map((h) => h.crashPoint).slice(0, 14)
              );
            }

            // Countdown audio cue for last 3 seconds of room waiting phase
            if (nextPhase === 'waiting') {
              const secsLeft = Math.ceil(Number(p.countdownMs || 0) / 1000);
              if (secsLeft >= 1 && secsLeft <= 3 && lastCountdownSecRef.current !== secsLeft) {
                lastCountdownSecRef.current = secsLeft;
                CasinoAudioManager.playEffect('countdown', { pitch: 1 + (3 - secsLeft) * 0.1 });
              }
            } else {
              lastCountdownSecRef.current = null;
            }
          } catch {
            // ignore malformed frames
          }
        };
      } catch {
        setWsState('reconnecting');
      }
    };

    connect();
    return () => {
      disposed = true;
      clearTimers();
      if (wsRef.current && wsRef.current.readyState < 2) wsRef.current.close();
      wsRef.current = null;
    };
  }, [gameKey, session?.userId, showToast, refreshAll]);

  useEffect(() => {
    CasinoAudioManager.playMusic(gameKey);
    return () => {
      if (timerRef.current) cancelAnimationFrame(timerRef.current);
      CasinoAudioManager.stopLoop(loopId);
      CasinoAudioManager.stopMusic(250);
    };
  }, [gameKey, loopId]);

  const stopTimer = () => {
    if (timerRef.current) {
      cancelAnimationFrame(timerRef.current);
      timerRef.current = null;
    }
  };

  // Draw live 60fps flight trajectory curve
  useEffect(() => {
    const canvas = stageCanvasRef.current;
    if (!canvas || mode !== 'wallet') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const draw = (nowMs: number) => {
      try {
        const rect = canvas.parentElement?.getBoundingClientRect();
        const w = Math.max(280, Math.floor(rect?.width ?? 640));
        const h = Math.max(200, Math.floor(rect?.height ?? 280));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        // Subtle obsidian radial atmospheric lighting
        const nowSec = nowMs / 1000;
        const cx = w * 0.12;
        const cy = h * 0.88;
        const rad = Math.hypot(w, h) * 1.15;
        ctx.save();
        for (let i = 0; i < 16; i += 2) {
          const a0 = nowSec * (isJet ? 0.18 : 0.12) + (i * Math.PI * 2) / 16;
          const a1 = a0 + (Math.PI * 2) / 16;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, rad, a0, a1);
          ctx.closePath();
          ctx.fillStyle = isJet
            ? phase === 'crashed'
              ? 'rgba(239,68,68,0.035)'
              : 'rgba(56,189,248,0.045)'
            : phase === 'crashed'
              ? 'rgba(230,30,42,0.035)'
              : 'rgba(0,217,130,0.04)';
          ctx.fill();
        }
        ctx.restore();

        const padL = 28;
        const padB = 26;
        const padT = 26;
        const padR = 24;

        // Subtle reference gridlines
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1;
        for (let g = 1; g <= 3; g++) {
          const gy = padT + ((h - padB - padT) * g) / 4;
          ctx.beginPath();
          ctx.moveTo(padL, gy);
          ctx.lineTo(w - padR, gy);
          ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.moveTo(padL, padT);
        ctx.lineTo(padL, h - padB);
        ctx.lineTo(w - padR, h - padB);
        ctx.stroke();

        if (phase === 'flying' || phase === 'cashed' || phase === 'crashed') {
          const curMult = liveMultRef.current;
          const elapsed =
            phase === 'flying'
              ? Math.max(0, (Date.now() - startMsRef.current) / 1000)
              : Math.max(0, Math.log(Math.max(1.01, curMult)) / 0.085);
          const norm = Math.max(0, Math.min(1, 1 - Math.exp(-elapsed * 0.28)));
          const hoverY = phase === 'flying' ? Math.sin(nowSec * 3.1) * 4 * norm : 0;

          const startX = padL;
          const startY = h - padB;
          const endX = startX + (w - padL - padR - 32) * Math.max(0.06, norm);
          const endY = startY - (h - padB - padT - 20) * Math.pow(norm, 0.85) + hoverY;
          const ctrlX = startX + (endX - startX) * 0.56;
          const ctrlY = startY - (startY - endY) * 0.16;

          if (phase !== 'crashed') {
            const lineHex = phase === 'cashed' ? '#00D982' : accentHex;
            const fillGrad = ctx.createLinearGradient(0, endY, 0, startY);
            fillGrad.addColorStop(
              0,
              phase === 'cashed'
                ? 'rgba(0,217,130,0.32)'
                : isJet
                  ? 'rgba(56,189,248,0.28)'
                  : 'rgba(230,30,42,0.32)'
            );
            fillGrad.addColorStop(1, 'rgba(0,0,0,0.01)');

            ctx.beginPath();
            ctx.moveTo(startX, startY);
            ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
            ctx.lineTo(endX, startY);
            ctx.closePath();
            ctx.fillStyle = fillGrad;
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(startX, startY);
            ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
            ctx.strokeStyle = lineHex;
            ctx.lineWidth = 3.5;
            ctx.shadowColor = phase === 'cashed' ? 'rgba(0,217,130,0.65)' : isJet ? 'rgba(56,189,248,0.65)' : 'rgba(230,30,42,0.65)';
            ctx.shadowBlur = 12;
            ctx.stroke();
            ctx.shadowBlur = 0;

            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(endX, endY, 4.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } catch {
        // ignore canvas errors
      }
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [mode, phase, accentHex, isJet]);

  const triggerCashout = useCallback(
    (rId: string, curMult: number) => {
      const active = activeRoundRef.current;
      if (!active || active.roundId !== rId || active.settled) return;
      active.settled = true;
      stopTimer();
      try {
        const settled = localEngine.aviatorCashout(rId, curMult);
        if (wsRef.current?.readyState === 1) {
          wsRef.current.send(JSON.stringify({ type: 'cashout', betId: rId }));
        }
        CasinoSoundEngine.playCashoutChime();
        CasinoAudioManager.playEffect('win', { intensity: curMult >= 5 ? 0.95 : 0.6 });
        activeRoundRef.current = null;
        setPhase('cashed');
        setMult(curMult);
        setActivePanel(null);
        setActiveRoundId(null);
        setRoundStake(0);
        refreshAll();
        setPast(localEngine.getAviatorRounds());
        showToast(`Cashout +${MoneyFormatter.money(settled.payout, currency)} @${curMult.toFixed(2)}x`);
      } catch (err) {
        activeRoundRef.current = null;
        setPhase('ready');
        setActivePanel(null);
        setActiveRoundId(null);
        setRoundStake(0);
        showToast(err instanceof Error ? err.message : sw ? 'Hitilafu wakati wa kutoa pesa.' : 'Cashout failed.');
      }
    },
    [currency, refreshAll, showToast, sw]
  );

  const startRound = useCallback(
    (panelIdx: 0 | 1) => {
      CasinoAudioManager.unlock();
      CasinoAudioManager.playEffect('click');
      if (!session) {
        showToast(sw ? 'Tafadhali ingia kwenye akaunti yako kwanza.' : 'Please sign in to your account first.');
        navigate('auth?mode=login');
        return;
      }
      if (phase === 'flying' || activeRoundRef.current) {
        showToast(sw ? 'Subiri mzunguko huu umalizike.' : 'Wait for the current round to finish.');
        return;
      }
      const stakeVal = Number(panelIdx === 0 ? stake0 : stake1) || 0;
      if (stakeVal > realBalance) {
        showToast(
          sw ? 'Salio halitoshi — weka amana kwanza (+ Deposit).' : 'Insufficient balance — please deposit first.'
        );
        return;
      }
      if (!AviatorLogic.validStake(stakeVal, aviatorStatus.minStake, aviatorStatus.maxStake, realBalance)) {
        showToast(
          sw
            ? `Dau lazima liwe kati ya ${MoneyFormatter.money(aviatorStatus.minStake, currency)} na ${MoneyFormatter.money(aviatorStatus.maxStake, currency)}`
            : `Stake must be between ${MoneyFormatter.money(aviatorStatus.minStake, currency)} and ${MoneyFormatter.money(aviatorStatus.maxStake, currency)}`
        );
        return;
      }

      try {
        const res = localEngine.aviatorStart(stakeVal);
        const roundId = res.round.id;
        const cp = res.crashPoint;
        refreshAll();

        if (wsRef.current?.readyState === 1) {
          wsRef.current.send(
            JSON.stringify({
              type: 'join_bet',
              betId: roundId,
              stake: stakeVal,
              autoCashout: (panelIdx === 0 ? autoCashout0 : autoCashout1)
                ? Number(panelIdx === 0 ? autoTarget0 : autoTarget1)
                : null,
            })
          );
        }

        const autoOn = panelIdx === 0 ? autoCashout0 : autoCashout1;
        const autoMult = Math.max(1.05, Number(panelIdx === 0 ? autoTarget0 : autoTarget1) || 2.0);
        activeRoundRef.current = {
          roundId,
          stake: stakeVal,
          panelIdx,
          crashPoint: cp,
          autoOn,
          autoMult,
          settled: false,
        };

        CasinoAudioManager.playEffect('betConfirm');
        CasinoAudioManager.playEffect(launchSfx);
        CasinoAudioManager.startLoop(loopId);
        liveMultRef.current = 1.0;
        lastTickChipRef.current = 1;
        setActivePanel(panelIdx);
        setActiveRoundId(roundId);
        setRoundStake(stakeVal);
        setCrashPoint(cp);
        setMult(1.0);
        setPhase('flying');
        startMsRef.current = Date.now();

        stopTimer();
        let lastUiCommit = 0;
        const stepFlight = () => {
          const cur = activeRoundRef.current;
          if (!cur || cur.settled) {
            stopTimer();
            CasinoAudioManager.stopLoop(loopId);
            return;
          }
          const elapsedMs = Math.max(0, Date.now() - startMsRef.current);
          const nextMult = AviatorLogic.multiplierAt(elapsedMs);
          liveMultRef.current = nextMult;
          CasinoAudioManager.updateLoopIntensity(loopId, Math.min(1, Math.log10(Math.max(1, nextMult)) / 1.2));

          // Rising milestone cue every integer multiplier crossed
          const floored = Math.floor(nextMult);
          if (floored > lastTickChipRef.current && floored <= 10) {
            lastTickChipRef.current = floored;
            CasinoAudioManager.playEffect('multUp', { pitch: Math.min(1.5, 0.92 + floored * 0.06) });
          }

          if (cur.autoOn && nextMult >= cur.autoMult && nextMult < cur.crashPoint) {
            CasinoAudioManager.stopLoop(loopId);
            triggerCashout(cur.roundId, cur.autoMult);
            return;
          }
          if (nextMult >= cur.crashPoint) {
            cur.settled = true;
            stopTimer();
            CasinoAudioManager.stopLoop(loopId);
            localEngine.aviatorMarkCrashed(cur.roundId, cur.crashPoint);
            activeRoundRef.current = null;
            CasinoSoundEngine.playCrashBoom();
            liveMultRef.current = cur.crashPoint;
            setMult(cur.crashPoint);
            setPhase('crashed');
            setActivePanel(null);
            setActiveRoundId(null);
            setRoundStake(0);
            setRecentCrashChips((prev) => [cur.crashPoint, ...prev.slice(0, 13)]);
            refreshAll();
            setPast(localEngine.getAviatorRounds());
            return;
          }
          const now = performance.now();
          if (now - lastUiCommit >= 45) {
            lastUiCommit = now;
            setMult(nextMult);
          }
          timerRef.current = requestAnimationFrame(stepFlight);
        };
        timerRef.current = requestAnimationFrame(stepFlight);
      } catch (err) {
        activeRoundRef.current = null;
        showToast(err instanceof Error ? err.message : sw ? 'Hitilafu ya kuanza mchezo' : `Failed to start ${title}`);
      }
    },
    [
      session,
      phase,
      stake0,
      stake1,
      realBalance,
      aviatorStatus.minStake,
      aviatorStatus.maxStake,
      currency,
      autoCashout0,
      autoCashout1,
      autoTarget0,
      autoTarget1,
      launchSfx,
      loopId,
      navigate,
      refreshAll,
      showToast,
      sw,
      title,
      triggerCashout,
    ]
  );

  // Trigger Auto-Bet cleanly after a settled round if enabled
  useEffect(() => {
    if (phase !== 'crashed' && phase !== 'cashed') return;
    const autoPanel: 0 | 1 | null = autoBet0 ? 0 : autoBet1 ? 1 : null;
    if (autoPanel === null || !session) return;
    const t = window.setTimeout(() => {
      const stakeNeeded = Number(autoPanel === 0 ? stake0 : stake1) || 0;
      if (stakeNeeded > 0 && realBalance >= stakeNeeded && !activeRoundRef.current) {
        startRound(autoPanel);
      }
    }, 1800);
    return () => window.clearTimeout(t);
  }, [phase, autoBet0, autoBet1, session, stake0, stake1, realBalance, startRound]);

  const sendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    if (wsRef.current?.readyState === 1) {
      wsRef.current.send(
        JSON.stringify({
          type: 'chat',
          text: chatText.trim(),
        })
      );
      setChatText('');
    } else {
      showToast(sw ? 'Multiplayer chat inaunganishwa…' : 'Connecting to multiplayer chat…');
    }
  };

  const claimRain = () => {
    if (!activeRain || wsRef.current?.readyState !== 1) return;
    CasinoAudioManager.unlock();
    CasinoAudioManager.playEffect('chip');
    wsRef.current.send(JSON.stringify({ type: 'claim_rain' }));
  };

  const filteredPast = useMemo(() => {
    if (historyFilter === 'all') return past;
    return past.filter((r) => r.status === historyFilter);
  }, [past, historyFilter]);

  const renderPanel = (idx: 0 | 1) => {
    const panelTab = idx === 0 ? panelTab0 : panelTab1;
    const setTab = idx === 0 ? setPanelTab0 : setPanelTab1;
    const stake = idx === 0 ? stake0 : stake1;
    const setStake = idx === 0 ? setStake0 : setStake1;
    const autoBet = idx === 0 ? autoBet0 : autoBet1;
    const setAutoBet = idx === 0 ? setAutoBet0 : setAutoBet1;
    const autoCashout = idx === 0 ? autoCashout0 : autoCashout1;
    const setAutoCashout = idx === 0 ? setAutoCashout0 : setAutoCashout1;
    const autoTarget = idx === 0 ? autoTarget0 : autoTarget1;
    const setAutoTarget = idx === 0 ? setAutoTarget0 : setAutoTarget1;
    const ownsRound = activePanel === idx && phase === 'flying' && activeRoundId != null;
    const amount = Number(stake) || 0;
    const targetMult = Math.max(1.05, Number(autoTarget) || 2.0);
    const estReturn = autoCashout ? amount * targetMult : amount * 2.0;

    return (
      <div
        key={idx}
        className={`rounded-2xl border bg-[#101914] p-3.5 text-white space-y-3 transition ${
          ownsRound ? 'border-[#00D982] shadow-[0_0_24px_-8px_rgba(0,217,130,0.45)]' : 'border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex rounded-lg bg-[#080D0B] p-0.5 text-xs font-bold">
            {(['bet', 'auto'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  CasinoAudioManager.unlock();
                  CasinoAudioManager.playEffect('click');
                  setTab(t);
                }}
                className={`min-h-[34px] rounded-md px-3.5 py-1 capitalize transition ${
                  panelTab === t ? 'bg-[#1b2a22] text-white' : 'text-[#9BAAA1] hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-[#9BAAA1] font-medium">{sw ? `Dau ${idx + 1}` : `Bet ${idx + 1}`}</span>
            <button
              type="button"
              disabled={ownsRound}
              onClick={() => {
                CasinoAudioManager.unlock();
                CasinoAudioManager.playEffect('chip');
                setStake(String(Math.max(aviatorStatus.minStake, Math.round(amount / 2))));
              }}
              className="min-h-[32px] rounded-md border border-white/10 bg-[#080D0B] px-2.5 py-1 font-bold text-[#20F59A] hover:border-[#00D982]/50 disabled:opacity-40"
            >
              ½
            </button>
            <button
              type="button"
              disabled={ownsRound}
              onClick={() => {
                CasinoAudioManager.unlock();
                CasinoAudioManager.playEffect('chip');
                setStake(String(Math.min(aviatorStatus.maxStake, Math.max(aviatorStatus.minStake, amount) * 2)));
              }}
              className="min-h-[32px] rounded-md border border-white/10 bg-[#080D0B] px-2.5 py-1 font-bold text-[#20F59A] hover:border-[#00D982]/50 disabled:opacity-40"
            >
              2×
            </button>
          </div>
        </div>

        <div className="flex items-stretch gap-2.5">
          <div className="flex-1 space-y-2">
            <input
              type="number"
              aria-label={`Stake amount for Bet ${idx + 1}`}
              min={aviatorStatus.minStake}
              max={aviatorStatus.maxStake}
              disabled={ownsRound}
              value={stake}
              onChange={(e) => setStake(e.target.value)}
              className="h-11 w-full rounded-xl border border-white/10 bg-[#080D0B] px-3 text-center text-sm font-black tabular-nums text-white focus:border-[#00D982] focus:outline-none disabled:opacity-60"
            />
            <div className="grid grid-cols-4 gap-1">
              {presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={ownsRound}
                  onClick={() => {
                    CasinoAudioManager.unlock();
                    CasinoAudioManager.playEffect('chip');
                    setStake(String(p));
                  }}
                  className="min-h-[32px] rounded-lg border border-white/5 bg-[#080D0B] py-1 text-[11px] font-bold text-white/90 transition hover:border-[#00D982]/40 hover:bg-[#142019] disabled:opacity-40"
                >
                  {MoneyFormatter.intComma(p)}
                </button>
              ))}
            </div>
          </div>

          {!session ? (
            <button
              type="button"
              onClick={() => navigate('auth?mode=login')}
              className="w-36 shrink-0 rounded-xl bg-gradient-to-br from-[#20F59A] to-[#00D982] px-3 text-xs font-extrabold text-[#04120B] transition hover:brightness-105"
            >
              {sw ? 'Ingia / Jisajili' : 'Log In / Register'}
            </button>
          ) : ownsRound ? (
            <button
              type="button"
              onClick={() => triggerCashout(activeRoundId!, Math.max(mult, liveMultRef.current))}
              className="w-36 shrink-0 rounded-xl bg-gradient-to-br from-[#FACC15] to-[#EAB308] px-3 text-xs font-black text-[#2D1B06] shadow-lg transition hover:brightness-105 active:scale-[0.98]"
            >
              <div>{sw ? 'Toa Pesa' : 'Cash Out'}</div>
              <div className="mt-0.5 text-sm tabular-nums">{MoneyFormatter.money(roundStake * mult, currency)}</div>
            </button>
          ) : realBalance < aviatorStatus.minStake ? (
            <button
              type="button"
              onClick={() => navigate('wallet?tab=deposit')}
              className="w-36 shrink-0 rounded-xl bg-gradient-to-br from-[#20F59A] to-[#00D982] px-3 text-xs font-black text-[#04120B] shadow transition hover:brightness-105"
            >
              <div>+ Deposit</div>
              <div className="mt-0.5 text-[10px] font-bold">{sw ? 'Weka Salio' : 'Top Up Balance'}</div>
            </button>
          ) : (
            <button
              type="button"
              disabled={phase === 'flying'}
              onClick={() => startRound(idx)}
              className="w-36 shrink-0 rounded-xl bg-gradient-to-br from-[#20F59A] to-[#00D982] px-3 text-xs font-black text-[#04120B] shadow transition hover:brightness-105 active:scale-[0.98] disabled:opacity-45"
            >
              <div>{phase === 'flying' ? (sw ? 'Subiri' : 'Round Active') : sw ? 'Weka dau' : 'Place Bet'}</div>
              <div className="mt-0.5 tabular-nums">{MoneyFormatter.money(amount, currency)}</div>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#9BAAA1]">
          <span>{autoCashout ? `Target @${targetMult.toFixed(2)}×` : 'Potential at 2.00×'}</span>
          <span className="font-semibold tabular-nums text-white/85">{MoneyFormatter.money(estReturn, currency)}</span>
        </div>

        {panelTab === 'auto' && (
          <div className="space-y-2 rounded-xl border border-white/5 bg-[#080D0B] p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 font-medium text-white/90">
                <input
                  type="checkbox"
                  checked={autoCashout}
                  onChange={(e) => setAutoCashout(e.target.checked)}
                  className="h-4 w-4 accent-[#00D982]"
                />
                Auto Cashout
              </label>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  step="0.1"
                  min="1.05"
                  max="50"
                  aria-label={`Auto cashout multiplier for Bet ${idx + 1}`}
                  value={autoTarget}
                  onChange={(e) => setAutoTarget(e.target.value)}
                  className="h-8 w-20 rounded-lg border border-white/10 bg-[#101914] px-2 text-center font-bold tabular-nums text-[#20F59A]"
                />
                <span className="text-[#9BAAA1]">×</span>
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 font-medium text-white/90">
              <input
                type="checkbox"
                checked={autoBet}
                onChange={(e) => setAutoBet(e.target.checked)}
                className="h-4 w-4 accent-[#00D982]"
              />
              Auto-Bet Next Round
            </label>
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={stageWrapRef} className="mx-auto min-h-screen max-w-5xl space-y-3 bg-[#080D0B] px-3 py-3 pb-28 text-white lg:pb-10">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <img
            src={coverImg}
            alt={title}
            referrerPolicy="no-referrer"
            className="h-10 w-10 rounded-xl border border-white/15 object-cover shadow"
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl font-black italic tracking-tight" style={{ color: accentHex }}>
                {title}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9BAAA1]">
                {wsState === 'connected' ? (
                  <Wifi className="h-3.5 w-3.5 text-[#00D982]" />
                ) : wsState === 'reconnecting' ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-400" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-[#9BAAA1]" />
                )}
                {wsState === 'connected'
                  ? `Live · ${roomPlayers}`
                  : wsState === 'reconnecting'
                    ? `Reconnecting${reconnectAttempt > 0 ? ` (${reconnectAttempt})` : '…'}`
                    : 'Connecting…'}
              </span>
            </div>
            <div className="text-[11px] text-[#9BAAA1]">Provably Fair · Server-verified crash rounds</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {session ? (
            <div className="flex items-center gap-1.5 rounded-xl border border-[#00D982]/30 bg-[#101914] px-2.5 py-1">
              <span className="text-xs font-black tabular-nums text-[#4ef5b0]">
                {MoneyFormatter.money(realBalance, currency)}
              </span>
              <button
                type="button"
                onClick={() => navigate('wallet?tab=deposit')}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#00D982] px-2 text-[11px] font-black text-[#04120B] hover:brightness-110"
              >
                <Plus className="h-3 w-3" />
                Deposit
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => navigate('auth?mode=login')}
              className="h-9 rounded-lg bg-[#00D982] px-3 text-xs font-black text-[#04120B]"
            >
              {sw ? 'Ingia' : 'Log In'}
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle Fullscreen"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#101914] text-[#9BAAA1] hover:border-[#00D982]/50 hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <CasinoSoundPanel compact />
        </div>
      </div>

      {!isFullscreen && <BannerCarousel placement={isJet ? 'casino' : 'aviator'} />}

      {/* Mode Switch */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#101914] p-1">
        <button
          type="button"
          onClick={() => {
            CasinoAudioManager.unlock();
            CasinoAudioManager.playEffect('click');
            setMode('wallet');
          }}
          className={`min-h-[40px] rounded-lg py-2 text-xs font-extrabold transition ${
            mode === 'wallet' ? 'bg-[#00D982] text-[#04120B]' : 'text-[#9BAAA1] hover:text-white'
          }`}
        >
          Live {title} Room
        </button>
        <button
          type="button"
          onClick={() => {
            CasinoAudioManager.unlock();
            CasinoAudioManager.playEffect('click');
            setMode('arcade');
          }}
          className={`min-h-[40px] rounded-lg py-2 text-xs font-extrabold transition ${
            mode === 'arcade' ? 'bg-[#00D982] text-[#04120B]' : 'text-[#9BAAA1] hover:text-white'
          }`}
        >
          {title} Full Canvas
        </button>
      </div>

      {recoveredBets.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#00D982]/40 bg-[#00D982]/10 px-3.5 py-2 text-xs">
          <span className="font-semibold text-[#dcfce7]">
            Recovered {recoveredBets.length} active server bet{recoveredBets.length > 1 ? 's' : ''} after reconnect.
          </span>
          <span className="tabular-nums font-bold text-[#4ef5b0]">
            {recoveredBets.map((b) => MoneyFormatter.money(b.stake, b.currency)).join(' · ')}
          </span>
        </div>
      )}

      {mode === 'arcade' ? (
        <CrashGameFrame
          assetFileName={htmlAsset}
          backgroundHex={isJet ? '#070B19' : '#0b0e14'}
          soundEnabled={casinoSoundEnabled}
          className={
            isFullscreen
              ? 'h-[calc(100vh-110px)] min-h-[600px] w-full'
              : isJet
                ? 'h-[80vh] min-h-[680px] w-full'
                : 'h-[68vh] min-h-[600px] w-full'
          }
        />
      ) : (
        <>
          {/* Real Server Crash History Strip + Provably Fair Check */}
          <div className="flex items-center gap-2">
            <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto py-1 text-xs">
              {recentCrashChips.length === 0 ? (
                <span className="text-[11px] text-[#9BAAA1]">Waiting for completed round multipliers…</span>
              ) : (
                recentCrashChips.map((chip, i) => (
                  <span
                    key={`${chip}-${i}`}
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                      chip >= 5
                        ? 'bg-[#C084FC]/15 text-[#D8B4FE]'
                        : chip >= 2
                          ? 'bg-[#00D982]/15 text-[#4ef5b0]'
                          : 'bg-white/[0.06] text-white/75'
                    }`}
                  >
                    {chip.toFixed(2)}×
                  </span>
                ))
              )}
            </div>
            {roomSeedHash && (
              <button
                type="button"
                onClick={() =>
                  setVerifyRound({
                    id: 'live-room',
                    crashPoint: roomPhase === 'crashed' ? roomMult : crashPoint,
                    seedHash: roomSeedHash,
                    revealedSeed: roomRevealedSeed,
                  })
                }
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-[#101914] px-2.5 text-[11px] font-semibold text-[#4ef5b0] hover:border-[#00D982]/50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Verify
              </button>
            )}
          </div>

          {/* Active Free Bet Rain Drop Banner */}
          {activeRain && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/12 px-3.5 py-2.5 text-xs">
              <span className="flex items-center gap-2 font-bold text-cyan-200">
                <CloudRain className="h-4 w-4" />
                Free Bet Rain: {activeRain.currency} {activeRain.amount} · {activeRain.remainingClaims} left
              </span>
              <button
                type="button"
                onClick={claimRain}
                className="min-h-[34px] rounded-lg bg-cyan-400 px-3 py-1 text-[11px] font-black text-slate-950"
              >
                {sw ? 'Dai Bure' : 'Claim Free'}
              </button>
            </div>
          )}

          {/* Flight Stage */}
          <div className="relative flex h-64 sm:h-72 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#080d0b] p-4 shadow-2xl">
            <canvas ref={stageCanvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
            <div className="absolute left-3 top-3 z-10 text-[11px] font-medium text-[#9BAAA1]">
              {roomPhase === 'waiting' && roomCountdownMs > 0
                ? `Room next takeoff in ${Math.max(1, Math.ceil(roomCountdownMs / 1000))}s`
                : `Room · ${roomPhase === 'flying' ? `${roomMult.toFixed(2)}×` : roomPhase === 'crashed' ? 'Crashed' : 'Waiting'}`}
            </div>

            {isJet ? (
              <div
                aria-hidden="true"
                className={`relative z-10 mb-1 flex h-12 w-12 items-center justify-center rounded-full border border-sky-400/35 bg-sky-500/10 text-2xl transition-transform duration-300 ${
                  phase === 'flying'
                    ? 'translate-x-5 -translate-y-2 scale-110'
                    : phase === 'crashed'
                      ? 'translate-x-20 -translate-y-12 opacity-20'
                      : ''
                }`}
              >
                <span role="img" aria-label="Jet">🚀</span>
              </div>
            ) : (
              <img
                src="/assets/img_aviator_plane.png"
                alt="Aviator aircraft"
                referrerPolicy="no-referrer"
                className={`relative z-10 h-16 w-auto object-contain transition-transform duration-300 ${
                  phase === 'flying'
                    ? 'translate-x-6 -translate-y-3 scale-110'
                    : phase === 'crashed'
                      ? 'translate-x-24 -translate-y-14 opacity-20'
                      : ''
                }`}
              />
            )}

            <div
              className={`relative z-10 mt-1 text-5xl sm:text-6xl font-black tracking-tight tabular-nums ${
                phase === 'crashed' ? 'text-rose-500' : phase === 'cashed' ? 'text-[#00D982]' : 'text-white'
              }`}
            >
              {`${mult.toFixed(2)}×`}
            </div>

            {phase === 'flying' && roundStake > 0 ? (
              <div className="relative z-10 mt-2 text-sm font-bold text-[#4ef5b0] tabular-nums">
                Cashout available · {MoneyFormatter.money(roundStake * mult, currency)}
              </div>
            ) : (
              <div className="relative z-10 mt-2 text-xs font-semibold text-[#9BAAA1]">
                {phase === 'crashed'
                  ? sw
                    ? 'IMELIPUKA — Mzunguko ujao tayari'
                    : isJet
                      ? 'JET DETONATED — Ready for next launch'
                      : 'FLEW AWAY — Ready for next takeoff'
                  : phase === 'cashed'
                    ? sw
                      ? 'UMESHINDA! Pesa imewekwa kwenye pochi'
                      : 'CASHED OUT — Win credited to wallet'
                    : sw
                      ? 'Weka dau la kuanza mzunguko'
                      : 'Place a bet below to start'}
              </div>
            )}
          </div>

          {/* Dual Independent Bet Panels */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {renderPanel(0)}
            {renderPanel(1)}
          </div>

          {/* Live Multiplayer Room Board + Chat */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#101914] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-[#00D982]" />
                  Live Room Bets ({roomBets.length})
                </span>
                <span className="text-[11px] capitalize text-[#4ef5b0]">{roomPhase}</span>
              </div>
              <div className="max-h-52 space-y-1 overflow-y-auto text-xs">
                {roomBets.length === 0 ? (
                  <div className="py-8 text-center text-[11px] text-[#9BAAA1]">
                    No bets in the current round yet.
                  </div>
                ) : (
                  roomBets.map((b) => (
                    <div
                      key={b.id}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-2 ${
                        b.cashedOutAt ? 'bg-[#00D982]/12 text-[#4ef5b0]' : 'bg-[#080D0B]'
                      }`}
                    >
                      <span className="font-semibold">
                        {b.countryFlag} {b.playerMask}
                      </span>
                      <span className="tabular-nums text-[#9BAAA1]">
                        {MoneyFormatter.intComma(b.stake)} {b.currency}
                      </span>
                      <span className="font-bold tabular-nums">
                        {b.cashedOutAt ? `${b.cashedOutAt.toFixed(2)}×` : 'Flying'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#101914]">
              <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <MessageSquare className="h-3.5 w-3.5 text-[#00D982]" />
                  <span>{title} Room Chat</span>
                </div>
                <span className="text-[11px] text-[#98a2ab] tabular-nums">{roomChat.length}</span>
              </div>

              <div className="max-h-52 flex-1 space-y-2 overflow-y-auto p-3 text-xs">
                {roomChat.length === 0 ? (
                  <div className="py-8 text-center text-[11px] text-[#98a2ab]">
                    No messages yet — say hello to the room.
                  </div>
                ) : (
                  roomChat.map((c) => {
                    const isRain = c.type === 'rain';
                    const isWin = c.type === 'win';
                    const initials = (c.sender || 'WP').replace(/[^a-zA-Z0-9]/g, '').slice(-2).toUpperCase() || 'WP';
                    const timeStr = c.createdAt
                      ? new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : '';
                    return (
                      <div
                        key={c.id}
                        className={`flex items-start gap-2 rounded-lg px-2.5 py-2 ${
                          isRain
                            ? 'border border-cyan-500/25 bg-cyan-500/10'
                            : isWin
                              ? 'border border-emerald-500/25 bg-emerald-500/10'
                              : 'bg-white/[0.03]'
                        }`}
                      >
                        <div
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
                            isRain
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : isWin
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-white/10 text-white/80'
                          }`}
                        >
                          {initials}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-[11px] font-semibold ${
                                isRain ? 'text-cyan-300' : isWin ? 'text-emerald-300' : 'text-white/90'
                              }`}
                            >
                              {c.sender}
                            </span>
                            {timeStr && <span className="shrink-0 text-[10px] text-[#98a2ab] tabular-nums">{timeStr}</span>}
                          </div>
                          <p className="mt-0.5 break-words text-[11px] leading-snug text-white/75">{c.text}</p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={sendChatMessage} className="flex items-center gap-2 border-t border-white/10 bg-[#0c1410] p-2.5">
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={sw ? 'Andika ujumbe…' : 'Message the room…'}
                  className="h-9 flex-1 rounded-lg border border-white/10 bg-[#142019] px-3 text-xs text-white placeholder:text-[#98a2ab] focus:border-[#00D982] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!chatText.trim()}
                  aria-label="Send message"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#00D982] text-[#04120B] transition hover:brightness-110 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          </div>

          {/* Personal History */}
          {past.length > 0 && (
            <div className="space-y-2.5 rounded-2xl border border-white/10 bg-[#101914] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold">
                  {sw ? `Historia Yako ya ${title}` : `Your ${title} History`} ({filteredPast.length})
                </span>
                <div className="flex gap-1 text-[11px]">
                  {[
                    { k: 'all' as const, label: sw ? 'Zote' : 'All' },
                    { k: 'cashed' as const, label: sw ? 'Umetoa' : 'Cashed' },
                    { k: 'crashed' as const, label: sw ? 'Imeruka' : 'Crashed' },
                  ].map((f) => (
                    <button
                      key={f.k}
                      type="button"
                      onClick={() => setHistoryFilter(f.k)}
                      className={`min-h-[30px] rounded-md px-2.5 py-0.5 font-bold ${
                        historyFilter === f.k ? 'bg-[#00D982] text-[#04120B]' : 'bg-[#080D0B] text-[#9BAAA1]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-white/10 text-xs">
                {filteredPast.slice(0, 10).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      setVerifyRound({
                        id: r.id,
                        crashPoint: r.crashPoint ?? 1,
                        seedHash: r.serverSeedHash || AviatorLogic.fairHash(r.id, r.crashPoint ?? 1),
                      })
                    }
                    className="flex w-full items-center justify-between py-2.5 text-left transition hover:bg-white/[0.02]"
                  >
                    <span className="flex items-center gap-1.5 font-semibold">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#00D982]" />
                      {sw ? 'Dau' : 'Stake'} {MoneyFormatter.money(r.stake, currency)}
                    </span>
                    <span className={`font-bold tabular-nums ${r.status === 'cashed' ? 'text-[#4ef5b0]' : 'text-rose-400'}`}>
                      {r.status === 'cashed'
                        ? `+${MoneyFormatter.money(r.payout, currency)} (${(r.cashoutMultiplier ?? 1).toFixed(2)}×)`
                        : `${sw ? 'Imeruka' : 'Crashed'} ${(r.crashPoint ?? 1).toFixed(2)}×`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Provably Fair Verification Dialog */}
      {verifyRound && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Provably Fair Verifier"
          onClick={() => setVerifyRound(null)}
        >
          <div
            className="wp-modal-enter w-full max-w-sm space-y-3 rounded-2xl border border-[#00D982]/25 bg-[#101914] p-5 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 font-bold">
              <ShieldCheck className="h-5 w-5 text-[#00D982]" />
              Provably Fair SHA-256 Verifier
            </div>
            <div className="space-y-1.5 text-xs">
              <div>Round ID: {verifyRound.id}</div>
              <div className="font-bold text-[#4ef5b0]">Crash Point: {verifyRound.crashPoint.toFixed(2)}×</div>
              <div className="text-[#9BAAA1]">Committed Seed Hash:</div>
              <div className="break-all rounded-lg bg-[#080D0B] p-2 font-mono text-[11px]">{verifyRound.seedHash}</div>
              {verifyRound.revealedSeed && (
                <>
                  <div className="text-[#9BAAA1]">Revealed Server Seed:</div>
                  <div className="break-all rounded-lg bg-[#080D0B] p-2 font-mono text-[11px] text-amber-300">
                    {verifyRound.revealedSeed}
                  </div>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setVerifyRound(null)}
              className="h-10 w-full rounded-xl bg-[#00D982] text-xs font-extrabold text-[#04120B]"
            >
              {sw ? 'Sawa' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const JetXScreen: React.FC = () => <AviatorScreen gameKey="jetx" />;
