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

test('a dot pressed near the foot of a phone brings its panel into view', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await asReturningVisitor(page);
  await page.goto('/visual-library/company-events');
  const dot = page.getByRole('button', { name: /^3\. Sales up 22%/ });
  // The dot 120px from the foot of the screen, so the panel under the chart opens below it.
  await dot.evaluate((mark) => window.scrollBy({ top: mark.getBoundingClientRect().bottom - window.innerHeight + 120, behavior: 'instant' }));
  await dot.click();
  await expect(page.getByTestId('mark-card').getByRole('heading')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('mark-card').locator('[data-marked]')).toBeInViewport({ ratio: 1 });
});

for (const [width, theme] of [[320, 'light'], [375, 'dark'], [430, 'light'], [1280, 'light']] as const) {
  test(`the split and the dividends at ${width} in ${theme}`, async ({ page, problems }) => {
    await page.setViewportSize({ width, height: 844 });
    if (theme === 'dark') await page.addInitScript(() => localStorage.setItem('lyra-theme', 'dark'));
    await asReturningVisitor(page);
    await page.goto('/visual-library/company-events');
    const card = page.getByTestId('mark-card');
    const doing = page.getByTestId('ticker-doing');
    const coins = page.getByRole('group', { name: 'Dividends' }).getByRole('button');
    await expect(coins).toHaveCount(4);
    const tag = page.getByRole('button', { name: '4-for-1 split, 6 August' });

    // Every mark is 44px to press, and none lies on another.
    const boxes = [];
    for (const mark of [...(await coins.all()), tag]) boxes.push((await mark.boundingBox())!);
    for (const box of boxes) {
      expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
      expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
    }
    const byLeft = boxes.slice(0, 4).sort((a, b) => a.x - b.x);
    byLeft.slice(1).forEach((box, at) => expect(box.x).toBeGreaterThanOrEqual(byLeft[at]!.x + byLeft[at]!.width - 1));
    const around = (await doing.boundingBox())!;
    expect(boxes[4]!.x).toBeGreaterThanOrEqual(around.x);
    expect(boxes[4]!.x + boxes[4]!.width).toBeLessThanOrEqual(around.x + around.width);

    await tag.click();
    await expect(card.getByText('As it traded then')).toBeVisible();
    await coins.last().click();
    await expect(card).toHaveCount(1);
    await expect(card.locator('[data-marked]')).toContainText('Ex-dividend day');
    await expect(card.getByText('4, adding to US$2.45 a share')).toBeVisible();
    expect(await card.evaluate((box) => [...box.querySelectorAll('div, table')].every((part) => part.scrollWidth <= part.clientWidth + 1))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });
}

test('with none it says so, and when they did not load the chart stays', async ({ page }) => {
  await asReturningVisitor(page);
  await page.goto('/visual-library/company-events?state=none');
  await expect(page.getByText('No dividends or splits in the past year')).toBeVisible();
  await page.goto('/visual-library/company-events?state=failed');
  await expect(page.getByText('Splits and dividends did not load.')).toBeVisible();
  await expect(page.getByTestId('ticker-doing').getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^3\. Sales up 22%/ })).toBeVisible();
});
