import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  ImagePlus,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { readServerToken } from '../data/storage';
import { CurrencyConverter, MoneyFormatter, TimeFormatter } from '../domain/businessLogic';
import type { TronDepositConfig, TronDepositSubmission } from '../domain/types';
import { useApp } from '../state/AppContext';
import { safeReadJson } from '../utils/safeFetch';

export const TronMark: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <path
      d="M4.2 5.4L27.4 9.7L15.7 28.1L4.2 5.4Z"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinejoin="round"
      fill="currentColor"
      fillOpacity="0.14"
    />
    <path d="M4.2 5.4L17.9 13.3L27.4 9.7" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
    <path d="M17.9 13.3L15.7 28.1" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

export function isSafeImageDataUrl(val?: string | null): boolean {
  if (!val || typeof val !== 'string') return false;
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(val.trim());
}

export async function compressImageToDataUrl(file: File, maxDim = 1280, quality = 0.82): Promise<string> {
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
    throw new Error('Please choose a PNG, JPG, or WebP screenshot image.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image is too large. Please pick a file under 12 MB.');
  }
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = rawUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.fillStyle = '#0b0c0d';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const compressed = canvas.toDataURL('image/jpeg', quality);
  if (compressed.length > 2_400_000) {
    return canvas.toDataURL('image/jpeg', 0.65);
  }
  return compressed;
}

interface TronDepositPanelProps {
  activeCurrency: string;
  initialAmount: string;
  initialPromo: string;
  disabledByAdmin?: boolean;
  onSuccessRefresh?: () => void;
}

export const TronDepositPanel: React.FC<TronDepositPanelProps> = ({
  activeCurrency,
  initialAmount,
  initialPromo,
  disabledByAdmin = false,
  onSuccessRefresh,
}) => {
  const { session, platformConfig, lang, showToast, navigate } = useApp();
  const sw = lang === 'SW';

  const [config, setConfig] = useState<TronDepositConfig | null>(platformConfig.tronConfig ?? null);
  const [loadingConfig, setLoadingConfig] = useState(!platformConfig.tronConfig);
  const [autoQrUrl, setAutoQrUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const [asset, setAsset] = useState<'USDT-TRC20' | 'TRX'>('USDT-TRC20');
  const [amount, setAmount] = useState(initialAmount || '50');
  const [txHash, setTxHash] = useState('');
  const [promoCode, setPromoCode] = useState(initialPromo || '');
  const [note, setNote] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string>('');
  const [screenshotName, setScreenshotName] = useState<string>('');
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedReceipt, setSubmittedReceipt] = useState<TronDepositSubmission | null>(null);

  const [myDeposits, setMyDeposits] = useState<TronDepositSubmission[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialAmount && Number(initialAmount) > 0) {
      setAmount(initialAmount);
    }
  }, [initialAmount]);

  useEffect(() => {
    if (initialPromo) setPromoCode(initialPromo);
  }, [initialPromo]);

  const fetchConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/payments/tron/config');
      if (res.ok) {
        const data = await safeReadJson<{ config?: TronDepositConfig }>(res);
        if (data.config) setConfig(data.config);
      }
    } catch {
      // ignore offline
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  const fetchMyDeposits = useCallback(async () => {
    const token = readServerToken();
    if (!token) return;
    setLoadingHistory(true);
    try {
      const res = await fetch('/api/payments/tron/my-deposits', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await safeReadJson<{ deposits?: TronDepositSubmission[] }>(res);
        if (Array.isArray(data.deposits)) {
          setMyDeposits(data.deposits);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void fetchConfig();
    void fetchMyDeposits();
  }, [fetchConfig, fetchMyDeposits]);

  useEffect(() => {
    const addr = config?.walletAddress?.trim() || '';
    if (!addr || (config?.qrImageDataUrl && isSafeImageDataUrl(config.qrImageDataUrl))) {
      setAutoQrUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(addr, { width: 220, margin: 1, color: { dark: '#0b0c0d', light: '#ffffff' } })
      .then((url) => {
        if (active) setAutoQrUrl(url);
      })
      .catch(() => {
        if (active) setAutoQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [config?.walletAddress, config?.qrImageDataUrl]);

  const displayQr =
    config?.qrImageDataUrl && isSafeImageDataUrl(config.qrImageDataUrl) ? config.qrImageDataUrl : autoQrUrl;

  const parsedAmount = Number(amount) || 0;
  const usdEquivalent = useMemo(
    () => (parsedAmount > 0 ? CurrencyConverter.convert(parsedAmount, activeCurrency, 'USD') : 0),
    [parsedAmount, activeCurrency]
  );

  const handleCopyAddress = async () => {
    if (!config?.walletAddress) return;
    try {
      await navigator.clipboard.writeText(config.walletAddress);
      setCopied(true);
      showToast(sw ? 'Anwani ya TRON imenakiliwa' : 'TRON wallet address copied');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(sw ? 'Nakili anwani kwa mkono' : 'Please copy the address manually');
    }
  };

  const handlePickScreenshot = async (file: File | null | undefined) => {
    if (!file) return;
    setFormError(null);
    setCompressing(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setScreenshotDataUrl(dataUrl);
      setScreenshotName(file.name);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to process image.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!session) {
      navigate('auth?mode=login');
      return;
    }
    const token = readServerToken();
    if (!token) {
      setFormError(sw ? 'Tafadhali ingia tena kwenye akaunti yako.' : 'Please sign in again to submit your proof.');
      return;
    }
    if (!parsedAmount || parsedAmount <= 0) {
      setFormError(sw ? 'Weka kiasi sahihi ulicholipa.' : 'Enter the deposit amount you sent.');
      return;
    }
    if (config && usdEquivalent < config.minUsd) {
      setFormError(
        sw
          ? `Kiasi cha chini ni $${config.minUsd} USD`
          : `Minimum deposit is $${config.minUsd} USD equivalent.`
      );
      return;
    }
    if (config && usdEquivalent > config.maxUsd) {
      setFormError(
        sw
          ? `Kiasi cha juu ni $${config.maxUsd.toLocaleString()} USD`
          : `Maximum deposit is $${config.maxUsd.toLocaleString()} USD equivalent.`
      );
      return;
    }
    if (!screenshotDataUrl) {
      setFormError(
        sw
          ? 'Pakia picha (screenshot) ya uthibitisho wa malipo yako.'
          : 'Upload a payment screenshot so our team can verify and credit your account.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/payments/tron/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currency: activeCurrency,
          amount: parsedAmount,
          asset,
          txHash: txHash.trim(),
          note: note.trim(),
          promoCode: promoCode.trim(),
          screenshotDataUrl,
        }),
      });
      const data = await safeReadJson<{ deposit?: TronDepositSubmission; error?: string }>(res);
      if (!res.ok || !data.deposit) {
        throw new Error(data.error || 'Could not submit TRON deposit proof.');
      }
      setSubmittedReceipt(data.deposit);
      setMyDeposits((prev) => [data.deposit!, ...prev]);
      setTxHash('');
      setNote('');
      setScreenshotDataUrl('');
      setScreenshotName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      showToast(
        sw
          ? `Uthibitisho #${data.deposit.id} umetumwa! Admin atahakiki na kuweka salio.`
          : `Proof #${data.deposit.id} submitted! Admin will review and credit your balance.`
      );
      onSuccessRefresh?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingConfig) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]/50 py-10 text-xs text-[var(--wp-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading TRON deposit details…</span>
      </div>
    );
  }

  const tronReady = Boolean(config?.enabled && config.walletAddress?.trim() && !disabledByAdmin);

  return (
    <div className="space-y-5">
      {/* Wallet Address & QR Card */}
      <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]/60 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EF0027]/12 text-[#FF3B5C]">
              <TronMark className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-[var(--wp-text)]">
                {config?.networkLabel || 'TRON (TRC-20)'}
              </div>
              <div className="text-[11px] text-[var(--wp-muted)]">
                {config?.acceptedAssets || 'USDT (TRC-20) & TRX'} · Min ${config?.minUsd ?? 5} · Max $
                {(config?.maxUsd ?? 50000).toLocaleString()}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void fetchConfig();
              void fetchMyDeposits();
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </button>
        </div>

        {!tronReady ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <div className="font-bold">
                {sw ? 'Malipo ya TRON hayajasanidiwa bado' : 'TRON deposit address not configured yet'}
              </div>
              <p className="mt-0.5 text-[11px] opacity-90">
                {sw
                  ? 'Msimamizi anapaswa kuweka anwani ya TRON (TRC-20) kwenye Admin Console kabla ya kutuma malipo.'
                  : 'An administrator needs to save the official TRON (TRC-20) wallet address in the Admin Console before you can pay.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[auto_1fr] items-start">
            {displayQr ? (
              <div className="mx-auto sm:mx-0 flex flex-col items-center gap-1.5 rounded-xl bg-white p-2.5 shadow-sm">
                <img
                  src={displayQr}
                  alt="TRON deposit QR code"
                  className="h-28 w-28 object-contain"
                />
                <span className="text-[10px] font-bold text-neutral-700">Scan to Pay</span>
              </div>
            ) : null}

            <div className="min-w-0 space-y-3">
              <div>
                <div className="text-[11px] font-semibold text-[var(--wp-muted)]">
                  {sw ? 'Tuma malipo kwenye anwani hii:' : 'Send funds to this official TRON address'}
                </div>
                <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2.5">
                  <code className="min-w-0 flex-1 break-all font-mono text-xs font-semibold text-[var(--wp-text)]">
                    {config?.walletAddress}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyAddress()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--wp-primary)] px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:brightness-110"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {config?.instructions && (
                <p className="text-xs leading-relaxed text-[var(--wp-muted)]">{config.instructions}</p>
              )}

              <div className="flex items-start gap-2 text-[11px] text-amber-400">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {sw
                    ? 'Hakikisha unachagua mtandao wa TRON (TRC-20) pekee. Kutuma kupitia mtandao mwingine kunaweza kupoteza pesa.'
                    : 'Send strictly via the TRON (TRC-20) network. Funds sent on ERC-20 or BEP-20 may be lost.'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Proof Submission Form */}
      {tronReady && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--wp-border)] pb-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-[var(--wp-muted)]">
              {sw ? '2. Tuma Uthibitisho wa Malipo (Screenshot)' : '2. Submit Payment Proof'}
            </div>
            <span className="text-[11px] text-[var(--wp-muted)] tabular-nums">
              ≈ {MoneyFormatter.money(usdEquivalent, 'USD')}
            </span>
          </div>

          {submittedReceipt && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <div className="font-bold text-emerald-300">
                    Proof #{submittedReceipt.id} sent for review
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--wp-muted)] tabular-nums">
                    {MoneyFormatter.money(submittedReceipt.amount, submittedReceipt.currency)} ·{' '}
                    {submittedReceipt.asset} · Admin will inspect your screenshot and credit your wallet.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubmittedReceipt(null)}
                className="text-[var(--wp-muted)] hover:text-[var(--wp-text)]"
                aria-label="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {formError && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs font-medium text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--wp-muted)]">Asset Sent</label>
              <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] p-1">
                {(['USDT-TRC20', 'TRX'] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setAsset(item)}
                    className={`min-h-[36px] rounded-md text-xs font-bold transition ${
                      asset === item
                        ? 'bg-[var(--wp-primary)] text-white'
                        : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                    }`}
                  >
                    {item === 'USDT-TRC20' ? 'USDT (TRC-20)' : 'TRX'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tron-amount" className="text-xs font-semibold text-[var(--wp-muted)]">
                Amount ({activeCurrency})
              </label>
              <input
                id="tron-amount"
                type="number"
                min="0"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="50"
                className="h-11 w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-sm font-bold tabular-nums text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="tron-txhash" className="text-xs font-semibold text-[var(--wp-muted)]">
                Transaction Hash / TxID (Optional)
              </label>
              <input
                id="tron-txhash"
                type="text"
                value={txHash}
                onChange={(e) => setTxHash(e.target.value)}
                placeholder="Paste TRC-20 TxHash"
                className="h-10 w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 font-mono text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tron-promo" className="text-xs font-semibold text-[var(--wp-muted)]">
                Promo Code (Optional)
              </label>
              <input
                id="tron-promo"
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="e.g. KARIBU"
                className="h-10 w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs font-semibold uppercase text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
              />
            </div>
          </div>

          {/* Screenshot Upload */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--wp-muted)]">
              Payment Screenshot <span className="text-rose-400">*</span>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handlePickScreenshot(e.target.files?.[0])}
              className="hidden"
            />
            {!screenshotDataUrl ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={compressing}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--wp-border)] bg-[var(--wp-bg)]/50 px-4 py-6 text-center transition hover:border-[var(--wp-primary)] hover:bg-[var(--wp-bg)]"
              >
                {compressing ? (
                  <>
                    <Loader2 className="h-6 w-6 animate-spin text-[var(--wp-primary)]" />
                    <span className="text-xs font-semibold text-[var(--wp-muted)]">Preparing screenshot…</span>
                  </>
                ) : (
                  <>
                    <ImagePlus className="h-6 w-6 text-[var(--wp-primary)]" />
                    <span className="text-xs font-bold text-[var(--wp-text)]">
                      {sw ? 'Bonyeza kupakia picha ya malipo' : 'Tap to upload payment screenshot'}
                    </span>
                    <span className="text-[11px] text-[var(--wp-muted)]">
                      PNG, JPG, or WebP · Auto-compressed for fast upload
                    </span>
                  </>
                )}
              </button>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]/70 p-2.5">
                <button
                  type="button"
                  onClick={() => setPreviewImg(screenshotDataUrl)}
                  className="group relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[var(--wp-border)] bg-black"
                >
                  <img
                    src={screenshotDataUrl}
                    alt="Uploaded payment proof preview"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                    <Eye className="h-4 w-4 text-white" />
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-[var(--wp-text)]">
                    {screenshotName || 'payment-screenshot.jpg'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-emerald-400">Ready to submit for admin review</div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-[11px] font-semibold text-[var(--wp-muted)] underline hover:text-[var(--wp-text)]"
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScreenshotDataUrl('');
                        setScreenshotName('');
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400 hover:underline"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tron-note" className="text-xs font-semibold text-[var(--wp-muted)]">
              Note for Admin (Optional)
            </label>
            <input
              id="tron-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Sender wallet or time sent"
              className="h-10 w-full rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 text-xs text-[var(--wp-text)] focus:border-[var(--wp-primary)] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || compressing || !screenshotDataUrl || parsedAmount <= 0}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--wp-primary)] px-4 text-sm font-extrabold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Submitting Payment Proof…</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {sw
                    ? `Tuma Uthibitisho (${activeCurrency} ${MoneyFormatter.intComma(Math.round(parsedAmount))})`
                    : `Submit TRON Deposit Proof (${activeCurrency} ${MoneyFormatter.intComma(Math.round(parsedAmount))})`}
                </span>
              </>
            )}
          </button>
        </form>
      )}

      {/* Recent Player Submissions */}
      {(myDeposits.length > 0 || loadingHistory) && (
        <div className="space-y-2.5 border-t border-[var(--wp-border)] pt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--wp-muted)]">
              Your TRON Deposit Submissions ({myDeposits.length})
            </h3>
            {loadingHistory && <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--wp-muted)]" />}
          </div>

          <div className="divide-y divide-[var(--wp-border)] rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)]/40">
            {myDeposits.map((d) => {
              const safeShot = isSafeImageDataUrl(d.screenshotDataUrl);
              return (
                <div key={d.id} className="flex items-center justify-between gap-3 p-3 text-xs">
                  <div className="flex min-w-0 items-center gap-3">
                    {safeShot ? (
                      <button
                        type="button"
                        onClick={() => setPreviewImg(d.screenshotDataUrl)}
                        className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-[var(--wp-border)] bg-black"
                        aria-label={`View screenshot for ${d.id}`}
                      >
                        <img src={d.screenshotDataUrl} alt={d.id} className="h-full w-full object-cover" />
                      </button>
                    ) : null}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 font-bold text-[var(--wp-text)] tabular-nums">
                        <span>{MoneyFormatter.money(d.amount, d.currency)}</span>
                        <span className="text-[var(--wp-muted)] font-normal">·</span>
                        <span className="font-mono text-[11px] text-[var(--wp-muted)]">{d.id}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--wp-muted)] tabular-nums">
                        {d.asset} · ≈ ${d.usdAmount.toFixed(2)} · {TimeFormatter.statementDate(d.createdAt)}
                      </div>
                      {d.status === 'rejected' && d.rejectionReason && (
                        <div className="mt-1 text-[11px] text-rose-400">Reason: {d.rejectionReason}</div>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {d.status === 'approved' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approved
                      </span>
                    ) : d.status === 'rejected' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-400">
                        <XCircle className="h-3.5 w-3.5" />
                        Rejected
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400">
                        <Clock className="h-3.5 w-3.5" />
                        Pending
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Lightbox Modal */}
      {previewImg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setPreviewImg(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-2xl overflow-hidden rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewImg(null)}
              className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
              aria-label="Close screenshot preview"
            >
              <X className="h-4 w-4" />
            </button>
            <img src={previewImg} alt="TRON payment screenshot" className="max-h-[82vh] w-auto rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
};
