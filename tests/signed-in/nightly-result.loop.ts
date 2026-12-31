import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Page, TestInfo } from '@playwright/test';
import { LATER } from '../../playwright.loop.config';
import { STAND_IN } from '../../playwright.signed-in.config';
import { expect, expectNoCrash, test } from '../e2e/support';
import { FOLLOWER, IDEA, pictures, signIn, startAgain, started } from './loop-page';

/**
 * Lyra works out a pretend trade's result itself. Five pretend buys are made in the browser on Wed 23 Dec, each at
 * US$50.05 with a target of US$55 and a stop of US$45. The nightly job then runs for real on Wed 6 Jan, on made-up
 * daily prices (nightly-job.py, nightly-prices.json), and Track Record is opened that evening. One trade reaches its
 * target, one its stop and one neither. Two have a day with no price. Where that is a day before the fifth, the fifth
 * day's own close still gives the real result; where it is the fifth day itself, the result is not read yet. A stop or
 * target needs every day, so for both Lyra speaks only for the days before the missing one.
 * No result here is in a sample row: every one was worked out by the job.
 */
const TRADES = ['TGTQ', 'STPQ', 'NTHQ', 'GAPQ', 'DUEQ'];

async function buy(page: Page, symbol: string) {
  await page.goto(`/tickers/${symbol}`);
  const tryIt = page.getByRole('button', { name: 'Try it with pretend money' }).first();
  await started(tryIt);
  await tryIt.click();
  const sheet = page.getByRole('dialog', { name: 'Try it with pretend money' });
  await sheet.getByRole('textbox', { name: 'Stop (US$)' }).fill('45');
  await sheet.getByRole('textbox', { name: 'Target (US$)' }).fill('55');
  await sheet.getByRole('button', { name: /^Buy \d+ with pretend money$/ }).click();
  await expect(sheet.getByText(new RegExp(`^\\d+ ${symbol} bought with pretend money$`))).toBeVisible();
}

type Kept = Record<string, unknown> & { symbol: string };
async function kept(): Promise<Kept[]> {
  return (await fetch(`${STAND_IN}/rest/v1/paper_trade_ideas?select=*&user_id=eq.${FOLLOWER.id}&order=bought_at.asc`)).json();
}

/** The job as the nightly workflow starts it, with this machine's stand-in for its database and no other setting. */
async function runTheNightlyJob() {
  const { PATH, HOME, LD_LIBRARY_PATH } = process.env;
  await promisify(execFile)('python3', [join(__dirname, 'nightly-job.py')], {
    env: { NODE_ENV: 'test', PATH, HOME, LD_LIBRARY_PATH, SUPABASE_URL: STAND_IN, SUPABASE_SERVICE_ROLE_KEY: 'sample.service.key' },
    timeout: 60_000,
  });
}

const row = (page: Page, symbol: string) =>
  page.locator('#pretend-trades').getByRole('list', { name: 'Your pretend trades, newest first' }).locator(':scope > li').filter({ hasText: symbol });

/** Opens one trade and gives the line that starts with `name`, such as its target. */
async function open(page: Page, symbol: string) {
  await row(page, symbol).getByRole('button', { name: `${symbol} details` }).click();
  const lines = row(page, symbol).getByRole('list', { name: `${symbol} pretend trade` }).getByRole('listitem');
  await expect(lines.first()).toBeVisible();
  return (name: string) => lines.filter({ hasText: new RegExp(`^${name}`) });
}

test.beforeEach(startAgain);

test('signed in: the nightly job works out five pretend trades, and Track Record says what it found', async ({ page }, info) => {
  await signIn(page, FOLLOWER);

  await test.step('five pretend buys, none with a result', async () => {
    for (const symbol of TRADES) await buy(page, symbol);
    const rows = await kept();
    expect(rows.map(({ symbol }) => symbol)).toEqual(TRADES);
    for (const each of rows) {
      expect(each).toMatchObject({ entry_price: 50.05, stop_price: 45, target_price: 55, index_symbol: 'QQQ', index_entry_price: 620 });
      expect(each).toMatchObject({ return_5d: null, index_return_5d: null, stop_reached_on: null, target_reached_on: null, levels_checked_to: null });
    }
  });

  await test.step('the nightly job runs, and Track Record is opened that evening', async () => {
    await runTheNightlyJob();
    await page.clock.setFixedTime(new Date(LATER.at));
    await page.goto(`${LATER.url}/track-record#pretend-trades`);
    await expect(page.locator('#pretend-trades').getByText('5 ideas kept')).toBeVisible();
    await started(row(page, 'TGTQ').getByRole('button', { name: 'TGTQ details' }));
    await pictures(page, info, 'nightly-result');
  });

  await test.step('one reached its target, on the first day it did', async () => {
    await expect(row(page, 'TGTQ')).toContainText('5 days from 23 Dec');
    await expect(row(page, 'TGTQ')).toContainText('+8.4%');
    await expect(row(page, 'TGTQ')).toContainText('Index +1.0%');
    const line = await open(page, 'TGTQ');
    await expect(line('Target')).toContainText('Target US$55.00Reached 29 Dec');
    await expect(line('Stop')).toContainText('Stop US$45.00Not reached by 5 Jan');
  });

  await test.step('one reached its stop, though it closed above it', async () => {
    await expect(row(page, 'STPQ')).toContainText('-7.3%');
    await expect(row(page, 'STPQ')).toContainText('Index +1.0%');
    const line = await open(page, 'STPQ');
    await expect(line('Target')).toContainText('Target US$55.00Not reached by 5 Jan');
    await expect(line('Stop')).toContainText('Stop US$45.00Reached 30 Dec');
  });

  await test.step('one reached neither, and the day still trading is not counted', async () => {
    await expect(row(page, 'NTHQ')).toContainText('+2.4%');
    await expect(row(page, 'NTHQ')).toContainText('Index +1.0%');
    const line = await open(page, 'NTHQ');
    await expect(line('Target')).toContainText('Target US$55.00Not reached by 5 Jan');
    await expect(line('Stop')).toContainText('Stop US$45.00Not reached by 5 Jan');
  });

  await test.step('one has a day before the fifth with no price: the fifth day still gives its real result', async () => {
    // 29 Dec is missing. The fifth trading day is 31 Dec, at 55.50. Counting only the days read would use 4 Jan, and say +11.5%.
    await expect(row(page, 'GAPQ')).toContainText('5 days from 23 Dec');
    await expect(row(page, 'GAPQ'), 'the result is not from the fifth trading day').toContainText('+10.9%');
    await expect(row(page, 'GAPQ')).toContainText('Index +1.0%');
    // Its target was touched on 30 Dec, after the day that could not be read, so Lyra can only speak for 28 Dec.
    const line = await open(page, 'GAPQ');
    await expect(line('Target')).toContainText('Target US$55.00Not reached by 28 Dec');
    await expect(line('Stop')).toContainText('Stop US$45.00Not reached by 28 Dec');
  });

  await test.step('one has no price on the fifth day itself: it says so, and no later day stands in for it', async () => {
    await expect(row(page, 'DUEQ'), 'a result was given with the fifth day missing').toContainText('5-day result not read yet');
    await expect(row(page, 'DUEQ')).not.toContainText('%');
    const line = await open(page, 'DUEQ');
    await expect(line('After 5 days')).toContainText('Not read yet');
    // Its target was touched on 4 Jan, after the missing day.
    await expect(line('Target')).toContainText('Target US$55.00Not reached by 30 Dec');
    await expect(line('Stop')).toContainText('Stop US$45.00Not reached by 30 Dec');
    await pictures(page, info, 'nightly-result-missing-days');
  });

  await test.step('the counts add up, with the unread one in neither side', async () => {
    const mine = page.locator('#pretend-trades');
    await expect(mine.getByText('3 ahead, 1 behind')).toBeVisible();
    await expect(mine.getByText('Of 5 ideas you have kept. One has no result yet.')).toBeVisible();
    await expectNoCrash(page);
  });
});

/** What one trade's page has to say, as a person would write it down. */
type Answer = { put: string; became: string; move: string; inFund: string; points: string };

const dollars = (value: number) => `US$${Math.round(value).toLocaleString('en-US')}`;
/** The change from one price to a later one, in percent to one place. */
const change = (from: number, to: number) => Math.round((to / from - 1) * 1000) / 10;
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}`;

/**
 * The sum behind an answer, in plain arithmetic: the money put in, what it became, and the same money in the fund, which
 * was at US$620 at every buy. None of it is the app's own code, so a fault there cannot be in here as well.
 */
function sum({ shares, paid, end, fund }: { shares: number; paid: number; end: number; fund: number }): Answer {
  const put = shares * paid;
  return {
    put: dollars(put),
    became: dollars(shares * end),
    move: `${signed(change(paid, end))}%`,
    inFund: dollars((put * fund) / 620),
    points: signed(change(paid, end) - change(620, fund)),
  };
}

/**
 * The early sale, put into the made-up database as the app leaves one: when it was sold, the price it was filled at, and
 * the fund's close that day. TGTQ closed at 52.90 on Mon 28 Dec, and a pretend sale is filled 0.1% under the price. It is
 * not pressed in the browser, because the stand-in keeps no sale and the app's own prices here stop at 23 Dec.
 */
async function sellEarly(trade: Kept) {
  const reply = await fetch(`${STAND_IN}/rest/v1/paper_trade_ideas?paper_trade_id=eq.${trade.paper_trade_id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ index_exit_price: 623, paper_trades: { ...(trade.paper_trades as object), exit_time: '2026-12-28T21:30:00Z', exit_price: 52.85 } }),
  });
  expect(reply.ok).toBe(true);
}

/** From a trade's row on Track Record to its own page, which has to give the sum's own figures. */
async function openTheAnswer(page: Page, info: TestInfo, symbol: string, { said, over, answer, picture }: { said: string; over: string; answer: Answer; picture: string }) {
  await page.goto(`${LATER.url}/track-record#pretend-trades`);
  await started(row(page, symbol).getByRole('button', { name: `${symbol} details` }));
  await open(page, symbol);
  await row(page, symbol).getByRole('link', { name: 'Did it pay?' }).click();
  await expect(page).toHaveURL(/\/track-record\/trade\/[0-9a-f-]+$/);
  const paid = page.getByRole('region', { name: 'Did it pay?' });
  for (const words of [`${said} ${answer.put} became`, answer.became, `${answer.move} ${over}`, `In the Nasdaq-100 fund: ${answer.inFund}`]) {
    await expect(paid.getByText(words, { exact: true })).toBeVisible();
  }
  // One trade is one trade, whether it paid or not.
  await expect(paid.getByText('One trade cannot show that a reason works.')).toBeVisible();
  await pictures(page, info, picture);
  await expectNoCrash(page);
}

const points = (page: Page) => page.getByRole('region', { name: 'Points against the fund' }).locator('dl > div');
const idea = (page: Page) => page.getByRole('region', { name: 'The idea you tried' });

/**
 * The founder's goal 2 from end to end, as one reader walks it: set a goal, see an idea with its evidence and its risk,
 * try it with pretend money in two taps, then read on Track Record whether it paid. That idea paid. Beside it are one
 * that lost and one sold early, so each answer "Did it pay?" can give is read on the app's own page. The nightly job
 * works out every result, and every figure is set against a sum done here by hand from nightly-prices.json.
 *
 * No line over time is drawn: the app's own prices here stop on the day of the buy. did-it-pay-states.ts pictures it.
 */
test('signed in: a goal, an idea in two taps, then one that paid, one that lost and one sold early', async ({ page }, info) => {
  // Three trades, each opened on its own page with its pictures, after the goal and the nightly job.
  test.setTimeout(180_000);
  await signIn(page, FOLLOWER);

  await test.step('set a goal, and the growth it needs is right', async () => {
    await page.goto('/goal/set');
    const box = (label: string) => page.getByLabel(label, { exact: true });
    await started(box('Target'));
    await expect(box('Have now')).toHaveValue(/10,000$/);
    await box('Target').fill('50000');
    await box('By').fill('2032-06-30');
    await box('Monthly (optional)').fill('500');
    await expect(page.getByRole('region', { name: 'What it needs' }).getByText('4.5% a year', { exact: true })).toBeVisible();
    // By hand: US$10,000 growing at 4.5% a year, and US$500 more in each of the 66 months from January 2027 to June 2032.
    let have = 10_000;
    for (let month = 0; month < 66; month += 1) have = have * 1.045 ** (1 / 12) + 500;
    expect(Math.round(have / 100) * 100).toBe(50_000);
    await page.getByRole('button', { name: 'Save goal' }).click();
    await expect(page.locator('#goal').getByText(/^Towards .*50,000$/)).toBeVisible();
  });

  const sheet = page.getByRole('dialog', { name: 'Try it with pretend money' });
  let evidence: string[] = [];

  await test.step('see an idea with its evidence', async () => {
    await page.goto('/');
    await page.locator(`a[href="/tickers/${IDEA}"]:visible`).first().click();
    await expect(page).toHaveURL(new RegExp(`/tickers/${IDEA}$`));
    await expect(page.getByRole('list', { name: 'Reasons' }).first().getByRole('listitem').first()).toBeVisible();
  });

  await test.step('two taps, with its evidence and its risk in sight before the second', async () => {
    const tryIt = page.getByRole('button', { name: 'Try it with pretend money' }).first();
    await started(tryIt);
    await tryIt.click();
    // By hand: from its highest close, US$88.20, to US$83.43 is 4.77 on 88.20.
    expect(change(88.2, 83.43)).toBe(-5.4);
    await expect(sheet.getByText('Its biggest fall in the past year was 5.4%, November to December.')).toBeVisible();
    await expect(sheet.getByText('US$88.20 on 27 Nov to US$83.43 on 21 Dec (Yahoo).')).toBeVisible();
    // The words on each tag, without the longer ones a screen reader is given.
    evidence = await sheet.getByRole('list', { name: 'Reasons' }).locator('li [aria-hidden]').allTextContents();
    expect(evidence.length).toBeGreaterThan(0);
    await pictures(page, info, 'goal-to-result-sheet');
    // US$1,000 is picked already, and US$3 of it is the fee: 11 at US$84.18 come to US$928.98, and 12 would be US$1,013.16.
    await sheet.getByRole('button', { name: 'Buy 11 with pretend money' }).click();
    await expect(sheet.getByText(`11 ${IDEA} bought with pretend money`)).toBeVisible();
  });

  await test.step('two more, one of them sold early', async () => {
    await buy(page, 'STPQ');
    await buy(page, 'TGTQ');
    const rows = await kept();
    // 19 at US$50.05 and the fee come to US$953.95, and 20 would be US$1,004.
    expect(rows.map((trade) => [trade.symbol, (trade.paper_trades as { quantity: number }).quantity, trade.entry_price, trade.index_entry_price])).toEqual([
      [IDEA, 11, 84.18, 620],
      ['STPQ', 19, 50.05, 620],
      ['TGTQ', 19, 50.05, 620],
    ]);
    await sellEarly(rows[2]);
  });

  // The fifth trading day after 23 Dec is 31 Dec, when the fund closed at 626.20. It closed at 623 on the day of the sale.
  const paid: Answer = { put: 'US$926', became: 'US$967', move: '+4.4%', inFund: 'US$935', points: '+3.4' };
  const lost: Answer = { put: 'US$951', became: 'US$882', move: '-7.3%', inFund: 'US$960', points: '-8.3' };
  const sold: Answer = { put: 'US$951', became: 'US$1,004', move: '+5.6%', inFund: 'US$956', points: '+5.1' };
  // Had it been held to the fifth day, when it closed at 54.25.
  const held = { move: '+8.4%', points: '+7.4' };

  await test.step('the sums, by hand', () => {
    expect(sum({ shares: 11, paid: 84.18, end: 87.9, fund: 626.2 })).toEqual(paid);
    expect(sum({ shares: 19, paid: 50.05, end: 46.4, fund: 626.2 })).toEqual(lost);
    expect(sum({ shares: 19, paid: 50.05, end: 52.85, fund: 623 })).toEqual(sold);
    expect(sum({ shares: 19, paid: 50.05, end: 54.25, fund: 626.2 })).toMatchObject(held);
    expect([change(620, 626.2), change(620, 623)]).toEqual([1, 0.5]);
  });

  await test.step('the nightly job runs, and Track Record lists all three, the loss as plainly as the rest', async () => {
    await runTheNightlyJob();
    await page.clock.setFixedTime(new Date(LATER.at));
    await page.goto(`${LATER.url}/track-record#pretend-trades`);
    const mine = page.locator('#pretend-trades');
    await expect(mine.getByText('3 ideas kept')).toBeVisible();
    // 4.4 and 8.4 are above the fund's 1.0, and -7.3 is below it.
    await expect(mine.getByText('2 ahead, 1 behind')).toBeVisible();
    await expect(mine.getByText('Of 3 ideas you have kept.', { exact: true })).toBeVisible();
    await expect(row(page, IDEA)).toContainText('5 days from 23 Dec');
    await expect(row(page, IDEA)).toContainText(paid.move);
    await expect(row(page, IDEA)).toContainText('Index +1.0%');
    await expect(row(page, 'STPQ')).toContainText(lost.move);
    await expect(row(page, 'STPQ')).toContainText('Index +1.0%');
    // The sold one gives the share's own result, and says it was sold. What the reader made is in its lines.
    await expect(row(page, 'TGTQ')).toContainText(held.move);
    await expect(row(page, 'TGTQ')).toContainText('Sold 28 Dec');
    await started(row(page, 'TGTQ').getByRole('button', { name: 'TGTQ details' }));
    const line = await open(page, 'TGTQ');
    await expect(line('Sold')).toContainText(sold.move);
    await expect(line('Sold')).toContainText('Index +0.5%');
    await pictures(page, info, 'goal-to-result-list');
  });

  await test.step('the idea from the goal paid', async () => {
    await openTheAnswer(page, info, IDEA, { said: 'Yes.', over: 'in 5 trading days', answer: paid, picture: 'did-it-pay-paid' });
    // Counted on the exchange's calendar, with 25 Dec, 1 Jan, 18 Jan and 15 Feb shut.
    await expect(points(page)).toHaveText([`Day 5${paid.points}`, 'Day 20Due25 Jan', 'Day 60Due23 Mar']);
    // What Lyra said of it before the buy is what it says now.
    for (const tag of evidence) await expect(idea(page).getByText(tag, { exact: true })).toBeVisible();
    await expect(idea(page).getByText("Lyra's scan showed, Wed 23 Dec · Tried from the stock page", { exact: true })).toBeVisible();
    await expect(idea(page).getByText('11 shares at US$84.18', { exact: true })).toBeVisible();
  });

  await test.step('one lost, and says so', async () => {
    await openTheAnswer(page, info, 'STPQ', { said: 'No.', over: 'in 5 trading days', answer: lost, picture: 'did-it-pay-lost' });
    await expect(points(page)).toHaveText([`Day 5${lost.points}`, 'Day 20Due25 Jan', 'Day 60Due23 Mar']);
    await expect(idea(page).getByRole('img', { name: 'Bought at US$50.05, stop US$45.00, target US$55.00, US$46.40 on 31 Dec' })).toBeVisible();
    await expect(idea(page).locator('[data-trade-key]')).toHaveText(['Price on 31 Dec', 'Target not reached by 5 Jan', 'Stop reached 30 Dec']);
  });

  await test.step('one was sold early: the sale is the answer, and what came after is said apart', async () => {
    await openTheAnswer(page, info, 'TGTQ', { said: 'Yes.', over: 'when you sold', answer: sold, picture: 'did-it-pay-sold-early' });
    await expect(page.getByText(`After you sold, the share went on to ${held.move} by Lyra's latest check.`, { exact: true })).toBeVisible();
    await expect(points(page)).toHaveText([`Sold${sold.points}`, `If held${held.points}`]);
    await expect(idea(page).getByRole('img', { name: 'Bought at US$50.05, stop US$45.00, target US$55.00, sold at US$52.85' })).toBeVisible();
    // Its target was touched on 29 Dec, the day after the sale, so it is never said to have been reached.
    await expect(idea(page).locator('[data-trade-key]')).toHaveText(['Sold', 'Neither reached by 28 Dec']);
  });
});
