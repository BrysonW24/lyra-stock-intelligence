'use client';

import { useEffect, useRef, useSyncExternalStore, type ReactNode, type Ref } from 'react';
import { ChevronLeft } from 'lucide-react';
import { TextAction } from '@/components/ScreenKit';

const LAPTOP = '(min-width: 1280px)';
function watchWidth(changed: () => void) {
  const query = window.matchMedia?.(LAPTOP);
  query?.addEventListener?.('change', changed);
  return () => query?.removeEventListener?.('change', changed);
}

/** Whether there is room for a setup question's screens side by side. Setup is drawn in the browser alone, so it is known at once. */
export function useLaptop(): boolean {
  return useSyncExternalStore(watchWidth, () => window.matchMedia?.(LAPTOP)?.matches ?? false, () => false);
}

/** A screen that takes another's place moves the focus to its own title. `shown` names the screen. */
export function useTitleFocus(shown: string | number): Ref<HTMLHeadingElement> {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView?.({ block: 'nearest' });
  }, [shown]);
  return title;
}

/**
 * One question from Finish setting up, as onboarding-money-v3.html and onboarding-strategy-v3.html draw it: how far
 * along it is ("1 of 2" and a 4px bar a screen), Close, then the screen's own title and cards. The page owns saving,
 * failure and the return to Home. `back` is for a screen with one before it. `step` is left out by a list opened from an
 * answer, which has a title and Back of its own.
 */
export function SetupScreen({ label, step, of, done = false, back, close, saving, wide = false, children }: {
  /** What a screen reader calls the bars ("Your money"). */
  label: string;
  step?: number;
  of?: number;
  /** Every question is answered: the bars are full and the words are "Done". */
  done?: boolean;
  back?: () => void;
  close?: () => void;
  saving?: boolean;
  /** Two columns on a laptop, so the screen is 960px there. */
  wide?: boolean;
  children: ReactNode;
}) {
  const total = of ?? 0;
  const at = done ? total : (step ?? 0);
  return (
    <div className={`mx-auto w-full max-w-xl px-[16px] pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(8px,env(safe-area-inset-top))] text-ink ${wide ? 'xl:max-w-[960px]' : ''}`}>
      {step === undefined ? null : (
        <div className="mb-[8px] flex min-h-11 items-center gap-[12px]">
          {back ? (
            <button type="button" aria-label="Back" disabled={saving} onClick={back} className="-ml-[12px] -mr-[12px] grid h-11 w-11 shrink-0 place-items-center text-ink-2">
              <ChevronLeft size={20} aria-hidden />
            </button>
          ) : null}
          <div role="progressbar" aria-label={label} aria-valuemin={1} aria-valuemax={total} aria-valuenow={at} aria-valuetext={done ? 'Done' : `${at} of ${total}`} className="flex min-w-0 flex-1 items-center gap-[8px]">
            <span aria-hidden className="shrink-0 whitespace-nowrap text-small tabular-nums text-ink-3">{done ? 'Done' : `${at} of ${total}`}</span>
            {Array.from({ length: total }, (_, bar) => (
              <span key={bar} aria-hidden data-setup-bar={bar < at ? 'on' : 'off'} className={`h-[4px] flex-1 rounded-full ${bar < at ? 'bg-blue' : 'bg-track'}`} />
            ))}
          </div>
          {close ? <TextAction label="Close" onClick={close} disabled={saving} /> : null}
        </div>
      )}
      <fieldset disabled={saving} className="grid min-w-0 gap-[12px]">{children}</fieldset>
    </div>
  );
}

/** A setup screen's title at 20px with its quiet lines under it. */
export function SetupTitle({ title, titleRef, children }: { title: string; titleRef?: Ref<HTMLHeadingElement>; children?: ReactNode }) {
  return (
    <div>
      <h1 tabIndex={-1} ref={titleRef} className="text-title font-bold leading-[1.15] tracking-[-0.01em] outline-none">{title}</h1>
      {children ? <p className="mt-[2px] text-sub text-ink-3">{children}</p> : null}
    </div>
  );
}

/**
 * A card of a setup screen: its title, one quiet line, then what it holds. Rows go to the card's edges, so anything else
 * brings its own 16px sides. `main` is the card whose title is the screen's own.
 */
export function SetupCard({ title, titleId, titleRef, main = false, sub, end, children }: {
  title: string;
  titleId?: string;
  titleRef?: Ref<HTMLHeadingElement>;
  main?: boolean;
  sub?: string;
  /** One small action beside the title. */
  end?: ReactNode;
  children: ReactNode;
}) {
  const Title = main ? 'h1' : 'h2';
  return (
    <section aria-label={titleId ? undefined : title} aria-labelledby={titleId} className="terminal-panel overflow-hidden rounded-panel">
      <div className="flex flex-wrap items-center justify-between gap-x-[12px] px-[16px] pt-[12px]">
        <Title id={titleId} ref={titleRef} tabIndex={main ? -1 : undefined} className="pb-[4px] text-body font-[650] text-ink outline-none">{title}</Title>
        {/* 44px to tap, in the height the title has, so the rows below never move when it comes and goes. */}
        {end ? <div className="-my-[10px]">{end}</div> : null}
      </div>
      {sub ? <p className="px-[16px] pb-[12px] text-sub text-ink-2">{sub}</p> : null}
      {children}
    </section>
  );
}
