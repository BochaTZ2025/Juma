import React from 'react';
import {
  Calendar,
  Clock,
  Crown,
  Flame,
  Gamepad2,
  Plane,
  Radio,
  Shield,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  QUICK_FILTER_ACCENT_OPTIONS,
  type QuickFilterAccentKey,
  type QuickFilterIconKey,
} from '../domain/quickFilterStrip';

export function renderQuickFilterIcon(icon: QuickFilterIconKey, className: string): React.ReactElement {
  switch (icon) {
    case 'flame':
      return <Flame className={className} />;
    case 'trophy':
      return <Trophy className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'radio':
      return <Radio className={className} />;
    case 'clock':
      return <Clock className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'target':
      return <Target className={className} />;
    case 'calendar':
      return <Calendar className={className} />;
    case 'gamepad':
      return <Gamepad2 className={className} />;
    case 'plane':
      return <Plane className={className} />;
    case 'crown':
      return <Crown className={className} />;
    case 'trending':
      return <TrendingUp className={className} />;
    case 'shield':
      return <Shield className={className} />;
    default:
      return <Flame className={className} />;
  }
}

export function getQuickFilterAccentClass(accent: QuickFilterAccentKey): string {
  return QUICK_FILTER_ACCENT_OPTIONS.find((a) => a.id === accent)?.textClass ?? 'text-[var(--wp-primary)]';
}
