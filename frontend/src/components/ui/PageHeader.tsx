import type { ReactNode } from 'react';

interface PageHeaderProps {
  module: string;
  title: string;
  description: string;
  actions?: ReactNode;
  meta?: ReactNode;
}

export default function PageHeader({ module, title, description, actions, meta }: PageHeaderProps) {
  return (
    <header className="mb-8 flex flex-col gap-6 lg:mb-10 lg:flex-row lg:items-end lg:justify-between">
      <div className="max-w-3xl">
        <div className="mb-3 flex items-center gap-3">
          <span className="h-px w-8 bg-gradient-to-r from-cyan to-transparent" aria-hidden="true" />
          <span className="hud-label text-cyan-soft/80">{module}</span>
        </div>
        <h1 className="font-display text-3xl font-medium leading-[1.05] tracking-[-0.025em] text-frost sm:text-4xl lg:text-[2.9rem]">
          {title}
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-mist sm:text-[15px]">{description}</p>
      </div>
      {(actions || meta) && (
        <div className="flex shrink-0 flex-col gap-3 lg:items-end">
          {meta}
          {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
        </div>
      )}
    </header>
  );
}
