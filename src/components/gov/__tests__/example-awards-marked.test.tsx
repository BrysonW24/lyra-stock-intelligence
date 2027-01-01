// @vitest-environment jsdom
/** Audit V4-059: the awards page shows only live USAspending rows; with none, an honest empty state, never made-up examples. */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isLiveAward } from '@/components/gov/award-figures';
import { GovAwardsView } from '@/components/gov/GovAwardsView';
import { listAwards, type GovAward } from '@/lib/gov-awards';
import { resolveGovAwards, usaspendingWatchlist, type FetchImpl } from '@/lib/ingestion/usaspending';

vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: () => Promise.resolve(null) }));

afterEach(cleanup);

const sample = listAwards();
const sampleTickers = [...new Set(sample.flatMap((a) => a.tickers))];

describe('awards page shows no made-up rows', () => {
  it('knows a live row by its usa- id', () => {
    expect(isLiveAward({ id: 'usa-qbts-abc' })).toBe(true);
    expect(isLiveAward({ id: 'au-arena-grid' })).toBe(false);
  });

  it('with only sample awards, shows the empty state and no sample row', () => {
    const { container, getByTestId } = render(<GovAwardsView awards={sample} source="sample" fetchedAt="2026-12-10T00:00:00Z" liveAwardCount={0} />);
    const empty = getByTestId('awards-empty');
    expect(empty.textContent).toContain('USAspending.gov');
    expect(empty.textContent).toContain('AusTender');
    expect(empty.textContent).toContain('Last attempted');
    expect(empty.textContent).not.toContain('No matching contracts for the small companies Lyra tracks.');
    for (const a of sample) expect(container.textContent).not.toContain(a.summary);
    expect(container.querySelectorAll('a[href*="/tickers/"]')).toHaveLength(0);
    expect(sampleTickers.length).toBeGreaterThan(0);
  });

  it('with nothing passed, shows the empty state rather than falling back to examples', () => {
    const { getByTestId, container } = render(<GovAwardsView />);
    expect(getByTestId('awards-empty')).toBeTruthy();
    for (const a of sample) expect(container.textContent).not.toContain(a.summary);
  });

  it('shows a live row and drops the sample rows beside it', () => {
    const base = sample.find((a) => a.region === 'US')!;
    const live: GovAward = { ...base, id: 'usa-qbts-1', summary: 'Live award row', amount: '$314K' };
    const { container, queryByTestId } = render(<GovAwardsView awards={[...sample, live]} source="mixed" fetchedAt="2026-12-10T00:00:00Z" liveAwardCount={1} />);
    expect(container.textContent).toContain('$314K');
    expect(container.textContent).toContain('Live award row');
    expect(queryByTestId('awards-empty')).toBeNull();
    for (const a of sample) expect(container.textContent).not.toContain(a.summary);
  });
});

describe('awards provider outcomes', () => {
  const now = new Date('2026-12-11T00:00:00Z');
  const noSleep = async () => {};
  const show = async (fetchImpl: FetchImpl) => {
    const result = await resolveGovAwards({ fetchImpl, retrySleep: noSleep, now });
    const view = render(<GovAwardsView {...result} />);
    return { result, view };
  };

  it('distinguishes uncommitted records from a search with no matches', () => {
    const props = { awards: [], emptyCounts: { SYN: 1, ALT: 2, NONE: 0 } };
    const view = render(<GovAwardsView {...props} readStatus="complete" />);
    const notice = () => view.getByTestId('awards-empty').textContent;
    expect(notice()).toContain('SYN: 1 contract has no positive committed amount on record.');
    expect(notice()).toContain('ALT: 2 contracts have no positive committed amount on record.');
    expect(notice()).not.toMatch(/No matching contracts|NONE:/);
    view.rerender(<GovAwardsView {...props} readStatus="partial" recipientsSucceeded={2} recipientsQueried={3} />);
    expect(notice()).toContain('2 of 3 company searches succeeded');
    expect(notice()).not.toContain('no matches');
    view.rerender(<GovAwardsView {...props} readStatus="partial" stillReading />);
    expect(notice()).not.toContain('None of those');
    view.rerender(<GovAwardsView {...props} readStatus="failed" />);
    expect(notice()).not.toContain('nothing committed');
  });

  it('calls a successful empty read a zero-match check', async () => {
    const { result, view } = await show(async () => ({ ok: true, status: 200, json: async () => ({ results: [] }) }));
    expect(result.readStatus).toBe('complete');
    expect(result.recipientsSucceeded).toBe(result.recipientsQueried);
    expect(view.getByTestId('awards-empty').textContent).toContain('No matching contracts for the small companies Lyra tracks.');
  });

  it('calls complete provider failure a failed attempt, never a zero-match check', async () => {
    const { result, view } = await show(async () => ({ ok: false, status: 503, json: async () => ({ results: [] }) }));
    expect(result.readStatus).toBe('failed');
    expect(result.recipientsSucceeded).toBe(0);
    expect(view.getByTestId('awards-empty').textContent).toContain('This page did not load.');
    expect(view.getByTestId('awards-empty').textContent).toContain('USAspending could not be read');
    expect(view.getByTestId('awards-empty').textContent).not.toContain('No matching contracts for the small companies Lyra tracks.');
  });

  it('keeps successful awards and discloses failed company searches in a partial read', async () => {
    const recipient = usaspendingWatchlist()[0];
    const fetchImpl: FetchImpl = async (_url, init) => {
      const [name] = JSON.parse(String(init.body)).filters.recipient_search_text as string[];
      if (name !== recipient.recipient) return { ok: false, status: 503, json: async () => ({ results: [] }) };
      return { ok: true, status: 200, json: async () => ({ results: [{
        'Award ID': 'TEST-1', 'Recipient Name': name, 'Awarding Agency': 'NASA',
        'Award Amount': 123_000, 'Start Date': '2026-12-01', 'Description': 'Real returned row',
      }] }) };
    };
    const { result, view } = await show(fetchImpl);
    expect(result.readStatus).toBe('partial');
    expect(result.recipientsSucceeded).toBe(1);
    const missing = usaspendingWatchlist().slice(1).map(({ symbol }) => symbol);
    expect(result.missingRecipients).toEqual(missing);
    expect(view.getByText(missing.join(', '))).toBeTruthy();
    expect(view.container.textContent).toContain('without a separate ceiling or obligation breakdown');
    expect(result.awards).toHaveLength(1);
    expect(view.queryByTestId('awards-empty')).toBeNull();
    expect(view.container.textContent).toContain('Real returned row');
    expect(view.container.textContent).toContain(`1 of ${result.recipientsQueried} company searches succeeded`);
    expect(view.container.textContent).toContain('some awards may be missing');
  });
});

it('explains empty, excluded, incomplete and unpriced results without calling an unpriced match absent', async () => {
  const targets = usaspendingWatchlist();
  const fetchImpl: FetchImpl = async (_url, init) => {
    const name = JSON.parse(String(init.body)).filters.recipient_search_text[0];
    const i = targets.findIndex((entry) => entry.recipient === name);
    const results = i === 0 ? [{ 'Recipient Name': 'Another recipient', 'Award Amount': 50 }]
      : i === 1 ? [{ 'Recipient Name': name, 'Award Amount': null }] : [];
    return { ok: true, status: 200, json: async () => ({ results, page_metadata: { hasNext: false } }) };
  };
  const read = await resolveGovAwards({ fetchImpl });
  const searched = targets.map(({ symbol, recipient }) => ({ symbol, name: recipient }));
  const { container, rerender } = render(<GovAwardsView {...read} searched={searched} />);
  const line = (i: number) => [...container.querySelectorAll('details li')].find((li) => li.textContent?.startsWith(targets[i]!.symbol + ' · '))?.textContent;
  expect(line(0)).toContain('1 other recipient record excluded');
  expect(line(1)).toContain('1 match without an amount');
  expect(line(2)).toContain('No records returned');
  expect(container.textContent).not.toContain('No matching contracts for the small companies');
  rerender(<GovAwardsView {...read} searched={searched} readStatus="partial"
    missingRecipients={[targets[0]!.symbol]} truncatedRecipients={[targets[2]!.symbol]} />);
  expect(line(0)).toContain('No result available');
  expect(line(2)).toContain('Search incomplete');
  expect(line(2)).not.toContain('No records returned');
});
