/**
 * The morning read in full, as drawn in telegram-reads-full.html: the markets first, then the reader's own
 * names, the setups, what is coming up and the news. Each part gives the few lines that matter most, and the
 * full read has the rest. Composed by code from what Lyra stores. No model
 * writes any of it, and a figure that was not read is left out or said to be missing.
 *
 * A long morning is sent as two messages or more. A break falls between sections, and "Your names" opens
 * a message, so no figure is cut to make the read fit.
 *
 * Every price says its own day when that is not the day its heading gives. It describes and never advises.
 */
import type { EconomyIndicator } from '@/lib/economy/types';
import { nextAbsRelease, nextRbaDecision } from '@/lib/economy/release-dates';
import { detectInjectionAttempt } from '@/lib/ai/guardrails/injection';
import { escapeHtml as esc, visibleText } from '@/lib/notifications/telegram-templates';
import { SYDNEY } from '@/lib/notifications/briefing-mode';
import { SCORE_FROM_HOURLY } from '@/lib/score-words';
import { morningFundMove } from './fund-moves';
import { tradeCurrency } from '@/lib/symbols';
import { shortName } from '@/lib/market/cap-movers';
import { dayChangeSince, type InstrumentMove, type MoveFlag, type TechPulse, type WorldSnapshot } from '@/lib/world/compute';
import type { WorldRegion } from '@/lib/world/instruments';
import { fiveSessionsTo, pulseDays, pulseMoves } from '@/lib/world/pulse-days';
import { formatChange as signedChange, formatLevel, byTime, flagWords, regionParts, sessionLabel as withComma, unfinishedWords } from '@/lib/world/text';
import { addDays, articles, companyReports, day, dollars, finite, https, inPast, link, nameDays, stamp, valid, type CalendarItem, type Inputs, type NameDay } from './briefing-edition';
import { bellRung, forReader } from './daily-read';
import { pulse, pulseSentence } from './pulse';
import { usSession, type CapMove } from './pulse-inputs';

/** The most a reader sees in one message. Telegram refuses one over 4,096, and the heading needs room for "2 of 2". */
export const NOTE_CHARS = 3_800;

export interface MorningInputs extends Inputs {
  /** The reader's names priced one by one from daily closes, by symbol. A name that is missing uses the scan's close. */
  prices?: ReadonlyMap<string, InstrumentMove>;
  /** The Australian figures. */
  economy?: readonly EconomyIndicator[];
}

export interface MorningNote {
  label: string;
  /** One Telegram message each, in order. */
  messages: string[];
  /** What each message shows, so that a later read does not show it again. */
  keys: string[][];
}

export interface Section {
  /** The heading, already HTML. */
  head: string;
  lines: string[];
  keys?: string[];
  /** Said once at the end of the message the section is in. Already HTML. */
  foot?: string;
}

const TITLE = 'Lyra morning read';
const FOOTER = '<i>Research, not financial advice.</i>';
/** "+0.6%". A move that rounds to nothing has no sign. */
export const formatChange = (...move: Parameters<typeof signedChange>) => signedChange(...move).replace(/^[+-](?=0\.0+(%| pts)$)/, '');
/** 'Fri 18 Dec', as the drawing writes a day. */
export const dayLabel = (session: string | null) => withComma(session).replace(',', '');
export const arrow = (n: number | null) => (n === null || Math.abs(n) < 0.05 ? '➖' : n > 0 ? '🔺' : '🔻');
/** The same three in this read: a dot in the colour of the move, which a red triangle on a rise is not. */
const mark = (n: number | null) => (n === null || Math.abs(n) < 0.05 ? '➖' : n > 0 ? '🟢' : '🔴');
/** "Arista, Nebius, Broadcom and 2 others". */
const some = (names: string[], most: number) => {
  const left = names.length - most;
  return `${names.slice(0, most).join(', ')}${left > 0 ? ` and ${left} ${left === 1 ? 'other' : 'others'}` : ''}`;
};
/** "Cisco" for Cisco Systems, "Arista" for Arista Networks: what a person calls the company. */
const everyday = (name: string) => shortName(name).replace(/\s+(?:Networks|Systems)$/, '');
export const dots = (parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(' · ');
/** Keep a price and its move together. Wrap between facts before Telegram needs to. */
export function phoneRows(parts: Array<string | null | undefined | false>): string {
  const lines: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    const last = lines.at(-1);
    const pair = dots([last, part]);
    if (last && visibleText(pair).length <= 32) lines[lines.length - 1] = pair;
    else lines.push(part);
  }
  return lines.join('\n');
}

/** One name: who it is, then its price and what follows. The price always starts a line, so it is in one place down the list. */
export const nameRows = (who: Array<string | null | undefined | false>, facts: Array<string | null | undefined | false>) => [phoneRows(who), phoneRows(facts)].filter(Boolean).join('\n');

/** Lead with the publisher so it cannot be stranded after the link. */
export function newsLine({ text, url, source }: { text: string; url: string; source: string }): string {
  const publisher = source.trim();
  const match = /^(.*\S)\s+[-–—|]\s+(.+?)$/u.exec(text.trim());
  const title = publisher && match?.[2]?.toLowerCase() === publisher.toLowerCase() ? match[1]! : text;
  return '• ' + dots([publisher ? esc(publisher) : 'Source unavailable', link(url, title)]);
}

const rows = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
/** "AI software", "chip equipment": lower case, but for a word that is all capitals. */
export const industryWords = (industry: string | null | undefined) => (industry ? esc(industry.split(' ').map((w) => (/^[A-Z0-9&-]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ')) : null);
export const bold = (text: string) => `<b>${esc(text)}</b>`;

/** "US$52.40". A market whose currency Lyra does not know gives the figure alone, never a dollar sign. */
export function price(symbol: string, value: number): string {
  const amount = value < 1 ? value.toPrecision(3) : value.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const currency = tradeCurrency(symbol);
  return `${currency === 'USD' ? 'US$' : currency === 'AUD' ? 'A$' : ''}${amount}`;
}

const SHORT: Record<string, string> = { '^SOX': 'US chips', '^VIX': 'VIX', '^TNX': 'US 10-year yield', XLK: 'US tech sector', IGV: 'US software', KWEB: 'China internet', '000001.SS': 'Shanghai' };
export const label = (move: InstrumentMove) => esc(SHORT[move.symbol] ?? move.label);
/** The day a move is from, when its heading gives another, and "now" while its market is open. A heading that says "now" passes an empty `open`. */
const own = (move: InstrumentMove, against: string | null, open: string) => dots([dayChangeSince(move) && `since ${dayLabel(dayChangeSince(move))}`, move.trading ? open : against && move.session !== against && dayLabel(move.session)]);
/** A yen rate is a figure in the hundreds: two decimals, where a dollar rate has four. */
export const level = (move: InstrumentMove) => esc(move.kind === 'fx' && move.last >= 10 ? move.last.toFixed(2) : formatLevel(move));
/** "S&P 500 6,812 (+0.6%)": the figure and its move. */
export function gauge(move: InstrumentMove, against: string | null, open = 'now'): string {
  const when = own(move, against, open);
  return `${label(move)} ${level(move)} (${formatChange(move.change1d, move.unit)}${when ? `, ${esc(when)}` : ''})`;
}
/** The same for a gauge whose day has not finished: the time it last traded, unless that is `said` already. */
export function gaugeAt(move: InstrumentMove, against: string | null, ms: number, said = false): string {
  const going = unfinishedWords(move, new Date(ms));
  return going === null ? gauge(move, against) : gauge({ ...move, trading: true }, against, said ? '' : going);
}
/** "Kaito Precision -1.4%": a share on the board, by its move alone. */
export function chip(move: InstrumentMove, against: string | null, open = 'now'): string {
  const when = own(move, against, open);
  return `${label(move)} ${formatChange(move.change1d, move.unit)}${when ? ` (${esc(when)})` : ''}`;
}

export interface Place {
  region: WorldRegion;
  emoji: string;
  name: string;
  lead: string[];
}
export const REGIONS: Place[] = [
  { region: 'us', emoji: '🌎', name: 'United States', lead: ['^GSPC', '^NDX', '^DJI'] },
  { region: 'europe', emoji: '🌍', name: 'Europe', lead: ['^STOXX', '^GDAXI', '^FTSE', '^FCHI'] },
  { region: 'asia', emoji: '🌏', name: 'Asia', lead: ['^N225', '^HSI', '^KS11', '^TWII', '000001.SS'] },
  { region: 'australia', emoji: '🇦🇺', name: 'Australia', lead: ['^AXJO', '^AXIJ'] },
];
export const DATA_CENTRES = ['NXT.AX', 'GMG.AX'];
/** The technology shares a region names: the ones that moved most. */
export const TECH_NAMES = 4;

/** The day most of these moves are from. A tie goes to the later one. */
export function mostSession(moves: ReadonlyArray<{ session: string | null }>): string | null {
  const count = new Map<string, number>();
  for (const m of moves) if (m.session) count.set(m.session, (count.get(m.session) ?? 0) + 1);
  return [...count].sort(([a, n], [b, k]) => k - n || b.localeCompare(a))[0]?.[0] ?? null;
}

function region(world: WorldSnapshot, { region: id, emoji, name, lead }: Place): Section | null {
  const on = world.moves.filter((m) => m.region === id && m.change1d !== null);
  const board = on.filter((m) => !m.themeOnly);
  // The day most of its exchanges last traded, so that a market shut for a holiday carries its own date.
  const session = mostSession(board.filter((m) => m.kind === 'index'));
  if (!session) return null;
  const trading = board.some((m) => m.kind === 'index' && m.trading);
  const place = (m: InstrumentMove) => (lead.includes(m.symbol) ? lead.indexOf(m.symbol) : lead.length);
  const indices = board.filter((m) => (m.kind === 'index' || m.kind === 'fund') && !m.smallCap).sort((a, b) => place(a) - place(b));
  const first = indices.filter((m) => lead.includes(m.symbol));
  const others = indices.filter((m) => !lead.includes(m.symbol));
  const small = board.filter((m) => m.smallCap);
  const { futures } = regionParts({ region: id, label: name, session, trading, moves: board });
  // The scan covers US shares under its own heading. A region without one names its largest technology moves here.
  const tech = id === 'us' ? [] : board.filter((m) => m.kind === 'stock').sort((a, b) => Math.abs(b.change1d!) - Math.abs(a.change1d!)).slice(0, TECH_NAMES);
  const centres = on.filter((m) => DATA_CENTRES.includes(m.symbol));
  return {
    head: `${emoji} ${bold(name)} - ${esc(dayLabel(session))}${trading ? ', trading now' : ' close'}`,
    lines: [
      ...first.map((m) => gauge(m, session)),
      small.map((m) => `Small caps: ${gauge(m, session)}${m.change5d !== null ? `, 5 sessions ${formatChange(m.change5d)}` : ''}`).join('\n'),
      ...others.map((m) => chip(m, session)),
      tech.length ? `Tech: ${tech.map((m) => chip(m, session)).join('\n')}` : '',
      centres.length ? `Data centres: ${centres.map((m) => chip(m, session)).join('\n')}` : '',
      ...futures.map((f) => `${f.live ? 'Futures now' : `Futures, ${esc(dayLabel(f.session))}`}\n${f.moves.map((m) => `${esc(m.label.replace(/ futures$/, ''))} ${formatChange(m.change1d, m.unit)}`).join('\n')}`),
    ].filter(Boolean),
  };
}

/** The three markets the read names in Europe and in Asia, the same ones every day (the founder, 27 Dec 2026). The others are on the full read. */
const ABROAD: Partial<Record<WorldRegion, Array<[symbol: string, name: string]>>> = {
  europe: [['^STOXX', 'STOXX 600'], ['^FTSE', 'FTSE 100'], ['^GDAXI', 'DAX']],
  asia: [['^N225', 'Nikkei 225'], ['^HSI', 'Hang Seng'], ['000001.SS', 'Shanghai']],
};

/** "🟢 DAX, Wed 23 Dec +1.4%": one market a line, by its move alone, with its day when the heading gives another. */
function abroad(world: WorldSnapshot, { region: id, emoji, name }: Place): Section | null {
  const board = world.moves.filter((m) => m.region === id && m.kind === 'index' && m.change1d !== null && !m.themeOnly);
  const listed = ABROAD[id]!.flatMap(([symbol, called]) => {
    const move = board.find((m) => m.symbol === symbol);
    return move ? [{ move, called }] : [];
  });
  // The day most of the region's exchanges last traded, not only these three.
  const session = mostSession(board);
  if (!session || !listed.length) return null;
  return {
    head: `${emoji} ${bold(name)} · ${esc(dayLabel(session))}`,
    lines: listed.map(({ move, called }) => `${mark(move.change1d)} ${esc([called, own(move, session, 'now')].filter(Boolean).join(', '))} ${formatChange(move.change1d, move.unit)}`),
  };
}

/** The facts a move can carry. A name is told by the newest one true of it: what it did this week or that day before how far it has fallen. */
const NEWEST: MoveFlag[] = ['stress', 'week_selloff', 'sharp_drop', 'week_rally', 'sharp_rise', 'bear_market', 'correction'];
/** The order the facts are told in, as the board weighs them (FLAG_WEIGHT in compute.ts). */
const HEAVIEST: MoveFlag[] = ['bear_market', 'stress', 'week_selloff', 'sharp_drop', 'correction', 'week_rally', 'sharp_rise'];

/** "Thu 24 Dec", or "Thu 24 to Sun 27 Dec" for more than one day. */
function span(from: string, to: string): string {
  const [first, last] = [dayLabel(from), dayLabel(to)];
  const month = last.slice(last.lastIndexOf(' '));
  return first === last ? last : `${first.endsWith(month) ? first.slice(0, -month.length) : first} to ${last}`;
}

/** Three facts at most, a line each, with the day it runs to. Names share a line when the fact is the same, and a move only when its days are too. */
function worthKnowing(world: WorldSnapshot, allowed: (symbol: string) => boolean): Section | null {
  const facts = new Map<string, { flag: MoveFlag; moves: InstrumentMove[] }>();
  for (const move of world.notable ?? []) {
    const flag = allowed(move.symbol) && NEWEST.find((fact) => move.flags.includes(fact));
    if (!flag) continue;
    // A coin with no bar for the day before moved over more than one day, and says which.
    const since = dayChangeSince(move);
    const words = flag === 'week_selloff' || flag === 'week_rally' ? `over five sessions to ${dayLabel(move.session)}` : flag === 'sharp_drop' || flag === 'sharp_rise' ? (since ? `from ${span(since, move.session)}` : `on ${dayLabel(move.session)}`) : flagWords(move, flag);
    const key = `${flag}/${words}`;
    facts.set(key, { flag, moves: [...(facts.get(key)?.moves ?? []), move] });
  }
  const called = (m: InstrumentMove) => (m.symbol === '^SOX' ? 'US chip shares' : label(m));
  const size = (n: number | null, m: InstrumentMove) => formatChange(n, m.unit).replace(/^[+-]/, '');
  const lines = [...facts]
    .sort(([, a], [, b]) => HEAVIEST.indexOf(a.flag) - HEAVIEST.indexOf(b.flag))
    .slice(0, 3)
    .map(([key, { flag, moves }]) => {
      const words = key.slice(flag.length + 1);
      const fact = words.charAt(0).toUpperCase() + words.slice(1);
      if (flag === 'stress') return `${esc(fact)}: ${some(moves.map((m) => `${called(m)} ${level(m)}, ${esc(dayLabel(m.session))}`), 4)}.`;
      if (flag === 'bear_market' || flag === 'correction') {
        const days = moves.slice(0, 4).map((m) => m.session).sort();
        return `${esc(moves.length > 1 ? fact.replace(/\bits\b(.*)high$/, 'their$1highs') : fact)}, ${esc(span(days[0]!, days.at(-1)!))}: ${some(moves.map(called), 4)}.`;
      }
      const rose = flag === 'week_rally' || flag === 'sharp_rise';
      const by = (m: InstrumentMove) => size(flag === 'week_selloff' || flag === 'week_rally' ? m.change5d : m.change1d, m);
      return `${rose ? '🟢' : '🔴'} ${some(moves.map((m, i) => `${called(m)} ${i ? '' : rose ? 'rose ' : 'fell '}${by(m)}`), 4)} ${esc(words)}.`;
    });
  return lines.length ? { head: `💡 ${bold('Worth knowing')}`, lines } : null;
}

/** The gauges in the drawing's order: fear and the cost of money, currencies, then what is dug up. */
export const GAUGES = [
  ['AUDUSD=X', 'JPY=X', 'EURUSD=X'],
  ['GC=F', 'CL=F', 'BTC-USD'],
  ['^VIX', '^TNX'],
];

function macro(world: WorldSnapshot, ms: number): Section | null {
  const read = GAUGES.map((group) => group.flatMap((symbol) => world.moves.find((m) => m.symbol === symbol && m.change1d !== null) ?? []));
  const session = mostSession(read.flat());
  if (!session) return null;
  // Gold, currencies and bitcoin trade on past the day in the heading, so they give the time of their price.
  const lines = read.flatMap((group) => byTime(group, new Date(ms)).map(({ lead, moves }) => `${lead ? esc(lead.trim()) + '\n' : ''}${moves.map((m) => gaugeAt(m, session, ms, lead !== '')).join('\n')}`));
  return { head: `🧭 ${bold('Macro')} - ${esc(dayLabel(session))}`, lines };
}

export const TECH: Record<Exclude<TechPulse['level'], 'unknown'>, [string, string]> = {
  selloff: ['⚠️', 'selling off'],
  weak: ['🔻', 'weak'],
  steady: ['➖', 'steady'],
  firm: ['🔺', 'firm'],
  rally: ['🔺', 'rallying'],
};

const PULSE_MARK: Record<keyof typeof TECH, string> = { selloff: '⚠️', weak: '🔴', steady: '➖', firm: '🟢', rally: '🟢' };

/** The Tech pulse part of the morning note. Exported so its words can be checked on their own. */
export function tech(world: WorldSnapshot, allowed: (symbol: string) => boolean): Section | null {
  const read = world.techPulse;
  if (!read?.level || read.level === 'unknown') return null;
  const [, word] = TECH[read.level];
  // The day, or days, the five sessions end on, from the names the pulse counts. Where those days differ, each
  // fall and gain says its own; on one day they take the sentence's.
  const counted = pulseMoves(world);
  const over = fiveSessionsTo(counted, (session) => esc(dayLabel(session))) ?? 'five sessions';
  const mixed = pulseDays(counted).length > 1;
  const week = (list: InstrumentMove[], up: boolean) => dots(list.filter((m) => allowed(m.symbol) && m.change5d !== null && (up ? m.change5d > 0 : m.change5d < 0)).map((m) => `${label(m)} ${formatChange(m.change5d, m.unit)}${mixed ? ` (${esc(dayLabel(m.session))})` : ''}`));
  const falls = week(read.worst, false);
  const gains = week(read.best, true);
  return {
    head: `${PULSE_MARK[read.level]} ${bold(`Tech pulse: ${word}`)}`,
    lines: [
      `${read.down5d} of ${read.count} tech names and gauges are down over ${over} (average ${formatChange(read.avg5d)}).`,
      falls && `🔴 Biggest falls: ${falls}`,
      gains && `🟢 Biggest gains: ${gains}`,
    ].filter(Boolean),
  };
}

function themes(input: Inputs): Section | null {
  const list = (input.themeRanks ?? input.world?.themes ?? [])
    .flatMap((t) => (t.count >= 3 && t.avg5d !== null && Number.isFinite(t.avg5d) ? [{ label: t.label, avg5d: t.avg5d }] : []))
    .sort((a, b) => b.avg5d - a.avg5d);
  const to = input.themesTo ?? usSession(input.world);
  return list.length ? { head: `🧩 ${bold('Themes over five sessions')}${to ? `, US shares to ${esc(dayLabel(to))}` : ''}`, lines: rows(list, 3).map((group) => phoneRows(group.map((t) => `${esc(t.label)} ${formatChange(t.avg5d)}`))) } : null;
}

/** Company moves, each with the headline that names it. That the headline caused the move is not known, so it is not said. */
function caps(input: Inputs, ms: number, head: string, moves: CapMove[] | null | undefined): Section | null {
  const shown = (moves ?? []).filter((m) => valid(m.symbol) && Number.isFinite(m.changePct) && inPast(m.session, ms, 5 * day) && !input.previous.has(`cap/${m.symbol}/${m.session}`)).slice(0, 5);
  const session = shown[0]?.session;
  if (!session) return null;
  return {
    head: `${head} - ${esc(dayLabel(session))}`,
    lines: shown.map((m) => {
      const news = m.news && inPast(m.news.at, ms, day) && !detectInjectionAttempt(m.news.text) ? m.news : null;
      const url = news?.url ? https(news.url) : null;
      const told = news ? `: ${url ? link(url.href, news.text) : esc(news.text)} - ${esc(news.source.slice(0, 48))}` : '';
      return `${mark(m.changePct)} ${bold(m.name.slice(0, 40))} (${esc(m.symbol)}) ${formatChange(m.changePct)}${m.trading ? ' so far' : ''}${m.session !== session ? ` (${esc(dayLabel(m.session))})` : ''}${told}`;
    }),
    // The story beside a move is told here, so the news below does not tell it again.
    keys: shown.flatMap((m) => {
      const url = m.news?.url && inPast(m.news.at, ms, day) ? https(m.news.url) : null;
      return [`cap/${m.symbol}/${m.session}`, ...(url ? [url.origin + url.pathname + url.search] : [])];
    }),
  };
}

export const SETUP: Record<string, string> = { strong_setup: 'strong setup', watchlist_setup: 'watch setup' };

export interface Name {
  symbol: string;
  company: string | null;
  industry: string | null;
  last: number | null;
  change: number | null;
  week: number | null;
  session: string | null;
  trading: boolean;
  scan: NameDay | undefined;
}

/** "score 62 to 71, now a watch setup". A name outside the scan has no score, and says so. */
function scored({ symbol, scan }: Name): string {
  if (!scan) return symbol.includes('.') ? 'not scored: Lyra scores US names' : 'not in the scan';
  const now = SETUP[scan.status];
  const was = SETUP[scan.priorStatus ?? ''];
  // "Now" says that something changed, so it needs an earlier scan to have changed from.
  const changed = typeof scan.priorStatus === 'string' && now !== was;
  const state = now ? `${changed ? 'now a' : 'a'} ${now}` : was ? `no longer a ${was}` : 'no setup';
  if (scan.score === null) return state;
  const from = scan.priorScore !== null && Math.round(scan.priorScore) !== Math.round(scan.score) ? `${Math.round(scan.priorScore)} to ` : '';
  return `score ${from}${Math.round(scan.score)}, ${state}`;
}

export const titled = (n: Name) => (n.company && n.company.trim().toUpperCase() !== n.symbol.toUpperCase() ? `${bold(n.company.slice(0, 40))} (${esc(n.symbol)})` : bold(n.symbol));
// Keep score commentary in the dedicated scan and watchlist sections.
// The heading names the most common price day. Do not date an undated price by implication.
export function holdingSection(held: Name[], details: (n: Name) => Array<string | false | null>, marker: (n: number | null) => string = mark): Section | null {
  if (!held.length) return null;
  const pricedNames = held.filter((n) => n.last !== null);
  const on = pricedNames.every((n) => n.session) ? mostSession(pricedNames) : null;
  return {
    head: `💼 ${bold('Your names')}${on ? ` · ${esc(dayLabel(on))}` : ''}`,
    lines: held.map((n) => {
      const heading = `${marker(n.change)} ${titled(n)}`;
      const when = n.session && n.session !== on ? ` (${dayLabel(n.session)})` : '';
      const quote = n.last === null ? 'no price read' : dots([
        price(n.symbol, n.last), n.change !== null && formatChange(n.change),
      ]) + (n.trading ? ' so far' : '') + when;
      return nameRows([heading, industryWords(n.industry)], [quote, ...details(n)]);
    }),
  };
}

/** "US$52.40 · -2.1%", with its day when the heading gives another. */
const priced = (n: Name, against: string | null) =>
  n.last === null ? 'no price read' : dots([price(n.symbol, n.last), n.change !== null && `${formatChange(n.change)}${n.trading ? ' so far' : ''}${n.session && n.session !== against ? ` (${dayLabel(n.session)})` : ''}`]);

/** A name the reader watches, and the level they set. */
export type Watched = Name & { level: number | null };
/** Percent from the level the reader set, or null when there is no level or no price. */
export const levelGap = (n: Watched) => (n.level !== null && n.level > 0 && n.last !== null ? 100 * (n.last / n.level - 1) : null);
export function againstLevel(n: Watched): string {
  const gap = levelGap(n);
  return gap === null ? '' : `${Math.abs(gap).toFixed(1)}% ${gap >= 0 ? 'above' : 'below'} the level you set, ${price(n.symbol, n.level!)}`;
}

/** The reader's own names, each with one price, and the scan they are scored from. */
export function readerNames(input: Inputs, world: WorldSnapshot | null, allowed: (symbol: string) => boolean, prices: MorningInputs['prices'], ms: number) {
  const { days, session } = nameDays(input.scans, input.prior ?? []);
  const companies = new Map((input.companies ?? []).map((c) => [c.symbol, c]));
  const name = (symbol: string): Name => {
    const read = prices?.get(symbol) ?? world?.moves.find((m) => m.symbol === symbol);
    const scan = days.get(symbol);
    const about = companies.get(symbol);
    const known = { symbol, company: about?.company_name ?? (read && read.label !== symbol ? read.label : null), industry: about?.industry ?? null, scan };
    // The price, the move and the day come from one source, so they always belong together.
    return read
      ? { ...known, last: read.last, change: read.change1d, week: read.change5d, session: read.session, trading: (read.trading && !bellRung(read, ms)) || unfinishedWords(read, new Date(ms)) !== null }
      : { ...known, last: scan?.close ?? null, change: scan?.change ?? null, week: null, session: scan ? session : null, trading: false };
  };
  const held = [...new Set((input.holdings ?? []).filter((s) => valid(s) && allowed(s)))].map(name);
  const watched: Watched[] = (input.watched ?? []).filter((w) => valid(w.symbol) && allowed(w.symbol) && !held.some((h) => h.symbol === w.symbol)).map((w) => ({ ...name(w.symbol), level: finite(w.target_price) }));
  return { days, session, companies, held, watched, mine: new Set([...held, ...watched].map((n) => n.symbol)) };
}

/** The instant a clock in this timezone shows these minutes past midnight, whatever the season. */
export function instant(date: string, minutes: number, timeZone: string): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
  const shown = (at: number) => Date.parse(`${new Date(at).toLocaleString('sv-SE', { timeZone }).replace(' ', 'T')}Z`);
  const guess = wall - (shown(wall) - wall);
  return guess - (shown(guess) - wall);
}
export const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { timeZone: SYDNEY, hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(/\s/g, '').toLowerCase();

/**
 * One row of the stored calendar in Sydney's day and time. The worker writes the time into the title:
 * "RBA Board Minutes (11:30am Sydney)", "FOMC rate decision (2:00pm ET)", dated by the day in New York.
 * `at` is null when the row gives no time.
 */
export function calendarLine(row: CalendarItem): { on: string; at: number | null; text: string } {
  const on = row.event_date.slice(0, 10);
  const source = row.source_name?.replace(/^(RBA|Federal Reserve)\b.*/, '$1');
  const from = source === 'RBA' && /^RBA\b/.test(row.title) ? null : source;
  const [whole, hour, minute, half, zone] = /\s*\((\d{1,2}):(\d{2})(am|pm) (Sydney|ET)\)$/.exec(row.title) ?? [];
  if (!whole) return { on, at: null, text: dots([esc(row.title), from && esc(from)]) };
  const title = esc(row.title.slice(0, -whole.length).replace(/^FOMC\b/, 'US Fed'));
  const minutes = ((Number(hour) % 12) + (half === 'pm' ? 12 : 0)) * 60 + Number(minute);
  if (zone === 'Sydney') return { on, at: instant(on, minutes, SYDNEY), text: dots([`${title}, ${hour}${minute === '00' ? '' : `:${minute}`}${half}`, from && esc(from)]) };
  const at = instant(on, minutes, 'America/New_York');
  return { on: new Date(at).toLocaleDateString('en-CA', { timeZone: SYDNEY }), at, text: dots([`${title}, ${clock(at)}`, from && esc(from)]) };
}

/** What is due, soonest first. What was due earlier today has happened, so it is left out. `none` is said of a day with nothing left on it. */
export function comingUp(input: Inputs, date: string, ms: number, own: Set<string>, name: (symbol: string) => string, most = 10, none = 'no events listed'): Section | null {
  const until = addDays(date, 14);
  const items: Array<{ on: string; rank: number; text: string }> = [];
  const reporting = new Map<string, string[]>();
  for (const e of input.earnings ?? []) if (e.date >= date && e.date <= until) reporting.set(e.date, [...new Set([...(reporting.get(e.date) ?? []), e.symbol])]);
  const followed = new Set([...(input.companies ?? []).map((c) => c.symbol), ...own]);
  for (const [on, symbols] of reporting) {
    const yours = symbols.filter((s) => own.has(s));
    const others = symbols.filter((s) => followed.has(s) && !own.has(s)).length;
    for (const s of yours) items.push({ on, rank: 0, text: `${esc(name(s))} results, yours` });
    if (others) items.push({ on, rank: 2, text: `${others}${yours.length ? ' other' : ''} ${others === 1 ? 'company' : 'companies'} Lyra follows ${others === 1 ? 'reports' : 'report'}${yours.length ? '' : ', none yours'}` });
  }
  const next = (find: (from: string) => string | null, minutes: number) => {
    const on = find(date);
    return on === date && instant(on, minutes, SYDNEY) <= ms ? find(addDays(date, 1)) : on;
  };
  const rba = next(nextRbaDecision, 14 * 60 + 30);
  for (const e of input.calendar ?? []) {
    if (e.importance === 'low' || !e.title) continue;
    const { on, at, text } = calendarLine(e);
    // The stored calendar has the RBA's decision too: it is told once, from the RBA's own schedule below.
    if (on < date || on > until || (at !== null && at <= ms) || (on === rba && /^RBA\b.*\bdecision\b/i.test(e.title))) continue;
    items.push({ on, rank: 1, text });
  }
  if (rba) items.push({ on: rba, rank: 1, text: 'RBA rate decision, 2:30pm' });
  for (const [release, text] of [['cpi', 'ABS inflation, 11:30am'], ['labourForce', 'ABS jobs, 11:30am']] as const) {
    const on = next((from) => nextAbsRelease(release, from), 11 * 60 + 30);
    if (on) items.push({ on, rank: 1, text });
  }
  const sorted = items.sort((a, b) => a.on.localeCompare(b.on) || a.rank - b.rank).slice(0, most);
  // Said even when it is nothing, because "what is due today" is a question the read answers. A calendar
  // that could not be read is not an empty one, and the list then says that something may be missing.
  const unread = input.calendarUnread || input.earningsUnread;
  const today = unread ? ['• A calendar could not be read, so something may be missing here'] : !none || sorted.some((i) => i.on === date) ? [] : [`• Today: ${none}`];
  return sorted.length || unread ? { head: `🗓️ ${bold('Coming up')}`, lines: [...today, ...sorted.map((i) => `• ${i.on === date ? bold('Today') : esc(dayLabel(i.on).replace(/^\w+ /, ''))}: ${i.text}`)] } : null;
}

/** "Nov" for 2026-11, "Sep quarter" for 2026-Q3. */
function shortPeriod(period: string): string {
  const [, year, quarter, month] = /^(\d{4})-(?:Q([1-4])|(\d{2}))$/.exec(period) ?? [];
  if (!year) return period;
  const name = new Date(Date.UTC(Number(year), (quarter ? Number(quarter) * 3 : Number(month)) - 1, 15)).toLocaleDateString('en-AU', { month: 'short', timeZone: 'UTC' }).slice(0, 3);
  return quarter ? `${name} quarter` : name;
}

function economy(indicators: readonly EconomyIndicator[] | undefined): Section | null {
  const read = (id: string, words: (value: string, period: string) => string) => {
    const one = (indicators ?? []).find((i) => i.id === id && i.provenance === 'live' && Number.isFinite(i.value));
    return one ? words(id === 'cashRate' ? one.value.toFixed(2) : one.value.toFixed(1), one.period ? ` (${shortPeriod(one.period)})` : '') : null;
  };
  const lines = [
    phoneRows([read('cashRate', (v, p) => `Cash rate ${v}%${p}`), read('cpi', (v, p) => `Inflation ${v}% a year${p}`)]),
    phoneRows([read('unemployment', (v, p) => `Unemployment ${v}%${p}`), read('wages', (v, p) => `Wages ${v}% a year${p}`)]),
  ].filter(Boolean);
  return lines.length ? { head: `📈 ${bold('Australian economy')}, latest figures`, lines } : null;
}

/** The sections in messages. A break falls between two sections, and inside one only when it is longer than a message by itself. */
function pack(parts: Section[][], intro: string): Array<Section[]> {
  const size = (sections: Section[]) => visibleText([...sections.map(render), ...feet(sections)].join('\n\n')).length;
  // The heading, the opening words, the line about the scores and the footer, whichever message they land in.
  const room = NOTE_CHARS - visibleText(intro).length - FOOTER.length - SCORE_FROM_HOURLY.length - 62;
  const all = parts.flat();
  if (size(all) <= room) return [all];
  return parts.flatMap((sections) => {
    const messages: Section[][] = [[]];
    for (const section of sections.flatMap((s) => split(s, room))) {
      if (messages.at(-1)!.length && size([...messages.at(-1)!, section]) > room) messages.push([]);
      messages.at(-1)!.push(section);
    }
    return messages.filter((m) => m.length);
  });
}
function split(section: Section, room: number): Section[] {
  const pieces: Section[] = [{ ...section, lines: [] }];
  for (const line of section.lines) {
    const next = { ...pieces.at(-1)!, lines: [...pieces.at(-1)!.lines, line] };
    if (visibleText(render(next)).length > room && pieces.at(-1)!.lines.length) pieces.push({ head: `${section.head}, continued`, lines: [line] });
    else pieces[pieces.length - 1] = next;
  }
  return pieces;
}
/** The sections as messages: the title and the opening words on the first, the link and the footer on the last. */
/** " · score 71", as scored() and standing() print it, and a setup's own line, "Score 38 to 70". Every one is the hourly scan's. */
const SCORED = /(?: · s|\n *[Ss])core \d/;

export function inMessages(name: string, emoji: string, date: string, intro: string, parts: Section[][], app: string): MorningNote {
  const messages = pack(parts, intro);
  const label = `${emoji} ${bold(name)}`;
  const title = `${label}\n${esc(dayLabel(date))}`;
  const open = `🔗 ${link(`${app}/updates/read`, 'Open the full read')}\n${FOOTER}`;
  return {
    label: name,
    messages: messages.map((sections, i) =>
      [
        [messages.length > 1 && i > 0 ? `${label} · ${i + 1} of ${messages.length}` : title, i === 0 ? intro : ''].filter(Boolean).join('\n'),
        ...sections.map(render),
        ...feet(sections),
        ...(sections.some((s) => s.lines.some((line) => SCORED.test(line))) ? [esc(SCORE_FROM_HOURLY)] : []),
        ...(i === messages.length - 1 ? [open] : []),
      ].join('\n\n'),
    ),
    keys: messages.map((sections) => sections.flatMap((s) => s.keys ?? [])),
  };
}
const render = (s: Section) => [s.head, ...s.lines].join('\n');
const feet = (sections: Section[]) => sections.flatMap((s) => s.foot ?? []);

export function composeMorning(date: string, ms: number, raw: MorningInputs, app: string): MorningNote | null {
  const { input, world, allowed } = forReader(raw, ms);
  const { days, session, companies, held, watched, mine } = readerNames(input, world, allowed, raw.prices, ms);

  // --- The markets ---
  const all = [...days.values()].filter((d) => d.change !== null).sort((a, b) => b.change! - a.change!) as Array<NameDay & { change: number }>;
  const mid = all.length ? (all[Math.floor((all.length - 1) / 2)]!.change + all[Math.ceil((all.length - 1) / 2)]!.change) / 2 : 0;
  const movers = (list: typeof all) => phoneRows(list.map((d) => `${esc(d.symbol)} ${formatChange(d.change)}`));
  const up = all.filter((d) => d.change > 0);
  const down = all.filter((d) => d.change < 0);
  const scanned: Section | null =
    all.length >= 5 && session
      ? {
          head: `📊 ${bold(`Lyra's ${all.length} names`)} - ${esc(dayLabel(session))} session`,
          lines: [`${up.length} up · ${down.length} down · median ${formatChange(mid)}`, up.length ? `🚀 Led: ${movers(up.slice(0, 3))}` : '', down.length ? `🔴 Fell most: ${movers(down.slice(-3).reverse())}` : ''].filter(Boolean),
        }
      : null;
  const [us, ...rest] = world ? REGIONS.map((r) => (ABROAD[r.region] ? abroad(world, r) : region(world, r))) : [];
  const markets: Array<Section | null | undefined> = [
    world && tech(world, allowed),
    themes(input),
    us,
    scanned,
    caps(input, ms, `🐣 ${bold('Small companies on the move')}`, input.smallCaps),
    caps(input, ms, `🏢 ${bold('Large companies on the move')}`, input.largeCaps),
    ...rest,
    world && macro(world, ms),
    world && worthKnowing(world, allowed),
  ];

  // --- The reader's own names ---
  const watchedDay = mostSession(watched);
  const day1 = (on: string | null) => (on ? ` - ${esc(dayLabel(on))} close` : '');
  const near = watched.filter((n) => levelGap(n) !== null && Math.abs(levelGap(n)!) <= 5);

  const gained = (d: NameDay) => (d.score !== null && d.priorScore !== null ? d.score - d.priorScore : 0);
  const setups = [...days.values()].filter((d) => allowed(d.symbol));
  const is = (status: string | undefined) => Boolean(status && status in SETUP);
  const byRise = (a: NameDay, b: NameDay) => gained(b) - gained(a);
  const called = (d: NameDay) => everyday(companies.get(d.symbol)?.company_name ?? '') || d.symbol;
  /** A company with two classes of share is one company. */
  const once = (list: NameDay[]) => list.filter((d, i) => list.findIndex((other) => called(other) === called(d)) === i);
  const fresh = setups.filter((d) => d.status === 'strong_setup' && d.priorStatus !== undefined && d.priorStatus !== 'strong_setup' && gained(d) > 0).sort(byRise);
  const firming = setups.filter((d) => is(d.status) && gained(d) >= 5 && !fresh.includes(d)).sort(byRise);
  const turning = once([...fresh, ...firming]).slice(0, 3);
  // A setup whose score fell by five points or more, or by enough that it is no longer one.
  const losing = once(setups.filter((d) => is(d.priorStatus) && (gained(d) <= -5 || (gained(d) < 0 && !is(d.status)))).sort((a, b) => gained(a) - gained(b)));
  const compared = setups.some((d) => d.priorStatus !== undefined);
  // A setup is told at the scan's own close, which its score was worked from.
  const row = (d: NameDay) =>
    `${mark(d.change)} ${[bold(called(d)), d.close !== null && price(d.symbol, d.close), d.change !== null && formatChange(d.change)].filter(Boolean).join(' ')}\n   Score ${Math.round(d.priorScore!)} to ${Math.round(d.score!)}`;

  const told = new Set(markets.flatMap((s) => (s && s.keys) || []));
  const stories = articles(input, ms).filter((a) => a.symbols.every(allowed) && !told.has(a.key));
  const news = [...stories.filter((a) => a.symbols.some((s) => mine.has(s))), ...stories.filter((a) => !a.symbols.some((s) => mine.has(s)))].slice(0, 8);
  const filed = companyReports(input, ms)
    .sort((a, b) => Number(mine.has(b.symbols[0]!)) - Number(mine.has(a.symbols[0]!)) || b.at.localeCompare(a.at))
    .slice(0, 5);
  const listed = (input.ipos ?? [])
    .filter((r) => r.company_name && r.ipo_date && r.ipo_date >= addDays(date, -7) && r.ipo_date <= addDays(date, 14) && (r.ipo_date >= date || /priced|recent/i.test(r.status ?? '')) && !input.previous.has(`ipo/${r.symbol ?? r.company_name}`))
    .sort((a, b) => a.ipo_date!.localeCompare(b.ipo_date!))
    .slice(0, 6);
  const contracts = (input.govContracts?.items ?? []).filter((g) => https(g.url) && g.amountUsd > 0 && g.date <= date && !input.previous.has(`gov/${g.id}`));

  const yours: Array<Section | null> = [
    holdingSection(held, (n) => [n.week !== null && `5 sessions ${formatChange(n.week)}`]),
    watched.length ? { head: `👀 ${bold('Names you watch')}${day1(watchedDay)}`, lines: watched.map((n) => nameRows([`${mark(n.change)} ${titled(n)}`, industryWords(n.industry)], [priced(n, watchedDay), againstLevel(n), scored(n)])) } : null,
    setups.length && session
      ? {
          head: `🎯 ${bold('Setups turning up')} · ${esc(dayLabel(session))}`,
          lines: [
            ...turning.map(row),
            ...(turning.length ? [] : [compared ? 'No setup rose by 5 points or more.' : 'No earlier scan to compare with.']),
            ...(losing.length ? [`Losing strength: ${some(losing.map((d) => esc(called(d))), 3)}`] : []),
            // No number: the Radar page also lists what this reader muted, and may be on a later scan.
            link(`${app}/radar`, 'See every name'),
          ],
          foot: 'A setup is a beaten-down share starting to turn up.\nIt is not a forecast.',
        }
      : null,
    near.length ? { head: `✋ ${bold('Needs you')}`, lines: near.map((n) => `• ${esc(n.symbol)} is ${Math.abs(levelGap(n)!).toFixed(1)}% from the level you set.`) } : null,
    comingUp(input, date, ms, mine, (s) => companies.get(s)?.company_name ?? s),
    economy(raw.economy),
    filed.length ? { head: `📄 ${bold('Filings')}`, lines: filed.map((r) => `• ${esc(companies.get(r.symbols[0]!)?.company_name ?? r.symbols[0]!)} ${esc(r.said)}, ${esc(stamp(r.at))} · ${link(r.key, 'SEC filing')}`), keys: filed.map((r) => r.key) } : null,
    listed.length
      ? {
          head: `🆕 ${bold('IPOs')}`,
          lines: listed.map((r) => {
            const paid = finite(r.offer_price);
            return `• ${dots([`${esc(r.company_name.slice(0, 50))}${r.symbol && valid(r.symbol) ? ` (${esc(r.symbol)})` : ''}`, `${r.ipo_date! >= date ? 'due' : 'listed'} ${esc(dayLabel(r.ipo_date))}`, r.exchange && esc(r.exchange.slice(0, 20)), paid ? `US$${paid.toFixed(2)}` : null, r.ipo_date! >= date && /unconfirmed|expected|filed/i.test(r.status ?? '') && 'date not confirmed'])}`;
          }),
          keys: listed.filter((r) => r.ipo_date! < date).map((r) => `ipo/${r.symbol ?? r.company_name}`),
        }
      : null,
    contracts.length
      ? { head: `🏛️ ${bold('Government contracts')}`, lines: [...contracts.map((g) => `• ${esc(g.recipient.slice(0, 40))}: ${link(https(g.url)!.href, dollars(g.amountUsd))}, ${esc(g.agency.slice(0, 40))}, ${esc(dayLabel(g.date))}${g.purpose ? ` · ${esc(g.purpose)}` : ''}`), `<i>${esc(input.govContracts!.covers)}</i>`], keys: contracts.map((g) => `gov/${g.id}`) }
      : null,
    { head: `📰 ${bold('In the news')}`, lines: news.length ? news.map(newsLine) : ['Nothing new since yesterday.'], keys: news.flatMap((a) => [a.title, a.key]) },
  ];

  const parts = [markets, yours].map((list) => list.filter((s): s is Section => Boolean(s && s.lines.length)));
  // Without the board and without anything on file there is nothing to send, which is a fault, not a quiet day.
  if (!world && !parts[0]!.length && !held.length && !setups.length && !news.length) return null;

  const table = world ? pulse(world.moves, 'morning', date, ms) : null;
  const rose = held.filter((n) => n.change !== null && n.change > 0).length;
  const fell = held.filter((n) => n.change !== null && n.change < 0).length;
  const read = held.filter((n) => n.change !== null).length;
  const intro = [
    table ? pulseSentence(table, 'morning') : world ? '' : 'World markets could not be read, so their sections are missing.',
    read ? `Your holdings: ${rose} up and ${fell} down${read < held.length ? `, from ${read} of ${held.length}` : ''}.` : '',
  ].filter(Boolean).join(' ');

  const original = inMessages(TITLE, '☀️', date, intro, parts, app);
  const move = morningFundMove(input, ms, allowed);
  if (!move) return original;
  // Try the news part first, then the market part. A filing never earns an extra ping.
  const item = { head: '🏦 ' + bold('Fund moves'), lines: [move.html], keys: move.keys };
  for (const index of [1, 0]) {
    const trial = parts.map((sections, i) => i === index ? [...sections, item] : sections);
    const result = inMessages(TITLE, '☀️', date, intro, trial, app);
    if (result.messages.length === original.messages.length && result.messages.every(m => visibleText(m).length <= NOTE_CHARS)) return result;
  }
  return withLeftOut(original, `1 fund move left out, ${link(`${app}/investors?manager=${encodeURIComponent(move.manager)}`, 'see Lyra')}`);
}

/**
 * The note with one line saying a fund move did not fit: above the link that ends it, or at the end of an earlier message
 * when the last has no room. The move's keys are not kept, because it was not told. The line never adds a message, and it
 * is left off only when no message has room for it, which takes a note within about 35 characters of its limit.
 */
export function withLeftOut(note: MorningNote, line: string): MorningNote {
  const last = note.messages.length - 1;
  for (let at = last; at >= 0; at--) {
    const blocks = note.messages[at]!.split('\n\n');
    blocks.splice(at === last ? -1 : blocks.length, 0, line);
    const html = blocks.join('\n\n');
    if (visibleText(html).length <= NOTE_CHARS) return { ...note, messages: note.messages.map((m, i) => (i === at ? html : m)) };
  }
  return note;
}
