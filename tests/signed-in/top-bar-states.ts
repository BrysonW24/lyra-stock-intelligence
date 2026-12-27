import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
import { reader } from './session';

/**
 * The top bar and its two panels (top-bar-v3.html): the bell's and the account picture's. A phone has no bell, so there
 * the bell's panel is one step into the menu.
 */
const picture = (page: Page) => page.locator('header').first().getByRole('button', { name: 'Account menu' });
const onPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 640;

async function openMenu(page: Page) {
  // The button is drawn before it works, so it is pressed until the menu opens.
  await expect(async () => {
    if (!(await page.getByRole('button', { name: 'Sign out' }).isVisible())) await picture(page).click();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 2_000 });
  }).toPass();
}

async function openAlerts(page: Page) {
  if (onPhone(page)) {
    await openMenu(page);
    await page.getByTestId('menu-alerts').click();
  } else {
    const bell = page.locator('header').first().getByRole('button', { name: /^Alerts/ });
    await expect(async () => {
      if ((await bell.getAttribute('aria-expanded')) !== 'true') await bell.click();
      await expect(page.getByRole('dialog', { name: 'Alerts' })).toBeVisible({ timeout: 2_000 });
    }).toPass();
  }
  // The switch waits for the account's own answer.
  await expect(page.getByRole('switch', { name: 'Quiet hours' })).toBeVisible({ timeout: 30_000 });
}

const fullView = async (page: Page) => {
  await page.context().addCookies([{ name: 'lyra_view', value: 'full', domain: 'localhost', path: '/' }]);
};

const on = { path: '/watchlist', user: reader('alerts-reader@example.test') };
const briefs = { path: '/watchlist', user: reader('briefs-reader@example.test') };

export const TOP_BAR_STATES = [
  { ...on, name: 'top-bar-alerts-on', open: openAlerts },
  { ...briefs, name: 'top-bar-briefs-only', open: openAlerts },
  {
    ...briefs, name: 'top-bar-mute',
    open: async (page: Page) => {
      await openAlerts(page);
      await page.getByRole('button', { name: /^Mute/ }).click();
      await expect(page.getByRole('button', { name: '15 minutes' })).toBeVisible();
    },
  },
  { ...on, name: 'top-bar-menu', open: openMenu },
  { ...on, name: 'top-bar-menu-full-view', before: fullView, open: openMenu },
];
