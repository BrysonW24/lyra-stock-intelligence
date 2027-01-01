/**
 * The midday and evening reads in full, as drawn in midday-evening-before-after-2026-12-24.html: what is
 * trading or has closed today, then the reader's own names and what came in since the read before. The
 * morning's sections are in morning-note.ts, and the rules are the same. Composed by code from what Lyra
 * stores: no model writes any of it, and a figure that was not read is left out or said to be missing.
 *
 * "Now" is only said of a market that is open. Lyra holds each exchange's hours but no holiday list for Asia
 * or Europe, so an opening time there is given as the usual one. It describes and never advises.
 */
import { isTradingDayOn, nyParts } from '@/lib/market-calendar';
import { escapeHtml as esc } from '@/lib/notifications/telegram-templates';
import { dayChangeSince, type InstrumentMove, type WorldSnapshot } from '@/lib/world/compute';
import { WORLD_INSTRUMENTS } from '@/lib/world/instruments';
import { notableHtml } from '@/lib/world/text';
import { articles, companyReports, day, hour, inPast, link, stamp, type Edition } from './briefing-edition';
import { forReader, reachedSince, usOpen } from './daily-read';
import { againstLevel, arrow, bold, chip, clock, comingUp, DATA_CENTRES, dayLabel, dots, formatChange, gauge, gaugeAt, GAUGES, holdingSection, industryWords, inMessages, nameRows, newsLine, instant, label, level, levelGap, mostSession, price, readerNames, REGIONS, SETUP, TECH, TECH_NAMES, titled, type MorningInputs, type MorningNote, type Name, type Place, type Section, type Watched } from './morning-note';
import { pulse, pulseSentence } from './pulse';
import { usSession } from './pulse-inputs';
import contract from '../../../contracts/world/instruments.json';

type Slot = Exclude<Edition, 'morning'>;

const HOURS = contract.markets as Record<string, { timezone: string; open: string }>;
const EXCHANGE = new Map(WORLD_INSTRUMENTS.map((i) => [i.symbol, i.exchange]));
const place = (region: Place['region']) => REGIONS.find((r) => r.region === region)!;
/** The exchanges of Asia's main indices, in the order they open. */
const ASIA: Array<[exchange: string, name: string]> = [['JP', 'Japan'], ['KR', 'Korea'], ['TW', 'Taiwan'], ['HK', 'Hong Kong'], ['CN', 'Shanghai']];
/** A read goes out in the minutes after the hour, when a market that opens on the hour is not on the board yet. */
const JUST_OPENED = 15 * 60_000;

/** The evening is a short recap: this many headlines and filings, and the rest are counted. */
const EVENING_NEWS = 3;
const EVENING_FILINGS = 2;
/** A watched name that moved less than this percent, with nothing new, is only counted in the evening. */
const QUIET_MOVE = 2;
/** Percent from the reader's own level that counts as near it, as in the morning. */
const NEAR_LEVEL = 5;

const weekend = (date: string) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
const listed = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''));
const counted = (n: number) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] ?? String(n);

/** When this exchange usually opens on this Sydney date. */
function opening(exchange: string, date: string): number {
  const { timezone, open } = HOURS[exchange]!;
  const [h, m] = open.split(':').map(Number);
  return instant(date, h! * 60 + m!, timezone);
}

/**
 * A market with no closing bell (futures, currencies, metals, a coin) is trading when its latest bar is from
 * the day it now is in New York, the last of them to change date.
 */
const live = (m: InstrumentMove, ms: number) => m.change1d !== null && ['future', 'fx', 'commodity', 'crypto'].includes(m.kind) && m.session >= nyParts(new Date(ms)).date;
/**
 * The day such a move is counted from, when it is not the last close. Futures and metals are dated by the day
 * in New York, where it is still the evening before at midday in Sydney: until that date changes, the
 * move takes in the whole US session that has just ended, which the reader would take for a new one.
 */
function countedFrom(m: InstrumentMove, us: string | null): string | null {
  const round = dayChangeSince(m);
  if (round) return round;
  return (m.kind === 'future' || m.kind === 'commodity') && us !== null && m.session <= us ? (m.priorSession ?? null) : null;
}

/** The technology shares and data centres a region names, from the moves that belong to this read. */
const shares = (moves: InstrumentMove[], text: (m: InstrumentMove) => string) => {
  const tech = moves.filter((m) => m.kind === 'stock' && !m.themeOnly).sort((a, b) => Math.abs(b.change1d!) - Math.abs(a.change1d!)).slice(0, TECH_NAMES);
  const centres = moves.filter((m) => DATA_CENTRES.includes(m.symbol));
  return [tech.length ? `Tech: ${tech.map(text).join('\n')}` : '', centres.length ? `Data centres: ${centres.map(text).join('\n')}` : ''];
};
const mainIndices = (world: WorldSnapshot, { region, lead }: Place) =>
  world.moves.filter((m) => m.region === region && m.change1d !== null && lead.includes(m.symbol)).sort((a, b) => lead.indexOf(a.symbol) - lead.indexOf(b.symbol));

/** What is open in a region now, by its main indices. */
function openNow(world: WorldSnapshot, at: Place, after = ''): Section | null {
  const open = world.moves.filter((m) => m.region === at.region && m.trading && m.change1d !== null);
  const lines = [...mainIndices(world, at).filter((m) => m.trading).map((m) => gauge(m, null, '')), ...shares(open, (m) => chip(m, null, '')), after].filter(Boolean);
  return lines.length ? { head: `${at.emoji} ${bold(`${at.name} now`)}`, lines } : null;
}

/** A region that has traded today: its closes, then what is still open. Null when it has not. */
function closedToday(world: WorldSnapshot, at: Place, date: string, names = true): Section | null {
  const indices = mainIndices(world, at);
  if (!indices.some((m) => !m.trading && m.session === date)) return openNow(world, at);
  const today = world.moves.filter((m) => m.region === at.region && m.session === date && m.change1d !== null);
  return {
    head: `${at.emoji} ${bold(at.name)} - ${esc(dayLabel(date))} close`,
    lines: [...indices.filter((m) => !m.trading).map((m) => gauge(m, date)), ...indices.filter((m) => m.trading).map((m) => gauge(m, date)), ...(names ? shares(today, (m) => chip(m, date)) : shares(today, (m) => chip(m, date)).slice(1))].filter(Boolean),
  };
}

/** "Taiwan opens at 12pm, Hong Kong and Shanghai at 12:30pm": the exchanges with nothing traded yet today. */
function stillToOpen(world: WorldSnapshot, date: string, ms: number): string {
  const times = new Map<string, string[]>();
  for (const [exchange, name] of ASIA) {
    const at = opening(exchange, date);
    if (at <= ms - JUST_OPENED || world.moves.some((m) => EXCHANGE.get(m.symbol) === exchange && (m.trading || m.session === date))) continue;
    times.set(clock(at), [...(times.get(clock(at)) ?? []), name]);
  }
  const said = [...times].map(([time, names], i) => `${listed(names)}${i === 0 ? ` ${names.length > 1 ? 'open' : 'opens'}` : ''} at ${time}`);
  return said.length ? `${said.join(', ')}, holidays aside.` : '';
}

/** Europe before it opens: its last close, and when it usually opens. */
function europeAhead(world: WorldSnapshot, date: string, ms: number): Section | null {
  const at = place('europe');
  const indices = mainIndices(world, at);
  const session = mostSession(indices);
  const opens = opening('DE', date);
  if (!session || opens <= ms - JUST_OPENED) return null;
  return { head: `${at.emoji} ${bold(at.name)} - ${esc(dayLabel(session))} close`, lines: [...indices.map((m) => gauge(m, session)), `Usually opens at ${clock(opens)}.`] };
}

function america(world: WorldSnapshot | null, slot: Slot, date: string, ms: number): Section | null {
  if (weekend(date)) return null;
  const { emoji, name } = place('us');
  const opens = usOpen(ms);
  const wall = opens ? `Wall Street opens at ${opens}.` : 'Wall Street is shut tonight.';
  const futures = (world?.moves ?? []).filter((m) => m.kind === 'future' && live(m, ms));
  const us = usSession(world);
  // The baseline belongs to the move, not the time of publication.
  const since = (m: InstrumentMove) => countedFrom(m, us);
  const common = futures.length && futures.every((m) => since(m) === since(futures[0]!)) ? since(futures[0]!) : null;
  const heading = `US futures now${common ? ` · since ${dayLabel(common)}` : ''}`;
  const moves = futures.map((m) => {
    const from = since(m);
    return `${esc(m.label.replace(/ futures$/, ''))} ${formatChange(m.change1d, m.unit)}${from && !common ? ` · since ${dayLabel(from)}` : ''}`;
  });
  if (slot === 'noon') return { head: `${emoji} ${bold(moves.length ? heading : name)}`, lines: [...moves, wall] };
  return {
    head: `${emoji} ${bold('US tonight')}${moves.length && opens ? ` · opens at ${opens}` : ''}`,
    lines: [...(moves.length ? [bold(heading), ...moves] : []), ...(!moves.length || !opens ? [wall] : [])],
  };
}

/** What trades round the clock, and by evening the last close of the two US gauges beside it. */
function macroNow(world: WorldSnapshot, slot: Slot, ms: number): Section | null {
  const us = usSession(world);
  const read = GAUGES.map((group) => group.flatMap((symbol) => world.moves.find((m) => m.symbol === symbol && m.change1d !== null) ?? []));
  const open = read.flat().filter((m) => live(m, ms));
  const working = open.some((m) => m.kind !== 'crypto');
  const lines = read.flatMap((group) => {
    // When both US gauges have closed on the same date, print that close once.
    if (slot === 'evening' && working && group.length > 1 &&
        group.every((m) => (m.kind === 'volatility' || m.kind === 'rate') && !m.trading &&
          m.session === group[0]!.session && gaugeAt(m, 'now', ms) === gauge(m, 'now'))) {
      const day = group[0]!.session;
      return [bold(`${dayLabel(day)} close`), ...group.map((m) => gauge(m, day))];
    }
    const moving = group.filter((m) => open.includes(m));
    const first = moving[0] && countedFrom(moving[0], us);
    const common = moving.length > 1 && first && moving.every((m) => countedFrom(m, us) === first);
    return [
      ...(common ? [bold(`Since ${dayLabel(first)}`)] : []),
      ...group.flatMap((m) => {
        if (!open.includes(m)) return slot === 'evening' && working && (m.kind === 'volatility' || m.kind === 'rate') ? [gaugeAt(m, 'now', ms)] : [];
        const from = countedFrom(m, us);
        return [`${label(m)} ${level(m)} (${formatChange(m.change1d, m.unit)}${from && !common ? `, since ${dayLabel(from)}` : ''})`];
      }),
    ];
  });
  return open.length ? { head: `🧭 ${bold('Macro now')}`, lines } : null;
}

/** The size of a day's average move that the five-session words stand for, by the square root of time. */
const DAY_WORDS = { selloff: -2.2, weak: -0.9, firm: 0.9, rally: 2.2 };
const FEWEST = 6;

function asiaTech(world: WorldSnapshot, date: string): Section | null {
  const read = world.moves.filter((m) => m.region === 'asia' && m.tech && m.session === date && m.change1d !== null).sort((a, b) => a.change1d! - b.change1d!);
  if (read.length < FEWEST) return null;
  const average = read.reduce((sum, m) => sum + m.change1d!, 0) / read.length;
  const [emoji, word] = TECH[average <= DAY_WORDS.selloff ? 'selloff' : average <= DAY_WORDS.weak ? 'weak' : average >= DAY_WORDS.rally ? 'rally' : average >= DAY_WORDS.firm ? 'firm' : 'steady'];
  const falls = read.filter((m) => m.change1d! < 0);
  const gains = read.filter((m) => m.change1d! > 0).reverse();
  const most = (mark: string, one: string, list: InstrumentMove[]) => (list.length ? `${mark} Biggest ${one}${list.length > 1 ? 's' : ''}: ${dots(list.slice(0, 3).map((m) => chip(m, date)))}` : '');
  return {
    head: `${emoji} ${bold(`Tech pulse, Asia: ${word}`)}`,
    lines: [`${falls.length} of ${read.length} tech names are down today (average ${formatChange(average)}).`, most('🔻', 'fall', falls), most('🔺', 'gain', gains)].filter(Boolean),
  };
}

/** "score 71, a watch setup". How it changed was in the morning read. */
function standing({ scan }: Name): string {
  if (!scan) return '';
  const state = SETUP[scan.status] ? `a ${SETUP[scan.status]}` : 'no setup';
  return scan.score === null ? state : `score ${Math.round(scan.score)}, ${state}`;
}

export function composeDay(slot: Slot, date: string, ms: number, raw: Omit<MorningInputs, 'economy'>, app: string): MorningNote | null {
  const { input, world, allowed } = forReader(raw, ms);
  const { days, session, companies, held, watched, mine } = readerNames(input, world, allowed, raw.prices, ms);
  const called = (symbol: string) => companies.get(symbol)?.company_name ?? symbol;
  // The midday read runs on weekdays only, so a weekend evening follows the morning.
  const after = slot === 'evening' && !weekend(date) ? 'midday' : 'this morning';
  const since = ms - (slot === 'noon' ? 4 : after === 'midday' ? 6 : 10) * hour;

  // --- The markets ---
  const australia: Section | null | undefined =
    !weekend(date) && !isTradingDayOn(date, 'ASX')
      ? { head: `${place('australia').emoji} ${bold('Australia')}`, lines: ['The ASX is shut today.'] }
      : world && (slot === 'noon' ? openNow(world, place('australia')) : closedToday(world, place('australia'), date));
  const techPulse = world && slot === 'evening' ? asiaTech(world, date) : null;
  const markets: Array<Section | null | undefined> =
    slot === 'noon'
      ? [world && openNow(world, place('asia'), stillToOpen(world, date, ms)), australia, america(world, slot, date, ms), world && macroNow(world, slot, ms)]
      : [
          techPulse,
          // The pulse above has just named the technology shares that moved most.
          world && closedToday(world, place('asia'), date, !techPulse),
          australia,
          world && !weekend(date) ? (closedToday(world, place('europe'), date) ?? europeAhead(world, date, ms)) : null,
          america(world, slot, date, ms),
          world && macroNow(world, slot, ms),
        ];

  // --- What came in since the read before ---
  const stories = articles(input, ms).filter((a) => a.symbols.every(allowed) && reachedSince(a, since, ms));
  const about = (a: { symbols: string[] }) => a.symbols.some((s) => mine.has(s));
  const news = [...stories.filter(about), ...stories.filter((a) => !about(a))].slice(0, slot === 'evening' ? EVENING_NEWS : 8);
  const filings = companyReports(input, ms)
    .filter((r) => inPast(r.at, ms, 3 * day) && r.readAt && Date.parse(r.readAt) > since && Date.parse(r.readAt) <= ms)
    .sort((a, b) => Number(about(b)) - Number(about(a)));
  const filed = filings.slice(0, slot === 'evening' ? EVENING_FILINGS : 5);
  const inNews = new Set(news.flatMap((a) => a.symbols));

  // --- The reader's own names ---
  const soon = new Map((input.earnings ?? []).filter((e) => e.date >= date && Date.parse(e.date) - Date.parse(date) <= 7 * day).sort((a, b) => b.date.localeCompare(a.date)).map((e) => [e.symbol, e.date]));
  const details = (n: Name) => {
    const due = slot === 'evening' ? soon.get(n.symbol) : undefined;
    return [
      n.week !== null && n.session === date && `5 sessions ${formatChange(n.week)}`,
      due ? `results ${due === date ? 'today' : dayLabel(due)}` : '',
      inNews.has(n.symbol) && 'new headline below',
    ];
  };
  const watchedDay = watched.every((n) => n.last === null || n.session) ? mostSession(watched.filter((n) => n.last !== null)) : null;
  const watching = (n: Watched) => {
    const when = n.session && n.session !== watchedDay ? ` (${dayLabel(n.session)})` : '';
    const quote = n.last === null ? 'no price read' : dots([price(n.symbol, n.last), n.change !== null && formatChange(n.change)]) + (n.trading ? ' so far' : '') + when;
    const state = levelGap(n) === null ? standing(n) : againstLevel(n);
    return nameRows([`${arrow(n.change)} ${titled(n)}`, industryWords(n.industry)], [quote, state, ...details(n)]);
  };
  const nearLevel = (n: Watched) => Math.abs(levelGap(n) ?? Infinity) <= NEAR_LEVEL;
  // Midday groups the list by what each name is doing. One group alone needs no heading of its own.
  const grouped = (names: Watched[]): string[] => {
    const rest = names.filter((n) => !nearLevel(n));
    const groups = ([
      ['Near the level you set', names.filter(nearLevel)],
      ['Up', rest.filter((n) => arrow(n.change) === arrow(1))],
      ['Down', rest.filter((n) => arrow(n.change) === arrow(-1))],
      ['Flat, or no move read', rest.filter((n) => ![arrow(1), arrow(-1)].includes(arrow(n.change)))],
    ] as Array<[string, Watched[]]>).filter(([, list]) => list.length);
    // A blank line above every heading but the first, which already follows the section's own.
    return groups.flatMap(([title, list], g) => list.map((n, i) => (groups.length > 1 && i === 0 ? `${g ? '\n' : ''}${bold(title)}\n` : '') + watching(n)));
  };
  // The evening names the ones with something to say, and counts the rest.
  const reported = new Set(filings.flatMap((r) => r.symbols));
  const quietName = (n: Watched) =>
    n.change !== null && Math.abs(n.change) < QUIET_MOVE && n.session !== null && n.session === watchedDay && !n.trading && !nearLevel(n) && !soon.has(n.symbol) && !reported.has(n.symbol) && !stories.some((a) => a.symbols.includes(n.symbol));
  const brief = (names: Watched[]): string[] => {
    const said = names.filter((n) => !quietName(n));
    const left = names.length - said.length;
    return [...said.map(watching), ...(left ? [`${left} ${said.length ? 'more ' : ''}moved less than ${QUIET_MOVE}%, with nothing new.`] : [])];
  };
  const again = slot === 'noon' && usOpen(ms) && watched.some((n) => n.scan && levelGap(n) === null && n.scan.score !== null) ? ['US scores update after the open.'] : [];

  const low = [...days.values()].filter((d) => allowed(d.symbol) && d.status in SETUP && d.low !== null && d.low >= 0 && d.low <= 5).sort((a, b) => a.low! - b.low!);
  const busy = low.filter((d) => d.volume !== null && d.volume >= 2).length;
  const noted = world ? notableHtml({ ...world, notable: (world.notable ?? []).filter((m) => allowed(m.symbol) && m.session === date && (m.region === 'asia' || m.region === 'australia')) }) : '';

  const yours: Array<Section | null> = [
    holdingSection(held, details, arrow),
    watched.length ? { head: `👀 ${bold('Names you watch')}${watchedDay ? ` · ${esc(dayLabel(watchedDay))}` : ''}`, lines: [...(slot === 'noon' ? grouped(watched) : brief(watched)), ...again] } : null,
    slot === 'noon' && low.length && session
      ? {
          head: `🎯 ${bold('Near their lows')} · ${esc(dayLabel(session))}`,
          lines: [
            `${low.length} within 5% of the 60-bar low`, ...(busy ? [`${busy} at 2× average volume or more`] : []),
            ...low.slice(0, 3).map((d) => {
              const company = companies.get(d.symbol)?.company_name;
              const name = `${company && company.trim().toUpperCase() !== d.symbol ? `${bold(company.slice(0, 40))} (${esc(d.symbol)})` : bold(d.symbol)}${mine.has(d.symbol) ? ', yours' : ''}`;
              return nameRows([`• ${name}`], [dots([d.close !== null && price(d.symbol, d.close), d.change !== null && formatChange(d.change)]), dots([`${d.low!.toFixed(1)}% above low`, d.volume !== null && d.volume > 0 && `volume ${d.volume.toFixed(1)}×`])]);
            }),
            'A low alone tells us little.',
          ],
        }
      : null,
    slot === 'evening' && noted ? { head: `💡 ${noted.split('\n')[0]}`, lines: noted.split('\n').slice(1) } : null,
    news.length || filed.length
      ? {
          head: `📰 ${bold(`Since ${after}`)}`,
          lines: [
            ...news.map(newsLine),
            ...(stories.length > news.length ? [`• And ${stories.length - news.length} more`] : []),
            ...filed.map((r) => `• ${esc(called(r.symbols[0]!))} ${esc(r.said)}, ${esc(stamp(r.at))} · ${link(r.key, 'SEC filing')}`),
            ...(filings.length > filed.length ? [`• And ${filings.length - filed.length} more SEC ${filings.length - filed.length === 1 ? 'filing' : 'filings'}`] : []),
          ],
          keys: [...news.flatMap((a) => [a.title, a.key]), ...filed.map((r) => r.key)],
        }
      : null,
    comingUp(input, date, ms, mine, called, 5, slot === 'noon' ? 'no more events listed' : ''),
  ];

  const parts = [markets, yours].map((list) => list.filter((s): s is Section => Boolean(s && s.lines.length)));
  // Without the board and without anything on file there is nothing to send, which is a fault, not a quiet day.
  if (!world && !held.length && !watched.length && !days.size && !news.length) return null;

  const table = world ? pulse(world.moves, slot, date, ms) : null;
  const spx = slot === 'evening' ? world?.moves.find((m) => m.symbol === 'ES=F' && live(m, ms)) : undefined;
  const theirs = stories.filter((a) => a.symbols.some((s) => held.some((n) => n.symbol === s))).length;
  const fresh = stories.length
    ? `${counted(stories.length)} new ${stories.length === 1 ? 'headline' : 'headlines'} since ${after}${theirs ? `, ${theirs === stories.length ? (theirs === 1 ? '' : 'all ') : `${counted(theirs).toLowerCase()} `}on ${theirs === 1 ? 'a name' : 'names'} you hold` : ''}.`
    : filed.length
      ? ''
      : `Nothing new since ${after}.`;
  const intro = [
    table ? pulseSentence(table, slot) : world ? (slot === 'noon' ? 'No exchange Lyra follows is trading now.' : 'No exchange Lyra follows traded today.') : 'World markets could not be read, so their sections are missing.',
    spx ? `US futures are ${spx.change1d! > 0.1 ? 'higher' : spx.change1d! < -0.1 ? 'lower' : 'flat'}.` : '',
    slot === 'noon' || !stories.length ? fresh : '',
  ].filter(Boolean).join(' ');

  return slot === 'noon' ? inMessages('Lyra midday', '🔎', date, intro, parts, app) : inMessages('Lyra evening read', '🌆', date, intro, parts, app);
}
