/**
 * Research queue / saved dossiers - the "save this idea, come back, brief me on what
 * changed since" habit loop the doc calls a major retention lever. Pure product: persisted
 * to localStorage on this device, per account (src/lib/device-owner.ts), no external API.
 * Saving snapshots the score + price at save time so the queue can show what has moved since.
 *
 * A write says whether it was stored. A list that cannot be read is never written over.
 */
import { SAVED_RESEARCH, savedResearchKey } from '@/lib/device-owner';

export type SavedKind = 'ticker' | 'signal' | 'catalyst' | 'theme';

export interface SavedItem {
  symbol: string;
  kind: SavedKind;
  label?: string;
  note?: string;
  /** Snapshot at save time, for the "what changed since" diff. */
  savedScore?: number;
  savedPrice?: number;
  /** The exchange day (YYYY-MM-DD) that price is from, and whether its session had finished. Absent on a save from before they were kept. */
  savedPriceDay?: string;
  savedPriceFinal?: boolean;
  /** The close the score counted to. */
  savedScoreDay?: string;
  savedAt: string;
}

/** Same-tab cross-component sync: components listen for this to re-read the queue. */
export const QUEUE_EVENT = 'lyra:research-queue';

const isItem = (value: unknown): value is SavedItem =>
  typeof value === 'object' && value !== null && typeof (value as { symbol?: unknown }).symbol === 'string';

/** The list a stored text holds, or null when it cannot be read as one. Nothing stored is an empty list. */
function parse(raw: string | null): SavedItem[] | null {
  if (raw === null) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) && list.every(isItem) ? list : null;
  } catch {
    return null;
  }
}

/** The stored list and its place. `key` null: nobody can tell who is here. `items` null: the list could not be read. */
function read(): { key: string | null; items: SavedItem[] | null } {
  try {
    const key = savedResearchKey();
    return { key, items: key === null ? null : parse(window.localStorage.getItem(key)) };
  } catch {
    return { key: null, items: null };
  }
}

export function loadQueue(): SavedItem[] {
  return read().items ?? [];
}

/**
 * How the last read of the list went. 'unread': a list is there or storage is blocked, and it could not be read, so an
 * empty list must not be shown as nothing saved. 'closed': this page was opened for somebody who is not here now.
 */
export function queueState(): 'read' | 'unread' | 'closed' {
  let key: string | null;
  try {
    key = savedResearchKey();
    if (key === null) return 'closed';
    return parse(window.localStorage.getItem(key)) === null ? 'unread' : 'read';
  } catch {
    return 'unread';
  }
}

/** True when this browser holds a list from before each account had its own, and it is not known whose it is. */
export function hasEarlierList(): boolean {
  try {
    const key = savedResearchKey();
    if (key === null || key === SAVED_RESEARCH) return false;
    return (parse(window.localStorage.getItem(SAVED_RESEARCH))?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/** True once the list is stored and reads back the same. */
function persist(key: string, items: SavedItem[]): boolean {
  try {
    const text = JSON.stringify(items);
    window.localStorage.setItem(key, text);
    if (window.localStorage.getItem(key) !== text) return false;
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(QUEUE_EVENT));
  return true;
}

export function isSaved(symbol: string): boolean {
  return loadQueue().some((i) => i.symbol === symbol);
}

/** The note on the name last taken off with its Save button, for this visit: a press by mistake, put right, loses no words. */
let dropped: { key: string; symbol: string; note: string } | null = null;

/**
 * Add if absent, remove if present. Returns whether the name is saved now, as stored: a write that failed changes
 * nothing. `want` is what the button on screen offered, so a press on an out-of-date button never undoes the change
 * another tab already made.
 */
export function toggleSave(item: SavedItem, want?: boolean): boolean {
  const { key, items } = read();
  if (key === null || items === null) return want === undefined ? false : !want;
  const saved = items.some((i) => i.symbol === item.symbol);
  if (want === saved) return saved;
  if (saved) {
    const note = items.find((i) => i.symbol === item.symbol)?.note;
    if (!persist(key, items.filter((i) => i.symbol !== item.symbol))) return true;
    dropped = note ? { key, symbol: item.symbol, note } : null;
    return false;
  }
  const back = dropped?.key === key && dropped.symbol === item.symbol ? { note: dropped.note } : {};
  if (!persist(key, [{ ...back, ...item }, ...items])) return false;
  dropped = null;
  return true;
}

/** False when the name is still saved. */
export function removeSaved(symbol: string): boolean {
  const { key, items } = read();
  if (key === null || items === null) return false;
  if (!persist(key, items.filter((i) => i.symbol !== symbol))) return false;
  dropped = null;
  return true;
}

/** False when the note was not stored. */
export function updateNote(symbol: string, note: string): boolean {
  const { key, items } = read();
  if (key === null || items === null || !items.some((i) => i.symbol === symbol)) return false;
  return persist(key, items.map((i) => (i.symbol === symbol ? { ...i, note } : i)));
}
