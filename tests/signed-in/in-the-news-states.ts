import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
import { phoneFit } from './fall-states';
import { reader } from './session';

/**
 * One company in the news (holding-bad-press-v4-pictures.html), on the made-up stories of news-rows.mjs: AMD, which this
 * reader holds, with a rise, a fall and a second rise and no count saved yet. A second reader holds SWKS, with a year of
 * saved counts and a rise on the chart, and sees ENTG, whose month was an ordinary one. The prices are whatever this copy
 * of the app can read.
 */
const at = { path: '/tickers/AMD/news', user: reader('charts-reader@example.test') };
const usual = { path: '/tickers/SWKS/news', user: reader('press-reader@example.test') };
const card = (page: Page, name: string) => page.getByRole('region', { name });

async function drawn(page: Page) {
  await expect(card(page, 'How loud is it?').getByRole('img')).toBeVisible({ timeout: 20_000 });
  await expect(card(page, 'Is it fading?')).toBeVisible();
  await phoneFit(page, page.getByTestId('in-the-news'));
  // A day is never narrower than the smallest thing a finger or a mouse may be asked to hit.
  const days = await page.getByRole('list', { name: 'Pick a day' }).getByRole('link').evaluateAll((all) => all.map((day) => day.getBoundingClientRect().width));
  expect(days.length).toBeGreaterThan(0);
  for (const width of days) expect.soft(width, 'a day is too narrow to press').toBeGreaterThanOrEqual(44);
}

export const IN_THE_NEWS_STATES = [
  { ...at, name: 'in-the-news', darkToo: true, open: drawn },
  {
    ...at, name: 'in-the-news-a-day',
    open: async (page: Page) => {
      await drawn(page);
      await card(page, 'How did it spread?').getByRole('link', { name: /Peak/ }).click();
      await expect(page.getByText('The day you picked')).toBeVisible();
    },
  },
  {
    ...usual, name: 'in-the-news-usual', darkToo: true,
    open: async (page: Page) => {
      await drawn(page);
      await expect(page.getByText('Its usual, 3')).toBeVisible();
      await expect(card(page, 'This company, or everyone?').getByRole('listitem')).toHaveCount(5);
    },
  },
  {
    ...usual, name: 'in-the-news-usual-a-day',
    open: async (page: Page) => {
      await drawn(page);
      await page.getByRole('list', { name: 'Pick a day' }).getByRole('link').first().click();
      await expect(page.getByText('The day you picked')).toBeVisible();
    },
  },
  {
    ...usual, name: 'in-the-news-usual-month', path: '/tickers/ENTG/news',
    open: async (page: Page) => {
      await expect(card(page, 'How loud is it?').getByRole('img')).toBeVisible({ timeout: 20_000 });
      await expect(card(page, 'Is it fading?')).toHaveCount(0);
      await phoneFit(page, page.getByTestId('in-the-news'));
    },
  },
  { ...at, name: 'in-the-news-never-read', path: '/tickers/XOM/news', open: async (page: Page) => { await expect(page.getByText('Lyra has not read any news about XOM yet')).toBeVisible({ timeout: 20_000 }); } },
];
