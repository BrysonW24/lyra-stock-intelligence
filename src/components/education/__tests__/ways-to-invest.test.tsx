// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, back: () => {} }), usePathname: () => '/education', useSearchParams: () => new URLSearchParams() }));

import { EtfList, fundsShown } from '@/components/education/EtfList';
import { WayGuide } from '@/components/education/WayGuide';
import { WaysCard } from '@/components/education/WaysCard';
import { namedLesson } from '@/lib/lessons';
import type { FundFigures } from '@/lib/market/etf-figures';
import { FUND_ANGLES, LISTED_FUNDS } from '@/lib/market/etf-list';
import { menuPages, pagesFor, searchPages, WAY_PAGES } from '@/lib/nav-pages';
import { pagePattern } from '@/lib/page-pattern';
import { marginLoan, moneyWords, SLIDERS, sliderFigure } from '@/lib/ways-pictures';
import { ETF_LIST_PAGE, namedWay, wayHref, WAYS } from '@/lib/ways-to-invest';

afterEach(cleanup);

describe('the eight guides in the menu', () => {
  it('lists each under Learn, one tap from Explore, with the name and words the guide itself has', () => {
    const learn = menuPages(false).filter((page) => page.bucket === 'learn').map((page) => page.href);
    expect(learn.slice(0, 9)).toEqual(['/education', ...WAYS.map((way) => wayHref(way.id))]);
    expect(WAY_PAGES.map((page) => [page.href, page.label, page.gloss])).toEqual(WAYS.map((way) => [wayHref(way.id), way.name, way.short]));
  });

  it.each([['options', 'options'], ['futures', 'futures'], ['margin', 'margin-loans'], ['etf', 'etfs'], ['short selling', 'shorts'], ['puts', 'puts']])('finds a guide by "%s"', (typed, id) => {
    expect(pagesFor(searchPages(false), typed).map((page) => page.href)).toContain(wayHref(id));
  });

  it('draws the same eight on Guides', () => {
    render(<WaysCard />);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(WAYS.map((way) => wayHref(way.id)));
  });

  it('counts each page by its own pattern', () => {
    expect(pagePattern(wayHref('puts'))).toBe('/education/ways/[way]');
    expect(pagePattern(ETF_LIST_PAGE)).toBe(ETF_LIST_PAGE);
  });
});

describe('a guide', () => {
  it.each(WAYS.map((way) => [way.id, way] as const))('%s says what it is, how, what to look for, examples and what goes wrong', (_, way) => {
    const { container } = render(<WayGuide way={way} />);
    for (const name of ['What it is', 'How it is done', 'What to look for', 'Examples']) expect(screen.getByRole('heading', { name })).toBeTruthy();
    expect(screen.getByRole('status').textContent!.replace(/\s+/g, '')).toContain([way.wrong].flat().join('').replace(/\s+/g, ''));
    expect(way.how.length).toBeGreaterThanOrEqual(4);
    expect(way.look.length).toBeGreaterThanOrEqual(3);
    expect(way.examples.some((example) => !example.good)).toBe(true);
    expect(container.textContent).toContain('It is not advice.');
  });

  it('opens a lesson that exists from every guide', () => {
    for (const way of WAYS) {
      const [track, lesson] = way.lesson.replace('/education/lesson/', '').split('/');
      expect(namedLesson(track!, lesson!), way.id).not.toBeNull();
    }
  });

  it('opens the fund list from the ETFs guide only', () => {
    render(<WayGuide way={namedWay('etfs')!} />);
    expect(screen.getByRole('link', { name: 'See funds side by side' }).getAttribute('href')).toBe(ETF_LIST_PAGE);
    cleanup();
    render(<WayGuide way={namedWay('calls')!} />);
    expect(screen.queryByRole('link', { name: 'See funds side by side' })).toBeNull();
  });

  it('has no page for a name that is not a guide', () => expect(namedWay('crypto')).toBeUndefined());
});

describe('the pictures agree with the examples', () => {
  const at = (id: keyof typeof SLIDERS, value: number) => sliderFigure(SLIDERS[id], value);
  const result = (id: string, name: RegExp) => namedWay(id)!.examples.find((example) => name.test(example.name))!.result;

  it('for calls, shorts and futures', () => {
    for (const price of [60, 52, 48]) expect(result('calls', new RegExp(`\\$${price}$`))).toBe(at('call', price));
    expect(result('shorts', /\$35/)).toBe(at('short', 35));
    expect(result('shorts', /\$80/)).toBe(at('short', 80));
    expect(result('futures', /rises 100/)).toBe(at('future', 100));
    expect(result('futures', /falls 600/)).toBe(at('future', -600));
  });

  it('for a put, on its own and as cover for 100 shares bought at $50', () => {
    expect(result('puts', /On its own/)).toBe(at('put', 50));
    for (const price of [35, 55]) expect(result('puts', new RegExp(`insurance.*\\$${price}`))).toBe(moneyWords((price - 50) * 100 + SLIDERS.put.worth(price), '$', true));
  });

  it('for the most a call, a put and a short can make or lose', () => {
    expect(at('call', 30)).toBe('-$300');
    expect(SLIDERS.put.worth(0)).toBe(4700);
    expect(SLIDERS.short.worth(0)).toBe(5000);
  });

  it('for both loans: the margin call past a 29% fall, and the limit at a 40% fall', () => {
    expect(marginLoan(-28)).toBeLessThan(70);
    expect(marginLoan(-29)).toBeGreaterThan(70);
    expect(SLIDERS.margin.note(-29)).toContain('Margin call');
    expect(at('lvr', 0)).toBe('30%');
    expect(at('lvr', -40)).toBe('50%');
    expect(SLIDERS.lvr.note(-40)).toContain('limit');
  });

  it('moves the figure with the handle', () => {
    render(<WayGuide way={namedWay('futures')!} />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '-600' } });
    expect(document.querySelector('[data-way-figure]')!.textContent).toBe('-US$3,000');
    expect(screen.getByText('You owe more than the US$2,500 deposit')).toBeTruthy();
  });
});

const fund = (symbol: string, over: Partial<FundFigures> = {}): FundFigures => ({
  symbol, name: `${symbol} fund`, angle: 'growth', oneYear: 5, threeYears: 6, fiveYears: 7, payout: 1, worstFall: -20, day: '2026-12-31', line: [100, 110], ...over,
});

describe('ETFs side by side', () => {
  const funds = [fund('AAA'), fund('BBB.AX', { fiveYears: 12, angle: 'dividends', payout: 6 }), fund('NEW', { fiveYears: null, worstFall: -8 })];

  it('has every kind filled, and no fund twice', () => {
    expect(new Set(LISTED_FUNDS.map((listed) => listed.symbol)).size).toBe(LISTED_FUNDS.length);
    for (const { id } of FUND_ANGLES) expect(LISTED_FUNDS.filter((listed) => listed.angle === id).length, id).toBeGreaterThanOrEqual(3);
  });

  it('puts the highest first, and a fund too new for the figure last', () => {
    expect(fundsShown(funds, 'all', 'all', 'fiveYears').map((shown) => shown.symbol)).toEqual(['BBB.AX', 'AAA', 'NEW']);
    expect(fundsShown(funds, 'all', 'all', 'worstFall')[0]!.symbol).toBe('NEW');
    expect(fundsShown(funds, 'all', 'us', 'fiveYears').map((shown) => shown.symbol)).toEqual(['AAA', 'NEW']);
  });

  it('filters by kind, changes what it shows, and says when a market has none', () => {
    render(<EtfList list={{ funds, missed: 0 }} />);
    const list = screen.getByRole('region', { name: 'Funds' });
    expect(within(list).getByText('Too new', { selector: 'summary *' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dividends' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Payout' }));
    expect(within(list).getByRole('heading').textContent).toBe('1 fund');
    expect(within(list).getByText('6.0%', { selector: 'summary *' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'US' }));
    expect(within(list).getByText('No fund of this kind here')).toBeTruthy();
  });

  it('says past returns are past, where prices came from, and how many funds are missing', () => {
    render(<EtfList list={{ funds, missed: 2 }} />);
    const foot = document.querySelector('[data-etf-foot]')!.textContent!;
    expect(foot).toContain('Past returns do not say what comes next.');
    expect(foot).toContain('2 could not be read just now.');
    expect(foot).toContain('Prices: Yahoo Finance, to Thu 31 Dec');
  });
});
