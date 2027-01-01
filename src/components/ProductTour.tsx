'use client';

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { MessageSquareText } from 'lucide-react';
import { OPEN_LAUNCHER_EVENT, openLauncher } from '@/lib/launcher-events';
import { besideThePicture, markProductTourSeen, scrollToPicture, shouldAutoOpenProductTour, TOUR_SEEN_KEY, type Box } from '@/lib/product-tour';
import { Action, ICON, TextAction } from '@/components/ScreenKit';
import { FlowSteps } from '@/components/ScreenKitCards';
import { FEEDBACK_IN_FOUR } from '@/components/feedback/steps';
import { useModalDialog } from '@/components/useModalDialog';

type Step = {
  title: string;
  body: string[];
  /** What this card points at, the first of these that is on the page: a card of Home, or a button that is always on screen. */
  spot: string[];
  button?: boolean;
};

const BOOK = '[data-widget="book"]';
const STEPS: Step[] = [
  { title: 'This is Home', body: ['Your own return against the index comes first.'], spot: ['[data-home-portfolio]', BOOK] },
  { title: 'Ones to watch', body: ['The score leads, with the price beside each name.', 'Tap a name for what is behind it.'], spot: ['[data-widget="setups"]'] },
  { title: 'Ask anything', body: ['Every answer shows where it came from.'], spot: ['a[aria-label^="Ask Lyra"], button[aria-label^="Ask Lyra"]'], button: true },
];

/** The first card's line over the sample a visitor sees, and over a Home with nothing added to it. */
const OVER_SAMPLE = ['A sample for now.', 'Yours appears once you add a holding.'];
const OVER_NOTHING = ['Your own return against the index comes first, once you add a holding.'];

/** The last card where feedback becomes a GitHub issue (feedback.html, 1). Without that there is no such card. */
const FEEDBACK_STEP: Step = {
  title: 'Lyra is in beta: ask for a change', body: ['A feature, a change or a bug.', 'It is always in Explore.'], spot: ['button[data-tour="explore"]'], button: true,
};

export const OPEN_TOUR_EVENT = 'lyra:tour-open';
export const CLOSE_TOUR_EVENT = 'lyra:tour-close';
export const TOUR_REPLAY_KEY = 'lyra.tourReplay';

/** Home's first card is still being read, so there is no picture to point at yet. */
const homeIsReading = () => document.querySelector('[data-home-portfolio][aria-busy="true"]') !== null;

function firstLine(): string[] {
  const card = document.querySelector('[data-home-portfolio]');
  if (card) return card.hasAttribute('data-sample') ? OVER_SAMPLE : STEPS[0]!.body;
  return document.querySelector(BOOK) ? OVER_NOTHING : STEPS[0]!.body;
}

/** The first of these that is on the page with a size: a phone and a laptop each hide the other's button. */
function boxOf(...selectors: string[]): Box | null {
  for (const element of selectors.flatMap((selector) => [...document.querySelectorAll(selector)])) {
    const { left, top, width, height } = element.getBoundingClientRect();
    if (width && height) return { left, top, width, height };
  }
  return null;
}

type Places = { watch: 'quiet' | 'unavailable' | null; spot: Box | null; /** The phone's tab bar, which the card sits on. A laptop has none. */ bar: Box | null; screen: { width: number; height: number } };

/** Brings the picture a card points at into view, and says where it, the tab bar and the screen's edges are. */
function usePlaces(open: boolean, { spot: on, button = false }: Step, card: RefObject<HTMLElement | null>): Places | null {
  const [places, setPlaces] = useState<Places | null>(null);
  const cameFrom = useRef<number | null>(null);

  // After the page has been held still (useModalDialog): measured before its scroll bar goes, Safari leaves the cover short.
  useEffect(() => {
    if (!open) return;
    let brought = button;
    const measure = () => {
      const bar = boxOf('[data-phone-bar]');
      let spot = boxOf(...on);
      if (spot && !brought) {
        brought = true;
        const header = boxOf('header');
        const top = header && header.top <= 0 ? header.top + header.height : 0;
        const by = scrollToPicture(spot, { top, bottom: bar ? bar.top - (card.current?.offsetHeight ?? 0) : window.innerHeight });
        if (by !== 0) {
          cameFrom.current ??= window.scrollY;
          window.scrollBy({ top: by, behavior: 'instant' });
          spot = boxOf(...on);
        }
      }
      const setups = document.querySelector('[data-widget="setups"]');
      const watch = setups?.querySelector('[data-tour-quiet]') ? 'quiet' : setups?.querySelector('[role="alert"]') ? 'unavailable' : null;
      setPlaces({ watch, spot, bar, screen: { width: window.innerWidth, height: window.innerHeight } });
    };
    measure();
    // Home's lower cards arrive after the first drawing, and move the ones under them.
    const settled = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    settled?.observe(document.body);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure);
    return () => {
      settled?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
    };
  }, [open, on, button, card]);

  // Closing leaves Home where the reader had it.
  useEffect(() => {
    if (!open) return;
    return () => {
      if (cameFrom.current !== null) window.scrollTo({ top: cameFrom.current, behavior: 'instant' });
      cameFrom.current = null;
      setPlaces(null);
    };
  }, [open]);

  return open ? places : null;
}

/** Home behind the card, dimmed, with a window over what the card points at. The overlay still catches taps there. */
function Dimmer({ spot, button = false }: { spot: Box | null; button?: boolean }) {
  return spot ? (
    <div aria-hidden data-tour-window style={{ left: spot.left, top: spot.top, width: spot.width, height: spot.height }}
      className={`pointer-events-none fixed shadow-[0_0_0_200vmax_rgb(0_0_0/40%)] ${button ? 'rounded-control border-2 border-blue bg-blue-tint/20' : 'rounded-panel'}`} />
  ) : <div aria-hidden className="pointer-events-none absolute inset-0 bg-black/40" />;
}

/**
 * Three cards over Home, as onboarding-tour-v3.html draws them: each points at a picture that is already there and
 * says one thing. Shown once per device, or replayed on request from the profile menu.
 */
export function ProductTour({ feedback = false, loaded = true }: {
  /** Feedback becomes a GitHub issue here. */
  feedback?: boolean;
  /** Home has its data. When it could not be read, Home says so and the tour does not open by itself. */
  loaded?: boolean;
} = {}) {
  const steps = feedback ? [...STEPS, FEEDBACK_STEP] : STEPS;
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [homeLine, setHomeLine] = useState(STEPS[0]!.body);
  const card = useRef<HTMLDivElement>(null);
  const forward = useRef<HTMLButtonElement | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let waiting: MutationObserver | undefined;
    const openNow = () => {
      waiting?.disconnect();
      try {
        window.localStorage.removeItem(TOUR_REPLAY_KEY);
      } catch {
        // Nothing was left there.
      }
      setIndex(0);
      setHomeLine(firstLine());
      setOpen(true);
      window.dispatchEvent(new Event(OPEN_TOUR_EVENT + ':shown'));
    };
    const openOnceDrawn = () => {
      if (!homeIsReading()) return openNow();
      waiting = new MutationObserver(() => {
        if (!homeIsReading()) openNow();
      });
      waiting.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-busy'] });
    };
    try {
      const seen = window.localStorage.getItem(TOUR_SEEN_KEY) === 'true';
      const replay = window.localStorage.getItem(TOUR_REPLAY_KEY) === 'true';
      if (replay || (loaded && shouldAutoOpenProductTour(seen))) openOnceDrawn();
    } catch {
      // A reader with storage disabled can still replay the tour from Home.
    }
    window.addEventListener(OPEN_TOUR_EVENT, openNow);
    return () => {
      waiting?.disconnect();
      window.removeEventListener(OPEN_TOUR_EVENT, openNow);
    };
  }, [loaded]);

  useEffect(() => {
    if (!open) return;
    // Ignore requests from shortcuts behind the dialog. There is nothing to replay on Done.
    const blockLauncher = (event: Event) => event.stopImmediatePropagation();
    window.addEventListener(OPEN_LAUNCHER_EVENT, blockLauncher, true);
    return () => window.removeEventListener(OPEN_LAUNCHER_EVENT, blockLauncher, true);
  }, [open]);

  function close() {
    setOpen(false);
    markProductTourSeen();
    window.dispatchEvent(new Event(CLOSE_TOUR_EVENT));
  }

  /** The tour holds back every sheet while it is open, so it closes first and then opens this one. */
  function sendFeedback() {
    close();
    window.setTimeout(() => openLauncher('feedback'), 0);
  }

  const step = steps[index]!;
  useModalDialog({ open, container: card, initialFocus: forward, onEscape: close });
  const places = usePlaces(open, step, card);
  if (!open) return null;

  const last = index === steps.length - 1;
  function move(by: number) {
    setIndex((i) => Math.max(0, Math.min(steps.length - 1, i + by)));
    forward.current?.focus();
  }

  // On the tab bar on a phone, beside the picture on a laptop, and in the middle with no picture to stand beside.
  const sheet = places?.bar ?? null;
  const place: CSSProperties | undefined = sheet
    ? { bottom: places!.screen.height - sheet.top, maxHeight: sheet.top - 24 }
    : places?.spot ? besideThePicture(places.spot, places.screen) : undefined;
  const stands = sheet
    ? 'inset-x-0 mx-auto w-full max-w-[480px] rounded-t-panel'
    : `max-h-[90dvh] w-[min(440px,calc(100vw-32px))] rounded-panel ${place ? '' : 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2'}`;
  const lines = index === 0 ? homeLine
    : index === 1 && places?.watch === 'quiet' ? ['When a name appears here, tap it to see why.', 'Open radar to see the full scan.']
    : index === 1 && places?.watch === 'unavailable' ? ['The list is unavailable.', 'Try again in a minute.']
    : step.body;

  return (
    <div className="fixed inset-0 z-[90] overflow-hidden">
      <Dimmer spot={places?.spot ?? null} button={step.button} />
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-progress"
        aria-describedby="tour-step-title tour-step-body"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            move(e.key === 'ArrowLeft' ? -1 : 1);
          }
        }}
        onTouchStart={(e) => {
          const touch = e.touches[0];
          start.current = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const from = start.current;
          start.current = null;
          const to = e.changedTouches[0];
          if (from && to && to.clientX - from.x > Math.max(44, Math.abs(to.clientY - from.y))) move(-1);
        }}
        onTouchCancel={() => { start.current = null; }}
        style={place}
        className={`absolute touch-pan-y border border-line overflow-y-auto bg-panel p-[16px] shadow-xl ${stands} ${places ? '' : 'opacity-0'}`}
      >
        {sheet ? <span aria-hidden className="mx-auto -mt-[6px] mb-[12px] block h-[4px] w-[36px] rounded-full bg-line-strong" /> : null}
        <div className="relative">
          <div aria-live="polite" aria-atomic="true">
            {/* The card's name, whole in one line: split round a hidden half, a screen reader ran the words together. */}
            <p id="tour-progress" className="sr-only">Quick tour, {index + 1} of {steps.length}</p>
            <h2 id="tour-step-title" className="pr-[56px] text-title font-bold leading-[24px] tracking-[-0.01em] text-ink">{step.title}</h2>
            <div id="tour-step-body" className="mt-[12px] text-small leading-[1.6] text-ink-3">
              {lines.map((line) => <p key={line}>{line}</p>)}
            </div>
          </div>
          {/* On the title's line, with a finger's room round it that makes the card no taller. */}
          <span className="absolute -top-[10px] right-0"><TextAction label="Skip" ariaLabel="Skip tour" onClick={close} /></span>
        </div>
        {step === FEEDBACK_STEP ? (
          <div className="mt-[16px] grid gap-[16px]">
            <FlowSteps short label="How feedback works" steps={FEEDBACK_IN_FOUR} />
            <Action quiet wide onClick={sendFeedback}>
              <MessageSquareText aria-hidden size={ICON.small} strokeWidth={ICON.stroke} /> Send feedback
            </Action>
          </div>
        ) : null}
        {/* Stays at the foot of the card, so a phone on its side shows Next and Done whole while the rest scrolls. */}
        <div className="sticky -bottom-[16px] -mx-[16px] -mb-[16px] mt-[4px] flex items-center gap-[8px] bg-panel px-[16px] pb-[16px] pt-[8px]">
          <p aria-hidden className="shrink-0 text-small text-ink-3">{index + 1} of {steps.length}</p>
          <div aria-hidden className="flex min-w-0 flex-1 gap-[8px]">
            {steps.map(({ title }, i) => <span key={title} className={`h-[4px] flex-1 rounded-full ${i <= index ? 'bg-blue' : 'bg-track'}`} />)}
          </div>
          <span className="flex" ref={(node) => { forward.current = node?.querySelector('button') ?? null; }}>
            <Action onClick={() => last ? close() : move(1)}>{last ? 'Done' : 'Next'}</Action>
          </span>
        </div>
      </div>
    </div>
  );
}
