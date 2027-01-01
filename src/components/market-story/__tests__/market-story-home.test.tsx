// @vitest-environment jsdom
/** "Today's market story" on Home (home-widgets-markets.html): the session's date, two sentences, the arrow to /story, honest states. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarketStoryCard, STORY_LINES_ON_HOME } from '@/components/market-story/MarketStoryCard';
import type { StoryPayload } from '@/lib/market-story/load';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const base: StoryPayload = {
  now: '2026-12-10T23:30:00Z',
  mode: 'supabase',
  snapshot: { days: { sp500: '2026-12-10', nasdaq: '2026-12-10', dow: '2026-12-10' }, movingAt: {}, capturedAt: '2026-12-10T21:05:00Z', source: 'live', regime: 'risk_on', sp500ChangePct: 1.2, nasdaqChangePct: 1.8, dowChangePct: 0.6, vixPrice: 14, vixChangePct: -3, oilChangePct: null, yield10yChangePct: null, goldChangePct: null },
  signals: [],
  held: [],
  watched: [],
  catalysts: [],
  headlines: [],
  official: [],
  crossovers: [],
  previousCloseAt: '2026-12-09T21:00:00.000Z',
};

/** Enough to tell the day: the market moved, and a held name has its own news. */
const enough: StoryPayload = {
  ...base,
  held: ['NVDA'],
  headlines: [{ headline: 'NVIDIA raises guidance', source: 'Reuters', url: 'https://example.com/nvda', at: '2026-12-10T14:00:00Z' }],
  signals: [{ symbol: 'NVDA', companyName: 'NVIDIA', score: 70, scoreDelta: 2, status: 'strong_setup', priceChange1d: 4.2, lastUpdated: '2026-12-10T21:00:00Z', dataSource: 'live' }],
};

function serve(...payloads: Array<StoryPayload | 'fail'>) {
  const fetchMock = vi.fn(async () => {
    const next = payloads.length > 1 ? payloads.shift() : payloads[0];
    return next === 'fail' ? new Response('no', { status: 500 }) : Response.json(next);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe("Today's market story on Home", () => {
  it('shows the session\'s date, the first two sentences and the arrow to the full story', async () => {
    serve(enough);
    const { container } = render(<MarketStoryCard />);
    await screen.findByText(/S&P 500/);
    expect(screen.getByRole('heading', { name: "Today's market story" })).toBeTruthy();
    expect(container.querySelectorAll('[data-story-line]')).toHaveLength(STORY_LINES_ON_HOME);
    // The day is the figures' own, Thursday's close in New York.
    expect(screen.getByText('Thu 10 Dec')).toBeTruthy();
    // Whose figures they are is said once under the lines. Each fact's own link and when it was read are on /story, one tap away.
    expect(container.querySelector('[data-story-from]')?.textContent).toBe('Source: Lyra market snapshot');
    expect(container.textContent).not.toMatch(/\bRead \w{3}\b/);
    expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/story']);
    expect(screen.getByRole('link', { name: 'Open the full story' }).getAttribute('href')).toBe('/story');
    // So are the beats, empty-beat notes and the explanation.
    expect(container.textContent).not.toContain('No company events read yet.');
    expect(screen.queryByRole('button', { name: 'Explain these facts' })).toBeNull();
  });

  it('says the session is still open while New York trades, so the lines are not read as the finished day', async () => {
    // 3pm UTC on Friday 11 December is 10am in New York.
    serve({
      ...enough,
      now: '2026-12-11T15:00:00Z',
      previousCloseAt: '2026-12-10T21:00:00.000Z',
      snapshot: {
        ...enough.snapshot!,
        capturedAt: '2026-12-11T14:55:00Z',
        days: { sp500: '2026-12-11', nasdaq: '2026-12-11', dow: '2026-12-11' },
        movingAt: { sp500: '2026-12-11T14:54:00Z', nasdaq: '2026-12-11T14:54:00Z', dow: '2026-12-11T14:54:00Z' },
      },
      headlines: [{ ...enough.headlines[0]!, at: '2026-12-11T14:00:00Z' }],
      signals: [{ ...enough.signals[0]!, lastUpdated: '2026-12-11T14:50:00Z' }],
    });
    render(<MarketStoryCard />);
    expect(await screen.findByText('Fri 11 Dec, US session open')).toBeTruthy();
  });

  it('with not enough stored, says so and tells nothing as a story', async () => {
    serve(base);
    const { container } = render(<MarketStoryCard />);
    expect(await screen.findByText('No story yet today')).toBeTruthy();
    expect(container.querySelectorAll('[data-story-line]')).toHaveLength(0);
    // With no line there is no source to name.
    expect(container.querySelector('[data-story-from]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open the full story' }).getAttribute('href')).toBe('/story');
  });

  it('names every source of a line that several reported', async () => {
    const told = { headline: 'Country signs new trade pact', publishedAt: '2026-12-10T21:00:00Z', readAt: '2026-12-10T22:00:00Z' };
    const origins = [
      { ...told, publisherId: 'reuters', publisherGroup: 'thomson-reuters', publisherName: 'Reuters', originalUrl: 'https://www.reuters.com/world/sample-event' },
      { ...told, publisherId: 'ap', publisherGroup: 'associated-press', publisherName: 'Associated Press', originalUrl: 'https://apnews.com/article/sample-event' },
    ];
    serve({ ...enough, snapshot: null, headlines: [], worldEvents: [{ headline: told.headline, origins }] });
    const { container } = render(<MarketStoryCard />);
    await screen.findByText(/^2 independent sources reported/);
    expect(container.querySelector('[data-story-from]')?.textContent).toBe('Sources: Lyra scan, Reuters, Associated Press');
  });

  it('keeps a gap in what was read in sight', async () => {
    // The day's news could not be read: the lines shown are not the whole day, and the card says so.
    serve({ ...enough, newsNotes: [{ kind: 'all' }] });
    const { container } = render(<MarketStoryCard />);
    await screen.findByText(/S&P 500/);
    expect(container.textContent).toContain('News could not be read just now.');
  });

  const full = (at: string, limit = 200) => ({ kind: 'cut' as const, at, limit });
  const picture = () => screen.queryByRole('img', { name: /^Lyra read the latest/ });

  it('draws once that a day held more headlines than are read, with the gap at the start of the day', async () => {
    serve({ ...enough, newsNotes: [full('2026-12-09T17:00:00Z'), full('2026-12-10T17:00:00Z')] });
    const { container } = render(<MarketStoryCard />);
    await screen.findByText(/S&P 500/);
    expect(screen.getAllByRole('img', { name: 'Lyra read the latest 200 headlines. There may be earlier ones that day.' })).toHaveLength(1);
    expect(screen.getAllByText('A busy day, so an earlier story can be missing.')).toHaveLength(1);
    // The gap comes before the bars, and has no number: how many were missed is not known.
    const gap = container.querySelector('[data-gap]')!;
    expect(gap.compareDocumentPosition(container.querySelector('[data-bar]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(gap.textContent).toBe('');
    expect(screen.getByText('Maybe more')).toBeTruthy();
    // Which days they were stays on /story.
    expect(container.textContent).not.toContain('looked for earlier reports');
    expect(screen.queryByText('How much news was read')).toBeNull();
  });

  it('takes the number from the read itself', async () => {
    serve({ ...enough, newsNotes: [full('2026-12-10T17:00:00Z', 350)] });
    render(<MarketStoryCard />);
    expect(await screen.findByText('Latest 350 headlines')).toBeTruthy();
    expect(picture()?.getAttribute('aria-label')).toContain('350');
  });

  it.each<[string, StoryPayload]>([
    ['on a usual day', { ...enough, newsNotes: [] }],
    ['with no story to tell', { ...base, newsNotes: [full('2026-12-10T17:00:00Z')] }],
    ['when a day was not read at all', { ...enough, newsNotes: [{ kind: 'unread', at: '2026-12-10T17:00:00Z' }] }],
  ])('draws nothing %s', async (_, payload) => {
    serve(payload);
    const { container } = render(<MarketStoryCard />);
    await screen.findByText(payload.held.length ? /S&P 500/ : 'No story yet today');
    expect(picture()).toBeNull();
    expect(container.textContent).not.toMatch(/headlines|busy day/);
  });

  it('keeps news that could not be read apart from a day that was cut', async () => {
    serve({ ...enough, newsNotes: [full('2026-12-09T17:00:00Z'), { kind: 'unread', at: '2026-12-10T17:00:00Z' }] });
    render(<MarketStoryCard />);
    expect(await screen.findByText(/^News could not be read for \w{3} \d+ Dec\.$/)).toBeTruthy();
    expect(picture()).toBeTruthy();
  });

  it('when the story cannot be read, says so, shows no sentence, and tries again on a tap', async () => {
    const fetchMock = serve('fail', enough);
    const { container } = render(<MarketStoryCard />);
    expect(await screen.findByText('The story could not be read just now')).toBeTruthy();
    expect(container.textContent).not.toContain('S&P 500');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(/S&P 500/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull());
  });

  it('keeps the arrow at 44px and no text under 12px', async () => {
    serve(enough);
    const { container } = render(<MarketStoryCard />);
    await screen.findByText(/S&P 500/);
    expect(container.querySelectorAll('a').length).toBeGreaterThan(0);
    for (const a of container.querySelectorAll('a')) expect(a.className).toContain('min-h-11');
    expect(container.innerHTML).not.toMatch(/text-\[(8|9|10|11)px\]/);
  });
});
