import { MacroContextStrip } from '@/components/MacroContextStrip';
import { TapeNote } from '@/components/TapeNote';
import { getMacroContextLive } from '@/lib/market-context-live';

/** The tape's name on Home. The strip names itself from the read; these two lines are drawn where there is no read. */
const NAME = 'Australia';
/** What the strip itself says when it has neither figure. */
export const MACRO_TAPE_UNREAD = 'Economy figures unavailable just now.';

/**
 * The Australia tape, arriving on its own. Its cash rate comes from the read that asks the RBA and the ABS, which may
 * take up to four seconds, and until 1 Jan 2027 every Home waited on that read before it drew its first card.
 * A read that fails is the tape's own "unavailable" line, never an error for the whole of Home.
 */
export async function MacroTapeLoader() {
  const read = await getMacroContextLive().catch(() => null);
  return read ? <MacroContextStrip data={read} /> : <TapeNote label={NAME} text={MACRO_TAPE_UNREAD} />;
}

/** The tape's own line while its two figures are read. Nothing moves. */
export function MacroTapePending() {
  return <TapeNote label={NAME} text="Reading the cash rate and the dollar." />;
}
