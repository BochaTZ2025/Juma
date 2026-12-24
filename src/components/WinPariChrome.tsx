import React, { useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  Coins,
  Gamepad2,
  HelpCircle,
  Home,
  LayoutGrid,
  Moon,
  Receipt,
  Search,
  ShieldCheck,
  Sun,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { MoneyFormatter, StringsDict, TimeFormatter } from '../domain/businessLogic';
import { Lang } from '../domain/types';
import { localEngine } from '../data/localEngine';
import { OfflineIndicator, PWAInstallButton } from './PwaHelpers';
import { WinpariWordmark } from './WinpariBrandLogo';

export const WinPariLogo: React.FC<{ onClick?: () => void; className?: string }> = ({
  onClick,
  className = 'h-7 w-auto',
}) => (
  <button
    type="button"
    onClick={onClick}
    className="flex items-center text-left focus:outline-none cursor-pointer"
    aria-label="Winpari Home"
  >
    <WinpariWordmark className={className} pariColor="#ffffff" title="Winpari" />
  </button>
);

export const WinPariHeader: React.FC = () => {
  const {
    route,
    navigate,
    lang,
    darkTheme,
    toggleTheme,
    session,
    wallet,
    siteSettings,
    notifications,
    searchOpen,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    verifyModalOpen,
    setVerifyModalOpen,
    refreshAll,
    liveAnnouncements,
  } = useApp();

  const [notifOpen, setNotifOpen] = useState(false);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const sw = lang === Lang.SW;
  const isDetailSubHeader =
    route.startsWith('wallet') || route.startsWith('bet/') || route === 'admin';
  const isAccountHeader = route === 'account';

  const liveScheduledBanner = liveAnnouncements[0];
  const announcement = liveScheduledBanner
    ? sw
      ? liveScheduledBanner.textSw
      : liveScheduledBanner.textEn || liveScheduledBanner.textSw
    : sw
      ? siteSettings.announcement
      : siteSettings.announcementEn || siteSettings.announcement;

  const navTabs = [
    { id: 'home', label: StringsDict.t(lang, 'sports') },
    { id: 'live', label: StringsDict.t(lang, 'live') },
    { id: 'jackpot', label: StringsDict.t(lang, 'jackpot') },
    { id: 'aviator', label: StringsDict.t(lang, 'aviator') },
    { id: 'casino', label: StringsDict.t(lang, 'casino') },
    { id: 'virtuals', label: StringsDict.t(lang, 'virtuals') },
    { id: 'promotions', label: StringsDict.t(lang, 'promotions') },
    { id: 'upcoming', label: StringsDict.t(lang, 'upcoming') },
    { id: 'scores', label: sw ? 'Matokeo' : 'Scores' },
    { id: 'help', label: StringsDict.t(lang, 'help') },
  ];

  if (isDetailSubHeader) {
    const title = route.startsWith('wallet')
      ? StringsDict.t(lang, 'wallet')
      : route === 'admin'
        ? 'Admin Console'
        : sw
          ? 'Maelezo ya Tiketi'
          : 'Ticket Details';
    return (
      <header className="sticky top-0 z-40 border-b border-[var(--wp-border)] bg-[var(--wp-surface)]">
        <div className="mx-auto flex h-13 max-w-5xl items-center justify-between px-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--wp-surface-variant)]"
              aria-label="Back"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <span className="text-base font-bold">{title}</span>
          </div>
          {session && (
            <button
              type="button"
              onClick={() => navigate('wallet?tab=deposit')}
              className="flex items-center gap-1.5 rounded-full bg-[var(--wp-primary)]/15 px-3 py-1 text-xs font-bold text-[var(--wp-success)]"
            >
              <Wallet className="h-3.5 w-3.5" />
              {MoneyFormatter.money(wallet?.balance ?? 0, session.currency)}
            </button>
          )}
        </div>
      </header>
    );
  }

  if (isAccountHeader) {
    return (
      <header className="sticky top-0 z-40 border-b border-[#10e682]/20 bg-[#0b0c0d] text-white shadow">
        <div className="mx-auto flex h-13 max-w-5xl items-center justify-between px-4">
          <WinPariLogo onClick={() => navigate('home')} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('help')}
              className="flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-xs font-bold"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              {StringsDict.t(lang, 'help')}
            </button>
          </div>
        </div>
      </header>
    );
  }

  return (
    <>
      <OfflineIndicator />
      {announcement && (
        <div className="no-print border-b border-emerald-500/20 bg-emerald-500/15 px-3 py-1 text-center text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
          {announcement}
        </div>
      )}
      <header className="no-print sticky top-0 z-40 shadow-sm">
        {/* Main Obsidian Topbar */}
        <div className="border-b border-[#10e682]/20 bg-[#0b0c0d] text-white">
          <div className="mx-auto flex h-13 max-w-[1400px] items-center justify-between gap-2 px-3 lg:px-5">
            <div className="flex items-center gap-2 shrink-0">
              <WinPariLogo onClick={() => navigate('home')} />
            </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <PWAInstallButton />

            <button
              type="button"
              onClick={() => {
                setSearchOpen(!searchOpen);
                if (!searchOpen && route !== 'search') navigate('search');
              }}
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 transition hover:bg-white/25 sm:h-9 sm:w-9"
              title={StringsDict.t(lang, 'search')}
              aria-label="Search"
            >
              <Search className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 transition hover:bg-white/25 sm:h-9 sm:w-9"
              title={darkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={darkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkTheme ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {session ? (
              <>
                <button
                  type="button"
                  onClick={() => setNotifOpen(true)}
                  className="relative flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 transition hover:bg-white/25 sm:h-9 sm:w-9"
                  aria-label="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[#10e682] px-0.5 text-[9px] font-black leading-none text-[#0b0c0d] ring-1 ring-[#0b0c0d]">
                      {unreadCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('wallet?tab=deposit')}
                  className="flex h-10 items-center gap-1.5 rounded-lg bg-[#10e682] px-3 text-xs font-extrabold text-[#0b0c0d] shadow-xs transition hover:bg-[#00d97e] sm:h-9 whitespace-nowrap shrink-0"
                >
                  <Wallet className="h-3.5 w-3.5 shrink-0" />
                  <span className="max-w-[110px] truncate tabular-nums">
                    {MoneyFormatter.money(wallet?.balance ?? 0, session.currency)}
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('auth?mode=register')}
                  className="h-9 rounded-lg bg-[#10e682] px-3 text-xs font-black text-[#0b0c0d] transition hover:bg-[#00d97e] whitespace-nowrap shrink-0"
                >
                  {StringsDict.t(lang, 'joinNow')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('auth?mode=login')}
                  className="h-9 rounded-lg bg-white/20 px-3 text-xs font-extrabold text-white transition hover:bg-white/30 whitespace-nowrap shrink-0"
                >
                  {StringsDict.t(lang, 'login')}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Inline Expandable Search Bar */}
        {searchOpen && (
          <div className="border-t border-white/10 bg-[#14171a] px-3 py-2 lg:px-5">
            <div className="mx-auto flex max-w-[1400px] items-center gap-2 rounded-lg bg-black/25 px-3 py-1.5">
              <Search className="h-4 w-4 text-white/75" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (route !== 'search') navigate('search');
                }}
                placeholder={sw ? 'Tafuta timu, ligi au mechi…' : 'Search teams, leagues or matches…'}
                className="w-full bg-transparent text-sm text-white placeholder-white/65 focus:outline-none"
                autoFocus
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-white/80 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Sub-Nav Row + Verify Bet Trigger */}
      <div className="border-b border-[var(--wp-border)] bg-[var(--wp-surface)]">
        <div className="no-scrollbar mx-auto flex max-w-[1400px] items-center gap-1 overflow-x-auto px-2 py-1 lg:px-5">
          {navTabs.map((tab) => {
            const active =
              route === tab.id ||
              (tab.id === 'upcoming' && route.startsWith('upcoming')) ||
              (tab.id === 'casino' && route.startsWith('casino'));
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.id)}
                className={`relative shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold transition ${
                  active
                    ? 'text-[var(--wp-success)]'
                    : 'text-[var(--wp-muted)] hover:bg-[var(--wp-surface-variant)] hover:text-[var(--wp-text)]'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-[var(--wp-primary)]" />
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setVerifyModalOpen(true)}
            className="ml-auto flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-[var(--wp-gold)]/40 bg-[var(--wp-gold)]/10 px-3 py-1.5 text-xs font-bold text-[var(--wp-gold-text)] transition hover:bg-[var(--wp-gold)]/20"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Verify Bet
          </button>
        </div>
      </div>

      {/* Notifications Modal */}
      {notifOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-h-[82vh] w-full max-w-md overflow-hidden rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--wp-border)] px-4 py-3">
              <h3 className="text-base font-bold">
                {sw ? 'Taarifa' : 'Notifications'} ({notifications.length})
              </h3>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      localEngine.markAllNotificationsRead();
                      refreshAll();
                    }}
                    className="text-xs font-bold text-[var(--wp-success)] hover:underline"
                  >
                    {sw ? 'Soma zote' : 'Mark all read'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className="rounded-full p-1 hover:bg-[var(--wp-surface-variant)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="max-h-[65vh] divide-y divide-[var(--wp-border)] overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="p-6 text-center text-sm text-[var(--wp-muted)]">
                  {sw ? 'Hakuna taarifa bado.' : 'No notifications yet.'}
                </p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-3.5 ${!n.read ? 'bg-[var(--wp-primary)]/10' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{n.title}</span>
                      <span className="text-[11px] text-[var(--wp-muted)]">
                        {TimeFormatter.statementDate(n.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--wp-muted)]">{n.body}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      </header>
    </>
  );
};

export const WinPariBottomBar: React.FC = () => {
  const {
    route,
    navigate,
    lang,
    selections,
    bets,
    leagueBrowserOpen,
    setLeagueBrowserOpen,
  } = useApp();

  const sw = lang === Lang.SW;
  const pendingBetsCount = bets.filter((b) => b.status === 'pending').length;
  const combinedOdds =
    selections.length > 0
      ? selections.reduce((acc, s) => acc * (Number(s.price) || 1), 1)
      : 0;
  const [pathPart] = route.split('?');

  const items = [
    {
      id: 'home',
      label: StringsDict.t(lang, 'home'),
      icon: Home,
      badge: 0,
      isActive:
        !leagueBrowserOpen &&
        (pathPart === 'home' ||
          pathPart === 'live' ||
          pathPart === 'upcoming' ||
          pathPart === 'scores' ||
          pathPart === 'search'),
      onClick: () => {
        setLeagueBrowserOpen(false);
        navigate('home');
      },
    },
    {
      id: 'leagues',
      label: sw ? 'Ligi A–Z' : 'A–Z Menu',
      icon: LayoutGrid,
      badge: 0,
      isActive: leagueBrowserOpen,
      onClick: () => setLeagueBrowserOpen(true),
    },
    {
      id: 'casino',
      label: StringsDict.t(lang, 'games'),
      icon: Gamepad2,
      badge: 0,
      isActive:
        !leagueBrowserOpen &&
        (pathPart.startsWith('casino') || pathPart === 'aviator' || pathPart === 'virtuals'),
      onClick: () => {
        setLeagueBrowserOpen(false);
        navigate('casino');
      },
    },
    {
      id: 'my-bets',
      label: StringsDict.t(lang, 'myBets'),
      icon: Receipt,
      badge: pendingBetsCount,
      isActive:
        !leagueBrowserOpen &&
        (pathPart === 'my-bets' || pathPart.startsWith('bet/')),
      onClick: () => {
        setLeagueBrowserOpen(false);
        navigate('my-bets');
      },
    },
    {
      id: 'account',
      label: StringsDict.t(lang, 'me'),
      icon: User,
      badge: 0,
      isActive:
        !leagueBrowserOpen &&
        (pathPart === 'account' ||
          pathPart === 'kyc' ||
          pathPart === 'agent' ||
          pathPart === 'help' ||
          pathPart === 'wallet'),
      onClick: () => {
        setLeagueBrowserOpen(false);
        navigate('account');
      },
    },
  ];

  const hideDesktopFloat =
    pathPart === 'home' ||
    pathPart === 'live' ||
    pathPart === 'upcoming' ||
    pathPart === 'search' ||
    pathPart === 'scores';

  return (
    <>
      {/* Sleek Floating Betslip Button (mobile always; desktop hidden on 3-column sportsbook screens) */}
      {pathPart !== 'betslip' && (
        <button
          type="button"
          onClick={() => navigate('betslip')}
          aria-label={StringsDict.t(lang, 'betslip')}
          className={`no-print fixed bottom-[calc(4.6rem+env(safe-area-inset-bottom))] right-3 z-40 flex items-center gap-2 rounded-xl border border-[#10e682]/30 bg-[#0b0c0d] px-3.5 py-2.5 text-white shadow-lg transition hover:border-[#10e682] active:scale-95 ${
            hideDesktopFloat ? 'lg:hidden' : ''
          }`}
        >
          <Coins className="h-4 w-4 shrink-0 text-[#10e682]" />
          <span className="text-xs font-extrabold tracking-wide whitespace-nowrap">
            {StringsDict.t(lang, 'betslip')}
          </span>
          {selections.length > 0 && (
            <span className="flex items-center gap-1 rounded-md bg-[#10e682] px-1.5 py-0.5 text-[11px] font-black text-[#0b0c0d] tabular-nums">
              <span>{selections.length}</span>
              {combinedOdds > 1 && <span>@{combinedOdds.toFixed(2)}</span>}
            </span>
          )}
        </button>
      )}

      {/* Slim Mobile Bottom Tab Bar (hidden on desktop where top nav + sidebars live) */}
      <div className="no-print fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--wp-border)] bg-[var(--wp-surface)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_rgba(0,0,0,0.18)] lg:hidden">
        <nav
          aria-label="Bottom Navigation"
          className="mx-auto grid h-15 max-w-2xl grid-cols-5 items-stretch px-1"
        >
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                aria-current={item.isActive ? 'page' : undefined}
                className={`group relative flex flex-col items-center justify-center gap-0.5 py-1.5 transition cursor-pointer focus:outline-none ${
                  item.isActive
                    ? 'text-[var(--wp-success)]'
                    : 'text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-0 h-0.5 w-8 rounded-full transition-all ${
                    item.isActive ? 'bg-[var(--wp-primary)] opacity-100' : 'bg-transparent opacity-0'
                  }`}
                />
                <span
                  className={`relative flex items-center justify-center rounded-lg px-2.5 py-1 transition ${
                    item.isActive ? 'bg-[var(--wp-primary)]/12 text-[var(--wp-success)]' : ''
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" strokeWidth={item.isActive ? 2.4 : 1.9} />
                  {item.badge > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#EAB308] px-1 text-[10px] font-black text-[#2D1B06] ring-1 ring-[var(--wp-surface)]">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate px-1 text-[11px] font-bold">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
};
