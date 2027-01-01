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

const DATES = ['2026-11-24', '2026-12-01', '2026-12-08', '2026-12-15', '2026-12-24'];

/** An answer with the parts code draws round it, on made-up figures: `then` waits for what the picture is of. */
const drawnState = (name: string, question: string, answer: object, then: (sheet: ReturnType<Page['getByRole']>, page: Page) => Promise<void>) => ({
  name, path: '/', user: reader('alerts-reader@example.test'), darkToo: true,
  before: async (page: Page) => {
    await page.route('**/api/ai/status', (route) => route.fulfill({ json: status }));
    await page.route('**/api/holdings/closes', (route) => route.fulfill({ json: { closes: {
      NVDA: { dates: DATES, closes: [100, 101, 103, 102, 106] }, 'BHP.AX': { dates: DATES, closes: [50, 49, 48, 47, 46] },
      AMD: { dates: DATES, closes: [100, 99, 101, 102, 101] }, MSFT: { dates: DATES, closes: [100, 101, 102, 102, 103] },
    } } }));
    await page.route('**/api/portfolio/frame', (route) => route.fulfill({ json: { audPerUsd: 1.5, rateSession: null, indices: { USD: { dates: DATES, closes: [100, 101, 101, 102, 102] }, AUD: { dates: DATES, closes: [100, 100, 101, 101, 101] } } } }));
    await page.route('**/api/ai/chat', (route) => route.fulfill({ json: { ok: true, suggestions: [], ...answer } }));
  },
  open: async (page: Page) => {
    const ask = page.locator('[data-count="ask-open"]').filter({ visible: true }).first();
    await started(ask);
    await ask.click();
    const sheet = (page.viewportSize()?.width ?? 0) < 1024 ? page.getByRole('main') : page.getByRole('dialog', { name: 'Ask Lyra' });
    await sheet.getByLabel('Message to Lyra').fill(question);
    await sheet.getByLabel('Message to Lyra').press('Enter');
    await then(sheet, page);
  },
});

const SCAN_SOURCES = [
  { kind: 'scan', name: "Today's scan", said: "Today's scan, 9:41pm", detail: '62 names read \u00b7 9:41pm Sydney', href: '/radar' },
  { kind: 'prices', name: 'Yahoo Finance prices', detail: 'Prices and daily closes \u00b7 Thu 24 Dec' },
  { kind: 'score', name: 'How the score works', detail: 'Price and volume only', href: '/account/how-it-works#score' },
];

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
      const disclosure = sheet.locator('summary').filter({ hasText: 'How it works' });
      await expect(disclosure).toBeVisible();
      expect((await disclosure.boundingBox())!.height).toBeGreaterThanOrEqual(44);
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
  drawnState('ask-my-portfolio', 'How is my portfolio doing?', {
    text: 'NVDA did most of the lifting today.', pulse: 'Pulse: up 0.7% on Thursday, 2.1 points ahead of the S&P 500',
    book: {
      bars: [{ name: 'NVDA', money: 410, text: '+A$410' }, { name: 'MSFT', money: 96, text: '+A$96' }, { name: 'AMD', money: -42, text: '-A$42' }, { name: 'BHP.AX', money: -115, text: '-A$115' }],
      names: ['NVDA', 'BHP.AX', 'MSFT', 'AMD'], pages: ['NVDA', 'BHP.AX', 'MSFT', 'AMD'], notes: ['Rate of 24 Dec: European Central Bank', 'Worked out by Lyra from euro rates'],
    },
    sources: [{ kind: 'holdings', name: 'Your holdings', detail: '4 names', href: '/portfolio' }, { kind: 'prices', name: 'Yahoo Finance prices', said: 'Yahoo Finance prices, Thu 24 Dec close', detail: 'At the Thu 24 Dec close' }],
    goStep: { label: 'Open my Portfolio', href: '/portfolio' },
  }, async (sheet, page) => {
    await expect(sheet.getByText('BHP.AX is down 8% over 30 days')).toBeVisible();
    await phoneFit(page, sheet);
  }),
  drawnState('ask-company-accounts', "Are ADBE's accounts sound?", {
    text: 'Most of its checks pass. Its long-term debt is the one that does not.', pulse: 'Pulse: 4 of 5 checks pass, 1 fails',
    accounts: {
      symbol: 'ADBE', fails: [{ name: 'Can cover its long-term debt', why: 'Long-term debt is more than cash plus four years of free cash' }],
      passes: ['Made a profit', 'Brought in more cash than it spent', 'Grew its sales', 'Kept its share count steady'], missing: [],
      debt: { owed: 6.2e9, line: 5.1e9, owedWords: 'US$6.2bn', lineWords: 'US$5.1bn' },
    },
    sources: [{ kind: 'accounts', name: 'SEC annual accounts', said: 'SEC annual accounts, year to Nov 2025', detail: 'ADBE, year to 28 Nov 2025', href: 'https://www.sec.gov/edgar/browse/?CIK=796343' }],
    goStep: { label: 'Open ADBE', href: '/tickers/ADBE' },
  }, async (sheet, page) => {
    await expect(sheet.getByText('Fails: can cover its long-term debt')).toBeVisible();
    await phoneFit(page, sheet);
  }),
  drawnState('ask-where-it-came-from', 'Which names stand out?', {
    text: 'Two names lead the scan.', pulse: 'Pulse: both names below rose on Thursday', sources: SCAN_SOURCES,
    rows: [
      { symbol: 'NVDA', company: 'NVIDIA \u00b7 Chips', score: 81, scoredDay: '2026-12-24', price: { price: 'US$182.40', move: { text: '+1.8% Thu', tone: 'up' } } },
      { symbol: 'AMD', company: 'AMD \u00b7 Chips', score: 74, scoredDay: '2026-12-24', price: { price: 'US$148.60', move: { text: '+0.9% Thu', tone: 'up' } } },
    ],
  }, async (sheet, page) => {
    // A later source must not cover the earlier one after wrapping onto the next line.
    const sources = sheet.locator('[data-sources] button');
    await expect(sources).toHaveCount(2);
    const [first, second] = await sources.evaluateAll((buttons) => buttons.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return { x, y, width, height };
    }));
    for (const box of [first!, second!]) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    expect(first!.y + first!.height <= second!.y || first!.x + first!.width <= second!.x).toBe(true);
    await sheet.getByRole('button', { name: "Today's scan, 9:41pm" }).click();
    const list = page.getByRole('dialog', { name: 'Where this came from' });
    await expect(list.getByText('Price and volume only')).toBeVisible();
    await phoneFit(page, list);
  }),
];
