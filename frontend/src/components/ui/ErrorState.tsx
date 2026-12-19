import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
}

export default function ErrorState({
  title = 'Data link interrupted',
  message,
  onRetry,
  retryLabel = 'Retry request',
  compact = false,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-start gap-4 border border-amber-300/20 bg-amber-300/[0.035] sm:flex-row sm:items-center sm:justify-between ${
        compact ? 'px-4 py-3.5' : 'px-5 py-5'
      }`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" aria-hidden="true" />
        <div>
          <div className="font-display text-sm font-medium text-frost">{title}</div>
          <p className="mt-1 text-[13px] leading-relaxed text-mist">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-secondary shrink-0 px-3.5 py-2 text-[10px]">
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          {retryLabel}
        </button>
      )}
    </div>
  );
}
