import React, { useMemo, useState } from 'react';
import { localEngine } from '../data/localEngine';
import {
  ACTIVE_COUNTRIES,
  type CountryCode,
  CountryHelper,
  NetworkHelper,
  PaymentRouting,
  SUPPORTED_CURRENCIES,
  detectDefaultCountryCode,
  getCountryByCode,
} from '../domain/businessLogic';
import { Lang } from '../domain/types';
import { useApp } from '../state/AppContext';
import { safeReadJson } from '../utils/safeFetch';
import { PaymentLogoBadge } from '../components/PaymentLogoBadge';
import { WinpariWordmark } from '../components/WinpariBrandLogo';

export const AuthScreen: React.FC<{ initialMode?: string; initialPromo?: string }> = ({
  initialMode = 'login',
  initialPromo = '',
}) => {
  const { signIn, signUp, lang, navigate, showToast } = useApp();
  const sw = lang === Lang.SW;

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(
    initialMode === 'register' ? 'register' : 'login'
  );
  const [countryCode, setCountryCode] = useState<CountryCode>(() => detectDefaultCountryCode());
  const [currency, setCurrency] = useState<string>(() => getCountryByCode(detectDefaultCountryCode()).currency);
  const [countrySearch, setCountrySearch] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [promo, setPromo] = useState(initialPromo);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  // OTP Forgot PIN state (#13)
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [sandboxOtpHint, setSandboxOtpHint] = useState<string | null>(null);

  const country = getCountryByCode(countryCode);
  const net = useMemo(
    () => (countryCode === 'TZ' ? NetworkHelper.detectNetwork(phone) : null),
    [phone, countryCode]
  );

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return ACTIVE_COUNTRIES;
    return ACTIVE_COUNTRIES.filter(
      (c) =>
        c.countryName.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.currency.toLowerCase().includes(q) ||
        c.dialPrefix.includes(q.replace(/^\+/, ''))
    );
  }, [countrySearch]);

  const handleSelectCountry = (nextCode: string) => {
    const spec = getCountryByCode(nextCode);
    setCountryCode(spec.code);
    setCurrency(spec.currency);
    setErrorText(null);
  };

  const handleSendOtp = async () => {
    setErrorText(null);
    const normalized = CountryHelper.normalizePhoneForCountry(phone, country);
    if (!normalized) {
      setErrorText(sw ? 'Weka namba sahihi ya simu kwanza' : 'Please enter a valid phone number first.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalized }),
      });
      const data = await safeReadJson<{ sandboxOtp?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || (sw ? 'Imeshindikana kutuma OTP' : 'Failed to send OTP'));
      setOtpSent(true);
      setSandboxOtpHint(data.sandboxOtp ?? null);
      showToast(sw ? 'Kodi ya OTP imetumwa!' : 'OTP code sent!');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText(null);
    const normalized = CountryHelper.normalizePhoneForCountry(phone, country);
    if (!normalized) {
      setErrorText(sw ? 'Namba ya simu si sahihi' : 'Invalid phone number');
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      setErrorText(sw ? 'PIN mpya lazima iwe tarakimu 4' : 'New PIN must be 4 digits');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/otp/reset-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalized, otp: otpCode.trim(), newPin }),
      });
      const data = await safeReadJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok) throw new Error(data.error || (sw ? 'OTP si sahihi' : 'Invalid OTP'));
      localEngine.resetLocalPinByPhone(normalized, newPin);
      setOtpSent(false);
      setOtpCode('');
      setNewPin('');
      setSandboxOtpHint(null);
      setMode('login');
      showToast(sw ? 'PIN imebadilishwa! Sasa ingia na PIN mpya.' : 'PIN updated! Sign in with your new PIN.');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'forgot') {
      if (otpSent) {
        await handleResetPin(e);
      } else {
        await handleSendOtp();
      }
      return;
    }
    setErrorText(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await signIn(phone, pin, countryCode);
      } else {
        await signUp(phone, pin, confirmPin, promo, ageConfirmed, countryCode, currency);
        showToast(`Account saved: ${country.flag} ${country.countryName} · ${currency}`);
      }
      navigate('home');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : sw ? 'Imeshindikana' : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-3 py-6 pb-28 sm:px-4">
      <div className="wp-card rounded-2xl p-4 sm:p-6">
      <div className="mb-4 space-y-2 border-b border-[var(--wp-border)] pb-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">
            {country.flag} {country.displayName} · <span className="text-[var(--wp-primary)]">{currency}</span>
          </span>
          <select
            value={countryCode}
            onChange={(e) => handleSelectCountry(e.target.value)}
            className="wp-input max-w-[54%] rounded-lg px-2.5 py-1.5 text-xs font-bold"
          >
            {ACTIVE_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.displayName} · {c.currency}
              </option>
            ))}
          </select>
        </div>
        <div className="text-[11px] font-semibold text-[var(--wp-muted)]">
          {PaymentRouting.supportsUssdPush(countryCode)
            ? 'Deposit: Mobile Money (USSD Push) or Mastercard / Visa · Abliner'
            : 'Worldwide Deposit: Mastercard / Visa Card Checkout · Abliner'}
        </div>
        <div className="rounded-xl border border-[var(--wp-primary)]/25 bg-[var(--wp-primary)]/10 px-3 py-2 text-[11px] font-semibold text-[var(--wp-success-text)]">
          {CountryHelper.trustedStatement(countryCode, currency, lang)}
        </div>
      </div>

      <div className="mb-5 text-center">
        <div className="mb-3 flex justify-center text-[var(--wp-text)]">
          <WinpariWordmark className="h-8 w-auto" pariColor="currentColor" title="Winpari" />
        </div>
        <h1 className="text-2xl font-black">
          {mode === 'register'
            ? 'Join WinPari Worldwide'
            : mode === 'forgot'
              ? sw ? 'Rudisha PIN kwa OTP' : 'Reset PIN via OTP'
              : 'Login to WinPari'}
        </h1>
        <p className="text-sm text-[var(--wp-muted)]">
          {mode === 'register'
            ? 'Choose your country & account currency'
            : 'Sign in with your phone number'}
        </p>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)] p-1">
        {[
          { id: 'login' as const, label: 'LOGIN' },
          { id: 'register' as const, label: 'JOIN NOW' },
        ].map((t) => {
          const active = mode === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setMode(t.id);
                setErrorText(null);
              }}
              className={`min-h-[42px] rounded-lg text-xs font-extrabold transition ${
                active
                  ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)] shadow-sm'
                  : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <form onSubmit={submit} className="space-y-4">
        {mode === 'register' && (
          <div className="space-y-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/70 p-3.5">
            <div>
              <label className="mb-1 block text-xs font-bold">
                {sw ? `Nchi (${ACTIVE_COUNTRIES.length} duniani)` : `Country (${ACTIVE_COUNTRIES.length} worldwide)`}
              </label>
              <input
                type="text"
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                placeholder="Search country or code (e.g. UK, US, Kenya, India, +44)…"
                className="mb-2 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-xs focus:border-[var(--wp-primary)] focus:outline-none"
              />
              <select
                value={countryCode}
                onChange={(e) => handleSelectCountry(e.target.value)}
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2.5 text-sm font-semibold focus:border-[var(--wp-primary)] focus:outline-none"
              >
                {(filteredCountries.length > 0 ? filteredCountries : ACTIVE_COUNTRIES).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.countryName} (+{c.dialPrefix}) · {c.currency}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold">
                {sw ? 'Sarafu ya Akaunti' : 'Account Currency'}
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2.5 text-sm font-bold text-[var(--wp-gold)] focus:border-[var(--wp-primary)] focus:outline-none"
              >
                {SUPPORTED_CURRENCIES.map((cur) => (
                  <option key={cur.code} value={cur.code}>
                    {cur.code} ({cur.symbol}) — {cur.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-[var(--wp-muted)]">
                Saved to your account: {country.flag} {country.countryName} ({currency})
              </p>
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-bold">
            Phone Number (+{country.dialPrefix})
          </label>
          <div className="relative flex items-center">
            <input
              type="tel"
              value={phone}
              onChange={(e) => {
                const raw = e.target.value;
                setPhone(
                  countryCode === 'TZ'
                    ? NetworkHelper.formatLocalPhone(raw)
                    : raw.replace(/[^\d +]/g, '').slice(0, 18)
                );
              }}
              placeholder={country.placeholder}
              className="wp-input min-h-[44px] w-full rounded-xl px-3 py-2.5 pr-24 text-sm"
            />
            {net && (
              <span className="absolute right-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--wp-secondary)] px-2 py-0.5 text-[11px] font-bold text-[var(--wp-success)]">
                <PaymentLogoBadge provider={net.wallet} size="xs" />
                <span>{net.name}</span>
              </span>
            )}
          </div>
          {net && (
            <p className="mt-1 text-xs text-[var(--wp-muted)]">
              {sw ? 'Mtandao umegunduliwa:' : 'Detected network:'} {net.name} · {net.wallet}
            </p>
          )}
        </div>

        {mode !== 'forgot' && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-bold">
                {sw ? 'Nywila (tarakimu 4)' : 'PIN / Password (4 digits)'}
              </label>
              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setErrorText(null);
                  }}
                  className="text-[11px] font-bold text-[var(--wp-gold)] hover:underline"
                >
                  {sw ? 'Umesahau PIN?' : 'Forgot PIN? (OTP Reset)'}
                </button>
              )}
            </div>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="wp-input min-h-[44px] w-full rounded-xl px-3 py-2.5 text-sm"
            />
          </div>
        )}

        {mode === 'forgot' && (
          <div className="space-y-3 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3.5">
            {!otpSent ? (
              <p className="text-xs text-[var(--wp-muted)]">
                {sw
                  ? 'Tutakutumia kodi ya uthibitisho (OTP) ili kuweka PIN mpya ya tarakimu 4.'
                  : 'We will send a verification OTP code to reset your 4-digit PIN.'}
              </p>
            ) : (
              <>
                {sandboxOtpHint && (
                  <div className="rounded-lg bg-[#EAB308]/15 px-3 py-2 text-xs font-bold text-[#EAB308]">
                    Sandbox OTP Code: <span className="font-black tracking-widest">{sandboxOtpHint}</span>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-bold">{sw ? 'Kodi ya OTP' : 'OTP Code'}</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={sw ? 'Weka OTP (mf. 123456)' : 'Enter OTP (e.g. 123456)'}
                    className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold">
                    {sw ? 'PIN Mpya (tarakimu 4)' : 'New PIN (4 digits)'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-bg)] px-3 py-2 text-sm font-bold"
                  />
                </div>
              </>
            )}
          </div>
        )}

        {mode === 'register' && (
          <>
            <div>
              <label className="mb-1 block text-xs font-bold">Confirm Password</label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2.5 text-sm focus:border-[var(--wp-primary)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold">Agent Promo Code (optional)</label>
              <input
                type="text"
                value={promo}
                onChange={(e) => setPromo(e.target.value.toUpperCase().slice(0, 20))}
                className="w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2.5 text-sm focus:border-[var(--wp-primary)] focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={ageConfirmed}
                onChange={(e) => setAgeConfirmed(e.target.checked)}
                className="h-4 w-4 accent-[#16A34A]"
              />
              <span>{sw ? 'Nina miaka 18 au zaidi.' : 'I confirm I am 18 years or older.'}</span>
            </label>
          </>
        )}

        {errorText && (
          <div className="rounded-lg border border-[var(--wp-error)] bg-[var(--wp-error)]/10 p-3 text-xs font-semibold text-[var(--wp-error)]">
            {errorText}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="wp-btn-primary h-12 w-full rounded-xl text-sm disabled:opacity-50"
        >
          {busy
            ? 'PLEASE WAIT…'
            : mode === 'forgot'
              ? otpSent
                ? sw ? 'WEKA PIN MPYA' : 'SAVE NEW PIN'
                : sw ? 'TUMA KODI YA OTP' : 'SEND OTP CODE'
              : mode === 'login'
                ? 'LOG IN'
                : 'CREATE ACCOUNT'}
        </button>

        {(mode === 'register' || mode === 'forgot') && (
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorText(null);
            }}
            className="w-full py-2 text-center text-xs font-bold text-[var(--wp-primary)] hover:underline"
          >
            ALREADY HAVE AN ACCOUNT? LOGIN
          </button>
        )}
      </form>
      </div>
    </div>
  );
};
