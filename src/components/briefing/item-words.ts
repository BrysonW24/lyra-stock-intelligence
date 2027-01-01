import { BRIEFING_DESK_STYLE, BRIEFING_THEME_STYLE, briefingStamp, itemStyle, type Briefing, type BriefingItem } from '@/lib/briefing';
import { writtenBy } from '@/lib/updates/view';

/** A company Lyra follows, as the reader's list names it. */
export type BriefingCompany = { name: string; industry: string };

const MODEL_NAMES: Record<string, string> = {
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-fable-5-1': 'Claude Fable 5.1',
};

/** The model's name as a reader knows it, never its id: a Claude model without a name here is just Claude. */
export const researcher = (model: string) => MODEL_NAMES[model] ?? (model.startsWith('claude') ? 'Claude' : '');

/** A section's chip: a two-part name keeps its first part, as the drawing's "AI labs" and "Government" do. */
export const chipLabel = (label: string) => label.replace(/ (?:and .+|money)$/, '');

/** The section an item is under, in its chip's words: its standing desk, else its theme. */
export const sectionWords = (item: Pick<BriefingItem, 'desk' | 'theme'>) =>
  chipLabel((item.desk === 'news' ? BRIEFING_THEME_STYLE[item.theme] : BRIEFING_DESK_STYLE[item.desk]).label);

const symbolOf = (item: BriefingItem) => item.lyraSymbols[0] ?? item.ticker;

/** The headline's name without the listing its line already gives: "TTM Technologies (Nasdaq: TTMI)" is "TTM Technologies". */
const nameOf = (item: BriefingItem) =>
  item.headline.replace(/\s*\([^():]+:\s*([^()\s]+)\)/g, (listing: string, ticker: string) => (ticker === symbolOf(item) ? '' : listing)).trim() || item.headline;

/** A text's first word, small, without a possessive: "xAI's" is "xai". */
const firstWord = (text: string) => text.trim().split(/[\s'\u2019]/)[0].toLowerCase();

/**
 * A row's bold line. Both writers are told the headline is only the company or the subject and the lead is
 * the sentence, so the row leads with that takeaway; an item stored before there was one keeps its headline.
 * A takeaway that starts mid-sentence ("breaks ground on ...") gets the name in front, unless the small
 * letter is the name's own ("xAI raises ...").
 */
export function rowTitle(item: BriefingItem): string {
  if (!item.lead) return item.headline;
  const name = nameOf(item);
  return /^\p{Ll}/u.test(item.lead) && firstWord(item.lead) !== firstWord(name) ? `${name} ${item.lead}` : item.lead;
}

/** The headline's name, when the takeaway leads and does not say it. */
const unsaidName = (item: BriefingItem, said: string[]) => {
  const name = item.lead && nameOf(item) !== symbolOf(item) ? nameOf(item) : '';
  return name && ![rowTitle(item), ...said].some((words) => words.toLowerCase().includes(firstWord(name))) ? name : '';
};

/** The line under a row on /briefing, as drawn: "NVDA · AI labs". A name the bold line leaves out comes in the middle. */
export const itemLine = (item: BriefingItem): string =>
  [symbolOf(item), unsaidName(item, []), sectionWords(item), item.catchUp ? 'catch-up' : ''].filter(Boolean).join(' · ');

/**
 * The longer line, "NBIS · Nebius Group · AI cloud", on Updates and over an opened item: the ticker, the company as
 * the reader's list names it, and what it does. A company Lyra does not follow keeps the headline's name, and
 * its theme or desk.
 */
export function rowLine(item: BriefingItem, companies: Record<string, BriefingCompany>): string {
  const symbol = symbolOf(item);
  const company = item.lyraSymbols[0] ? companies[item.lyraSymbols[0]] : undefined;
  const style = itemStyle(item);
  // The headline's name comes down here when the takeaway leads; without one the headline is the bold line.
  const name = item.lead && nameOf(item) !== symbol ? nameOf(item) : '';
  // Beside a company from the list it is said only when it is something else that the bold line does not name.
  const parts = company ? [symbol, company.name, unsaidName(item, [company.name]), company.industry || style.label] : [symbol, name, style.label];
  return [...parts, item.catchUp ? 'catch-up' : ''].filter(Boolean).join(' · ');
}

/** How many items an edition has, in words. */
export const itemsWords = (count: number) => `${count} item${count === 1 ? '' : 's'}`;

/**
 * The source line's words, as drawn: "16 searches, 6 pages opened". Who wrote the edition comes first, then what it
 * read and what the checks took out, all stored with it.
 */
export function researchLine(briefing: Briefing): string | undefined {
  const model = researcher(briefing.model);
  const writer = briefing.provider ? writtenBy(briefing.provider) : model ? `Researched by ${model}` : '';
  const searches = briefing.searches > 0 ? `${briefing.searches} ${briefing.searches === 1 ? 'search' : 'searches'}` : '';
  const pages = briefing.pagesOpened > 0 ? `${briefing.pagesOpened} ${briefing.pagesOpened === 1 ? 'page' : 'pages'} opened` : '';
  const removed = briefing.removed > 0 ? `${itemsWords(briefing.removed)} removed by the checks` : '';
  const stamp = briefing.savedCopy ? briefingStamp(briefing.generatedAt) : '';
  const saved = briefing.savedCopy && (stamp ? `Saved edition · published ${stamp} Sydney` : 'Saved edition');
  return [saved, writer, [searches, pages].filter(Boolean).join(', '), removed].filter(Boolean).join(' · ') || undefined;
}
