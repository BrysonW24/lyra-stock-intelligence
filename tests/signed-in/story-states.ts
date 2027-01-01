import type { Page } from '@playwright/test';
import type { StoryPayload } from '../../src/lib/market-story/load';
import { expect } from '../e2e/support';
import { reader } from './session';

/**
 * /story, for a person to set beside market-story-v3.html. The page is given a made-up reply, so every picture
 * the drawing has is on the screen whatever the day's stored data holds: the pulse line, a bar a group, the
 * 10-year yield with its 30 days, a name with its price and line, three outlets that agree, and the next two
 * weeks. Then each other frame: the checked explanation, no explanation, a thin day, the read that failed, and
 * the page while it is read. The yield moves enough to be the day's unusual figure, so the picture shows it is
 * said once, in its row. Every figure here is invented.
 */
const user = reader('alerts-reader@example.test');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (at: number) => new Date(at).toISOString();
const dayOf = (at: number) => iso(at).slice(0, 10);

/** The US close of the last weekday before today: the session the made-up figures are from. */
function lastClose(now: number): number {
  const today = new Date(now);
  let at = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 21, 0) - DAY;
  while (new Date(at).getUTCDay() === 0 || new Date(at).getUTCDay() === 6) at -= DAY;
  return at;
}

/** Twenty-two closes that run from one figure to another, with a little wobble, so a line has a shape. */
const run = (from: number, to: number) => Array.from({ length: 22 }, (_, place) => Number((from + ((to - from) * place) / 21 + Math.sin(place) * (from / 90)).toFixed(2)));

function drawn(): StoryPayload {
  const now = Date.now();
  const close = lastClose(now);
  const session = dayOf(close);
  const agreed = 'Export rule widened to more chips';
  const outlet = (id: string, name: string, host: string) => ({ publisherId: id, publisherGroup: id, publisherName: name, originalUrl: `https://${host}/story/export-rule`, headline: agreed, publishedAt: iso(now - 3 * HOUR), readAt: iso(now - 2 * HOUR) });
  return {
    now: iso(now),
    mode: 'supabase',
    snapshot: { capturedAt: iso(close + 5 * 60_000), source: 'live', regime: 'risk_off', sp500ChangePct: -0.8, nasdaqChangePct: -1.4, dowChangePct: -0.2, vixPrice: 19.4, vixChangePct: 6.1, oilChangePct: null, yield10yChangePct: 3.4, goldChangePct: null, days: { sp500: session, nasdaq: session, dow: session, yield_10y: session } },
    signals: [
      { symbol: 'NVDA', companyName: 'NVIDIA', score: 78, scoreDelta: 3, status: 'strong_setup', priceChange1d: -2.4, lastUpdated: iso(close), dataSource: 'live' },
      { symbol: 'AMD', companyName: 'Advanced Micro Devices', score: 64, scoreDelta: 0, status: 'watchlist_setup', priceChange1d: 1.1, lastUpdated: iso(close), dataSource: 'live' },
    ],
    held: ['NVDA'],
    watched: ['AMD'],
    catalysts: [{ id: 'sample-results', title: 'NVIDIA reports results', date: dayOf(now + 9 * DAY), dateConfidence: 'confirmed', tickers: ['NVDA'], category: 'earnings', dataSource: 'live', readAt: iso(close - 15 * HOUR) }],
    headlines: [{ headline: 'Chip makers fall after an export rule is widened', source: 'Sample Wire', url: 'https://example.com/story/chips', at: iso(close - 2 * HOUR) }],
    official: [],
    crossovers: [],
    worldEvents: [{ headline: agreed, origins: [outlet('sample-wire', 'Sample Wire', 'example.com'), outlet('sample-post', 'Sample Post', 'example.org'), outlet('sample-daily', 'Sample Daily', 'example.net')] }],
    crossoverStatus: 'available',
    previousCloseAt: iso(close - DAY),
    pictures: {
      session: { day: session, up: 12, down: 25, flat: 3, groups: [{ name: 'Banks', mean: 0.3 }, { name: 'Software', mean: -0.6 }, { name: 'Semiconductors', mean: -2.1 }], readAt: iso(close + 40 * 60_000) },
      yield10y: { level: 4.31, changePct: 3.4, day: session, readAt: iso(close + 5 * 60_000), closes: run(4.12, 4.31), from: dayOf(close - 29 * DAY), to: session },
      quotes: {
        NVDA: { company: 'NVIDIA', price: 'US$168.40', move: -2.4, moveText: '-2.4% today' },
        AMD: { company: 'Advanced Micro Devices', price: 'US$142.10', move: 1.1, moveText: '+1.1% today' },
      },
      lines: {
        NVDA: run(182, 168.4).map((price, place) => ({ day: dayOf(close - (21 - place) * DAY), close: price })),
        AMD: run(136, 142.1).map((price, place) => ({ day: dayOf(close - (21 - place) * DAY), close: price })),
      },
    },
  };
}

/** A day with too little stored to tell: one headline and nothing else. */
const thin = (): StoryPayload => ({ ...drawn(), snapshot: null, signals: [], held: [], watched: [], catalysts: [], worldEvents: [], pictures: { session: null, yield10y: null, quotes: {}, lines: {} } });

type Reply = 'drawn' | 'thin' | 'fails' | 'waits';
type Explained = 'checked' | 'none';

async function serveStory(page: Page, reply: Reply, explained?: Explained): Promise<void> {
  await page.route('**/api/market-story', (route) => {
    // Not answered at all: the page is pictured while it waits.
    if (reply === 'waits') return undefined;
    if (reply === 'fails') return route.fulfill({ status: 500, json: { ok: false } });
    return route.fulfill({ json: reply === 'thin' ? thin() : drawn() });
  });
  if (!explained) return;
  await page.route('**/api/ai/market-story', (route) =>
    route.fulfill({
      json: explained === 'none'
        ? { ok: false, reason: 'free_pool_exhausted' }
        : {
            ok: true,
            timeZone: 'Australia/Sydney',
            lines: [
              { id: 'sample-1', text: 'Chip makers fell the most, and more names fell than rose.', authored: true, observedAt: iso(Date.now() - HOUR), source: { name: 'Lyra market snapshot', url: '/economy' } },
              { id: 'sample-2', text: 'Three outlets reported the same widened export rule on chips.', authored: true, observedAt: iso(Date.now() - HOUR), source: { name: 'Sample Wire', url: null } },
            ],
          },
    }));
}

const shows = (says: string | RegExp) => async (page: Page) => {
  await expect(page.getByText(says).locator('visible=true').first()).toBeVisible({ timeout: 30_000 });
};
const explains = (says: string | RegExp) => async (page: Page) => {
  await page.getByRole('button', { name: 'Explain these facts' }).click();
  await shows(says)(page);
};

export const STORY_STATES = [
  { name: 'story', path: '/story', user, darkAt320: true, before: (page: Page) => serveStory(page, 'drawn'), open: shows(/^Pulse: /) },
  { name: 'story-explained', path: '/story', user, before: (page: Page) => serveStory(page, 'drawn', 'checked'), open: explains('Your holdings and watchlist were not sent') },
  { name: 'story-no-explanation', path: '/story', user, before: (page: Page) => serveStory(page, 'drawn', 'none'), open: explains('No checked explanation right now') },
  { name: 'story-thin', path: '/story', user, before: (page: Page) => serveStory(page, 'thin'), open: shows('Not enough is stored yet to tell the day') },
  { name: 'story-not-read', path: '/story', user, before: (page: Page) => serveStory(page, 'fails'), open: shows('The story could not be read just now') },
  { name: 'story-reading', path: '/story', user, before: (page: Page) => serveStory(page, 'waits') },
];
