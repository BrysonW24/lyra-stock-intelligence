// @vitest-environment jsdom
/**
 * The place on all nine kinds of evidence, beside the day's score, on Signal Radar, Ones to watch and Compare names
 * (mockups/nine-factor-beside-score-v3.html). The score leads and orders every list; the place only stands under it.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComparisonLab } from '@/components/comparison/ComparisonLab';
import { rowScore } from '@/components/places/row-score';
import { forgetPressedForTests } from '@/components/places/usePlaces';
import { RadarList } from '@/components/radar/RadarList';
import { SimpleSetups } from '@/components/simple/SimpleSetups';
import { demoDashboardData } from '@/lib/demo-data';
import type { Factor } from '@/lib/research/factors';
import type { Places } from '@/lib/research/places';
import type { DashboardData, SignalRow } from '@/types/scanner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: () => new Promise(() => {}) }));

const ALL: Factor[] = ['technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside'];
const PLACES: Places = {
  day: '2026-12-31',
  of: { recovery: 97, 'six-month': 98, 'three-year': 96 },
  view: null,
  companies: {
    TOP: { missing: ['insiders', 'awards', 'chain', 'theme'], at: { recovery: 42, 'six-month': 18, 'three-year': 6 }, points: { recovery: 90, 'six-month': 75, 'three-year': 77 } },
    MID: { missing: [], at: { recovery: 80, 'six-month': 71, 'three-year': 50 }, points: { recovery: 100, 'six-month': 100, 'three-year': 100 } },
    THIN: { missing: ['funds', 'awards', 'chain', 'theme', 'news'], at: { recovery: 2, 'six-month': 1, 'three-year': 3 }, points: { recovery: 80, 'six-month': 64, 'three-year': 70 } },
    NONE: { missing: ALL, at: {}, points: { recovery: 0, 'six-month': 0, 'three-year': 0 } },
  },
};
const base = demoDashboardData.signals[0]!;
const signal = (symbol: string, score: number, extra: Partial<SignalRow> = {}): SignalRow => ({
  ...base, symbol, companyName: `${symbol} Inc`, score, scoreDelta: 9, status: 'strong_setup', sample: false, close: 52.3, priceChange1d: 2.4,
  priceDay: '2026-12-31', priceFinal: true, scoredOn: 'daily', scoredDay: '2026-12-31', volumeRatio: 2, lastUpdated: '2026-12-31T21:05:00Z',
  dailyComparison: { symbol, from: '2026-12-30', to: '2026-12-31' } as SignalRow['dailyComparison'], ...extra,
});
const SIGNALS = [signal('TOP', 91), signal('MID', 84), signal('THIN', 78), signal('NONE', 71), signal('GONE', 66)];
const account = (signals: SignalRow[]): DashboardData => ({ ...demoDashboardData, mode: 'supabase', generatedFrom: 'supabase', signals, watchlist: [], portfolio: [] }) as DashboardData;

const radar = (places?: Promise<Places | null>, signals = SIGNALS) =>
  render(<RadarList signals={signals} groups={{}} portfolioSymbols={[]} watchlistSymbols={[]} solo={false} mode="supabase" readAt="2026-12-31T21:05:00Z" readToday={false} places={places} />);
const order = () => [...document.querySelectorAll('li > button .truncate')].map((name) => name.textContent);
const row = (symbol: string) => screen.getByText(symbol, { selector: '.truncate' }).closest('li') as HTMLElement;
const place = (symbol: string) => row(symbol).querySelector('[data-place]');
const settled = () => act(async () => {});
const saves = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-01T02:00:00Z'), toFake: ['Date'] });
  installMemoryStorage();
  forgetPressedForTests();
  window.history.replaceState(null, '', '/radar');
  saves.mockReset().mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (url === '/api/preferences' ? saves(JSON.parse(String(init?.body))) : Promise.reject(new Error('no network in this test')))));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a Signal Radar row', () => {
  it('leads with the score and its change, keeps the price and the move, and puts the place under them', async () => {
    radar(Promise.resolve(PLACES));
    await settled();
    const top = row('TOP');
    expect(within(top).getByText('91').className).toContain('font-semibold');
    expect(within(top).getByText('+9 pts').className).toContain('text-positive');
    expect(top.querySelector('[data-quote]')!.textContent).toBe('US$52.30 +2.4% Thu');
    expect(place('TOP')!.textContent).toContain('18th of 98 · 75 of 100 read');
    // The whole row is one press, the place included.
    expect(place('TOP')!.closest('button')).toBe(within(top).getByRole('button'));
  });

  it('draws nine squares, filled for a kind that was read, and says the count', async () => {
    radar(Promise.resolve(PLACES));
    await settled();
    const mark = within(place('TOP') as HTMLElement).getByRole('img', { name: '5 of 9 kinds read' });
    expect([...mark.children].map((square) => square.getAttribute('data-square'))).toEqual(['read', 'read', 'read', 'not', 'not', 'not', 'not', 'read', 'read']);
    expect(within(place('MID') as HTMLElement).getByRole('img', { name: '9 of 9 kinds read' })).toBeTruthy();
  });

  it('says a place on four kinds or fewer can move a lot, and says it of no other', async () => {
    radar(Promise.resolve(PLACES));
    await settled();
    expect(place('THIN')!.querySelector('[data-thin]')!.textContent).toContain('4 of 9 kinds read.');
    expect(document.querySelectorAll('[data-thin]')).toHaveLength(1);
  });

  it('gives no place where there is none, and claims nothing of a company the ranking does not hold', async () => {
    radar(Promise.resolve(PLACES));
    await settled();
    expect(place('NONE')!.textContent).toContain('Not placed yet · nothing read');
    expect(place('GONE')!.textContent).toContain('Not placed yet');
    expect(place('GONE')!.textContent).not.toContain('read');
    expect(place('GONE')!.querySelector('svg')).toBeNull();
  });

  it('never puts the list in order of place, whichever horizon is pressed', async () => {
    radar(Promise.resolve(PLACES));
    await settled();
    const before = order();
    expect(before).toEqual(['TOP', 'MID', 'THIN', 'NONE', 'GONE']);
    for (const [name, said] of [['Recovery', '42nd of 97 · 90 of 100 read'], ['3 years', '6th of 96 · 77 of 100 read'], ['6 months', '18th of 98 · 75 of 100 read']] as const) {
      fireEvent.click(screen.getByRole('radio', { name }));
      expect(place('TOP')!.textContent).toContain(said);
      expect(order()).toEqual(before);
    }
    await settled();
  });

  it('keeps an empty line while the places are read, so no row moves, with every score already there', () => {
    radar(new Promise(() => {}));
    expect(place('TOP')!.getAttribute('data-place')).toBe('waiting');
    expect(place('TOP')!.className).toContain('h-[20px]');
    expect(within(row('TOP')).getByText('91')).toBeTruthy();
  });

  it('says so when the places did not load, offers another try, and keeps the scores', async () => {
    radar(Promise.resolve(null));
    await settled();
    expect(screen.getByRole('alert').textContent).toContain('The places did not load');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(within(row('TOP')).getByText('91')).toBeTruthy();
    expect(document.querySelector('[data-place]')).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'How far ahead' })).toBeNull();
  });

  it('has no switch and no place on a copy of Lyra with no scan of its own, nor on an example beside real rows', async () => {
    radar(undefined);
    expect(screen.queryByText('Place on all nine')).toBeNull();
    expect(document.querySelector('[data-place]')).toBeNull();
    cleanup();
    radar(Promise.resolve(PLACES), [...SIGNALS, signal('XMPL', 40, { sample: true })]);
    await settled();
    expect(place('XMPL')).toBeNull();
    expect(row('XMPL').textContent).not.toContain('40');
  });

  it('dates the places by the scores in them', async () => {
    const { container } = radar(Promise.resolve(PLACES));
    await settled();
    expect(container.textContent).toContain('Places: Thu 31 Dec');
  });
});

describe('the choice of horizon', () => {
  const on = () => screen.getAllByRole('radio').find((choice) => choice.getAttribute('aria-checked') === 'true')!.textContent;

  it('starts on six months, and on the kept one for an account that has chosen', async () => {
    radar(Promise.resolve(PLACES));
    await settled();
    expect(on()).toBe('6 months');
    cleanup();
    radar(Promise.resolve({ ...PLACES, view: 'three-year' }));
    await settled();
    expect(on()).toBe('3 years');
  });

  it('is saved by itself, and holds on the next screen though that was read before it was pressed', async () => {
    radar(Promise.resolve({ ...PLACES, view: 'three-year' }));
    await settled();
    fireEvent.click(screen.getByRole('radio', { name: 'Recovery' }));
    await settled();
    expect(saves.mock.calls).toEqual([[{ placeView: 'recovery' }]]);
    cleanup();
    render(<SimpleSetups data={account(SIGNALS)} places={Promise.resolve({ ...PLACES, view: 'three-year' })} />);
    await settled();
    expect(on()).toBe('Recovery');
  });

  it('keeps the last of two quick presses, in the order they were pressed', async () => {
    const answers: (() => void)[] = [];
    saves.mockImplementation(() => new Promise((resolve) => answers.push(() => resolve(new Response(JSON.stringify({ ok: true }))))));
    radar(Promise.resolve(PLACES));
    await settled();
    fireEvent.click(screen.getByRole('radio', { name: 'Recovery' }));
    fireEvent.click(screen.getByRole('radio', { name: '3 years' }));
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(saves.mock.calls).toEqual([[{ placeView: 'recovery' }]]);
    answers[0]!();
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(saves.mock.calls[1]).toEqual([{ placeView: 'three-year' }]);
    answers[1]!();
    await settled();
    expect(on()).toBe('3 years');
  });

  it('says when it was not saved, and stays on what was pressed', async () => {
    saves.mockImplementation(async () => new Response('{}', { status: 500 }));
    radar(Promise.resolve(PLACES));
    await settled();
    fireEvent.click(screen.getByRole('radio', { name: 'Recovery' }));
    expect(await screen.findByText('This choice was not saved.')).toBeTruthy();
    expect(on()).toBe('Recovery');
  });

  it('is kept on the device with nobody signed in, without a word, and without a message schedule nobody chose', async () => {
    saves.mockImplementation(async () => new Response('{}', { status: 401 }));
    radar(Promise.resolve(PLACES));
    await settled();
    fireEvent.click(screen.getByRole('radio', { name: '3 years' }));
    await settled();
    expect(screen.queryByText('This choice was not saved.')).toBeNull();
    expect(window.localStorage.getItem('lyra.preferences.v1')).toBeNull();
    // The next visit: a new tab, and no account to say otherwise.
    cleanup();
    forgetPressedForTests();
    radar(Promise.resolve(PLACES));
    await settled();
    expect(on()).toBe('3 years');
  });
});

describe('Ones to watch on Home', () => {
  const draw = (places?: Promise<Places | null>) => render(<SimpleSetups data={account(SIGNALS)} places={places} />);

  it('puts the place under the reasons, inside the one link, with the switch under the names', async () => {
    const { container } = draw(Promise.resolve(PLACES));
    await settled();
    const link = screen.getAllByRole('link').find((a) => a.getAttribute('href') === '/tickers/TOP')!;
    expect(link.textContent).toContain('18th of 98 · 75 of 100 read');
    const [reasons, line] = [link.querySelector('[data-reasons]')!, link.querySelector('[data-place]')!];
    expect(reasons.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Recovery' }));
    expect(link.textContent).toContain('42nd of 97');
    expect(container.textContent).toContain('Places: Thu 31 Dec');
    await settled();
  });

  it('keeps its names, scores and way to the radar when the places did not load', async () => {
    draw(Promise.resolve(null));
    await settled();
    expect(screen.getByRole('alert').textContent).toContain("Today's scores are still here.");
    expect(screen.getByRole('link', { name: /Open radar/ })).toBeTruthy();
    expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === '/tickers/TOP')).toBe(true);
  });

  it('is the card without them on a copy with no scan of its own', () => {
    draw();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(document.querySelector('[data-home-places], [data-place]')).toBeNull();
  });
});

describe('Compare names', () => {
  const held = (...symbols: string[]) => symbols.map((symbol) => ({ symbol })) as DashboardData['portfolio'];
  const draw = async (places?: Promise<Places | null>, ...symbols: string[]) => {
    const view = render(<ComparisonLab data={{ ...account(SIGNALS), portfolio: held(...symbols) }} places={places} />);
    await settled();
    return view;
  };
  const listed = () => within(screen.getByRole('list', { name: 'Place of each name' })).getAllByRole('listitem').map((item) => item.textContent);

  it('shows the score in the open, then each place with everything that was not read, whatever the horizon counts', async () => {
    await draw(Promise.resolve(PLACES), 'TOP', 'MID');
    const score = within(screen.getByRole('region', { name: 'Score' }));
    expect(score.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['Score', 'Change in score']);
    expect(listed()[0]).toContain('18th of 98');
    expect(listed()[0]).toContain('75 of 100 read');
    expect(listed()[0]).toContain('Missing: insiders, US contracts, supply chain, theme.');
    expect(listed()[1]).toContain('Nothing is missing.');
    // Recovery counts none of insiders, US contracts or supply chain, and they are still named.
    fireEvent.click(screen.getByRole('radio', { name: 'Recovery' }));
    expect(listed()[0]).toContain('42nd of 97');
    expect(listed()[0]).toContain('Missing: insiders, US contracts, supply chain, theme.');
    await settled();
  });

  it('leaves the other signals one tap down, and the score in one place', async () => {
    await draw(Promise.resolve(PLACES), 'TOP', 'MID');
    expect(screen.queryByRole('region', { name: 'Scores and signals' })).toBeNull();
    const signals = within(screen.getByRole('region', { name: 'Signals' }));
    expect(signals.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['Momentum (RSI)', 'Trend (MACD)']);
  });

  it('says so when the places did not load, and keeps the scores', async () => {
    await draw(Promise.resolve(null), 'TOP', 'MID');
    expect(screen.getByRole('alert').textContent).toContain('The places did not load');
    expect(screen.getByRole('region', { name: 'Score' }).textContent).toContain('91');
  });

  it('does not say a name is unread when the ranking does not hold it', async () => {
    await draw(Promise.resolve(PLACES), 'TOP', 'GONE');
    expect(listed()[1]).toContain('Not placed yet');
    expect(listed()[1]).not.toMatch(/Missing|read/);
  });
});

describe('the score on a row', () => {
  it('gives a change only where two scores can be set side by side', () => {
    expect(rowScore(signal('A', 84), 'supabase')).toEqual({ value: '84', sub: '+9 pts', tone: 'up' });
    expect(rowScore(signal('A', 84, { scoreDelta: -1 }), 'supabase')).toEqual({ value: '84', sub: '-1 pt', tone: 'down' });
    expect(rowScore(signal('A', 84, { scoreDelta: 0 }), 'supabase')).toEqual({ value: '84', sub: 'no change', tone: 'flat' });
    expect(rowScore(signal('A', 84, { scoreDelta: Number.NaN }), 'supabase')).toEqual({ value: '84', sub: 'first scan', tone: 'flat' });
    expect(rowScore(signal('A', 84, { dailyComparison: null }), 'supabase')).toEqual({ value: '84', sub: 'not compared', tone: 'flat' });
    expect(rowScore(signal('A', Number.NaN), 'supabase')).toEqual({ value: '-', sub: 'no score yet', tone: 'flat' });
  });
  it("shows a made-up score only where examples are the whole list", () => {
    expect(rowScore(signal('A', 84, { sample: true }), 'supabase')).toEqual({ value: '-', tone: 'flat' });
    expect(rowScore(signal('A', 84, { sample: true }), 'demo')).toMatchObject({ value: '84', sub: '+9 pts' });
  });
});
