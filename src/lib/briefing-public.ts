/**
 * The evening briefing Solo reads from main when its own store cannot show the newest one.
 *
 * Both sites read the briefing from one shared store. With that store away, main still has the copies in its database
 * (updates/saved-briefing.ts) and Solo, with no database, had nothing: its row said "Could not load just now". So main
 * serves its published editions at GET /api/updates/briefing/public, and Solo reads them server-side.
 *
 * An edition is public market news, the same for everyone. Only the fields the page draws cross, named one by one, and
 * Solo sends nothing about its reader. Solo reads each edition with the same parser as its own (briefing-live.ts).
 */
import { z } from 'zod';
import { PROD_ORIGIN } from '@/lib/community-contract';
import { DAY_RE } from '@/lib/updates/saved-read-shape';
import type { StoredBriefing } from '@/lib/updates/store';

export const PUBLIC_BRIEFING_PATH = '/api/updates/briefing/public';
/** As many evenings as the Briefing page shows. */
export const PUBLIC_EDITIONS = 7;

/** An edition as published. `saved` marks one read from the copy kept while the shared store was away. */
export interface PublishedEdition {
  stored: StoredBriefing;
  saved: boolean;
}

export interface PublishedEditions {
  editions: PublishedEdition[];
  /** A place that may hold a newer edition did not answer. */
  silent: boolean;
}

const ITEM_FIELDS = ['headline', 'lead', 'theme', 'desk', 'listed', 'exchange', 'ticker', 'what_happened', 'why_it_matters', 'risks', 'not_disclosed', 'lyra_symbols', 'catch_up'];
const EDITION_FIELDS = ['date', 'researched_at', 'desk_notes', 'model', 'provider', 'effort', 'searches', 'fetches', 'removed'];

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const only = (from: Record<string, unknown>, fields: string[]) => Object.fromEntries(fields.filter((field) => from[field] !== undefined).map((field) => [field, from[field]]));

/** One edition as main serves it: the fields the page draws and nothing else that was stored with them. */
export function toPublicEdition({ stored, saved }: PublishedEdition) {
  const { payload } = stored;
  const items = (Array.isArray(payload.items) ? payload.items : []).map((raw) => {
    const item = record(raw);
    const sources = Array.isArray(item.sources) ? item.sources : [];
    return { ...only(item, ITEM_FIELDS), sources: sources.map((source) => only(record(source), ['label', 'url'])) };
  });
  const fact = payload.fun_fact ? only(record(payload.fun_fact), ['text', 'source', 'url']) : null;
  return { date: stored.date, publishedAt: stored.publishedAt, saved, payload: { ...only(payload, EDITION_FIELDS), items, fun_fact: fact } };
}

const answerSchema = z.object({
  ok: z.literal(true),
  silent: z.boolean(),
  editions: z
    .array(z.object({ date: z.string().regex(DAY_RE), publishedAt: z.string().min(1).max(40), saved: z.boolean(), payload: z.record(z.string(), z.unknown()) }))
    .max(PUBLIC_EDITIONS),
});

const TIMEOUT_MS = 3_000;
/** Main is asked at most this often by one running copy of Solo. */
const KEPT_MS = 5 * 60_000;
/** After main did not answer, this long before asking again, so a down main never slows every page. */
const RETRY_MS = 2 * 60_000;

/** Kept in this process, not in the shared cache: that cache is the store that is away when this is needed. */
let kept: { answer: Promise<PublishedEditions | null>; until: number } | null = null;

async function ask(fetchImpl: typeof fetch): Promise<PublishedEditions | null> {
  try {
    const response = await fetchImpl(`${PROD_ORIGIN}${PUBLIC_BRIEFING_PATH}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    const parsed = response.ok ? answerSchema.safeParse(await response.json()) : null;
    if (!parsed?.success) return null;
    const editions = parsed.data.editions.map(({ saved, ...edition }) => ({ stored: { kind: 'briefing' as const, ...edition }, saved }));
    return { editions, silent: parsed.data.silent };
  } catch {
    return null;
  }
}

/** Main's published editions, newest first, or null when main did not give a whole answer: never "none published". */
export async function readEditionsFromMain(fetchImpl: typeof fetch = fetch): Promise<PublishedEditions | null> {
  if (kept && Date.now() < kept.until) return kept.answer;
  const mine = { answer: ask(fetchImpl), until: Date.now() + KEPT_MS };
  kept = mine;
  const answer = await mine.answer;
  if (!answer) mine.until = Date.now() + RETRY_MS;
  return answer;
}

/** Forget what was kept, so each test starts from nothing. */
export function resetEditionsForTests(): void {
  kept = null;
}
