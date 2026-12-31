// @vitest-environment jsdom
/**
 * /story as market-story-v3.html draws it: the pulse line first, each group's move as a bar, the 10-year
 * yield with its 30 days, the reader's names with a price and a line, and the next two weeks on one line of
 * dates. Every picture is a figure the server sent; one that was not sent is not drawn, and the stored
 * facts under it stay as they were (story-page-uplift.test.tsx).
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarketStoryCard } from '@/components/market-story/MarketStoryCard';
import type { StoryPayload } from '@/lib/market-story/load';
import type { StoryPictures } from '@/lib/market-story/pictures';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Friday 11 Dec 2026, 10:30am in Sydney: the session of Thursday 10 Dec has closed.
const THURSDAY = { sp500: '2026-12-10', nasdaq: '2026-12-10', dow: '2026-12-10' };
const FRIDAY = { sp500: '2026-12-11', nasdaq: '2026-12-11', dow: '2026-12-11' };
/** The hourly snapshot with no day kept for its figures: a page headed with no session. */
const UNDATED: NonNullable<StoryPayload['snapshot']> = { capturedAt: '2026-12-10T21:05:00Z', source: 'live', regime: 'risk_on', sp500ChangePct: 1.2, nasdaqChangePct: 1.8, dowChangePct: 0.6, vixPrice: 14, vixChangePct: -3, oilChangePct: null, yield10yChangePct: null, goldChangePct: null };
const base: StoryPayload = {
  now: '2026-12-10T23:30:00Z',
  mode: 'supabase',
  snapshot: { ...UNDATED, days: THURSDAY },
  signals: [],
  held: [],
  watched: [],
  catalysts: [],
  headlines: [{ headline: 'Fed held rates', source: 'Reuters', url: 'https://example.com/fed', at: '2026-12-10T20:00:00Z' }],
  official: [],
  crossovers: [],
  previousCloseAt: '2026-12-09T21:00:00.000Z',
};

const session: NonNullable<StoryPictures['session']> = {
  day: '2026-12-10',
  up: 12,
  down: 25,
  flat: 3,
  groups: [{ name: 'Banks', mean: 0.3 }, { name: 'Software', mean: -0.6 }, { name: 'Semiconductors', mean: -2.1 }],
  readAt: '2026-12-10T21:40:00Z',
};
const tenYear: NonNullable<StoryPictures['yield10y']> = { level: 4.31, changePct: 0.8, day: '2026-12-10', readAt: '2026-12-10T21:05:00Z', closes: [4.1, 4.18, 4.25, 4.31], from: '2026-11-11', to: '2026-12-10' };
const pictures: StoryPictures = { session, yield10y: tenYear, quotes: {}, lines: {} };

const scan = (symbol: string, score: number, scoreDelta: number, priceChange1d: number) => ({ symbol, companyName: symbol, score, scoreDelta, status: 'strong_setup' as const, priceChange1d, lastUpdated: '2026-12-10T21:00:00Z', dataSource: 'live' as const });

const serve = (payload: StoryPayload) => vi.stubGlobal('fetch', vi.fn(async () => Response.json(payload)));

describe('what moved, as a picture', () => {
  it('leads with the pulse line, then a bar a group and the yield with its 30 days', async () => {
    serve({ ...base, pictures });
    render(<MarketStoryCard full />);
    const moved = await screen.findByRole('region', { name: 'What moved' });
    const pulse = moved.querySelector('[data-pulse]')!;
    expect([...pulse.children].map((line) => line.textContent)).toEqual(['Pulse: More fell than rose.', 'Chips led lower.']);

    const bars = within(moved).getByRole('list', { name: 'Average move by group' });
    expect(within(bars).getAllByRole('listitem').map((bar) => bar.textContent)).toEqual(['Banks+0.3%', 'Software-0.6%', 'Chips-2.1%']);

    const tenYearRow = moved.querySelector('[data-yield]')!;
    expect(tenYearRow.textContent).toContain('US 10-year yield');
    expect(tenYearRow.textContent).toContain('Rose on Thursday');
    expect(tenYearRow.textContent).toContain('30 days shown');
    expect(tenYearRow.textContent).toContain('4.31%');
    expect(tenYearRow.querySelector('svg')).not.toBeNull();

    // Where the pictures' figures are from, the day they count to and when they were read.
    expect(moved.querySelector('[data-picture-source]')?.textContent).toMatch(/^Closes to Thu 10 Dec · Yahoo Finance · read \w{3}, 1[01] Dec/);

    // The stored facts follow the pictures, each still with its own source.
    const fact = [...moved.querySelectorAll('a')].find((a) => a.textContent?.includes('S&P 500'))!;
    expect(fact.textContent).toMatch(/Lyra market snapshot · Read \w{3}, \d+ \w{3}/);
    expect(pulse.compareDocumentPosition(bars) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bars.compareDocumentPosition(tenYearRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tenYearRow.compareDocumentPosition(fact) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws one bar where one group is held, and the yield as a figure alone where it has no line', async () => {
    serve({ ...base, pictures: { ...pictures, session: { ...session, groups: [{ name: 'Semiconductors', mean: -2.1 }] }, yield10y: { ...tenYear, closes: [], from: null, to: null } } });
    render(<MarketStoryCard full />);
    const moved = await screen.findByRole('region', { name: 'What moved' });
    expect(within(within(moved).getByRole('list', { name: 'Average move by group' })).getAllByRole('listitem')).toHaveLength(1);
    const tenYearRow = moved.querySelector('[data-yield]')!;
    expect(tenYearRow.textContent).toContain('4.31%');
    expect(tenYearRow.textContent).toContain('Rose on Thursday');
    expect(tenYearRow.textContent).not.toContain('days shown');
    expect(tenYearRow.querySelector('svg')).toBeNull();
  });

  it('names the session in the pulse line when the page is headed with another day, or with none', async () => {
    // The US has opened on Friday: the heading has moved on, and the last published read is still Thursday's.
    serve({ ...base, snapshot: { ...UNDATED, days: FRIDAY }, pictures });
    render(<MarketStoryCard full />);
    const moved = await screen.findByRole('region', { name: 'What moved' });
    expect([...moved.querySelector('[data-pulse]')!.children].map((line) => line.textContent)).toEqual(['Pulse, Thu 10 Dec: More fell than rose.', 'Chips led lower.']);
    expect(moved.querySelector('[data-bars-day]')).toBeNull();
    cleanup();

    serve({ ...base, snapshot: UNDATED, pictures });
    render(<MarketStoryCard full />);
    const undated = await screen.findByRole('region', { name: 'What moved' });
    expect(undated.querySelector('[data-pulse]')?.firstElementChild?.textContent).toBe('Pulse, Thu 10 Dec: More fell than rose.');
  });

  it('names the session over the bars when there is no pulse line to carry it', async () => {
    const counted = { ...session, up: 0, down: 0, flat: 0 };
    serve({ ...base, snapshot: { ...UNDATED, days: FRIDAY }, pictures: { ...pictures, session: counted } });
    render(<MarketStoryCard full />);
    const moved = await screen.findByRole('region', { name: 'What moved' });
    expect(moved.querySelector('[data-pulse]')).toBeNull();
    const day = moved.querySelector('[data-bars-day]')!;
    expect(day.textContent).toBe('Thu 10 Dec');
    expect(day.compareDocumentPosition(within(moved).getByRole('list', { name: 'Average move by group' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();

    // The same day as the heading: nothing more is said.
    serve({ ...base, pictures: { ...pictures, session: counted } });
    render(<MarketStoryCard full />);
    expect((await screen.findByRole('region', { name: 'What moved' })).querySelector('[data-bars-day]')).toBeNull();
  });

  it('says the yield once: its sentence is left out where its row is drawn', async () => {
    const unusual: StoryPayload = { ...base, snapshot: { ...UNDATED, days: THURSDAY, yield10yChangePct: 3.4 } };
    serve({ ...unusual, pictures: { ...pictures, yield10y: { ...tenYear, changePct: 3.4 } } });
    render(<MarketStoryCard full />);
    const moved = await screen.findByRole('region', { name: 'What moved' });
    expect(moved.querySelector('[data-yield]')?.textContent).toContain('4.31%');
    expect(moved.textContent).not.toContain('The 10-year yield');
    expect(moved.textContent).toContain('S&P 500');
    cleanup();

    // No row was sent, so the sentence is all there is and it stays.
    serve({ ...unusual, pictures: { ...pictures, yield10y: null } });
    render(<MarketStoryCard full />);
    expect((await screen.findByRole('region', { name: 'What moved' })).textContent).toContain('The 10-year yield +3.4%');
  });

  it('gives the oldest read time where one time stands for several figures', async () => {
    serve({ ...base, pictures: { ...pictures, yield10y: { ...tenYear, readAt: '2026-12-07T21:05:00Z' } } });
    render(<MarketStoryCard full />);
    const moved = await screen.findByRole('region', { name: 'What moved' });
    expect(moved.querySelector('[data-picture-source]')?.textContent).toMatch(/ · read \w{3}, [78] Dec/);
  });

  it('draws no pulse, bar or yield that was not sent, and keeps the stored facts', async () => {
    serve({ ...base, pictures: { session: null, yield10y: null, quotes: {}, lines: {} } });
    render(<MarketStoryCard full />);
    const moved = await screen.findByRole('region', { name: 'What moved' });
    expect(moved.querySelector('[data-pulse]')).toBeNull();
    expect(moved.querySelector('[data-yield]')).toBeNull();
    expect(moved.querySelector('[data-picture-source]')).toBeNull();
    expect(within(moved).queryByRole('list', { name: 'Average move by group' })).toBeNull();
    expect(moved.textContent).toContain('S&P 500');
  });
});

describe('your names, as rows', () => {
  const book: StoryPayload = {
    ...base,
    held: ['TXN'],
    watched: ['AMD'],
    signals: [scan('TXN', 70, 2, -2.4), scan('AMD', 64, 0, 1.1)],
    pictures: {
      ...pictures,
      quotes: { TXN: { company: 'Texas Instruments', price: 'US$168.40', move: -2.4, moveText: '-2.4% on Thursday' } },
      lines: { TXN: [{ day: '2026-11-11', close: 180 }, { day: '2026-11-25', close: 175 }, { day: '2026-12-10', close: 168.4 }] },
    },
  };

  it('lead with the price, the move and a 30-day line, with the stored score under them', async () => {
    serve(book);
    render(<MarketStoryCard full />);
    const yours = await screen.findByRole('region', { name: 'Your names' });
    const row = within(yours).getByRole('link', { name: /TXN/ });
    expect(row.getAttribute('href')).toBe('/tickers/TXN');
    expect(row.textContent).toContain('Texas Instruments');
    expect(row.textContent).toContain('US$168.40');
    expect(row.textContent).toContain('-2.4% on Thursday');
    expect(row.querySelector('svg')).not.toBeNull();
    expect(yours.querySelector('[data-name-score]')?.textContent).toBe('Score 70 (+2)');
    expect(yours.textContent).toContain('Lines show 30 days');
    // The row replaces the sentence, and the card still says where the figures are from and when they were read.
    expect(yours.textContent).not.toContain('TXN (held)');
    expect(yours.textContent).toMatch(/Prices: Yahoo Finance · Lyra scan · read \w{3}, 1[01] Dec/);
  });

  it('keep the close a score counts to while the session is still open', async () => {
    // Friday's session is open: the price is moving and the score is still Thursday's.
    const open = { ...scan('TXN', 70, 2, -2.4), move: { day: '2026-12-11', open: true }, scoreDay: '2026-12-10' };
    serve({ ...book, signals: [open] });
    render(<MarketStoryCard full />);
    const yours = await screen.findByRole('region', { name: 'Your names' });
    expect(yours.querySelector('[data-name-score]')?.textContent).toBe('Score 70 (+2) at the Thu 10 Dec close');
  });

  it('give the oldest read time under several priced names', async () => {
    const amd = { company: 'Advanced Micro Devices', price: 'US$142.10', move: 1.1, moveText: '+1.1% on Thursday' };
    serve({ ...book, signals: [scan('TXN', 70, 2, -2.4), { ...scan('AMD', 64, 0, 1.1), lastUpdated: '2026-12-07T21:00:00Z' }], pictures: { ...book.pictures!, quotes: { ...book.pictures!.quotes, AMD: amd } } });
    render(<MarketStoryCard full />);
    const yours = await screen.findByRole('region', { name: 'Your names' });
    expect(yours.textContent).toContain('US$168.40');
    expect(yours.textContent).toContain('US$142.10');
    expect(yours.textContent).toMatch(/Lyra scan · read \w{3}, [78] Dec/);
  });

  it('keep a name with no price sent as its stored sentence, with its source', async () => {
    serve(book);
    render(<MarketStoryCard full />);
    const yours = await screen.findByRole('region', { name: 'Your names' });
    const sentence = within(yours).getByText(/^AMD \(watched\): score 64/);
    expect(sentence.closest('a')?.getAttribute('href')).toBe('/tickers/AMD');
    expect(sentence.closest('a')?.textContent).toMatch(/Lyra scan · Read /);
  });

  it('say how to add one where the reader has none', async () => {
    serve({ ...base, pictures });
    render(<MarketStoryCard full />);
    const yours = await screen.findByRole('region', { name: 'Your names' });
    expect(yours.textContent).toContain('Add a holding or a watched name to see it here');
    expect(yours.textContent).not.toContain('Lines show 30 days');
  });
});

describe('where sources agree, as dots', () => {
  it('draws a dot for each source the sentence counts, not for each link under it', async () => {
    const item = (name: string, path: string) => ({ name, url: `https://example.com/${path}`, readAt: '2026-12-10T20:00:00Z' });
    // Four news items are one kind of source, and each is kept under its own headline.
    const chips = {
      subject: { kind: 'theme' as const, id: 'semiconductors' },
      windowEnd: '2026-12-10',
      windowCalendarDays: 14,
      k: 2,
      families: [
        { family: 'news' as const, reading: 'four items', sources: [item('Chip makers fall', 'a'), item('Export rule widened', 'b'), item('Orders slow', 'c'), item('A plant is delayed', 'd')] },
        { family: 'insider' as const, reading: 'one filing', sources: [item('SEC Form 4', 'e')] },
      ],
    };
    serve({ ...base, crossovers: [chips], crossoverStatus: 'available', pictures });
    render(<MarketStoryCard full />);
    const agree = await screen.findByRole('region', { name: 'Where sources agree' });
    expect(agree.textContent).toContain('2 sources active on Semiconductors');
    expect(agree.querySelectorAll('[data-check]')).toHaveLength(2);
    // Every link is still there to open.
    expect(within(agree).getAllByRole('link')).toHaveLength(5);
  });
});

describe('what is next, on a line of dates', () => {
  it('marks each dated fact on the next two weeks and keeps its source under it', async () => {
    serve({ ...base, held: ['TXN'], signals: [scan('TXN', 70, 2, -2.4)], catalysts: [{ id: 'txn-q4', title: 'TXN earnings', date: '2026-12-16', dateConfidence: 'confirmed', tickers: ['TXN'], category: 'earnings', dataSource: 'live', readAt: '2026-12-09T20:00:00Z' }], pictures });
    render(<MarketStoryCard full />);
    const next = await screen.findByRole('region', { name: 'What is next' });
    expect(within(next).getByRole('img', { name: '1 dated event in the next two weeks' })).toBeTruthy();
    expect(next.textContent).toContain('The next two weeks');
    expect(next.textContent).toContain('Today');
    expect(within(next).getByText(/TXN earnings/).parentElement?.textContent).toMatch(/Lyra calendar · Read \w{3}, (9|10) Dec/);
  });

  it('says so plainly when nothing is dated', async () => {
    serve({ ...base, pictures });
    render(<MarketStoryCard full />);
    const next = await screen.findByRole('region', { name: 'What is next' });
    expect(next.textContent).toContain('Nothing dated in the next two weeks');
    expect(within(next).queryByRole('img')).toBeNull();
  });
});

describe('the page around the cards', () => {
  it('sets two stacks side by side for a laptop, in the order drawn', async () => {
    serve({ ...base, pictures });
    const { container } = render(<MarketStoryCard full />);
    await screen.findByRole('region', { name: 'What moved' });
    expect(container.querySelector('[data-story-columns]')?.className).toContain('xl:grid-cols-2');
    const names = (stack: string) => within(container.querySelector<HTMLElement>(`[data-stack="${stack}"]`)!).getAllByRole('region').map((card) => card.getAttribute('aria-label'));
    expect(names('left')).toEqual(['What moved', 'Why', 'Where sources agree']);
    expect(names('right')).toEqual(['Your names', 'What is next']);
    expect(within(container.querySelector<HTMLElement>('[data-stack="right"]')!).getByRole('button', { name: 'Explain these facts' })).toBeTruthy();
  });

  it('asks for the pictures from the full page only: the card on Home draws none', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ ...base, pictures }));
    vi.stubGlobal('fetch', fetchMock);
    render(<MarketStoryCard full />);
    await screen.findByRole('region', { name: 'What moved' });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('x-story-pictures')).toBe('1');
    cleanup();
    fetchMock.mockClear();
    render(<MarketStoryCard />);
    await screen.findByText(/S&P 500/);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('x-story-pictures')).toBeNull();
  });

  it('holds the page in outline while the story is read', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
    const { container } = render(<MarketStoryCard full />);
    expect(screen.getByRole('status').textContent).toContain('Reading what Lyra has stored');
    expect(container.querySelectorAll('[data-outline]')).toHaveLength(8);
  });

  it('says the story could not be read, shows nothing in its place and offers one way to try again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 500 })));
    const { container } = render(<MarketStoryCard full />);
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain('The story could not be read just now');
    expect(notice.textContent).toContain('Nothing is shown rather than a guess.');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(container.querySelector('[data-story-columns]')).toBeNull();
  });

  it('puts the checked explanation in a card of its own, with what was not sent', async () => {
    const fetchMock = vi.fn(async (url: string) => url === '/api/market-story'
      ? Response.json({ ...base, pictures })
      : Response.json({ ok: true, timeZone: 'Australia/Sydney', lines: [{ id: 'market', text: 'The S&P 500 rose 1.2%.', authored: true, observedAt: '2026-12-10T21:05:00Z', source: { name: 'Lyra market snapshot', url: '/economy' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<MarketStoryCard full />);
    fireEvent.click(await screen.findByRole('button', { name: 'Explain these facts' }));
    const explained = await screen.findByRole('region', { name: 'Checked model explanation' });
    expect(within(explained).getByRole('heading', { name: 'Checked explanation' })).toBeTruthy();
    expect(explained.textContent).toContain('The S&P 500 rose 1.2%.');
    expect(explained.textContent).toContain('Your holdings and watchlist were not sent');
  });
});
