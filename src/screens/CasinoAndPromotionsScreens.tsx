import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Crown,
  Gift,
  Heart,
  Info,
  LogIn,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { CasinoAudioManager, type CasinoMusicTrack } from '../audio/casinoSoundEngine';
import { localEngine } from '../data/localEngine';
import { CurrencyConverter, MoneyFormatter } from '../domain/businessLogic';
import { type CasinoGame, type CasinoPlayRecord, Lang } from '../domain/types';
import { useApp } from '../state/AppContext';
import { type CasinoHtmlAsset, CrashGameFrame } from '../components/CrashGameFrame';
import { CasinoSoundPanel } from '../components/CasinoSoundPanel';
import { CasinoFairnessModal } from '../components/CasinoFairnessModal';
import { ResponsibleGamblingPanel } from '../components/ResponsibleGamblingPanel';
import {
  BaccaratGame,
  KenoGame,
  MinesGame,
  PlinkoGame,
  SicBoGame,
  VideoPokerGame,
} from '../components/games/NewCasinoGames';
import { CasinoMyHistorySection } from './casino/CasinoHistoryAndFeed';
import { BannerCarousel } from '../components/BannerCarousel';
import { Footer } from '../components/Footer';
import { WinpariIconMark } from '../components/WinpariBrandLogo';
import { JetXScreen } from './AviatorScreen';

const FAV_KEY = 'winpari_casino_favs_v1';
const RECENT_KEY = 'winpari_casino_recent_v1';

const GAME_HTML_MAP: Record<string, { asset: CasinoHtmlAsset; bg: string; img: string; music: CasinoMusicTrack }> = {
  'cg-golden7': { asset: 'golden777.html', bg: '#090c12', img: '/assets/img_casino_golden7.jpg', music: 'slots' },
  'cg-fruits': { asset: 'fruit-fiesta.html', bg: '#120824', img: '/assets/img_casino_fruits.jpg', music: 'slots' },
  'cg-lion': { asset: 'safari-lion.html', bg: '#160b06', img: '/assets/img_casino_lion.jpg', music: 'safari' },
  'cg-roulette': { asset: 'royal-roulette.html', bg: '#051a14', img: '/assets/img_casino_roulette.jpg', music: 'table' },
  'cg-blackjack': { asset: 'vip-blackjack.html', bg: '#04120e', img: '/assets/img_casino_blackjack.jpg', music: 'table' },
  'cg-wheel': { asset: 'lucky-wheel.html', bg: '#0a0f1e', img: '/assets/img_casino_wheel.jpg', music: 'wheel' },
  'cg-jetx': { asset: 'jetx.html', bg: '#070B19', img: '/assets/img_casino_jetx.jpg', music: 'jetx' },
  'cg-aviator': { asset: 'aviator.html', bg: '#0b0e14', img: '/assets/img_casino_aviator.jpg', music: 'aviator' },
};

const NEW_GAME_IMAGES: Record<string, string> = {
  'cg-mines': '/assets/img_casino_mines.jpg',
  'cg-plinko': '/assets/img_casino_plinko.jpg',
  'cg-baccarat': '/assets/img_casino_baccarat.jpg',
  'cg-sicbo': '/assets/img_casino_sicbo.jpg',
  'cg-keno': '/assets/img_casino_keno.jpg',
  'cg-poker': '/assets/img_casino_poker.jpg',
};

function readStringList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function resolveGameLogo(game: Pick<CasinoGame, 'id' | 'imageUrl'>): string {
  return GAME_HTML_MAP[game.id]?.img || NEW_GAME_IMAGES[game.id] || game.imageUrl || '/assets/img_casino_golden7.jpg';
}

function useLiveCasinoCatalog(fallback: CasinoGame[]) {
  const [catalog, setCatalog] = useState<CasinoGame[]>(fallback);
  const [loading, setLoading] = useState<boolean>(fallback.length === 0);
  useEffect(() => {
    let active = true;
    fetch('/api/casino/catalog')
      .then((r) => r.json())
      .then((d) => {
        if (active && d?.ok && Array.isArray(d.games) && d.games.length > 0) {
          setCatalog(d.games as CasinoGame[]);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  return { catalog, loading };
}

export const CasinoScreen: React.FC = () => {
  const { lang, session, wallet, casinoGames, casinoHistory, navigate, showToast } = useApp();
  const sw = lang === Lang.SW;
  const { catalog, loading } = useLiveCasinoCatalog(casinoGames);
  const [cat, setCat] = useState('ALL');
  const [query, setQuery] = useState('');
  const [favs, setFavs] = useState<string[]>(() => readStringList(FAV_KEY));
  const [recentIds] = useState<string[]>(() => readStringList(RECENT_KEY));
  const [fairOpen, setFairOpen] = useState(false);
  const [verifyInit, setVerifyInit] = useState<{
    gameId?: string;
    serverSeed?: string;
    serverSeedHash?: string;
    clientSeed?: string;
    nonce?: number;
  } | null>(null);
  const [rgOpen, setRgOpen] = useState(false);

  const currency = session?.currency || 'TZS';
  const realBalance = session ? (wallet?.balance ?? 0) : 0;

  useEffect(() => {
    CasinoAudioManager.playMusic('lobby');
    return () => CasinoAudioManager.stopMusic(300);
  }, []);

  const toggleFav = (e: React.MouseEvent, gameId: string) => {
    e.stopPropagation();
    CasinoAudioManager.unlock();
    CasinoAudioManager.playEffect('click');
    setFavs((prev) => {
      const next = prev.includes(gameId) ? prev.filter((id) => id !== gameId) : [...prev, gameId];
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const openGame = (game: CasinoGame) => {
    if (game.maintenanceMode) {
      showToast(`${game.name} is temporarily under maintenance.`);
      return;
    }
    try {
      const nextRecent = [game.id, ...readStringList(RECENT_KEY).filter((x) => x !== game.id)].slice(0, 8);
      localStorage.setItem(RECENT_KEY, JSON.stringify(nextRecent));
    } catch {
      // ignore
    }
    navigate(`casino/${game.id}`);
  };

  const recentGames = useMemo(
    () => recentIds.map((id) => catalog.find((g) => g.id === id && g.active)).filter(Boolean) as CasinoGame[],
    [recentIds, catalog]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((g) => {
      if (!g.active) return false;
      const matchesCat =
        cat === 'ALL'
          ? true
          : cat === 'POPULAR'
            ? Boolean(g.isPopular || g.ribbon === 'POPULAR' || g.ribbon === 'HOT')
            : cat === 'CRASH'
              ? g.category === 'crash'
              : cat === 'SLOTS'
                ? g.category === 'slots'
                : cat === 'LIVE CASINO'
                  ? g.category === 'live' || g.category === 'crash' || g.id === 'cg-roulette' || g.id === 'cg-blackjack' || g.id === 'cg-baccarat'
                  : cat === 'ROULETTE'
                    ? g.id === 'cg-roulette' || g.name.toLowerCase().includes('roulette')
                    : cat === 'BLACKJACK'
                      ? g.id === 'cg-blackjack' || g.name.toLowerCase().includes('blackjack')
                      : cat === 'TABLE GAMES'
                        ? g.category === 'table' || g.id === 'cg-roulette' || g.id === 'cg-blackjack' || g.id === 'cg-baccarat' || g.id === 'cg-sicbo' || g.id === 'cg-poker'
                        : cat === 'FAVOURITES'
                          ? favs.includes(g.id)
                          : cat === 'RECENT'
                            ? recentIds.includes(g.id)
                            : true;
      const matchesSearch =
        !q ||
        g.name.toLowerCase().includes(q) ||
        (g.description || '').toLowerCase().includes(q) ||
        g.provider.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [catalog, cat, query, favs, recentIds]);

  const handleVerifyRecord = (rec: CasinoPlayRecord) => {
    setVerifyInit({
      gameId: rec.gameId,
      serverSeed: rec.serverSeed || '',
      serverSeedHash: rec.serverSeedHash || '',
      clientSeed: rec.clientSeed || '',
      nonce: rec.nonce ?? 1,
    });
    setFairOpen(true);
  };

  return (
    <div className="min-h-screen bg-[var(--wp-bg)] pb-28 text-[var(--wp-text)] lg:pb-10">
      {/* Casino Sub-Header */}
      <div className="border-b border-[var(--wp-border)] bg-gradient-to-r from-[#142019] via-[var(--wp-surface)] to-[var(--wp-surface)]">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-3 py-3 lg:px-5">
          <div className="flex items-center gap-2.5">
            <WinpariIconMark className="h-9 w-9" />
            <div>
              <div className="flex items-center gap-1.5 text-base font-black tracking-tight">
                <span className="text-[var(--wp-text)]">WinPari</span>
                <span className="text-[var(--wp-success-text)]">Casino</span>
              </div>
              <p className="text-[11px] text-[var(--wp-muted)]">
                {sw
                  ? 'Michezo 14 ya ndani yenye uthibitisho wa HMAC-SHA256'
                  : '14 in-house provably fair games · Server-verified payouts'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {session ? (
              <div className="flex items-center gap-2 rounded-xl border border-[var(--wp-primary)]/35 bg-[var(--wp-bg)] px-3 py-1.5">
                <span className="text-xs font-black tabular-nums text-[var(--wp-success-text)]">
                  {MoneyFormatter.money(realBalance, currency)}
                </span>
                <button
                  type="button"
                  onClick={() => navigate('wallet?tab=deposit')}
                  className="wp-btn-primary inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Deposit
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => navigate('auth?mode=login')}
                className="wp-btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs"
              >
                <LogIn className="h-3.5 w-3.5" />
                {sw ? 'Ingia Kucheza' : 'Login to Play'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setVerifyInit(null);
                setFairOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-2.5 text-[11px] font-bold hover:border-[#00D982]/50"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#00D982]" />
              <span className="hidden sm:inline">Fairness</span>
            </button>
            <button
              type="button"
              onClick={() => setRgOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-2.5 text-[11px] font-bold hover:border-amber-400/50"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-[#EAB308]" />
              <span className="hidden sm:inline">18+ Limits</span>
            </button>
            <CasinoSoundPanel compact />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1400px] space-y-4 px-3 pt-4 lg:px-5">
        <BannerCarousel placement="casino" />

        {/* Transparency Notice */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#00D982]/25 bg-[#00D982]/5 px-3.5 py-2 text-[11px] text-[#9BAAA1]">
          <span>
            <strong className="text-white">In-House Provably Fair:</strong> All 14 games run on WinPari&apos;s HMAC-SHA256 server engine (not third-party certified studios).
          </span>
          <button type="button" onClick={() => setFairOpen(true)} className="font-bold text-[#20F59A] underline">
            Verify Seeds
          </button>
        </div>

        {/* Recently Played Rail */}
        {recentGames.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-black text-[var(--wp-muted)]">
              <Clock className="h-3.5 w-3.5 text-[#00D982]" /> Recently Played
            </div>
            <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
              {recentGames.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => openGame(g)}
                  className="flex shrink-0 items-center gap-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-card)] p-2 pr-3 hover:border-[#00D982]/50"
                >
                  <img
                    src={resolveGameLogo(g)}
                    alt={g.name}
                    className="h-9 w-9 rounded-lg object-cover"
                  />
                  <div className="text-left">
                    <div className="text-xs font-black">{g.name}</div>
                    <div className="text-[10px] capitalize text-[var(--wp-muted)]">{g.category}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Weekly Jackpot Shortcut */}
        <button
          type="button"
          onClick={() => navigate('jackpot')}
          className="wp-card-interactive flex w-full items-center justify-between rounded-2xl border-[var(--wp-primary)]/25 bg-gradient-to-r from-[#00D982]/10 via-[var(--wp-card)] to-[var(--wp-surface)] p-4 text-left"
        >
          <div>
            <div className="text-sm font-black text-[var(--wp-success-text)]">Weekly Super Jackpot</div>
            <div className="text-xs text-[var(--wp-muted)]">
              {sw ? 'Bashiri mechi 13/17 za wiki' : 'Predict 13/17 weekly fixtures & win big'}
            </div>
          </div>
          <Crown className="h-5 w-5 text-[var(--wp-gold-text)]" />
        </button>

        {/* Category Tabs + Search Bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
            {[
              { id: 'ALL', label: 'All' },
              { id: 'POPULAR', label: 'Popular' },
              { id: 'CRASH', label: 'Crash' },
              { id: 'SLOTS', label: 'Slots' },
              { id: 'LIVE CASINO', label: 'Live Casino' },
              { id: 'ROULETTE', label: 'Roulette' },
              { id: 'BLACKJACK', label: 'Blackjack' },
              { id: 'TABLE GAMES', label: 'Table Games' },
              { id: 'FAVOURITES', label: `Favourites${favs.length ? ` (${favs.length})` : ''}` },
              { id: 'RECENT', label: 'Recent' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  CasinoAudioManager.unlock();
                  CasinoAudioManager.playEffect('click');
                  setCat(item.id);
                }}
                className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition ${
                  cat === item.id
                    ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)] shadow-sm'
                    : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:border-[var(--wp-primary)]/40 hover:text-[var(--wp-text)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--wp-muted)]" />
            <input
              type="text"
              aria-label="Search casino games"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={sw ? 'Tafuta mchezo...' : 'Search games...'}
              className="wp-input h-10 w-full rounded-xl pl-9 pr-3 text-xs font-medium"
            />
          </div>
        </div>

        {/* Game Grid / Skeletons / Empty State */}
        {loading ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 lg:gap-4" aria-label="Loading games">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-card)]">
                <div className="wp-skeleton aspect-[16/10] w-full" />
                <div className="space-y-2 p-3">
                  <div className="wp-skeleton h-4 w-2/3 rounded" />
                  <div className="wp-skeleton h-3 w-1/3 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="wp-card space-y-3 rounded-2xl p-10 text-center">
            <p className="text-sm font-semibold text-[var(--wp-text)]">No matching games found</p>
            <p className="text-xs text-[var(--wp-muted)]">
              Try another category or clear your search filter to view all available titles.
            </p>
            <button
              type="button"
              onClick={() => {
                setCat('ALL');
                setQuery('');
              }}
              className="wp-btn-secondary inline-flex h-10 items-center rounded-xl px-4 text-xs"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 lg:gap-4">
            {filtered.map((game: CasinoGame) => {
              const isFav = favs.includes(game.id);
              return (
                <div
                  key={game.id}
                  onClick={() => {
                    CasinoAudioManager.unlock();
                    CasinoAudioManager.playEffect('click');
                    openGame(game);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') openGame(game);
                  }}
                  className="wp-card-interactive group relative cursor-pointer overflow-hidden rounded-2xl text-left transition active:scale-[0.985]"
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#080D0B]">
                    <img
                      src={resolveGameLogo(game)}
                      alt={game.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#080D0B]/88 via-transparent to-black/20" />
                    {game.maintenanceMode && (
                      <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                        <Wrench className="h-2.5 w-2.5" /> Maintenance
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => toggleFav(e, game.id)}
                      aria-label={isFav ? `Remove ${game.name} from favourites` : `Add ${game.name} to favourites`}
                      className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur transition hover:bg-black/80"
                    >
                      <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-500 text-rose-500' : 'text-white/80'}`} />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-[var(--wp-text)]">{game.name}</div>
                      <div className="flex items-center gap-1.5 truncate text-[11px] text-[var(--wp-muted)]">
                        <span className="capitalize">{game.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>Fair</span>
                      </div>
                    </div>
                    <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--wp-primary)]/14 px-2.5 text-[11px] font-bold text-[var(--wp-primary)] transition group-hover:bg-[var(--wp-primary)] group-hover:text-[var(--wp-primary-fg)]">
                      <Play className="h-3 w-3 fill-current" />
                      Play
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <CasinoMyHistorySection
          records={casinoHistory}
          currency={currency}
          lang={lang}
          onVerify={handleVerifyRecord}
        />

        <Footer />
      </div>

      <CasinoFairnessModal open={fairOpen} onClose={() => setFairOpen(false)} initialVerify={verifyInit} />
      <ResponsibleGamblingPanel open={rgOpen} onClose={() => setRgOpen(false)} onToast={showToast} />
    </div>
  );
};

export const CasinoPlayScreen: React.FC<{ gameId: string }> = ({ gameId }) => {
  const { lang, session, wallet, casinoGames, casinoHistory, casinoSoundEnabled, navigate, refreshAll, showToast } =
    useApp();
  const { catalog } = useLiveCasinoCatalog(casinoGames);
  const game = catalog.find((g) => g.id === gameId);
  const htmlConfig = GAME_HTML_MAP[gameId];
  const isReactServerGame = ['cg-mines', 'cg-plinko', 'cg-baccarat', 'cg-sicbo', 'cg-keno', 'cg-poker'].includes(
    gameId
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fairOpen, setFairOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [verifyInit, setVerifyInit] = useState<{
    gameId?: string;
    serverSeed?: string;
    serverSeedHash?: string;
    clientSeed?: string;
    nonce?: number;
  } | null>(null);

  const currency = session?.currency || 'TZS';
  const [liveBal, setLiveBal] = useState<number | null>(null);
  const realBalance = liveBal !== null ? liveBal : session ? (wallet?.balance ?? 0) : 0;

  useEffect(() => {
    setLiveBal(null);
  }, [wallet?.balance, session?.userId]);

  useEffect(() => {
    const track: CasinoMusicTrack = htmlConfig?.music || (game?.category === 'table' ? 'table' : 'arcade');
    CasinoAudioManager.playMusic(track);
    return () => {
      CasinoAudioManager.stopAllLoops();
      CasinoAudioManager.stopMusic(250);
    };
  }, [gameId, htmlConfig?.music, game?.category]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageRef.current) {
        await stageRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      showToast('Fullscreen is not supported on this browser.');
    }
  };

  const handleBalanceSync = useCallback(
    (bal: number) => {
      setLiveBal(bal);
      const w = localEngine.getWallet();
      if (w) w.balance = bal;
      void refreshAll();
    },
    [refreshAll]
  );

  const handleOpenFair = (info?: { gameId: string; serverSeedHash?: string; clientSeed?: string; nonce?: number }) => {
    setVerifyInit(info || { gameId });
    setFairOpen(true);
  };

  return (
    <div ref={stageRef} className="min-h-screen bg-[var(--wp-bg)] pb-20 text-[var(--wp-text)]">
      <div className="mx-auto max-w-[1400px] space-y-3 px-2.5 pt-2.5 sm:px-4 lg:px-5">
        <div className="wp-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2.5">
          <button
            type="button"
            onClick={() => navigate('casino')}
            className="wp-btn-secondary inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold"
          >
            <ArrowLeft className="h-4 w-4" />
            Lobby
          </button>

          <div className="flex items-center gap-2">
            <img
              src={game ? resolveGameLogo(game) : htmlConfig?.img || '/assets/img_casino_golden7.jpg'}
              alt={game?.name || 'Casino Game'}
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-lg border border-[var(--wp-border)] object-cover"
            />
            <div>
              <div className="text-sm font-black leading-tight text-[var(--wp-text)]">
                {game?.name || 'WinPari Casino'}
              </div>
              <div className="text-[10px] font-bold text-[#20F59A]">In-House · Provably Fair</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {session ? (
              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--wp-primary)]/35 bg-[var(--wp-bg)] px-2.5 py-1">
                <span className="text-xs font-black tabular-nums text-[var(--wp-success-text)]">
                  {MoneyFormatter.money(realBalance, currency)}
                </span>
                <button
                  type="button"
                  onClick={() => navigate('wallet?tab=deposit')}
                  className="wp-btn-primary rounded-md px-2 py-1 text-[10px]"
                >
                  + Deposit
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => navigate('auth?mode=login')}
                className="wp-btn-primary h-9 rounded-lg px-3 text-xs"
              >
                Login
              </button>
            )}
            <button
              type="button"
              onClick={() => setRulesOpen((v) => !v)}
              aria-label="Game Rules"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)]"
            >
              <Info className="h-4 w-4 text-[var(--wp-muted)]" />
            </button>
            <button
              type="button"
              onClick={() => handleOpenFair({ gameId })}
              aria-label="Provably Fair"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)]"
            >
              <ShieldCheck className="h-4 w-4 text-[#00D982]" />
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Toggle Fullscreen"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)]"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <CasinoSoundPanel compact />
          </div>
        </div>

        {rulesOpen && game?.rulesSummary && (
          <div className="rounded-xl border border-[#00D982]/30 bg-[#101914] p-3 text-xs text-[#9BAAA1]">
            <strong className="text-white">How to Play {game.name}: </strong>
            {game.rulesSummary}
          </div>
        )}

        {game?.maintenanceMode ? (
          <div className="wp-card flex flex-col items-center justify-center gap-2 rounded-2xl p-12 text-center">
            <Wrench className="h-8 w-8 text-amber-400" />
            <div className="text-base font-black">{game.name} is under maintenance</div>
            <p className="text-xs text-[var(--wp-muted)]">Please check back shortly or try another game in the lobby.</p>
          </div>
        ) : isReactServerGame ? (
          <>
            {!session && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
                <span className="font-bold text-amber-200">
                  Sign in to play real-money server-verified {game?.name || 'casino'} rounds.
                </span>
                <button
                  type="button"
                  onClick={() => navigate('auth?mode=login')}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-black text-slate-950"
                >
                  Login / Register
                </button>
              </div>
            )}
            {gameId === 'cg-mines' && (
              <MinesGame onBalanceSync={handleBalanceSync} onOpenFairness={handleOpenFair} />
            )}
            {gameId === 'cg-plinko' && (
              <PlinkoGame onBalanceSync={handleBalanceSync} onOpenFairness={handleOpenFair} />
            )}
            {gameId === 'cg-baccarat' && (
              <BaccaratGame onBalanceSync={handleBalanceSync} onOpenFairness={handleOpenFair} />
            )}
            {gameId === 'cg-sicbo' && (
              <SicBoGame onBalanceSync={handleBalanceSync} onOpenFairness={handleOpenFair} />
            )}
            {gameId === 'cg-keno' && (
              <KenoGame onBalanceSync={handleBalanceSync} onOpenFairness={handleOpenFair} />
            )}
            {gameId === 'cg-poker' && (
              <VideoPokerGame onBalanceSync={handleBalanceSync} onOpenFairness={handleOpenFair} />
            )}
          </>
        ) : gameId === 'cg-jetx' ? (
          <JetXScreen />
        ) : (
          <CrashGameFrame
            assetFileName={htmlConfig?.asset || 'golden777.html'}
            backgroundHex={htmlConfig?.bg || '#090c12'}
            soundEnabled={casinoSoundEnabled}
            className="h-[80vh] min-h-[600px] w-full"
          />
        )}

        <CasinoMyHistorySection
          records={casinoHistory}
          currency={currency}
          lang={lang}
          onVerify={(rec) => {
            setVerifyInit({
              gameId: rec.gameId,
              serverSeed: rec.serverSeed || '',
              serverSeedHash: rec.serverSeedHash || '',
              clientSeed: rec.clientSeed || '',
              nonce: rec.nonce ?? 1,
            });
            setFairOpen(true);
          }}
        />
      </div>

      <CasinoFairnessModal open={fairOpen} onClose={() => setFairOpen(false)} defaultGameId={gameId} initialVerify={verifyInit} />
    </div>
  );
};

export const PromotionsScreen: React.FC = () => {
  const { lang, session, bonusProgress, serverPromos, navigate, refreshAll, showToast } = useApp();
  const sw = lang === Lang.SW;
  const currency = session?.currency || 'USD';
  const promos = localEngine.getPromotions();
  const campaigns = serverPromos.length > 0 ? serverPromos.filter((c) => c.active !== false) : localEngine.getBonusCampaigns();
  const cashback = localEngine.getWeeklyCashbackQuote();

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-3 pt-3 pb-28 lg:pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gift className="h-5 w-5 text-[var(--wp-primary)]" />
          <h1 className="text-lg font-black">{sw ? 'Ofa na Cashback' : 'Promotions & Cashback'}</h1>
        </div>
        <span className="rounded-lg border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/12 px-3 py-1 text-xs font-extrabold text-[var(--wp-primary)]">
          {cashback.pct}% Weekly Cashback
        </span>
      </div>

      <BannerCarousel placement="promotions" />

      {/* Weekly Cashback & Daily Wheel Highlight Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="wp-card space-y-2 rounded-2xl border-[var(--wp-primary)]/30 bg-gradient-to-br from-[#00D982]/12 via-[var(--wp-card)] to-[var(--wp-surface)] p-4">
          <div className="text-xs font-black uppercase text-[var(--wp-success-text)]">Weekly Net-Loss Cashback ({cashback.pct}%)</div>
          <div className="text-base font-black tabular-nums">{MoneyFormatter.money(cashback.cashbackAmount, currency)}</div>
          <p className="text-xs text-[var(--wp-muted)]">
            {cashback.alreadyClaimed
              ? sw ? 'Tayari umedai Cashback ya wiki hii.' : 'Already claimed this week.'
              : cashback.eligible
                ? sw ? 'Inapatikana kudai sasa moja kwa moja kwenye pochi!' : 'Available to claim directly to your wallet!'
                : sw
                  ? `Cheza zaidi wiki hii — kila mchezaji hurejeshewa ${cashback.pct}% ya hasara halisi.`
                  : `Place settled bets this week to earn ${cashback.pct}% net-loss cashback.`}
          </p>
          {cashback.eligible && (
            <button
              type="button"
              onClick={() => {
                try {
                  const amt = localEngine.claimWeeklyCashback();
                  refreshAll();
                  showToast(
                    sw
                      ? `Cashback ${MoneyFormatter.money(amt, currency)} imewekwa!`
                      : `Cashback ${MoneyFormatter.money(amt, currency)} credited!`
                  );
                } catch (err) {
                  showToast(err instanceof Error ? err.message : sw ? 'Hitilafu' : 'Error');
                }
              }}
              className="wp-btn-primary min-h-[38px] rounded-lg px-4 py-1.5 text-xs"
            >
              {sw ? 'Dai Cashback Sasa' : 'Claim Cashback Now'}
            </button>
          )}
        </div>

        <div className="space-y-2 rounded-xl border border-[#EAB308]/35 bg-[#EAB308]/10 p-4">
          <div className="text-xs font-black uppercase text-[var(--wp-gold-text)]">Weekly Super Jackpot</div>
          <div className="text-base font-black">{sw ? 'Shindania Jackpot ya Wiki' : 'Play the Weekly Jackpot'}</div>
          <p className="text-xs text-[var(--wp-muted)]">
            {sw
              ? 'Bashiri mechi 13 au 17 za wiki ushinde mamilioni kwenye Super Jackpot!'
              : 'Predict 13 or 17 weekly fixtures to win massive Super Jackpot prizes!'}
          </p>
          <button
            type="button"
            onClick={() => navigate('jackpot')}
            className="rounded-lg bg-[#EAB308] px-4 py-1.5 text-xs font-black text-[#2D1B06]"
          >
            {sw ? 'Cheza Super Jackpot' : 'Play Super Jackpot'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {promos.map((p) => (
          <div
            key={p.id}
            className="wp-card-interactive overflow-hidden rounded-2xl"
          >
            {p.imageUrl && (
              <div className="relative h-36 bg-black">
                <img src={p.imageUrl} alt={p.title} className="h-full w-full object-cover opacity-85" />
                {p.tag && (
                  <span className="absolute left-3 top-3 rounded-full bg-[#EAB308] px-2.5 py-0.5 text-[10px] font-black text-[#2D1B06]">
                    {p.tag}
                  </span>
                )}
              </div>
            )}
            <div className="p-4 space-y-2">
              <h2 className="text-base font-black">{p.title}</h2>
              {p.subtitle && <p className="text-xs text-[var(--wp-muted)]">{p.subtitle}</p>}
              {p.ctaText && (
                <button
                  type="button"
                  onClick={() => navigate(p.ctaLink || 'home')}
                  className="wp-btn-primary mt-1 min-h-[38px] rounded-lg px-4 py-2 text-xs"
                >
                  {p.ctaText}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="wp-card rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-black">{sw ? 'Code za Bonasi' : 'Active Bonus Codes'}</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {campaigns.map((c) => (
            <div key={c.id} className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface-2)]/70 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-black text-[var(--wp-gold)]">{c.code}</span>
                <span className="font-bold text-[var(--wp-success)]">
                  {c.matchPct}% up to {currency} {MoneyFormatter.intComma(CurrencyConverter.convertFromTzs(c.maxBonus, currency))}
                </span>
              </div>
              <div className="font-bold">{c.title}</div>
              <div className="text-[var(--wp-muted)]">{c.description}</div>
            </div>
          ))}
        </div>

        {bonusProgress.length > 0 && (
          <div className="pt-2 space-y-2">
            <h4 className="text-xs font-bold text-[var(--wp-muted)]">{sw ? 'Rollover Yako' : 'Active Rollover'}</h4>
            {bonusProgress.map((bp) => (
              <div key={bp.id} className="rounded-lg bg-[var(--wp-surface-variant)] p-2.5 text-xs flex justify-between">
                <span className="font-bold">{bp.title}</span>
                <span className="font-black text-[var(--wp-gold)]">
                  {MoneyFormatter.intComma(bp.rolloverCompleted)} / {MoneyFormatter.intComma(bp.rolloverRequired)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <Footer />
    </div>
  );
};
