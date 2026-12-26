import type { Page } from '@playwright/test';
import { STAND_IN } from '../../playwright.signed-in.config';
import { expect, expectNoCrash, test } from '../e2e/support';
import { IDEA, pictures, signIn, startAgain, started } from './loop-page';

/**
 * The button in the morning message, walked by following its link: Test an idea opens on the share it names. Telegram
 * opens a link in a browser of its own, so the first walk arrives with nobody signed in and goes through the app's own
 * Sign in form. The link never places a trade: what is kept is counted before either tap.
 */
const LINK = `/test-an-idea?symbol=${IDEA}`;
const PIN = '246813';
const card = (page: Page) => page.locator('[data-loop-card="opened"]');
const tryIt = (page: Page) => card(page).getByRole('button', { name: 'Try it with pretend money' });

async function kept(): Promise<Array<{ symbol: string; came_from: string | null }>> {
  return (await (await fetch(`${STAND_IN}/rest/v1/paper_trade_ideas?select=*`)).json()) as Array<{ symbol: string; came_from: string | null }>;
}

/** The share, its price, its risk and the button, with nothing pressed for the reader. */
async function seesTheShare(page: Page) {
  await expect(card(page)).toContainText('Northwind Robotics');
  await expect(card(page)).toContainText('US$84.10');
  await expect(card(page).getByRole('region', { name: 'What could go wrong' })).toContainText(/Its biggest fall in the past year was \d+(\.\d)?%, November to December\./);
  await expect(tryIt(page)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await kept()).map((row) => row.symbol), 'opening the link bought something').toEqual(['NVDA']);
}

test.beforeEach(startAgain);

test('signed out: the link asks for a sign in, and comes back to that share', async ({ page }, info) => {
  const email = `from-message-${info.project.name}@example.test`;
  // Someone who joined and set up before today. The sample readers have no PIN to type.
  const joined = await fetch(`${STAND_IN}/auth/v1/signup?redirect_to=${encodeURIComponent('http://localhost/auth/callback')}`, { method: 'POST', body: JSON.stringify({ email, password: PIN, data: { onboarded: true } }) });
  expect(joined.ok).toBe(true);
  const { link } = (await (await fetch(`${STAND_IN}/sent-link?email=${encodeURIComponent(email)}`)).json()) as { link: string };
  expect((await fetch(link, { redirect: 'manual' })).status).toBe(303);

  await page.goto(LINK);
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole('link', { name: 'Sign in', exact: true }).first().click();
  await expect(page).toHaveURL(/\/auth\/login$/);
  const press = page.getByRole('button', { name: 'Sign in', exact: true });
  await started(press);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="pin"]').fill(PIN);
  await press.click();

  await expect(page).toHaveURL(new RegExp(`/test-an-idea\\?symbol=${IDEA}$`));
  await seesTheShare(page);
  await expectNoCrash(page);
});

test('signed in: the link opens the share, and two taps keep it as tried from a message', async ({ page }, info) => {
  await signIn(page);
  await page.goto(LINK);
  await seesTheShare(page);
  await pictures(page, info, 'opened-share');

  await started(tryIt(page));
  await tryIt(page).click();
  const sheet = page.getByRole('dialog', { name: 'Try it with pretend money' });
  await expect(sheet.getByText('What could go wrong')).toBeVisible();
  // A$1,000 is picked already. At US$84.10 and 1.5385 it buys 7, costs included.
  await sheet.getByRole('button', { name: 'Buy 7 with pretend money' }).click();
  await expect(sheet.getByText(`7 ${IDEA} bought with pretend money`)).toBeVisible();
  expect((await kept()).find((row) => row.symbol === IDEA)?.came_from).toBe('message_link');

  // The same link again: it is being tried, so a second buy is not offered.
  await page.goto(LINK);
  await expect(card(page)).toContainText('You are trying it');
  await expect(tryIt(page)).toHaveCount(0);
  await expect(page.locator('[data-loop-card="trying"]')).toContainText(IDEA);
  await expectNoCrash(page);
});

test('a share Lyra does not scan: the page says why, and the way on is today\'s idea', async ({ page }) => {
  await signIn(page);
  await page.goto('/test-an-idea?symbol=ZZZQ');
  await expect(card(page)).toContainText("You can't try this one with pretend money yet, because Lyra has no scan of it.");
  await expect(tryIt(page)).toHaveCount(0);
  await card(page).getByRole('link', { name: "See today's idea" }).click();
  await expect(page).toHaveURL(/\/test-an-idea$/);
  await expect(page.locator('[data-loop-card="idea"]')).toContainText(IDEA);
  await expectNoCrash(page);
});
