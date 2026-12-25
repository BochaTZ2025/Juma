import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldCheck, X, XCircle } from 'lucide-react';
import { readServerToken } from '../data/storage';
import type { CasinoFairSeeds } from '../domain/types';

interface CasinoFairnessModalProps {
  open: boolean;
  onClose: () => void;
  defaultGameId?: string;
  initialVerify?: {
    gameId?: string;
    serverSeed?: string;
    serverSeedHash?: string;
    clientSeed?: string;
    nonce?: number;
  } | null;
}

const GAME_OPTIONS = [
  { id: 'cg-aviator', label: 'Aviator' },
  { id: 'cg-jetx', label: 'JetX' },
  { id: 'cg-mines', label: 'Mines 5×5' },
  { id: 'cg-plinko', label: 'Plinko' },
  { id: 'cg-baccarat', label: 'Baccarat' },
  { id: 'cg-sicbo', label: 'Sic Bo' },
  { id: 'cg-keno', label: 'Keno' },
  { id: 'cg-poker', label: 'Video Poker' },
  { id: 'cg-roulette', label: 'Royal Roulette' },
  { id: 'cg-wheel', label: 'Lucky Wheel' },
  { id: 'cg-golden7', label: 'Golden 777' },
  { id: 'cg-fruits', label: 'Fruit Fiesta' },
  { id: 'cg-lion', label: 'Safari Lion' },
  { id: 'cg-blackjack', label: 'VIP Blackjack' },
];

export const CasinoFairnessModal: React.FC<CasinoFairnessModalProps> = ({
  open,
  onClose,
  defaultGameId = 'cg-mines',
  initialVerify,
}) => {
  const [tab, setTab] = useState<'seeds' | 'verify'>(initialVerify ? 'verify' : 'seeds');
  const [seeds, setSeeds] = useState<CasinoFairSeeds | null>(null);
  const [clientInput, setClientInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [vGame, setVGame] = useState(initialVerify?.gameId || defaultGameId);
  const [vServerSeed, setVServerSeed] = useState(initialVerify?.serverSeed || '');
  const [vServerHash, setVServerHash] = useState(initialVerify?.serverSeedHash || '');
  const [vClientSeed, setVClientSeed] = useState(initialVerify?.clientSeed || '');
  const [vNonce, setVNonce] = useState(String(initialVerify?.nonce ?? 1));
  const [verifyOut, setVerifyOut] = useState<{
    computedHash: string;
    hashMatches: boolean;
    result: unknown;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialVerify) {
      setTab('verify');
      setVGame(initialVerify.gameId || defaultGameId);
      setVServerSeed(initialVerify.serverSeed || '');
      setVServerHash(initialVerify.serverSeedHash || '');
      setVClientSeed(initialVerify.clientSeed || '');
      setVNonce(String(initialVerify.nonce ?? 1));
      setVerifyOut(null);
    }
    const token = readServerToken();
    if (!token) return;
    fetch('/api/casino/seeds', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.seeds) {
          setSeeds(d.seeds as CasinoFairSeeds);
          setClientInput((d.seeds as CasinoFairSeeds).clientSeed);
        }
      })
      .catch(() => undefined);
  }, [open, initialVerify, defaultGameId]);

  if (!open) return null;

  const rotateSeed = async () => {
    const token = readServerToken();
    if (!token) {
      setError('Sign in to manage your client seed.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const resp = await fetch('/api/casino/seeds/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ clientSeed: clientInput.trim() || undefined }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Could not rotate seed');
      setSeeds(data.seeds as CasinoFairSeeds);
      setClientInput((data.seeds as CasinoFairSeeds).clientSeed);
      if (data.seeds?.previousServerSeed) {
        setVServerSeed(data.seeds.previousServerSeed);
        setVServerHash(data.seeds.previousServerSeedHash || '');
        setVClientSeed(data.seeds.previousClientSeed || '');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Seed rotation failed');
    } finally {
      setBusy(false);
    }
  };

  const runVerify = async () => {
    setBusy(true);
    setError('');
    setVerifyOut(null);
    try {
      const resp = await fetch('/api/casino/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId: vGame,
          serverSeed: vServerSeed.trim(),
          serverSeedHash: vServerHash.trim() || undefined,
          clientSeed: vClientSeed.trim(),
          nonce: Number(vNonce || 0),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Verification failed');
      setVerifyOut({
        computedHash: data.computedHash,
        hashMatches: Boolean(data.hashMatches),
        result: data.result,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verification error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--wp-border)] bg-[#0D1612] text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--wp-border)] px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#00D982]" />
            <div>
              <h2 className="text-sm font-black">Provably Fair Verification</h2>
              <p className="text-[11px] text-[#9BAAA1]">In-house HMAC-SHA256 RNG · Not an external audited provider</p>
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

        <div className="flex gap-2 border-b border-[var(--wp-border)] px-4 pt-3">
          <button
            type="button"
            onClick={() => setTab('seeds')}
            className={`rounded-t-lg px-3 py-2 text-xs font-extrabold ${
              tab === 'seeds' ? 'border-b-2 border-[#00D982] text-[#20F59A]' : 'text-[#9BAAA1]'
            }`}
          >
            Active Seeds
          </button>
          <button
            type="button"
            onClick={() => setTab('verify')}
            className={`rounded-t-lg px-3 py-2 text-xs font-extrabold ${
              tab === 'verify' ? 'border-b-2 border-[#00D982] text-[#20F59A]' : 'text-[#9BAAA1]'
            }`}
          >
            Verify Outcome
          </button>
        </div>

        <div className="max-h-[70vh] space-y-3 overflow-y-auto p-4 text-xs">
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 font-semibold text-red-200">
              {error}
            </div>
          )}

          {tab === 'seeds' ? (
            <>
              <div className="space-y-1">
                <label className="font-bold text-[#9BAAA1]">Active Server Seed Hash (SHA-256)</label>
                <div className="break-all rounded-lg border border-white/10 bg-[#080D0B] p-2 font-mono text-[11px] text-[#20F59A]">
                  {seeds?.serverSeedHash || 'Sign in to view your active seed hash'}
                </div>
              </div>
              <div className="space-y-1">
                <label className="font-bold text-[#9BAAA1]">Your Client Seed</label>
                <input
                  value={clientInput}
                  onChange={(e) => setClientInput(e.target.value)}
                  className="wp-input w-full rounded-lg px-3 py-2 font-mono text-xs"
                  placeholder="Enter custom client seed"
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-white/10 bg-[#101914] px-3 py-2">
                <span className="text-[#9BAAA1]">Current Nonce</span>
                <span className="font-black tabular-nums text-white">{seeds?.nonce ?? 0}</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={rotateSeed}
                className="wp-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                Rotate Server Seed &amp; Update Client Seed
              </button>
              {seeds?.previousServerSeed && (
                <div className="space-y-1 rounded-xl border border-[#00D982]/30 bg-[#00D982]/5 p-3">
                  <div className="font-black text-[#20F59A]">Last Revealed Server Seed</div>
                  <div className="break-all font-mono text-[10px] text-white/90">{seeds.previousServerSeed}</div>
                  <button
                    type="button"
                    onClick={() => setTab('verify')}
                    className="mt-1 text-[11px] font-bold text-[#00D982] underline"
                  >
                    Verify previous rounds →
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="font-bold text-[#9BAAA1]">Game</label>
                  <select
                    value={vGame}
                    onChange={(e) => setVGame(e.target.value)}
                    className="wp-input w-full rounded-lg px-2.5 py-2 text-xs"
                  >
                    {GAME_OPTIONS.map((g) => (
                      <option key={g.id} value={g.id}>{g.label}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-[#9BAAA1]">Nonce</label>
                  <input
                    type="number"
                    value={vNonce}
                    onChange={(e) => setVNonce(e.target.value)}
                    className="wp-input w-full rounded-lg px-2.5 py-2 font-mono text-xs"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="font-bold text-[#9BAAA1]">Revealed Server Seed</label>
                <input
                  value={vServerSeed}
                  onChange={(e) => setVServerSeed(e.target.value)}
                  className="wp-input w-full rounded-lg px-3 py-2 font-mono text-xs"
                  placeholder="Paste revealed hex seed"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold text-[#9BAAA1]">Expected Hash (optional)</label>
                <input
                  value={vServerHash}
                  onChange={(e) => setVServerHash(e.target.value)}
                  className="wp-input w-full rounded-lg px-3 py-2 font-mono text-xs"
                  placeholder="SHA-256 hash shown before round"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold text-[#9BAAA1]">Client Seed</label>
                <input
                  value={vClientSeed}
                  onChange={(e) => setVClientSeed(e.target.value)}
                  className="wp-input w-full rounded-lg px-3 py-2 font-mono text-xs"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={runVerify}
                className="wp-btn-primary w-full rounded-xl py-2.5 text-xs disabled:opacity-50"
              >
                {busy ? 'Verifying…' : 'Verify HMAC-SHA256 Result'}
              </button>
              {verifyOut && (
                <div className="space-y-2 rounded-xl border border-white/10 bg-[#080D0B] p-3">
                  <div className="flex items-center gap-1.5 font-black">
                    {verifyOut.hashMatches ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-[#00D982]" />
                        <span className="text-[#20F59A]">SHA-256 hash matches!</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4 text-red-400" />
                        <span className="text-red-300">Hash mismatch — check inputs</span>
                      </>
                    )}
                  </div>
                  <div className="break-all font-mono text-[10px] text-[#9BAAA1]">
                    Hash: {verifyOut.computedHash}
                  </div>
                  <pre className="max-h-36 overflow-auto rounded-lg bg-[#101914] p-2 font-mono text-[10px] text-white/90">
                    {JSON.stringify(verifyOut.result, null, 2)}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
