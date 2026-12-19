import type { ReactNode } from 'react';

interface PanelProps {
  children: ReactNode;
  className?: string;
  title?: string;
  kicker?: string;
  actions?: ReactNode;
  accent?: 'cyan' | 'violet' | 'none';
  padded?: boolean;
}

export default function Panel({
  children,
  className = '',
  title,
  kicker,
  actions,
  accent = 'cyan',
  padded = true,
}: PanelProps) {
  const headerRule =
    accent === 'violet'
      ? 'from-violet/70'
      : accent === 'cyan'
        ? 'from-cyan/70'
        : 'from-line';
  return (
    <section className={`panel ${className}`}>
      {(title || kicker || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="min-w-0">
            {kicker && <div className="hud-label mb-1.5">{kicker}</div>}
            {title && (
              <h2 className="font-display text-lg font-medium tracking-tight text-frost sm:text-xl">
                {title}
              </h2>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          <span
            className={`pointer-events-none absolute bottom-0 left-0 h-px w-24 bg-gradient-to-r ${headerRule} to-transparent`}
            aria-hidden="true"
          />
        </header>
      )}
      <div className={padded ? 'p-5 sm:p-6' : ''}>{children}</div>
    </section>
  );
}
