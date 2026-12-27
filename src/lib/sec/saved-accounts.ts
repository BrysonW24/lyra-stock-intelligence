/**
 * The company accounts the morning job saved, for the pages that show them. While ENABLE_SAVED_ACCOUNTS is 'true' a page
 * reads these and never asks SEC; while it is not, nothing here runs and the pages ask SEC as they always have (./read.ts).
 *
 * The job is workers/company_value/accounts.py, the last step of Nightly Maintenance, switched by a GitHub variable of the
 * same name. It saves one row a company in small_cap_source_events, which holds large companies too since this job:
 * `checksum` is "sec-accounts:" and the ticker. Turn the job on first and let it save once, then the pages.
 *
 * Each row carries the time SEC was read, so an old one says how old it is. Three answers are kept apart: saved, none
 * saved (null, or left out of a list), and a database that did not answer, which is a throw.
 */
import { z } from 'zod';
import { keptRead } from '@/lib/reads/kept-read';
import { localDayIso, withWeekday } from '@/lib/local-day';
import { createSupabasePublicClient } from '@/lib/supabase/server';
import { days, MAX_AGE_DAYS, type AnnualFigures } from './parse';
import type { CompanyQuarters, CompanyReading } from './read';

export const savedAccountsOn = (): boolean => process.env.ENABLE_SAVED_ACCOUNTS?.trim() === 'true';

const TABLE = 'small_cap_source_events';
const TRY_MS = 3_000;
/** The rows change once a morning, and one page view asks for the same company more than once. */
const FRESH_MS = 10 * 60_000;

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const amount = z.number().finite().nullable();
const filing = z.object({ form: z.string(), filed: day, accession: z.string() });
const yearFiling = z.object({ form: z.string(), filed: day, accession: z.string().nullable() }).nullable();
const derivedFrom = z.object({ yearAccession: z.string(), nineMonthsAccession: z.string() }).optional();
const figure = filing.extend({ value: z.number().finite(), derivedFrom, revisions: z.array(filing.extend({ value: amount, derivedFrom })).optional() }).nullable();

const yearly = z.object({
  periodEnd: day, filed: day, form: z.string(),
  revenue: amount, revenueGrowth: amount, grossMargin: amount, operatingMargin: amount, netIncome: amount, freeCashFlow: amount, cash: amount, longTermDebt: amount,
  sharesGrowth: z.number().finite().optional(),
}).nullable();

const quarterly = z.object({
  quarters: z.array(z.object({
    periodStart: day, periodEnd: day,
    fiscalYear: z.number().int().nullable(), fiscalQuarter: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).nullable(),
    sales: figure, grossProfit: figure, operatingProfit: figure, netIncome: figure,
  })),
  newestEnd: day.nullable(),
  years: z.array(z.object({ periodEnd: day, sales: amount, filing: yearFiling })),
  profit: z.array(z.object({ periodEnd: day, sales: amount, gross: amount, operating: amount, profit: amount, filing: yearFiling })),
  perShare: z.object({ now: z.number(), before: z.number(), span: z.enum(['quarter', 'year']), periodEnd: day, beforeEnd: day, filing }).nullable(),
  nineMonths: z.record(filing),
});

/** `none`: SEC has no company, or no accounts, for the ticker. `unclear`: its records do not point to one company. */
const heading = z.object({ state: z.enum(['read', 'none', 'unclear']), readAt: z.string().datetime({ offset: true }), cik: z.number().int().positive().nullish(), figures: yearly.optional() });

/** The job's own rule for how old yearly accounts may be, held again here for a row its reads have stopped reaching. */
const recent = (figures: AnnualFigures | null, nowMs: number): AnnualFigures | null =>
  figures && days(figures.periodEnd, new Date(nowMs).toISOString().slice(0, 10)) <= MAX_AGE_DAYS ? figures : null;

function readingOf(row: unknown, nowMs: number): CompanyReading {
  const { state, readAt, cik, figures } = heading.parse(row);
  if (state !== 'read') return { readAt, figures: null, ...(state === 'unclear' ? { unclear: true as const } : {}) };
  return { readAt, figures: recent(figures ?? null, nowMs), ...(cik ? { cik } : {}) };
}

export interface SavedCompany {
  reading: CompanyReading;
  /** Null when SEC has no accounts for one company under this ticker. */
  quarters: CompanyQuarters | null;
}

const key = (ticker: string) => `sec-accounts:${ticker}`;
const lists = keptRead<Record<string, CompanyReading>>({ freshMs: FRESH_MS });
/** "None saved" is not kept: the morning job may be saving it now. */
const companies = keptRead<SavedCompany | null>({ freshMs: FRESH_MS, keep: (saved) => saved !== null });

/** One company's saved accounts, or null when none are saved for it. `ticker` is spelled as SEC spells it (BRK-B). */
export async function savedCompany(ticker: string, nowMs = Date.now()): Promise<SavedCompany | null> {
  const client = createSupabasePublicClient();
  if (!client) return null;
  const answer = await companies.ask(async () => {
    const { data, error } = await client.from(TABLE).select('payload').eq('checksum', key(ticker)).limit(1).abortSignal(AbortSignal.timeout(TRY_MS));
    if (error) throw new Error('the saved accounts were not read');
    const payload: unknown = data[0]?.payload;
    if (payload === undefined) return null;
    const reading = readingOf(payload, nowMs);
    return { reading, quarters: reading.cik ? { readAt: reading.readAt, cik: reading.cik, ...quarterly.parse(payload) } : null };
  }, { now: nowMs, key: ticker });
  if (answer.status === 'failed') throw new Error('the saved accounts were not read');
  return answer.value;
}

/**
 * The yearly figures saved for these companies, by ticker. One with none saved is left out. Only the yearly part of each
 * row is asked for, which is a sixteenth of it, because a list can name every company Lyra scans.
 */
export async function savedReadings(tickers: readonly string[], nowMs = Date.now()): Promise<Record<string, CompanyReading>> {
  const client = createSupabasePublicClient();
  const wanted = [...new Set(tickers)].sort();
  if (!client || !wanted.length) return {};
  const answer = await lists.ask(async () => {
    const { data, error } = await client
      .from(TABLE)
      .select('symbol, state:payload->state, readAt:payload->readAt, cik:payload->cik, figures:payload->figures')
      .in('checksum', wanted.map(key))
      .limit(wanted.length)
      .abortSignal(AbortSignal.timeout(TRY_MS));
    if (error) throw new Error('the saved accounts were not read');
    // One row that is not what the job writes must not take the whole list with it: it is left out, as one not saved.
    return Object.fromEntries((data as unknown as { symbol: string }[]).flatMap((row) => {
      try {
        return [[row.symbol, readingOf(row, nowMs)]];
      } catch {
        return [];
      }
    }));
  }, { now: nowMs, key: wanted.join(',') });
  if (answer.status === 'failed') throw new Error('the saved accounts were not read');
  return answer.value;
}

/** The morning job starts at 22:05 UTC, Monday to Friday, and saves accounts about 20 minutes in (nightly-maintenance.yml). */
export const SAVES_AT = { hour: 22, minute: 5 };

/** The day in Sydney the job next saves accounts, in words: "Tue 29 Dec". A run that has started may have passed a company added since. */
export function nextSaveDay(now: Date): string {
  const run = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), SAVES_AT.hour, SAVES_AT.minute));
  if (now >= run) run.setUTCDate(run.getUTCDate() + 1);
  while ([0, 6].includes(run.getUTCDay())) run.setUTCDate(run.getUTCDate() + 1);
  return withWeekday(localDayIso(run));
}

/**
 * Which of these companies the job will save, by the symbol asked about: the ones on Lyra's own list of tickers. A holding
 * kept only on a reader's device never reaches that list, so none is promised for it.
 */
export async function willBeSaved(symbols: readonly string[]): Promise<ReadonlySet<string>> {
  const client = createSupabasePublicClient();
  if (!client || !symbols.length) return new Set();
  const { data, error } = await client.from('stock_tickers').select('symbol').eq('is_active', true).in('symbol', [...symbols]).limit(symbols.length).abortSignal(AbortSignal.timeout(TRY_MS));
  if (error) throw new Error('the list of tickers was not read');
  return new Set((data as { symbol: string }[]).map((row) => row.symbol));
}
