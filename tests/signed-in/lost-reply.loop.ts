import { STAND_IN } from '../../playwright.signed-in.config';
import { expect, expectNoCrash, test } from '../e2e/support';
import { IDEA, signIn, startAgain, started } from './loop-page';

// Send a real request to the isolated store. Only the browser's copy of the reply is lost.
test.beforeEach(startAgain);

test('a lost reply after a practice fill resolves on return without buying twice', async ({ page }) => {
  await signIn(page);
  const stock = await page.goto(`/tickers/${IDEA}`);
  expect(stock?.status()).toBe(200);
  const tryIt = page.getByRole('button', { name: 'Try it with pretend money' }).first();
  const sheet = page.getByRole('dialog', { name: 'Try it with pretend money' });
  const submissions: string[] = [];
  await page.route('**/api/trading/paper-try', async (route) => {
    const { action } = route.request().postDataJSON();
    submissions.push(action);
    if (action !== 'buy') return route.continue();
    const saved = await route.fetch();
    expect(saved.ok()).toBeTruthy();
    expect((await saved.json()).ok).toBe(true);
    await route.abort('connectionreset');
  });
  await started(tryIt);
  await tryIt.click();
  await sheet.getByRole('button', { name: 'Buy 7 with pretend money' }).click();
  await expect(sheet.getByText('Lyra did not get an answer.')).toBeVisible();
  await page.reload();
  // Let the original reply window pass before asking about the recorded attempt.
  await page.clock.setFixedTime(new Date((await page.evaluate(() => Date.now())) + 40_000));
  await started(tryIt);
  await tryIt.click();
  await expect(sheet.getByText('7 ' + IDEA + ' bought with pretend money')).toBeVisible();
  expect(submissions.filter((action) => action === 'buy')).toHaveLength(1);
  expect(submissions.at(-1)).toBe('bought');
  const rows = await (await fetch(STAND_IN + '/rest/v1/paper_trade_ideas?select=*')).json() as Array<{ symbol: string; paper_trade_id: string }>;
  const fills = rows.filter((row) => row.symbol === IDEA);
  expect(fills).toHaveLength(1);
  const result = await page.goto(`/track-record/trade/${fills[0]!.paper_trade_id}`);
  expect(result?.status()).toBe(200);
  await expectNoCrash(page);
  await expect(page.getByText(IDEA, { exact: false }).first()).toBeVisible();
});
