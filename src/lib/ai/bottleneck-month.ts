/**
 * Lyra's bottleneck scores were set by hand in one month and stand beside prices that move every day. The model is
 * given each one with its month. An answer that quotes the score and drops the month reads as today's, so code puts
 * the month back after that sentence.
 */
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { splitSentences } from '@/lib/sentences';

/** How a score is written wherever a model is given one: "82/100, scored by hand in June 2026". */
export const handScored = (score: number): string => `${score}/100, scored by hand in ${RESEARCH_AS_OF}`;
export const BOTTLENECK_MONTH = `Lyra scored that bottleneck by hand in ${RESEARCH_AS_OF}.`;

const GIVEN = new RegExp(String.raw`(\d{1,3})/100, scored by hand in ${RESEARCH_AS_OF}`, 'g');
const SAYS_MONTH = new RegExp(String.raw`\b${RESEARCH_AS_OF.split(' ')[0]}\b`);

/** Adds the month once, after the first sentence that quotes a score the model was given. */
export function withBottleneckMonth(text: string, system: string): { text: string; added: boolean } {
  const given = new Set([...system.matchAll(GIVEN)].map((found) => found[1]!));
  if (given.size === 0 || text.includes(RESEARCH_AS_OF)) return { text, added: false };
  const quotes = (sentence: string) =>
    /\b(?:bottleneck|choke ?point|tight(?:est|ness)?)\b/i.test(sentence) && [...sentence.matchAll(/(?<![\d.$,])\d{1,3}(?![\d%]|[.,]\d)/g)].some((figure) => given.has(figure[0]));
  let added = false;
  const lines = text.split('\n').map((line) => {
    if (added) return line;
    const sentences = splitSentences(line);
    const at = sentences.findIndex(quotes);
    // The month may be said another way in the same paragraph: "scored back in June".
    if (at < 0 || SAYS_MONTH.test(line)) return line;
    added = true;
    return [...sentences.slice(0, at + 1), BOTTLENECK_MONTH, ...sentences.slice(at + 1)].join(' ');
  });
  return { text: added ? lines.join('\n') : text, added };
}
