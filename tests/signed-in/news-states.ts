import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
import { reader } from './session';

/** News that matters on made-up stories (news-rows.mjs), for a person to set beside explore-intelligence-v3.html: the feed, the reader's own names, and a story opened. */
const user = reader('charts-reader@example.test');

export const NEWS_STATES = [
  {
    name: 'news-that-matters', path: '/intelligence', user,
    open: async (page: Page) => { await expect(page.getByRole('region', { name: 'Most talked about' })).toBeVisible(); },
  },
  {
    name: 'news-yours', path: '/intelligence', user,
    open: async (page: Page) => {
      await page.getByRole('button', { name: 'Yours', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Most talked about' })).toBeHidden();
    },
  },
  {
    name: 'news-story', path: '/intelligence', user,
    open: async (page: Page) => {
      await page.getByRole('link', { name: /^A made-up headline about an export rule/ }).click();
      await expect(page.getByRole('region', { name: 'Names in this story' })).toBeVisible({ timeout: 30_000 });
    },
  },
];
