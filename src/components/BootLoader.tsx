import React, { useEffect, useRef, useState } from 'react';
import { Lang } from '../domain/types';
import { WinpariWordmark } from './WinpariBrandLogo';

export type BootStage = 'connecting' | 'fetching_feeds' | 'syncing_odds' | 'ready';

declare global {
  interface Window {
    WinpariLoader?: {
      setProgress: (value: number) => void;
      finish: () => void;
      fail: (message?: string) => void;
    };
  }
}

interface SportSlotIcon {
  name: string;
  theme: 'emerald' | 'white';
  node: React.ReactNode;
}

const SPORTS_ICONS: SportSlotIcon[] = [
  {
    name: 'Soccer',
    theme: 'emerald',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <circle cx="12" cy="12" r="10.5" fill="#10e682" />
        <polygon points="12,7.2 15.6,9.8 14.2,14.1 9.8,14.1 8.4,9.8" fill="#0b0c0d" />
        <path
          d="M12 7.2V2.2M15.6 9.8l4.3-1.4M14.2 14.1l2.7 4.1M9.8 14.1l-2.7 4.1M8.4 9.8L4.1 8.4"
          stroke="#0b0c0d"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    name: 'Basketball',
    theme: 'white',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <circle cx="12" cy="12" r="10.5" fill="#ffffff" />
        <path d="M1.8 12h20.4M12 1.8v20.4" stroke="#0b0c0d" strokeWidth="1.45" />
        <path
          d="M4.6 4.6c3.8 3.2 3.8 11.6 0 14.8M19.4 4.6c-3.8 3.2-3.8 11.6 0 14.8"
          stroke="#0b0c0d"
          strokeWidth="1.45"
          fill="none"
        />
      </svg>
    ),
  },
  {
    name: 'Tennis',
    theme: 'emerald',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <circle cx="12" cy="12" r="10.5" fill="#10e682" />
        <path
          d="M3.2 6.8c4.2 1.4 6.2 6.2 4.8 13.4M20.8 17.2c-4.2-1.4-6.2-6.2-4.8-13.4"
          stroke="#0b0c0d"
          strokeWidth="1.65"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    ),
  },
  {
    name: 'Volleyball',
    theme: 'white',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <circle cx="12" cy="12" r="10.5" fill="#ffffff" />
        <path
          d="M12 12c0-4.2 2.4-7.8 6.4-9.3M12 12c3.6 2.1 5.6 5.9 5 10.1M12 12c-3.6 2.1-7.8 1.5-10.2-1.7"
          stroke="#0b0c0d"
          strokeWidth="1.5"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M4.5 5.2c3.2 1.1 5.8 3.6 7.5 6.8M19.5 14.8c-2.6 1.5-5.6 2.1-8.5 1.8"
          stroke="#0b0c0d"
          strokeWidth="1.35"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    ),
  },
  {
    name: 'Baseball',
    theme: 'emerald',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <circle cx="12" cy="12" r="10.5" fill="#10e682" />
        <path
          d="M6.2 3.2c2.8 4.4 2.8 13.2 0 17.6M17.8 3.2c-2.8 4.4-2.8 13.2 0 17.6"
          stroke="#0b0c0d"
          strokeWidth="1.6"
          strokeDasharray="2 2.2"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    ),
  },
  {
    name: 'Football',
    theme: 'white',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <g transform="rotate(-38 12 12)">
          <ellipse cx="12" cy="12" rx="10.5" ry="6.8" fill="#ffffff" />
          <path
            d="M8.5 12h7M10 10.2v3.6M12 10.2v3.6M14 10.2v3.6"
            stroke="#0b0c0d"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
        </g>
      </svg>
    ),
  },
  {
    name: 'Bowling',
    theme: 'emerald',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <circle cx="12" cy="12" r="10.5" fill="#10e682" />
        <circle cx="10.2" cy="8.4" r="1.5" fill="#0b0c0d" />
        <circle cx="14.2" cy="8.4" r="1.5" fill="#0b0c0d" />
        <circle cx="12.2" cy="11.8" r="1.5" fill="#0b0c0d" />
      </svg>
    ),
  },
  {
    name: 'Billiards',
    theme: 'white',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <circle cx="12" cy="12" r="10.5" fill="#ffffff" />
        <circle cx="12" cy="12" r="5" fill="#0b0c0d" />
        <text
          x="12"
          y="14.9"
          textAnchor="middle"
          fill="#ffffff"
          fontFamily="Arial, sans-serif"
          fontSize="8.2"
          fontWeight="800"
        >
          8
        </text>
      </svg>
    ),
  },
  {
    name: 'Star',
    theme: 'emerald',
    node: (
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <circle cx="12" cy="12" r="10.5" fill="#10e682" />
        <polygon
          points="12,5.2 14,9.6 18.8,10.1 15.2,13.4 16.2,18.2 12,15.7 7.8,18.2 8.8,13.4 5.2,10.1 10,9.6"
          fill="#0b0c0d"
        />
      </svg>
    ),
  },
];

const CONFIG = {
  minDisplayMs: 4200,
  maxWaitMs: 25000,
  damping: 0.022,
  creepCap: 0.87,
  stepHoldMs: 360,
  readyHoldMs: 420,
};

const LABELS = [
  'Connecting...',
  'Checking session...',
  'Loading live matches...',
  'Syncing live odds...',
  'Preparing interface...',
];

const STAGE_PROGRESS: Record<BootStage, number> = {
  connecting: 0.16,
  fetching_feeds: 0.45,
  syncing_odds: 0.78,
  ready: 1,
};

const STAGE_LABEL: Record<BootStage, string> = {
  connecting: 'Connecting...',
  fetching_feeds: 'Loading live matches...',
  syncing_odds: 'Syncing live odds...',
  ready: 'Ready',
};

export const BootLoader: React.FC<{
  visible: boolean;
  stage: BootStage;
  lang: Lang;
  matchCount: number;
  liveCount: number;
  onSkip?: () => void;
}> = ({ visible, stage, matchCount, liveCount, onSkip }) => {
  const [rendered, setRendered] = useState(true);
  const [fadingOut, setFadingOut] = useState(false);
  const [shownBalls, setShownBalls] = useState(0);
  const [statusText, setStatusText] = useState(LABELS[0]);

  const realProgressRef = useRef(0.08);
  const displayedProgressRef = useRef(0.08);
  const shownBallsRef = useRef(0);
  const lastBallTimeRef = useRef(0);
  const realDoneRef = useRef(false);
  const dismissedRef = useRef(false);
  const stageRef = useRef<BootStage>(stage);
  const matchCountRef = useRef(matchCount);
  const liveCountRef = useRef(liveCount);
  const startTimeRef = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  const rafRef = useRef<number | null>(null);
  const hideTimeoutRef = useRef<number | null>(null);
  const readyHoldTimerRef = useRef<number | null>(null);
  const onSkipRef = useRef(onSkip);

  useEffect(() => {
    onSkipRef.current = onSkip;
  }, [onSkip]);

  useEffect(() => {
    matchCountRef.current = matchCount;
    liveCountRef.current = liveCount;
  }, [matchCount, liveCount]);

  // Feed app boot stage into the damped progress target.
  // Note: the 9th (last) dot stays closed until stage === 'ready'.
  useEffect(() => {
    stageRef.current = stage;
    const p = STAGE_PROGRESS[stage];
    if (stage === 'ready') {
      realDoneRef.current = true;
      realProgressRef.current = 1;
    } else if (!visible) {
      realDoneRef.current = true;
      realProgressRef.current = 1;
    } else {
      realProgressRef.current = Math.max(realProgressRef.current, Math.min(CONFIG.creepCap, p));
      if (!dismissedRef.current && shownBallsRef.current >= 2) {
        setStatusText(STAGE_LABEL[stage]);
      }
    }
  }, [stage, visible]);

  useEffect(() => {
    const dismissSplash = () => {
      if (dismissedRef.current) return;
      dismissedRef.current = true;
      const total = matchCountRef.current;
      const live = liveCountRef.current;
      setStatusText(
        total > 0
          ? `Ready · ${total} matches${live > 0 ? ` · ${live} live` : ''}`
          : 'Ready'
      );
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      readyHoldTimerRef.current = window.setTimeout(() => {
        setFadingOut(true);
        hideTimeoutRef.current = window.setTimeout(() => {
          setRendered(false);
          onSkipRef.current?.();
        }, 880);
      }, CONFIG.readyHoldMs);
    };

    window.WinpariLoader = {
      setProgress(value: number) {
        const clamped = Math.max(0, Math.min(1, Number(value) || 0));
        realProgressRef.current = Math.max(
          realProgressRef.current,
          realDoneRef.current ? 1 : Math.min(CONFIG.creepCap, clamped)
        );
      },
      finish() {
        realDoneRef.current = true;
        realProgressRef.current = 1;
      },
      fail(message = 'Slow connection — retrying...') {
        setStatusText(message);
      },
    };

    const safetyTimer = window.setTimeout(() => {
      if (!realDoneRef.current) {
        realDoneRef.current = true;
        realProgressRef.current = 1;
      }
    }, CONFIG.maxWaitMs);

    const frame = (now: number) => {
      if (dismissedRef.current) return;
      const elapsed = now - startTimeRef.current;

      if (!realDoneRef.current) {
        const creep = Math.min(CONFIG.creepCap, 0.08 + (elapsed / CONFIG.maxWaitMs) * 0.72);
        realProgressRef.current = Math.max(realProgressRef.current, creep);
      } else {
        realProgressRef.current = 1;
      }

      displayedProgressRef.current +=
        (realProgressRef.current - displayedProgressRef.current) * CONFIG.damping;
      if (realDoneRef.current && 1 - displayedProgressRef.current < 0.004) {
        displayedProgressRef.current = 1;
      }

      // Hold the 9th (last) dot closed until ALL live odds, matches, and app data are ready
      const maxAllowedBalls = realDoneRef.current ? 9 : 8;
      const rawTarget = Math.floor(
        displayedProgressRef.current * 9 +
          (realDoneRef.current && displayedProgressRef.current >= 0.995 ? 0.99 : 0)
      );
      const targetBalls = Math.min(maxAllowedBalls, rawTarget);

      if (targetBalls > shownBallsRef.current && now - lastBallTimeRef.current >= CONFIG.stepHoldMs) {
        const nextBall = shownBallsRef.current + 1;
        // Double-check guard: never reveal the 9th dot before realDoneRef is true
        if (nextBall === 9 && !realDoneRef.current) {
          // stay pulsing on dot 9
        } else {
          shownBallsRef.current = nextBall;
          lastBallTimeRef.current = now;
          setShownBalls(nextBall);
          if (!dismissedRef.current) {
            if (nextBall === 9 && realDoneRef.current) {
              const total = matchCountRef.current;
              const live = liveCountRef.current;
              setStatusText(
                total > 0
                  ? `Ready · ${total} matches${live > 0 ? ` · ${live} live` : ''}`
                  : 'Ready'
              );
            } else {
              const stageMsg = STAGE_LABEL[stageRef.current];
              const labelIdx = Math.min(LABELS.length - 1, Math.floor((nextBall / 9) * LABELS.length));
              setStatusText(nextBall === 8 && !realDoneRef.current ? 'Finalizing live odds...' : stageMsg || LABELS[labelIdx]);
            }
          }
        }
      }

      const minTimeMet = elapsed >= CONFIG.minDisplayMs;
      if (realDoneRef.current && shownBallsRef.current >= 9 && minTimeMet) {
        dismissSplash();
        return;
      }

      rafRef.current = requestAnimationFrame(frame);
    };

    rafRef.current = requestAnimationFrame(frame);

    return () => {
      window.clearTimeout(safetyTimer);
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      if (readyHoldTimerRef.current != null) window.clearTimeout(readyHoldTimerRef.current);
      if (hideTimeoutRef.current != null) window.clearTimeout(hideTimeoutRef.current);
    };
  }, []);

  if (!rendered) return null;

  return (
    <>
      <main
        aria-label="Winpari Loading Screen"
        className={`fixed inset-0 z-[9999] flex select-none flex-col items-center justify-center bg-[#080D0B] p-6 transition-all duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          fadingOut ? 'pointer-events-none scale-[1.03] opacity-0' : 'opacity-100'
        } bg-[radial-gradient(circle_at_50%_46%,#142019_0%,#0C1410_42%,#080D0B_75%)]`}
      >
        <div className="flex w-full max-w-[440px] -translate-y-[2vh] flex-col items-center justify-center gap-7">
          <div className="flex w-full items-center justify-center px-2">
            <WinpariWordmark
              className="h-auto w-full max-w-[300px] sm:max-w-[340px] drop-shadow-[0_6px_28px_rgba(0,217,130,0.16)]"
              pariColor="#ffffff"
              title="Winpari"
            />
          </div>

          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={9}
            aria-valuenow={shownBalls}
            aria-label="Loading progress"
            className="flex min-h-[28px] w-full items-center justify-center gap-[clamp(8px,2.8vw,13px)]"
          >
            {SPORTS_ICONS.map((icon, i) => {
              const isActive = i < shownBalls;
              const isCurrent = i === shownBalls - 1;
              const isNext = i === shownBalls && !fadingOut;
              return (
                <div
                  key={icon.name}
                  className="relative flex h-[clamp(18px,4.8vw,22px)] w-[clamp(18px,4.8vw,22px)] shrink-0 items-center justify-center"
                >
                  <span
                    className={`absolute h-[72%] w-[72%] rounded-full transition-all duration-[450ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                      isActive
                        ? 'scale-[0.2] bg-[#2a3b31] opacity-0'
                        : isNext
                          ? 'wp-slot-next-dot opacity-100'
                          : 'bg-[#2a3b31] opacity-100'
                    }`}
                  />
                  <span
                    className={`pointer-events-none absolute h-full w-full transition-all duration-[650ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                      isActive
                        ? `scale-100 rotate-0 opacity-100 ${
                            icon.theme === 'emerald'
                              ? 'drop-shadow-[0_0_10px_rgba(0,217,130,0.42)]'
                              : 'drop-shadow-[0_0_6px_rgba(255,255,255,0.22)]'
                          }`
                        : 'scale-[0.35] -rotate-[35deg] opacity-0'
                    } ${isCurrent ? 'wp-slot-current-icon' : ''}`}
                  >
                    {icon.node}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="min-h-[18px] text-center text-xs font-medium tracking-[0.02em] text-[#9BAAA1]">
            {statusText}
          </div>
        </div>

        <div className="pointer-events-none fixed bottom-[max(14px,env(safe-area-inset-bottom))] right-4 z-[10000] text-[11px] font-medium tracking-[0.02em] text-[#9BAAA1]/65">
          winpari v.182.4.0
        </div>
      </main>
    </>
  );
};

export const WinpariSplash = BootLoader;
