import type { Page } from '@playwright/test';
import type { GoalSize } from '../../src/lib/goal-size';
import { expect, started } from '../e2e/support';
import { phoneFit } from './fall-states';
import { reader } from './session';

const status = { hostedOpenAi: false, hostedOpenAiModel: '', sharedGoogle: false, freeAvailable: true, authenticated: true };

/** An answer about one name, on made-up figures: "Should I buy?" and a new idea. */
const ideaState = (name: string, question: string, text: string, label: string, more: object, others?: object, goal?: GoalSize) => ({
  name, path: '/', user: reader('alerts-reader@example.test'), darkToo: true,
  before: async (page: Page) => {
    await page.route('**/api/ai/status', (route) => route.fulfill({ json: status }));
    await page.route('**/api/ai/chat', (route) => route.fulfill({ json: {
      ok: true, text,
      idea: {
        symbol: 'NVDA', company: 'NVIDIA', price: 'US$100.00', move: { text: '+1.8% Wed', tone: 'up' },
        groups: [
          { label: 'Against', lines: [{ fact: 'Its biggest fall in the past year was 23%, July to October', source: 'US$96.40 on 14 July to US$74.20 on 9 Oct (Yahoo)' }] },
          { label: 'For', lines: [{ fact: "A strong setup on Lyra's scan", source: "Lyra's scan, Wed 23 Dec" }, { fact: 'Volume 2.1 times its 20-day average', source: "Lyra's scan, Wed 23 Dec" }] },
          { label: 'How often strong setups rose', lines: [{ fact: '61 of 119 strong setups rose above costs in 20 trading days', source: 'Track Record, every past strong setup to Tue 24 Nov. Past results do not predict the next one' }] },
        ],
        ...(others ? { others } : {}),
        ...(goal ? { goal } : {}),
        note: ['Price from Yahoo Finance, Wed 23 Dec.', 'Not checked: news.'],
      },
      suggestions: [], tryStep: { symbol: 'NVDA', label }, goStep: { label: 'Open NVDA', href: '/tickers/NVDA' }, ...more,
    } }));
  },
  open: async (page: Page) => {
    // A phone's bar opens Ask as a page; a wide screen's opens it as a panel beside the page.
    const ask = page.locator('[data-count="ask-open"]').filter({ visible: true }).first();
    await started(ask);
    await ask.click();
    const sheet = (page.viewportSize()?.width ?? 0) < 1024 ? page.getByRole('main') : page.getByRole('dialog', { name: 'Ask Lyra' });
    await sheet.getByLabel('Message to Lyra').fill(question);
    await sheet.getByLabel('Message to Lyra').press('Enter');
    await expect(sheet.getByRole('button', { name: label })).toBeVisible();
    await phoneFit(page, sheet);
  },
});

/** Ask opened from Ones to watch, on made-up names: a row for each fact with its source, and one for what could go wrong. */
export const ASK_CARD_STATES = [
  {
    name: 'ask-from-ones-to-watch', path: '/visual-library/ones-to-watch', user: reader('alerts-reader@example.test'), darkToo: true,
    before: async (page: Page) => {
      await page.route('**/api/ai/status', (route) => route.fulfill({ json: status }));
    },
    open: async (page: Page) => {
      await page.getByRole('main').getByRole('button', { name: /Why is \S+ on this list\?/ }).click();
      const sheet = page.getByRole('dialog', { name: 'Ask Lyra' });
      await expect(sheet.getByText('What could go wrong', { exact: true })).toBeVisible();
      await phoneFit(page, sheet);
    },
  },
  {
    name: 'ask-nothing-new', path: '/', user: reader('alerts-reader@example.test'), darkToo: true,
    before: async (page: Page) => {
      await page.route('**/api/ai/status', (route) => route.fulfill({ json: status }));
      await page.route('**/api/ai/chat', (route) => route.fulfill({ json: {
        ok: true, text: 'Nothing new worth a look today.\nLyra checked 99 companies, on prices from Wed 23 Dec.', suggestions: [], link: { label: 'Open radar', href: '/radar' },
      } }));
    },
    open: async (page: Page) => {
      const ask = page.locator('[data-count="ask-open"]').filter({ visible: true }).first();
      await started(ask);
      await ask.click();
      const sheet = (page.viewportSize()?.width ?? 0) < 1024 ? page.getByRole('main') : page.getByRole('dialog', { name: 'Ask Lyra' });
      await sheet.getByLabel('Message to Lyra').fill('What is new on the radar today?');
      await sheet.getByLabel('Message to Lyra').press('Enter');
      await expect(sheet.getByRole('link', { name: 'Open radar' })).toBeVisible();
      await phoneFit(page, sheet);
    },
  },
  ideaState('ask-should-i-buy', 'Should I buy NVDA?', 'Lyra does not say what to buy or sell. Here is what is on record.', 'Try it with pretend money', { logStep: { symbol: 'NVDA', company: 'NVIDIA', score: 80 } }),
  // The same answer for a reader with a goal and both limits.
  ideaState('ask-for-your-goal', 'Should I buy NVDA?', 'Lyra does not say what to buy or sell. Here is what is on record.', 'Try it with pretend money', {}, undefined, {
    symbol: 'NVDA', cash: 5_000, currency: 'AUD', sharePct: 5.47, holds: false, limit: { pct: 15, own: true },
    fall: { pct: 21, source: 'The worst of 212 setups like it, over 20 trading days.', dropPct: 1.1, limitPct: 20, limitUnread: false, path: 'That fall leaves you A$1,250 ahead of your path.' },
  }),
  ideaState('ask-new-idea', 'What is new on the radar today?', "NVDA is new and worth a look today.\nYou do not hold or watch it.", 'Test NVDA with pretend money', { suggestions: ['What could go wrong with NVDA?'] }, { symbols: ['AAA', 'BBB'], name: '3 more to watch', names: 'AAA, BBB and 1 more' }),
];
