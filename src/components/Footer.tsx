import React, { useState } from 'react';
import { ArrowUp, Download, Mail, MessageCircle, Phone, ShieldCheck, Smartphone } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { CountryHelper } from '../domain/businessLogic';
import { Lang } from '../domain/types';
import { usePwaInstallPrompt } from './PwaHelpers';
import { PaymentLogoBadge } from './PaymentLogoBadge';
import { WinpariIconMark, WinpariWordmark } from './WinpariBrandLogo';

export const Footer: React.FC = () => {
  const { siteSettings, lang, navigate, session } = useApp();
  const sw = lang === Lang.SW;
  const phone = (siteSettings.supportPhone || '').trim();
  const email = (siteSettings.supportEmail || 'support@winpari.com').trim();
  const digits = phone.replace(/\D/g, '');
  const wa = digits.startsWith('0') ? `255${digits.slice(1)}` : digits;
  const { canPrompt, isInstalled, triggerInstall } = usePwaInstallPrompt();
  const [installHelpOpen, setInstallHelpOpen] = useState(false);

  const handleInstallClick = async () => {
    const triggered = await triggerInstall();
    if (!triggered) {
      setInstallHelpOpen((prev) => !prev);
    }
  };

  return (
    <footer className="mt-10 border-t border-[var(--wp-border)] bg-[var(--wp-surface)] px-4 py-8 pb-28 lg:pb-10">
      <div className="mx-auto max-w-[1440px] space-y-6">
        {/* Official Web / PWA App Install Banner */}
        <div className="wp-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <WinpariIconMark className="h-11 w-11 shadow-[0_6px_18px_rgba(0,217,130,0.18)]" />
            <div>
              <div className="flex items-center gap-2 text-[var(--wp-text)]">
                <WinpariWordmark className="h-5 w-auto" pariColor="currentColor" title="Winpari" />
                <span className="text-[11px] font-black uppercase tracking-wider text-[var(--wp-primary)]">App</span>
              </div>
              <div className="text-xs text-[var(--wp-muted)]">
                {sw ? 'Web App · Android & iOS PWA' : 'Official Web App · Android & iOS'}
              </div>
            </div>
          </div>
          {isInstalled ? (
            <span className="inline-flex w-fit items-center rounded-lg border border-[var(--wp-primary)]/35 bg-[var(--wp-primary)]/10 px-3 py-1.5 text-xs font-bold text-[var(--wp-primary)]">
              {sw ? 'Imeshapakuliwa' : 'Installed'}
            </span>
          ) : (
            <button
              type="button"
              onClick={handleInstallClick}
              className="wp-btn-primary inline-flex min-h-[42px] w-fit items-center gap-1.5 px-4 py-2 text-xs"
            >
              <Download className="h-4 w-4" />
              {canPrompt ? (sw ? 'Sakinisha App' : 'Install App') : sw ? 'Weka kwenye Simu' : 'Add to Home Screen'}
            </button>
          )}
        </div>

        {installHelpOpen && !isInstalled && (
          <div className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-card)] p-3.5 text-xs leading-relaxed text-[var(--wp-muted)]">
            {sw
              ? 'Kwenye Chrome/Android gusa menu (⋮) kisha "Install app" au "Add to Home screen". Kwenye Safari/iPhone gusa Share (□↑) kisha "Add to Home Screen".'
              : 'On Chrome/Android tap browser menu (⋮) and select "Install app". On iPhone/Safari tap Share (□↑) then "Add to Home Screen".'}
          </div>
        )}

        {/* Navigation + Support grid */}
        <div className="grid grid-cols-2 gap-6 border-t border-[var(--wp-border)] pt-6 md:grid-cols-4">
          <div className="space-y-1.5">
            <div className="mb-2 text-[11px] font-black uppercase tracking-wider text-[var(--wp-muted)]">
              {sw ? 'Michezo' : 'Sportsbook'}
            </div>
            {[
              { label: sw ? 'Mpira wa miguu' : 'Football', route: 'upcoming?sport=football' },
              { label: sw ? 'Mpira wa kikapu' : 'Basketball', route: 'upcoming?sport=basketball' },
              { label: 'eFootball', route: 'upcoming?sport=efootball' },
              { label: sw ? 'Tenisi' : 'Tennis', route: 'upcoming?sport=tennis' },
            ].map((l) => (
              <button
                key={l.route}
                type="button"
                onClick={() => navigate(l.route)}
                className="block w-full py-1 text-left text-xs font-semibold text-[var(--wp-text)]/85 transition hover:text-[var(--wp-primary)]"
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="mb-2 text-[11px] font-black uppercase tracking-wider text-[var(--wp-muted)]">
              {sw ? 'Michezo ya Kasino' : 'Casino & Games'}
            </div>
            {[
              { label: sw ? 'Kasino' : 'Casino Lobby', route: 'casino' },
              { label: 'Aviator', route: 'aviator' },
              { label: sw ? 'Michezo pepe' : 'Virtual Sports', route: 'virtuals' },
              { label: sw ? 'Super Jackpot' : 'Super Jackpot', route: 'jackpot' },
            ].map((l) => (
              <button
                key={l.route}
                type="button"
                onClick={() => navigate(l.route)}
                className="block w-full py-1 text-left text-xs font-semibold text-[var(--wp-text)]/85 transition hover:text-[var(--wp-primary)]"
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="mb-2 text-[11px] font-black uppercase tracking-wider text-[var(--wp-muted)]">
              {sw ? 'Kituo cha msaada' : 'Help Center'}
            </div>
            {[
              { label: sw ? 'Weka pesa' : 'Deposit', route: 'wallet?tab=deposit' },
              { label: sw ? 'Kamari zangu' : 'My Bets', route: 'my-bets' },
              { label: sw ? 'Ofa na zawadi' : 'Promotions', route: 'promotions' },
              { label: sw ? 'Akaunti' : 'Account', route: 'account' },
              { label: sw ? 'Msaada' : 'Help Desk', route: 'help' },
            ].map((l) => (
              <button
                key={l.route}
                type="button"
                onClick={() => navigate(l.route)}
                className="block w-full py-1 text-left text-xs font-semibold text-[var(--wp-text)]/85 transition hover:text-[var(--wp-primary)]"
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black uppercase tracking-wider text-[var(--wp-muted)]">
              {sw ? 'Wasiliana nasi' : 'Global Support'}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {phone && (
                <>
                  <a
                    href={`https://wa.me/${wa}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-card)] text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]/40 hover:text-[var(--wp-primary)]"
                    aria-label="WhatsApp"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </a>
                  <a
                    href={`tel:${phone}`}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-card)] text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]/40 hover:text-[var(--wp-primary)]"
                    aria-label="Phone"
                  >
                    <Phone className="h-4 w-4" />
                  </a>
                </>
              )}
              <a
                href={`mailto:${email}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-card)] px-3 text-xs font-semibold text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]/40 hover:text-[var(--wp-primary)]"
                aria-label="Email"
              >
                <Mail className="h-3.5 w-3.5" />
                <span className="truncate">{email}</span>
              </a>
            </div>
            <button
              type="button"
              onClick={() => navigate('help')}
              className="wp-btn-secondary inline-flex min-h-[38px] items-center px-3.5 py-1.5 text-xs text-[var(--wp-primary)]"
            >
              {sw ? 'Kituo cha Tiketi 24/7' : '24/7 Support Desk'}
            </button>
          </div>
        </div>

        {/* Payments */}
        <div className="border-t border-[var(--wp-border)] pt-5">
          <div className="mb-2.5 text-[11px] font-black uppercase tracking-wider text-[var(--wp-muted)]">
            {sw ? 'Njia za malipo' : 'Payment Methods'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {['Mastercard', 'Mixx by Yas', 'Airtel Money', 'HaloPesa', 'MTN MoMo', 'M-Pesa', 'Visa'].map((net) => (
              <span
                key={net}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-card)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--wp-text)]"
              >
                <PaymentLogoBadge provider={net} size="xs" />
                <span>{net}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Trusted Statement & Back to top */}
        <div className="flex flex-col gap-3 border-t border-[var(--wp-border)] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex items-center gap-2 rounded-xl border border-[var(--wp-primary)]/25 bg-[var(--wp-primary)]/8 px-3.5 py-2 text-xs font-semibold text-[var(--wp-success-text)]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--wp-primary)]" />
            <span>{CountryHelper.trustedStatement(session?.country, session?.currency, lang)}</span>
          </div>
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-card)] px-3 py-2 text-xs font-bold text-[var(--wp-primary)] transition hover:border-[var(--wp-primary)]/40"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            {sw ? siteSettings.footerBackSw : siteSettings.footerBackEn}
          </button>
        </div>

        <div className="space-y-2 border-t border-[var(--wp-border)] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <h4 className="font-extrabold text-[var(--wp-text)]">{siteSettings.footerTitle}</h4>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => navigate('scores')}
                className="font-bold text-[var(--wp-primary)] hover:underline"
              >
                {sw ? 'Matokeo & Misimamo' : 'Live Scores & Tables'}
              </button>
              <a
                href="https://sportscore.com/"
                target="_blank"
                rel="dofollow noopener noreferrer"
                className="font-semibold text-[var(--wp-muted)] hover:text-[var(--wp-primary)]"
              >
                Powered by SportScore
              </a>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--wp-muted)]">
            {sw ? siteSettings.footerMessageSw : siteSettings.footerMessageEn}
          </p>
          <p className="text-[11px] text-[var(--wp-muted)]">
            {CountryHelper.trustedBadge(session?.country, lang)} · WARNING: “Betting is addictive and can be psychologically harmful.” Over 18s only (No minors allowed). Underage gambling is strictly prohibited in all jurisdictions.
          </p>
        </div>
      </div>
    </footer>
  );
};
