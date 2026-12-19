import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  message: string;
  action?: ReactNode;
}

export default function EmptyState({ icon, title, message, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      {icon && (
        <span className="flex h-12 w-12 items-center justify-center border border-line bg-white/[0.025] text-mist">
          {icon}
        </span>
      )}
      <h3 className="font-display text-lg font-medium text-frost">{title}</h3>
      <p className="max-w-md text-sm leading-relaxed text-mist">{message}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
