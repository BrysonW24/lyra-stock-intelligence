/**
 * A read of one company gives a fact, what goes the other way and what to check next. The prompt asks for all
 * three; when an answer leaves one out, code adds it from the same stored evidence. No figure comes from a model.
 *
 * Left alone: a one-fact question, a refusal, two companies at once, and an answer that already has them.
 * Which side is "the other way" follows the scan: a score that fell is set beside what went right.
 * The lines never say the accounts back up the score or argue against it, since it reads price and volume only.
 */
import { accountsFromGrounding, DID_NOT, saysFailed } from '@/lib/ai/accounts-claims';
import { researchText, type CompanyResearch } from '@/lib/ai/company-research';
import { writtenDay } from '@/lib/local-day';
import { splitSentences } from '@/lib/sentences';
import type { HealthId } from '@/lib/sec/health';

export interface Sides {
  symbol: string;
  /** The day's change in the scan, for an answer with no figure in it. */
  fact: string | null;
  against: { text: string; given: (sentences: string[]) => boolean } | null;
  next: string;
}

const WOULD_SHOW: Record<HealthId, string> = {
  profit: 'a profit',
  cash: 'more cash coming in than going out',
  debt: 'enough cash to cover its long-term debt',
  sales: 'its sales growing',
  shares: 'a steady share count',
};

/** One company's two sides, from what Lyra holds. Null when it holds nothing that goes the other way. */
export function sidesOf(research: CompanyResearch[]): Sides | null {
  const [entry] = research;
  if (!entry || research.length !== 1) return null;
  const { symbol, lines } = entry;
  const scan = lines.find((line) => line.title === 'Score changes');
  const change = Number(/ ([+-]?\d+(?:\.\d+)?) points\.$/.exec(scan?.detail ?? '')?.[1] ?? NaN);
  const basis = scan?.more?.at(-1)?.replace(/\.$/, '');
  const fact = change && basis ? `${symbol}'s score ${change > 0 ? 'rose' : 'fell'} ${Math.abs(change)} ${Math.abs(change) === 1 ? 'point' : 'points'} (${basis}).` : null;

  const accounts = accountsFromGrounding(researchText([entry]))[0];
  const year = accounts && `the year to ${writtenDay(accounts.yearTo)}`;
  const nextAccounts = (shows: string) => `Whether ${symbol}'s next annual accounts show ${shows}.`;
  if (change < 0) {
    const sales = lines.find((line) => line.title.startsWith('SEC annual accounts, year to '))?.business;
    if (!sales || !/^Sales rose /.test(sales.change)) return null;
    return {
      symbol, fact, next: nextAccounts('its sales still growing'),
      against: {
        text: `${symbol}: ${sales.change} Source: ${sales.source}.`,
        given: (sentences) => sentences.some((one) => /\b(?:sales|revenue)\b/i.test(one) && /\b(?:rose|grew|grow(?:s|ing|th)?|up|increased?|higher)\b/i.test(one)),
      },
    };
  }
  if (accounts?.failed.length) {
    const { failed } = accounts;
    return {
      symbol, fact, next: nextAccounts(WOULD_SHOW[failed[0]!]),
      against: {
        text: `In ${symbol}'s SEC annual accounts for ${year}, ${failed.map((id) => DID_NOT[id]).join(', and ')}.`,
        given: (sentences) => failed.every((id) => sentences.some((one) => saysFailed(id, one))),
      },
    };
  }
  const theme = lines.find((line) => line.title === 'What could weaken the theme');
  const notes = lines.find((line) => line.title.startsWith('Theme notes, '))?.title.slice('Theme notes, '.length);
  if (!theme || !notes) return null;
  return {
    symbol, fact, next: `Whether ${symbol}'s score holds at the next scan.`,
    against: {
      text: `Lyra's theme notes of ${notes} say what could weaken it: ${theme.detail}`,
      given: (sentences) => sentences.some((one) => /\b(?:risks?|weaken|threat|could (?:hurt|slow|stall|fall))\b/i.test(one) && !/\b(?:no|little|low|without)\b/i.test(one)),
    },
  };
}

/** A question about the company as a whole. "What is its score?" and "When does it report?" want one fact. */
const BROAD = /\bhow(?:['’]s| is| are| has)\b.*\b(?:doing|going|looking|performing|tracking)\b|\btell me (?:more )?about\b|\bwalk me through\b|\bwhat do(?:es)? (?:you|lyra) (?:think|make|know|hold|have)\b|\bwhat(?:['’]s| is) (?:going on|happening|(?:your|the) (?:read|view|take))\b|\bwhat(?:['’]s| has)? changed\b|\bwhy (?:is|did|has|are|was)\b|\b(?:bull|bear) case\b|\bcase (?:for|against)\b|\b(?:strong|weak|risky)\b/i;
const REFUSES = /^(?:(?:sorry|unfortunately),? )?(?:but )?(?:I|Lyra)\b[^.]{0,20}?(?:\b(?:cannot|do not|does not|will not|unable)\b|n['’]t\b)/i;
const SAYS_NEXT = /\b(?:(?:to|worth) (?:check|watch)(?:ing)?|check next|watch for|next (?:annual |quarterly )?(?:report|results|accounts|quarter|earnings|scan|session|filing)|(?:would|could) (?:weaken|change) (?:this|that|the (?:read|picture|view)))\b/i;

export function withBothSides(text: string, question: string, sides: Sides | null | undefined): { text: string; added: string[] } {
  if (!sides?.against || !text.trim() || !BROAD.test(question) || REFUSES.test(text.trim())) return { text, added: [] };
  const sentences = text.split('\n').flatMap((line) => splitSentences(line));
  const lines: [string, string][] = [];
  if (sides.fact && !/\d/.test(text)) lines.push(['fact', `From the scan: ${sides.fact}`]);
  if (!sides.against.given(sentences)) lines.push(['other_side', `The other side: ${sides.against.text}`]);
  if (!sentences.some((one) => SAYS_NEXT.test(one))) lines.push(['next_check', `What to check next: ${sides.next}`]);
  return lines.length
    ? { text: `${text.trimEnd()}\n\n${lines.map(([, line]) => line).join('\n')}`, added: lines.map(([what]) => what) }
    : { text, added: [] };
}
