// @vitest-environment jsdom
/** A stock against its industry (mockups/stock-against-industry-v3.html): the card, its states, and the page one tap down. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IndustryView } from '@/lib/market/against-industry';
import { fewWords, leftOutWords, placeAmong, stackOf } from '../against-industry';
import { AgainstIndustryCard } from '../AgainstIndustry';
import { AgainstIndustryView } from '../AgainstIndustryView';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
afterEach(cleanup);

const others = Object.entries({ MU: 31, MRVL: 26, NVDA: 12, SWKS: 10, AVGO: 9, ADI: 7, GFS: 5, TXN: 3, NXPI: 0, MCHP: -4, INTC: -8, ON: -11 }).map(([symbol, tenths]) => ({ symbol, tenths }));
const close: IndustryView = { span: 'close', from: '2026-12-29', to: '2026-12-30', mine: 24, others, leftOut: [], middle: 6, ahead: 18, chart: null };
const months: IndustryView = {
  ...close, span: '3M', from: '2026-09-30', mine: 142, middle: 42, ahead: 100, leftOut: [{ symbol: 'ARM', day: '2026-12-30' }, { symbol: 'WOLF', day: null }],
  chart: { days: ['2026-09-30', '2026-11-13', '2026-12-30'], mine: [0, 6, 14.2], middle: [0, 2, 4.2] },
};
const card = () => screen.getByRole('region', { name: 'Against its industry' });

describe('the card', () => {
  it('leads with the points ahead, and says both figures behind them', () => {
    render(<AgainstIndustryCard symbol="AMD" answer={{ state: 'ready', industry: 'Semiconductors', latest: true, views: [close, months] }} />);
    expect(within(card()).getByText('Last close')).toBeTruthy();
    expect(within(card()).getByText('1.8 points ahead')).toBeTruthy();
    expect(within(card()).getByText('AMD +2.4%, middle of 12 others +0.6%')).toBeTruthy();
    expect(within(card()).getByText('3 fell, 1 level, 8 rose')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'AMD +2.4%. The middle of 12 others +0.6%.' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Compare with all 12/ }).getAttribute('href')).toBe('/tickers/AMD/industry');
  });

  it('draws every company once, and rings the stock alone', () => {
    const { container } = render(<AgainstIndustryCard symbol="AMD" answer={{ state: 'ready', industry: 'Semiconductors', latest: true, views: [close] }} />);
    expect(container.querySelectorAll('[data-company]')).toHaveLength(13);
    expect([...container.querySelectorAll('[data-ringed]')].map((one) => one.getAttribute('data-company'))).toEqual(['AMD']);
    expect(container.querySelector('[data-company="AMD"]')!.closest('[data-column]')!.getAttribute('data-column')).toBe('4');
  });

  it('lines a wide end figure up with the edge of the picture, clear of the one beside it on a small phone', () => {
    render(<AgainstIndustryCard symbol="AMD" answer={{ state: 'ready', industry: 'Semiconductors', latest: true, views: [{ ...close, mine: 240, ahead: 234, others: [...others, { symbol: 'LOW', tenths: -90 }] }] }} />);
    expect(screen.getByText('-1% or less').style.left).toMatch(/^0(px)?$/);
    expect(screen.getByText('+3% or more').style.right).toMatch(/^0(px)?$/);
    expect(parseFloat(screen.getByText('+1%').style.left)).toBe(50);
  });

  it('names the day when it is not the last close, and says behind', () => {
    render(<AgainstIndustryCard symbol="ON" answer={{ state: 'ready', industry: 'Semiconductors', latest: false, views: [{ ...close, to: '2026-12-29', mine: -11, middle: 8, ahead: -19 }] }} />);
    expect(within(card()).getByText('Close on Tue 29 Dec')).toBeTruthy();
    expect(within(card()).getByText('1.9 points behind')).toBeTruthy();
  });

  it.each([
    [{ state: 'few', industry: 'Computers', others: 3 } as const, 'Only 3 others to compare. Lyra needs five.'],
    [{ state: 'asx' } as const, 'US companies only for now. SEC does not name an industry for ASX companies.'],
  ])('says in words why there is no comparison: %j', (answer, words) => {
    render(<AgainstIndustryCard symbol="DELL" answer={answer} />);
    expect(card().textContent).toContain(words);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says a read that failed did not load, and offers Try again', () => {
    render(<AgainstIndustryCard symbol="AMD" answer={{ state: 'failed' }} />);
    expect(screen.getByRole('alert').textContent).toContain('The comparison did not load.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('its own page', () => {
  it('opens on three months, with the stock and the middle as lines and every company as a bar in order', () => {
    render(<AgainstIndustryView symbol="AMD" views={[close, months]} latest />);
    expect(screen.getByRole('radio', { name: '3M' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('10.0 points ahead')).toBeTruthy();
    expect(screen.getByText('AMD +14.2%, middle +4.2%')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'AMD +14.2%, the middle of its industry +4.2%, since 30 Sep' })).toBeTruthy();
    const bars = within(screen.getByRole('list', { name: 'Each one, since 30 Sep' })).getAllByRole('listitem');
    expect(bars).toHaveLength(14);
    expect(bars.slice(0, 3).map((bar) => bar.textContent)).toEqual(['AMD+14.2%', 'Middle+4.2%', 'MU+3.1%']);
    expect(bars[0]!.hasAttribute('data-picked')).toBe(true);
    expect(bars[1]!.querySelector('[data-bar]')!.getAttribute('data-bar')).toBe('plain');
  });

  it('names who is counted, and each one left out with why', () => {
    render(<AgainstIndustryView symbol="AMD" views={[close, months]} latest />);
    const who = within(screen.getByRole('region', { name: 'Who is counted' }));
    expect(who.getByText('12 of 14 others')).toBeTruthy();
    expect(who.getByText('Left out: no close for 30 Dec')).toBeTruthy();
    expect(who.getByText('Left out: its prices did not load')).toBeTruthy();
    expect(screen.getByText('Yahoo Finance, closes to Wed 30 Dec · Industry named by SEC · Past moves, not a forecast')).toBeTruthy();
  });

  it('shows the stacked companies for the last close, and opens Compare with the stock in it', () => {
    const { container } = render(<AgainstIndustryView symbol="AMD" views={[close, months]} latest />);
    fireEvent.click(screen.getByRole('radio', { name: 'Last close' }));
    expect(container.querySelector('[data-industry-stack]')).toBeTruthy();
    expect(screen.getByText('1.8 points ahead')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Compare side by side/ }).getAttribute('href')).toBe('/comparison?name=AMD');
  });

  it('shows the longest a new listing has, and draws nothing for a period too few of the others have', () => {
    const { unmount } = render(<AgainstIndustryView symbol="NEW" views={[close]} latest />);
    expect(screen.getByText('1.8 points ahead')).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    unmount();
    render(<AgainstIndustryView symbol="AMD" views={[close, { ...months, others: others.slice(0, 4), middle: null, ahead: null, chart: null }]} latest />);
    expect(screen.getByText('Only 4 others to compare.')).toBeTruthy();
    expect(screen.queryByText(/points/)).toBeNull();
  });
});

describe('the columns', () => {
  it('are a point each with the middle in the third, and say when one holds everything past the end', () => {
    const drawn = stackOf('AMD', 24, 6, others);
    expect(drawn.joins).toEqual(['-1%', '0%', '+1%', '+2%', '+3%']);
    expect(drawn.columns.map(({ symbols }) => symbols.length)).toEqual([1, 2, 5, 2, 2, 1]);
    expect(drawn.middleAt).toBeCloseTo(43.33, 1);
    const far = stackOf('AMD', 240, 6, [...others, { symbol: 'LOW', tenths: -90 }]);
    expect([far.joins[0], far.joins[4]]).toEqual(['-1% or less', '+3% or more']);
    expect(far.columns[5]!.symbols).toEqual(['MU', 'AMD']);
  });

  it('draw nine and a count past ten in one, and never drop the stock', () => {
    const many = Array.from({ length: 13 }, (_, at) => ({ symbol: `N${String(at).padStart(2, '0')}`, tenths: 1 }));
    const { columns } = stackOf('ZZZ', 2, 1, many);
    expect(columns[2]!.symbols).toHaveLength(9);
    expect(columns[2]!.symbols).toContain('ZZZ');
    expect(columns[2]!.more).toBe(5);
  });
});

describe('the words', () => {
  it.each([
    [142, 'AMD moved up more than all 12 of them.'],
    [24, 'AMD moved up more than 10 of them.'],
    [-5, 'AMD fell less than 2 of them.'],
    [-20, 'None of them fell further than AMD.'],
    [0, 'AMD did not move, and 3 of them fell.'],
  ])('place a move of %i tenths among the others', (mine, words) => expect(placeAmong('AMD', mine, others)).toBe(words));

  it('count one and none as words, and give a day in another year its year', () => {
    expect([fewWords(1), fewWords(0)]).toEqual(['Only 1 other to compare.', 'No others to compare.']);
    expect(leftOutWords({ symbol: 'ARM', day: '2025-12-30' }, '2026-12-30')).toBe('Left out: no close for 30 Dec 2025');
  });
});
