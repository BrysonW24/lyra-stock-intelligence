import { answerEvidence, openSheet, walkTheRecord, WIDTHS } from './research-record-walk';
import { asReturningVisitor, expect, stubTickerLookup, test } from './support';

/** A saved question from its first word to its last, on a phone. The signed-in walk starts on a company's page (research-record.loop.ts). */
for (const width of WIDTHS) {
  test(`a saved question is kept, sorted, edited, archived, brought back and deleted at ${width}`, async ({ page, problems }) => {
    await page.setViewportSize({ width, height: 812 });
    await asReturningVisitor(page);
    await stubTickerLookup(page);
    const evidence = await answerEvidence(page);
    await page.goto('/saved?show=questions');
    await openSheet(page);
    const sheet = page.getByRole('dialog', { name: 'Save a question' });
    await sheet.getByLabel('Ticker or company name').fill('AMD');
    await sheet.getByRole('button', { name: 'Choose' }).click();
    // Saving from the list opens the question itself.
    await walkTheRecord(page, evidence, async () => {});
    expect(problems).toEqual([]);
  });
}
