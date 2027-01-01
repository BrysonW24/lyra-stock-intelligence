// @vitest-environment jsdom
/**
 * The ABS does not answer (walk of 24 Dec: 503, ten figures not read). The page shows the last figure read,
 * its own period first, then that it could not be refreshed and when it was read. It is never told as new: no move,
 * no verdict, no "latest", and a newer release that was due since is named. The source here really fails, after a
 * real read, through the real snapshot and store.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChartPackView } from '@/components/economy/ChartPackView';
import { EconomyFigure, EconomyReport } from '@/components/economy/EconomyReport';
import { economyGrounding, holdsEconomyFigures } from '@/lib/ai/prompts/economy-facts';
import { resetCacheForTests } from '@/lib/cache';
import type { FetchImpl } from '@/lib/economy/abs';
import { readEconomy } from '@/lib/economy/read';
import { newerDueSince } from '@/lib/economy/release-dates';
import { getEconomySnapshot, loadKept, sourceOf, storeDaily } from '@/lib/economy/snapshot';
import { economySeriesById } from '@/lib/economy/series';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

const at = (iso: string) => vi.setSystemTime(new Date(iso));
beforeEach(() => {
  resetCacheForTests();
  vi.useFakeTimers({ toFake: ['Date'] });
  at('2026-12-24T01:00:00Z'); // noon on 24 Dec in Sydney
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

type Points = [string, number | null][];
const sdmx = (points: Points) => ({
  data: {
    structures: [{ dimensions: { observation: [{ id: 'TIME_PERIOD', values: points.map(([p]) => ({ id: p })) }] } }],
    dataSets: [{ observations: Object.fromEntries(points.map(([, v], i) => [`${i}`, [v]])) }],
  },
});
const CPI: Points = [['2026-06', 3.8], ['2026-09', 4.3], ['2026-10', 4.6], ['2026-11', 4.9]];
const ABS: Record<string, Points> = {
  '3.10001.10.50.M': CPI,
  '3.999902.20.50.M': [['2026-10', 3.5], ['2026-11', 3.6]],
  'M13.3.1599.20.AUS.M': [['2026-10', 4.6], ['2026-11', 4.8]],
  '3.THRPEB.7.TOT.10.AUS.Q': [['2026-Q2', 3.2], ['2026-Q3', 3.5]],
  'M2.GPM.20.AUS.Q': [['2026-Q2', 0.4], ['2026-Q3', 0.5]],
  'M1.GPM.20.AUS.Q': [['2025-Q3', 688271], ['2026-Q2', 699461], ['2026-Q3', 703000]],
  'M2.GPM_PCA.20.AUS.Q': [['2026-Q2', 0], ['2026-Q3', 0.1]],
  'M1.GPM_PCA.20.AUS.Q': [['2025-Q3', 24800], ['2026-Q2', 24900], ['2026-Q3', 24960]],
};
const answers = (series: Record<string, Points>): FetchImpl => async (url) => {
  const hit = Object.keys(series).find((key) => url.includes(`/${key}?`));
  return hit
    ? { ok: true, status: 200, json: async () => sdmx(series[hit]!), text: async () => '' }
    : { ok: false, status: 503, json: async () => ({}), text: async () => 'Service Unavailable' };
};
const down = answers({});
const throws: FetchImpl = async () => { throw new Error('fetch failed'); };
const garbled: FetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ message: 'maintenance' }), text: async () => '<html>' });
const take = async (fetchImpl: FetchImpl, kept = true) =>
  readEconomy((await getEconomySnapshot({ charts: true, kept, fetchImpl, sleep: async () => {} })).indicators);
const all = (read: Awaited<ReturnType<typeof take>>) => [...read.questions.flatMap((q) => q.indicators), ...read.context];
const figure = (read: Awaited<ReturnType<typeof take>>, id: string) => all(read).find((i) => i.id === id)!;
const words = (el: Element) => el.textContent!.replace(/\s+/g, ' ');
const tile = (name: RegExp) => screen.getByRole('link', { name });

describe('when the ABS does not answer', () => {
  it.each([['answers 503', down], ['cannot be reached', throws], ['answers with something else', garbled]])('%s: gives the last figure read, with its own period and read time', async (_, broken) => {
    await take(answers(ABS));
    at('2026-12-25T01:00:00Z');
    const cpi = figure(await take(broken), 'cpi');
    expect(cpi).toMatchObject({ value: 4.9, period: '2026-11', provenance: 'kept', kept: { readAt: '2026-12-24T01:00:00.000Z' }, agency: 'ABS' });
    expect(cpi.direction).toBeUndefined();
    expect(cpi.kept!.newerDue).toBeUndefined();
  });

  it('draws the figure, its period, then that it could not be refreshed, with no change and no "latest"', async () => {
    await take(answers(ABS));
    at('2026-12-25T01:00:00Z');
    const { container } = render(<EconomyReport read={await take(down)} today="2026-12-25" />);
    const inflation = tile(/^Inflation/);
    // That it could not be refreshed is said once, by the notice over the tiles, and in full to a screen reader. No line: it would say the figure moved.
    expect([...inflation.children].map((line) => line.textContent)).toEqual(['Inflation', '4.9%', 'Year to Nov', 'Last read 24 Dec']);
    expect(inflation.querySelector('svg')).toBeNull();
    expect(inflation.getAttribute('aria-label')).toBe("Inflation 4.9%, Year to Nov 2026, Couldn't be refreshed, Last read 24 Dec");
    expect(words(tile(/^GDP growth/))).toContain('Year to Sep qtr');
    expect(words(tile(/^What pay buys/))).toContain('Last read 24 Dec');
    expect(screen.getByText(/figures couldn't be refreshed\.$/)).toBeTruthy();
    expect(screen.getByText("Each shows the last one Lyra read, with its date.")).toBeTruthy();
    expect(words(container)).not.toMatch(/Latest official|\b(Up|Down) (from|\d)|rose to|picked up|What changed since|Output (grew|fell|was flat)/);
    // A figure never read still says so.
    expect(words(tile(/^House prices|^Home prices/))).toContain('Not read');
  });

  it('gives no verdict from a kept figure', async () => {
    const fresh = await take(answers(ABS));
    expect(fresh.questions.find((q) => q.id === 'growth')!.verdict).not.toBe('unknown');
    at('2026-12-25T01:00:00Z');
    const kept = await take(down);
    expect(kept.questions.map((q) => q.verdict)).toEqual(kept.questions.map(() => 'unknown'));
    expect(kept.missing).toContain(figure(kept, 'cpi').label);
  });

  it('names a newer figure that was due since the read, from 11:30am Sydney on its day', async () => {
    await take(answers(ABS));
    at('2027-01-06T00:29:00Z'); // 11:29am on 6 Jan
    expect(figure(await take(down), 'cpi').kept!.newerDue).toBeUndefined();
    at('2027-01-06T00:30:00Z'); // 11:30am
    const read = await take(down);
    expect(figure(read, 'cpi').kept!.newerDue).toBe('2027-01-06');
    expect(figure(read, 'unemployment').kept!.newerDue).toBeUndefined();
    render(<EconomyReport read={read} today="2027-01-06" />);
    expect(words(tile(/^Inflation/))).toContain('A newer figure was due 6 Jan');
  });

  it('says it on the figure\'s own page, whose companion and chart are kept too', async () => {
    await take(answers(ABS));
    at('2026-12-25T01:00:00Z');
    render(<EconomyFigure read={await take(down)} id="cpi" today="2026-12-25" />);
    expect(screen.getByText('Inflation, year to Nov 2026')).toBeTruthy();
    expect(screen.getByText("Couldn't be refreshed.")).toBeTruthy();
    expect(screen.getByText('Last read 24 Dec.')).toBeTruthy();
    expect(screen.queryByText(/^(up|down) from/i)).toBeNull();
    // Both were kept for the same month, so they are still one picture and its keys name both.
    expect(screen.getByRole('list', { name: 'The lines in the chart' }).textContent).toBe('Headline4.9%Trimmed mean3.6%');
    expect(words(document.querySelector('section[aria-label="About this figure"]')!)).not.toContain('Not read');
    expect(document.querySelector('figcaption')!.textContent).toContain('Nov 2026');
  });

  it('gives a companion kept for another month a row of its own, with its period and the day it was read', async () => {
    await take(answers({ ...ABS, '3.999902.20.50.M': [['2026-09', 3.5], ['2026-10', 3.6]] }));
    at('2026-12-25T01:00:00Z');
    render(<EconomyFigure read={await take(down)} id="cpi" today="2026-12-25" />);
    expect(screen.queryByRole('list', { name: 'The lines in the chart' })).toBeNull();
    const about = words(screen.getByRole('region', { name: 'About this figure' }));
    expect(about).toContain('Trimmed mean3.6%Year to Oct 2026 · Last read 24 Dec');
    expect(about).not.toContain('Not read');
  });

  it('says it in the Chart Pack', async () => {
    await take(answers(ABS));
    at('2026-12-25T01:00:00Z');
    const { container } = render(<ChartPackView read={await take(down)} today="2026-12-25" section="australian-inflation" />);
    expect(words(container)).toContain("Year to Nov 2026Couldn't be refreshed. Last read 24 Dec.");
  });

  it('gives it only to a page that asks: messages, Home and Ask keep what they had', async () => {
    await take(answers(ABS));
    at('2026-12-25T01:00:00Z');
    expect(figure(await take(down, false), 'cpi').provenance).toBe('unavailable');
    const read = await take(down);
    expect(holdsEconomyFigures('/economy', read)).toBe(false);
    expect(economyGrounding('/economy', read)).not.toContain('4.9');
  });

  it('with nothing kept, says it could not read them and never gives a figure', async () => {
    const read = await take(down);
    expect(all(read).every((i) => i.provenance === 'unavailable')).toBe(true);
    render(<EconomyReport read={read} today="2026-12-25" />);
    expect(screen.getByText('The figures could not be read just now.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d%/);
  });
});

describe('the kept copy', () => {
  it('keeps a missing December observation out of the jobs verdict and can recover immediately', async () => {
    const key = 'M13.3.1599.20.AUS.M';
    const prior: Points = [['2026-10', 4.4], ['2026-11', 4.2]];
    at('2027-01-21T00:20:00Z');
    await take(answers({ [key]: prior }));
    at('2027-01-21T00:31:00Z'); // After the scheduled release at 11:30 Sydney.
    const missing = await take(answers({ [key]: [...prior, ['2026-12', null]] }));
    expect(figure(missing, 'unemployment')).toMatchObject({
      provenance: 'kept', value: 4.2, period: '2026-11', kept: { newerDue: '2027-01-21' },
    });
    expect(missing.questions.find((q) => q.id === 'jobs')?.verdict).toBe('unknown');
    expect(figure(await take(answers({ [key]: [...prior, ['2026-12', null]] }), false), 'unemployment').provenance).toBe('unavailable');
    at('2027-01-21T00:32:00Z');
    const recovered = await take(answers({ [key]: [...prior, ['2026-12', 4.8]] }));
    expect(figure(recovered, 'unemployment')).toMatchObject({ provenance: 'live', period: '2026-12', value: 4.8, previous: 4.2 });
  });

  it.each(['daily', 'page'])('retains a revised suffix and its earlier history after a %s read and an outage', async (path) => {
    const id = 'unemployment';
    const key = 'M13.3.1599.20.AUS.M';
    const source = sourceOf(economySeriesById(id)!.source);
    at('2027-01-21T01:00:00Z');
    await take(answers({ [key]: [['2026-10', 4.4], ['2026-11', 4.2], ['2026-12', 4.8]] }));
    at('2027-01-21T08:00:00Z');
    const latest = { period: '2026-12', value: 5.1 };
    expect(await storeDaily(id, source, [{ period: '2026-10', value: 4.4 }, latest])).toBe(false);
    expect((await loadKept(source))?.observations.at(-1)?.value).toBe(4.8);
    if (path === 'daily') {
      expect(await storeDaily(id, source, [{ period: '2026-11', value: 4.2 }, latest])).toBe(true);
    } else {
      await take(answers({ [key]: [['2026-11', 4.2], ['2026-12', 5.1]] }));
    }
    at('2027-01-23T08:00:00Z');
    const fallback = figure(await take(down), id);
    expect(fallback).toMatchObject({ provenance: 'kept', value: 5.1, period: '2026-12', previous: 4.2 });
    expect(fallback.history.map((point) => point.value)).toEqual([4.4, 4.2, 5.1]);
  });

  it('is replaced only by a full read: one that ends earlier or holds fewer periods leaves it alone', async () => {
    await take(answers(ABS));
    for (const [n, part] of [CPI.slice(0, 3), CPI.slice(2), []].entries()) {
      at(`2026-12-${25 + n}T01:00:00Z`);
      await take(answers({ ...ABS, '3.10001.10.50.M': part }));
    }
    at('2026-12-29T01:00:00Z');
    const cpi = figure(await take(down), 'cpi');
    expect(cpi).toMatchObject({ value: 4.9, period: '2026-11', kept: { readAt: '2026-12-24T01:00:00.000Z' } });
    expect(cpi.chartHistory ?? cpi.history).toHaveLength(4);
  });

  it('takes the next full read, and a live figure is live again', async () => {
    await take(answers(ABS));
    at('2027-01-06T02:00:00Z');
    const live = figure(await take(answers({ ...ABS, '3.10001.10.50.M': [...CPI, ['2026-12', 4.7]] })), 'cpi');
    expect(live).toMatchObject({ value: 4.7, provenance: 'live' });
    expect(live.kept).toBeUndefined();
    at('2027-01-07T02:00:00Z');
    expect(figure(await take(down), 'cpi')).toMatchObject({ value: 4.7, period: '2026-12', kept: { readAt: '2027-01-06T02:00:00.000Z' } });
  });

  it('runs out after 120 days', async () => {
    await take(answers(ABS));
    at('2027-04-22T01:00:00Z');
    expect(figure(await take(down), 'cpi').provenance).toBe('kept');
    at('2027-04-24T01:00:00Z');
    expect(figure(await take(down), 'cpi').provenance).toBe('unavailable');
  });
});

it('knows what was due since a read, and nothing where no date is held', () => {
  const read = new Date('2026-12-24T01:00:00Z');
  expect(newerDueSince('cpi', read, new Date('2027-01-28T01:00:00Z'))).toBe('2027-01-06');
  // Read at 11:31am on the day, so that release is in it.
  expect(newerDueSince('cpi', new Date('2027-01-06T00:31:00Z'), new Date('2027-01-07T01:00:00Z'))).toBeNull();
  expect(newerDueSince('realWages', read, new Date('2027-02-23T01:00:00Z'))).toBe('2027-02-23');
  expect(newerDueSince('cashRate', read, new Date('2027-02-09T03:29:00Z'))).toBeNull();
  expect(newerDueSince('cashRate', read, new Date('2027-02-09T03:30:00Z'))).toBe('2027-02-09');
  expect(newerDueSince('population', read, new Date('2027-05-01T01:00:00Z'))).toBeNull();
});
