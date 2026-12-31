/**
 * Check-ins kept in this browser, for a reader with no account: a visitor, or a copy of Lyra with no accounts. An
 * account keeps its own in the database (/api/account/check-ins). Null means this browser keeps nothing, which is
 * never the same as none.
 */
import { checkInsFrom, withCheckIn, type CheckIn } from '@/lib/check-ins';

/** Starts with "lyra", so "Clear local data" clears it with the rest. */
const KEY = 'lyra.check-ins';
/** Years of answering every day. The oldest go first. */
const KEEP = 2_000;

export function deviceCheckIns(): CheckIn[] | null {
  try {
    const kept = window.localStorage.getItem(KEY);
    if (kept === null) return [];
    return checkInsFrom(JSON.parse(kept));
  } catch (error) {
    // Words that are no longer a list cannot be read again. Storage that is switched off cannot be read at all.
    return error instanceof SyntaxError ? [] : null;
  }
}

/** The whole list with this one in it, or null when it could not be kept: then nothing changed. */
export function keepOnDevice(checkIn: CheckIn): CheckIn[] | null {
  const before = deviceCheckIns();
  if (!before) return null;
  try {
    const all = withCheckIn(before, checkIn).slice(0, KEEP);
    window.localStorage.setItem(KEY, JSON.stringify(all));
    return all;
  } catch {
    return null;
  }
}
