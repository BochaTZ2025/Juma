import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  Gift,
  LogIn,
  Play,
  Plus,
  Search,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { localEngine } from '../data/localEngine';
import { CurrencyConverter, MoneyFormatter } from '../domain/businessLogic';
import { type CasinoGame, Lang } from '../domain/types';
import { useApp } from '../state/AppContext';
import { type CasinoHtmlAsset, CrashGameFrame } from '../components/CrashGameFrame';
import { CasinoMyHistorySection } from './casino/CasinoHistoryAndFeed';
import { Footer } from '../components/Footer';
import { WinpariIconMark } from '../components/WinpariBrandLogo';

const GAME_HTML_MAP: Record<string, { asset: CasinoHtmlAsset; bg: string; img: string }> = {
  'cg-golden7': { asset: 'golden777.html', bg: '#090c12', img: '/assets/img_casino_golden7.jpg' },
  'cg-fruits': { asset: 'fruit-fiesta.html', bg: '#120824', img: '/assets/img_casino_fruits.jpg' },
  'cg-lion': { asset: 'safari-lion.html', bg: '#160b06', img: '/assets/img_casino_lion.jpg' },
  'cg-roulette': { asset: 'royal-roulette.html', bg: '#051a14', img: '/assets/img_casino_roulette.jpg' },
  'cg-blackjack': { asset: 'vip-blackjack.html', bg: '#04120e', img: '/assets/img_casino_blackjack.jpg' },
  'cg-wheel': { asset: 'lucky-wheel.html', bg: '#0a0f1e', img: '/assets/img_casino_wheel.jpg' },
  'cg-jetx': { asset: 'jetx.html', bg: '#070B19', img: '/assets/img_casino_jetx.jpg' },
  'cg-aviator': { asset: 'aviator.html', bg: '#0b0e14', img: '/assets/img_casino_aviator.jpg' },
};

function resolveGameLogo(game: Pick<CasinoGame, 'id' | 'imageUrl'>): string {
  return GAME_HTML_MAP[game.id]?.img || game.imageUrl || '/assets/img_casino_golden7.jpg';
}

function ribbonClass(ribbon?: string): string {
  switch (ribbon) {
    case 'HOT':
      return 'bg-[#10e682] text-[#0b0c0d]';
    case 'POPULAR':
      return 'bg-[#16A34A] text-white';
    case 'NEW':
      return 'bg-[#EAB308] text-[#2D1B06]';
    case 'ALL':
      return 'bg-[#16A34A] text-white';
    default:
      return 'bg-black/75 text-[#FDE047] border border-[#EAB308]/40';
  }
}

export const CasinoScreen: React.FC = () => {
  const { lang, session, wallet, casinoGames, casinoHistory, navigate, casinoSoundEnabled, toggleCasinoSound } = useApp();
  const sw = lang === Lang.SW;
  const [cat, setCat] = useState('ALL');
  const [query, setQuery] = useState('');

  const currency = session?.currency || 'USD';
  const realBalance = session ? (wallet?.balance ?? 0) : 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return casinoGames.filter((g) => {
      if (!g.active) return false;
      const matchesCat =
        cat === 'ALL'
          ? true
          : cat === 'HOT'
            ? g.ribbon === 'HOT'
            : cat === 'POPULAR'
              ? g.ribbon === 'POPULAR'
              : cat === 'NEW'
                ? g.ribbon === 'NEW'
                : cat === 'SLOTS'
                  ? g.category === 'slots'
                  : cat === 'TABLE'
                    ? g.category === 'table' || g.category === 'live'
                    : cat === 'CRASH'
                      ? g.category === 'crash'
                      : true;
      const matchesSearch =
        !q ||
        g.name.toLowerCase().includes(q) ||
        (g.description || '').toLowerCase().includes(q) ||
        g.provider.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [casinoGames, cat, query]);

  return (
    <div className="min-h-screen bg-[var(--wp-bg)] pb-24 text-[var(--wp-text)] lg:pb-10">
      {/* Casino Sub-Header */}
      <div className="border-b border-[var(--wp-border)] bg-[var(--wp-surface)]">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-3 py-3 lg:px-5">
          <div className="flex items-center gap-2.5">
            <WinpariIconMark className="h-9 w-9" />
            <div>
              <div className="flex items-center gap-1.5 text-base font-black tracking-tight">
                <span className="text-[var(--wp-text)]">WinPari</span>
                <span className="text-[var(--wp-success-text)]">Casino</span>
              </div>
              <p className="text-[11px] text-[var(--wp-muted)]">
                {sw ? 'Cheza kwa salio halisi la akaunti yako' : 'Real-money slots, table & crash games'}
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
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 text-[11px] font-bold text-white transition hover:bg-[#15803D]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Deposit
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => navigate('auth?mode=login')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 text-xs font-bold text-white transition hover:bg-[#15803D]"
              >
                <LogIn className="h-3.5 w-3.5" />
                {sw ? 'Ingia Kucheza' : 'Login to Play'}
              </button>
            )}
            <button
              type="button"
              onClick={toggleCasinoSound}
              aria-label="Toggle Casino Sound"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-text)] transition hover:border-[var(--wp-primary)]"
            >
              {casinoSoundEnabled ? (
                <Volume2 className="h-4 w-4 text-[var(--wp-success-text)]" />
              ) : (
                <VolumeX className="h-4 w-4 text-[var(--wp-muted)]" />
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1400px] space-y-4 px-3 pt-4 lg:px-5">
        {/* Weekly Jackpot Shortcut */}
        <button
          type="button"
          onClick={() => navigate('jackpot')}
          className="flex w-full items-center justify-between rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-3.5 text-left transition hover:border-[var(--wp-primary)]"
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
            {['ALL', 'HOT', 'POPULAR', 'NEW', 'SLOTS', 'TABLE', 'CRASH'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCat(c)}
                className={`h-9 shrink-0 rounded-lg px-3.5 text-xs font-bold tracking-wide transition ${
                  cat === c
                    ? 'bg-[var(--wp-primary)] text-white'
                    : 'border border-[var(--wp-border)] bg-[var(--wp-surface)] text-[var(--wp-muted)] hover:text-[var(--wp-text)]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--wp-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={sw ? 'Tafuta mchezo...' : 'Search games...'}
              className="h-9 w-full rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface)] pl-9 pr-3 text-xs font-semibold text-[var(--wp-text)] placeholder:text-[var(--wp-muted)] focus:border-[var(--wp-primary)] focus:outline-none"
            />
          </div>
        </div>

        {/* 2 columns mobile, 3 columns tablet, 4 columns desktop */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 lg:gap-4">
          {filtered.map((game: CasinoGame) => (
            <button
              key={game.id}
              type="button"
              onClick={() => navigate(`casino/${game.id}`)}
              className="group overflow-hidden rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-[var(--wp-primary)]"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0b0e14]">
                <img
                  src={resolveGameLogo(game)}
                  alt={game.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/15" />
                {game.ribbon && (
                  <span
                    className={`absolute left-2 top-2 rounded-md px-2 py-0.5 text-[11px] font-black tracking-wide ${ribbonClass(
                      game.ribbon
                    )}`}
                  >
                    {game.ribbon}
                  </span>
                )}
                {game.rtp && (
                  <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-bold text-emerald-300 tabular-nums">
                    {game.rtp}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-black text-[var(--wp-text)]">{game.name}</div>
                  <div className="truncate text-[11px] text-[var(--wp-muted)]">{game.provider}</div>
                </div>
                <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#16A34A]/15 px-2.5 text-[11px] font-extrabold text-[var(--wp-success-text)] transition group-hover:bg-[#16A34A] group-hover:text-white">
                  <Play className="h-3 w-3 fill-current" />
                  Play
                </span>
              </div>
            </button>
          ))}
        </div>

        {casinoHistory.length > 0 && (
          <CasinoMyHistorySection records={casinoHistory} currency={currency} lang={lang} />
        )}

        <Footer />
      </div>
    </div>
  );
};

export const CasinoPlayScreen: React.FC<{ gameId: string }> = ({ gameId }) => {
  const { lang, session, wallet, casinoGames, casinoHistory, casinoSoundEnabled, toggleCasinoSound, navigate } = useApp();
  const game = casinoGames.find((g) => g.id === gameId);
  const htmlConfig = GAME_HTML_MAP[gameId] || {
    asset: 'golden777.html' as CasinoHtmlAsset,
    bg: '#090c12',
    img: '/assets/img_casino_golden7.jpg',
  };
  const currency = session?.currency || 'USD';
  const realBalance = session ? (wallet?.balance ?? 0) : 0;

  return (
    <div className="min-h-screen bg-[var(--wp-bg)] pb-20 text-[var(--wp-text)]">
      <div className="mx-auto max-w-[1400px] space-y-3 px-2.5 pt-2.5 sm:px-4 lg:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] px-3 py-2.5">
          <button
            type="button"
            onClick={() => navigate('casino')}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#EAB308] px-3 text-xs font-black text-[#2D1B06] transition hover:bg-yellow-400"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Lobby
          </button>

          <div className="flex items-center gap-2">
            <img
              src={game ? resolveGameLogo(game) : htmlConfig.img}
              alt={game?.name || 'Casino Game'}
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-lg border border-[var(--wp-border)] object-cover"
            />
            <span className="text-sm font-black tracking-wide text-[var(--wp-text)]">
              {game?.name || 'WinPari Casino'}
            </span>
            {game?.rtp && (
              <span className="rounded-md bg-[#16A34A]/15 px-2 py-0.5 text-[11px] font-bold text-[var(--wp-success-text)] tabular-nums">
                {game.rtp}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {session ? (
              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--wp-primary)]/35 bg-[var(--wp-bg)] px-2.5 py-1">
                <span className="text-xs font-black tabular-nums text-[var(--wp-success-text)]">
                  {MoneyFormatter.money(realBalance, currency)}
                </span>
                <button
                  type="button"
                  onClick={() => navigate('wallet?tab=deposit')}
                  className="rounded-md bg-[#16A34A] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-[#15803D]"
                >
                  + Deposit
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => navigate('auth?mode=login')}
                className="h-9 rounded-lg bg-[#16A34A] px-3 text-xs font-bold text-white hover:bg-[#15803D]"
              >
                Login
              </button>
            )}
            <button
              type="button"
              onClick={toggleCasinoSound}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] px-3 text-xs font-bold text-[var(--wp-text)]"
            >
              {casinoSoundEnabled ? (
                <>
                  <Volume2 className="h-4 w-4 text-[var(--wp-success-text)]" />
                  Sound ON
                </>
              ) : (
                <>
                  <VolumeX className="h-4 w-4 text-[var(--wp-muted)]" />
                  Muted
                </>
              )}
            </button>
          </div>
        </div>

        <CrashGameFrame
          assetFileName={htmlConfig.asset}
          backgroundHex={htmlConfig.bg}
          soundEnabled={casinoSoundEnabled}
          className="h-[80vh] min-h-[600px] w-full"
        />

        {casinoHistory.length > 0 && (
          <CasinoMyHistorySection records={casinoHistory} currency={currency} lang={lang} />
        )}
      </div>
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
    <div className="mx-auto max-w-5xl space-y-4 px-3 pt-3 pb-24 lg:pb-10">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Gift className="h-5 w-5 text-[var(--wp-gold-text)]" />
          <h1 className="text-lg font-black">{sw ? 'Ofa na Cashback' : 'Promotions & Cashback'}</h1>
        </div>
        <span className="rounded-lg bg-[#EAB308]/15 px-3 py-1 text-xs font-black text-[var(--wp-gold-text)]">
          {cashback.pct}% Weekly Cashback
        </span>
      </div>

      {/* Weekly Cashback & Daily Wheel Highlight Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-[#16A34A]/35 bg-[#16A34A]/10 p-4">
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
              className="rounded-lg bg-[#16A34A] px-4 py-1.5 text-xs font-extrabold text-white"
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
            className="overflow-hidden rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] shadow-sm"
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
                  className="mt-1 rounded-lg bg-[var(--wp-primary)] px-4 py-2 text-xs font-extrabold text-white"
                >
                  {p.ctaText}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-4 space-y-3">
        <h3 className="text-sm font-black">{sw ? 'Code za Bonasi' : 'Active Bonus Codes'}</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {campaigns.map((c) => (
            <div key={c.id} className="rounded-xl border border-[var(--wp-border)] bg-[var(--wp-bg)] p-3 text-xs space-y-1">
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
