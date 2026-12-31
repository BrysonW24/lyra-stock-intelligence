'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { LOADING_PATIENCE_MS } from '@/components/LoadingWatchdog';
import { Action, ICON } from '@/components/ScreenKit';
import look from './SignInWaiting.module.css';

/** The PIN is being checked, or it was right and the next page is on its way. */
export type SignInStage = 'checking' | 'opening';
/** The middle of something on the screen. */
export type Place = { x: number; y: number };

/** How long the screen takes to go once the form is back. The stylesheet fades it over the same time. */
const LEAVES_MS = 200;
/** Once up, the screen stays this long before the form comes back: the time the mark takes to draw, so a quick no does not flash. */
export const SHORTEST_WAIT_MS = 700;

/**
 * One stretch of the line, a point every 8px. It is a drawing and not a price: no figure, no scale, no company, and it
 * ends as high as it began, so it never says a market rose.
 */
const STRETCH = [
  104, 97, 90.3, 80.7, 85.7, 89.8, 79.4, 80.5, 80.3, 73.2, 79.5, 72.2, 75.3, 84.8, 78.1, 80.7, 91.4, 86.8, 86.1, 87.2,
  90.1, 88.2, 102.3, 95.7, 97.3, 104.5, 103.1, 106.4, 103.3, 100.3, 101.1, 108.3, 107.8, 109, 102.8, 96.4, 95.6, 99.7, 108.8, 106.6,
  113.4, 106.9, 117.3, 112, 125.1, 121.8, 127.5, 127.9, 131.1, 134.9, 134.9, 128.5, 131.3, 131.8, 124.2, 127.8, 125.4, 119.5, 114.2, 114.5,
];
const LINE = `M${[...STRETCH, ...STRETCH, ...STRETCH, STRETCH[0]!].map((y, at) => `${at * 8} ${y}`).join('L')}`;

/** Which words each part has once it has been slow, under "Taking longer than usual." */
const SLOW: Record<SignInStage, string> = { checking: 'No answer on your PIN yet.', opening: 'You are signed in.' };

/**
 * Sign in, from the press until the next page shows (sign-in-waiting-v3.html). It covers the form, which stays on the
 * page underneath with everything typed. The next page may be Home, setup or the page Sign in was pressed on, so it is
 * not named. After the wait every loading screen gives, it says so and offers another try.
 */
export function SignInWaiting({ stage, tries, from, onTryAgain }: {
  /** Null once the form is back: the screen goes in a fifth of a second. */
  stage: SignInStage | null;
  /** Goes up with every try, and each gets the whole wait before it is called slow. */
  tries: number;
  /** Where the mark was beside the back arrow as Sign in was pressed. */
  from: Place | null;
  onTryAgain: () => void;
}) {
  const [drawn, setDrawn] = useState<SignInStage | null>(stage);
  /** The try that has been slow, if one has. */
  const [slowTry, setSlowTry] = useState<number | null>(null);
  const mark = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, '');
  const up = stage !== null;

  // The part last shown stays drawn while the screen fades.
  if (stage && drawn !== stage) setDrawn(stage);
  useEffect(() => {
    if (stage || !drawn) return;
    const timer = window.setTimeout(() => setDrawn(null), LEAVES_MS);
    return () => window.clearTimeout(timer);
  }, [stage, drawn]);
  useEffect(() => {
    if (!up) return;
    const timer = window.setTimeout(() => setSlowTry(tries), LOADING_PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, [up, tries]);
  // Before the first frame is drawn, so the mark leaves from where it was.
  useLayoutEffect(() => {
    const box = mark.current;
    if (!up || !from || !box) return;
    // Its middle is at `left` and `top`, to the part of a pixel. offsetLeft is a whole number, half a pixel out at 375.
    const { left, top } = getComputedStyle(box);
    box.style.setProperty('--dx', `${from.x - (parseFloat(left) || 0)}px`);
    box.style.setProperty('--dy', `${from.y - (parseFloat(top) || 0)}px`);
  }, [up, from]);

  const part = stage ?? drawn;
  if (!part) return null;
  const slow = slowTry === tries;
  return (
    <div data-testid="sign-in-waiting" className={up ? look.screen : `${look.screen} ${look.leaving}`} aria-hidden={up ? undefined : true}>
      <div aria-hidden className={look.band}>
        <div className={look.run}>
          <svg aria-hidden className={look.tape} viewBox="0 0 1440 208">
            <defs>
              {/* The brand's own colours, as BrandLogo has them: a stop's colour takes no token. */}
              <linearGradient id={`${id}-line`} x1="0" y1="0" x2="480" y2="0" gradientUnits="userSpaceOnUse" spreadMethod="repeat">
                <stop stopColor="#5b7cf0" />
                <stop offset="0.4" stopColor="#43d18b" />
                <stop offset="0.7" stopColor="#f3a33a" />
                <stop offset="1" stopColor="#5b7cf0" />
              </linearGradient>
              <linearGradient id={`${id}-under`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0.3" stopColor="#43d18b" stopOpacity="0.22" />
                <stop offset="1" stopColor="#43d18b" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={`${LINE}L1440 208L0 208Z`} fill={`url(#${id}-under)`} />
            <path d={LINE} stroke={`url(#${id}-line)`} />
          </svg>
        </div>
      </div>
      {/* The mark of BrandLogo, with its arrow in three strokes so it can draw itself. */}
      <div aria-hidden ref={mark} data-testid="sign-in-waiting-mark" className={look.mark}>
        <div className={look.fly}>
          <svg aria-hidden viewBox="0 0 32 32">
            <defs>
              <linearGradient id={`${id}-mark`} x1="0" y1="32" x2="32" y2="0" gradientUnits="userSpaceOnUse">
                <stop stopColor="#3b5bdb" />
                <stop offset="0.55" stopColor="#43d18b" />
                <stop offset="1" stopColor="#f3a33a" />
              </linearGradient>
            </defs>
            <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill={`url(#${id}-mark)`} stroke="none" />
            <path className={look.shaft} pathLength="1" d="M12 20 L20 12" />
            <path className={look.head} pathLength="1" d="M20 12 H13.5" />
            <path className={look.head} pathLength="1" d="M20 12 V18.5" />
          </svg>
        </div>
      </div>
      <div className={look.words}>
        <div role="status" className="grid justify-items-center gap-[4px] text-sub text-ink-2">
          <p className="text-title font-bold leading-[1.3] tracking-[-0.01em] text-ink">{part === 'checking' ? 'Signing you in' : 'Opening Lyra'}</p>
          {slow ? (
            <p>
              Taking longer than usual.
              <br />
              {SLOW[part]}
            </p>
          ) : part === 'opening' ? (
            <p className="inline-flex items-center gap-[4px]">
              <Check aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0" />
              You are signed in
            </p>
          ) : null}
        </div>
        {/* At the foot of a phone, in reach of a thumb. Under the words on a laptop. */}
        {slow && up ? <Action onClick={onTryAgain} className="mt-auto w-full sm:mt-[20px] sm:w-auto sm:min-w-[200px]">Try again</Action> : null}
      </div>
    </div>
  );
}
