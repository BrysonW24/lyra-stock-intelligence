import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
import { closes, GENTLE, phoneFit } from './fall-states';
import { reader } from './session';

/**
 * How much a company is talked about (news-coverage-v3.html), on the made-up counts of talk-rows.mjs. The prices are
 * whatever this copy of the app can read, so the price line is drawn only where there is one.
 */
const user = reader('charts-reader@example.test');
const card = (page: Page) => page.getByTestId('talk-card');

async function coverage(page: Page) {
  await expect(page.getByTestId('talk-over-time').getByRole('img', { name: /^Stories about AVGO/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('talk-others')).toBeVisible();
  await phoneFit(page, page.getByTestId('all-coverage'));
}

export const TALK_STATES = [
  {
    name: 'talk-stock-card', path: '/tickers/AVGO', user, darkToo: true,
    open: async (page: Page) => {
      await expect(card(page)).toBeVisible({ timeout: 20_000 });
      await phoneFit(page, card(page));
      await card(page).scrollIntoViewIfNeeded();
    },
  },
  {
    // The card keeps one height whichever day is picked, so the rows under it never move.
    name: 'talk-stock-card-a-day', path: '/tickers/AVGO', user,
    open: async (page: Page) => {
      await expect(card(page)).toBeVisible({ timeout: 20_000 });
      const tall = (await card(page).boundingBox())!.height;
      const day = card(page).getByRole('slider', { name: 'Unusual day to read' });
      await expect(async () => {
        await day.press('Home');
        await expect(card(page).getByText(/^The headlines from .* are no longer kept$/)).toBeVisible({ timeout: 1_000 });
      }).toPass();
      expect(Math.abs((await card(page).boundingBox())!.height - tall), 'the card changed height with the day').toBeLessThanOrEqual(1);
    },
  },
  { name: 'talk-all-coverage', path: '/tickers/AVGO/coverage', user, darkToo: true, open: coverage },
  {
    name: 'talk-all-coverage-a-year', path: '/tickers/AVGO/coverage', user,
    open: async (page: Page) => {
      await coverage(page);
      await expect(async () => {
        await page.getByRole('radio', { name: '1Y' }).click();
        await expect(page.getByText('In 1 year')).toBeVisible({ timeout: 1_000 });
      }).toPass();
      await page.getByTestId('talk-over-time').getByRole('button', { expanded: false }).first().click();
      await phoneFit(page, page.getByTestId('all-coverage'));
    },
  },
  {
    name: 'talk-home', path: '/', user,
    open: async (page: Page) => {
      const talked = page.locator('[data-widget="talked-about"]');
      await expect(talked.getByRole('heading', { name: 'Talked about more than usual' })).toBeVisible({ timeout: 20_000 });
      await phoneFit(page, talked);
      await talked.scrollIntoViewIfNeeded();
    },
  },
  {
    name: 'talk-portfolio', path: '/portfolio', user,
    before: async (page: Page) => {
      const index = closes(GENTLE, 600, 0.5, 400);
      await page.route('**/api/portfolio/frame', (route) => route.fulfill({ json: { audPerUsd: 1.5, rateSession: index.dates.at(-1), indices: { USD: index, AUD: index } } }));
    },
    open: async (page: Page) => {
      const news = page.getByTestId('holdings-in-the-news');
      await expect(news).toBeVisible({ timeout: 20_000 });
      await phoneFit(page, news);
      await news.scrollIntoViewIfNeeded();
    },
  },
];
