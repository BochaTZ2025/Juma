import React, { useState } from 'react';
import {
  ArrowLeft,
  Bell,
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
    className="flex shrink-0 cursor-pointer items-center text-left focus:outline-none"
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
    setVerifyModalOpen,
    refreshAll,
    liveAnnouncements,
    matches,
  } = useApp();

  const [notifOpen, setNotifOpen] = useState(false);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const liveCount = matches.filter((m) => m.status === 'live').length;
  const sw = lang === Lang.SW;
  const [pathPart] = route.split('?');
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
    { id: 'live', label: StringsDict.t(lang, 'live'), live: liveCount },
    { id: 'upcoming', label: StringsDict.t(lang, 'upcoming') },
    { id: 'jackpot', label: StringsDict.t(lang, 'jackpot') },
    { id: 'aviator', label: StringsDict.t(lang, 'aviator') },
    { id: 'casino', label: StringsDict.t(lang, 'casino') },
    { id: 'virtuals', label: StringsDict.t(lang, 'virtuals') },
    { id: 'promotions', label: StringsDict.t(lang, 'promotions') },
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
      <header className="no-print sticky top-0 z-40 border-b border-[var(--wp-border)] bg-[var(--wp-header-bg)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--wp-border)] bg-[var(--wp-card)] text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]/40"
              aria-label="Back"
            >
              <ArrowLeft className="h-4.5 w-4.5" />
            </button>
            <div className="flex min-w-0 items-center gap-3">
              <span className="truncate text-base font-black tracking-tight">{title}</span>
            </div>
          </div>
          {session && (
            <button
              type="button"
              onClick={() => navigate('wallet?tab=deposit')}
              className="wp-btn-primary inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs"
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span className="wp-tabular max-w-[120px] truncate">
                {MoneyFormatter.money(wallet?.balance ?? 0, session.currency)}
              </span>
            </button>
          )}
        </div>
      </header>
    );
  }

  if (isAccountHeader) {
    return (
      <header className="no-print sticky top-0 z-40 border-b border-white/10 bg-[#080D0B]/95 text-white backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-5">
          <WinPariLogo onClick={() => navigate('home')} className="h-6.5 w-auto sm:h-7" />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/6 text-white/90 transition hover:border-[#00D982]/40 hover:bg-white/10"
              title={darkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={darkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkTheme ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => navigate('help')}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/6 px-3 text-xs font-bold text-white transition hover:border-[#00D982]/40 hover:bg-white/10"
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#00D982]" />
              <span>{StringsDict.t(lang, 'help')}</span>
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
        <div className="no-print border-b border-[var(--wp-primary)]/20 bg-[var(--wp-primary)]/10 px-3 py-1.5 text-center text-[11px] font-semibold text-[var(--wp-success-text)]">
          {announcement}
        </div>
      )}
      <header className="no-print sticky top-0 z-40">
        {/* Main Obsidian-Emerald Header */}
        <div className="border-b border-white/[0.08] bg-[#080D0B]/95 text-white backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 lg:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <WinPariLogo onClick={() => navigate('home')} className="h-6 w-auto sm:h-7" />
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <div className="hidden sm:block">
                <PWAInstallButton />
              </div>

              <button
                type="button"
                onClick={() => {
                  setSearchOpen(!searchOpen);
                  if (!searchOpen && pathPart !== 'search') navigate('search');
                }}
                className={`flex h-9.5 w-9.5 items-center justify-center rounded-xl border transition ${
                  searchOpen
                    ? 'border-[#00D982]/50 bg-[#00D982]/15 text-[#20F59A]'
                    : 'border-white/[0.08] bg-[#142019] text-white/90 hover:border-[#00D982]/35 hover:text-white'
                }`}
                title={StringsDict.t(lang, 'search')}
                aria-label="Search"
              >
                <Search className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                className="flex h-9.5 w-9.5 items-center justify-center rounded-xl border border-white/[0.08] bg-[#142019] text-white/90 transition hover:border-[#00D982]/35 hover:text-white"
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
                    className="relative flex h-9.5 w-9.5 items-center justify-center rounded-xl border border-white/[0.08] bg-[#142019] text-white/90 transition hover:border-[#00D982]/35 hover:text-white"
                    aria-label="Notifications"
                  >
                    <Bell className="h-4 w-4" />
                    {unreadCount > 0 && (
                      <span className="wp-tabular absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#00D982] px-1 text-[9px] font-black leading-none text-[#04120B] ring-2 ring-[#080D0B]">
                        {unreadCount > 9 ? '9+' : unreadCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('wallet?tab=deposit')}
                    className="flex h-9.5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#00D982] to-[#20F59A] px-3 text-xs font-black text-[#04120B] shadow-[0_6px_18px_-8px_rgba(0,217,130,0.55)] transition hover:brightness-105 active:scale-[0.98]"
                  >
                    <Wallet className="h-3.5 w-3.5 shrink-0" />
                    <span className="wp-tabular max-w-[92px] truncate sm:max-w-[130px]">
                      {MoneyFormatter.money(wallet?.balance ?? 0, session.currency)}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('auth?mode=login')}
                    className="h-9.5 shrink-0 whitespace-nowrap rounded-xl border border-white/[0.12] bg-[#142019] px-3 text-xs font-bold text-white transition hover:border-[#00D982]/40 hover:bg-[#1b2a22]"
                  >
                    {StringsDict.t(lang, 'login')}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('auth?mode=register')}
                    className="h-9.5 shrink-0 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#00D982] to-[#20F59A] px-3.5 text-xs font-black text-[#04120B] shadow-[0_6px_18px_-8px_rgba(0,217,130,0.55)] transition hover:brightness-105 active:scale-[0.98]"
                  >
                    {StringsDict.t(lang, 'joinNow')}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Inline Expandable Search Bar */}
          {searchOpen && (
            <div className="border-t border-white/[0.08] bg-[#101914] px-3 py-2.5 lg:px-5">
              <div className="mx-auto flex max-w-[1440px] items-center gap-2 rounded-xl border border-white/[0.1] bg-[#080D0B] px-3.5 py-2 focus-within:border-[#00D982]/60">
                <Search className="h-4 w-4 shrink-0 text-[#00D982]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (pathPart !== 'search') navigate('search');
                  }}
                  placeholder={sw ? 'Tafuta timu, ligi au mechi…' : 'Search teams, leagues or matches…'}
                  className="w-full bg-transparent text-sm text-white placeholder-[#9BAAA1]/70 focus:outline-none"
                  autoFocus
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="rounded-lg p-1 text-[#9BAAA1] transition hover:bg-white/10 hover:text-white"
                    aria-label="Clear search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Primary Nav Row + Verify Bet Trigger */}
        <div className="border-b border-[var(--wp-border)] bg-[var(--wp-surface)]/95 backdrop-blur-md">
          <div className="no-scrollbar mx-auto flex max-w-[1440px] items-center gap-1 overflow-x-auto px-2 py-1.5 lg:px-5">
            {navTabs.map((tab) => {
              const active =
                pathPart === tab.id ||
                (tab.id === 'home' && pathPart === '') ||
                (tab.id === 'upcoming' && pathPart === 'upcoming') ||
                (tab.id === 'casino' && pathPart.startsWith('casino'));
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigate(tab.id)}
                  className={`relative inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-[var(--wp-primary)]/10 text-[var(--wp-primary)]'
                      : 'text-[var(--wp-muted)] hover:bg-[var(--wp-surface-variant)] hover:text-[var(--wp-text)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.live && tab.live > 0 ? (
                    <span className="wp-tabular rounded bg-[#EF4444]/15 px-1.5 py-0.5 text-[10px] font-black text-[#EF4444]">
                      {tab.live}
                    </span>
                  ) : null}
                  {active && (
                    <span className="absolute bottom-0 left-2.5 right-2.5 h-0.5 rounded-full bg-[var(--wp-primary)]" />
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setVerifyModalOpen(true)}
              className="ml-auto inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--wp-primary)]/35 bg-[var(--wp-primary)]/10 px-3 py-1.5 text-xs font-extrabold text-[var(--wp-primary)] transition hover:bg-[var(--wp-primary)]/18"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{sw ? 'Thibitisha Tiketi' : 'Verify Bet'}</span>
            </button>
          </div>
        </div>

        {/* Notifications Modal */}
        {notifOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="wp-card wp-modal-enter max-h-[82vh] w-full max-w-md overflow-hidden shadow-2xl">
              <div className="flex items-center justify-between border-b border-[var(--wp-border)] px-4 py-3.5">
                <h3 className="text-base font-black tracking-tight">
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
                      className="text-xs font-bold text-[var(--wp-primary)] hover:underline"
                    >
                      {sw ? 'Soma zote' : 'Mark all read'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]/40"
                    aria-label="Close notifications"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="max-h-[65vh] divide-y divide-[var(--wp-border)] overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[var(--wp-muted)]">
                    {sw ? 'Hakuna taarifa bado.' : 'No notifications yet.'}
                  </p>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-4 ${!n.read ? 'bg-[var(--wp-primary)]/8' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[var(--wp-text)]">{n.title}</span>
                        <span className="shrink-0 text-[11px] text-[var(--wp-muted)]">
                          {TimeFormatter.statementDate(n.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--wp-muted)]">{n.body}</p>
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
        (pathPart === '' ||
          pathPart === 'home' ||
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
      label: sw ? 'Ligi' : 'Leagues',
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
    pathPart === '' ||
    pathPart === 'home' ||
    pathPart === 'live' ||
    pathPart === 'upcoming' ||
    pathPart === 'search' ||
    pathPart === 'scores';

  return (
    <>
      {/* Floating Betslip Shortcut */}
      {pathPart !== 'betslip' && (
        <button
          type="button"
          onClick={() => navigate('betslip')}
          aria-label={StringsDict.t(lang, 'betslip')}
          className={`no-print fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-3 z-40 flex min-h-[44px] items-center gap-2 rounded-xl border border-[#00D982]/45 bg-[#0C1510]/95 px-3.5 py-2 text-white shadow-[0_14px_30px_-10px_rgba(0,0,0,0.85)] backdrop-blur-md transition hover:border-[#20F59A] active:scale-[0.97] lg:bottom-6 lg:right-6 ${
            hideDesktopFloat ? 'lg:hidden' : ''
          }`}
        >
          <Coins className="h-4 w-4 shrink-0 text-[#00D982]" />
          <span className="whitespace-nowrap text-xs font-extrabold tracking-wide">
            {StringsDict.t(lang, 'betslip')}
          </span>
          {selections.length > 0 && (
            <span className="wp-tabular flex items-center gap-1 rounded-md bg-[#00D982] px-1.5 py-0.5 text-[11px] font-black text-[#04120B]">
              <span>{selections.length}</span>
              {combinedOdds > 1 && <span>@{combinedOdds.toFixed(2)}</span>}
            </span>
          )}
        </button>
      )}

      {/* Mobile Bottom Navigation */}
      <div className="no-print fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--wp-border)] bg-[var(--wp-surface)]/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_28px_rgba(0,0,0,0.28)] backdrop-blur-md lg:hidden">
        <nav
          aria-label="Bottom Navigation"
          className="mx-auto grid h-16 max-w-2xl grid-cols-5 items-stretch px-1"
        >
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                aria-current={item.isActive ? 'page' : undefined}
                className={`group relative flex cursor-pointer flex-col items-center justify-center gap-0.5 py-1.5 transition focus:outline-none ${
                  item.isActive
                    ? 'text-[var(--wp-primary)]'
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
                  className={`relative flex items-center justify-center rounded-xl px-3 py-1 transition ${
                    item.isActive ? 'bg-[var(--wp-primary)]/14 text-[var(--wp-primary)]' : ''
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" strokeWidth={item.isActive ? 2.4 : 1.9} />
                  {item.badge > 0 && (
                    <span className="wp-tabular absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#EAB308] px-1 text-[10px] font-black text-[#231404] ring-1 ring-[var(--wp-surface)]">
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
