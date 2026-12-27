// @vitest-environment jsdom
/**
 * Well-known investors as explore-investors-v3.html draws it: each manager's quarter as a small bar, an opened manager's
 * moves as bars over the same names today, and the names several hold with a dot a manager. On a laptop a manager opens
 * beside the list. Every manager and figure here is made up.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { asked, read } = vi.hoisted(() => ({ asked: [] as string[], read: { closes: null as unknown } }));
vi.mock('@/lib/request-holding-closes', () => ({
  requestHoldingCloses: (key: string) => {
    asked.push(key);
    return Promise.resolve(read.closes);
  },
}));

import { InvestorRadar } from '@/components/investors/InvestorRadar';
import { getInvestors, type Investor, type InvestorAction, type InvestorMove } from '@/lib/world-radar';

const move = (symbol: string, action: InvestorAction, extra: Partial<InvestorMove> = {}): InvestorMove => ({ symbol, name: `${symbol} Corp`, action, ...extra });
const manager = (id: string, moves: InvestorMove[], extra: Partial<Investor> = {}): Investor => ({
  ...getInvestors()[0]!, id, name: `Person ${id}`, firm: `Fund ${id}`, style: 'Value', themes: [], options: undefined, moves, source: 'sec', periodEnd: '2026-09-30', filingDate: '2026-11-14', ...extra,
});
/** Forty days of closes to Thu 24 Dec, flat at 50, with the last day's move and the thirty days' both `percent`. */
const closes = (percent: number) => {
  const dates = Array.from({ length: 40 }, (_, at) => new Date(Date.parse('2026-12-24T00:00:00Z') - (39 - at) * 86_400_000).toISOString().slice(0, 10));
  return { dates, closes: dates.map((_, at) => (at === 39 ? 50 * (1 + percent / 100) : 50)), lastDayFinished: true };
};

const TALLIS = manager('tallis', [
  move('NVDA', 'increase', { changePct: 18, weightPct: 9 }),
  move('CRWV', 'new', { weightPct: 2.1 }),
  move('META', 'reduce', { changePct: -9, weightPct: 5 }),
  move('SHOP', 'exit'),
  move('BIG', 'increase', { weightPct: 1 }),
  move('HELD', 'hold', { weightPct: 1 }),
  move('BND', 'new', { weightPct: 3, shareClass: 'a bond or note' }),
]);
const draw = async (investors: Investor[] = [TALLIS]) => {
  const drawn = render(<InvestorRadar investors={investors} themesBySlug={{}} smallCapSymbols={[]} opens={['NVDA']} />);
  await act(async () => {});
  return drawn;
};
const row = (firm: string) => screen.getByRole('button', { name: new RegExp(firm) });
const open = async (firm: string) => {
  fireEvent.click(row(firm));
  await act(async () => {});
};
const words = (el: Element) => el.textContent!.replace(/\s+/g, ' ');
const today = (symbol: string) => within(screen.getByRole('region', { name: 'The names today' })).getByText(symbol).closest('li')!;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T07:00:00Z'), toFake: ['Date'] });
  asked.length = 0;
  read.closes = { NVDA: closes(2), CRWV: closes(-3), META: closes(0), SHOP: null, BIG: closes(1) };
  window.history.replaceState(null, '', '/investors');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('each manager\'s quarter as a bar', () => {
  it('splits what was bought or added from what was trimmed or sold, to scale, beside the count', async () => {
    await draw();
    const bar = within(row('Fund tallis')).getByRole('img', { name: '4 bought or added, 2 trimmed or sold' });
    expect([...bar.querySelectorAll<HTMLElement>('[data-part]')].map((part) => [part.dataset.part, part.style.flexGrow, part.className.match(/bg-\S+/)![0]])).toEqual([['up', '4', 'bg-positive'], ['down', '2', 'bg-negative']]);
    expect(words(row('Fund tallis'))).toMatch(/6 moves$/);
    expect(within(screen.getByRole('list', { name: 'What the bars mean' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Bought or added', 'Trimmed or sold']);
    // Nothing is asked for before a reader opens one.
    expect(asked).toEqual([]);
  });

  it('draws no bar and no key where nothing can be compared', async () => {
    await draw([manager('first', [move('NVDA', 'listed'), move('META', 'hold')])]);
    expect(within(row('Fund first')).queryByRole('img')).toBeNull();
    expect(screen.queryByRole('list', { name: 'What the bars mean' })).toBeNull();
  });
});

describe('a manager opened', () => {
  it('draws each move from the middle: added to the right, trimmed to the left, a new holding and a full sale whole', async () => {
    await draw();
    await open('Fund tallis');
    const card = within(screen.getByRole('region', { name: 'Moves' }));
    expect(card.getByText('Change in shares held, quarter to 30 Sep')).toBeTruthy();
    const bars = [...card.getByRole('list', { name: 'Change in shares held' }).children].map((line) => {
      const bar = line.querySelector<HTMLElement>('[data-bar]')!;
      return [words(line), bar.dataset.bar, bar.style.width];
    });
    // The bond is named as filed: its ticker is the issuer's.
    expect(bars).toEqual([['NVDA+18%', 'up', '9%'], ['CRWVNew', 'up', '50%'], ['META-9%', 'down', '4.5%'], ['SHOPSold', 'down', '50%'], ['BND CorpNew', 'up', '50%']]);
    expect(card.getByText('1 more has no bar: the filing does not give a size Lyra can trust.')).toBeTruthy();
  });

  it('says what each name does today, with its line, and gives a bond no share price', async () => {
    await draw();
    await open('Fund tallis');
    expect(asked).toEqual(['BIG,CRWV,META,NVDA,SHOP']);
    expect(words(today('NVDA'))).toContain('Added 18% · NVDA CorpUS$51.00+2.0% Thu');
    expect(today('NVDA').querySelector('[data-line]')!.getAttribute('data-line')).toBe('up');
    expect(today('CRWV').querySelector('[data-line]')!.getAttribute('data-line')).toBe('down');
    expect(today('NVDA').querySelector('a')!.getAttribute('href')).toBe('/tickers/NVDA');
    // No closes: the words stand alone.
    expect(words(today('SHOP'))).toBe('SHOPSold · SHOP Corp');
    expect(today('BND').querySelector('[data-line]')).toBeNull();
    expect(words(today('BND'))).not.toContain('US$');
    expect(screen.getByText('Daily closes: Yahoo Finance, to Thu 24 Dec')).toBeTruthy();
  });

  it('keeps the moves and says so when no price could be read', async () => {
    read.closes = null;
    await draw();
    await open('Fund tallis');
    expect(words(today('NVDA'))).toBe('NVDAAdded 18% · NVDA Corp');
    expect(screen.getByText('The prices could not be read just now.')).toBeTruthy();
  });

  it('measures from the filing it was compared with when a quarter is missing', async () => {
    await draw([{ ...TALLIS, comparedWithPeriod: '2026-03-31' }]);
    await open('Fund tallis');
    expect(screen.getByText('Change in shares held, since 31 Mar')).toBeTruthy();
  });
});

describe('the names several hold', () => {
  const FIVE = ['a', 'b', 'c', 'd', 'e'].map((id, at) => manager(id, at < 3 ? [move('NVDA', 'increase'), move('META', at < 2 ? 'reduce' : 'exit')] : [move(`ONLY${id.toUpperCase()}`, 'new')]));

  it('has a dot a manager, filled for each that holds it, beside the price and its line', async () => {
    await draw(FIVE);
    expect(asked).toEqual([]);
    fireEvent.click(screen.getByRole('radio', { name: 'Held by several' }));
    await act(async () => {});
    expect(asked).toEqual(['META,NVDA']);
    const list = within(screen.getByRole('region', { name: 'Held by several' }));
    const of = (symbol: string) => list.getByText(symbol).closest('li')!;
    const dots = (symbol: string) => [...of(symbol).querySelectorAll('[data-check]')].map((dot) => dot.getAttribute('data-check'));
    expect(dots('NVDA')).toEqual(['pass', 'pass', 'pass', 'not', 'not']);
    expect(dots('META')).toEqual(['pass', 'pass', 'not', 'not', 'not']);
    expect(words(of('NVDA'))).toMatch(/US\$51\.00\+2\.0% Thu3 of 53 added$/);
    expect(words(of('META'))).toMatch(/2 of 51 sold$/);
    expect(of('NVDA').querySelector('[data-line]')).toBeTruthy();
  });
});

describe('on a laptop', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })));

  it('opens a manager beside the list, and closing it puts the cursor back on its row', async () => {
    await draw([manager('other', [move('META', 'hold')]), TALLIS]);
    await open('Fund tallis');
    expect(screen.queryByRole('dialog')).toBeNull();
    const opened = screen.getByRole('region', { name: 'Fund tallis opened' });
    expect(document.activeElement).toBe(opened);
    expect(window.location.search).toBe('?manager=tallis');
    expect(row('Fund tallis').getAttribute('aria-current')).toBe('true');
    expect(within(opened).getByRole('region', { name: 'The names today' })).toBeTruthy();
    fireEvent.click(within(opened).getByRole('button', { name: 'Back' }));
    expect(window.location.search).toBe('');
    expect(document.activeElement).toBe(row('Fund tallis'));
  });

  it('opens the one the address names, and gives way to Held by several', async () => {
    window.history.replaceState(null, '', '/investors?manager=tallis');
    await draw();
    expect(screen.getByRole('region', { name: 'Fund tallis opened' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Held by several' }));
    expect(screen.queryByRole('region', { name: 'Fund tallis opened' })).toBeNull();
  });
});
