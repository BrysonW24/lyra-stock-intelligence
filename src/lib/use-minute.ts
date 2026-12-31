'use client';

import { useSyncExternalStore } from 'react';

const MINUTE = 60_000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

const tell = () => listeners.forEach((listener) => listener());

/** One timer for the whole page, running only while something on it shows an age. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    timer = setInterval(tell, MINUTE);
    // A page in the background has its timers slowed or stopped, so it is asked again the moment it is seen.
    document.addEventListener('visibilitychange', tell);
    window.addEventListener('pageshow', tell);
    window.addEventListener('focus', tell);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', tell);
    window.removeEventListener('pageshow', tell);
    window.removeEventListener('focus', tell);
  };
}

/**
 * The minute it is now, so that words about an age stay true on a page left open. Null on the server and in the first
 * render, which must match the server's; the browser's own clock takes over after that.
 */
export function useMinute(): number | null {
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / MINUTE), () => null);
}
