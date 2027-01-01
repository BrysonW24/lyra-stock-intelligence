import type { Page } from '@playwright/test';
import { asReturningVisitor, expect, expectNoCrash, readLocal, started, stubTickerLookup, test } from './support';

/**
 * Every action on an opened holding, and every one on Today's scan and a name opened from it, pressed in turn on a
 * phone and checked by what it left behind: the words on the page, and what this browser kept. One save is refused
 * first, as a full browser refuses it, so a reader's typed plan is seen to stay and a second press to keep it.
 */
const DAY = 86_400_000;
const iso = (back: number) => new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
const HOLDINGS = 'lyra.portfolio.holdings';
const PLANS = 'lyra.holding.plans';
const SAVED = 'lyra.researchQueue.v1';

interface Held { symbol: string; quantity: number; averageBuyPrice: number }
interface Plan { symbol: string; reason: string; level: number | null }
interface CheckIn { symbol: string; level: number; reason: string }

/** One NVDA holding, put there once: a holding the test removes must not come back when another page loads. */
async function withOneHolding(page: Page) {
  await asReturningVisitor(page);
  await stubTickerLookup(page);
  await page.addInitScript(({ key, bought }) => {
    localStorage.setItem('lyra.tourSeen', 'true');
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify([{ symbol: 'NVDA', quantity: 10, averageBuyPrice: 80, purchaseDate: bought }]));
    }
  }, { key: HOLDINGS, bought: iso(200) });
  const series = (last: number) => ({ dates: [iso(260), iso(200), iso(1)], closes: [98, 100, last], currency: 'USD' });
  await page.route('**/api/portfolio/frame', (route) =>
    route.fulfill({ json: { audPerUsd: 1.5, rateSession: iso(1), indices: { USD: series(108), AUD: series(104) } } }));
  await page.route('**/api/holdings/closes', (route) => route.fulfill({ json: { closes: { NVDA: series(100) } } }));
  await page.route('**/api/holdings/actions', (route) =>
    route.fulfill({ json: { actions: { NVDA: { currency: 'USD', dividends: [{ exDate: iso(60), amount: 0.5 }], splits: [], readAt: new Date().toISOString(), closes: {} } } } }));
  await page.route('**/api/holdings/evidence', (route) =>
    route.fulfill({ json: { ok: true, facts: [], subjects: [], notRead: [], usFilings: true, at: new Date().toISOString() } }));
}

/** This browser refuses to keep one list, as a full one does, until it is told to keep it again with null. */
const refuse = (page: Page, key: string | null) =>
  page.evaluate((refused) => {
    const kept = window as unknown as { realSetItem?: Storage['setItem'] };
    const real = (kept.realSetItem ??= Storage.prototype.setItem);
    Storage.prototype.setItem = function (name: string, value: string) {
      if (name === refused) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      real.call(this, name, value);
    };
  }, key);

async function openHolding(page: Page) {
  await page.goto('/portfolio');
  const way = page.getByRole('button', { name: 'NVDA details', exact: true }).filter({ visible: true }).first();
  await started(way);
  await way.click();
  const opened = page.locator('[data-holding-page="NVDA"]');
  await expect(opened).toBeVisible();
  return opened;
}

/** Log a trade, Edit and Remove sit one tap down, in the More row. */
async function openMore(page: Page) {
  const opened = await openHolding(page);
  await opened.locator('[data-row-more] summary').click();
  return opened;
}

test('a check-in and a plan are kept from an opened holding, and a refused plan keeps its words', async ({ page, problems }) => {
  await withOneHolding(page);
  let opened = await openHolding(page);

  // How confident are you today: the number and the reason, then the day's answer, then the list of past ones.
  await opened.getByRole('button', { name: 'How confident are you in NVDA today?' }).click();
  const checkIn = page.locator('[data-check-in-page="NVDA"]');
  await checkIn.getByRole('radio', { name: '4', exact: true }).click();
  await checkIn.getByLabel('Why, in a line').fill('data centre demand');
  await checkIn.getByRole('button', { name: 'Save and see the evidence' }).click();
  const answer = checkIn.locator('[data-check-in-answer]');
  await expect(answer).toContainText('4 of 5');
  await expect(answer).toContainText('Your reason: data centre demand');
  expect(await readLocal<CheckIn[]>(page, 'lyra.check-ins')).toEqual([expect.objectContaining({ symbol: 'NVDA', level: 4, reason: 'data centre demand' })]);

  await checkIn.getByRole('button', { name: "Change today's answer" }).click();
  await checkIn.getByRole('radio', { name: '2', exact: true }).click();
  await checkIn.getByRole('button', { name: 'Save and see the evidence' }).click();
  await expect(answer).toContainText('2 of 5');
  expect(await readLocal<CheckIn[]>(page, 'lyra.check-ins'), 'a changed answer takes the place of the first').toEqual([expect.objectContaining({ symbol: 'NVDA', level: 2 })]);

  await checkIn.getByRole('button', { name: 'Open your check-ins' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your check-ins' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to today', exact: true }).click();
  await expect(answer).toBeVisible();
  await checkIn.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(opened).toBeVisible();

  // The plan, refused once by the browser.
  await opened.getByRole('button', { name: 'Add plan for NVDA' }).click();
  const sheet = page.getByRole('dialog', { name: /^Your plan for / });
  const why = sheet.getByLabel('Why you own it');
  await why.fill('Sells the chips every data centre needs');
  await sheet.getByLabel(/^Your level/).fill('90');
  await refuse(page, PLANS);
  await sheet.getByRole('button', { name: 'Save plan' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('This browser would not save your plan.');
  await expect(why, 'the typed words stay').toHaveValue('Sells the chips every data centre needs');
  await expect(sheet.getByLabel(/^Your level/)).toHaveValue('90');
  expect(await readLocal<Plan[]>(page, PLANS), 'nothing was kept, and the page did not say it was').toBeNull();

  await refuse(page, null);
  await sheet.getByRole('button', { name: 'Save plan' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('Plan saved on this device.')).toBeVisible();
  const kept = [expect.objectContaining({ symbol: 'NVDA', reason: 'Sells the chips every data centre needs', level: 90 })];
  expect(await readLocal<Plan[]>(page, PLANS)).toEqual(kept);

  // Both are there after the page is loaded again, and Cancel changes nothing.
  opened = await openHolding(page);
  await opened.getByRole('button', { name: 'Edit plan for NVDA' }).click();
  await expect(why).toHaveValue('Sells the chips every data centre needs');
  await why.fill('Something else');
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toBeHidden();
  expect(await readLocal<Plan[]>(page, PLANS)).toEqual(kept);
  await expectNoCrash(page);
  expect(problems).toEqual([]);
});

test('an opened holding shows its dividends, trades and what-if, and Open and Back lead where they say', async ({ page, problems }) => {
  await withOneHolding(page);
  let opened = await openHolding(page);

  const record = opened.locator('[data-holding-trades="NVDA"]');
  await record.locator('summary').filter({ hasText: 'Dividends' }).click();
  await expect(record.getByRole('heading', { name: 'Dividends and splits' })).toBeVisible();
  await record.locator('summary').filter({ hasText: 'Trades' }).click();
  await expect(record.getByText('No trades logged in NVDA yet.')).toBeVisible();
  await expect(record.getByRole('link', { name: 'Trade log' })).toHaveAttribute('href', '/trades');

  await opened.getByRole('button', { name: 'What if you sold some NVDA' }).click();
  const whatIf = page.locator('[data-what-if-sell="NVDA"]');
  await whatIf.getByRole('radio', { name: '50%', exact: true }).click();
  await expect(whatIf.getByRole('radio', { name: '50%', exact: true })).toBeChecked();
  await expect(whatIf.locator('[data-what-if-shares]')).toContainText('5 of your shares');
  expect(await readLocal<Held[]>(page, HOLDINGS), 'a what-if sells nothing').toEqual([expect.objectContaining({ symbol: 'NVDA', quantity: 10 })]);
  await whatIf.getByRole('button', { name: 'Back to NVDA', exact: true }).click();
  await expect(opened).toBeVisible();

  await opened.getByRole('button', { name: 'Back to Portfolio', exact: true }).click();
  await expect(opened).toBeHidden();
  opened = await openHolding(page);
  await opened.getByRole('link', { name: 'Open NVDA', exact: true }).click();
  await expect(page).toHaveURL(/\/tickers\/NVDA$/);
  await expectNoCrash(page);
  expect(problems).toEqual([]);
});

test('a trade, an edit and a removal from an opened holding each change what is held', async ({ page, problems }) => {
  await withOneHolding(page);
  let opened = await openMore(page);

  await opened.getByRole('button', { name: 'Log a trade in NVDA' }).click();
  const sheet = page.getByRole('dialog', { name: 'Log a trade' });
  await expect(sheet.getByLabel('Ticker'), 'the form opens on the holding it was opened from').toHaveValue('NVDA');
  await sheet.getByLabel('Shares').fill('10');
  await sheet.getByLabel('Price per share').fill('120');
  await sheet.getByRole('button', { name: 'Log trade' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('Trade logged in NVDA, in your trade log')).toBeVisible();
  // 10 bought at US$80 and 10 at US$120 are 20 at US$100.
  expect(await readLocal<Held[]>(page, HOLDINGS)).toEqual([expect.objectContaining({ symbol: 'NVDA', quantity: 20, averageBuyPrice: 100 })]);
  // Opened afresh, the holding's own Trades row has it.
  opened = await openMore(page);
  const trades = opened.locator('[data-holding-trades="NVDA"] details').filter({ hasText: 'Trade log' });
  await trades.locator('summary').click();
  await expect(trades).toContainText(/Bought 10 at/);

  await opened.getByRole('link', { name: 'Edit NVDA' }).click();
  await expect(page).toHaveURL(/\/holdings$/);
  await expect(page.getByRole('heading', { name: 'Edit NVDA' })).toBeVisible();
  await page.getByLabel('Quantity').fill('15');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved NVDA.')).toBeVisible();
  expect(await readLocal<Held[]>(page, HOLDINGS)).toEqual([expect.objectContaining({ symbol: 'NVDA', quantity: 15, averageBuyPrice: 100 })]);

  // Remove closes the holding and can be taken back; left alone, it is gone for good.
  opened = await openMore(page);
  await opened.getByRole('button', { name: 'Remove NVDA' }).click();
  await expect(opened).toBeHidden();
  await expect(page.getByText('Removed NVDA.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Removed NVDA.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'NVDA details', exact: true }).filter({ visible: true }).first()).toBeVisible();
  expect(await readLocal<Held[]>(page, HOLDINGS)).toEqual([expect.objectContaining({ symbol: 'NVDA', quantity: 15 })]);

  opened = await openMore(page);
  await opened.getByRole('button', { name: 'Remove NVDA' }).click();
  await expect.poll(() => readLocal<Held[]>(page, HOLDINGS)).toEqual([]);
  await page.goto('/portfolio');
  await expect(page.getByText('No holdings yet.')).toBeVisible();
  await expectNoCrash(page);
  expect(problems).toEqual([]);
});

test("Today's scan: each control changes the list, and an opened name leads to its page and is saved", async ({ page }) => {
  await withOneHolding(page);
  await page.goto('/radar');
  const main = page.getByRole('main');
  const rows = main.locator('li > button');
  const symbols = async () => (await rows.locator('span.truncate').allTextContents()).map((words) => words.trim());
  const chips = page.getByRole('group', { name: 'Which names' });
  await started(chips.getByRole('button', { name: 'Portfolio' }));

  // Which names: the one name held here, then all of them.
  await chips.getByRole('button', { name: 'Portfolio' }).click();
  await expect.poll(symbols).toEqual(['NVDA']);
  await chips.getByRole('button', { name: 'Your list' }).click();
  await expect(main.getByText("Nothing on your list is in today's scan.")).toBeVisible();
  await main.getByRole('button', { name: /^Show all \d+$/ }).click();
  await expect(chips.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Filter and sort: the sheet's button says how many names there are, and the list is in the order picked.
  await main.getByRole('button', { name: 'Filter and sort' }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter and sort' });
  await sheet.getByRole('group', { name: 'Sort by' }).locator('label').filter({ hasText: 'Ticker, A to Z' }).click();
  const show = sheet.getByRole('button', { name: /^Show \d+ names?$/ });
  const count = Number((await show.textContent())!.match(/\d+/)![0]);
  await show.click();
  await expect(sheet).toBeHidden();
  const showAll = main.getByRole('button', { name: `Show all ${count}`, exact: true });
  if (await showAll.isVisible()) await showAll.click();
  await expect(rows).toHaveCount(count);
  const listed = await symbols();
  expect(listed).toEqual([...listed].sort((a, b) => a.localeCompare(b)));

  // A name: Back to the list, in again, then its own page.
  const symbol = listed[0]!;
  await rows.first().click();
  await expect(main.getByRole('heading', { level: 1, name: symbol, exact: true })).toBeVisible();
  await main.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(main.getByRole('heading', { level: 1, name: "Today's scan" })).toBeVisible();
  await rows.first().click();
  await main.getByRole('link', { name: `Open ${symbol}`, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/tickers/${symbol}$`));

  // Save sits on More about, and Saved is where it goes. Remove there takes it off this device.
  await page.getByTestId('ticker-who').click();
  await expect(page).toHaveURL(new RegExp(`/tickers/${symbol}/more$`));
  const save = page.getByRole('button', { name: 'Save for research' });
  await started(save);
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  expect(await readLocal<{ symbol: string }[]>(page, SAVED)).toEqual([expect.objectContaining({ symbol })]);
  await page.goto('/saved');
  await page.getByRole('button', { name: `${symbol} details`, exact: true }).click();
  await page.getByRole('button', { name: `Remove ${symbol}`, exact: true }).click();
  await expect.poll(() => readLocal<{ symbol: string }[]>(page, SAVED)).toEqual([]);
  await expect(page.getByRole('button', { name: `${symbol} details`, exact: true })).toHaveCount(0);
  await expectNoCrash(page);
});
