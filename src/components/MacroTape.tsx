import { HomeTape, type TapeEntry } from '@/components/HomeTape';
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

/**
 * What stands under the tape while it is read, where its line of sources goes. About as long as that line (79 letters on
 * 1 Jan 2027), so it takes as many lines: one from 768 wide, two on a phone, three on a 320 phone.
 */
export const MACRO_TAPE_READING = 'Reading the cash rate and the dollar from their sources, which takes a few seconds.';

/** The two figures the tape carries, named before either is read. No figure is drawn until it is read. */
const WAITED_ON: TapeEntry[] = ['Cash rate', 'AUD/USD'].map((name) => ({ kind: 'figure', figure: { key: name, name, value: '…', href: '/economy' } }));

/**
 * The tape while its two figures are read: the tape itself, with its name and the two figures' names, and a line under it.
 * It is the same parts as the tape that lands with both figures read, so it is the same height at every width and
 * nothing under it moves. Until 1 Jan 2027 this was one short line, and what was under it moved down when the tape
 * landed: by 37px from 768 wide, 54px on a phone and 106px on a 320 phone, where the tape stands in two rows over three
 * lines of sources. A tape of sample figures has no line of sources, so there what is under it moves up by that line.
 */
export function MacroTapePending() {
  return <HomeTape name={NAME} href="/economy" entries={WAITED_ON} stack read={MACRO_TAPE_READING} />;
}
