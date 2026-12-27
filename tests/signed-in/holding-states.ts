import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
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

/** Opens NVDA, waits for its line and `says`, and leaves the opened holding at the top of the picture. */
const opened = (says: string) => async (page: Page) => {
  const phone = page.viewportSize()!.width < 640;
  await page.getByRole('button', { name: 'NVDA details', exact: true }).filter({ visible: true }).first().click();
  const holding = phone ? page.locator('[data-holding-page]') : page.locator('[data-holding-columns]').filter({ visible: true });
  await expect(holding.locator('[data-room-state] [data-price-chart]')).toBeVisible({ timeout: 45_000 });
  await expect(holding.getByText(says).first()).toBeVisible();
  await phoneFit(page, holding);
  await holding.evaluate((el) => el.scrollIntoView({ block: 'start' }));
};

const paid = { path: '/portfolio', user: reader('alerts-reader@example.test'), darkToo: true };
export const HOLDING_STATES = [
  { ...paid, name: 'holding-line-paid', before: answers(null), open: opened('Price you paid, US$120.30') },
  { ...paid, name: 'holding-line-no-price-paid', user: reader('no-cost-reader@example.test'), before: answers(null), open: opened('No price paid is saved for this holding.') },
  { ...paid, name: 'holding-line-level', before: answers(150), open: opened('Now, above your level by') },
];
