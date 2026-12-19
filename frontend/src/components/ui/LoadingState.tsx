interface LoadingStateProps {
  label?: string;
  rows?: number;
  compact?: boolean;
}

export default function LoadingState({
  label = 'Loading data',
  rows = 4,
  compact = false,
}: LoadingStateProps) {
  return (
    <div className={`flex flex-col gap-3 ${compact ? 'py-4' : 'py-8'}`} role="status" aria-live="polite">
      <div className="flex items-center gap-2.5 font-mono text-[10px] uppercase tracking-[0.2em] text-mist">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border border-cyan/25 border-t-cyan" aria-hidden="true" />
        {label}
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, index) => (
          <div
            key={index}
            className="h-10 animate-pulse border border-line/60 bg-white/[0.025]"
            style={{ animationDelay: `${index * 120}ms`, opacity: 1 - index * 0.12 }}
          />
        ))}
      </div>
    </div>
  );
}
