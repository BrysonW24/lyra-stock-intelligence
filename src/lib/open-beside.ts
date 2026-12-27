'use client';

import { useSyncExternalStore, type MouseEvent } from 'react';

/**
 * A list whose items open beside it on a laptop and as their own page on a phone. The items stay links, so a new
 * tab, a shared address and a phone all get the page; from 1280 a plain click opens the item in the panel instead.
 */
const LAPTOP = '(min-width: 1280px)';

/** A click with a key held, or not with the main button, is the browser's: a new tab, a new window. */
const isPlain = (event: MouseEvent) => event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/** No matchMedia (an old webview) reads as a phone. */
const wide = () => typeof window.matchMedia === 'function' && window.matchMedia(LAPTOP).matches;

/** Whether this click opens the item in the panel. On a phone the link goes to the page. */
export const opensBeside = (event: MouseEvent) => isPlain(event) && wide();

function watch(changed: () => void) {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(LAPTOP);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

/**
 * Whether the panel beside the list is on the screen. False on the server and until the browser has read its width,
 * so a phone is never told that a chart is showing beside the list: there it is not drawn.
 */
export const useBeside = (): boolean => useSyncExternalStore(watch, wide, () => false);
