export type CasinoMusicTrack =
  | 'lobby'
  | 'aviator'
  | 'jetx'
  | 'slots'
  | 'safari'
  | 'table'
  | 'wheel'
  | 'arcade';

export type CasinoSoundEffect =
  | 'click'
  | 'chip'
  | 'betConfirm'
  | 'countdown'
  | 'takeoff'
  | 'jetLaunch'
  | 'jetCue'
  | 'cashout'
  | 'crash'
  | 'reelSpin'
  | 'reelStop'
  | 'cascade'
  | 'fruitMatch'
  | 'multUp'
  | 'freeSpins'
  | 'safariAmbiance'
  | 'wildHit'
  | 'bonus'
  | 'jackpot'
  | 'ballRoll'
  | 'ballLand'
  | 'cardShuffle'
  | 'cardDeal'
  | 'hit'
  | 'stand'
  | 'blackjack'
  | 'push'
  | 'wheelTick'
  | 'wheelSlow'
  | 'win'
  | 'loss'
  | 'goalHorn'
  | 'plinkoPeg'
  | 'mineClick'
  | 'mineBoom'
  | 'diamondReveal'
  | 'diceRoll'
  | 'kenoPop'
  | 'notification';

export type CasinoLoopType = 'aviatorEngine' | 'jetxEngine' | 'wheelSpin' | 'reelSpin' | 'rouletteBall';

export interface CasinoAudioPrefs {
  masterEnabled: boolean;
  musicEnabled: boolean;
  sfxEnabled: boolean;
  notificationsEnabled: boolean;
  masterVolume: number; // 0..1
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  aviatorEnabled: boolean;
  aviatorVolume: number; // 0..1
  jetxEnabled: boolean;
  jetxVolume: number; // 0..1
  muted: boolean;
}

const PREFS_STORAGE_KEY = 'winpari_casino_audio_v2';

export const DEFAULT_AUDIO_PREFS: CasinoAudioPrefs = {
  masterEnabled: true,
  musicEnabled: false, // Never autoplay music unexpectedly on load
  sfxEnabled: true,
  notificationsEnabled: true,
  masterVolume: 0.72,
  musicVolume: 0.35,
  sfxVolume: 0.82,
  aviatorEnabled: true,
  aviatorVolume: 0.85,
  jetxEnabled: true,
  jetxVolume: 0.85,
  muted: false,
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

interface ActiveLoopHandle {
  stop: (fadeMs?: number) => void;
  setIntensity?: (value: number) => void;
  setVolume?: (volume: number) => void;
}

class CasinoAudioManagerImpl {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private notifGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private unlocked = false;

  private prefs: CasinoAudioPrefs;
  private listeners = new Set<(prefs: CasinoAudioPrefs) => void>();
  private currentMusicTrack: CasinoMusicTrack | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicFadeGain: GainNode | null = null;
  private musicStep = 0;
  private loops = new Map<CasinoLoopType, ActiveLoopHandle>();
  private lastEffectAt = new Map<string, number>();
  private pausedByVisibility = false;

  constructor() {
    this.prefs = this.loadPrefs();
    if (typeof window !== 'undefined') {
      const handleFirstGesture = () => {
        this.unlock();
      };
      window.addEventListener('pointerdown', handleFirstGesture, { passive: true, once: true });
      window.addEventListener('touchstart', handleFirstGesture, { passive: true, once: true });
      window.addEventListener('keydown', handleFirstGesture, { passive: true, once: true });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.pausedByVisibility = true;
          this.suspendOutputs(true);
        } else if (this.pausedByVisibility) {
          this.pausedByVisibility = false;
          this.suspendOutputs(false);
        }
      });
    }
  }

  // Backward-compatible getter/setter for legacy CasinoSoundEngine.enabled calls
  get enabled(): boolean {
    return this.prefs.masterEnabled && !this.prefs.muted;
  }

  set enabled(val: boolean) {
    this.setMasterEnabled(Boolean(val));
  }

  private loadPrefs(): CasinoAudioPrefs {
    if (typeof window === 'undefined') return { ...DEFAULT_AUDIO_PREFS };
    try {
      const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_AUDIO_PREFS };
      const parsed = JSON.parse(raw) as Partial<CasinoAudioPrefs>;
      return {
        masterEnabled: parsed.masterEnabled ?? DEFAULT_AUDIO_PREFS.masterEnabled,
        musicEnabled: parsed.musicEnabled ?? DEFAULT_AUDIO_PREFS.musicEnabled,
        sfxEnabled: parsed.sfxEnabled ?? DEFAULT_AUDIO_PREFS.sfxEnabled,
        notificationsEnabled: parsed.notificationsEnabled ?? DEFAULT_AUDIO_PREFS.notificationsEnabled,
        masterVolume: clamp01(parsed.masterVolume ?? DEFAULT_AUDIO_PREFS.masterVolume),
        musicVolume: clamp01(parsed.musicVolume ?? DEFAULT_AUDIO_PREFS.musicVolume),
        sfxVolume: clamp01(parsed.sfxVolume ?? DEFAULT_AUDIO_PREFS.sfxVolume),
        aviatorEnabled: parsed.aviatorEnabled ?? DEFAULT_AUDIO_PREFS.aviatorEnabled,
        aviatorVolume: clamp01(parsed.aviatorVolume ?? DEFAULT_AUDIO_PREFS.aviatorVolume),
        jetxEnabled: parsed.jetxEnabled ?? DEFAULT_AUDIO_PREFS.jetxEnabled,
        jetxVolume: clamp01(parsed.jetxVolume ?? DEFAULT_AUDIO_PREFS.jetxVolume),
        muted: Boolean(parsed.muted ?? DEFAULT_AUDIO_PREFS.muted),
      };
    } catch {
      return { ...DEFAULT_AUDIO_PREFS };
    }
  }

  private savePrefs() {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(this.prefs));
      window.dispatchEvent(new CustomEvent('winpari:audio-prefs', { detail: this.getPrefs() }));
      // Keep legacy keys in sync
      const active = this.prefs.masterEnabled && !this.prefs.muted && this.prefs.sfxEnabled;
      window.localStorage.setItem('aviator_sound_enabled_v1', String(active));
      window.localStorage.setItem('jetx_sound_v1', String(active));
      window.localStorage.setItem('winpari_casino_sound_v1', String(active));
    } catch {
      // ignore storage errors
    }
    for (const cb of this.listeners) {
      try {
        cb(this.getPrefs());
      } catch {
        // ignore listener failure
      }
    }
  }

  public getPrefs(): CasinoAudioPrefs {
    return { ...this.prefs };
  }

  public subscribe(listener: (prefs: CasinoAudioPrefs) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private ensureGraph(allowResume = true): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }

      // Warm dynamics compressor prevents distortion when rapid effects stack
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-16, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(24, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.18, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.notifGain = this.ctx.createGain();

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.notifGain.connect(this.masterGain);
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
      this.applyGains();
    }

    if (allowResume && this.ctx.state === 'suspended' && this.unlocked) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const len = sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    // Pink-ish noise for softer, natural mechanical/air/card sounds
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buffer;
  }

  private applyGains() {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain || !this.notifGain) return;
    const t = this.ctx.currentTime;
    const masterActive = this.prefs.masterEnabled && !this.prefs.muted && !this.pausedByVisibility;
    this.masterGain.gain.setTargetAtTime(masterActive ? this.prefs.masterVolume : 0, t, 0.03);
    this.musicGain.gain.setTargetAtTime(this.prefs.musicEnabled ? this.prefs.musicVolume : 0, t, 0.08);
    this.sfxGain.gain.setTargetAtTime(this.prefs.sfxEnabled ? this.prefs.sfxVolume : 0, t, 0.025);
    this.notifGain.gain.setTargetAtTime(
      this.prefs.notificationsEnabled ? Math.min(0.9, this.prefs.sfxVolume) : 0,
      t,
      0.025
    );
  }

  private suspendOutputs(pause: boolean) {
    this.applyGains();
    if (pause && this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    } else if (!pause && this.ctx && this.ctx.state === 'suspended' && this.unlocked) {
      this.ctx.resume().catch(() => {});
    }
  }

  /** Safely initializes/resumes Web Audio after an explicit user interaction (iOS/Android safe). */
  public unlock(): boolean {
    this.unlocked = true;
    const ctx = this.ensureGraph(false);
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    // iOS Safari tiny silent buffer unlock
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
    this.applyGains();
    if (this.currentMusicTrack && this.prefs.musicEnabled && !this.musicTimer) {
      this.startMusicLoop(this.currentMusicTrack);
    }
    return true;
  }

  public setMasterEnabled(enabled: boolean) {
    this.prefs.masterEnabled = Boolean(enabled);
    if (!enabled) this.stopAll();
    this.applyGains();
    this.savePrefs();
  }

  public setMusicEnabled(enabled: boolean) {
    this.prefs.musicEnabled = Boolean(enabled);
    if (!enabled) {
      this.stopMusic();
    } else if (this.currentMusicTrack && this.unlocked) {
      this.startMusicLoop(this.currentMusicTrack);
    }
    this.applyGains();
    this.savePrefs();
  }

  public setEffectsEnabled(enabled: boolean) {
    this.prefs.sfxEnabled = Boolean(enabled);
    if (!enabled) {
      this.stopAllLoops();
    }
    this.applyGains();
    this.savePrefs();
  }

  public setNotificationsEnabled(enabled: boolean) {
    this.prefs.notificationsEnabled = Boolean(enabled);
    this.applyGains();
    this.savePrefs();
  }

  public setMasterVolume(vol: number) {
    this.prefs.masterVolume = clamp01(vol);
    if (this.prefs.masterVolume > 0 && this.prefs.muted) this.prefs.muted = false;
    this.applyGains();
    this.savePrefs();
  }

  public setMusicVolume(vol: number) {
    this.prefs.musicVolume = clamp01(vol);
    this.applyGains();
    this.savePrefs();
  }

  public setEffectsVolume(vol: number) {
    this.prefs.sfxVolume = clamp01(vol);
    this.applyGains();
    this.savePrefs();
  }

  public setAviatorEnabled(enabled: boolean) {
    this.prefs.aviatorEnabled = Boolean(enabled);
    if (!enabled) this.stopLoop('aviatorEngine', 180);
    this.savePrefs();
  }

  public setAviatorVolume(vol: number) {
    this.prefs.aviatorVolume = clamp01(vol);
    this.loops.get('aviatorEngine')?.setVolume?.(this.prefs.aviatorVolume);
    this.savePrefs();
  }

  public setJetxEnabled(enabled: boolean) {
    this.prefs.jetxEnabled = Boolean(enabled);
    if (!enabled) this.stopLoop('jetxEngine', 180);
    this.savePrefs();
  }

  public setJetxVolume(vol: number) {
    this.prefs.jetxVolume = clamp01(vol);
    this.loops.get('jetxEngine')?.setVolume?.(this.prefs.jetxVolume);
    this.savePrefs();
  }

  public reportAudioError(game: string, asset: string, message: string) {
    if (typeof fetch !== 'function') return;
    fetch('/api/telemetry/audio-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game, asset, message }),
    }).catch(() => {});
  }

  public muteAll() {
    this.prefs.muted = true;
    this.applyGains();
    this.savePrefs();
  }

  public unmuteAll() {
    this.prefs.muted = false;
    this.unlock();
    this.applyGains();
    this.savePrefs();
  }

  public toggleMute(): boolean {
    if (this.prefs.muted || !this.prefs.masterEnabled) {
      this.prefs.muted = false;
      this.prefs.masterEnabled = true;
      this.unlock();
    } else {
      this.prefs.muted = true;
    }
    this.applyGains();
    this.savePrefs();
    return !this.prefs.muted && this.prefs.masterEnabled;
  }

  // ==================== BACKGROUND MUSIC (FADE IN/OUT, NO DUPLICATES) ====================

  public playMusic(track: CasinoMusicTrack = 'lobby') {
    this.currentMusicTrack = track;
    if (!this.prefs.musicEnabled || !this.prefs.masterEnabled || this.prefs.muted || !this.unlocked) {
      return;
    }
    this.startMusicLoop(track);
  }

  private startMusicLoop(track: CasinoMusicTrack) {
    this.stopMusicTimerOnly();
    const ctx = this.ensureGraph(true);
    if (!ctx || !this.musicGain) return;

    if (this.musicFadeGain) {
      const old = this.musicFadeGain;
      old.gain.cancelScheduledValues(ctx.currentTime);
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      setTimeout(() => {
        try { old.disconnect(); } catch { /* ignore */ }
      }, 650);
    }

    const fade = ctx.createGain();
    fade.gain.setValueAtTime(0.001, ctx.currentTime);
    fade.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 1.2);
    fade.connect(this.musicGain);
    this.musicFadeGain = fade;
    this.musicStep = 0;

    // Tasteful ambient lounge chord progressions (original synthesized music)
    const chordsByTrack: Record<CasinoMusicTrack, number[][]> = {
      lobby: [
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 392.0], // G6
        [164.81, 196.0, 246.94, 329.63], // Em7
      ],
      aviator: [
        [196.0, 293.66, 392.0],
        [220.0, 329.63, 440.0],
        [174.61, 261.63, 349.23],
        [196.0, 293.66, 369.99],
      ],
      jetx: [
        [146.83, 220.0, 293.66],
        [164.81, 246.94, 329.63],
        [196.0, 293.66, 392.0],
        [130.81, 196.0, 261.63],
      ],
      slots: [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 349.23],
        [196.0, 246.94, 293.66, 392.0],
      ],
      safari: [
        [196.0, 233.08, 293.66, 349.23],
        [174.61, 220.0, 261.63, 329.63],
        [155.56, 196.0, 233.08, 293.66],
        [146.83, 220.0, 261.63, 329.63],
      ],
      table: [
        [130.81, 196.0, 246.94, 329.63],
        [146.83, 220.0, 261.63, 329.63],
        [164.81, 246.94, 293.66, 392.0],
        [146.83, 220.0, 261.63, 349.23],
      ],
      wheel: [
        [246.94, 293.66, 369.99, 440.0],
        [196.0, 246.94, 293.66, 392.0],
        [220.0, 277.18, 329.63, 440.0],
        [185.0, 220.0, 293.66, 369.99],
      ],
      arcade: [
        [220.0, 261.63, 329.63],
        [261.63, 329.63, 392.0],
        [293.66, 349.23, 440.0],
        [196.0, 246.94, 293.66],
      ],
    };

    const chords = chordsByTrack[track] || chordsByTrack.lobby;
    const playPad = () => {
      if (!this.prefs.musicEnabled || !this.prefs.masterEnabled || this.prefs.muted || this.pausedByVisibility) {
        return;
      }
      const c = this.ctx;
      if (!c || c.state !== 'running' || !this.musicFadeGain) return;
      const chord = chords[this.musicStep % chords.length];
      this.musicStep += 1;
      const now = c.currentTime;
      const dur = 3.2;

      chord.forEach((freq, idx) => {
        try {
          const osc = c.createOscillator();
          const filt = c.createBiquadFilter();
          const g = c.createGain();
          osc.type = idx === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          filt.type = 'lowpass';
          filt.frequency.setValueAtTime(idx === 0 ? 320 : 640, now);
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(idx === 0 ? 0.08 : 0.032, now + 0.7);
          g.gain.linearRampToValueAtTime(0.0001, now + dur);
          osc.connect(filt);
          filt.connect(g);
          g.connect(this.musicFadeGain!);
          osc.start(now);
          osc.stop(now + dur + 0.1);
        } catch {
          // ignore
        }
      });
    };

    playPad();
    this.musicTimer = setInterval(playPad, 3000);
  }

  private stopMusicTimerOnly() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  public stopMusic(fadeMs = 450) {
    this.stopMusicTimerOnly();
    if (this.ctx && this.musicFadeGain) {
      const fade = this.musicFadeGain;
      this.musicFadeGain = null;
      try {
        fade.gain.cancelScheduledValues(this.ctx.currentTime);
        fade.gain.setTargetAtTime(0, this.ctx.currentTime, Math.max(0.05, fadeMs / 3000));
        setTimeout(() => {
          try { fade.disconnect(); } catch { /* ignore */ }
        }, fadeMs + 120);
      } catch {
        // ignore
      }
    }
  }

  // ==================== CONTINUOUS ENGINE / MECHANICAL LOOPS ====================

  public startLoop(id: CasinoLoopType) {
    if (id === 'aviatorEngine' && !this.prefs.aviatorEnabled) return;
    if (id === 'jetxEngine' && !this.prefs.jetxEnabled) return;
    if (this.loops.has(id)) return; // Prevent duplicate loops
    if (!this.prefs.masterEnabled || !this.prefs.sfxEnabled || this.prefs.muted || !this.unlocked) return;
    const ctx = this.ensureGraph(true);
    if (!ctx || !this.sfxGain || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    if (id === 'aviatorEngine' || id === 'jetxEngine') {
      const isJet = id === 'jetxEngine';
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isJet ? 240 : 180, now);
      filter.Q.setValueAtTime(isJet ? 1.8 : 2.6, now);

      const osc = ctx.createOscillator();
      osc.type = isJet ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(isJet ? 72 : 84, now);

      const oscFilt = ctx.createBiquadFilter();
      oscFilt.type = 'lowpass';
      oscFilt.frequency.setValueAtTime(isJet ? 260 : 210, now);

      const loopGain = ctx.createGain();
      let gameVol = isJet ? this.prefs.jetxVolume : this.prefs.aviatorVolume;
      let lastIntensity = 0;
      const baseLevel = isJet ? 0.13 : 0.1;
      loopGain.gain.setValueAtTime(0.001, now);
      loopGain.gain.linearRampToValueAtTime((isJet ? 0.14 : 0.11) * gameVol, now + 0.35);

      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(isJet ? 0.22 : 0.35, now);

      noise.connect(filter);
      filter.connect(loopGain);
      osc.connect(oscFilt);
      oscFilt.connect(oscGain);
      oscGain.connect(loopGain);
      loopGain.connect(this.sfxGain);

      noise.start(now);
      osc.start(now);

      let stopped = false;
      this.loops.set(id, {
        setIntensity: (val: number) => {
          if (stopped) return;
          lastIntensity = clamp01(val);
          const t = ctx.currentTime;
          filter.frequency.setTargetAtTime((isJet ? 240 : 180) + lastIntensity * (isJet ? 860 : 580), t, 0.08);
          osc.frequency.setTargetAtTime((isJet ? 72 : 84) + lastIntensity * (isJet ? 132 : 98), t, 0.08);
          loopGain.gain.setTargetAtTime((baseLevel + lastIntensity * 0.11) * gameVol, t, 0.09);
        },
        setVolume: (vol: number) => {
          if (stopped) return;
          gameVol = clamp01(vol);
          loopGain.gain.setTargetAtTime((baseLevel + lastIntensity * 0.11) * gameVol, ctx.currentTime, 0.06);
        },
        stop: (fadeMs = 180) => {
          if (stopped) return;
          stopped = true;
          try {
            const t = ctx.currentTime;
            loopGain.gain.cancelScheduledValues(t);
            loopGain.gain.setTargetAtTime(0.0001, t, Math.max(0.02, fadeMs / 4000));
            setTimeout(() => {
              try {
                noise.stop();
                osc.stop();
                noise.disconnect();
                osc.disconnect();
                filter.disconnect();
                oscFilt.disconnect();
                oscGain.disconnect();
                loopGain.disconnect();
              } catch {
                /* ignore */
              }
            }, fadeMs + 60);
          } catch {
            // ignore
          }
        },
      });
      return;
    }

    if (id === 'rouletteBall' || id === 'wheelSpin' || id === 'reelSpin') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(id === 'rouletteBall' ? 1400 : id === 'wheelSpin' ? 520 : 420, now);
      filter.Q.setValueAtTime(id === 'rouletteBall' ? 3.5 : 2.0, now);

      const loopGain = ctx.createGain();
      loopGain.gain.setValueAtTime(0.001, now);
      loopGain.gain.linearRampToValueAtTime(0.08, now + 0.15);

      noise.connect(filter);
      filter.connect(loopGain);
      loopGain.connect(this.sfxGain);
      noise.start(now);

      this.loops.set(id, {
        setIntensity: (val: number) => {
          const k = clamp01(val);
          filter.frequency.setTargetAtTime(
            (id === 'rouletteBall' ? 750 : 280) + k * (id === 'rouletteBall' ? 1100 : 440),
            ctx.currentTime,
            0.06
          );
          loopGain.gain.setTargetAtTime(0.025 + k * 0.085, ctx.currentTime, 0.06);
        },
        stop: (fadeMs = 150) => {
          try {
            loopGain.gain.setTargetAtTime(0.0001, ctx.currentTime, Math.max(0.02, fadeMs / 4000));
            setTimeout(() => {
              try { noise.stop(); loopGain.disconnect(); } catch { /* ignore */ }
            }, fadeMs + 60);
          } catch {
            // ignore
          }
        },
      });
    }
  }

  public updateLoopIntensity(id: CasinoLoopType, intensity: number) {
    this.loops.get(id)?.setIntensity?.(intensity);
  }

  public stopLoop(id: CasinoLoopType, fadeMs = 160) {
    const handle = this.loops.get(id);
    if (!handle) return;
    this.loops.delete(id);
    handle.stop(fadeMs);
  }

  public stopAllLoops() {
    for (const [id, handle] of this.loops.entries()) {
      handle.stop(120);
      this.loops.delete(id);
    }
  }

  public stopAll() {
    this.stopAllLoops();
    this.stopMusic(220);
  }

  public dispose() {
    this.stopAll();
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.sfxGain = null;
      this.notifGain = null;
      this.compressor = null;
      this.noiseBuffer = null;
      ctx.close().catch(() => {});
    }
  }

  // ==================== LOW-LEVEL SYNTHESIS HELPERS ====================

  private tone(
    bus: GainNode,
    freq: number,
    durMs: number,
    type: OscillatorType = 'sine',
    peak = 0.14,
    delayMs = 0,
    endFreq?: number
  ) {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const start = ctx.currentTime + delayMs / 1000;
      const dur = Math.max(0.015, durMs / 1000);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(30, freq), start);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), start + dur);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + Math.min(0.012, dur * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    } catch {
      // ignore
    }
  }

  private noiseBurst(
    bus: GainNode,
    durMs: number,
    filterFreq: number,
    peak = 0.14,
    delayMs = 0,
    q = 2.0
  ) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    try {
      const start = ctx.currentTime + delayMs / 1000;
      const dur = Math.max(0.02, durMs / 1000);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(filterFreq, start);
      filt.Q.setValueAtTime(q, start);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(peak, start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(bus);
      src.start(start, Math.random() * 0.9, dur + 0.02);
    } catch {
      // ignore
    }
  }

  // ==================== PUBLIC EFFECTS API ====================

  public playEffect(name: CasinoSoundEffect, opts?: { pitch?: number; intensity?: number }) {
    if (!this.prefs.masterEnabled || this.prefs.muted || !this.unlocked) return;
    const isNotif = name === 'notification';
    if (isNotif && !this.prefs.notificationsEnabled) return;
    if (!isNotif && !this.prefs.sfxEnabled) return;

    // Rate-limit identical rapid triggers (prevents harsh stacking)
    const nowMs = Date.now();
    const minGap = name === 'wheelTick' || name === 'reelSpin' || name === 'plinkoPeg' ? 32 : 55;
    if (nowMs - (this.lastEffectAt.get(name) ?? 0) < minGap) return;
    this.lastEffectAt.set(name, nowMs);

    const ctx = this.ensureGraph(true);
    if (!ctx) return;
    const bus = isNotif ? this.notifGain : this.sfxGain;
    if (!bus) return;
    const p = opts?.pitch ?? 1;

    switch (name) {
      case 'click':
        this.tone(bus, 740 * p, 38, 'triangle', 0.09, 0, 520 * p);
        break;
      case 'chip':
        this.noiseBurst(bus, 28, 3200, 0.14, 0, 4);
        this.tone(bus, 1480 * p, 42, 'sine', 0.11, 0, 1120 * p);
        break;
      case 'betConfirm':
        this.tone(bus, 523.25, 70, 'triangle', 0.12, 0);
        this.tone(bus, 783.99, 110, 'sine', 0.13, 55);
        break;
      case 'countdown':
        this.tone(bus, 660 * p, 95, 'sine', 0.11, 0, 620 * p);
        break;
      case 'takeoff':
        this.noiseBurst(bus, 380, 520, 0.2, 0, 1.1);
        this.tone(bus, 110, 420, 'triangle', 0.14, 0, 310);
        break;
      case 'jetLaunch':
        this.noiseBurst(bus, 520, 420, 0.26, 0, 0.9);
        this.tone(bus, 82, 480, 'sawtooth', 0.12, 0, 260);
        break;
      case 'jetCue':
        this.tone(bus, 440 * p, 120, 'sine', 0.1, 0, 587 * p);
        break;
      case 'cashout':
        this.tone(bus, 587.33, 90, 'sine', 0.15, 0);
        this.tone(bus, 880.0, 115, 'triangle', 0.16, 75);
        this.tone(bus, 1174.66, 210, 'sine', 0.17, 155);
        break;
      case 'crash':
        this.noiseBurst(bus, 460, 210, 0.34, 0, 0.7);
        this.tone(bus, 130, 360, 'triangle', 0.22, 0, 38);
        break;
      case 'reelSpin':
        this.noiseBurst(bus, 40, 880, 0.08, 0, 2.5);
        break;
      case 'reelStop':
        this.noiseBurst(bus, 48, 340, 0.15, 0, 1.8);
        this.tone(bus, 165 * p, 85, 'triangle', 0.15, 0, 92);
        break;
      case 'cascade':
        this.tone(bus, 480 * p, 90, 'sine', 0.12, 0, 720 * p);
        break;
      case 'fruitMatch':
        this.tone(bus, 523.25 * p, 85, 'triangle', 0.13, 0);
        this.tone(bus, 659.25 * p, 110, 'sine', 0.14, 65);
        break;
      case 'multUp':
        this.tone(bus, 587.33 * p, 90, 'sine', 0.14, 0, 880 * p);
        break;
      case 'freeSpins':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) =>
          this.tone(bus, f, 200, 'triangle', 0.14, idx * 80)
        );
        break;
      case 'safariAmbiance':
        this.noiseBurst(bus, 280, 620, 0.08, 0, 1.2);
        this.tone(bus, 196, 210, 'triangle', 0.09, 0, 146);
        break;
      case 'wildHit':
        this.tone(bus, 392, 160, 'triangle', 0.16, 0, 784);
        this.tone(bus, 587.33, 210, 'sine', 0.15, 90);
        break;
      case 'bonus':
        [392, 493.88, 587.33, 783.99].forEach((f, idx) =>
          this.tone(bus, f, 180, 'triangle', 0.14, idx * 75)
        );
        break;
      case 'jackpot':
        [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5, 1318.5].forEach((f, idx) =>
          this.tone(bus, f, 230, idx % 2 === 0 ? 'triangle' : 'sine', 0.16, idx * 95)
        );
        break;
      case 'ballRoll':
        this.noiseBurst(bus, 90, 1800, 0.07, 0, 4.0);
        break;
      case 'ballLand':
        this.noiseBurst(bus, 50, 2100, 0.16, 0, 3.2);
        this.tone(bus, 420, 70, 'triangle', 0.12, 0, 190);
        break;
      case 'cardShuffle':
        for (let i = 0; i < 4; i++) {
          this.noiseBurst(bus, 45, 2100 + i * 240, 0.11, i * 48, 2.2);
        }
        break;
      case 'cardDeal':
        this.noiseBurst(bus, 60, 2400, 0.13, 0, 2.0);
        this.tone(bus, 380 * p, 45, 'sine', 0.06, 0, 220);
        break;
      case 'hit':
        this.noiseBurst(bus, 45, 1900, 0.12, 0, 2.2);
        this.tone(bus, 510, 60, 'triangle', 0.1, 0, 620);
        break;
      case 'stand':
        this.tone(bus, 320, 90, 'sine', 0.12, 0, 280);
        break;
      case 'blackjack':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) =>
          this.tone(bus, f, 240, 'triangle', 0.16, idx * 80)
        );
        break;
      case 'push':
        this.tone(bus, 392, 130, 'sine', 0.11, 0);
        this.tone(bus, 392, 160, 'sine', 0.11, 140);
        break;
      case 'wheelTick':
        this.tone(bus, 880 * p, 24, 'triangle', 0.09, 0, 420);
        break;
      case 'wheelSlow':
        this.tone(bus, 620 * p, 46, 'triangle', 0.11, 0, 310);
        break;
      case 'plinkoPeg':
        this.tone(bus, (760 + Math.random() * 240) * p, 35, 'sine', 0.09, 0, 520);
        break;
      case 'mineClick':
        this.tone(bus, 440, 42, 'triangle', 0.09, 0, 280);
        break;
      case 'diamondReveal':
        this.tone(bus, 783.99 * p, 95, 'sine', 0.13, 0);
        this.tone(bus, 1174.66 * p, 165, 'triangle', 0.14, 55);
        break;
      case 'mineBoom':
        this.noiseBurst(bus, 420, 180, 0.34, 0, 0.7);
        this.tone(bus, 120, 340, 'triangle', 0.22, 0, 36);
        break;
      case 'diceRoll':
        for (let i = 0; i < 4; i++) {
          this.noiseBurst(bus, 36, 1700 + i * 190, 0.11, i * 65, 3.0);
        }
        break;
      case 'kenoPop':
        this.tone(bus, 660 * p, 58, 'sine', 0.11, 0, 920 * p);
        break;
      case 'win': {
        const big = (opts?.intensity ?? 0.5) >= 0.8;
        const notes = big
          ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
          : [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, idx) =>
          this.tone(bus, f * p, big ? 210 : 165, 'triangle', big ? 0.16 : 0.14, idx * (big ? 70 : 75))
        );
        break;
      }
      case 'loss':
        this.tone(bus, 210, 180, 'sine', 0.12, 0, 95);
        break;
      case 'goalHorn':
        this.tone(bus, 293.66, 240, 'triangle', 0.14, 0);
        this.tone(bus, 369.99, 320, 'triangle', 0.14, 150);
        break;
      case 'notification':
        this.tone(bus, 880, 90, 'sine', 0.11, 0);
        this.tone(bus, 1174.66, 130, 'sine', 0.11, 75);
        break;
    }
  }

  // Backward-compatible method wrappers for existing components
  playChipClick() { this.playEffect('chip'); }
  playCardDeal() { this.playEffect('cardDeal'); }
  playReelSpinTick() { this.playEffect('reelSpin'); }
  playReelStop() { this.playEffect('reelStop'); }
  playWheelSpinTick() { this.playEffect('wheelTick'); }
  playTakeoff() { this.playEffect('takeoff'); }
  playCashoutChime() { this.playEffect('cashout'); }
  playWinFanfare() { this.playEffect('win'); }
  playCrashBoom() { this.playEffect('crash'); }
  playLossThud() { this.playEffect('loss'); }
  playGoalHorn() { this.playEffect('goalHorn'); }
}

export const CasinoAudioManager = new CasinoAudioManagerImpl();
export const CasinoSoundEngine = CasinoAudioManager;
