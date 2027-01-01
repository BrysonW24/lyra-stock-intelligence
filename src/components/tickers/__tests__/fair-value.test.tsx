/** @vitest-environment jsdom */
/** The fair-value card and the page behind it, from the made-up company of stock-fair-value-marks-v3.html. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Line, NoEstimate, NoRange } from '@/lib/fair-value/estimate';
import type { FairValueView } from '@/lib/fair-value/stored';
import { EXAMPLE_LOSS, EXAMPLE_MANY, EXAMPLE_MIXED, EXAMPLE_STORED, EXAMPLE_VIEW } from '../fair-value-example';
import { countWords, growthWords, isShown, missingWords, sharePrice, sharesWords, workedOutWords, type ShownView } from '../fair-value-words';
import { FairValueCard, FairValueLoading, FairValueUnread } from '../FairValueCard';
import { scaleOf } from '../FairValueRanges';
import { FairValueWorkings } from '../FairValueWorkings';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
afterEach(cleanup);

const words = (node: Element) => node.textContent!.replace(/\s+/g, ' ').trim();
const card = (view: FairValueView) => render(<FairValueCard view={view} />).container;
const workings = (view: FairValueView) => render(<FairValueWorkings view={view} />).container;
const shown = (view: FairValueView): ShownView => {
  if (!isShown(view)) throw new Error('not an estimate');
  return view;
};
const none = (reason: NoRange): Line => ({ state: 'none', reason });
const all = (reason: NoRange) => ({ sales: none(reason), profit: none(reason), freeCash: none(reason) });
/** Too few similar companies for any range: two were found. */
const few = { similar: all('few_peers'), peers: { ...EXAMPLE_VIEW.value.peers, found: 2 } };

it('names the peer-only basis and keeps peer names intact', () => {
  card(EXAMPLE_STORED);
  expect(screen.getByText(/All available ranges come from similar companies/)).toBeTruthy();
  cleanup();
  workings(EXAMPLE_STORED);
  const company = screen.getByRole('rowheader', { name: 'Company A' });
  expect(company.textContent).toBe('Company A');
});
/** The example with some of its answer changed. */
const changed = (value: object, view: Partial<FairValueView> = {}): FairValueView => ({ ...EXAMPLE_VIEW, ...view, value: { ...EXAMPLE_VIEW.value, ...value } as FairValueView['value'] });
const without = (reason: NoEstimate, view: Partial<FairValueView> = {}): FairValueView => ({ ...EXAMPLE_LOSS, ...view, value: { ...EXAMPLE_LOSS.value, state: 'none', reason } as FairValueView['value'] });

describe('the count of ranges, in words', () => {
  it.each([
    [{ below: 0, inside: 6, above: 0 }, 'is inside all 6 ranges.'],
    [{ below: 3, inside: 3, above: 0 }, 'is below 3 ranges and inside 3.'],
    [{ below: 1, inside: 3, above: 2 }, 'is below 1 range, inside 3 and above 2.'],
    [{ below: 0, inside: 1, above: 5 }, 'is inside 1 range and above 5.'],
    [{ below: 0, inside: 0, above: 2 }, 'is above both ranges.'],
    [{ below: 1, inside: 0, above: 0 }, 'is below the one range.'],
  ])('%o', (count, said) => {
    expect(countWords(count, 'US$183')).toBe(`Today's price, US$183, ${said}`);
  });
});

describe('its figures', () => {
  it('are whole US dollars, and cents too for a share under US$20', () => {
    expect([sharePrice(183.4, 183.4), sharePrice(1204.6, 1204.6), sharePrice(9.5, 12), sharePrice(31, 12)]).toEqual(['US$183', 'US$1,205', 'US$9.50', 'US$31.00']);
  });

  it('say a count of shares and a yearly growth plainly', () => {
    expect([100e6, 24.3e9, 4.25e6, 900].map(sharesWords)).toEqual(['100m', '24.3bn', '4.3m', '900']);
    expect([0.15, -0.042, 0.001].map(growthWords)).toEqual(['Up 15% a year over three years', 'Down 4% a year over three years', 'Level over three years']);
  });

  it('carry their dates, and never call the price of an open session a close', () => {
    expect(workedOutWords(EXAMPLE_VIEW)).toBe('Worked out 24 Dec 2026 from the annual report filed 30 Oct 2026 and the close of 23 Dec.');
    expect(workedOutWords({ ...EXAMPLE_VIEW, closed: false })).toContain('and the price of 23 Dec.');
  });
});

describe('the scale', () => {
  const range = (low: number, high: number): Line => ({ state: 'range', low, high, place: 'inside' });
  it('starts at a round price under the lowest and ends at the highest', () => {
    const { marks, at } = scaleOf([range(120, 260), none('few_peers')], 183);
    expect(marks).toEqual([100, 200]);
    expect([at(100), at(180), at(260)]).toEqual([0, 0.5, 1]);
  });

  it('keeps two distinct end marks when nine-character labels exceed the track budget', () => {
    const { marks, at } = scaleOf([range(140.1, 140.3)], 140);
    expect(marks).toEqual([140, 140.3]);
    expect(marks.map(at)).toEqual([0, 1]);
  });

  it.each([[[41.2, 44.9], 40], [[0.8, 2.1], 1.2], [[410, 2380], 905], [[100, 100], 100], [[3.99, 4.01], 4]] as const)('holds every price between its ends: %j beside %d', ([low, high], price) => {
    const { marks, at } = scaleOf([range(low, high)], price);
    for (const value of [low, high, price, ...marks]) {
      expect(at(value)).toBeGreaterThan(-1e-6);
      expect(at(value)).toBeLessThan(1 + 1e-6);
    }
    expect(marks.length).toBeGreaterThan(0);
  });

  it.each([[[410, 2380], 905], [[1040, 2310], 1500], [[3100, 9800], 4000], [[4.1, 19.6], 12], [[0.8, 2.1], 1.2], [[14.2, 15.1], 14.6]] as const)('prints two prices or three along its foot, however long they are: %j beside %d', ([low, high], price) => {
    const { marks } = scaleOf([range(low, high)], price);
    expect([2, 3]).toContain(marks.length);
    expect([...marks].sort((a, b) => a - b)).toEqual(marks);
  });
});

describe('the card', () => {
  it('says where the latest close sits, then draws every range, its reasons, its dates and what it is not', () => {
    const page = card(EXAMPLE_VIEW);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Fair-value estimate');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Close on 23 Dec US$183 against: Its past five years on sales, US$160 to US$205; Its past five years on profit, US$150 to US$210; Its past five years on free cash, US$145 to US$200; ' +
      '8 similar companies on sales, US$140 to US$230; 8 similar companies on profit, US$155 to US$240; 8 similar companies on free cash, no range; Its cash flow, US$120 to US$260.',
    );
    expect(page.querySelectorAll('[data-range]')).toHaveLength(6);
    expect(page.querySelectorAll('[data-no-range]')).toHaveLength(1);
    const said = words(page);
    const order = ['Close on 23 Dec, US$183, is inside all 6 ranges.', '23 Dec US$183', 'Too few similar companies have cash left over.', 'Worked out 24 Dec 2026', 'An estimate, not advice.', 'A price below a range is not a reason to buy.', 'How this was worked out'];
    expect(order.map((line) => said.indexOf(line)).every((at, i, places) => at >= 0 && (i === 0 || at > places[i - 1]!))).toBe(true);
    expect(screen.getByRole('link', { name: 'How this was worked out' }).getAttribute('href')).toBe('/tickers/EXMPL/fair-value');
  });

  it('puts each bar and the line for today at their prices on one scale', () => {
    const page = card(EXAMPLE_VIEW);
    // US$100 to US$260: US$160 is 37.5% along, and US$205 is 28.1% further.
    expect(page.querySelector('[data-range]')!.getAttribute('style')).toBe('left: 37.5%; width: 28.1%;');
    expect(page.querySelector('[data-today]')!.getAttribute('style')).toBe('left: 51.9%;');
    expect([...page.querySelectorAll('[data-foot-price]')].map(words)).toEqual(['US$100', 'US$200']);
  });

  it('keeps No range on the side of today\'s line that has the room', () => {
    expect(card(EXAMPLE_VIEW).querySelector('[data-no-range]')!.className).toContain('left-0');
    cleanup();
    expect(card(EXAMPLE_MIXED).querySelector('[data-no-range]')!.className).toContain('right-0');
  });

  it('counts the ranges the price is below and inside', () => {
    expect(words(card(EXAMPLE_MIXED))).toContain('Close on 23 Dec, US$148, is below 3 ranges and inside 3.');
  });

  it('reserves Today for a same-day price and distinguishes an earlier open session from a close', () => {
    const current = card(changed({ priceDate: EXAMPLE_VIEW.today }));
    expect(words(current)).toContain("Today's price, US$183, is inside all 6 ranges.");
    expect(words(current.querySelector('[data-today-words]')!)).toBe('Today US$183');
    cleanup();
    expect(words(card({ ...EXAMPLE_VIEW, closed: false }))).toContain('Price on 23 Dec, US$183, is inside all 6 ranges.');
  });

  it('keeps the close date and cents when a whole-dollar label would erase a range', () => {
    const view = changed({
      ...shown(EXAMPLE_STORED).value, price: 40, priceDate: '2026-12-24',
      similar: { ...all('not_in_filing'), sales: { state: 'range', low: 40.1, high: 40.3, place: 'below' } },
      count: { below: 1, inside: 0, above: 0 },
    }, { ...EXAMPLE_STORED, today: '2026-12-27' });
    const page = card(view);
    const summary = 'Close on 24 Dec, US$40.00, is below the one range.';
    expect(words(page)).toContain(summary);
    expect(words(page)).toContain('Worked out 27 Dec 2026');
    expect(words(page.querySelector('[data-today-words]')!)).toBe('24 Dec US$40.00');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('on sales, US$40.10 to US$40.30');
    const ticks = [...page.querySelectorAll('[data-foot-price]')].map(words);
    expect(new Set(ticks).size).toBeGreaterThanOrEqual(2);
    cleanup();
    const detail = workings(view);
    expect(words(detail)).toContain(summary);
    expect(words(detail.querySelector('[data-range-key]')!)).toContain('24 Dec, US$40.00');
    expect(words(detail.querySelector('[data-band-figure]')!)).toBe('US$40.10 to US$40.30');
    expect(screen.getByRole('img', { name: 'Sales, below US$40.10 to US$40.30. Close on 24 Dec US$40.00.' })).toBeTruthy();
  });

  it.each([[40.004, 'US$40.004'], [40.00004, '>US$40.00']] as const)('distinguishes a price from the nearby edge at %d', (low, edge) => {
    const view = changed({
      ...shown(EXAMPLE_STORED).value, price: 40,
      similar: { ...all('not_in_filing'), sales: { state: 'range', low, high: 40.3, place: 'below' } },
      count: { below: 1, inside: 0, above: 0 },
    }, EXAMPLE_STORED);
    const page = card(view);
    expect(words(page)).toContain('US$40.00, is below the one range.');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain(`on sales, ${edge} to US$40.30`);
    cleanup();
    const detail = workings(view);
    expect(words(detail.querySelector('[data-band-figure]')!)).toBe(`${edge} to US$40.30`);
    expect(screen.getByRole('img', { name: `Sales, below ${edge} to US$40.30. Close on 23 Dec US$40.00.` })).toBeTruthy();
  });

  it('draws a group with no range as one row, and says the figures are not kept, not that the company lacks them', () => {
    const page = card(EXAMPLE_STORED);
    expect(page.querySelectorAll('[data-range]')).toHaveLength(3);
    expect([...page.querySelectorAll('[data-range-group]')].map((group) => group.querySelectorAll('p').length)).toEqual([1, 4, 1]);
    expect(words(page)).toContain('Its past five years and its cash flow: Lyra has not kept those figures yet.');
    expect(words(page)).not.toContain('too few yearly reports');
  });

  it.each([
    [{ ownPast: all('little_history') }, 'Its past five years: too few yearly reports.'],
    [{ ownPast: { ...shown(EXAMPLE_VIEW).value.ownPast, freeCash: none('few_usable_years') } }, 'Free cash: too few years with cash left over.'],
    [few, 'Similar companies: fewer than three to compare.'],
    [{ similar: all('few_peers') }, 'Too few similar companies made a profit.'],
    [{ similar: all('no_industry') }, 'Similar companies: the SEC names no line of business for it.'],
    [{ cashFlow: none('not_positive') }, 'Its cash flow: no cash left over, on average, after pay given in shares.'],
    [{ similar: { ...shown(EXAMPLE_VIEW).value.similar, sales: none('not_in_filing') } }, 'Sales: not in its yearly report.'],
    [{ similar: { ...shown(EXAMPLE_VIEW).value.similar, sales: none('not_believable') } }, 'Sales, similar companies: the range came out too far off to trust.'],
  ])('gives the reason a range is missing: %#', (value, line) => {
    expect(missingWords(shown(changed(value)))).toContain(line);
  });

  it('never says there are too few similar companies while some have not been read', () => {
    expect(missingWords(shown(changed(few, { peersUnread: 5 })))).toContain('Similar companies: Lyra has not read enough of them yet.');
    // One more could still make three. With none found, one more could not.
    expect(missingWords(shown(changed(few, { peersUnread: 1 })))).toContain('Similar companies: Lyra has not read enough of them yet.');
    expect(missingWords(shown(changed({ ...few, peers: { ...few.peers, found: 0 } }, { peersUnread: 1 })))).toContain('Similar companies: fewer than three to compare.');
    expect(missingWords(shown({ ...EXAMPLE_VIEW, peersUnread: 5 }))).toContain('Too few of the similar companies read so far have cash left over.');
  });

  it('says a line of business has not been read, when it has not', () => {
    expect(missingWords(shown(changed({ similar: all('no_industry') }, { industryRead: false })))).toContain('Similar companies: Lyra has not read its line of business yet.');
  });

  it('has not enough to say with no range at all, and draws no picture', () => {
    const count = { below: 0, inside: 0, above: 0 };
    const empty = { ownPast: all('little_history'), ...few, cashFlow: none('little_history'), cashFlowInputs: null, count };
    expect(words(card(changed(empty)).querySelector('p')!)).toBe('Not enough to say. It has too few years of accounts, and too few similar companies to compare.');
    cleanup();
    expect(words(card(changed(empty, { pastKept: false })).querySelector('p')!)).toBe('Not enough to say. Its past five years and its cash flow: Lyra has not kept those figures yet. Similar companies: fewer than three to compare.');
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    cleanup();
    expect(words(card(changed(empty, { peersUnread: 5 })).querySelector('p')!)).toBe('Not enough to say. Its past five years: too few yearly reports. Similar companies: Lyra has not read enough of them yet. Its cash flow: too few yearly reports.');
  });

  it.each<[NoEstimate, Partial<FairValueView>, string]>([
    ['loss', {}, 'This company lost money last year, and these sums need a profit.'],
    ['no_free_cash', {}, 'It has not had cash left over in the last three years, on average.'],
    ['no_free_cash', { pastKept: false }, 'It had no cash left over last year.'],
    ['no_accounts', {}, 'Lyra has no recent yearly accounts for this company.'],
    ['no_accounts', { accountsRead: false }, 'Lyra has not read its yearly accounts yet.'],
    ['stale', {}, 'Its last yearly accounts are more than 18 months old.'],
    ['australian', {}, 'Fair value covers US shares only. Lyra has no free source for ASX company accounts.'],
    ['not_us', {}, 'Fair value covers US shares only.'],
    ['financial', {}, 'Cash and debt mean something different for banks, insurers and property trusts.'],
    ['foreign_report', {}, 'It does not file the US yearly report these sums need.'],
    ['share_count', {}, 'Lyra cannot be sure of its number of shares.'],
    ['no_price', {}, 'Lyra has no price history for it.'],
  ])('says why there is no estimate: %s %o', (reason, view, line) => {
    expect(words(card(without(reason, view)))).toContain(`Not enough to say. ${line}`);
    expect(screen.queryByRole('img')).toBeNull();
    // Only a company that lost money has something more to open: the others beside it.
    expect(screen.queryAllByRole('link').map((link) => link.textContent)).toEqual(reason === 'loss' ? [expect.stringContaining('See the similar companies')] : []);
  });

  it('keeps its height while it loads, and offers another try when it did not', () => {
    const { container, unmount } = render(<FairValueLoading />);
    expect(screen.getByRole('status').textContent).toBe('Working out the ranges');
    expect(container.querySelectorAll('[data-skeleton]')).toHaveLength(5);
    unmount();
    render(<FairValueUnread />);
    expect(screen.getByRole('alert').textContent).toContain('The estimate did not load.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('how it was worked out', () => {
  const region = (name: string) => within(screen.getByRole('region', { name }));

  it('identifies the actual peer periods, currency and denominator when comparing stored accounts', () => {
    workings({ ...EXAMPLE_STORED, peerYears: { from: '2025-12-31', to: '2026-09-30' } });
    const table = region('The similar companies');
    expect(table.getByText('Years ending 31 Dec 2025 to 30 Sep 2026.')).toBeTruthy();
    expect(table.getByText('Each ratio uses US dollars and the latest quarterly average diluted share count.')).toBeTruthy();
  });

  it('has every range, assumption, figure, price and company, in the drawing\'s order', () => {
    workings(EXAMPLE_VIEW);
    expect(screen.getAllByRole('region').map((part) => part.getAttribute('aria-label'))).toEqual([
      'Its past five years', '8 similar companies', 'Its cash flow', 'The assumptions', 'The figures used', 'The prices used', 'The similar companies',
    ]);
    expect(words(screen.getByRole('region', { name: 'Its past five years' }))).toContain('Sales, inside US$160 to US$205');
    expect(words(screen.getByRole('region', { name: 'Its cash flow' }))).toContain('Inside US$120 to US$260');
    expect(region('The figures used').getAllByRole('listitem').map(words)).toEqual([
      expect.stringMatching(/^Sales.*US\$6\.4bn/), expect.stringMatching(/^Profit.*US\$900m/), expect.stringMatching(/^Free cash.*US\$973m/), expect.stringMatching(/^Free cash, three-year average.*US\$841m/),
      expect.stringMatching(/^Cash.*US\$700m/), expect.stringMatching(/^Debt.*US\$1\.1bn/), expect.stringMatching(/^Shares.*100m/),
    ]);
    expect(region('The prices used').getAllByRole('listitem').map(words)).toEqual(['30 Sep 2026US$179', '30 Sep 2025US$189', '30 Sep 2024US$155', '30 Sep 2023US$97', '30 Sep 2022US$92']);
  });

  it('prints the assumptions the sums use', () => {
    workings(EXAMPLE_VIEW);
    const said = words(screen.getByRole('region', { name: 'The assumptions' }));
    for (const line of ['Half its own three-year sales growth, 8% a year at most', 'Its own three-year sales growth, 15% a year at most', '2.5% a year', '11%', '8%', 'the poor case takes the whole fall, up to 10% a year']) expect(said).toContain(line);
  });

  it('sets the company first in the table, then the nearest, and a dash for a year with no profit', () => {
    workings(EXAMPLE_LOSS);
    const rows = screen.getAllByRole('row').slice(1).map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows[0]).toEqual(['Example Co', '2.9', '-']);
    expect(rows[1]).toEqual(['Company A', '3.6', '26.2']);
    expect(rows).toHaveLength(6);
    // No range is worked out for a loss, so none is claimed under the table.
    expect(words(screen.getByRole('region', { name: 'The similar companies' }))).not.toContain('Ranges use');
    expect(screen.queryByRole('region', { name: 'The figures used' })).toBeNull();
  });

  it('has a free cash column, and counts it, only when free cash gave a range', () => {
    workings(EXAMPLE_STORED);
    const table = () => screen.getAllByRole('row').map((row) => [...row.children].map((cell) => cell.textContent));
    expect(table().slice(0, 2)).toEqual([['', 'Sales', 'Profit', 'Free cash'], ['Example Co', '2.9', '20.3', '18.8']]);
    expect(table()[5]).toEqual(['Company D', '3.7', '27.1', '-']);
    const said = words(screen.getByRole('region', { name: 'The similar companies' }));
    expect(said).toContain('Price for each dollar of sales, of profit and of free cash.');
    expect(said).toContain('Ranges use 8 on sales, 7 on profit, 6 on free cash. A dash means there was none to compare.');
    cleanup();
    workings(EXAMPLE_VIEW);
    expect(table()[0]).toEqual(['', 'Sales', 'Profit']);
    expect(words(screen.getByRole('region', { name: 'The similar companies' }))).toContain('Ranges use 8 on sales, 7 on profit.');
  });

  it('counts only ranges the subject can show, even when the peers have all three medians', () => {
    const { value } = shown(EXAMPLE_STORED);
    const view = changed({
      ...value,
      similar: { ...value.similar, freeCash: none('not_in_filing'), sales: none('not_believable') },
      count: { below: 0, inside: 1, above: 0 },
    }, { ...EXAMPLE_STORED, newest: { ...EXAMPLE_STORED.newest!, freeCash: null } });
    workings(view);
    const foot = words(screen.getByRole('region', { name: 'The similar companies' }));
    expect(foot).toContain('Ranges use 7 on profit.');
    expect(foot).not.toContain('6 on free cash');
    expect(foot).not.toContain('8 on sales');
  });

  it('says No range once in a card that has none at all', () => {
    workings(EXAMPLE_STORED);
    for (const name of ['Its past five years', 'Its cash flow']) {
      const part = screen.getByRole('region', { name });
      expect(part.querySelectorAll('[data-no-range]')).toHaveLength(1);
      expect(words(part)).toContain('Lyra has not kept those figures yet.');
    }
  });

  it('leaves out the assumptions and prices no range was worked out from', () => {
    const said = words(workings(EXAMPLE_STORED));
    expect(screen.getAllByRole('region').map((part) => part.getAttribute('aria-label'))).toEqual(['Its past five years', '8 similar companies', 'Its cash flow', 'The figures used', 'The similar companies']);
    expect(said).not.toContain('Small changes in the assumptions');
    expect(said).toContain("Check the company's health and why the price moved.");
    expect(said).toContain('Average over its newest quarter, with those it may still issue');
    expect(said).not.toContain('Debt');
  });

  it('says there is not enough, and shows no table, where a company has no estimate', () => {
    expect(words(workings(without('financial')))).toContain('Not enough to say. Cash and debt mean something different');
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('what it never says', () => {
  const views = [EXAMPLE_VIEW, EXAMPLE_MIXED, EXAMPLE_STORED, EXAMPLE_MANY, EXAMPLE_LOSS, without('australian'), without('no_free_cash')];
  it.each(views.map((view, at) => [at, view] as const))('no verdict, no aim and no colour of one: view %d', (_at, view) => {
    for (const draw of [card, workings]) {
      const page = draw(view);
      expect(words(page)).not.toMatch(/\b(cheap|dear|bargain|expensive|undervalued|overvalued|target|upside|downside|sell|score|average price|fair price)\b/i);
      // The one use of "buy" is the sentence that says it is not a reason to.
      expect(words(page).replaceAll('A price below a range is not a reason to buy.', '')).not.toMatch(/\bbuy\b/i);
      expect(page.innerHTML).not.toMatch(/\b(?:text|bg|stroke|fill)-(?:positive|negative)\b/);
      cleanup();
    }
  });
});
