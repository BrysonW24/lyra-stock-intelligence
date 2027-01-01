import { answerEvidence, openSheet, walkTheRecord, WIDTHS } from '../e2e/research-record-walk';
import { test } from '../e2e/support';
import { IDEA, signIn, startAgain } from './loop-page';

/** The same walk for a signed-in reader, from a company's own page. The reader, the company and the database are made up. */
test.beforeEach(startAgain);

for (const width of WIDTHS) {
  test(`a signed-in reader saves a question from a stock and keeps it to the end at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await signIn(page);
    const evidence = await answerEvidence(page);
    await page.goto(`/tickers/${IDEA}/more`);
    await openSheet(page);
    await walkTheRecord(page, evidence, () => page.getByRole('link', { name: 'Open your question' }).click());
  });
}
