// @vitest-environment jsdom
/**
 * Rising names as explore-emerging-winners-v3.html draws it: the run as one bar, each ranked name with its price, the
 * day's move, a 30-day line and what did most for it; and, on an opened name, the price over a dated chart, the areas
 * as bars, a dot for each profile it looks like, and what the model's own test found. On a laptop the name opens
 * beside the list.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));
const nameRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/emerging-winner/request-name', () => ({ requestEmergingName: nameRead }));

import { EmergingWinnerView, OpenedName } from '@/components/emerging-winner/EmergingWinnerView';
import { listOf } from '@/lib/emerging-winner/list';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';
import { topDriver } from '@/lib/emerging-winner/words';
import { championBacktest } from '@/lib/models/champion';
import type { EmergingWinnerQueue, EmergingWinnerResult, EWDomain } from '@/lib/emerging-winner/types';

const base = DEMO_QUEUE.queue[0]!;
const area = (key: string, label: string, score: number | null): EWDomain => ({ key, label, score, coverage: 'full', reason: '', subsignals: [] });
/** A made-up company, its areas and how each moved its likeness. */
const company = (symbol: string, extra: Partial<EmergingWinnerResult> = {}): EmergingWinnerResult => ({
  ...base,
  symbol,
  archetype: 'Robotics Platform',
  surfaced: true,
  explanation_version: 2,
  domains: [area('technical', 'Technical structure', 82), area('capital', 'Capital / survivability', 55), area('liquidity', 'Liquidity / tradability', 20)],
  contributions: [
    { domain: 'liquidity', label: 'Liquidity / tradability', contribution: -9 },
    { domain: 'capital', label: 'Capital / survivability', contribution: 6 },
    { domain: 'technical', label: 'Technical structure', contribution: 4 },
  ],
  ...extra,
});
const held = company('XHLD', { surfaced: false, risk: { ...base.risk, gates: [{ key: 'hype', label: 'Hype', verdict: 'block', penalty: 0, reasons: [] }] } });
const RUN: EmergingWinnerQueue = {
  ...DEMO_QUEUE,
  demo: false,
  generated_at: '2026-12-22T20:00:00Z',
  engine_version: 'ew-test',
  queue: [company('XQTM'), company('XNWR', { archetype: 'Space / Defence Supplier' }), held],
};
/** `count` days of closes, one a day, ending on 23 Dec 2026, as /api/holdings/closes sends them. */
const year = (from: number, step: number, count = 40) => {
  const end = Date.parse('2026-12-23T00:00:00Z');
  return {
    dates: Array.from({ length: count }, (_, at) => new Date(end - (count - 1 - at) * 86_400_000).toISOString().slice(0, 10)),
    closes: Array.from({ length: count }, (_, at) => from + at * step),
    lastDayFinished: true,
  };
};
const rowOf = (symbol: string) => screen.getByText(symbol, { selector: 'li .truncate' }).closest('li') as HTMLElement;

beforeEach(() => {
  window.history.replaceState(null, '', '/emerging-winners');
  closesRead.mockReset();
  closesRead.mockImplementation(async (key: string) => Object.fromEntries(key.split(',').map((symbol) => [symbol, symbol === 'XNWR' ? year(80, -0.5) : year(100, 0.5)])));
  nameRead.mockReset();
  nameRead.mockImplementation(async (symbol: string) => ({ status: 'read', result: RUN.queue.find((company) => company.symbol === symbol)! }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the run as one bar', () => {
  it('is under a head with a way back to Explore', () => {
    render(<EmergingWinnerView list={listOf(RUN)} />);
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
  });

  it('counts the ranked names out of every company scored, to scale, with a key for each part', () => {
    render(<EmergingWinnerView list={listOf(RUN)} />);
    const card = screen.getByRole('region', { name: 'This run' });
    expect(within(card).getByText('2')).toBeTruthy();
    expect(within(card).getByText('from 3 small companies')).toBeTruthy();
    const bar = within(card).getByRole('img', { name: '2 ranked, 1 not ranked' });
    expect([...bar.children].map((part) => [part.getAttribute('data-part'), (part as HTMLElement).style.flexGrow])).toEqual([['Ranked', '2'], ['Not ranked', '1']]);
    expect([...within(card).getByRole('list', { name: 'Parts of the bar' }).children].map((key) => key.textContent)).toEqual(['Ranked', 'Not ranked']);
  });
});

describe('a ranked name', () => {
  it('has its last close with that day\'s move, a 30-day line, and the one area that did most for it', async () => {
    render(<EmergingWinnerView list={listOf(RUN)} />);
    expect(await within(rowOf('XQTM')).findByText('US$119.50')).toBeTruthy();
    expect(within(rowOf('XQTM')).getByText(/^\+0\.4% /)).toBeTruthy();
    expect(rowOf('XQTM').querySelector('svg [data-line="up"]')).not.toBeNull();
    expect(rowOf('XNWR').querySelector('svg [data-line="down"]')).not.toBeNull();
    expect(within(rowOf('XQTM')).getByText('Cash to last: medium')).toBeTruthy();
    expect(document.querySelector('[data-lines-span]')!.textContent).toMatch(/^lines show 30 days, /);
    expect(screen.getByRole('link', { name: 'How it works' }).closest('p')!.textContent).toContain('test run 23 Dec. Prices: Yahoo Finance.');
    // Asked for once, by ticker alone, and never for a name the gates held back.
    expect(closesRead.mock.calls).toEqual([['XNWR,XQTM', '1y']]);
    expect(rowOf('XHLD').textContent).not.toMatch(/US\$|%/);
  });

  it('says the prices are unavailable when they cannot be read, and keeps the names', async () => {
    closesRead.mockResolvedValue(null);
    render(<EmergingWinnerView list={listOf(RUN)} />);
    expect(await screen.findByText('Prices: data unavailable just now.')).toBeTruthy();
    expect(rowOf('XQTM').textContent).not.toMatch(/US\$|%/);
    expect(document.body.textContent).not.toContain('Yahoo Finance');
  });

  it('asks for no price for a made-up name', () => {
    render(<EmergingWinnerView list={listOf(DEMO_QUEUE)} />);
    expect(closesRead).not.toHaveBeenCalled();
    expect(document.querySelector('[data-line-room]')).toBeNull();
  });

  it('names the area that added most, or the strongest where the run cannot say which way each moved it', () => {
    expect(topDriver(company('X'))).toBe('Cash to last: medium');
    expect(topDriver(company('X', { explanation_version: undefined, strongest_domains: ['Technical structure'] }))).toBe('Price trend: strong');
    // A weak area is not a reason, nor is one that was not scored.
    expect(topDriver(company('X', { contributions: [{ domain: 'liquidity', label: '', contribution: 8 }] }))).toBeNull();
    expect(topDriver(company('X', { domains: [area('capital', 'Capital / survivability', null)] }))).toBeNull();
    // How much data is in is not an area.
    expect(topDriver(company('X', { contributions: [{ domain: 'data_coverage', label: '', contribution: 20 }, { domain: 'technical', label: '', contribution: 4 }] }))).toBe('Price trend: strong');
  });
});

describe('the group chips', () => {
  it('keep the names of one group, by the words on the row, and leave the bar alone', () => {
    render(<EmergingWinnerView list={listOf(RUN, { XQTM: 'Quantum Example · Software' }, { XQTM: 'Software' })} />);
    const chips = screen.getByRole('group', { name: 'Groups' });
    expect(within(chips).getAllByRole('button').map((chip) => chip.textContent)).toEqual(['All', 'Robotics Platform', 'Software', 'Space / Defence Supplier']);
    fireEvent.click(within(chips).getByRole('button', { name: 'Software' }));
    expect(within(screen.getByRole('list', { name: 'Ranked names' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText('XNWR')).toBeNull();
    expect(screen.getByRole('img', { name: '2 ranked, 1 not ranked' })).toBeTruthy();
  });

  it('ask for no price already on the page, so a later read that fails is not said over it', async () => {
    render(<EmergingWinnerView list={listOf(RUN, {}, { XQTM: 'Software' })} />);
    expect(await within(rowOf('XQTM')).findByText('US$119.50')).toBeTruthy();
    closesRead.mockResolvedValue(null);
    fireEvent.click(within(screen.getByRole('group', { name: 'Groups' })).getByRole('button', { name: 'Software' }));
    await waitFor(() => expect(screen.queryByText('XNWR')).toBeNull());
    expect(closesRead).toHaveBeenCalledTimes(1);
    expect(within(rowOf('XQTM')).getByText('US$119.50')).toBeTruthy();
    expect(screen.queryByText('Prices: data unavailable just now.')).toBeNull();
  });

  it('are not drawn for one group', () => {
    render(<EmergingWinnerView list={listOf({ ...RUN, queue: [company('XQTM'), held] })} />);
    expect(screen.queryByRole('group', { name: 'Groups' })).toBeNull();
  });
});

describe('an opened name', () => {
  const alike = (similarity: number, name: string) => ({ ...base.analogues.nearest_winners[0]!, name, similarity });

  it('leads with its last close over a dated chart, then a bar for each area', async () => {
    render(<OpenedName result={company('XQTM')} demo={false} />);
    const price = screen.getByRole('region', { name: 'Price' });
    expect(await within(price).findByText('US$119.50')).toBeTruthy();
    expect(within(price).getAllByRole('radio').map((range) => range.textContent)).toEqual(['1M', '3M', '1Y']);
    expect(within(price).getByRole('img', { name: /XQTM daily closes/ })).toBeTruthy();
    const drove = screen.getByRole('region', { name: 'What drove it' });
    const bars = within(drove).getAllByRole('listitem').map((row) => [row.querySelector('[data-range-head]')!.textContent, row.querySelector<HTMLElement>('[data-range-fill]')?.style.width]);
    expect(bars).toEqual([['Easy to trade Weak', '20%'], ['Cash to last Medium', '55%'], ['Price trend Strong', '82%']]);
    expect(price.compareDocumentPosition(drove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('leaves the track empty for an area with no score, and draws no bar for what is not an area', () => {
    const contributions = [{ domain: 'capital', label: 'Capital / survivability', contribution: 6 }, { domain: 'data_coverage', label: 'Data coverage', contribution: 3 }];
    render(<OpenedName result={company('XQTM', { domains: [area('capital', 'Capital / survivability', null)], contributions })} demo={false} />);
    const drove = screen.getByRole('region', { name: 'What drove it' });
    const areas = within(drove).getAllByRole('listitem');
    expect(areas).toHaveLength(1);
    expect(within(areas[0]!).getByRole('img', { name: 'Cash to last: Not assessed' }).children).toHaveLength(0);
    const besides = drove.querySelector('[data-besides]')!;
    expect(besides.textContent).toContain('Adds 3 to the likeness');
    expect(besides.querySelector('[role="img"]')).toBeNull();
  });

  it('fills a dot for each profile it looks like, and says where that starts', () => {
    const analogues = { ...base.analogues, nearest_winners: [alike(77, 'Aye'), alike(50, 'Bee'), alike(49.9, 'Sea')], nearest_failures: [alike(61, 'Dee'), alike(8, 'Eee'), alike(2, 'Eff')] };
    render(<OpenedName result={company('XQTM', { analogues })} demo={false} />);
    const looks = screen.getByRole('region', { name: 'Looks like' });
    const winners = within(looks).getByText('Closest winners').closest('li')!;
    expect([...winners.querySelectorAll('[data-check]')].map((dot) => dot.getAttribute('data-check'))).toEqual(['pass', 'pass', 'not']);
    expect(within(looks).getByText('2 of 3 look alike: Aye, Bee, Sea')).toBeTruthy();
    expect(within(looks).getByText('1 of 3 looks alike: Dee, Eee, Eff')).toBeTruthy();
    expect(within(winners).getByText('77 alike')).toBeTruthy();
    expect(looks.textContent!.replace(/\s+/g, ' ')).toContain('A filled dot is a profile at least 50 out of 100 alike.');
  });

  it('never prints the number that fills a dot beside an empty one', () => {
    render(<OpenedName result={company('XQTM', { analogues: { ...base.analogues, nearest_winners: [alike(49.9, 'Aye')], nearest_failures: [] } })} demo={false} />);
    const winners = within(screen.getByRole('region', { name: 'Looks like' })).getByText('Closest winners').closest('li')!;
    expect(winners.querySelector('[data-check]')!.getAttribute('data-check')).toBe('not');
    expect(within(winners).getByText('49 alike')).toBeTruthy();
  });

  it('draws what the model\'s own test found, from the model\'s file and with its years', () => {
    const test = championBacktest()!;
    render(<OpenedName result={company('XQTM')} demo={false} />);
    const trust = screen.getByRole('region', { name: 'How far to trust it' });
    const top = within(trust).getByText('Its top names, within 12 months').closest('li')!;
    expect(top.textContent).toContain(`${test.top} of 100 doubled and still traded as much`);
    expect(top.querySelector<HTMLElement>('[data-range-fill]')!.style.width).toBe(`${test.top}%`);
    expect(within(trust).getByText('Every name in the test').closest('li')!.textContent).toContain(`${test.every} of 100 doubled and still traded as much`);
    expect(within(trust).getByText('A name counts only if it doubled, was still listed after 12 months, and traded at least as much as before.')).toBeTruthy();
    expect(within(trust).getByText('Backtest').closest('li')!.textContent).toBe(`Backtest${test.from} to ${test.to}`);
  });

  it('has no test to show when the model\'s file has none', () => {
    const metrics = { precision_at_k: 0.1213, base_rate: 0.0928, k_frac: 0.05, precision_at_k_by_cohort: { per_cohort: [{ cohort: '2023Q4' }, { cohort: '2017Q2' }] } };
    expect(championBacktest({ metrics })).toEqual({ top: 12, every: 9, highest: 5, from: '2017', to: '2023' });
    expect(championBacktest({ metrics: { ...metrics, base_rate: undefined } })).toBeNull();
    expect(championBacktest({})).toBeNull();
  });
});

describe('on a laptop', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)', addEventListener: () => {}, removeEventListener: () => {} }));
  });

  it('opens a name beside the list, marks its row, keeps it in the address, and closes it', async () => {
    render(<EmergingWinnerView list={listOf(RUN)} />);
    fireEvent.click(rowOf('XNWR').querySelector('button')!);
    const opened = screen.getByRole('region', { name: 'XNWR opened' });
    expect(within(opened).getByRole('heading', { level: 1, name: 'XNWR' })).toBeTruthy();
    expect(await within(opened).findByRole('link', { name: 'Open XNWR' })).toBeTruthy();
    expect(rowOf('XNWR').hasAttribute('data-picked')).toBe(true);
    expect(rowOf('XQTM').hasAttribute('data-picked')).toBe(false);
    expect(window.location.search).toBe('?name=XNWR');
    expect(document.activeElement).toBe(opened);
    // A second name starts at its top, not where the first was scrolled to.
    opened.scrollTop = 600;
    fireEvent.click(rowOf('XQTM').querySelector('button')!);
    const second = screen.getByRole('region', { name: 'XQTM opened' });
    expect(second.scrollTop).toBe(0);
    expect(document.activeElement).toBe(second);
    fireEvent.click(within(second).getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('region', { name: 'XQTM opened' })).toBeNull();
    expect(document.activeElement?.closest('li')).toBe(rowOf('XQTM'));
    expect(window.location.search).toBe('');
  });

  it('asks for the opened name alone, from the run the list is of, and shows its price while that is read', async () => {
    nameRead.mockReturnValue(new Promise(() => {}));
    render(<EmergingWinnerView list={listOf(RUN)} />);
    expect(nameRead).not.toHaveBeenCalled();
    fireEvent.click(rowOf('XNWR').querySelector('button')!);
    const opened = screen.getByRole('region', { name: 'XNWR opened' });
    expect(nameRead.mock.calls).toEqual([['XNWR', RUN.generated_at]]);
    expect(within(opened).getByRole('region', { name: 'What drove it' }).getAttribute('aria-busy')).toBe('true');
    const price = within(opened).getByRole('region', { name: 'Price' });
    expect(await within(price).findByText('US$60.50')).toBeTruthy();
    expect(within(opened).queryByRole('link', { name: 'Open XNWR' })).toBeNull();
  });

  it('says at once that a gate held the name back, before the model\'s read of it arrives', () => {
    nameRead.mockReturnValue(new Promise(() => {}));
    render(<EmergingWinnerView list={listOf(RUN)} />);
    fireEvent.click(rowOf('XHLD').querySelector('button')!);
    expect(within(screen.getByRole('region', { name: 'XHLD opened' })).getByText('It failed the Hype gate.')).toBeTruthy();
  });

  it('says the model\'s read could not be had, keeps the way to the name, and asks again', async () => {
    nameRead.mockResolvedValueOnce({ status: 'failed' });
    render(<EmergingWinnerView list={listOf(RUN)} />);
    fireEvent.click(rowOf('XNWR').querySelector('button')!);
    const opened = screen.getByRole('region', { name: 'XNWR opened' });
    expect(await within(opened).findByText('Data unavailable')).toBeTruthy();
    expect(within(opened).getByRole('link', { name: 'Open XNWR' }).getAttribute('href')).toBe('/tickers/XNWR');
    expect(within(opened).queryByText('Likeness to past winners, out of 100')).toBeNull();
    fireEvent.click(within(opened).getByRole('button', { name: 'Try again' }));
    expect(await within(opened).findByText('Likeness to past winners, out of 100')).toBeTruthy();
    expect(within(opened).queryByText('Data unavailable')).toBeNull();
  });

  it('never puts a newer run\'s figures beside this list: it says one is in', async () => {
    nameRead.mockResolvedValue({ status: 'newer-run' });
    render(<EmergingWinnerView list={listOf(RUN)} />);
    fireEvent.click(rowOf('XNWR').querySelector('button')!);
    const opened = screen.getByRole('region', { name: 'XNWR opened' });
    expect(await within(opened).findByText('A newer run is in')).toBeTruthy();
    expect(within(opened).getByRole('button', { name: 'Show the new run' })).toBeTruthy();
    expect(within(opened).queryByText('Likeness to past winners, out of 100')).toBeNull();
  });

  it('drops an answer for a name no longer open', async () => {
    let late: (answer: unknown) => void = () => {};
    nameRead.mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }));
    render(<EmergingWinnerView list={listOf(RUN)} />);
    fireEvent.click(rowOf('XNWR').querySelector('button')!);
    fireEvent.click(rowOf('XQTM').querySelector('button')!);
    const second = screen.getByRole('region', { name: 'XQTM opened' });
    expect(await within(second).findByRole('link', { name: 'Open XQTM' })).toBeTruthy();
    await act(async () => late({ status: 'read', result: RUN.queue[1]! }));
    expect(within(second).getByRole('link', { name: 'Open XQTM' })).toBeTruthy();
    expect(within(second).queryByRole('link', { name: 'Open XNWR' })).toBeNull();
  });

  it('keeps the group and the open name in the address, so a way back finds both', () => {
    const groups = { XQTM: 'Software' };
    const first = render(<EmergingWinnerView list={listOf(RUN, {}, groups)} />);
    fireEvent.click(rowOf('XNWR').querySelector('button')!);
    fireEvent.click(within(screen.getByRole('group', { name: 'Groups' })).getByRole('button', { name: 'Software' }));
    expect(window.location.search).toBe('?group=Software&name=XNWR');
    first.unmount();
    render(<EmergingWinnerView list={listOf(RUN, {}, groups)} />);
    expect(screen.getByRole('region', { name: 'XNWR opened' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Ranked names' })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('shows every group for one the run does not have', () => {
    window.history.replaceState(null, '', '/emerging-winners?group=Railways');
    render(<EmergingWinnerView list={listOf(RUN)} />);
    expect(within(screen.getByRole('list', { name: 'Ranked names' })).getAllByRole('listitem')).toHaveLength(2);
  });
});
