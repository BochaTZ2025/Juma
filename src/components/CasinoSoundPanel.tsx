import React, { useEffect, useState } from 'react';
import { Bell, Music, Sliders, Volume2, VolumeX, X } from 'lucide-react';
import { CasinoAudioManager, type CasinoAudioPrefs } from '../audio/casinoSoundEngine';

interface CasinoSoundPanelProps {
  compact?: boolean;
  label?: string;
}

export const CasinoSoundPanel: React.FC<CasinoSoundPanelProps> = ({
  compact = false,
  label = 'Sound',
}) => {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<CasinoAudioPrefs>(() => CasinoAudioManager.getPrefs());

  useEffect(() => {
    return CasinoAudioManager.subscribe(setPrefs);
  }, []);

  const isOn = prefs.masterEnabled && !prefs.muted;

  return (
    <>
      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            CasinoAudioManager.unlock();
            const nowOn = CasinoAudioManager.toggleMute();
            if (nowOn) CasinoAudioManager.playEffect('click');
          }}
          aria-label={isOn ? 'Mute casino sound' : 'Unmute casino sound'}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition ${
            isOn
              ? 'border-[#00D982]/40 bg-[#00D982]/12 text-[#20F59A] hover:bg-[#00D982]/20'
              : 'border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
          }`}
        >
          {isOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          {!compact && <span>{isOn ? 'ON' : 'Muted'}</span>}
        </button>

        <button
          type="button"
          onClick={() => {
            CasinoAudioManager.unlock();
            setOpen(true);
          }}
          aria-label="Open sound settings"
          className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-2.5 text-xs font-bold text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]"
          title={`${label} Settings`}
        >
          <Sliders className="h-3.5 w-3.5 text-[var(--wp-primary)]" />
          {!compact && <span>{label}</span>}
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Casino Sound Settings"
          onClick={() => setOpen(false)}
        >
          <div
            className="wp-card wp-modal-enter w-full max-w-sm space-y-4 rounded-2xl p-5 text-[var(--wp-text)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--wp-border)] pb-3">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-[var(--wp-primary)]" />
                <h3 className="text-sm font-black">Casino Sound Settings</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                aria-label="Close sound settings"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Quick Mute / Master Toggle */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  CasinoAudioManager.unlock();
                  CasinoAudioManager.setMasterEnabled(!prefs.masterEnabled);
                  if (!prefs.masterEnabled) CasinoAudioManager.playEffect('betConfirm');
                }}
                className={`h-10 rounded-xl border text-xs font-black transition ${
                  prefs.masterEnabled
                    ? 'border-[#00D982]/45 bg-[#00D982]/15 text-[#20F59A]'
                    : 'border-[var(--wp-border)] bg-[var(--wp-surface-2)] text-[var(--wp-muted)]'
                }`}
              >
                Master: {prefs.masterEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (prefs.muted) {
                    CasinoAudioManager.unmuteAll();
                    CasinoAudioManager.playEffect('click');
                  } else {
                    CasinoAudioManager.muteAll();
                  }
                }}
                className={`h-10 rounded-xl border text-xs font-black transition ${
                  prefs.muted
                    ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                    : 'border-[var(--wp-border)] bg-[var(--wp-surface-2)] text-[var(--wp-text)]'
                }`}
              >
                {prefs.muted ? 'Unmute All' : 'Mute All'}
              </button>
            </div>

            {/* Channel Toggles */}
            <div className="space-y-2 text-xs">
              <ToggleRow
                icon={<Music className="h-3.5 w-3.5 text-[#20F59A]" />}
                label="Background Music"
                checked={prefs.musicEnabled}
                onChange={(v) => {
                  CasinoAudioManager.unlock();
                  CasinoAudioManager.setMusicEnabled(v);
                }}
              />
              <ToggleRow
                icon={<Volume2 className="h-3.5 w-3.5 text-[#20F59A]" />}
                label="Game Sound Effects"
                checked={prefs.sfxEnabled}
                onChange={(v) => {
                  CasinoAudioManager.unlock();
                  CasinoAudioManager.setEffectsEnabled(v);
                  if (v) CasinoAudioManager.playEffect('chip');
                }}
              />
              <ToggleRow
                icon={<Bell className="h-3.5 w-3.5 text-[#20F59A]" />}
                label="Notification Sounds"
                checked={prefs.notificationsEnabled}
                onChange={(v) => {
                  CasinoAudioManager.unlock();
                  CasinoAudioManager.setNotificationsEnabled(v);
                  if (v) CasinoAudioManager.playEffect('notification');
                }}
              />
            </div>

            {/* Volume Sliders */}
            <div className="space-y-3 border-t border-[var(--wp-border)] pt-3 text-xs">
              <SliderRow
                label="Master Volume"
                value={prefs.masterVolume}
                onChange={(v) => CasinoAudioManager.setMasterVolume(v)}
              />
              <SliderRow
                label="Music Volume"
                value={prefs.musicVolume}
                onChange={(v) => CasinoAudioManager.setMusicVolume(v)}
              />
              <SliderRow
                label="Effects Volume"
                value={prefs.sfxVolume}
                onChange={(v) => CasinoAudioManager.setEffectsVolume(v)}
              />
            </div>

            {/* Individual Crash Game Settings (Aviator & JetX) */}
            <div className="space-y-2.5 border-t border-[var(--wp-border)] pt-3 text-xs">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
                Aviator &amp; JetX Sound Settings
              </div>
              <ToggleRow
                icon={<Volume2 className="h-3.5 w-3.5 text-[#20F59A]" />}
                label="Aviator Engine & SFX"
                checked={prefs.aviatorEnabled}
                onChange={(v) => {
                  CasinoAudioManager.unlock();
                  CasinoAudioManager.setAviatorEnabled(v);
                }}
              />
              {prefs.aviatorEnabled && (
                <SliderRow
                  label="Aviator Volume"
                  value={prefs.aviatorVolume}
                  onChange={(v) => CasinoAudioManager.setAviatorVolume(v)}
                />
              )}
              <ToggleRow
                icon={<Volume2 className="h-3.5 w-3.5 text-sky-400" />}
                label="JetX Rocket & SFX"
                checked={prefs.jetxEnabled}
                onChange={(v) => {
                  CasinoAudioManager.unlock();
                  CasinoAudioManager.setJetxEnabled(v);
                }}
              />
              {prefs.jetxEnabled && (
                <SliderRow
                  label="JetX Volume"
                  value={prefs.jetxVolume}
                  onChange={(v) => CasinoAudioManager.setJetxVolume(v)}
                />
              )}
            </div>

            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    CasinoAudioManager.unlock();
                    CasinoAudioManager.playEffect('chip');
                  }}
                  className="wp-btn-secondary h-9 rounded-xl text-[11px]"
                >
                  Chip
                </button>
                <button
                  type="button"
                  onClick={() => {
                    CasinoAudioManager.unlock();
                    CasinoAudioManager.playEffect('cashout');
                  }}
                  className="wp-btn-secondary h-9 rounded-xl text-[11px]"
                >
                  Cashout
                </button>
                <button
                  type="button"
                  onClick={() => {
                    CasinoAudioManager.unlock();
                    CasinoAudioManager.playEffect('win', { intensity: 0.9 });
                  }}
                  className="wp-btn-secondary h-9 rounded-xl text-[11px]"
                >
                  Win
                </button>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="wp-btn-primary h-10 w-full rounded-xl text-xs"
              >
                Done
              </button>
            </div>
            <p className="text-center text-[10px] text-[var(--wp-muted)]">
              Preferences are saved automatically across games &amp; sessions.
            </p>
          </div>
        </div>
      )}
    </>
  );
};

const ToggleRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}> = ({ icon, label, checked, onChange }) => (
  <div className="flex items-center justify-between rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/70 px-3 py-2">
    <span className="flex items-center gap-2 font-bold">
      {icon}
      {label}
    </span>
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`h-6 w-11 rounded-full p-0.5 transition ${
        checked ? 'bg-[#00D982]' : 'bg-white/15'
      }`}
    >
      <span
        className={`block h-5 w-5 rounded-full bg-[#04120B] transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0 bg-white'
        }`}
      />
    </button>
  </div>
);

const SliderRow: React.FC<{
  label: string;
  value: number;
  onChange: (val: number) => void;
}> = ({ label, value, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between">
      <span className="font-semibold text-[var(--wp-muted)]">{label}</span>
      <span className="wp-tabular font-black text-[var(--wp-text)]">{Math.round(value * 100)}%</span>
    </div>
    <input
      type="range"
      aria-label={label}
      min={0}
      max={100}
      value={Math.round(value * 100)}
      onChange={(e) => onChange(Number(e.target.value) / 100)}
      className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-white/10 accent-[#00D982]"
    />
  </div>
);
