import type { ReactNode } from 'react';

interface StatTileProps {
  label: string;
  value: ReactNode;
  unit?: string;
  hint?: string;
  icon?: ReactNode;
  tone?: 'cyan' | 'violet' | 'neutral';
  badge?: ReactNode;
}

const VALUE_TONE: Record<string, string> = {
  cyan: 'text-frost',
  violet: 'text-frost',
  neutral: 'text-frost',
};

const ICON_TONE: Record<string, string> = {
  cyan: 'border-cyan/25 bg-cyan/[0.06] text-cyan',
  violet: 'border-violet/30 bg-violet/[0.08] text-violet-soft',
  neutral: 'border-line bg-white/[0.03] text-mist',
};

export default function StatTile({
  label,
  value,
  unit,
  hint,
  icon,
  tone = 'cyan',
  badge,
}: StatTileProps) {
  return (
    <div className="panel-quiet relative flex h-full flex-col justify-between gap-4 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="hud-label leading-relaxed">{label}</span>
        {icon && (
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center border ${ICON_TONE[tone]}`}>
            {icon}
          </span>
        )}
      </div>
      <div>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span
            className={`font-display text-[1.7rem] font-medium leading-none tracking-tight sm:text-[2rem] ${VALUE_TONE[tone]}`}
          >
            {value}
          </span>
          {unit && <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-mist">{unit}</span>}
        </div>
        {(hint || badge) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] leading-snug text-mist">
            {badge}
            {hint && <span>{hint}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
