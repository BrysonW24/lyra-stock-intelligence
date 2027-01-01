import { asReturningVisitor, expect, test } from './support';

/** The score at each close on a made-up company: a pressed day opens its table, and nothing runs off a phone. */
for (const [width, theme] of [[320, 'light'], [375, 'dark'], [430, 'light'], [1280, 'light']] as const) {
  test(`a day on the score line opens at ${width} in ${theme}`, async ({ page, problems }) => {
    await page.setViewportSize({ width, height: 844 });
    if (theme === 'dark') await page.addInitScript(() => localStorage.setItem('lyra-theme', 'dark'));
    await asReturningVisitor(page);
    await page.goto('/visual-library/score-over-time');
    const card = page.getByTestId('score-over-time');
    const day = page.getByTestId('score-day');
    await expect(card).toBeVisible();
    await expect(day).toHaveCount(0);

    const line = card.getByRole('slider', { name: 'Day to read' });
    const box = (await line.boundingBox())!;
    await line.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(day.getByRole('row')).toHaveCount(6);
    await expect(day.locator('[data-picked]')).toHaveCount(1);
    const before = await day.getByRole('heading').textContent();
    await line.press('ArrowRight');
    await expect(day.getByRole('heading')).not.toHaveText(before!);
    await expect(line).toHaveAttribute('aria-valuetext', (await day.getByRole('heading').textContent())!);

    expect(await day.evaluate((part) => [...part.querySelectorAll('div, table')].every((one) => one.scrollWidth <= one.clientWidth + 1))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });
}
