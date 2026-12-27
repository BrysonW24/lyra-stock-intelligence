import type { ReactNode } from 'react';

export const CARD = 'terminal-panel min-w-0 rounded-panel p-[16px]';

/** A card with its title and a quiet line under it, and what it holds: the version 3 drawings' .card, h2 and .more. */
export function TitledCard({ title, label = title, more, className = '', children }: { title: string; label?: string; more?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className={`${CARD} ${className}`}>
      <h2 className="text-body font-[650] text-ink">{title}</h2>
      {more ? <p className="mt-[2px] text-sub text-ink-2">{more}</p> : null}
      <div className="mt-[12px]">{children}</div>
    </section>
  );
}
