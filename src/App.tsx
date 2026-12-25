import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './state/AppContext';
import { WinPariBottomBar, WinPariHeader } from './components/WinPariChrome';
import { LeagueBrowserModal } from './components/LeagueBrowserModal';
import { ShowOffWinModal, VerifyBetModal } from './components/BetVerificationModals';
import { SecurityGateModal } from './components/SecurityGateModal';
import { TicketStatusTicker } from './components/TicketStatusTicker';
import { BootLoader } from './components/BootLoader';
import { DesktopSportsShell } from './components/DesktopSportsShell';
import { HomeScreen } from './screens/HomeScreen';
import { LiveScreen, SearchScreen, UpcomingScreen } from './screens/UpcomingAndLiveScreens';
import { SportScoreScreen } from './screens/SportScoreScreen';
import { BetSlipScreen } from './screens/BetSlipScreen';
import { BetDetailScreen, MyBetsScreen } from './screens/MyBetsAndDetailScreens';
import { WalletScreen } from './screens/WalletScreen';
import { AuthScreen } from './screens/AuthScreen';
import {
  AccountScreen,
  AgentScreen,
  HelpScreen,
  KycScreen,
} from './screens/AccountHelpAgentKycScreens';
import { AviatorScreen } from './screens/AviatorScreen';
import {
  CasinoPlayScreen,
  CasinoScreen,
  PromotionsScreen,
} from './screens/CasinoAndPromotionsScreens';
import { VirtualsScreen } from './screens/VirtualsScreen';
import { AdminScreen } from './screens/AdminScreen';
import { JackpotScreen } from './screens/JackpotScreen';

import { isSessionAdmin, Lang } from './domain/types';

const MainRouter: React.FC = () => {
  const {
    route,
    navigate,
    lang,
    session,
    platformConfig,
    refreshSiteConfig,
    securitySettings,
    verifyModalOpen,
    setVerifyModalOpen,
    verifyBetCode,
    showOffBet,
    setShowOffBet,
    setSearchOpen,
    toasts,
    showToast,
    initialBootDone,
    bootStage,
    dismissBootLoader,
    matches,
  } = useApp();

  const [walletUnlocked, setWalletUnlocked] = useState(false);

  // Global keyboard accessibility shortcuts: 'b' -> Betslip, 's' or '/' -> Search (#37, #40)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        navigate('betslip');
      } else if (e.key === '/' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setSearchOpen(true);
        navigate('search');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, setSearchOpen]);

  const [pathPart, queryPart] = route.split('?');
  const params = new URLSearchParams(queryPart || '');
  const isMaintenanceBlocked =
    platformConfig.maintenanceMode &&
    !isSessionAdmin(session) &&
    pathPart !== 'auth' &&
    pathPart !== 'admin';

  const requiresSecurityGate =
    pathPart === 'wallet' &&
    securitySettings.lockWalletAndBets &&
    Boolean(securitySettings.securityPin) &&
    !walletUnlocked;

  const renderScreen = () => {
    if (isMaintenanceBlocked) {
      return (
        <div className="mx-auto max-w-md px-4 py-16">
          <div className="wp-card p-6 text-center space-y-4 sm:p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#EAB308]/35 bg-[#EAB308]/12 text-2xl">
              🛠️
            </div>
            <h1 className="text-xl font-black tracking-tight">
              {lang === 'SW' ? 'Matengenezo ya Mfumo' : 'Scheduled Maintenance'}
            </h1>
            <p className="text-sm leading-relaxed text-[var(--wp-muted)]">
              {platformConfig.maintenanceMessage ||
                (lang === 'SW'
                  ? 'WinPari ipo kwenye matengenezo mafupi kuboresha huduma. Tutarejea punde.'
                  : 'WinPari is undergoing brief scheduled maintenance. We will be back shortly.')}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void refreshSiteConfig()}
                className="min-h-[42px] rounded-xl bg-[#EAB308] px-4 py-2.5 text-xs font-black text-[#231404] transition hover:brightness-105 active:scale-[0.98]"
              >
                {lang === 'SW' ? 'Jaribu Tena' : 'Check Again'}
              </button>
              <button
                type="button"
                onClick={() => navigate('auth?mode=login')}
                className="wp-btn-secondary min-h-[42px] px-4 py-2.5 text-xs"
              >
                {lang === 'SW' ? 'Ingia (Staff/Admin)' : 'Staff Sign In'}
              </button>
            </div>
          </div>
        </div>
      );
    }
    if (pathPart === 'home') return <HomeScreen />;
    if (pathPart === 'live') return <LiveScreen />;
    if (pathPart === 'upcoming') {
      return (
        <UpcomingScreen
          initialSport={params.get('sport') || 'all'}
          initialWindow={params.get('window') || 'all'}
        />
      );
    }
    if (pathPart === 'search') return <SearchScreen />;
    if (pathPart === 'scores') return <SportScoreScreen />;
    if (pathPart === 'betslip') return <BetSlipScreen />;
    if (pathPart === 'my-bets') return <MyBetsScreen />;
    if (pathPart.startsWith('bet/')) return <BetDetailScreen betId={pathPart.slice(4)} />;
    if (pathPart === 'wallet') return <WalletScreen initialTab={params.get('tab') || 'deposit'} />;
    if (pathPart === 'auth') {
      return (
        <AuthScreen
          initialMode={params.get('mode') || 'login'}
          initialPromo={params.get('promo') || ''}
        />
      );
    }
    if (pathPart === 'account') return <AccountScreen />;
    if (pathPart === 'help') return <HelpScreen />;
    if (pathPart === 'agent') return <AgentScreen />;
    if (pathPart === 'kyc') return <KycScreen />;
    if (pathPart === 'aviator') return <AviatorScreen />;
    if (pathPart === 'casino') return <CasinoScreen />;
    if (pathPart.startsWith('casino/')) return <CasinoPlayScreen gameId={pathPart.slice(7)} />;
    if (pathPart === 'virtuals') return <VirtualsScreen />;
    if (pathPart === 'promotions') return <PromotionsScreen />;
    if (pathPart === 'jackpot') return <JackpotScreen />;
    if (pathPart === 'admin') return <AdminScreen />;
    return <HomeScreen />;
  };

  const liveCount = matches.filter((m) => m.status === 'live').length;

  const useSportsShell =
    !isMaintenanceBlocked &&
    (pathPart === '' ||
      pathPart === 'home' ||
      pathPart === 'live' ||
      pathPart === 'upcoming' ||
      pathPart === 'search' ||
      pathPart === 'scores');

  return (
    <div className="min-h-screen bg-[var(--wp-bg)] text-[var(--wp-text)]">
      <BootLoader
        visible={!initialBootDone}
        stage={bootStage}
        lang={lang}
        matchCount={matches.length}
        liveCount={liveCount}
        onSkip={dismissBootLoader}
      />
      <WinPariHeader />
      <TicketStatusTicker />

      <main className="min-h-[calc(100vh-140px)]">
        <div key={pathPart || 'home'} className="wp-page-enter">
          {useSportsShell ? (
            <DesktopSportsShell>{renderScreen()}</DesktopSportsShell>
          ) : (
            renderScreen()
          )}
        </div>
      </main>

      <WinPariBottomBar />

      {/* Global Dialogs */}
      <LeagueBrowserModal />

      <VerifyBetModal
        visible={verifyModalOpen}
        onVerifyCode={verifyBetCode}
        onCopyCode={(code) => {
          navigator.clipboard?.writeText(code);
          showToast(lang === Lang.SW ? `Code imenakiliwa: ${code}` : `Code copied: ${code}`);
        }}
        onDismiss={() => setVerifyModalOpen(false)}
      />

      <ShowOffWinModal
        bet={showOffBet}
        onCopyCode={(code) => {
          navigator.clipboard?.writeText(code);
          showToast(lang === Lang.SW ? `Verify code imenakiliwa: ${code}` : `Verify code copied: ${code}`);
        }}
        onToast={showToast}
        onDismiss={() => setShowOffBet(null)}
      />

      <SecurityGateModal
        visible={requiresSecurityGate}
        lang={lang}
        securitySettings={securitySettings}
        title={lang === Lang.SW ? 'Thibitisha Pochi' : 'Wallet Security'}
        onUnlocked={() => setWalletUnlocked(true)}
        onDismiss={() => setWalletUnlocked(true)}
      />

      {/* Toast Stack */}
      <div className="pointer-events-none fixed bottom-24 left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col items-center gap-2 lg:bottom-8">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className="wp-modal-enter inline-flex max-w-full items-center gap-2 rounded-xl border border-[#00D982]/35 bg-[#101914]/95 px-4 py-2.5 text-center text-xs font-bold text-white shadow-[0_14px_32px_-12px_rgba(0,0,0,0.85)] backdrop-blur-md"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#00D982]" />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <MainRouter />
    </AppProvider>
  );
}

export default App;
