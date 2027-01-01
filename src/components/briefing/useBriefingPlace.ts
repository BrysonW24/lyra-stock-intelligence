import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

/** Where the reader is on /briefing: one item, one earlier evening, or neither for the newest edition's list. */
export type BriefingPlace = { story?: string; edition?: string };

const nameOf = ({ story, edition }: BriefingPlace) => (story ? `story ${story}` : edition ? `edition ${edition}` : 'list');

function placeNow(): BriefingPlace {
  const address = new URLSearchParams(window.location.search);
  return { story: address.get('story') ?? undefined, edition: address.get('edition') ?? undefined };
}

/** True for a history entry this page pushed: Back from it lands on the view it was opened from. */
const pushedHere = (state: unknown) => (state as { briefingView?: unknown } | null)?.briefingView === true;
/** A test DOM without scrolling skips it. */
const scrollPage = (top: number) => document.documentElement.scrollTo?.({ top, behavior: 'instant' });
const buttonsIn = (view: HTMLElement | null) => [...(view?.querySelectorAll<HTMLElement>('button') ?? [])];

/**
 * An item and an earlier evening each open to a view of their own, kept in the address (/briefing?story=... and
 * ?edition=2026-12-22), so a reload or a shared link shows them again. Back, the button or the phone's own, returns to
 * the view underneath where the reader left it, with the cursor on what they pressed. `first` is what the address asked
 * for when the page was made. Put `view` on what holds the page, with a tabIndex of -1.
 */
export function useBriefingPlace(first: BriefingPlace) {
  const params = useSearchParams();
  const [place, setPlace] = useState(first);
  const [pushed, setPushed] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  /** Where the reader left each view they opened another from. */
  const left = useRef(new Map<string, { top: number; control: number }>());
  const name = nameOf(place);
  const shown = useRef(name);

  useEffect(() => {
    const read = () => {
      const now = placeNow();
      setPlace((was) => (nameOf(was) === nameOf(now) ? was : now));
      setPushed(pushedHere(window.history.state));
    };
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, [params]);

  useEffect(() => {
    if (shown.current === name) return;
    shown.current = name;
    const back = left.current.get(name);
    left.current.delete(name);
    scrollPage(back?.top ?? 0);
    (buttonsIn(view.current)[back?.control ?? -1] ?? view.current)?.focus({ preventScroll: true });
  }, [name]);

  const open = useCallback((next: BriefingPlace) => {
    const here = placeNow();
    left.current.set(nameOf(here), { top: document.documentElement.scrollTop, control: buttonsIn(view.current).indexOf(document.activeElement as HTMLElement) });
    const address = new URL(window.location.href);
    address.searchParams.delete('story');
    address.searchParams.delete('edition');
    if (next.story) address.searchParams.set('story', next.story);
    else if (next.edition) address.searchParams.set('edition', next.edition);
    window.history.pushState({ briefingView: true }, '', address);
    setPlace(next);
    setPushed(true);
  }, []);

  const close = useCallback(() => window.history.back(), []);

  /** Back for the page's head: to the view underneath when there is one, else wherever the reader came from. */
  const back = pushed ? { onBack: close } : { backFallback: '/briefing' };
  return { place, open, back, view };
}
