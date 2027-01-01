'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Where a page's choices sit in its own entry of the browser's history. */
const PLACE = 'lyraKept';
/** No list grows past this by "Show more", so a kept count beyond it is not one this page wrote. */
const MOST = 10_000;

/** Reads a kept value back: the value when the page still offers it, undefined when it does not. */
export type Fit<T> = (kept: unknown) => T | undefined;

/** One of the values a control offers. */
export const oneOf = <T extends string>(offered: readonly T[]): Fit<T> => (kept) => offered.find((item) => item === kept);
/** A switch. */
export const onOrOff: Fit<boolean> = (kept) => (typeof kept === 'boolean' ? kept : undefined);
/** A count that "Show more" only grows from where the page opens. */
export const atLeast = (least: number): Fit<number> => (kept) =>
  typeof kept === 'number' && Number.isInteger(kept) && kept >= least && kept <= MOST ? kept : undefined;
/** A short list of names, such as the rows that are open. */
export const someNames: Fit<string[]> = (kept) =>
  Array.isArray(kept) && kept.length <= MOST && kept.every((item) => typeof item === 'string') ? (kept as string[]) : undefined;

function keptHere(): Record<string, unknown> {
  const kept = (window.history.state as Record<string, unknown> | null)?.[PLACE];
  return kept && typeof kept === 'object' ? (kept as Record<string, unknown>) : {};
}

function keep(name: string, value: unknown): void {
  try {
    // Next keeps its own values in the same place, so they are carried along.
    window.history.replaceState({ ...(window.history.state as Record<string, unknown> | null), [PLACE]: { ...keptHere(), [name]: value } }, '', window.location.href);
  } catch {
    // A browser can refuse a run of these. The choice is still applied, and is put back on the next draw.
  }
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/**
 * A choice made on a page (a sort, a filter, a tab, how far "Show more" has gone), kept with that page's own place in
 * the browser's history. Back from a stock page returns to the list as the reader left it, and at its full height, so
 * the browser can put them back where they were. A link to the page from the menu starts as the page opens: nothing
 * is kept in the address or on the device.
 *
 * `name` is the choice's name on its page ("wire.filter"); null keeps nothing. It is `opens` on the server and on the
 * first draw, so the page Lyra sends and the page the browser draws agree. `fit` is read once, when the page is
 * mounted. The second value takes the next choice, or a function of the one before, as a state setter does.
 */
export function useKeptChoice<T>(name: string | null, opens: T, fit: Fit<T>): [T, (next: T | ((was: T) => T)) => void] {
  const [chosen, setChosen] = useState<T>(opens);
  const [fits] = useState(() => fit);
  // What this page's entry should hold. Nothing until a choice is made here, or one is found there.
  const held = useRef<{ value: T } | null>(null);
  const now = useRef<T>(opens);

  // Before the page is painted, so it is its full height when the browser puts the reader back where they were.
  useLayoutEffect(() => {
    if (name === null) return;
    const kept = keptHere();
    const value = name in kept ? fits(kept[name]) : undefined;
    if (value === undefined) return;
    held.current = { value };
    now.current = value;
    setChosen(value);
  }, [name, fits]);

  // Next drops what it did not put there when it refreshes a page, and a row opened in place can start an entry of
  // its own. After each draw the choice is put back where it is missing.
  useEffect(() => {
    if (name === null || !held.current) return;
    if (!same(keptHere()[name], held.current.value)) keep(name, held.current.value);
  });

  const choose = useCallback((next: T | ((was: T) => T)) => {
    const value = typeof next === 'function' ? (next as (was: T) => T)(now.current) : next;
    now.current = value;
    held.current = { value };
    setChosen(value);
    if (name !== null) keep(name, value);
  }, [name]);

  return [chosen, choose];
}
