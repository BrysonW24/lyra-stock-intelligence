/**
 * The company accounts the morning job saved, on every page that shows them. The company is made up:
 * tests/fixtures/saved-accounts.json holds its SEC file and the row the job writes from it (tests/test_saved_accounts.py
 * holds the job to that row).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

type Saved = { checksum: string; symbol: string; payload: Record<string, unknown> };
const { db, store } = vi.hoisted(() => ({
  db: { set: true, down: false, asked: 0, rows: [] as { checksum: string; symbol: string; payload: Record<string, unknown> }[] },
  store: new Map<string, unknown>(),
}));

/** The table as the database answers for it: only the rows asked for, and only the parts of them asked for. */
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => null,
  createSupabasePublicClient: () => {
    if (!db.set) return null;
    return {
      from: (table: string) => {
        let rows = table === 'small_cap_source_events' ? db.rows : [];
        let columns = '';
        const query = {
          select: (asked: string) => { columns = asked; return query; },
          eq: (column: string, value: unknown) => { rows = rows.filter((row) => row[column as 'checksum'] === value); return query; },
          in: (column: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[column as 'checksum'])); return query; },
          limit: (most: number) => { rows = rows.slice(0, most); return query; },
          abortSignal: async () => {
            db.asked += 1;
            if (db.down) return { data: null, error: { code: '57014' } };
            const part = (row: Saved, column: string): [string, unknown] => {
              const [, name, key] = /^(\w+):payload->(\w+)$/.exec(column) ?? [];
              return name && key ? [name, row.payload[key] ?? null] : [column, row[column as 'symbol']];
            };
            return { data: rows.map((row) => Object.fromEntries(columns.split(',').map((column) => part(row, column.trim())))), error: null };
          },
        };
        return query;
      },
    };
  },
}));
vi.mock('@/lib/cache', () => {
  const get = async (key: string) => store.get(key) ?? null;
  return { cacheGet: get, cacheGetOrThrow: get, cacheSet: async (key: string, value: unknown) => { store.set(key, structuredClone(value)); return true; } };
});

const { facts, row: SAVED } = JSON.parse(readFileSync('tests/fixtures/saved-accounts.json', 'utf8')) as { facts: Record<string, unknown>; row: Saved };
const SAVED_AT = SAVED.payload.readAt as string;
const save = (symbol: string, payload: Record<string, unknown> = {}): Saved => ({ ...SAVED, symbol, checksum: `sec-accounts:${symbol}`, payload: { ...SAVED.payload, ...payload } });
const without = (symbol: string, state: string): Saved => ({ ...save(symbol), payload: { state, readAt: SAVED_AT } });

/** SEC, which holds the made-up company's file for every number. */
const sec = vi.fn(async (url: string | URL | Request) =>
  String(url).endsWith('company_tickers.json') ? Response.json({ 0: { cik_str: 11, ticker: 'NVDA' }, 1: { cik_str: 12, ticker: 'MSFT' } }) : Response.json(facts));

let read: typeof import('../read');
beforeEach(async () => {
  Object.assign(db, { set: true, down: false, asked: 0, rows: [SAVED] });
  store.clear();
  sec.mockClear();
  vi.stubGlobal('fetch', sec);
  vi.stubEnv('ENABLE_SAVED_ACCOUNTS', 'true');
  vi.useFakeTimers({ now: Date.parse('2026-12-30T02:00:00Z'), toFake: ['Date'] });
  // Each test is a server that has just started, with nothing in its memory.
  vi.resetModules();
  read = await import('../read');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const askedNobody = () => expect(sec).not.toHaveBeenCalled();

describe('what the job saves', () => {
  it('is worked out by the app itself, from the file SEC gives', () => {
    const out = execFileSync(process.execPath, ['--no-warnings', 'scripts/account-figures.mjs', SAVED_AT], { input: JSON.stringify(facts), encoding: 'utf8' });
    const { state, readAt, cik, ...figures } = SAVED.payload;
    expect({ state, readAt, cik }).toEqual({ state: 'read', readAt: SAVED_AT, cik: 11 });
    expect(JSON.parse(out)).toEqual(figures);
  });

  it('gives a page the same accounts as asking SEC does', async () => {
    const saved = await read.readCompanyMoney('NVDA');
    const [company, quarters] = [await read.readSecCompany('NVDA'), await read.readQuarters('NVDA')];
    askedNobody();
    vi.stubEnv('ENABLE_SAVED_ACCOUNTS', '');
    const asked = await read.readCompanyMoney('NVDA');
    expect(sec).toHaveBeenCalled();
    expect(asked.state).toBe('ok');
    const readAt = expect.any(String);
    expect({ ...saved, readAt }).toEqual({ ...asked, readAt, saved: true });
    expect({ ...company, readAt }).toEqual({ ...(await read.readSecCompany('NVDA')), readAt });
    expect({ ...quarters.quarters, readAt }).toEqual({ ...(await read.readQuarters('NVDA')).quarters, readAt });
    expect(saved).toMatchObject({ readAt: SAVED_AT, money: { quarter: { sales: { now: 312_000_000, before: 260_000_000 } }, perShare: { now: 0.52, before: 0.36 } } });
  });
});

describe('with the switch on', () => {
  it('no read asks SEC, whatever is or is not saved', async () => {
    db.rows = [SAVED, without('MSFT', 'none'), without('AAPL', 'unclear')];
    for (const down of [false, true]) {
      db.down = down;
      for (const symbol of ['NVDA', 'MSFT', 'AAPL', 'AMD', 'PLUG', 'BRK.B']) {
        await Promise.all([read.readSecCompany(symbol), read.readCompanyMoney(symbol), read.readQuarters(symbol), read.keptQuarters(symbol).catch(() => null), read.refreshQuarters(symbol)]);
      }
      await Promise.all([read.readSecFundamentals(), read.keptCompanies(['NVDA', 'AMD']).catch(() => null), read.refreshCompanies(['NVDA', 'AMD'])]);
    }
    askedNobody();
    expect(store.size).toBe(0);
  });

  it('tells apart saved, none at SEC, not clearly one company, not saved and not loaded', async () => {
    db.rows = [SAVED, without('MSFT', 'none'), without('AAPL', 'unclear')];
    const states = async () => Promise.all(['NVDA', 'MSFT', 'AAPL', 'AMD'].map(async (symbol) => (await read.readSecCompany(symbol))?.state));
    expect(await states()).toEqual(['ok', 'none', 'unclear', 'not-saved']);
    expect((await read.readCompanyMoney('AMD')).state).toBe('not-saved');
    expect(await read.readQuarters('AMD')).toEqual({ quarters: null, answered: true, notSaved: true });
    expect(await read.readQuarters('MSFT')).toEqual({ quarters: null, answered: true });
    const { rows, pending } = await read.readSecFundamentals();
    const of = (symbol: string) => rows.find((row) => row.symbol === symbol)?.state;
    expect([of('NVDA'), of('MSFT'), of('AAPL'), of('AMD'), pending]).toEqual(['ok', 'none', 'unclear', 'not-saved', 0]);
    expect(await read.keptCompanies(['NVDA', 'AMD', 'CBA.AX'])).toMatchObject({ NVDA: { readAt: SAVED_AT, cik: 11 }, AMD: undefined, 'CBA.AX': null });
  });

  it('says a database that does not answer did not load, and never that nothing is saved', async () => {
    db.down = true;
    expect((await read.readSecCompany('NVDA'))?.state).toBe('not-loaded');
    expect((await read.readCompanyMoney('NVDA')).state).toBe('not-loaded');
    expect(await read.readQuarters('NVDA')).toEqual({ quarters: null, answered: false });
    expect(new Set((await read.readSecFundamentals()).rows.map((row) => row.state))).toEqual(new Set(['not-loaded']));
    await expect(read.keptCompanies(['NVDA'])).rejects.toThrow();
    await expect(read.keptQuartersOrThrow('NVDA')).rejects.toThrow();
  });

  it('keeps the last good rows, and their day, when the database then stops answering', async () => {
    await read.readSecCompany('NVDA');
    vi.setSystemTime(Date.now() + 3_600_000);
    db.down = true;
    expect(await read.readSecCompany('NVDA')).toMatchObject({ state: 'ok', readAt: SAVED_AT });
  });

  it('asks the database once for a company and once for a list in a few minutes of views', async () => {
    for (let view = 0; view < 3; view += 1) await Promise.all([read.readCompanyMoney('NVDA'), read.keptQuarters('NVDA'), read.readSecFundamentals()]);
    expect(db.asked).toBe(2);
  });

  it('serves any company the job saved, not only the names on the accounts page', async () => {
    db.rows = [save('ZZZZ')];
    expect((await read.readCompanyMoney('ZZZZ')).state).toBe('ok');
    expect((await read.keptQuarters('ZZZZ'))?.quarters).toHaveLength(8);
  });

  it('shows a row its reads stopped reaching under its own day, but no figure past the age each page allows', async () => {
    // Eight days on: the page still has them, under the day they were read. The messages and What is new do not.
    vi.setSystemTime(Date.parse(SAVED_AT) + 8 * 86_400_000);
    expect(await read.readCompanyMoney('NVDA')).toMatchObject({ state: 'ok', readAt: SAVED_AT });
    expect(await read.keptQuarters('NVDA')).toBeNull();
    // Yearly accounts to 31 December 2025 are too old in August 2027, as they are when SEC is asked.
    vi.setSystemTime(Date.parse('2027-08-01T00:00:00Z'));
    expect((await read.readSecCompany('NVDA'))?.state).toBe('none');
  });

  it('leaves one unreadable row out of the goal message’s sales and says so, and still throws when the database does not answer', async () => {
    const { readGoalIdeaRows } = await import('@/lib/circle/goal-read');
    const tables: Record<string, Record<string, unknown>[]> = { insider_buys: ['NVDA', 'MSFT', 'AMD'].map((symbol, i) => ({ accession: `n-${i}`, symbol, filed_on: '2026-12-29' })) };
    const client = fakeSupabase(tables) as unknown as Parameters<typeof readGoalIdeaRows>[0];
    const sales = async () => (await readGoalIdeaRows(client, Date.now(), '2026-12-30')).sales;
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    db.rows = [SAVED, save('AMD')];
    const both = await sales();
    expect(both?.map((row) => row.symbol)).toEqual(['NVDA', 'AMD']);
    expect(warned).not.toHaveBeenCalled();
    for (const bad of [{ quarters: [{ sales: 1 }] }, { figures: { revenue: 'a lot' } }, { readAt: 'last week' }]) {
      vi.resetModules();
      const fresh = await import('@/lib/circle/goal-read');
      db.rows = [SAVED, save('AMD', bad)];
      const left = (await fresh.readGoalIdeaRows(client, Date.now(), '2026-12-30')).sales;
      expect(left).toEqual(both!.filter((row) => row.symbol === 'NVDA'));
      expect(warned.mock.lastCall?.[0]).toBe(JSON.stringify({ at: 'saved_accounts', event: 'row_unreadable', symbol: 'AMD' }));
    }
    vi.resetModules();
    const down = await import('@/lib/circle/goal-read');
    db.down = true;
    // Unknown, and never an empty list: no company is then chosen.
    expect((await down.readGoalIdeaRows(client, Date.now(), '2026-12-30')).sales).toBeNull();
    warned.mockRestore();
    askedNobody();
  });

  it('never shows a row that is not what the job writes, and it takes no other company with it', async () => {
    db.rows = [SAVED, save('MSFT', { figures: { revenue: 'a lot' } }), save('AMD', { quarters: [{ sales: 1 }] })];
    expect((await read.readSecCompany('MSFT'))?.state).toBe('not-loaded');
    expect((await read.readSecCompany('AMD'))?.state).toBe('not-loaded');
    const { rows } = await read.readSecFundamentals();
    expect(rows.find((row) => row.symbol === 'NVDA')?.state).toBe('ok');
    expect(rows.find((row) => row.symbol === 'MSFT')?.state).toBe('not-saved');
  });
});

describe('with the switch off, or set to anything but true', () => {
  it.each(['', '1', 'false'])('asks SEC as before and never looks at what is saved (%j)', async (value) => {
    vi.stubEnv('ENABLE_SAVED_ACCOUNTS', value);
    expect(await read.readCompanyMoney('NVDA')).not.toHaveProperty('saved');
    expect(await read.keptCompanies(['AMD'])).toEqual({ AMD: undefined });
    expect(sec).toHaveBeenCalled();
    expect(db.asked).toBe(0);
  });
});

describe('what the pages say', () => {
  const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, ' ');

  it('the stock page gives the day SEC was read, or says the accounts are not saved', async () => {
    const { CompanyMoney } = await import('@/components/tickers/CompanyMoney');
    const card = async (symbol: string) => words(renderToStaticMarkup(await CompanyMoney({ symbol })));
    // 22:30 UTC on the 29th is the morning of the 30th in Sydney.
    expect(await card('NVDA')).toContain("US dollars, from the company's filings with the SEC, read 30 Dec 2026.");
    const none = await card('AMD');
    expect(none).toContain("Lyra has not saved this company's accounts, so there is nothing to show here.");
    expect(none).not.toMatch(/\$|\b0\b|did not answer/);
    db.down = true;
    expect(await card('PLUG')).toContain('The accounts Lyra saved did not load just now.');
    askedNobody();
  });

  it('the health checks say the same', async () => {
    const { CompanyHealth } = await import('@/components/tickers/CompanyHealth');
    const checks = async (symbol: string) => words(renderToStaticMarkup(await CompanyHealth({ symbol })));
    expect(await checks('NVDA')).toContain('filed');
    expect(await checks('AMD')).toContain("Lyra has not saved this company's accounts, so its health is not checked.");
    db.down = true;
    expect(await checks('PLUG')).toContain('The accounts Lyra saved did not load just now');
    askedNobody();
  });

  it('the accounts page names the companies not saved, and shows no figure for them', async () => {
    const { SecFundamentalsView } = await import('@/components/fundamentals/SecFundamentalsView');
    const { rows } = await read.readSecFundamentals();
    const page = words(renderToStaticMarkup(<SecFundamentalsView rows={rows} />));
    expect(page).toMatch(/Not saved: Lyra has no accounts saved for [^.]*AMD/);
    expect(page).not.toMatch(/did not answer|Reload in a minute|SEC has no recent/);
    askedNobody();
  });

  it('a list of holdings says it of the one that is missing', async () => {
    const { holdingHealth } = await import('../holding-health');
    const kept = await read.keptCompanies(['NVDA', 'AMD']);
    expect(holdingHealth('NVDA', kept.NVDA, true).passed).toBeGreaterThan(0);
    expect(holdingHealth('AMD', kept.AMD, true)).toEqual({ words: 'Lyra has not saved its accounts' });
    expect(holdingHealth('AMD', undefined)).toEqual({ words: 'Accounts not read yet' });
  });

  it('all events says where its results are from, or why it has none', async () => {
    const { eventsFor, resultsAreDue } = await import('@/components/tickers/read-events');
    const { EventList } = await import('@/components/tickers/EventList');
    const list = async (symbol: string) => {
      const events = await eventsFor(null, symbol, new Date());
      expect(resultsAreDue(events)).toBe(false);
      return { failed: events.failed, page: words(renderToStaticMarkup(<EventList symbol={symbol} {...events} />)) };
    };
    const saved = await list('NVDA');
    expect(saved.page).toContain('Sales up 20% on a year earlier');
    expect(saved.page).toContain('Results are from its accounts, read 30 Dec.');
    const none = await list('AMD');
    expect(none.failed).not.toContain('results');
    expect(none.page).toContain("Results are missing here: Lyra has not saved this company's accounts.");
    db.down = true;
    expect((await list('PLUG')).failed).toContain('results');
    askedNobody();
  });

  it('Ask is told which it is', async () => {
    const { companyLines } = await import('@/lib/ai/company-research-live');
    const accounts = await read.readSecCompany('AMD');
    expect(companyLines('AMD', Date.now(), { accounts })).toEqual([{ title: 'SEC annual accounts', detail: "Lyra has not saved this company's accounts, so its health is not checked." }]);
    askedNobody();
  });
});
