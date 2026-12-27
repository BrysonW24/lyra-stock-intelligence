'use client';

import { useEffect, useState } from 'react';

/** How often the address is looked at while the line is up, and how long the line stays when no page ever comes. */
const LOOK_MS = 50;
const GIVE_UP_MS = 10_000;

const OPENED_HERE = 'lyra:opened-here';
/** For a link that opens something on this page instead, as an Economy figure does on a wide screen: no page is on its way. */
export const openedHere = () => void window.dispatchEvent(new Event(OPENED_HERE));

/** The page a press on this link leads to, or null when it does not lead to another page in this tab. */
export function pageFrom(event: Pick<MouseEvent, 'target' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>, here: string): string | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self') || link.hasAttribute('download')) return null;
  const from = new URL(here);
  const to = new URL(link.href, here);
  if (to.origin !== from.origin || to.pathname + to.search === from.pathname + from.search) return null;
  return to.href;
}

/**
 * A thin line along the top from the moment a link is pressed until the next page starts to show. A page whose outline
 * was fetched ahead shows at once; for any other, a stock's page above all, nothing moved until the server answered.
 */
export function TapLine() {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    let looking: ReturnType<typeof setInterval> | undefined;
    const end = () => {
      clearInterval(looking);
      setWaiting(false);
    };
    const pressed = (event: MouseEvent) => {
      const here = window.location.href;
      if (!pageFrom(event, here)) return;
      clearInterval(looking);
      setWaiting(true);
      const since = Date.now();
      looking = setInterval(() => {
        if (window.location.href !== here || Date.now() - since > GIVE_UP_MS) end();
      }, LOOK_MS);
    };
    document.addEventListener('click', pressed, true);
    // A page brought back whole by the Back button comes back as it was left, line and all.
    window.addEventListener('pageshow', end);
    window.addEventListener(OPENED_HERE, end);
    return () => {
      clearInterval(looking);
      document.removeEventListener('click', pressed, true);
      window.removeEventListener('pageshow', end);
      window.removeEventListener(OPENED_HERE, end);
    };
  }, []);
  if (!waiting) return null;
  return (
    <div aria-hidden data-testid="tap-line" className="pointer-events-none fixed inset-x-0 top-0 z-[60]" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="h-[3px] w-full origin-left bg-blue-info motion-safe:animate-tap-line" />
    </div>
  );
}
