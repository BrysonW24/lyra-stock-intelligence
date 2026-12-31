// @vitest-environment jsdom
/**
 * Radar's own daily scores at thirty New York closes, put back through the page: the order, the filters, the way back
 * from an opened name, and every name that joined or left the top eight.
 *
 * Nothing kept these scores at the time. The app worked them out again on 31 December from the closes it had then,
 * with the rule the list uses (`buildScoreHistory`). `radar_score_days` keeps them from the day it is switched on.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpTheListBody } from '@/components/radar/UpTheList';
import { CLOSES, COVER, TOP, upTheList } from '@/lib/market/up-the-list';
import saved from '@/lib/market/__tests__/fixtures/radar-30-daily.json';
import { STRONG_SCORE, WATCH_SCORE } from '@/lib/score-bands';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';
import { drawRadar, expected, listed, radar, replayOf, type Saved, type Scored } from './replay';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/radar',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('@/lib/use-company-tiers', () => ({ useCompanyTiers: () => ({ tiers: new Map(), usdPer: {} }) }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => ({}) }));

beforeEach(() => {
  installMemoryStorage();
  window.history.replaceState(null, '', '/radar');
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('no network in this test'))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { symbols, sessions } = saved as Saved;
const { scoredIn, rowsOf, windows, historyOf } = replayOf(symbols, sessions);
const everyDay = sessions.map((session) => [session.day, session] as const);

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 60)); });
const choose = (name: string) => fireEvent.click(within(document.querySelector<HTMLElement>('[aria-label="Which names"]')!).getByText(name));
/** Every name the page lists now. With no match, Show all is the way out of the filter, so it is left alone. */
const wholeList = () => {
  const more = listed().length > 0 && screen.queryByText(/^Show all \d+$/);
  if (more) fireEvent.click(more);
  return listed();
};
const rowButton = (symbol: string) => screen.getByText(symbol, { selector: 'li > button .truncate' }).closest('button')!;

const strong = ({ score }: Scored) => score >= STRONG_SCORE;
const forming = ({ score }: Scored) => score >= WATCH_SCORE && score < STRONG_SCORE;

describe('the list, over 30 closes of its own daily scores', () => {
  it.each(everyDay)('puts every name in its place on %s, whichever way the scan listed them', (_day, session) => {
    const order = expected(scoredIn(session));
    expect(radar(rowsOf(session, 'daily'))).toEqual(order);
    expect(radar(rowsOf(session, 'daily').reverse())).toEqual(order);
  }, 30_000);

  it('says the order is the daily score', () => {
    drawRadar(rowsOf(sessions.at(-1)!, 'daily'));
    expect(screen.getByText('Ordered by the score from daily closes.')).toBeTruthy();
    expect(document.querySelector('[data-order-words]')!.textContent).not.toContain('hourly');
  });

  it.each(everyDay)('keeps the same places under each filter on %s', (_day, session) => {
    const scored = scoredIn(session);
    drawRadar(rowsOf(session, 'daily').reverse());
    choose('Strong');
    expect(wholeList()).toEqual(expected(scored.filter(strong)));
    choose('Forming');
    expect(wholeList()).toEqual(expected(scored.filter(forming)));
    choose('All');
    expect(wholeList()).toEqual(expected(scored));
  }, 30_000);
});

describe('back to the list from an opened name', () => {
  const session = sessions.at(-1)!;
  const order = expected(scoredIn(session));

  it.each([['first', 0], ['seventh', 6], ['last', order.length - 1]] as const)('lands on the %s name, with every place as it was', async (_which, at) => {
    drawRadar(rowsOf(session, 'daily'));
    expect(wholeList()).toEqual(order);
    fireEvent.click(rowButton(order[at]!));
    await settle();
    const opened = screen.getByRole('group', { name: new RegExp(`^Why ${order[at]!.replace('.', '\\.')} scored`) });
    fireEvent.click(within(opened).getByRole('button', { name: /back/i }));
    await settle();
    expect(listed()).toEqual(order);
    expect(document.activeElement).toBe(rowButton(order[at]!));
  });

  it('keeps the filter it was opened under', async () => {
    const kept = expected(scoredIn(session).filter(forming));
    expect(kept.length).toBeGreaterThan(1);
    drawRadar(rowsOf(session, 'daily'));
    choose('Forming');
    expect(wholeList()).toEqual(kept);
    fireEvent.click(rowButton(kept.at(-1)!));
    await settle();
    fireEvent.click(within(screen.getByRole('group', { name: /^Why / })).getByRole('button', { name: /back/i }));
    await settle();
    expect(listed()).toEqual(kept);
    expect(document.activeElement).toBe(rowButton(kept.at(-1)!));
  });
});

describe('the top eight, over every five of those closes in a row', () => {
  it.each(windows.map((window) => [window.at(-1)!.day, window] as const))('names all that joined and left to %s', (_day, window) => {
    const history = historyOf(window);
    const whole = history.filter(({ days }) => days.length === CLOSES);
    expect(whole.length).toBeGreaterThanOrEqual(COVER * history.length);
    const list = upTheList([...history].reverse())!;
    expect([list.ranked, list.of]).toEqual([whole.length, history.length]);

    const eights = window.map((_, i) => expected(whole.map(({ symbol, days }) => ({ symbol, score: days[i]!.score }))).slice(0, TOP));
    expect(new Set(list.names.map(({ symbol }) => symbol))).toEqual(new Set(eights.flat()));
    for (const { symbol, places } of list.names) expect(places).toEqual(eights.map((eight) => eight.indexOf(symbol) + 1 || null));

    const [first, last] = [eights[0]!, eights.at(-1)!];
    const kind = (which: string) => list.changes.filter((one) => one.kind === which).map(({ symbol }) => symbol).sort();
    expect(kind('joined')).toEqual(last.filter((symbol) => !first.includes(symbol)).sort());
    expect(kind('left')).toEqual(first.filter((symbol) => !last.includes(symbol)).sort());

    render(<UpTheListBody list={list} />);
    expect(screen.getByText(`Ranked ${list.ranked} of ${list.of} names, the same ones at every close.`)).toBeTruthy();
    for (const { symbol, from, to } of list.changes) expect(document.querySelector('[data-why-moved]')!.textContent).toContain(`${symbol} (${from} to ${to}`);
  });
});
