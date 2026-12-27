import type { Page } from '@playwright/test';
import { expect } from '../e2e/support';
import { reader } from './session';
import { firstPartOnly } from './still-loading';

/**
 * The Model Lab, to set beside learn-model-lab-v3.html: the way in, the question opened, its data sources, a run that has finished,
 * one name opened, and Previous runs with none and with one. The engine has no stored run in the made-up rows, but for the one
 * reader who has it switched on (engine-run-rows.mjs), and every name is from the bundled example set. A run is worked out in the page: nothing is started anywhere else.
 * Two failures: a run that stops at step 3 (the page is handed companies whose past look-alikes were not stored),
 * beside learn-model-lab-failed-run-v3.html, and a read that fails (tests/signed-in/stand-in.mjs refuses one
 * reader's engine runs).
 * And three that pass by themselves, each held still: the page loading, a run at its third step, and a stopped run that
 * was started again.
 */
const run = async (page: Page) => {
  await page.getByRole('button', { name: 'Run Emerging Winner' }).click();
  await expect(page.getByText('What is left')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: /^Ranked names/ })).toBeVisible();
};
const back = async (page: Page) => {
  await page.getByRole('button', { name: 'Back' }).first().click();
  await expect(page.getByRole('region', { name: 'The question' })).toBeVisible();
};
/** Hands the page companies with no past look-alikes, as a half-stored run would, then runs it. The name keeps its length. */
const stopped = async (page: Page) => {
  await page.route((url) => url.pathname === '/models', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('nearest_winners', 'nearest_missing') });
  });
  await page.reload();
  await page.getByRole('button', { name: 'Run Emerging Winner' }).click();
  await expect(page.getByText('The run stopped at step 3 of 6')).toBeVisible();
};
const previous = async (page: Page) => {
  await page.getByRole('button', { name: 'Previous runs' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Previous runs' })).toBeVisible();
};

const change = async (page: Page) => {
  await page.getByRole('button', { name: /^Change the question/ }).click();
  await expect(page.getByRole('button', { name: /^Data sources,/ })).toBeVisible();
};

/** A run moves a step every 0.42 seconds (STEP_MS), so the page's clock is this file's to move. */
const ownClock = async (page: Page) => {
  await page.clock.install();
};
const holdStill = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 10_000);

const STATES: { name: string; loading?: true; before?: (page: Page) => Promise<void>; open?: (page: Page) => Promise<void> }[] = [
  { name: 'model-lab' },
  { name: 'model-lab-question', open: change },
  {
    name: 'model-lab-sources',
    open: async (page) => {
      await change(page);
      await page.getByRole('button', { name: /^Data sources,/ }).click();
      await expect(page.getByRole('dialog', { name: 'Data sources' })).toBeVisible();
    },
  },
  { name: 'model-lab-loading', loading: true, before: firstPartOnly('/models') },
  {
    name: 'model-lab-running', before: ownClock,
    open: async (page) => {
      await holdStill(page);
      await page.getByRole('button', { name: 'Run Emerging Winner' }).click();
      const steps = page.getByRole('region', { name: 'Run · sample set' });
      await expect(steps).toBeVisible();
      // Two steps done and the third under way, as drawn.
      await page.clock.runFor(900);
      await expect(steps.getByText('Running', { exact: true })).toBeVisible();
      await expect(steps.getByText('Done', { exact: true })).toHaveCount(2);
    },
  },
  { name: 'model-lab-run', open: run },
  {
    name: 'model-lab-run-name',
    open: async (page) => {
      await run(page);
      const row = page.getByRole('region', { name: /^Ranked names/ }).getByRole('button', { expanded: false }).first();
      await row.click();
      await expect(page.getByRole('button', { name: 'Open finding' })).toBeVisible();
    },
  },
  {
    name: 'model-lab-run-stopped',
    open: async (page) => {
      await stopped(page);
      // Under the notice and at the foot on a phone; once, under the steps, on a laptop.
      await expect(page.getByRole('button', { name: 'Run again' })).toHaveCount(page.viewportSize()!.width >= 1024 ? 1 : 2);
    },
  },
  {
    name: 'model-lab-run-again', before: ownClock,
    open: async (page) => {
      await stopped(page);
      await holdStill(page);
      await page.getByRole('button', { name: 'Run again' }).first().click();
      await expect(page.getByText('Starting again')).toBeVisible();
      await page.clock.runFor(500);
      await expect(page.getByRole('region', { name: 'Run · sample set' }).getByText('Done', { exact: true })).toHaveCount(1);
    },
  },
  { name: 'model-lab-previous-none', open: previous },
  {
    name: 'model-lab-previous',
    open: async (page) => {
      await run(page);
      await back(page);
      await previous(page);
      await expect(page.getByRole('button', { name: /^Emerging Winner/ })).toBeVisible();
    },
  },
  {
    name: 'model-lab-previous-stopped',
    open: async (page) => {
      await stopped(page);
      await back(page);
      await previous(page);
      await expect(page.getByText('Stopped at 3')).toBeVisible();
    },
  },
];

const lab = { path: '/models', user: reader('alerts-reader@example.test'), darkToo: true };
export const MODEL_LAB_STATES = [
  ...STATES.map((state) => ({ ...lab, ...state })),
  {
    ...lab, name: 'model-lab-switched-on', user: reader('scan-list-reader@example.test'),
    open: async (page: Page) => {
      await expect(page.getByText('Switched on', { exact: true })).toBeVisible();
      await expect(page.getByText(/^The latest finished run is from /)).toBeVisible();
    },
  },
  { ...lab, name: 'model-lab-not-read', user: reader('missed-reader@example.test'), open: async (page: Page) => { await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible(); } },
];
