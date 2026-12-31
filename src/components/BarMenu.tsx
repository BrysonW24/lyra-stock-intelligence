'use client';

import type { LucideIcon } from 'lucide-react';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { ICON } from '@/components/ScreenKit';

/**
 * What the top bar's two panels are made of (mockups/top-bar-v3.html): the bell's and the account picture's. From
 * 640px a panel opens under its button; on a phone the kit's Sheet holds the same rows.
 */

const PHONE = '(max-width: 639px)';
const onWidth = (notify: () => void) => {
  const query = window.matchMedia?.(PHONE);
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
};
/** Whether the bar is a phone's, where a panel is a sheet from the foot of the screen. Null until the browser has measured it. */
export const useOnPhone = () => useSyncExternalStore<boolean | null>(onWidth, () => window.matchMedia?.(PHONE).matches ?? false, () => null);

/** Closes a panel on a press outside `around` or on Escape, which gives the focus back to its button. */
export function useClosesOutside(open: boolean, around: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onPress = (event: MouseEvent) => {
      if (!around.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close();
      around.current?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', onPress);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPress);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, around, close]);
}

/** The panel under a button in the bar. Its button comes just before it, so Tab goes from one into the other. */
export function BarPanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="dialog" aria-label={label} className="absolute right-0 top-[calc(100%+12px)] z-40 max-h-[calc(100dvh-88px)] w-[336px] overflow-y-auto rounded-panel border border-line-strong bg-panel px-[4px] py-[8px] text-left shadow-2xl">
      {children}
    </div>
  );
}

/** Between groups of rows, and never under every row. */
export const MenuLine = () => <div aria-hidden className="mx-[12px] my-[6px] h-px bg-line" />;

type Goes = { href: string; onClick?: () => void } | { href?: never; onClick: () => void };

/** One row: what it is, its state or value where it has one, and an arrow when it opens something. */
export function MenuRow({ icon: Icon, lead, name, second, value, dot = false, arrow = true, open, testId, ...goes }: {
  icon?: LucideIcon;
  /** In place of the icon: the account's own picture. */
  lead?: ReactNode;
  name: string;
  second?: string;
  value?: string;
  /** Something new behind it. */
  dot?: boolean;
  arrow?: boolean;
  /** For a row that opens more rows under itself: whether they are open. */
  open?: boolean;
  testId?: string;
} & Goes) {
  const look = `flex w-full items-center gap-[12px] rounded-control px-[12px] py-[4px] text-left text-body text-ink transition hover:bg-well ${lead ? 'min-h-[60px]' : 'min-h-11'}`;
  const inside = (
    <>
      {lead ?? (Icon ? <Icon aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" /> : null)}
      <span className="min-w-0 flex-1">
        <span className={`block break-words ${lead ? 'font-semibold' : ''}`}>{name}</span>
        {second ? <span className="block text-xs text-ink-3">{second}</span> : null}
      </span>
      {dot ? <span data-testid="unseen-release-row-dot" aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-accent" /> : null}
      {value ? <span className="shrink-0 text-sub text-ink-3">{value}</span> : null}
      {arrow ? <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className={`shrink-0 text-ink-3 transition ${open ? 'rotate-90' : ''}`} /> : null}
    </>
  );
  if (goes.href !== undefined) {
    return <Link href={goes.href} onClick={goes.onClick} data-testid={testId} className={look}>{inside}</Link>;
  }
  return <button type="button" onClick={goes.onClick} aria-expanded={open} data-testid={testId} className={look}>{inside}</button>;
}
