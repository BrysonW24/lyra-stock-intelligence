/** Each change to one US contract since it was signed, as its own record lists them - pure, for page and server. */

export interface AwardChange {
  /** The day of the change, YYYY-MM-DD. */
  day: string;
  /** The record's number for it: "0" is the signing, then "P00001" and on. */
  number: string;
  /** The kind, as the record's one-letter code. Null on a signing. */
  code: string | null;
  /** The kind, in the record's own words. */
  kind: string | null;
  /** What the record says it was for. */
  words: string;
  /** Money it added, or took back where below nought. Null where the record gives none. */
  usd: number | null;
}

export interface AwardChanges {
  /** Oldest first. */
  changes: AwardChange[];
  /** Committed so far, on the contract's own record, read with the list. */
  committedUsd: number;
  /** When both were read (ISO). */
  readAt: string;
}

/** A plain name for each kind the record uses, so a reader needs no code book. The record's own words are one tap down. */
const NAMES: Record<string, string> = {
  A: 'Work added', B: 'Work changed', C: 'Funding changed', D: 'Work changed', E: 'Work ended, all or part', F: 'Work ended, all or part',
  G: 'Option taken up', H: 'Terms settled', J: 'Moved to another company', K: 'Closed out', L: 'Terms settled', M: 'Paperwork only',
  N: 'Cancelled', P: 'Company details updated', R: 'Company details updated', S: 'Contract number changed', T: 'Moved to another office',
  V: 'Company details updated', W: 'Company details updated', X: 'Work ended, all or part',
};

export const isSigning = (change: Pick<AwardChange, 'number'>): boolean => /^0+$/.test(change.number);

export function changeName(change: Pick<AwardChange, 'number' | 'code' | 'usd'>): string {
  if (isSigning(change)) return 'Contract signed';
  // The record files some money under "other administrative action". Only a stated nought is paperwork only.
  if (change.code === 'M' && change.usd !== 0) return 'Other change';
  return (change.code && NAMES[change.code]) || 'Other change';
}

const inOrder = (a: AwardChange, b: AwardChange) =>
  a.day.localeCompare(b.day) || Number(isSigning(b)) - Number(isSigning(a)) || a.number.localeCompare(b.number, 'en', { numeric: true });

const words = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** The record's list, oldest first. Null when one of its rows cannot be read, as a list with a hole would look whole. */
export function changesOf(rows: unknown): AwardChange[] | null {
  if (!Array.isArray(rows)) return null;
  const changes: AwardChange[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const day = words(row?.action_date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const usd = row.federal_action_obligation;
    changes.push({
      day,
      number: words(row.modification_number),
      code: words(row.action_type).toUpperCase() || null,
      kind: words(row.action_type_description) || null,
      words: words(row.description),
      usd: typeof usd === 'number' && Number.isFinite(usd) ? usd : null,
    });
  }
  return changes.sort(inOrder);
}

export interface ChangeStep extends AwardChange {
  /** Committed just before it, and just after. */
  before: number;
  after: number;
}

export interface ChangesRead {
  /** Oldest first, each with what was committed on either side of it. */
  steps: ChangeStep[];
  /** The signing, where the list has one first. */
  signed: ChangeStep | null;
  /** How many changes came after the signing. */
  since: number;
  /** What the list comes to. */
  total: number;
  /** The list comes to what the contract says, to the cent, with every amount known. Only then is what was committed on each day known. */
  addsUp: boolean;
}

export function readChanges({ changes, committedUsd }: Pick<AwardChanges, 'changes' | 'committedUsd'>): ChangesRead {
  let cents = 0;
  const steps = changes.map((change) => {
    const before = cents / 100;
    if (change.usd !== null) cents += Math.round(change.usd * 100);
    return { ...change, before, after: cents / 100 };
  });
  const signed = steps[0] && isSigning(steps[0]) ? steps[0] : null;
  const addsUp = steps.length > 0 && steps.every((step) => step.usd !== null) &&
    Number.isSafeInteger(cents) && cents === Math.round(committedUsd * 100);
  return { steps, signed, since: steps.length - (signed ? 1 : 0), total: cents / 100, addsUp };
}
