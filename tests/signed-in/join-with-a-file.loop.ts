import type { Page } from '@playwright/test';
import { STAND_IN } from '../../playwright.signed-in.config';
import { expect, expectNoCrash, test } from '../e2e/support';
import { IDEA, startAgain, started } from './loop-page';

/**
 * One new account from its first screen to its first holding, without a break: Create account, the link from the email,
 * a broker file that cannot be read, a second file that can, a holding with no purchase day, and Holdings opened again
 * from nothing. The reader, both files, the share and the database are all made up.
 */
test.beforeEach(startAgain);

const box = (page: Page, name: string) => page.locator(`input[name="${name}"]`);
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });
const button = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name, exact: true });
const choose = (page: Page, name: string, ...lines: string[]) =>
  page.getByRole('main').locator('input[type="file"]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });

test('a new account joins, retries a file that failed, and keeps a holding with no purchase day', async ({ page }, info) => {
  const email = `first-file-${info.project.name}@example.test`;

  await page.goto('/auth/signup');
  await started(button(page, 'Create account'));
  await box(page, 'firstName').fill('Sam');
  await box(page, 'lastName').fill('Sample');
  await box(page, 'email').fill(email);
  await box(page, 'pin').fill('246813');
  await button(page, 'Create account').click();
  await expect(heading(page, 'Check your email')).toBeVisible();
  const { link } = (await (await fetch(`${STAND_IN}/sent-link?email=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(link);
  await expect(heading(page, 'What do you own?')).toBeVisible();

  // The first file cannot be read. It says so, and both ways on are there.
  await started(button(page, 'Load your CommSec file'));
  await choose(page, 'notes.csv', 'this is not a broker file');
  await expect(page.getByText('That file could not be read')).toBeVisible();
  await expect(button(page, 'Try another file')).toBeVisible();
  await expect(button(page, 'Type a holding')).toBeVisible();

  // The second can, and it names no day for the purchase. The reader is told before they save it.
  await choose(page, 'trades.csv', 'Symbol,Side,Units,Price,Currency', `${IDEA},Buy,12,75,USD`);
  await expect(heading(page, /^1 holding found/)).toBeVisible();
  await expect(page.getByText('That file could not be read')).toHaveCount(0);
  await button(page, 'Fix one').click();
  await expect(page.getByText('No purchase date')).toBeVisible();
  await button(page, 'Done').click();
  await button(page, 'This is mine').click();

  // The goal can wait. The last screen asks for the missing day and does not need it.
  await expect(heading(page, 'Your goal')).toBeVisible();
  await button(page, 'Skip').click();
  await expect(page.getByRole('button', { name: /^Add the day you bought/ })).toBeVisible();
  await button(page, 'Open Home').click();
  await expect(page).toHaveURL(/localhost:\d+\/$/);

  // Opened again from nothing: one holding, as the file had it, and no day made up for it.
  await page.goto('/holdings');
  const holding = page.getByRole('region', { name: 'Holdings' }).getByRole('listitem').filter({ hasText: IDEA });
  await expect(holding).toHaveCount(1);
  await expect(holding).toContainText('12 shares');
  await expect(holding.getByText(/^Bought \d/)).toHaveCount(0);
  await expectNoCrash(page);
});
