/**
 * Saved chat prompts - questions the user pins so they can re-run them anytime (e.g. to keep
 * tracking the same thing). Browser-local, newest first, deduped, capped. Same storage pattern
 * as the rest of Lyra's local state.
 */

import { savedQuestionKey } from './device-owner';
const MAX = 24;

export function loadSavedPrompts(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const key = savedQuestionKey();
    if (!key) return [];
    const raw = window.localStorage.getItem(key);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/**
 * Re-read an already verified owner key. Null means the read failed, while an absent entry is a valid empty list.
 */
export function readSavedPrompts(key: string): string[] | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return [];
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list) || list.some((item) => typeof item !== 'string')) return null;
    return list.slice(0, MAX);
  } catch {
    return null;
  }
}

/** Refuse writes if saved state cannot be read; otherwise an unreadable old list could be erased. */
export function tryToggleSavedPrompt(prompt: string, displayed?: string[]): { list: string[]; persisted: boolean; action: 'save' | 'remove' } {
  const q = prompt.trim();
  if (typeof window === 'undefined') return { list: [], persisted: false, action: 'save' };
  let key: string | null;
  let current: string[];
  try {
    key = savedQuestionKey();
    if (!key) return { list: [], persisted: false, action: displayed?.includes(q) ? 'remove' : 'save' };
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) throw new Error('unreadable questions');
    current = parsed.slice(0, MAX);
  } catch {
    return { list: displayed ?? [], persisted: false, action: displayed?.includes(q) ? 'remove' : 'save' };
  }
  // Another tab may already have completed the requested action. A second Save must never undo it.
  const action = (displayed ?? current).includes(q) ? 'remove' : 'save';
  if (!q) return { list: current, persisted: false, action };
  if (current.includes(q) === (action === 'save')) return { list: current, persisted: true, action };
  const next = action === 'remove' ? current.filter((p) => p !== q) : [q, ...current].slice(0, MAX);
  try {
    window.localStorage.setItem(key, JSON.stringify(next));
    return { list: next, persisted: true, action };
  } catch {
    return { list: current, persisted: false, action };
  }
}

/** Existing callers get the confirmed state, never an optimistic saved state. */
export function toggleSavedPrompt(prompt: string): string[] {
  return tryToggleSavedPrompt(prompt).list;
}
