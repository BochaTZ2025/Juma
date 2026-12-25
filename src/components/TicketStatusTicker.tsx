import React from 'react';
import { Radio } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { MatchTimeFormatter } from '../domain/businessLogic';
import { Lang } from '../domain/types';

export const TicketStatusTicker: React.FC = () => {
  const { bets, matches, navigate, lang } = useApp();
  const sw = lang === Lang.SW;

  const openBets = bets.filter((b) => b.status === 'pending');
  if (openBets.length === 0) return null;

  const trackedLegIds = new Set<string>();
  const liveLegMatches = openBets
    .flatMap((b) => b.legs.map((l) => ({ bet: b, leg: l })))
    .filter(({ leg }) => {
      if (trackedLegIds.has(leg.matchId)) return false;
      const m = matches.find((row) => row.id === leg.matchId);
      if (m && m.status === 'live') {
        trackedLegIds.add(leg.matchId);
        return true;
      }
      return false;
    })
    .slice(0, 4);

  if (liveLegMatches.length === 0) return null;

  return (
    <div className="no-print border-b border-[var(--wp-primary)]/20 bg-[var(--wp-surface)]/95 px-3 py-1.5 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] items-center gap-2.5 overflow-x-auto no-scrollbar">
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-extrabold text-[var(--wp-primary)]">
          <Radio size={12} className="animate-pulse text-[var(--wp-live)]" />
          {sw ? 'Tiketi Zako Live:' : 'Live Open Tickets:'}
        </span>
        {liveLegMatches.map(({ bet, leg }) => {
          const m = matches.find((x) => x.id === leg.matchId)!;
          return (
            <button
              key={`${bet.id}-${leg.id}`}
              type="button"
              onClick={() => navigate(`bet/${bet.id}`)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--wp-border)] bg-[var(--wp-card)] px-2.5 py-1 text-[11px] transition hover:border-[var(--wp-primary)]/50"
            >
              <span className="wp-tabular font-bold text-[var(--wp-live)]">
                {MatchTimeFormatter.formatCompactLiveTime(m)}
              </span>
              <span className="font-semibold text-[var(--wp-text)]">
                {m.home.shortName || m.home.name.slice(0, 3)} {m.homeScore}-{m.awayScore}{' '}
                {m.away.shortName || m.away.name.slice(0, 3)}
              </span>
              <span className="font-bold text-[var(--wp-primary)]">({leg.selectionLabel})</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
