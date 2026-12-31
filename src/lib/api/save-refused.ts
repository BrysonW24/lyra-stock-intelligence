/**
 * The words for a save the database refused. Its own words ("duplicate key value violates unique constraint") are
 * never shown: the reader gets `sentence`, and the log gets the code. A sentence raised by one of Lyra's own database
 * functions (P0001, "Not enough available cash") was written for the reader, so it is passed on.
 */
export function saveRefused(error: { code?: string | null; message?: string | null }, where: string, sentence: string): string {
  if (error.code === 'P0001' && error.message) return error.message;
  console.error(JSON.stringify({ at: where, event: 'save_refused', code: error.code || null }));
  return sentence;
}

/**
 * Whether the database certainly turned a write away, so nothing of it was saved. Only its own refusals count: a bad
 * value, a broken rule, no permission, a cancelled or clashing save, a sentence of Lyra's own, a function it does not
 * have or a sign-in it would not take. Any other answer, a lost connection with a code of its own among them, can
 * follow a save that went through, so the reader is asked to look and never told it was not saved.
 */
export const definitelyRefused = ({ code }: { code?: string | null }): boolean =>
  /^(?:(?:22|23|28|42)[0-9A-Z]{3}|P0001|40001|40P01|57014|PGRST[23]\d\d)$/.test(code ?? '');
