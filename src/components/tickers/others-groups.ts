import { placeAt } from '@/components/tickers/how-it-is-doing';
import type { OthersGroup, SharePart } from '@/components/tickers/AgainstOthers';
import { tradingCurrency } from '@/lib/fx';
import { knownGroupName } from '@/lib/group-names';
import { shortDayWords } from '@/lib/news/words';
import { countedAs } from '@/lib/news/read-story-days';
import { groupShares, type GroupShare } from '@/lib/news/talk-days';
import type { DayCounts } from '@/lib/news/usual-days';
import { getTheme, THEME_COMPANIES } from '@/lib/world-radar';
import type { TickerSetting } from '@/types/scanner';

/** A group of two says little more than one name's own count. */
const FEWEST = 3;
/** Names given a colour of their own beside this one. The rest are one grey part, with how many they are. */
const NAMED = 5;
/** The colours the drawing gives the others, so none is this name's own. */
const OTHER_SLOTS = [3, 4, 5, 6, 7] as const;

export interface GroupNames {
  id: string;
  label: string;
  /** "Robotics & Automation": what the group's names have in common, as the line under the share says it. */
  words: string;
  symbols: string[];
}

/** The theme this name is in, then the names Lyra scans in the same industry. US names only, as no other is counted. */
export function groupsFor(symbol: string, tickers: readonly TickerSetting[]): GroupNames[] {
  const slug = THEME_COMPANIES.find((company) => company.symbol === countedAs(symbol))?.theme;
  const theme = slug ? getTheme(slug) : undefined;
  // The worker's own groups, the ones every list names a company's industry by.
  const industry = knownGroupName(tickers.find((ticker) => ticker.symbol === symbol)?.category);
  // Two share classes are one company, counted once, under the one this page is about.
  const us = (names: string[]) => [...new Map([...names, symbol].filter((name) => tradingCurrency(name) === 'USD').map((name) => [countedAs(name), name])).values()];
  return [
    ...(theme ? [{ id: 'theme', label: theme.name, words: theme.name, symbols: us(THEME_COMPANIES.filter((company) => company.theme === slug).map((company) => company.symbol)) }] : []),
    ...(industry ? [{ id: 'industry', label: 'Similar companies', words: industry, symbols: us(tickers.filter((ticker) => knownGroupName(ticker.category) === industry && ticker.isActive && ticker.scanEnabled !== false).map((ticker) => ticker.symbol)) }] : []),
  ].filter(({ symbols }) => symbols.length >= FEWEST);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthWords = (month: string) => MONTHS[Number(month.slice(5)) - 1]!;

/** One group as the card draws it, or null when too few of its names, or too few days of theirs, are counted. */
export function othersGroup(symbol: string, group: GroupNames, counts: ReadonlyMap<string, DayCounts>, from: string, to: string): OthersGroup | null {
  // A name not counted on the last day has stopped being counted, or never was: it would leave no day read for all.
  const counted = new Map(group.symbols.flatMap((name) => (counts.get(name)?.has(to) ? [[name, counts.get(name)!] as const] : [])));
  if (!counted.has(symbol) || counted.size < FEWEST) return null;
  const shares = groupShares(counted, from, to);
  if (!shares) return null;
  const others = shares.all.rows.filter((row) => row.symbol !== symbol);
  const named = others.slice(0, NAMED).map((row) => row.symbol);
  const slots = new Map<string, SharePart['slot']>([[symbol, 0], ...[...named].sort().map((name, at) => [name, OTHER_SLOTS[at]!] as const)]);
  const rest = others.length - named.length;
  const parts = ({ rows }: GroupShare): SharePart[] => [
    ...rows.filter((row) => slots.has(row.symbol)).map((row) => ({ name: row.symbol, pct: row.pct, slot: slots.get(row.symbol)! })),
    ...(rest > 0 ? [{ name: `${rest} ${rest === 1 ? 'other' : 'others'}`, pct: rows.filter((row) => !slots.has(row.symbol)).reduce((sum, row) => sum + row.pct, 0), slot: 'other' as const }] : []),
  ];
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  return {
    id: group.id, label: group.label,
    of: `of stories about ${counted.size} names in ${group.words}, ${shortDayWords(from)} to ${shortDayWords(to)}${shares.all.days < span ? `, on the ${shares.all.days} days all were read` : ''}`,
    parts: parts(shares.all),
    months: shares.months.map((month) => ({ label: monthWords(month.month), parts: parts(month) })),
  };
}

/** One close a day for the days drawn: a day the market was shut keeps the close before it, and a day after the last close has none. */
export function closesOver(days: readonly string[], own: { dates: string[]; closes: number[] }): Array<number | null> {
  const last = own.dates.at(-1);
  return days.map((day) => {
    const at = last && day <= last ? placeAt(own.dates, day) : -1;
    return at < 0 ? null : own.closes[at]!;
  });
}
