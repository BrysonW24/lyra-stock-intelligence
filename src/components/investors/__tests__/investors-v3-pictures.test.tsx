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
    expect(card.getByText('A whole bar is a new holding or a full sale.')).toBeTruthy();
    expect(card.getByText('No bar: BIG.')).toBeTruthy();
    expect(card.getByText('Lyra has no size for it.')).toBeTruthy();
  });

  it('says what each name does today, with its line, and gives a bond no share price', async () => {
    await draw();
    await open('Fund tallis');
    expect(asked).toEqual(['BIG,CRWV,META,NVDA,SHOP']);
    expect(words(today('NVDA'))).toContain('Added 18% · NVDA CorpUS$51.00+2.0% Thu');
    expect(today('NVDA').querySelector('[data-line]')!.getAttribute('data-line')).toBe('up');
    expect(today('CRWV').querySelector('[data-line]')!.getAttribute('data-line')).toBe('down');
    expect(today('NVDA').querySelector('a')!.getAttribute('href')).toBe('/tickers/NVDA');
    // No closes: the row says so, in the room the price would have.
    expect(words(today('SHOP'))).toBe('SHOPSold · SHOP CorpPrice not read');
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

  it('says some prices could not be read when a name added later fails, beside the ones it has', async () => {
    const { rerender } = await draw();
    await open('Fund tallis');
    read.closes = null;
    rerender(<InvestorRadar investors={[{ ...TALLIS, moves: [...TALLIS.moves, move('LATE', 'new', { weightPct: 1 })] }]} themesBySlug={{}} smallCapSymbols={[]} opens={['NVDA']} />);
    await act(async () => {});
    expect(asked.at(-1)).toBe('LATE,SHOP');
    expect(words(today('NVDA'))).toContain('US$51.00');
    expect(screen.getByText('Daily closes: Yahoo Finance, to Thu 24 Dec')).toBeTruthy();
    expect(screen.getByText('Some prices could not be read just now.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again to read the prices' })).toBeTruthy();
  });

  it('measures from the filing it was compared with when a quarter is missing', async () => {
    await draw([{ ...TALLIS, comparedWithPeriod: '2026-03-31' }]);
    await open('Fund tallis');
    expect(screen.getByText('Change in shares held, since 31 Mar')).toBeTruthy();
  });
});

describe('what a reader is told about the bars', () => {
  const said = () => document.body.textContent!.replace(/\u00a0/g, ' ');

  it('says what a whole bar is only where one is drawn, and names only that kind', async () => {
    // With neither a new holding nor a sale, 7% fills its side and is not a whole bar.
    await draw([manager('quiet', [move('NVDA', 'increase', { changePct: 6, weightPct: 9 }), move('META', 'reduce', { changePct: -7, weightPct: 5 })])]);
    await open('Fund quiet');
    expect(said()).toContain('+6%');
    expect(said()).not.toContain('A whole bar is');
    cleanup();
    await draw([manager('buyer', [move('NVDA', 'increase', { changePct: 6 }), move('CRWV', 'new')])]);
    await open('Fund buyer');
    expect(said()).toContain('A whole bar is a new holding.');
    cleanup();
    await draw([manager('seller', [move('NVDA', 'increase', { changePct: 6 }), move('SHOP', 'exit')])]);
    await open('Fund seller');
    expect(said()).toContain('A whole bar is a full sale.');
  });

  it('names the moves too large for a bar, and gives the true reason', async () => {
    await draw([manager('big', [
      move('NVDA', 'increase', { changePct: 6 }),
      move('MU', 'increase', { shares: 3000, sharesBefore: 1000, weightPct: 6.1 }),
      move('AMD', 'reduce', { shares: 400, sharesBefore: 1000, weightPct: 2 }),
    ])]);
    await open('Fund big');
    expect(said()).toContain('No bar: MU and AMD.');
    expect(said()).toContain('Their share count at least doubled or halved, which a share split can also do.');
    // What is held after the move, never read as the size of it.
    expect(words(today('MU'))).toContain('Added, now 6.1% of book');
    expect(words(today('AMD'))).toContain('Trimmed, now 2.0% of book');
  });

  it('does not blame the filing for a size nobody typed', async () => {
    await draw([manager('typed', [move('NVDA', 'increase'), move('CRWV', 'new')], { source: 'hand-typed', periodEnd: '2026-03-31' })]);
    await open('Fund typed');
    expect(said()).toContain('No bar: NVDA.');
    expect(said()).toContain('It was typed by hand with no size.');
    expect(said()).not.toContain('doubled or halved');
  });

  it('keeps two lines of one issuer apart, a bond beside a bond', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await draw([manager('bonds', [move('MSTR', 'new', { name: 'STRATEGY INC', shareClass: 'a bond or note' }), move('MSTR', 'exit', { name: 'STRATEGY INC', shareClass: 'a bond or note' })])]);
    await open('Fund bonds');
    expect(within(screen.getByRole('list', { name: 'Change in shares held' })).getAllByText(/STRATEGY INC/).map((name) => name.textContent)).toEqual(['STRATEGY INC', 'STRATEGY INC (2)']);
    expect(errors.mock.calls.map((call) => String(call[0])).filter((text) => text.includes('same key'))).toEqual([]);
    errors.mockRestore();
  });

  it('does not put two quarters of changes under one quarter: a manager with a filing missing says since when', async () => {
    await draw([TALLIS, manager('gap', [move('NVDA', 'increase', { changePct: 5 })], { comparedWithPeriod: '2026-03-31' })]);
    expect(said()).toContain('What changed in the quarter to 30 Sep 2026');
    expect(words(row('Fund gap'))).toMatch(/since 31 Mar/);
    expect(words(row('Fund tallis'))).not.toMatch(/since/);
  });

  it('keeps each price\'s room while it is read, so no row grows', async () => {
    const answers: Array<(closes: unknown) => void> = [];
    read.closes = new Promise((answer) => answers.push(answer));
    await draw();
    await open('Fund tallis');
    // The line's room, and the two lines the price and its move are printed on.
    const parts = (symbol: string) => [today(symbol).querySelectorAll('[data-line-room]').length, today(symbol).querySelectorAll('.text-right > .text-body, .text-right > .text-sub').length];
    const before = ['NVDA', 'SHOP'].map(parts);
    expect(before).toEqual([[1, 2], [1, 2]]);
    expect(words(today('NVDA'))).not.toContain('US$');
    await act(async () => answers.forEach((answer) => answer({ NVDA: closes(2) })));
    expect(words(today('NVDA'))).toContain('US$51.00');
    expect(['NVDA', 'SHOP'].map(parts)).toEqual(before);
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

  it('says some prices could not be read when a name joins the shared list and fails', async () => {
    const { rerender } = await draw(FIVE);
    fireEvent.click(screen.getByRole('radio', { name: 'Held by several' }));
    await act(async () => {});
    read.closes = null;
    rerender(<InvestorRadar investors={FIVE.map((inv, at) => (at < 2 ? { ...inv, moves: [...inv.moves, move('LATE', 'new')] } : inv))} themesBySlug={{}} smallCapSymbols={[]} opens={['NVDA']} />);
    await act(async () => {});
    expect(asked).toEqual(['META,NVDA', 'LATE']);
    expect(screen.getByText('Some prices could not be read just now.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again to read the prices' })).toBeTruthy();
  });

  it('says both sides of a tie', async () => {
    await draw([manager('a', [move('AMD', 'increase')]), manager('b', [move('AMD', 'reduce')])]);
    fireEvent.click(screen.getByRole('radio', { name: 'Held by several' }));
    await act(async () => {});
    expect(words(within(screen.getByRole('region', { name: 'Held by several' })).getByText('AMD').closest('li')!)).toMatch(/2 of 21 added, 1 trimmed$/);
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

  it('keeps the same holdings control when only the scroll bar takes room at 1280', async () => {
    const query = Object.assign(new EventTarget(), { matches: true });
    vi.stubGlobal('matchMedia', () => query);
    vi.stubGlobal('innerWidth', 1280);
    await draw();
    await open('Fund tallis');
    const tab = screen.getByRole('radio', { name: 'Top holdings' });
    fireEvent.click(tab);
    act(() => {
      query.matches = false;
      query.dispatchEvent(new Event('change'));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Top holdings' })).toBe(tab);
    expect(tab.getAttribute('aria-checked')).toBe('true');
    expect(document.body.style.overflow).toBe('');

    // With a visible bar both widths can be below the media query. Resizing must still change the layout.
    vi.stubGlobal('innerWidth', 1279);
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(screen.getByRole('dialog', { name: 'Fund tallis' })).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
    vi.stubGlobal('innerWidth', 1280);
    await act(async () => { window.dispatchEvent(new Event('resize')); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('region', { name: 'Fund tallis opened' })).toBeTruthy();
    expect(document.body.style.overflow).toBe('');
  });

  it('opens the one the address names, and gives way to Held by several', async () => {
    window.history.replaceState(null, '', '/investors?manager=tallis');
    await draw();
    expect(screen.getByRole('region', { name: 'Fund tallis opened' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Held by several' }));
    expect(screen.queryByRole('region', { name: 'Fund tallis opened' })).toBeNull();
  });
});
