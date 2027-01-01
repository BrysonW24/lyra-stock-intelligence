// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on New listings: the phone's Recent or Upcoming, the table's status, sector and
 * order, and its heading sort stay with the page's entry in the browser's history, so Back from a listing's page finds
 * the list as it was left. "Back" is the page mounted again on the same entry, and "a link" is a new entry, as in
 * back-keeps-choice.test.tsx.
 */
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListingRuns } from '@/components/ipos/useListingRuns';

// No daily close is read here, so a listing is a row. The laptop test gives one listing its closes, to have a chart to open.
const closes = vi.hoisted(() => ({ read: { status: 'failed', runs: {} } as ListingRuns }));
vi.mock('@/components/ipos/useListingRuns', () => ({ useListingRuns: () => closes.read }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/ipos' }));

import { IpoExplorer } from '@/components/ipos/IpoExplorer';
import { getIpos, type IpoCompany } from '@/lib/ipos';

const startAt = (address: string) => window.history.replaceState(null, '', address);
beforeEach(() => startAt('/ipos'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  closes.read = { status: 'failed', runs: {} };
  startAt('/');
});

const page = <IpoExplorer ipos={getIpos()} source="live" updatedAt="2026-12-09T00:00:00Z" />;
const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;
function leaveAndComeBack(view: ReactElement) {
  cleanup();
  return render(view);
}
const followALink = () => window.history.pushState({ __NA: true }, '', '/ipos');
const checked = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked') === 'true';
/** The table's three selects, in the order the page draws them: status, sector, order. */
const selects = () => [...document.querySelectorAll('select')].map((select) => select.value);
const choose = (place: number, value: string) => fireEvent.change(document.querySelectorAll('select')[place]!, { target: { value } });

describe('New listings, on Back', () => {
  it('is on the phone\'s tab left, and on Recent for a reader who follows a link', () => {
    render(page);
    expect(checked('Recent')).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Upcoming' }));
    expect(kept()).toMatchObject({ 'ipos.tab': 'upcoming' });

    leaveAndComeBack(page);
    expect(checked('Upcoming')).toBe(true);

    cleanup();
    followALink();
    render(page);
    expect(checked('Recent')).toBe(true);
  });

  it('keeps the table\'s status, sector and order', () => {
    render(page);
    const sector = getIpos()[0]!.category;
    expect(selects()).toEqual(['all', 'all', 'ipoDate']);
    choose(0, 'recent');
    choose(1, sector);
    choose(2, 'proceedsUsdM');
    expect(kept()).toMatchObject({ 'ipos.status': 'recent', 'ipos.sector': sector, 'ipos.sort': 'proceedsUsdM' });

    leaveAndComeBack(page);
    expect(selects()).toEqual(['recent', sector, 'proceedsUsdM']);
  });

  it('keeps the order set from a column\'s heading', () => {
    render(page);
    const heading = () => screen.getByRole('button', { name: /^Sort by IPO Date/ });
    fireEvent.click(heading());
    expect(heading().getAttribute('aria-label')).toBe('Sort by IPO Date, currently ascending');
    leaveAndComeBack(page);
    expect(heading().getAttribute('aria-label')).toBe('Sort by IPO Date, currently ascending');
  });

  it('keeps the choices through a listing opened beside the list on a laptop, which writes the address', () => {
    // An example listing with its closes: every weekday from its first day, 20 then 25.60 on the last.
    vi.useFakeTimers({ now: new Date('2026-12-27T07:00:00Z'), toFake: ['Date'] });
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const example: IpoCompany = {
      ...getIpos()[0]!, symbol: 'TSTA', companyName: 'Example Robotics', category: 'uncategorised', status: 'recent', ipoDate: '2026-10-15', exchange: 'NYSE', offerPrice: 17,
      valuationUsdM: Number.NaN, proceedsUsdM: Number.NaN, returnSinceIpoPct: undefined, revenueGrowthPct: undefined, revenueTtmUsdM: undefined,
      netIncomeUsdM: undefined, profitable: null, currentPrice: undefined, firstDayClosePct: undefined, sharesOfferedM: Number.NaN,
    };
    const days: string[] = [];
    for (let at = Date.parse('2026-10-15T00:00:00Z'); at <= Date.parse('2026-12-24T00:00:00Z'); at += 86_400_000) {
      if (new Date(at).getUTCDay() % 6 !== 0) days.push(new Date(at).toISOString().slice(0, 10));
    }
    closes.read = { status: 'read', runs: { TSTA: { currency: 'USD', move: 28, points: days.map((date, at) => ({ date, value: at === days.length - 1 ? 25.6 : 20 })) } } };
    const laptop = <IpoExplorer ipos={[example]} source="live" updatedAt="2026-12-26T00:00:00Z" />;

    render(laptop);
    choose(0, 'recent');
    expect(kept()).toMatchObject({ 'ipos.status': 'recent' });
    const chart = within(screen.getByRole('list', { name: 'Recent listings, charted' })).getByText('TSTA').closest('li')!;
    fireEvent.click(chart.querySelector('button')!);
    // The page wrote the address and cleared the entry. The choices are back once it has drawn.
    expect(window.location.search).toBe('?open=TSTA');
    expect(kept()).toMatchObject({ 'ipos.status': 'recent' });

    leaveAndComeBack(laptop);
    expect(selects()[0]).toBe('recent');
    expect(screen.getByRole('region', { name: 'TSTA opened' })).toBeTruthy();
  });

  it('ignores a kept sector no listing here is in, and a status or order the page does not have', () => {
    window.history.replaceState({ lyraKept: { 'ipos.sector': 'toString', 'ipos.status': 'cancelled', 'ipos.sort': 'constructor', 'ipos.tab': 'all' } }, '', '/ipos');
    render(page);
    expect(selects()).toEqual(['all', 'all', 'ipoDate']);
    expect(checked('Recent')).toBe(true);
  });
});
