/**
 * Research questions (research-record-v3.html): a question about one company, the evidence found since, what would
 * weaken it, and how it turned out. Kept in this browser per account, as saved names are (src/lib/device-owner.ts).
 *
 * - The reader sorts each piece of evidence. Nothing here judges one.
 * - Evidence is copied in with its title, source, day and link, since a stored headline is cleared after some days.
 * - A write says whether it was stored, and a list that cannot be read is never written over.
 */
import { researchQuestionsKey } from '@/lib/device-owner';
import { endedListing } from '@/lib/ended-listings';
import { KEPT_DAYS, type EvidenceRead, type FoundEvidence } from '@/lib/research-evidence-types';
import { currencySign } from '@/lib/format';
import { sessionDay } from '@/lib/saved-price-since';
import { tradeCurrency } from '@/lib/symbols';

export type Side = 'backs' | 'weakens' | 'neither';
export const SIDE_WORDS: Record<Side, string> = { backs: 'Backs it', weakens: 'Weakens it', neither: 'Neither' };

export interface Evidence extends FoundEvidence {
  /** Absent until the reader has sorted it. */
  side?: Side;
  /** It was already there when the question was saved, so it is offered and never called new. */
  early?: true;
}

/** One thing that would weaken it. A price or a score is watched at each finished close; anything else the reader checks. */
export type Limit =
  /** `since` is the day it was set, when that was after the save: a price is in the shares of that day. */
  /** `hit.under` is the limit in the shares `hit.at` is in, so a later split leaves the two in step. `hit.unseen` until the question is opened. */
  | { kind: 'price' | 'score'; under: number; since?: string; hit?: { day: string; at: number; under?: number; unseen?: true } }
  | { kind: 'own'; words: string };

/** A price and a score with the closes they are from. */
export interface Figures {
  price?: number;
  priceDay?: string;
  score?: number;
  scoreDay?: string;
}

export type Outcome = 'held' | 'not' | 'stopped';
export const OUTCOME_WORDS: Record<Outcome, string> = { held: 'It held', not: 'It did not', stopped: 'I stopped asking' };

export interface ResearchQuestion {
  id: string;
  symbol: string;
  company?: string;
  question: string;
  savedAt: string;
  atSave: Figures;
  limits: Limit[];
  evidence: Evidence[];
  /** Every piece ever found, in short, so one already seen is not found again. Absent until the first look. */
  seen?: string[];
  /** The last look in which everything was read, and what that covered. */
  checkedAt?: string;
  checked?: string[];
  /**
   * For a kind Lyra clears after some days: the first day looked at without a break since. Set once the reader stayed away
   * longer than it is kept, because what came and went before that day was never seen.
   */
  brokenTo?: Record<string, string>;
  /** What the answer it was saved from was read from. */
  sources?: { name: string; detail?: string; href?: string }[];
  /** With it the record is archived and nothing changes in it. */
  closed?: { at: string; outcome: Outcome; why?: string; now: Figures; /** New shares for each old one from the save to the archive. Absent when the splits were not read. */ factor?: number };
  /** How it was archived before it was brought back, so those words are not lost. */
  before?: { outcome: Outcome; why?: string };
}

export const QUESTIONS_EVENT = 'lyra:research-questions';
export const MOST_QUESTIONS = 60;
export const QUESTION_LETTERS = 200;
/** How many pieces from before the save are offered. */
const MOST_EARLY = 6;
const DAY_MS = 86_400_000;
/** A look this soon after the save finds what was already there. */
const AT_ONCE_MS = 10 * 60_000;
/** An insider has days to file a purchase and a contract is listed late, so each can come to light after the day it carries. */
const LATE_DAYS = 45;

const isText = (value: unknown): value is string => typeof value === 'string';
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isEvidence = (value: unknown): value is Evidence =>
  isRecord(value) && isText(value.id) && isText(value.title) && isText(value.source) && isText(value.day) &&
  (value.side === undefined || (isText(value.side) && value.side in SIDE_WORDS));
const isLimit = (value: unknown): value is Limit =>
  isRecord(value) && (value.kind === 'own' ? isText(value.words) : (value.kind === 'price' || value.kind === 'score') && Number.isFinite(value.under));
const isQuestion = (value: unknown): value is ResearchQuestion =>
  isRecord(value) && isText(value.id) && isText(value.symbol) && isText(value.question) && isText(value.savedAt) && isRecord(value.atSave) &&
  Array.isArray(value.limits) && value.limits.every(isLimit) && Array.isArray(value.evidence) && value.evidence.every(isEvidence) &&
  (value.closed === undefined || (isRecord(value.closed) && isText(value.closed.at) && isText(value.closed.outcome) && value.closed.outcome in OUTCOME_WORDS && isRecord(value.closed.now)));

function parse(raw: string | null): ResearchQuestion[] | null {
  if (raw === null) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) && list.every(isQuestion) ? list : null;
  } catch {
    return null;
  }
}

export interface QuestionsRead {
  /** 'unread': a list is there or storage is blocked. 'closed': this page was opened for somebody who is not here now. */
  state: 'read' | 'unread' | 'closed';
  key: string | null;
  items: ResearchQuestion[];
}

export function readQuestions(): QuestionsRead {
  try {
    const key = researchQuestionsKey();
    if (key === null) return { state: 'closed', key, items: [] };
    const items = parse(window.localStorage.getItem(key));
    return items ? { state: 'read', key, items } : { state: 'unread', key, items: [] };
  } catch {
    return { state: 'unread', key: null, items: [] };
  }
}

/** True once the changed list is stored and reads back the same. `change` returns null when there is nothing to change. */
function write(change: (items: ResearchQuestion[]) => ResearchQuestion[] | null): boolean {
  const { state, key, items } = readQuestions();
  if (state !== 'read' || key === null) return false;
  const next = change(items);
  if (next === null) return false;
  try {
    const text = JSON.stringify(next);
    window.localStorage.setItem(key, text);
    if (window.localStorage.getItem(key) !== text) return false;
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(QUESTIONS_EVENT));
  return true;
}

const changeOne = (id: string, change: (item: ResearchQuestion) => ResearchQuestion | null): boolean =>
  write((items) => {
    const found = items.find((item) => item.id === id);
    const next = found && change(found);
    return next ? items.map((item) => (item.id === id ? next : item)) : null;
  });

export interface NewQuestion {
  symbol: string;
  company?: string;
  question: string;
  atSave: Figures;
  limits: Limit[];
  sources?: ResearchQuestion['sources'];
}

const nowOf = (symbol: string) => (tickerNow(symbol) ?? symbol).toUpperCase();
const plain = (words: string) => words.trim().slice(0, QUESTION_LETTERS).trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The question's id, 'full' at the most Lyra keeps, or null when it was not stored. The same words about the same company
 * are one open question: the one already kept is given back, with any new limit added to it.
 */
export function saveQuestion(given: NewQuestion, now = new Date()): string | 'full' | null {
  const { items: before } = readQuestions();
  const same = before.find((item) => !item.closed && nowOf(item.symbol) === nowOf(given.symbol) && plain(item.question) === plain(given.question));
  if (same) {
    const more = given.limits.filter((limit) => !same.limits.some((was) => sameLimit(was, limit)));
    return more.length === 0 || editQuestion(same.id, same.question, [...same.limits, ...more], now) ? same.id : null;
  }
  if (before.length >= MOST_QUESTIONS) return 'full';
  const id = `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const item: ResearchQuestion = { ...given, question: given.question.trim().slice(0, QUESTION_LETTERS), id, savedAt: now.toISOString(), evidence: [] };
  return write((items) => [item, ...items]) ? id : null;
}

const sameLimit = (a: Limit, b: Limit) => a.kind === b.kind && (a.kind === 'own' ? a.words === (b as typeof a).words : a.under === (b as typeof a).under);

/** A limit left as it was keeps the day it was crossed. */
export const editQuestion = (id: string, question: string, limits: Limit[], today = new Date()): boolean =>
  changeOne(id, (item) => (item.closed ? null : {
    ...item,
    question: question.trim().slice(0, QUESTION_LETTERS),
    limits: limits.map((limit) => item.limits.find((was) => sameLimit(was, limit)) ?? (limit.kind === 'own' ? limit : { ...limit, since: sessionDay(today.toISOString(), tickerNow(item.symbol) ?? item.symbol) ?? today.toISOString().slice(0, 10) })),
  }));

/** `side` null puts it back with what is still to sort. */
export const sortEvidence = (id: string, evidenceId: string, side: Side | null): boolean =>
  changeOne(id, (item) => (item.closed ? null : {
    ...item,
    evidence: item.evidence.map((piece) => {
      if (piece.id !== evidenceId) return piece;
      const { side: _was, ...rest } = piece;
      return side ? { ...rest, side } : rest;
    }),
  }));

export const archiveQuestion = (id: string, outcome: Outcome, why: string, now: Figures, factor: number | null, at = new Date()): boolean =>
  changeOne(id, (item) => {
    const { before: _before, ...rest } = item;
    return item.closed ? null : { ...rest, closed: { at: at.toISOString(), outcome, ...(why.trim() ? { why: why.trim() } : {}), now, ...(factor === null ? {} : { factor }) } };
  });

export const bringBack = (id: string): boolean =>
  changeOne(id, ({ closed, ...item }) => (closed ? { ...item, before: { outcome: closed.outcome, ...(closed.why ? { why: closed.why } : {}) } } : null));

export const deleteQuestion = (id: string): boolean =>
  write((items) => (items.some((item) => item.id === id) ? items.filter((item) => item.id !== id) : null));

/** The ticker to look under now: the new one after a change, or null when the company was bought. */
export function tickerNow(symbol: string): string | null {
  const ended = endedListing(symbol);
  return ended ? ended.now : symbol;
}

/** A piece's id in a few letters: an id holds a whole link, and every one ever seen is kept. */
function short(id: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < id.length; i++) {
    a = Math.imul(a ^ id.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ id.charCodeAt(i), 1597334677);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const dayBefore = (stamp: string, days: number) => new Date(Date.parse(stamp) - days * DAY_MS).toISOString().slice(0, 10);

/** The question with what one look found. An archived one is returned as it was. Pure. */
export function withFound(item: ResearchQuestion, read: EvidenceRead, at: Date): ResearchQuestion {
  if (item.closed) return item;
  const seen = new Set(item.seen ?? []);
  // The look made as the question is saved finds what was there already. After it anything not seen is new, unless it
  // carries a day from before the save: Lyra has only just read an old filing. Until one look has read everything, a
  // piece with an old day may have been there all along, so it is offered and not called new.
  const settled = item.checkedAt !== undefined;
  const atOnce = !settled && at.getTime() - Date.parse(item.savedAt) < AT_ONCE_MS;
  const fresh = read.items.filter(({ id }) => !seen.has(short(id)));
  const isNew = (piece: FoundEvidence) => !atOnce && piece.day >= dayBefore(item.savedAt, settled && piece.late ? LATE_DAYS : 1);
  const found: Evidence[] = fresh.filter(isNew);
  const room = Math.max(0, MOST_EARLY - item.evidence.filter(({ early }) => early).length);
  const early: Evidence[] = settled ? [] : fresh
    .filter((piece) => !isNew(piece) && piece.day >= dayBefore(item.savedAt, LATE_DAYS))
    .slice(0, room)
    .map((piece) => ({ ...piece, early: true as const }));
  const away = at.getTime() - Date.parse(item.checkedAt ?? item.savedAt);
  const broken = read.read.filter((kind) => KEPT_DAYS[kind] !== undefined && away > KEPT_DAYS[kind]! * DAY_MS)
    .map((kind) => [kind, dayBefore(at.toISOString(), KEPT_DAYS[kind]!)]);
  return {
    ...item,
    evidence: [...item.evidence, ...found, ...early].sort((a, b) => b.day.localeCompare(a.day)),
    seen: [...seen, ...fresh.map(({ id }) => short(id))],
    ...(read.failed.length === 0 ? { checkedAt: at.toISOString(), checked: read.read, ...(broken.length > 0 ? { brokenTo: { ...item.brokenTo, ...Object.fromEntries(broken) } } : {}) } : {}),
  };
}

/** Store what a look found, by the ticker it was asked under. False when it was not stored. */
export function storeFound(reads: Record<string, EvidenceRead>, at = new Date()): boolean {
  return write((items) => items.map((item) => {
    const symbol = item.closed ? null : tickerNow(item.symbol);
    const read = symbol ? reads[symbol] : undefined;
    return read ? withFound(item, read, at) : item;
  }));
}

/** Keep the day a limit was crossed, so it is still said after the price or the score comes back. */
export const storeHits = (id: string, limits: Limit[]): boolean => changeOne(id, (item) => (item.closed ? null : { ...item, limits }));

/** Keep crossings found away from the question's own page, by question. They are unseen until it is opened. False when not stored. */
export const storeCrossed = (found: ReadonlyMap<string, Limit[]>): boolean =>
  write((items) => items.map((item) => (item.closed || !found.has(item.id) ? item : {
    ...item,
    limits: item.limits.map((limit) => {
      if (limit.kind === 'own' || limit.hit) return limit;
      const now = found.get(item.id)!.find((one) => sameLimit(one, limit));
      return now && now.kind !== 'own' && now.hit ? { ...limit, hit: { ...now.hit, unseen: true as const } } : limit;
    }),
  })));

/** The limits once their question has been opened. */
export const seenLimits = (limits: Limit[]): Limit[] =>
  limits.map((limit) => {
    if (limit.kind === 'own' || !limit.hit?.unseen) return limit;
    const { unseen: _unseen, ...hit } = limit.hit;
    return { ...limit, hit };
  });

export type Crossed = Extract<Limit, { under: number }> & { hit: NonNullable<Extract<Limit, { under: number }>['hit']> };
export const crossedOnes = (limits: Limit[]): Crossed[] => limits.filter((limit): limit is Crossed => limit.kind !== 'own' && Boolean(limit.hit));

/** Found and not sorted. What was there before the save is not new. */
export const newOnes = (item: ResearchQuestion): Evidence[] => (item.closed ? [] : item.evidence.filter((piece) => !piece.side && !piece.early));
export const count = (item: ResearchQuestion, side: Side): number => item.evidence.filter((piece) => piece.side === side).length;

/**
 * "Closes under US$190" and "Score under 50" are watched; any other line is the reader's own. One to a line. A price in
 * a currency the company does not trade in is left to the reader: Lyra has no close to set beside it.
 */
export function limitsFrom(words: string, symbol: string): Limit[] {
  const sign = currencySign(tradeCurrency(symbol));
  return words.split('\n').map((line) => line.trim().replace(/\.$/, '')).filter(Boolean).slice(0, 6).map((line): Limit => {
    const price = /^(?:it |the price |price |share price )?(?:closes?|closing|falls?|drops?|goes|is)?\s*(?:under|below)\s+(US\$|A\$|\$)\s?(\d[\d,]*(?:\.\d+)?)$/i.exec(line);
    const under = Number(price?.[2]?.replace(/,/g, ''));
    if (price && sign && under > 0 && (price[1] === '$' || price[1]!.toUpperCase() === sign)) return { kind: 'price', under };
    const score = /^(?:the |its )?score\s+(?:falls?|drops?|goes|is)?\s*(?:under|below)\s+(\d{1,3})$/i.exec(line);
    if (score && Number(score[1]) > 0 && Number(score[1]) <= 100) return { kind: 'score', under: Number(score[1]) };
    return { kind: 'own', words: line };
  });
}

interface Closes { dates: string[]; closes: (number | null)[]; lastDayFinished?: boolean }

/** The day a limit counts from, on the exchange's own calendar where the save has one. */
export const limitDay = (item: ResearchQuestion, limit: Limit): string =>
  (limit.kind !== 'own' && limit.since) || item.atSave.priceDay || sessionDay(item.savedAt, item.symbol) || item.savedAt.slice(0, 10);

/** The close a score limit counts after. */
const scoreAfter = (item: ResearchQuestion, limit: Limit): string => (limit.kind !== 'own' && limit.since) || item.atSave.scoreDay || limitDay(item, limit);

/** Whether an open score limit has a close after the one it was set at, so the score at each close since is needed to say the first that crossed it. */
export const needsScoreDays = (item: ResearchQuestion, now: Figures): boolean =>
  now.score !== undefined && item.limits.some((limit) => limit.kind === 'score' && !limit.hit
    && (now.scoreDay === undefined || now.scoreDay > scoreAfter(item, limit)));

/**
 * The limits with the first finished close that crossed each. `factorSince` is the new shares for each old one since a
 * day: the closes are in today's shares and a limit was typed in the shares of the day it was set. `scoreDays` is the
 * score at each finished close. Null is not read, and then no score limit is said to be crossed: the day is kept for
 * good, and the newest close may not be the first that crossed it.
 */
export function withHits(item: ResearchQuestion, closes: Closes | null, factorSince: (day: string) => number | null, now: Figures, scoreDays: readonly { day: string; score: number }[] | null = []): Limit[] {
  return item.limits.map((limit) => {
    if (limit.kind === 'own' || limit.hit) return limit;
    const from = limitDay(item, limit);
    if (limit.kind === 'score') {
      if (!scoreDays) return limit;
      const after = scoreAfter(item, limit);
      const newest = now.score !== undefined && now.scoreDay !== undefined ? [{ day: now.scoreDay, score: now.score }] : [];
      const first = [...scoreDays, ...newest].filter(({ day, score }) => day > after && score < limit.under).sort((a, b) => a.day.localeCompare(b.day))[0];
      return first ? { ...limit, hit: { day: first.day, at: first.score } } : limit;
    }
    const factor = factorSince(from);
    if (!closes || factor === null) return limit;
    const last = closes.dates.length - 1;
    const place = closes.dates.findIndex((day, i) => {
      const close = closes.closes[i];
      return day > from && typeof close === 'number' && close > 0 && close < limit.under / factor && !(i === last && closes.lastDayFinished === false);
    });
    return place < 0 ? limit : { ...limit, hit: { day: closes.dates[place]!, at: closes.closes[place]!, under: limit.under / factor } };
  });
}
