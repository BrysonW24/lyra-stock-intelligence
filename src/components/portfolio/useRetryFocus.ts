import { useEffect, useRef } from 'react';

/** Keep a keyboard user's place when Try again disappears. A move to any
 * other control while the prices load cancels the handoff. */
export function useRetryFocus(busy: boolean, key: string) {
  const section = useRef<HTMLElement>(null);
  const pending = useRef<string | null>(null);
  const begin = () => {
    pending.current = section.current?.contains(document.activeElement) ? key : null;
  };
  useEffect(() => {
    if (pending.current === null) return;
    const panel = section.current;
    if (!panel || pending.current !== key || (document.activeElement !== document.body && document.activeElement !== panel)) {
      pending.current = null;
      return;
    }
    if (busy) {
      panel.focus({ preventScroll: true });
      return;
    }
    pending.current = null;
    const retry = panel.querySelector<HTMLButtonElement>('[data-price-retry] button');
    (retry ?? panel).focus({ preventScroll: true });
  }, [busy, key]);
  return { section, begin };
}
