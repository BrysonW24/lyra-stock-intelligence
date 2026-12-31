/**
 * The results row under "What is new" (ticker-v3.html, frame 1f), for a made-up company. The quarters have the shape
 * `keptQuarters` returns: figures as first reported, a restatement listed beside them.
 */
import { describe, expect, it } from 'vitest';
import { olderResults, resultsItem, type KeptQuarters } from '@/components/tickers/results-item';
import { whereADotSits } from '@/components/tickers/where-a-dot-sits';
import { filingUrl, type IndexedFiling } from '@/lib/sec/filing-index';
import type { Quarter, QuarterFigure } from '@/lib/sec/quarters';

const NOW = new Date('2026-12-23T10:41:00Z');
const REPORT = '0000000001-26-000009';
const figure = (value: number, filed: string, over: Partial<QuarterFigure> = {}): QuarterFigure => ({ value, accession: REPORT, filed, form: '10-Q', ...over });
const quarter = (periodEnd: string, sales: QuarterFigure | null): Quarter => ({
  periodStart: periodEnd, periodEnd, fiscalYear: 2026, fiscalQuarter: 3, sales, grossProfit: null, operatingProfit: null, netIncome: null,
});
const EARLIER = figure(338_000_000, '2025-11-13', { accession: '0000000001-25-000008' });
const kept = (latest: QuarterFigure | null, earlier: QuarterFigure | null = EARLIER, over: Partial<KeptQuarters> = {}): KeptQuarters => ({
  cik: 1, newestEnd: '2026-09-30', quarters: [quarter('2025-09-30', earlier), quarter('2026-09-30', latest)], ...over,
});
const LATEST = figure(412_000_000, '2026-11-12');
const title = (latest: number, earlier: number) => resultsItem(kept(figure(latest, '2026-11-12'), figure(earlier, '2025-11-13')), [], NOW)?.title;

describe('the results row', () => {
  it('reads as drawn: sales against a year earlier, the day the quarter ended, the day the report was filed, and the sales', () => {
    expect(resultsItem(kept(LATEST), [], NOW)).toMatchObject({ kind: 'results', title: 'Sales up 22% on a year earlier', meta: 'Results to 30 Sep · filed 12 Nov', value: 'US$412m', day: '2026-11-12' });
  });

  it('says a fall as a fall, and no change to speak of as about the same', () => {
    expect(title(324_000_000, 338_000_000)).toBe('Sales down 4% on a year earlier');
    expect(title(338_900_000, 338_000_000)).toBe('Sales about the same as a year earlier');
    expect(title(337_100_000, 338_000_000)).toBe('Sales about the same as a year earlier');
    expect(title(41_000_000, 2_000_000)).toBe('Sales up 1,950% on a year earlier');
  });

  it('opens the report when the filing list names it, and its page on SEC\u2019s site when not', () => {
    const filing: IndexedFiling = { accession: REPORT, form: '10-Q', filed: '2026-11-12', period: '2026-09-30', acceptedAt: null, doc: 'nwr-q3.htm' };
    expect(resultsItem(kept(LATEST), [filing], NOW)!.href).toBe('https://www.sec.gov/Archives/edgar/data/1/000000000126000009/nwr-q3.htm');
    expect(resultsItem(kept(LATEST), [], NOW)!.href).toBe('https://www.sec.gov/Archives/edgar/data/1/000000000126000009/0000000001-26-000009-index.htm');
  });

  it('measures against the year-earlier figure the company last gave', () => {
    const restated = (value: number | null) => figure(338_000_000, '2025-11-13', { revisions: [{ value, accession: REPORT, filed: '2026-11-12', form: '10-Q' }] });
    expect(resultsItem(kept(LATEST, restated(300_000_000)), [], NOW)!.title).toBe('Sales up 37% on a year earlier');
    // Restated, and to what is not known: there is nothing fair to measure against.
    expect(resultsItem(kept(LATEST, restated(null)), [], NOW)).toBeNull();
  });

  it('has no row when a figure is missing, zero, or the newest quarter was restated', () => {
    expect(resultsItem(null, [], NOW)).toBeNull();
    expect(resultsItem(kept(null), [], NOW)).toBeNull();
    expect(resultsItem(kept(LATEST, null), [], NOW)).toBeNull();
    expect(resultsItem(kept(LATEST, figure(0, '2025-11-13')), [], NOW)).toBeNull();
    expect(resultsItem(kept(figure(412_000_000, '2026-11-12', { revisions: [{ value: 400_000_000, accession: '0000000001-26-000010', filed: '2026-12-01', form: '10-Q/A' }] })), [], NOW)).toBeNull();
  });

  it('has no row when a newer quarter was reported and its sales are not known', () => {
    expect(resultsItem(kept(LATEST, EARLIER, { newestEnd: '2026-12-31' }), [], NOW)).toBeNull();
  });

  it('leaves once the next report is well overdue: an old report is not new', () => {
    expect(resultsItem(kept(LATEST), [], new Date('2027-03-31T00:00:00Z'))).not.toBeNull();
    expect(resultsItem(kept(LATEST), [], new Date('2027-04-03T00:00:00Z'))).toBeNull();
  });

  describe('its dot', () => {
    const CHART = { dates: ['2026-10-22', '2026-10-23', '2026-11-12', '2026-11-13'] };
    const report: IndexedFiling = { accession: REPORT, form: '10-Q', filed: '2026-11-12', period: '2026-09-30', acceptedAt: '2026-11-12T21:30:33.000Z', doc: 'nwr-q3.htm' };
    const notice = (acceptedAt: string | null, over: Partial<IndexedFiling> = {}): IndexedFiling => ({ accession: '0000000001-26-000007', form: '8-K', filed: '2026-10-22', period: '2026-10-22', acceptedAt, doc: 'notice.htm', ...over });
    const row = (...notices: IndexedFiling[]) => resultsItem(kept(LATEST), [report, ...notices], NOW)!;
    const sits = (...notices: IndexedFiling[]) => whereADotSits(row(...notices).dated!, CHART, 'NWR');
    const WITHOUT = { placed: false, why: 'no-time' };
    const MORNING = '2026-10-22T10:30:38.000Z'; // 6:30am New York

    it('sits where the results were announced, not where the full report came weeks later', () => {
      expect(sits(notice(MORNING))).toEqual({ placed: true, session: '2026-10-22' });
      expect(sits(notice('2026-10-22T20:20:51.000Z'))).toEqual({ placed: true, session: '2026-10-23' }); // 4:20pm
      expect(row(notice(MORNING))).toMatchObject({ day: '2026-10-22', meta: 'Results to 30 Sep · announced 22 Oct' });
    });

    it('links the notice that gives its day, while the row links the report that gives the figure', () => {
      const item = row(notice(MORNING));
      expect(item.dotHref).toBe(filingUrl(1, notice(MORNING)));
      expect(item.href).toBe(filingUrl(1, report));
      expect(item.dotHref).not.toBe(item.href);
      expect(row().dotHref).toBeUndefined();
    });

    it('says the evening they came out, when SEC dates the notice the next day', () => {
      const late = notice('2026-10-22T22:20:46.000Z', { filed: '2026-10-23' }); // 6:20pm
      expect(row(late).meta).toBe('Results to 30 Sep · announced 22 Oct');
      expect(sits(late)).toEqual({ placed: true, session: '2026-10-23' });
    });

    it('is left out with no notice: the report\u2019s own time is not when the results were news', () => {
      expect(sits()).toEqual(WITHOUT);
      expect(row()).toMatchObject({ day: '2026-11-12', meta: 'Results to 30 Sep · filed 12 Nov' });
    });

    it('is left out with two notices, since one may be an early sales or delivery count', () => {
      expect(sits(notice(MORNING), notice('2026-10-02T13:00:00.000Z', { accession: '0000000001-26-000006', filed: '2026-10-02' }))).toEqual(WITHOUT);
    });

    it('takes no notice from the quarter before, from after the report, or a corrected one', () => {
      expect(sits(notice('2026-09-30T13:00:00.000Z', { filed: '2026-09-30' }))).toEqual(WITHOUT);
      expect(sits(notice('2026-11-13T14:00:00.000Z', { filed: '2026-11-13' }))).toEqual(WITHOUT);
      expect(sits(notice(MORNING, { form: '8-K/A' }))).toEqual(WITHOUT);
      expect(sits(notice(MORNING), notice('2026-07-23T10:30:00.000Z', { accession: '0000000001-26-000005', filed: '2026-07-23' }))).toEqual({ placed: true, session: '2026-10-22' });
    });

    it('is left out when the notice has no time, no zone, or one that does not fit its day', () => {
      for (const at of [null, '2026-10-22T10:30:38', '2026-10-21T15:00:00.000Z']) expect(sits(notice(at))).toEqual(WITHOUT);
    });

    /** Quarter end, notice (day, SEC's time), report day, and the session: from the 30 filings checked on 31 Dec 2026. */
    it.each([
      ['NVDA', '2026-10-25', '2026-11-17', '2026-11-17T21:20:51.000Z', '2026-12-09', '2026-11-18'],
      ['JPM', '2026-09-30', '2026-10-13', '2026-10-13T10:30:38.000Z', '2026-11-03', '2026-10-13'],
      ['WMT', '2026-10-31', '2026-11-19', '2026-11-19T11:58:52.000Z', '2026-11-30', '2026-11-19'],
      ['COST', '2026-11-22', '2026-12-10', '2026-12-10T21:20:01.000Z', '2026-12-16', '2026-12-11'],
    ])('%s: the quarter to %s is marked where its notice of %s puts it', (symbol, periodEnd, filed, acceptedAt, reported, session) => {
      const own: KeptQuarters = { cik: 1, newestEnd: periodEnd, quarters: [quarter(`2025${periodEnd.slice(4)}`, EARLIER), quarter(periodEnd, figure(412_000_000, reported))] };
      const item = resultsItem(own, [{ ...report, filed: reported, period: periodEnd }, notice(acceptedAt, { filed })], new Date('2026-12-31T00:00:00Z'))!;
      expect(whereADotSits(item.dated!, { dates: ['2026-10-13', '2026-10-14', '2026-11-18', '2026-11-19', '2026-12-01', '2026-12-10', '2026-12-11', '2026-12-17'] }, symbol)).toEqual({ placed: true, session });
    });
  });

  it('has no dot without a time: a filing day is not placed by guess', () => {
    const item = resultsItem(kept(LATEST), [], NOW)!;
    expect(whereADotSits(item.dated!, { dates: ['2026-11-11', '2026-11-12', '2026-11-13'] }, 'NWR')).toEqual({ placed: false, why: 'no-time' });
  });
});

describe('the results of earlier quarters', () => {
  const from = (periodEnd: string, value: number, filed: string, n: number) => quarter(periodEnd, figure(value, filed, { accession: `0000000001-26-00000${n}` }));
  const quarters = [
    from('2024-12-31', 100_000_000, '2025-02-12', 1), from('2025-06-30', 200_000_000, '2025-08-12', 2), from('2025-09-30', 338_000_000, '2025-11-13', 3),
    from('2025-12-31', 150_000_000, '2026-02-12', 4), from('2026-06-30', 180_000_000, '2026-08-12', 5), from('2026-09-30', 412_000_000, '2026-11-12', 6),
  ];

  it('sets each beside its own year before, newest first, without the newest, and names a year that is not the filing\u2019s', () => {
    const rows = olderResults({ cik: 1, newestEnd: '2026-09-30', quarters }, []);
    expect(rows.map((row) => [row.title, row.meta, row.value])).toEqual([
      ['Sales down 10% on a year earlier', 'Results to 30 Jun · filed 12 Aug', 'US$180m'],
      ['Sales up 50% on a year earlier', 'Results to 31 Dec 2025 · filed 12 Feb', 'US$150m'],
    ]);
  });

  it('leaves out a quarter only seen beside a later one, and has none when nothing is kept', () => {
    const seenLater = quarters.map((one) => (one.periodEnd === '2025-12-31' ? { ...one, fiscalYear: null, fiscalQuarter: null } : one));
    expect(olderResults({ cik: 1, newestEnd: '2026-09-30', quarters: seenLater }, []).map((row) => row.day)).toEqual(['2026-08-12']);
    expect(olderResults(null, [])).toEqual([]);
  });
});
