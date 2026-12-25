import React from 'react';

export const PageHeader: React.FC<{
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
}> = ({ icon, title, subtitle, actions, badge }) => (
  <div className="wp-card flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
    <div className="flex min-w-0 items-center gap-3">
      {icon && (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--wp-primary)]/25 bg-[var(--wp-primary)]/12 text-[var(--wp-primary)]">
          {icon}
        </div>
      )}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="truncate text-lg font-black tracking-tight text-[var(--wp-text)] sm:text-xl">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[var(--wp-muted)]">{subtitle}</p>
        )}
      </div>
    </div>
    {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const SectionTitle: React.FC<{
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ icon, title, subtitle, action }) => (
  <div className="flex items-center justify-between gap-3">
    <div className="flex min-w-0 items-center gap-2">
      {icon && <span className="shrink-0 text-[var(--wp-primary)]">{icon}</span>}
      <div className="min-w-0">
        <h2 className="truncate text-sm font-extrabold tracking-tight text-[var(--wp-text)] sm:text-base">
          {title}
        </h2>
        {subtitle && <p className="truncate text-[11px] text-[var(--wp-muted)]">{subtitle}</p>}
      </div>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  accent?: 'emerald' | 'amber' | 'red' | 'neutral';
}> = ({ label, value, hint, icon, accent = 'emerald' }) => {
  const valueTone =
    accent === 'emerald'
      ? 'text-[var(--wp-primary)]'
      : accent === 'amber'
        ? 'text-[var(--wp-warning-text)]'
        : accent === 'red'
          ? 'text-[var(--wp-error-text)]'
          : 'text-[var(--wp-text)]';

  return (
    <div className="wp-card p-3.5 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--wp-muted)]">
          {label}
        </span>
        {icon && <span className="text-[var(--wp-muted)]">{icon}</span>}
      </div>
      <div className={`wp-tabular mt-1.5 text-lg font-black tracking-tight sm:text-xl ${valueTone}`}>
        {value}
      </div>
      {hint && <div className="mt-0.5 text-[11px] text-[var(--wp-muted)]">{hint}</div>}
    </div>
  );
};

export const EmptyStateCard: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="wp-card flex flex-col items-center justify-center px-6 py-10 text-center">
    {icon && (
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--wp-border)] bg-[var(--wp-surface-variant)] text-[var(--wp-primary)]">
        {icon}
      </div>
    )}
    <h3 className="text-sm font-extrabold text-[var(--wp-text)]">{title}</h3>
    {description && (
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--wp-muted)]">{description}</p>
    )}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const SegmentedTabs: React.FC<{
  items: Array<{ id: string; label: string; badge?: string | number }>;
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}> = ({ items, activeId, onChange, className = '' }) => (
  <div
    className={`inline-flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-[var(--wp-border)] bg-[var(--wp-surface)] p-1 ${className}`}
  >
    {items.map((item) => {
      const active = item.id === activeId;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onChange(item.id)}
          className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
            active
              ? 'bg-[var(--wp-primary)] text-[var(--wp-primary-fg)] shadow-sm'
              : 'text-[var(--wp-muted)] hover:bg-[var(--wp-surface-variant)] hover:text-[var(--wp-text)]'
          }`}
        >
          <span>{item.label}</span>
          {item.badge !== undefined && (
            <span
              className={`wp-tabular rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                active
                  ? 'bg-black/15 text-[var(--wp-primary-fg)]'
                  : 'bg-[var(--wp-surface-variant)] text-[var(--wp-muted)]'
              }`}
            >
              {item.badge}
            </span>
          )}
        </button>
      );
    })}
  </div>
);
