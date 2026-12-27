import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
import { reader } from './session';
import { firstPartOnly } from './still-loading';

/**
 * Live trading, What's New and Settings, in the frames their v3 drawings have after the first: a row opened, a name
 * looked for, the page loading, and a read that fails (learn-live-trading-v3.html, learn-whats-new-v3.html,
 * learn-settings-v3.html). learn-account-states.ts has each page as it opens.
 */
const opens = (row: RegExp, sheet: string, words: string) => async (page: Page) => {
  await page.getByRole('button', { name: row }).click();
  await expect(page.getByRole('dialog', { name: sheet }).getByText(words).first()).toBeVisible();
};

/**
 * Live trading's own reads never fail as a whole, so the page is handed a report with no list of blocks, as a broken
 * one would be. The name keeps its length. Only the page's own data has it in this form, never the words on screen.
 */
const brokenReport = async (page: Page) => {
  await page.route((url) => url.pathname === '/trading', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    const answer = await response.text();
    expect(answer, 'the page no longer carries its list of blocks in this form').toContain('\\"blocking\\":');
    return route.fulfill({ response, body: answer.replaceAll('\\"blocking\\":', '\\"stopping\\":') });
  });
};

const looksFor = (words: string, answer: RegExp) => async (page: Page) => {
  await page.getByLabel('Find a name').fill(words);
  await expect(page.getByRole('region', { name: 'Names' }).getByText(answer).first()).toBeVisible();
};

const trading = { path: '/trading', user: reader('alerts-reader@example.test') };
const news = { path: '/whats-new', user: reader('alerts-reader@example.test') };
const settings = { path: '/settings', user: reader('scan-list-reader@example.test') };

export const DRAWN_LEARN_STATES = [
  { ...trading, name: 'learn-live-trading-gate', open: opens(/Paper trading proves it/, 'Paper trading proves it', 'Lyra never ticks a gate ahead of time.') },
  { ...trading, name: 'learn-live-trading-switches', open: opens(/Display only/, 'Safety switches', 'Stops everything') },
  { ...trading, name: 'learn-live-trading-example', open: opens(/Not a real company/, 'Example blocked order', 'Trading is disabled') },
  { ...trading, name: 'learn-live-trading-loading', loading: true as const, before: firstPartOnly('/trading') },
  {
    ...trading, name: 'learn-live-trading-not-read', before: brokenReport,
    open: async (page: Page) => expect(page.getByText('The gate list could not be read just now.')).toBeVisible(),
  },
  {
    ...news, name: 'learn-whats-new-opened',
    open: async (page: Page) => {
      const release = page.locator('details[data-release-details]').first();
      await release.locator('summary').click();
      await expect(release).toHaveAttribute('open', '');
    },
  },
  {
    ...news, name: 'learn-whats-new-older',
    open: async (page: Page) => {
      await page.getByRole('button', { name: /^Show older/ }).click();
      await expect(page.getByRole('list', { name: 'Older releases' })).toBeVisible();
    },
  },
  { ...news, name: 'learn-whats-new-loading', loading: true as const, before: firstPartOnly('/whats-new') },
  {
    ...settings, name: 'account-scan-list-counted',
    open: async (page: Page) => {
      const list = page.getByRole('region', { name: 'Scan list' });
      await expect(list.getByText(/^All 38 scored on the last scan/)).toBeVisible();
      await expect(list.getByRole('list', { name: 'Scanned and on file' }).getByText('4 on file, not scanned')).toBeVisible();
    },
  },
  { ...settings, name: 'account-scan-list-found', open: looksFor('ad', /^2 of 42 names$/) },
  { ...settings, name: 'account-scan-list-no-match', open: looksFor('zz', /^No name matches "zz"$/) },
  { ...settings, name: 'account-scan-list-loading', loading: true as const, before: firstPartOnly('/settings') },
  {
    ...settings, name: 'account-scan-list-not-read', user: reader('no-scan-reader@example.test'),
    open: async (page: Page) => expect(page.getByText('The scan list could not be read just now.')).toBeVisible(),
  },
];
