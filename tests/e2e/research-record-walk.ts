import type { Page } from '@playwright/test';
import { expect, expectNoCrash, started } from './support';

/** The phone widths the record is drawn for. */
export const WIDTHS = [320, 375, 430];
const HEADLINE = 'A rival cuts its prices';

/** Answers what the record asks the server for. `find` puts one new headline in the next look. */
export async function answerEvidence(page: Page): Promise<{ find: () => Promise<void> }> {
  let items: { id: string; title: string; source: string; day: string }[] = [];
  await page.route('**/api/research/evidence', (route) => {
    const { symbols } = route.request().postDataJSON() as { symbols: string[] };
    return route.fulfill({ json: { stored: true, evidence: Object.fromEntries(symbols.map((symbol) => [symbol, { items, read: ['filings', 'headlines'], failed: [] }])) } });
  });
  await page.route('**/api/holdings/closes', (route) => route.fulfill({ json: { closes: {} } }));
  await page.route('**/api/holdings/actions', (route) => route.fulfill({ json: { actions: {} } }));
  return {
    // On the page's own day: the signed-in suite stands on a fixed one.
    find: async () => {
      const day = await page.evaluate(() => new Date().toISOString().slice(0, 10));
      items = [{ id: 'walk-headline', title: HEADLINE, source: 'Headline, Reuters', day }];
    },
  };
}

/** A full device: the questions are refused and everything else is stored. */
async function refuse(page: Page, on: boolean) {
  await page.evaluate((refused) => {
    const kept = window as unknown as { realSetItem?: Storage['setItem'] };
    kept.realSetItem ??= Storage.prototype.setItem;
    const real = kept.realSetItem;
    Storage.prototype.setItem = refused
      ? function (this: Storage, key: string, value: string) {
          if (key.startsWith('lyra.researchQuestions')) throw new DOMException('full', 'QuotaExceededError');
          real.call(this, key, value);
        }
      : real;
  }, on);
}

const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'nothing runs off the side').toBeLessThanOrEqual(0);

/**
 * From the open "Save a question" sheet to an empty archive: refused and tried again, reloaded, sorted, edited, archived,
 * brought back and deleted. `open` goes from the saved sheet to the question's own page.
 */
export async function walkTheRecord(page: Page, evidence: { find: () => Promise<void> }, open: () => Promise<void>) {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const archive = async (outcome: string) => {
    await button('Archive').click();
    const sheet = page.getByRole('dialog', { name: 'Archive this question' });
    await sheet.getByRole('radio', { name: outcome }).click();
    await sheet.getByRole('button', { name: 'Archive', exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(button('Bring back')).toBeVisible();
  };

  // Storage that refuses says so, and what was typed is still there to try again.
  const sheet = page.getByRole('dialog', { name: 'Save a question' });
  await sheet.getByLabel('Your question').fill('Will sales keep growing?');
  await sheet.getByLabel('What would weaken it?').fill('A big customer leaves');
  await refuse(page, true);
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet.getByText('Not saved.')).toBeVisible();
  await expect(sheet.getByLabel('Your question')).toHaveValue('Will sales keep growing?');
  await expect(sheet.getByLabel('What would weaken it?')).toHaveValue('A big customer leaves');
  await fits(page);
  await refuse(page, false);
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect(sheet).toBeHidden();
  await open();
  await expect(page).toHaveURL(/\/saved\?question=/);
  await expect(page.getByText('Nothing new since you saved it')).toBeVisible();

  // Something comes in while nobody is looking. The question is still here after a reload, and so is what is new.
  await evidence.find();
  await page.reload();
  await expect(page.getByText('Will sales keep growing?').first()).toBeVisible();
  await expect(page.getByText('A big customer leaves').first()).toBeVisible();
  const sort = page.getByRole('radiogroup', { name: `Sort: ${HEADLINE}` });
  await sort.getByRole('radio', { name: 'Weakens it' }).click();
  await expect(sort).toHaveCount(0);
  await expect(page.getByText('So far, 0 back it and 1 weakens it.')).toBeVisible();
  await fits(page);

  await button('Edit').click();
  const edit = page.getByRole('dialog', { name: 'Edit this question' });
  await edit.getByLabel('Your question').fill('Will sales grow next year?');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(edit).toBeHidden();
  await page.reload();
  await expect(page.getByText('Will sales grow next year?').first()).toBeVisible();
  await expect(page.getByText('So far, 0 back it and 1 weakens it.')).toBeVisible();

  await archive('It held');
  await expect(button('Edit')).toHaveCount(0);
  await fits(page);
  await button('Bring back').click();
  await expect(button('Edit')).toBeVisible();
  await expect(page.getByText('So far, 0 back it and 1 weakens it.')).toBeVisible();

  await archive('It did not');
  await button('Delete').click();
  await page.getByRole('dialog', { name: 'Delete this question?' }).getByRole('button', { name: 'Delete this question' }).click();
  await expect(page).toHaveURL(/\/saved\?show=archive$/);
  await expect(page.getByText('Nothing archived yet')).toBeVisible();
  await page.goto('/saved?show=questions');
  await expect(page.getByText('No questions saved yet')).toBeVisible();
  await fits(page);
  await expectNoCrash(page);
}

/** Presses the button once the app has started on it. */
export async function openSheet(page: Page) {
  const save = page.getByRole('button', { name: 'Save a question' });
  await started(save);
  await save.click();
}
