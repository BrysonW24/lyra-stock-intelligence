import type { Page } from '@playwright/test';
import { STAND_IN } from '../../playwright.signed-in.config';
import { expect, expectNoCrash, test } from '../e2e/support';
import { DOLLARS, IDEA, pressAndSettle, signIn, startAgain, started } from './loop-page';

/**
 * A signed-in reader's holdings when a save fails: what was typed stays, the page never says saved, and pressing again
 * saves once. tests/e2e/holding-and-radar-actions.e2e.ts has the same for a holding kept on the device. What the
 * account holds is read from the stand-in for Supabase, not from the page.
 */
test.beforeEach(startAgain);

const holding = (page: Page) => page.getByRole('region', { name: 'Holdings' }).getByRole('listitem').filter({ hasText: IDEA });
const CHECK_FIRST = 'Could not reach Lyra, so check your holdings before you try again.';

/** The shares of each holding the account has now. */
async function inTheAccount(): Promise<number[]> {
  const rows = (await (await fetch(`${STAND_IN}/rest/v1/portfolio_positions?select=*`)).json()) as Array<{ user_id: string; quantity: number; is_active: boolean }>;
  return rows.filter((row) => row.user_id === DOLLARS.id && row.is_active).map((row) => Number(row.quantity));
}

/** The next save to this address fails: before it is sent, or after it is saved with only the answer lost. */
const failOnce = (page: Page, address: string, when: 'before' | 'after') =>
  page.route(address, async (route) => {
    if (when === 'after') expect((await (await route.fetch()).json()).ok).toBe(true);
    await route.abort('connectionreset');
  }, { times: 1 });

async function press(page: Page, name: 'Edit' | 'Remove') {
  const details = holding(page).getByRole('button', { name: `${IDEA} details` });
  const action = holding(page).getByRole('button', { name: `${name} ${IDEA}` });
  await started(details);
  if (!(await action.isVisible())) await details.click();
  await action.click();
}

test('a save that fails keeps what was typed, says so, and never saves twice', async ({ page }) => {
  await signIn(page, DOLLARS);
  await page.goto('/holdings');
  await expect(page.getByText('No holdings yet.')).toBeVisible();

  // Add, not sent: nothing is saved and the form still has what was typed.
  const add = page.getByRole('button', { name: 'Add holding' });
  await started(add);
  await add.click();
  await expect(page.getByRole('heading', { name: 'Add holding' })).toBeVisible();
  const quantity = page.locator('input[name="quantity"]');
  await page.locator('input[name="symbol"]').fill(IDEA);
  await page.locator('input[name="symbol"]').press('Escape');
  await quantity.fill('5');
  await page.locator('input[name="averageBuyPrice"]').fill('80');
  await failOnce(page, '**/api/portfolio', 'before');
  await pressAndSettle(page, add, CHECK_FIRST);
  await expect(page.locator('input[name="symbol"]')).toHaveValue(IDEA);
  await expect(quantity).toHaveValue('5');
  await expect(page.locator('input[name="averageBuyPrice"]')).toHaveValue('80');
  expect(await inTheAccount()).toEqual([]);

  // Again, saved with its answer lost: the holdings are read again, and it can't be added a second time.
  await failOnce(page, '**/api/portfolio', 'after');
  await pressAndSettle(page, add, CHECK_FIRST);
  await expect(page.getByText(`${IDEA} is already in your holdings.`)).toBeVisible();
  await expect(page.getByText(`Saved ${IDEA}.`)).toHaveCount(0);
  expect(await inTheAccount()).toEqual([5]);

  // Change, not sent, then sent.
  await page.goto('/holdings');
  await expect(holding(page)).toContainText('5 shares');
  await press(page, 'Edit');
  await quantity.fill('7');
  await failOnce(page, '**/api/portfolio/import', 'before');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await pressAndSettle(page, save, CHECK_FIRST);
  await expect(quantity).toHaveValue('7');
  expect(await inTheAccount()).toEqual([5]);
  await pressAndSettle(page, save, `Saved ${IDEA}.`);
  expect(await inTheAccount()).toEqual([7]);

  // Remove: Keep it changes nothing, a failed one removes nothing, and the next one does.
  await press(page, 'Remove');
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(holding(page)).toContainText('7 shares');
  await press(page, 'Remove');
  await failOnce(page, '**/api/portfolio', 'before');
  const remove = page.getByRole('button', { name: `Remove ${IDEA}`, exact: true });
  await pressAndSettle(page, remove, `Could not reach Lyra, so check whether ${IDEA} is still in your holdings.`);
  expect(await inTheAccount()).toEqual([7]);
  await pressAndSettle(page, remove, `Removed ${IDEA}.`);
  expect(await inTheAccount()).toEqual([]);
  await page.goto('/holdings');
  await expect(page.getByText('No holdings yet.')).toBeVisible();
  await expectNoCrash(page);
});
