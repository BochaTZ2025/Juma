import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CasinoAudioManager, DEFAULT_AUDIO_PREFS } from '../../audio/casinoSoundEngine';

describe('CasinoAudioManager controls and safety', () => {
  it('clamps master, music, effects, aviator, and jetx volumes to [0, 1]', () => {
    CasinoAudioManager.setMasterVolume(1.8);
    expect(CasinoAudioManager.getPrefs().masterVolume).toBe(1);
    CasinoAudioManager.setMasterVolume(-0.4);
    expect(CasinoAudioManager.getPrefs().masterVolume).toBe(0);

    CasinoAudioManager.setMusicVolume(2.5);
    expect(CasinoAudioManager.getPrefs().musicVolume).toBe(1);
    CasinoAudioManager.setEffectsVolume(-1);
    expect(CasinoAudioManager.getPrefs().sfxVolume).toBe(0);

    CasinoAudioManager.setAviatorVolume(0.65);
    CasinoAudioManager.setJetxVolume(0.45);
    expect(CasinoAudioManager.getPrefs().aviatorVolume).toBeCloseTo(0.65);
    expect(CasinoAudioManager.getPrefs().jetxVolume).toBeCloseTo(0.45);

    // Restore sensible defaults
    CasinoAudioManager.setMasterVolume(DEFAULT_AUDIO_PREFS.masterVolume);
    CasinoAudioManager.setMusicVolume(DEFAULT_AUDIO_PREFS.musicVolume);
    CasinoAudioManager.setEffectsVolume(DEFAULT_AUDIO_PREFS.sfxVolume);
    CasinoAudioManager.setAviatorVolume(DEFAULT_AUDIO_PREFS.aviatorVolume);
    CasinoAudioManager.setJetxVolume(DEFAULT_AUDIO_PREFS.jetxVolume);
  });

  it('toggles mute/unmute and notifies subscribers without leaks', () => {
    const snapshots: boolean[] = [];
    const unsub = CasinoAudioManager.subscribe((prefs) => snapshots.push(prefs.muted));

    CasinoAudioManager.muteAll();
    expect(CasinoAudioManager.getPrefs().muted).toBe(true);
    CasinoAudioManager.unmuteAll();
    expect(CasinoAudioManager.getPrefs().muted).toBe(false);

    unsub();
    const countAfterUnsub = snapshots.length;
    CasinoAudioManager.muteAll();
    CasinoAudioManager.unmuteAll();
    expect(snapshots.length).toBe(countAfterUnsub);
    expect(() => CasinoAudioManager.dispose()).not.toThrow();
  });
});

describe('HTML5 iframe audio bridge parity', () => {
  it('handles both winpari-bridge.js field names and origin checks inside CrashGameFrame', () => {
    const bridge = fs.readFileSync(path.resolve(process.cwd(), 'public/assets/winpari-bridge.js'), 'utf8');
    const frame = fs.readFileSync(path.resolve(process.cwd(), 'src/components/CrashGameFrame.tsx'), 'utf8');

    expect(bridge).toContain("type: 'winpari-audio-effect', effect: effect");
    expect(bridge).toContain("type: 'winpari-audio-loop', action: 'intensity', loopId: loopId, intensity: intensity");
    expect(bridge).toContain("action: 'stopAll'");

    expect(frame).toContain('ev.origin !== window.location.origin');
    expect(frame).toContain('typeof d.effect === \'string\'');
    expect(frame).toContain('typeof d.loopId === \'string\'');
    expect(frame).toContain("d.action === 'stopAll'");
  });
});

describe('Aviator, JetX, and Casino Lobby integrity', () => {
  it('contains zero hardcoded fake multiplier chips and supports reconnection + heartbeat', () => {
    const aviator = fs.readFileSync(path.resolve(process.cwd(), 'src/screens/AviatorScreen.tsx'), 'utf8');
    expect(aviator).not.toContain('2.45, 1.32, 6.84');
    expect(aviator).toContain('useState<number[]>([])');
    expect(aviator).toContain("type: 'ping'");
    expect(aviator).toContain('p.myActiveBets');
    expect(aviator).toContain('export const JetXScreen');
    expect(aviator).toContain('Auto-Bet Next Round');
    expect(aviator).toContain('Auto Cashout');
  });

  it('provides all requested lobby categories, skeletons, empty state, and round receipts', () => {
    const lobby = fs.readFileSync(path.resolve(process.cwd(), 'src/screens/CasinoAndPromotionsScreens.tsx'), 'utf8');
    const history = fs.readFileSync(path.resolve(process.cwd(), 'src/screens/casino/CasinoHistoryAndFeed.tsx'), 'utf8');

    for (const label of ['All', 'Popular', 'Crash', 'Slots', 'Live Casino', 'Roulette', 'Blackjack', 'Table Games', 'Recent']) {
      expect(lobby).toContain(`label: '${label}'`);
    }
    expect(lobby).toContain('Favourites');
    expect(lobby).toContain('wp-skeleton');
    expect(lobby).toContain('Clear filters');
    expect(lobby).toContain('<JetXScreen />');
    expect(history).toContain('Casino Round Receipt');
    expect(history).toContain('Verify Seed');
  });

  it('keeps card dealing animation and prefers-reduced-motion protection in styles', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('.wp-card-deal');
    expect(css).toContain('.wp-skeleton');
    expect(css).toContain('prefers-reduced-motion');
  });
});
