// @vitest-environment jsdom
/** Splits and dividends on the chart (company-page-dots-v3.html, frames 1, 3, 4, 8 and 9). The company is made up. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CorporateActions } from '@/lib/market/corporate-actions';
import { isTradingDayOn } from '@/lib/market-calendar';
import { doingViews, type Closes } from '../how-it-is-doing';
import { HowItIsDoingCard } from '../HowItIsDoingCard';
import { shareMarks, type DividendStory, type SplitStory } from '../share-marks';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const dates: string[] = [];
for (let at = Date.parse('2025-06-02T00:00:00Z'); at <= Date.parse('2026-12-30T00:00:00Z'); at += 86_400_000) {
  const day = new Date(at).toISOString().slice(0, 10);
  if (isTradingDayOn(day, 'US')) dates.push(day);
}
const OWN: Closes = { dates, closes: dates.map((_, place) => 100 + place), lastDayFinished: true };
const VIEWS = doingViews('NWR', OWN, '', null);
const closeOn = (day: string) => 100 + dates.indexOf(day);
const pay = (exDate: string, amount = 0.65) => ({ exDate, amount });
const split = (date: string, label: string) => ({ date, label, factor: Number(label.split('-for-')[0]) / Number(label.split('-for-')[1]) });
const read = (over: Partial<CorporateActions>): CorporateActions => ({ currency: 'USD', dividends: [], splits: [], readAt: '2026-12-30T22:00:00Z', ...over });
const FOUR = [pay('2026-03-20', 0.575), pay('2026-06-22', 0.575), pay('2026-09-21'), pay('2026-12-21')];
const marksOf = (actions: CorporateActions | null, own = OWN) => shareMarks(actions, own, 'USD', 'NWR', VIEWS, []);
const year = (marks: ReturnType<typeof marksOf>) => marks.line[marks.line.length - 1]!;

describe('where they sit and what they say', () => {
  it('four dividends and a split over a year, each on its own day with a spoken name', () => {
    const { dividends, splits } = year(marksOf(read({ dividends: FOUR, splits: [split('2026-08-06', '4-for-1')] })));
    expect(dividends.map(({ says }) => says)).toEqual(['Dividend, US$0.575, 20 March', 'Dividend, US$0.575, 22 June', 'Dividend, US$0.65, 21 September', 'Dividend, US$0.65, 21 December']);
    expect(splits).toMatchObject([{ words: '4-for-1 split', says: '4-for-1 split, 6 August' }]);
    expect(splits[0]!.left).toBeGreaterThan(55);
    expect(splits[0]!.left).toBeLessThan(63);
  });

  it('monthly dividends too close to press apart share a mark, and it says how many', () => {
    const monthly = Array.from({ length: 12 }, (_, month) => pay(dates.find((day) => day >= `2026-${String(month + 1).padStart(2, '0')}-14`)!, 0.26));
    const { dividends } = year(marksOf(read({ dividends: monthly })));
    expect(dividends.flatMap(({ ids }) => ids)).toHaveLength(12);
    dividends.slice(1).forEach(({ left }, at) => expect(((left - dividends[at]!.left) / 100) * 206).toBeGreaterThanOrEqual(44));
    expect(dividends[dividends.length - 1]!.says).toMatch(/^\d dividends, newest US\$0\.26, 14 December$/);
  });

  it('leaves out one older than a year, one still ahead, and one on a day with no close', () => {
    const gone: Closes = { ...OWN, dates: dates.filter((day) => day !== '2026-06-22'), closes: OWN.closes.slice(1) };
    const marks = marksOf(read({ dividends: [pay('2025-09-22'), ...FOUR, pay('2027-03-22')] }), gone);
    expect(year(marks).dividends).toHaveLength(3);
    // It was still paid, so the year's sum holds it.
    expect((Object.values(marks.stories)[0] as DividendStory).total).toBe('4, adding to US$2.45 a share');
  });

  it('two splits whose tags would lie on each other share one, however far apart their days are', () => {
    const { splits } = year(marksOf(read({ splits: [split('2026-01-20', '2-for-1'), split('2026-12-10', '4-for-1')] })));
    expect(splits).toHaveLength(1);
    expect(splits[0]).toMatchObject({ words: '2 splits', says: '2 splits, newest 4-for-1 split, 10 December' });
    // Each day keeps its own line on the chart.
    expect(splits[0]!.lefts).toHaveLength(2);
  });

  it('gives the day the dividends were read when that is before the last close, and never calls them complete', () => {
    expect(marksOf(read({ splitsKnown: false, readAt: '2026-12-21T22:00:00Z' })).unread).toEqual(['Splits did not load.', 'The dividends were last read on Mon 21 Dec, so a newer one can be missing.', 'The prices are complete.']);
  });

  it("says a dividend is in today's shares only when it was read after the split", () => {
    const foot = (over: Partial<CorporateActions>) => (marksOf(read({ dividends: FOUR.slice(0, 1), splits: [split('2026-08-06', '4-for-1')], ...over })).stories['dividend-0'] as DividendStory).foot.join(' ');
    const today = "The amount is in today's shares, after the later split.";
    expect(foot({ source: 'live' })).toContain(today);
    expect(foot({ source: 'stored', readAt: '2026-08-07T22:30:00Z' })).toContain(today);
    expect(foot({ source: 'stored', readAt: '2026-08-06T22:30:00Z' })).toContain('The amounts may be for a share from before the 4-for-1 split on Thu 6 Aug.');
    expect(foot({ source: 'stored', readAt: '2026-08-05T22:30:00Z' })).toContain('The amounts are for a share from before the 4-for-1 split on Thu 6 Aug.');
    // An earlier split is in them already, and the later one is not.
    const two = foot({ source: 'stored', readAt: '2026-12-09T22:30:00Z', splits: [split('2026-08-06', '4-for-1'), split('2026-12-10', '2-for-1')] });
    expect(two).toContain('from before the 2-for-1 split on Thu 10 Dec.');
    expect(two).not.toContain('today');
  });

  it('none is said only when both were read', () => {
    expect(marksOf(read({}))).toMatchObject({ none: 'No dividends or splits in the past year', unread: [] });
    expect(marksOf(read({ splitsKnown: false }))).toMatchObject({ none: null, unread: ['Splits did not load.', 'The dividends and prices are complete.'] });
    expect(marksOf(null)).toMatchObject({ none: null, unread: ['Splits and dividends did not load.', 'The prices are complete.'], stories: {} });
  });
});

describe('what a split says', () => {
  const story = (...splits: CorporateActions['splits']) => marksOf(read({ splits })).stories['split-0'] as SplitStory;

  it('works back the close the day before from the one on the chart', () => {
    const made = story(split('2026-08-06', '4-for-1'));
    const on = closeOn('2026-08-05');
    expect(made.rows.map(({ second, value }) => [second, value])).toEqual([['As it traded then', `US$${(on * 4).toLocaleString('en-US', { minimumFractionDigits: 2 })}`], ['Divided by 4', `US$${on.toFixed(2)}`]]);
    expect([made.before, made.after]).toEqual([{ words: '1 share', squares: 1 }, { words: 'became 4', squares: 4 }]);
    expect(made.when).toBe('Took effect Thu 6 Aug');
  });

  it('a share count that fell reads the other way', () => {
    const made = story(split('2026-08-06', '1-for-10'));
    expect(made.rows[1]!.second).toBe('Multiplied by 10');
    expect(made.before.words).toBe('10 shares');
    expect(made.foot).toEqual(['The same total value, in fewer pieces.', 'That is why the line has no jump here.']);
  });

  it('takes a later split back out too, and gives no figure for one the closes may not hold', () => {
    const made = story(split('2026-03-06', '2-for-1'), split('2026-08-06', '4-for-1'));
    expect(made.rows.map(({ second, value }) => [second, value])).toEqual([['As it traded then', `US$${(closeOn('2026-03-05') * 8).toLocaleString('en-US', { minimumFractionDigits: 2 })}`], ['Adjusted for this split and later ones', `US$${closeOn('2026-03-05').toFixed(2)}`]]);
    expect(story(split('2026-08-06', '4-for-1'), split('2026-12-31', '2-for-1')).rows).toEqual([]);
  });

  it('an uneven one is not said to be the same value in more pieces', () => {
    const made = story(split('2026-08-06', '1281-for-1000'));
    expect(made.after).toEqual({ words: 'became 1,281', squares: 0 });
    expect(made.foot.join(' ')).not.toContain('same total value');
  });
});

describe('on the card', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(cleanup);
  const draw = (actions: CorporateActions | null) => render(<HowItIsDoingCard symbol="NWR" indexName="S&P 500" views={VIEWS} marks={marksOf(actions)} />);

  it('brings an opened panel into view and says it opened, and leaves the page alone when it shuts', () => {
    const put: Array<[Element, unknown]> = [];
    Element.prototype.scrollIntoView = function (this: Element, how) { put.push([this, how]); };
    try {
      const { container } = draw(read({ dividends: FOUR, splits: [] }));
      const said = container.querySelector('[data-opened]')!;
      expect([put.length, said.getAttribute('role'), said.textContent]).toEqual([0, 'status', '']);
      const mark = screen.getByRole('button', { name: 'Dividend, US$0.65, 21 December' });
      fireEvent.click(mark);
      const card = screen.getByTestId('mark-card');
      expect(put).toEqual([[card.parentElement, { block: 'nearest' }]]);
      expect(said.textContent).toBe(`Opened under the chart: ${card.querySelector('h3')!.textContent}`);
      fireEvent.click(mark);
      expect([put.length, said.textContent]).toEqual([1, '']);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('one panel at a time: a dividend, then the split in its place, then neither', () => {
    draw(read({ dividends: FOUR, splits: [split('2026-08-06', '4-for-1')] }));
    fireEvent.click(screen.getByRole('button', { name: 'Dividend, US$0.65, 21 December' }));
    const paid = screen.getByRole('region', { name: 'Dividend, US$0.65 a share' });
    expect(within(paid).getByText('Shares held before this day get it.')).toBeTruthy();
    expect(paid.querySelector('[data-marked]')!.textContent).toContain('Mon 21 DecEx-dividend day');
    expect(paid.textContent).toContain('4, adding to US$2.45 a share');
    expect(paid.textContent).toContain('Lyra does not have the pay day.');
    const tag = screen.getByRole('button', { name: '4-for-1 split, 6 August' });
    fireEvent.click(tag);
    expect(screen.getAllByTestId('mark-card')).toHaveLength(1);
    expect(screen.getByRole('region', { name: '4-for-1 split' }).querySelectorAll('[data-square]')).toHaveLength(5);
    fireEvent.click(tag);
    expect(screen.queryByTestId('mark-card')).toBeNull();
  });

  it('says there were none, or what did not load, with the chart still drawn', () => {
    draw(read({}));
    expect(screen.getByText('No dividends or splits in the past year')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Dividends' })).toBeNull();
    cleanup();
    draw(null);
    expect(screen.getByRole('status').textContent).toContain('The prices are complete.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('img', { name: /NWR/ })).toBeTruthy();
  });

  it('never says why a price moved', () => {
    expect(JSON.stringify(marksOf(read({ dividends: FOUR, splits: [split('2026-08-06', '4-for-1')] })))).not.toMatch(/because|due to|fell by|sent the/i);
  });
});
