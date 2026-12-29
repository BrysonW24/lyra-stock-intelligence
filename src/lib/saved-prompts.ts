/**
 * Saved chat prompts - questions the user pins so they can re-run them anytime (e.g. to keep
 * tracking the same thing). Browser-local, newest first, deduped, capped. Same storage pattern
 * as the rest of Lyra's local state.
 */

const KEY = 'lyra.savedPrompts.v1';
const MAX = 24;

export function loadSavedPrompts(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function persist(list: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* storage unavailable - ignore */
  }
}

/** Save or remove a question only when browser storage confirms the write. */
export function tryToggleSavedPrompt(prompt: string): { list: string[]; persisted: boolean } {
  const current = loadSavedPrompts();
  const q = prompt.trim();
  if (!q) return { list: current, persisted: false };
  if (typeof window === 'undefined') return { list: current, persisted: false };
  const next = current.includes(q) ? current.filter((p) => p !== q) : [q, ...current].slice(0, MAX);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
    return { list: next, persisted: true };
  } catch {
    return { list: current, persisted: false };
  }
}

/** Existing callers get the confirmed state, never an optimistic saved state. */
export function toggleSavedPrompt(prompt: string): string[] {
  return tryToggleSavedPrompt(prompt).list;
}
