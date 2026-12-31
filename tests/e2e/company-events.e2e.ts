import { asReturningVisitor, expect, test } from './support';

/** What a pressed dot opens, on a made-up company: the closes either side of the day, under the chart. */
for (const [width, theme] of [[320, 'light'], [375, 'dark'], [430, 'light'], [1280, 'light'], [1280, 'dark']] as const) {
  test(`a dot opens the days around it at ${width} in ${theme}`, async ({ page, problems }) => {
    await page.setViewportSize({ width, height: 844 });
    if (theme === 'dark') await page.addInitScript(() => localStorage.setItem('lyra-theme', 'dark'));
    await asReturningVisitor(page);
    await page.goto('/visual-library/company-events');
    const card = page.getByTestId('mark-card');
    await expect(card).toHaveCount(0);

    await page.getByRole('button', { name: /^3\. Sales up 22%/ }).click();
    await expect(card.getByText('After the close, so it sits on Friday.')).toBeVisible();
    await expect(card.getByRole('row')).toHaveCount(6);
    await expect(card.locator('[data-marked]')).toContainText('Fri 11 Dec');
    // Everything it says fits: no column runs off the card, and nothing covers the chart's own words.
    expect(await card.evaluate((box) => [...box.querySelectorAll('div, table')].every((part) => part.scrollWidth <= part.clientWidth + 1))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    // Another dot takes its place, with the day its source has no close for.
    await page.getByRole('button', { name: /^2\. US Navy contract/ }).click();
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('row', { name: /Mon 14 Sep/ })).toContainText('No close');

    // A month back that dot is off the line, and its panel goes with it.
    await page.getByRole('radio', { name: '1M' }).click();
    await expect(card).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}
