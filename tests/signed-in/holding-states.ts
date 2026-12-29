import type { Page } from '@playwright/test';
import { expect, started } from '../e2e/support';
import { closes, DAY, GENTLE, iso, phoneFit } from './fall-states';
import { reader } from './session';

/**
 * One holding opened (portfolio-holding-v3.html): its page on a phone, and in place under its row on a laptop, in two
 * columns. NVDA with the price paid saved, with none saved, and with a level in the reader's own plan. The closes, the
 * dividends and the plan are answered here with made-up figures, because a picture run reads no market data.
 */
/** What rows.json gives NVDA as its price now, its purchase day, and a line that runs from one to the other. */
const NOW = 188;
const BOUGHT = Date.parse('2026-02-03');
const along = (share: number) => iso(BOUGHT + share * (Date.now() - BOUGHT));
const LINE = closes(GENTLE, 215.6, 1.6, 1825);

const answers = (level: number | null) => async (page: Page) => {
  const index = closes(GENTLE, 600, 0.5, 1825);
  await page.route('**/api/portfolio/frame', (route) =>
    route.fulfill({ json: { audPerUsd: 1.5, rateSession: iso(Date.now() - DAY), indices: { USD: index, AUD: index } } }));
  await page.route('**/api/holdings/closes', (route) =>
    route.fulfill({ json: { closes: { NVDA: { ...LINE, closes: [...LINE.closes.slice(0, -1), NOW] } } } }));
  await page.route('**/api/holdings/actions', (route) =>
    route.fulfill({ json: { actions: { NVDA: {
      currency: 'USD', splits: [], closes: {}, readAt: new Date().toISOString(),
      dividends: [0.37, 0.63, 0.89].map((share) => ({ exDate: along(share), amount: 0.01 })),
    } } } }));
  await page.route('**/api/portfolio/sales', (route) => route.fulfill({ json: { ok: true, sales: [] } }));
  await page.route('**/api/portfolio/plans', (route) =>
    route.fulfill({ json: { ok: true, account: true, owner: 'sample', plans: level === null ? [] : [{ symbol: 'NVDA', reason: 'Chips for data centres', level, reviewDate: iso(Date.now() + 40 * DAY) }] } }));
};

/** Use the actual phone page or wide row before testing a control inside it. */
export async function openNvdaHolding(page: Page) {
  const phone = page.viewportSize()!.width < 640;
  const opener = page.getByRole('button', { name: 'NVDA details', exact: true }).filter({ visible: true }).first();
  // The server renders a wide row first. Wait for the phone button before clicking
  // on small screens. On desktop the row is a disclosure with its own controlled region.
  if (phone) {
    await expect(opener).toHaveAttribute('data-open-holding', /.+/);
  } else {
    await expect(opener).toHaveAttribute('aria-controls', /.+/);
    await expect(opener).toHaveAttribute('aria-expanded', 'false');
  }
  await started(opener);
  await opener.click();
  if (!phone) await expect(opener).toHaveAttribute('aria-expanded', 'true');
  const holding = phone ? page.locator('[data-holding-page="NVDA"]') : page.locator('[data-holding-columns]').filter({ visible: true });
  await expect(holding, 'NVDA holding opens before detail assertions').toBeVisible();
  return holding;
}

/** Open NVDA and check the chart and the plan on the same holding before taking the picture. */
const opened = (state: 'paid' | 'no-cost' | 'level') => async (page: Page) => {
  const holding = await openNvdaHolding(page);
  // KeptRoom lays out a hidden copy of the price key first. Only the answer counts.
  const line = holding.locator('[data-holding-line="NVDA"] [data-room-state]');
  await expect(line.locator('[data-price-chart]')).toBeVisible({ timeout: 45_000 });
  if (state === 'no-cost') {
    await expect(line.getByText('No price paid is saved for this holding.', { exact: true })).toBeVisible();
    await expect(line.locator('[data-level]')).toHaveCount(0);
  } else {
    await expect(line.getByText('Price you paid, US$120.30 with fees', { exact: true })).toBeVisible();
    await expect(line.locator('line[data-level="120.3"]')).toHaveAttribute('stroke-dasharray', /[1-9]/);
  }
  if (state === 'level') {
    const record = holding.locator('[data-holding-trades="NVDA"]');
    // Report the actual plan words if the plan or its split check did not load.
    await expect(record).toContainText('Now, above your level by');
    const gap = record.locator('[data-level-gap]');
    await expect(gap.getByText('Now, above your level by')).toBeVisible();
    await expect(gap.getByText('US$38.00', { exact: true })).toBeVisible();
    await expect(gap.getByRole('img', { name: 'NVDA at US$188.00 is US$38.00 above your level of US$150', exact: true })).toBeVisible();
  }
  await phoneFit(page, holding);
  await holding.evaluate((el) => el.scrollIntoView({ block: 'start' }));
};

// The plan compares the server's row price, not the /holdings/closes answer supplied above.
const paid = { path: '/portfolio', user: reader('alerts-reader@example.test'), darkToo: true, fixedPrices: true };
export const HOLDING_STATES = [
  { ...paid, name: 'holding-line-paid', before: answers(null), open: opened('paid') },
  { ...paid, name: 'holding-line-no-price-paid', user: reader('no-cost-reader@example.test'), before: answers(null), open: opened('no-cost') },
  { ...paid, name: 'holding-line-level', before: answers(150), open: opened('level') },
];
