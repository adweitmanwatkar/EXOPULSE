import type { ReactNode } from 'react';

type Tone = 'cyan' | 'violet' | 'amber' | 'green' | 'muted' | 'blue';

const TONES: Record<Tone, string> = {
  cyan: 'border-cyan/35 bg-cyan/[0.08] text-cyan-soft',
  violet: 'border-violet/45 bg-violet/[0.12] text-violet-soft',
  amber: 'border-amber-300/35 bg-amber-300/[0.08] text-amber-200',
  green: 'border-emerald-300/30 bg-emerald-300/[0.08] text-emerald-200',
  muted: 'border-line bg-white/[0.025] text-mist',
  blue: 'border-stellar/35 bg-stellar/[0.08] text-[#A8CCFF]',
};

const DOTS: Record<Tone, string> = {
  cyan: 'bg-cyan',
  violet: 'bg-violet-soft',
  amber: 'bg-amber-300',
  green: 'bg-emerald-300',
  muted: 'bg-mist/60',
  blue: 'bg-stellar',
};

interface BadgeProps {
  children: ReactNode;
  tone?: Tone;
  dot?: boolean;
  pulse?: boolean;
  className?: string;
}

export default function Badge({
  children,
  tone = 'muted',
  dot = false,
  pulse = false,
  className = '',
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-1 font-mono text-[9px] font-medium uppercase leading-none tracking-[0.16em] ${TONES[tone]} ${className}`}
    >
      {dot && (
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOTS[tone]} ${pulse ? 'animate-pulse-soft' : ''}`}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}
