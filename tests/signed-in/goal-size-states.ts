import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
import { answers, phoneFit } from './fall-states';
import { reader } from './session';

/** What a share would mean for a goal, and the reader's two limits, as goal-everything-v3.html draws them. The closes and the fall limit are made up. */
const user = reader('goal-size-reader@example.test');
const card = (page: Page) => page.getByRole('region', { name: 'For your goal' });
const limits = (says: string | RegExp) => async (page: Page) => {
  await expect(page.getByRole('region', { name: 'Deepest fall you would sit through' }).getByText(says).first()).toBeVisible({ timeout: 45_000 });
  await phoneFit(page, page.locator('main').first());
};

export const GOAL_SIZE_STATES = [
  { name: 'goal-limits', path: '/goal/limits', user, darkToo: true, before: answers({}), open: limits(/^Deepest since/) },
  { name: 'goal-limits-not-set', path: '/goal/limits', user, before: answers({ limit: { ok: true, limitPct: null } }), open: limits('Not set') },
  { name: 'goal-limits-not-read', path: '/goal/limits', user, before: answers({ unread: true }), open: limits(/Past prices could not be read/) },
  {
    name: 'stock-for-your-goal', path: '/tickers/NVDA', user, darkToo: true, before: answers({}),
    open: async (page: Page) => {
      await expect(card(page).getByText(/cash in this share/)).toBeVisible({ timeout: 45_000 });
      // The same card follows the reasons on a phone and sits with the actions on a laptop.
      await expect(card(page)).toHaveCount(1);
      const laptop = await page.evaluate(() => matchMedia('(min-width: 1024px)').matches);
      const slot = page.getByTestId(laptop ? 'ticker-goal-laptop' : 'ticker-goal-phone');
      await expect(slot).toBeVisible();
      const previous = page.getByTestId(laptop ? 'ticker-actions' : 'ticker-score');
      const above = await previous.boundingBox();
      const below = await slot.boundingBox();
      expect(above).not.toBeNull();
      expect(below).not.toBeNull();
      expect(below!.y).toBeGreaterThanOrEqual(above!.y + above!.height - 1);
      await phoneFit(page, card(page));
      await card(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    },
  },
];
