// @vitest-environment jsdom
/** Every amount on Government contracts says what kind it is, and a contract over years is not read as one year of sales. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { amountSays, amountWithCode, endWords, totalOf, usd } from '@/components/gov/award-figures';
import { GovAwardsView } from '@/components/gov/GovAwardsView';
import { subsignalWords } from '@/lib/emerging-winner/words';
import type { GovAward } from '@/lib/gov-awards';
import { normaliseAward } from '@/lib/ingestion/usaspending';

vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: () => Promise.resolve(null) }));
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '');
});

const award = (extra: Partial<GovAward> = {}): GovAward => ({
  id: 'usa-1', region: 'US', kind: 'contract', agency: 'Department of Defense', recipient: 'AMSC INC', tickers: ['AMSC'], theme: 'power-grid',
  amount: '$5M', amountUsd: 5_000_000, date: '2025-09-24', summary: 'Power works. More of it.', why: '',
  source: { name: 'USAspending', domain: 'usaspending.gov', url: 'https://www.usaspending.gov/award/1' }, ...extra,
});
const show = (one: GovAward) => {
  const { container } = render(<GovAwardsView awards={[one]} readStatus="complete" sales={{ AMSC: { usd: 223_000_000, yearTo: '2026-03-31' } }} />);
  return { container, open: () => fireEvent.click(container.querySelector('[data-award]')!) };
};

it('says it for the list, for each company and on an opened contract', () => {
  const { open } = show(award());
  expect(screen.getByRole('region', { name: 'Every contract' }).textContent).toContain('Reported award amount for each: money committed so far');
  expect(screen.getByRole('region', { name: 'Who is winning them' }).textContent).toContain('Each total adds up reported award amounts.');
  expect(screen.getByRole('region', { name: 'Who is winning them' }).textContent).toContain('It covers only the contracts listed here, over their whole life.');
  expect(screen.getByRole('region', { name: 'Who is winning them' }).textContent).toContain('A contract won by a subsidiary under another name is not counted.');
  open();
  expect(screen.getByRole('group', { name: 'Power works' }).textContent).toContain('Reported award amount: money committed so far');
  expect(screen.getByRole('region', { name: "AMSC's contracts" }).textContent).toContain('US$5.0M in reported award amounts');
});

it('sets a contract against a year of sales only when its work is not longer than a year', () => {
  const year = show(award({ endDate: '2026-09-24' }));
  year.open();
  expect(year.container.textContent).toContain('Against a year of its sales');
  expect(year.container.textContent).toContain('An award can cover several years, so this is not the share of sales it brings in a year.');
  cleanup();
  // The page opens a contract named in the browser's history, so the first page's entry would open this one already.
  window.history.replaceState(null, '');
  const longer = show(award({ endDate: '2030-09-23' }));
  longer.open();
  expect(longer.container.textContent).not.toContain('Against a year of its sales');
  expect(longer.container.textContent).toContain('Its work lasts more than a year, so it is not set against one year of sales.');
  expect(screen.getByText('Work due to end').nextElementSibling!.textContent).toBe('23 Sep 2030');
});

it('gives no type to an amount that was not reported, and no end the record does not give', () => {
  const { open } = show(award({ amountUsd: null }));
  open();
  expect(screen.getByText('Not reported').parentElement!.parentElement!.textContent).not.toContain('Reported award amount');
  expect(screen.queryByText('Work due to end')).toBeNull();
});

it('reads the end day from the record, and drops one that is missing, unreadable or before the start', () => {
  const read = (end: string | null | undefined) =>
    normaliseAward({ 'Award ID': 'X1', 'Start Date': '2025-09-14', 'End Date': end }, { symbol: 'LUNR', recipient: 'Intuitive Machines', theme: 'space-economy' });
  expect(read('2028-09-13').endDate).toBe('2028-09-13');
  for (const none of [null, undefined, '', 'soon']) expect(read(none)).not.toHaveProperty('endDate');
  expect(endWords(read('2024-01-01'))).toBeNull();
});

it('says what the amount means for US awards only', () => {
  expect(amountSays([{ region: 'US' }], ' for each')).toBe('Reported award amount for each: money committed so far');
  expect(amountSays([{ region: 'US' }, { region: 'AU' }], ' for each')).toBe('Reported award amount for each');
  expect(amountSays([])).toBe('Reported award amount');
});

it("names the model's own total with its period, so the two are not read as one", () => {
  expect(subsignalWords('contract_value_usd')).toBe('Net obligations over 2 years (USD)');
});

it('keeps a tiny reported obligation distinct from an unreported value on cards and totals', () => {
  const tiny = award({ amountUsd: 0.01 });
  const unknown = award({ id: 'usa-2', amountUsd: null, source: { ...tiny.source, url: 'https://www.usaspending.gov/award/2' } });
  const zero = award({ id: 'usa-3', amountUsd: 0, source: { ...tiny.source, url: 'https://www.usaspending.gov/award/3' } });
  expect(amountWithCode(tiny)).toBe('Under US$1');
  expect(amountWithCode(unknown)).toBe('Not reported');
  expect(amountWithCode(zero)).toBe('US$0');
  expect(totalOf([unknown])).toBeNull();
  expect(totalOf([zero])).toBe(0);
  expect(totalOf([tiny, unknown])).toBe(0.01);
  expect(usd(totalOf([tiny, unknown])!)).toBe('Under US$1');
  // One record with conflicting amounts stays unknown, even if two local IDs were assigned.
  expect(totalOf([tiny, { ...unknown, source: tiny.source }])).toBeNull();
});
