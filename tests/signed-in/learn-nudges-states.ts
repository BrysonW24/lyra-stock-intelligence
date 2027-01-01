import type { Page } from '@playwright/test';
import { expect, started } from '../e2e/support';
import { phoneFit } from './fall-states';
import { reader } from './session';

/** What Learn keeps on a device (src/lib/learn-progress.ts), set before the page opens. */
const KEY = 'lyra.learn.progress';
const FOUR = ['what-a-share-is', 'price-and-momentum', 'rsi-in-plain-words', 'macd-in-plain-words'];
/** Lessons finished on an earlier day, or today by the device's own calendar. */
const finished = (lessons: string[], today = false) => async (page: Page) => {
  await page.addInitScript(([key, ids, onToday]) => {
    const now = new Date();
    const two = (part: number) => String(part).padStart(2, '0');
    const day = onToday ? `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}` : '2026-12-18';
    window.localStorage.setItem(key as string, JSON.stringify({ v: 1, done: Object.fromEntries((ids as string[]).map((id) => [id, day])) }));
  }, [KEY, lessons, today] as const);
};
const shows = (words: string) => async (page: Page) => {
  const main = page.getByRole('main');
  await expect(main.getByText(words, { exact: true }).first()).toBeVisible();
  await phoneFit(page, main);
};

const status = { hostedOpenAi: false, hostedOpenAiModel: '', sharedGoogle: false, freeAvailable: true, authenticated: true };
const user = reader('alerts-reader@example.test');
const made = { path: '/visual-library/learn-nudges', user, darkToo: true };

/** The lesson card, the two rows on a stock and the three steps in Ask (learn-nudges-v3.html), each state it has. */
export const LEARN_NUDGES_STATES = [
  { ...made, name: 'nudges-lesson', before: finished(FOUR), open: shows("Today's lesson") },
  { ...made, name: 'nudges-first-visit', open: shows('Start here') },
  { ...made, name: 'nudges-fact', before: finished(FOUR, true), open: shows('Fact of the day') },
  {
    ...made, name: 'nudges-unread', before: async (page: Page) => page.addInitScript(([key]) => window.localStorage.setItem(key!, '{not json'), [KEY]),
    open: shows("Today's lesson could not be read just now"),
  },
  {
    name: 'nudges-home', path: '/', user, darkToo: true, before: finished(FOUR),
    // Off until a reader adds it, as the tip of the day was.
    open: async (page: Page) => {
      const customise = page.getByRole('button', { name: 'Customise', exact: true });
      await started(customise);
      await customise.click();
      const sheet = page.getByRole('dialog', { name: 'Customise Home' });
      await sheet.getByRole('button', { name: "Add Today's lesson" }).click();
      await sheet.getByRole('button', { name: 'Done', exact: true }).click();
      const card = page.getByRole('region', { name: "Today's lesson" }).filter({ visible: true }).first();
      await expect(card.getByText('Risk comes first')).toBeVisible();
      await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    },
  },
  {
    name: 'nudges-ask', path: '/', user, darkToo: true,
    before: async (page: Page) => {
      await page.route('**/api/ai/status', (route) => route.fulfill({ json: status }));
      await page.route('**/api/ai/chat', (route) => route.fulfill({ json: {
        ok: true, text: 'NWR has an RSI of 44, inside the 35 to 50 band the scan looks for.',
        suggestions: ['Compare NWR and NVDA', 'What moved it?'],
        lessonStep: { label: 'Lesson: RSI in plain words', href: '/education/lesson/lyra-itself/rsi-in-plain-words' },
        tryStep: { symbol: 'NWR', label: 'Try NWR with pretend money' },
        goStep: { label: 'Open NWR', href: '/tickers/NWR' },
      } }));
    },
    open: async (page: Page) => {
      const ask = page.locator('[data-count="ask-open"]').filter({ visible: true }).first();
      await started(ask);
      await ask.click();
      const sheet = (page.viewportSize()?.width ?? 0) < 1024 ? page.getByRole('main') : page.getByRole('dialog', { name: 'Ask Lyra' });
      await sheet.getByLabel('Message to Lyra').fill('What does the RSI of NWR say?');
      await sheet.getByLabel('Message to Lyra').press('Enter');
      await expect(sheet.getByRole('link', { name: 'Lesson: RSI in plain words' })).toBeVisible();
      await phoneFit(page, sheet);
    },
  },
];
