/**
 * A page keeps a reader's choices (a sort, a filter, a tab) with its own entry in the browser's history, so Back
 * returns to the list as they left it (src/components/use-kept-choice.ts). One test file is one browser window, so
 * without this a choice made in one test would still be chosen in the next, as if every test pressed Back.
 *
 * After each test the kept choices are taken off the entry. Nothing else on the entry is touched, and a test that
 * means to press Back does it inside the one test.
 */
import { afterEach } from 'vitest';

/** The same name the page writes under (PLACE in use-kept-choice.ts). back-keeps-choice.test.tsx fails if they part. */
const PLACE = 'lyraKept';

afterEach(() => {
  if (typeof window === 'undefined') return;
  const state = window.history.state as Record<string, unknown> | null;
  if (!state || typeof state !== 'object' || !(PLACE in state)) return;
  const rest = Object.fromEntries(Object.entries(state).filter(([name]) => name !== PLACE));
  window.history.replaceState(Object.keys(rest).length > 0 ? rest : null, '', window.location.href);
});
