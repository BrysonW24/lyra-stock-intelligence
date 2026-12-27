/**
 * "How is my portfolio doing?", asked while the reader keeps their holdings on their device. No model can answer it, and
 * asked to, some left out which switch shares it. Code says it instead, the same every time.
 *
 * Narrow on purpose: only a question their holdings alone can answer. One that names a company, or asks how to do
 * something, goes on to a model as before.
 */
import { extractSymbols } from '@/lib/ai/question-signals';

/** The switch, by the name on the screen. A test holds it to the switch itself and to what a model is told. */
export const SHARE_SWITCH = 'Include my portfolio';

const BOOK = String.raw`(?:portfolio|holdings?|positions?|book|investments?|stocks|shares)`;
const MONEY = String.raw`(?:profits?|gains?|loss(?:es)?|returns?|p&l|cash(?: balance)?)`;
const WHOLE = String.raw`(?:(?:own|whole|entire|overall|total|current) )?`;

const ONLY_THEIRS: readonly RegExp[] = [
  String.raw`how(?:'s| is| are| has| have| did) my ${WHOLE}${BOOK} (?:doing|going|looking|performing|performed|done|do|been doing|holding up)`,
  String.raw`how (?:am i|are we) (?:doing|going|tracking|performing)`,
  String.raw`(?:(?:can|could) you )?(?:show|list|give|tell) (?:me )?(?:about )?my ${WHOLE}(?:${BOOK}|${MONEY})(?: (?:value|performance|returns?|risk))?`,
  String.raw`what(?:'s| is| are| was| were)(?: in)? my ${WHOLE}(?:(?:biggest|largest|smallest|best|worst|weakest|strongest) )?(?:${BOOK}|${MONEY})(?: (?:value|worth|performance|returns?|risk))?`,
  String.raw`what (?:stocks |shares |companies )?do i (?:own|hold|have)`,
  String.raw`am i (?:up|down|ahead|behind|making money|losing money|in profit|in the red)(?: or (?:up|down|ahead|behind|not))?`,
  String.raw`how much (?:(?:money |profit )?have i (?:made|lost|gained)|am i (?:up|down)|cash do i have|(?:is|are) my ${WHOLE}${BOOK} worth)`,
  String.raw`(?:can|do) you (?:see|read|have|know) (?:what i (?:own|hold)|my ${WHOLE}${BOOK})`,
  String.raw`why (?:is|are|has|have|did) my ${WHOLE}${BOOK} (?:up|down|falling|rising|fallen|risen|fall|rise|dropped|drop|gone (?:up|down)|go (?:up|down))`,
  String.raw`which of my ${BOOK} (?:is|are|has|have|did|scores?|rose|fell)(?: [a-z']+){0,6}`,
].map((shape) => new RegExp(String.raw`^(?:(?:hey|hi|ok|okay|so|and|please)[, ]+)?${shape}(?: (?:please|today|now|right now|this (?:week|month|year)|so far|overall|lately|at the moment|since (?:yesterday|last week)))*$`));

/** True when only the reader's own holdings could answer it. */
export function asksAboutOwnBook(message: string): boolean {
  const asked = message.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[?!.]+\s*$/, '').replace(/\s+/g, ' ').trim();
  return ONLY_THEIRS.some((shape) => shape.test(asked)) && extractSymbols(message).length === 0;
}

/** What a reader who has not shared their holdings is told. No figure, so none can be wrong. */
export function ownBookReply(): { text: string; suggestions: string[] } {
  return {
    text: [
      "I can't see your holdings in this chat: they stay on this device until you share them.",
      `Switch on "${SHARE_SWITCH}" under the message box and ask again, or add your own key in AI settings.`,
      'Until then I can tell you what the scan reads for any name it covers.',
    ].join('\n\n'),
    suggestions: ['What stands out on the scan today?'],
  };
}
