// @vitest-environment jsdom
/** New listings with prices, as explore-ipos-v3.html draws it: when each listed, a small chart each since its first close, and one opened. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';

const { asked, read } = vi.hoisted(() => ({ asked: [] as string[], read: { closes: null as unknown, wait: false } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/ipos' }));
vi.mock('@/components/SourceFavicon', () => ({ SourceFavicon: () => null }));
vi.mock('@/lib/request-holding-closes', () => ({
  requestHoldingCloses: (key: string) => {
    asked.push(key);
    return read.wait ? new Promise(() => {}) : Promise.resolve(read.closes);
  },
}));

import { IpoExplorer } from '@/components/ipos/IpoExplorer';
import { ListingPrice } from '@/components/ipos/ListingPrice';
import { listingRun } from '@/components/ipos/listing-run';
import { getIpos, type IpoCompany } from '@/lib/ipos';

/** Every weekday from a day to Thu 24 Dec 2026, oldest first. */
const weekdays = (from: string, to = '2026-12-24') => {
  const days: string[] = [];
  for (let at = Date.parse(`${from}T00:00:00Z`); at <= Date.parse(`${to}T00:00:00Z`); at += 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0) days.push(day.toISOString().slice(0, 10));
  }
  return days;
};
/** First close 20, flat, and the last close moved from it by `percent`. */
const since = (from: string, percent: number) => {
  const dates = weekdays(from);
  return { dates, closes: dates.map((_, at) => (at > 0 && at === dates.length - 1 ? 20 * (1 + percent / 100) : 20)), lastDayFinished: true };
};

const listing = (symbol: string, ipoDate: string, patch: Partial<IpoCompany> = {}): IpoCompany => ({
  ...getIpos()[0]!, symbol, companyName: `${symbol} Robotics`, category: 'uncategorised', status: 'recent', ipoDate, exchange: 'NYSE', offerPrice: 17,
  valuationUsdM: Number.NaN, proceedsUsdM: Number.NaN, returnSinceIpoPct: undefined, revenueGrowthPct: undefined, revenueTtmUsdM: undefined,
  netIncomeUsdM: undefined, profitable: null, currentPrice: undefined, firstDayClosePct: undefined, sharesOfferedM: Number.NaN, ...patch,
});
const IPOS = [
  listing('DWN', '2026-10-01'),
  listing('UPP', '2026-10-15'),
  listing('TOP', '2026-11-19'),
  listing('NEW', '2026-12-22'),
  listing('NIL', '2026-12-10'),
  listing('SHL', '2026-11-02', { companyName: 'Shell Acquisition Corp' }),
  listing('OLD', '2026-06-03'),
  listing('SOON', '2027-01-12', { status: 'upcoming' }),
];
const CLOSES: ClosesBySymbol = {
  DWN: since('2026-10-01', -12), UPP: since('2026-10-15', 28), TOP: since('2026-11-19', 41), NEW: since('2026-12-22', 6), NIL: null, SHL: since('2026-11-02', 55), OLD: since('2026-06-03', 3),
};

const draw = async (ipos = IPOS) => {
  const drawn = render(<IpoExplorer ipos={ipos} source="live" updatedAt="2026-12-26T00:00:00Z" />);
  await act(async () => {});
  return drawn;
};
const charts = () => screen.queryByRole('list', { name: 'Recent listings, charted' });
const tileNames = () => within(charts()!).getAllByRole('listitem').map((tile) => tile.querySelector('.text-sub')!.textContent);
const tile = (symbol: string) => within(charts()!).getByText(symbol).closest('li')!;
const rowNames = () => within(screen.getByRole('list', { name: 'Listing rows' })).queryAllByRole('link').map((row) => row.getAttribute('href')!.replace('/ipos/', ''));
const said = () => document.body.textContent!.replace(/\u00a0/g, ' ');

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T07:00:00Z'), toFake: ['Date'] });
  asked.length = 0;
  Object.assign(read, { closes: CLOSES, wait: false });
  window.history.replaceState(null, '', '/ipos');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what a company has done since it listed', () => {
  it('starts at the first close, and leaves out a day still trading', () => {
    const run = listingRun('AAA', '2026-12-21', { dates: ['2026-12-21', '2026-12-22', '2026-12-23'], closes: [20, 25, 90], lastDayFinished: false })!;
    expect(run.points.map((point) => point.value)).toEqual([20, 25]);
    expect(run.move).toBeCloseTo(25);
    expect(listingRun('AAA', '2026-12-23', { dates: ['2026-12-23'], closes: [20] })!.move).toBeNull();
    expect(listingRun('AAA', '2026-12-23', { dates: ['2026-12-23'], closes: [20], lastDayFinished: false })).toBeNull();
  });

  it('is nothing at all where the closes are not its own: older than the listing, or starting long after it', () => {
    const closes = (from: string) => ({ dates: weekdays(from), closes: weekdays(from).map(() => 20) });
    expect(listingRun('AAA', '2026-11-19', closes('2026-01-02'))).toBeNull();
    expect(listingRun('AAA', '2026-11-19', closes('2026-12-07'))).toBeNull();
    // The day itself, a few days early or a week late are the same listing.
    for (const from of ['2026-11-16', '2026-11-19', '2026-11-26']) expect(listingRun('AAA', '2026-11-19', closes(from)), from).not.toBeNull();
    expect(listingRun('AAA', 'not a day', closes('2026-11-19'))).toBeNull();
  });
});

describe('the charts', () => {
  it('puts the best first, each with its change, its close, its day and a line from its first close', async () => {
    await draw();
    expect(screen.getByRole('heading', { name: 'Best first' })).toBeTruthy();
    // A blank-cheque shell comes after every company, so it is behind Show all here.
    expect(tileNames()).toEqual(['TOP', 'UPP', 'NEW', 'DWN']);
    expect(tile('TOP').textContent).toContain('+41.0%');
    expect(tile('TOP').textContent).toContain('US$28.20');
    expect(tile('TOP').textContent).toContain('+41.0% Thu');
    expect(tile('TOP').querySelector('[data-line]')!.getAttribute('data-line')).toBe('up');
    expect(tile('DWN').querySelector('[data-line]')!.getAttribute('data-line')).toBe('down');
    expect(tile('TOP').querySelector('a')!.getAttribute('href')).toBe('/ipos/TOP');
    // Under five closes: words and no line.
    expect(tile('NEW').querySelector('svg')).toBeNull();
    expect(tile('NEW').textContent).toContain('3 closes so far');
    // One read for all of them, and none for a company that has not listed.
    expect(asked).toEqual(['DWN,NEW,NIL,SHL,TOP,UPP']);
  });

  it('dates each return by its own finished closes in the tiles, header, summary and table', async () => {
    read.closes = {
      ...CLOSES,
      NEW: { dates: ['2026-12-22', '2026-12-23', '2026-12-24'], closes: [20, 30, 90], lastDayFinished: false },
    };
    const { container } = await draw();
    expect(within(tile('NEW')).getByText(/To 23 Dec/)).toBeTruthy();
    expect(within(tile('TOP')).getByText('To 24 Dec')).toBeTruthy();
    expect(screen.getByText('Best since its first close: NEW, +50.0% · To 23 Dec')).toBeTruthy();
    const summary = container.querySelector('details section.grid')!;
    expect(summary.textContent).toContain('Best since first closeNEW+50.0%To 23 Dec');
    expect(summary.textContent).toContain('Worst since first closeDWN-12.0%To 24 Dec');
    const cells = (symbol: string) => container.querySelector<HTMLAnchorElement>(`[data-ipo-table] a[href="/ipos/${symbol}"]`)!.closest('tr')!.cells;
    expect(cells('NEW')[6]!.textContent).toContain('To 23 Dec');
    expect(cells('TOP')[6]!.textContent).toContain('To 24 Dec');
    expect(cells('NIL')[6]!.textContent).toBe('-');
  });

  it('never dates a stored return by the calendar read when its closing day is missing', async () => {
    read.closes = {};
    await draw([listing('NIL', '2026-12-10', { returnSinceIpoPct: 7 })]);
    const list = within(screen.getByRole('list', { name: 'Listing rows' }));
    expect(list.getByText('End date unavailable')).toBeTruthy();
    expect(list.queryByText('To 26 Dec')).toBeNull();
  });

  it('keeps a listing with no closes as a row, and shows the rest on Show all, the older ones under Earlier', async () => {
    await draw();
    expect(rowNames()).toEqual(['NIL']);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(tileNames()).toEqual(['TOP', 'UPP', 'NEW', 'DWN', 'SHL']);
    expect(tile('SHL').textContent).toContain('SPAC');
    expect(rowNames()).toEqual(['NIL', 'OLD']);
    expect(screen.getByText('Earlier')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
  });

  it('gives the calendar order back from Sort, and says so over the charts', async () => {
    await draw();
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }));
    expect(within(screen.getByRole('group', { name: 'Sort by' })).getByRole<HTMLInputElement>('radio', { name: 'Return since listing' }).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Newest first' }));
    expect(screen.getByRole('heading', { name: 'Newest first' })).toBeTruthy();
    expect(tileNames()).toEqual(['NEW', 'TOP', 'UPP', 'DWN']);
  });

  it('gives a wide screen the rest of the charts', async () => {
    await draw();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 5 charts' }));
    expect(tileNames()).toEqual(['TOP', 'UPP', 'NEW', 'DWN', 'SHL']);
    expect(screen.queryByRole('button', { name: /charts$/ })).toBeNull();
  });

  it('holds their room while the closes are read, with no name in an order that would change', async () => {
    read.wait = true;
    await draw();
    expect(screen.getByRole('region', { name: 'Since each first close' }).getAttribute('aria-busy')).toBe('true');
    expect(charts()).toBeNull();
    expect(rowNames()).toEqual([]);
    expect(said()).not.toContain('Return column is empty');
    // The line for the best, the two over the charts and the one under them are there before their words are.
    expect(screen.getByRole('region', { name: 'Recent listings' }).textContent).toMatch(/\u00a0$/);
    expect(document.querySelectorAll('[data-tiles-outline] p')).toHaveLength(3);
  });

  it('is the plain list when nothing could be read, and says why there is no return', async () => {
    read.closes = null;
    await draw();
    expect(charts()).toBeNull();
    expect(document.querySelector('[data-date-dot]')).toBeNull();
    expect(rowNames()).toEqual(['NEW', 'NIL', 'TOP', 'UPP', 'DWN']);
    expect(said()).toContain('The daily closes could not be read just now, so the Return column is empty.');
    // A phone has no Return column, so it has words of its own beside the button.
    const again = screen.getByRole('button', { name: 'Try again to read the prices' });
    const phone = screen.getByText('The daily closes could not be read just now.');
    expect(phone.className).toContain('md:hidden');
    expect(phone.className).not.toContain('max-md:hidden');
    expect(phone.parentElement!.contains(again)).toBe(true);
  });

  it('fills the table with the same change, and says what it is measured from', async () => {
    await draw();
    const cells = [...document.querySelectorAll('tbody tr')].map((row) => row.textContent!);
    expect(cells.find((words) => words.includes('TOP Robotics'))).toContain('+41.0%');
    // The offer price is printed as the calendar gives it. Nothing is measured from it: 28.20 on 17 would be +65.9%.
    expect(said()).not.toContain('65.9');
    expect(said()).not.toContain('Return column is empty');
  });
});

describe('when they listed', () => {
  it('marks each first close on its day, green, red or grey, and names the best company', async () => {
    await draw([...IPOS, listing('DAY', '2026-12-24')]);
    cleanup();
    read.closes = { ...CLOSES, DAY: since('2026-12-24', 0) };
    await draw([...IPOS, listing('DAY', '2026-12-24')]);
    const card = within(screen.getByRole('region', { name: 'Recent listings' }));
    expect(card.getByText('7')).toBeTruthy();
    // The shell rose more, and is not a company.
    expect(card.getByText('Best since its first close: TOP, +41.0% · To 24 Dec')).toBeTruthy();
    const colour = (name: string) => document.querySelector(`[data-date-dot="${name}"]`)!.className.match(/bg-\S+/)![0];
    expect([colour('TOP'), colour('DWN'), colour('DAY')]).toEqual(['bg-positive', 'bg-negative', 'bg-line-strong']);
    // 28 Sep to 27 Dec: 1 Oct is three days along ninety.
    expect(document.querySelector<HTMLElement>('[data-date-dot="DWN"]')!.style.left).toBe('3.3%');
    expect(card.getByRole('img').getAttribute('aria-label')).toMatch(/^First closes from 28 Sep to 27 Dec: .*DWN 1 Oct, down since/);
    // UPP, TOP, NEW and the shell rose. With the one that has no dot, the keys add up to the 7 above.
    expect(within(card.getByRole('list', { name: 'What the dots mean' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Up since its first close4', 'Down1', 'No change1']);
    expect(document.querySelector('[data-date-dot="NIL"]')).toBeNull();
    expect(card.getByText('1 cannot be measured from its listing day, so no dot.')).toBeTruthy();
  });

  it('is not on Upcoming, which keeps its rows', async () => {
    await draw();
    fireEvent.click(screen.getByRole('radio', { name: 'Upcoming' }));
    expect(charts()).toBeNull();
    expect(document.querySelector('[data-date-dot]')).toBeNull();
    expect(rowNames()).toEqual(['SOON']);
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }));
    expect(screen.getByRole('radio', { name: 'Soonest first' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Newest first' })).toBeNull();
  });
});

describe('what a reader is told about these figures', () => {
  it('gives one best on the page: a shell is not named best in the summary either', async () => {
    await draw();
    expect(said()).toContain('Best since its first close: TOP, +41.0%');
    const summary = [...document.querySelectorAll('details')].find((el) => el.textContent!.includes('Listing summary'))!;
    expect(summary.textContent).toContain('Best since first closeTOP');
    expect(summary.textContent).not.toContain('SHL');
    // An older listing read on Show all does not become a second best.
    read.closes = { ...CLOSES, OLD: since('2026-06-03', 90) };
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    await act(async () => {});
    expect(said()).toContain('+90.0%');
    expect(summary.textContent).toContain('Best since first closeTOP');
  });

  it('does not say a company that traded before it listed has no closes', async () => {
    read.closes = { ...CLOSES, NIL: since('2026-01-05', 10) };
    await draw();
    expect(said()).toContain('1 cannot be measured from its listing day, so no dot.');
    cleanup();
    render(<ListingPrice symbol="NIL" listedOn="2026-12-10" listed="Listed 10 Dec 2026" />);
    await act(async () => {});
    expect(said()).toContain('Lyra cannot measure it from its listing day.');
  });

  it('does not call the second day the first: one finished close, the next day still trading', async () => {
    read.closes = { NEW: { dates: ['2026-12-23', '2026-12-24'], closes: [20, 26], lastDayFinished: false } };
    await draw([listing('NEW', '2026-12-23')]);
    expect(tile('NEW').textContent).toContain('First close');
    expect(tile('NEW').textContent).not.toContain('First day');
  });

  it('asks for the listings it shows first, and for the older ones only on Show all', async () => {
    await draw();
    expect(asked[0]!.split(',')).not.toContain('OLD');
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    await act(async () => {});
    expect(asked.at(-1)).toBe('NIL,OLD');
    expect(within(screen.getByRole('list', { name: 'Listing rows' })).getByText('To 24 Dec')).toBeTruthy();
    expect(tileNames()).toEqual(['TOP', 'UPP', 'NEW', 'DWN', 'SHL']);
    expect(document.querySelector('[aria-busy]')).toBeNull();
  });
});

describe('the best and the worst', () => {
  const faces = () => [...document.querySelectorAll('details section.grid > div > div')].filter((face) => /since first close/.test(face.textContent!));

  it('are companies, each in the colour of its own direction, and measured from the first close', async () => {
    read.closes = { ...CLOSES, UPP: since('2026-10-15', -3), TOP: since('2026-11-19', -1), NEW: null, OLD: null };
    await draw();
    // The shell rose 55% and is not a company. The best of these still fell.
    expect(faces().map((face) => face.textContent)).toEqual(['Best since first closeTOP-1.0%To 24 Dec', 'Worst since first closeDWN-12.0%To 24 Dec']);
    for (const face of faces()) expect(face.innerHTML).not.toContain('text-positive');
    expect(said()).toContain('Best since its first close: TOP, -1.0%');
    expect(screen.getByRole('link', { name: 'How it works' }).closest('p')!.textContent).toBe('Finnhub IPO calendar, read 26 Dec · Daily closes: Yahoo Finance · How it works');
  });

  it('are not said of one company', async () => {
    await draw([listing('TOP', '2026-11-19'), listing('SHL', '2026-11-02', { companyName: 'Shell Acquisition Corp' })]);
    expect(tileNames()).toEqual(['TOP', 'SHL']);
    expect(said()).not.toMatch(/(Best|Worst) since/);
  });
});

describe('on a laptop', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })));

  it('opens a listing beside the charts, and closing it puts the cursor back on its chart', async () => {
    await draw();
    fireEvent.click(tile('UPP').querySelector('button')!);
    const opened = screen.getByRole('region', { name: 'UPP opened' });
    expect(document.activeElement).toBe(opened);
    expect(window.location.search).toBe('?open=UPP');
    expect(opened.textContent).toContain('+28.0%');
    expect(opened.textContent).toContain('Listed 15 Oct 2026, first close US$20.00');
    expect(within(opened).getByRole('link', { name: 'Open the listing' }).getAttribute('href')).toBe('/ipos/UPP');
    fireEvent.click(within(opened).getByRole('button', { name: 'Back' }));
    expect(window.location.search).toBe('');
    expect(document.activeElement).toBe(tile('UPP').querySelector('button'));
  });

  it('opens the one the address names', async () => {
    window.history.replaceState(null, '', '/ipos?open=DWN');
    await draw();
    expect(screen.getByRole('region', { name: 'DWN opened' })).toBeTruthy();
  });
});

describe('a listing opened on its own page', () => {
  const open = async (symbol: string, listedOn: string) => {
    render(<ListingPrice symbol={symbol} listedOn={listedOn} listed={`Listed ${listedOn}`} />);
    await act(async () => {});
    return said();
  };

  it('hides the old return immediately if the calendar changes the listing day and the new read fails', async () => {
    const price = (day: string) => <ListingPrice symbol="TOP" listedOn={day} listed={day} />;
    const { rerender } = render(price('2026-11-19'));
    await act(async () => {});
    expect(said()).toContain('+41.0%');
    read.closes = null;
    rerender(price('2026-12-21'));
    expect(said()).not.toContain('+41.0%');
    await act(async () => {});
    expect(said()).toBe('2026-12-21Its daily closes could not be read just now.Try again');
  });

  it('reports a failed expansion without losing the previously dated returns', async () => {
    await draw();
    read.closes = null;
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    await act(async () => {});
    expect(said()).toContain('Some daily closes could not be read.');
    expect(said()).toContain('+41.0%');
    expect(said()).not.toContain('Return column is empty');
    read.closes = CLOSES;
    fireEvent.click(screen.getByRole('button', { name: 'Try again to read the prices' }));
    await act(async () => {});
    expect(said()).not.toContain('Some daily closes could not be read.');
    expect(screen.queryByRole('button', { name: 'Try again to read the prices' })).toBeNull();
  });

  it('leads with the change since its first close, over a dated chart with that close dashed', async () => {
    const page = await open('TOP', '2026-11-19');
    expect(page).toContain('Since its first close+41.0%US$28.20 on Thu 24 DecListed 2026-11-19, first close US$20.00');
    const chart = screen.getByRole('img', { name: 'TOP daily closes since it listed, from US$20.00 on Thu 19 Nov to US$28.20 on Thu 24 Dec' });
    expect(chart.querySelector('[data-level="20"]')).toBeTruthy();
    expect(page).toContain('19 Nov');
    expect(page).toContain('Daily closes: Yahoo Finance, to Thu 24 Dec');
  });

  it('counts the closes in words while there are too few to draw', async () => {
    expect(await open('NEW', '2026-12-22')).toContain('3 closes so far, too few to draw a line.');
    expect(document.querySelector('svg')).toBeNull();
  });

  it('keeps the day it listed when there is no close, and says which kind of nothing it is', async () => {
    expect(await open('NIL', '2026-12-10')).toBe('Listed 2026-12-10Lyra cannot measure it from its listing day.');
    cleanup();
    read.closes = null;
    expect(await open('TOP', '2026-11-19')).toBe('Listed 2026-11-19Its daily closes could not be read just now.Try again');
  });
});
