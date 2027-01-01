import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { RailRoom } from '@/components/RailRoom';
import { PageHeader } from '@/components/ScreenKitForms';
import { SKELETON } from '@/components/phone/Figure';

/** Grey blocks, top to bottom: each one's height in pixels and its width, as the version 3 drawings measure them. */
export type OutlineLines = ReadonlyArray<readonly [height: number, width: string]>;

/** A row of a list: as tall as the row that takes its place. */
export const OUTLINE_ROW = [52, '100%'] as const;

export function OutlineBlock({ height, width = '100%' }: { height: number; width?: string }) {
  return <span aria-hidden data-skeleton className={`block ${SKELETON}`} style={{ height, width }} />;
}

/** `tiles` is for a card of small charts, two across, under its first lines. */
export function OutlineCard({ lines, tiles }: { lines: OutlineLines; tiles?: { count: number; height: number } }) {
  return (
    <div aria-hidden data-outline="card" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
      {lines.map(([height, width], at) => <OutlineBlock key={at} height={height} width={width} />)}
      {tiles ? (
        <div className="grid grid-cols-2 gap-[8px]">
          {Array.from({ length: tiles.count }, (_, at) => <OutlineBlock key={at} height={tiles.height} />)}
        </div>
      ) : null}
    </div>
  );
}

export function OutlineChips({ widths }: { widths: readonly string[] }) {
  return (
    <div aria-hidden data-outline="chips" className="flex gap-[8px]">
      {widths.map((width, at) => <OutlineBlock key={at} height={44} width={width} />)}
    </div>
  );
}

/** The line under a page's name when only the read can write it: its room, so the page does not move when it comes. */
export function OutlineWords() {
  return <span aria-hidden data-skeleton className={`my-[3px] block h-[14px] w-[160px] ${SKELETON}`} />;
}

/**
 * The app's frame while a page is fetched. The page draws the header, so this keeps only its height and the logo, as
 * src/app/loading.tsx does.
 */
export function LoadingFrame({ children }: { children: ReactNode }) {
  return (
    <RailRoom testId="explore-loading" className="min-h-screen bg-ground text-ink">
      <div className="glass-chrome sticky top-0 z-20 border-b border-line" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-[64px] items-center gap-[12px] px-[16px] sm:h-14 sm:px-3 md:px-5 lg:group-data-[rail=no]/rail:h-[64px] lg:group-data-[rail=no]/rail:px-[16px]">
          <BrandLogo size={32} />
          <span aria-hidden data-skeleton className={`block h-11 flex-1 ${SKELETON}`} />
          <span aria-hidden data-skeleton className={`block h-11 w-11 ${SKELETON} !rounded-full`} />
        </div>
      </div>
      <main aria-busy="true" className="mx-auto w-full max-w-[1120px] px-[16px] py-[12px] md:px-[24px] md:py-4">{children}</main>
    </RailRoom>
  );
}

/**
 * An Explore page while it is fetched, as the version 3 drawings have it: its own name and Back from the first moment,
 * over grey outlines in the shape of what is coming, so nothing jumps. `narrow` is for a page that keeps to the middle until 1280,
 * and `backHref` for one opened from another page. `followsText` is for a page whose words grow with the reader's text
 * size, so its name is as big from the first moment.
 */
export function ExploreLoading({ title, sub, narrow = false, backHref = '/', followsText, children }: { title: string; sub: ReactNode; narrow?: boolean; backHref?: string; followsText?: boolean; children: ReactNode }) {
  return (
    <LoadingFrame>
      <div data-follows-text={followsText ? '' : undefined} className={`space-y-[12px] ${narrow ? 'mx-auto max-w-3xl xl:max-w-none' : ''}`}>
        <PageHeader title={title} sub={sub} backHref={backHref} />
        <p role="status" className="sr-only">Loading the page</p>
        <LoadingWatchdog />
        {children}
      </div>
    </LoadingFrame>
  );
}
