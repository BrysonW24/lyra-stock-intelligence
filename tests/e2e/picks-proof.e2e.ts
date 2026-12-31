import { flagCalibration, type FlagRow } from '../../src/lib/flag-calibration';
import { picksProof } from '../../src/lib/picks-proof';
import { testScore } from '../../src/lib/score-test';
import { asReturningVisitor, expect, expectNoCrash, test } from './support';

test('the fund and score charts stay together beside the verdict on desktop and under it on a phone', async ({ page, problems }) => {
  await asReturningVisitor(page);
  const now = new Date('2026-12-26T01:00:00Z');
  const rows: FlagRow[] = Array.from({ length: 96 }, (_, i) => ({
    symbol: `S${i}`, signal_status: 'strong_setup', signal_score: 77 + (i % 4) * 5,
    signal_candle_time: new Date(Date.UTC(2026, 5, 15 + (i % 6) * 28, 15)).toISOString(),
    return_1d: null, return_5d: null, return_20d: i % 2 ? 4 : -3, return_60d: null, scan_return_20d: 1, index_return_20d: 2,
  }));
  await page.route(/\/api\/track-record\?proof=1$/, (route) => route.fulfill({
    json: {
      ok: true, provenance: 'measured', totalOutcomes: rows.length, signalTypes: [], measuredAt: now.toISOString(),
      groups: [{ signalStatus: 'strong_setup', totalRows: rows.length, horizons: [] }],
      scoreTest: testScore(rows, null), calibration: flagCalibration(rows, now, null), proof: picksProof(rows, { now, raised: rows, restartedOn: null }),
    },
  }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/track-record');
  const verdict = page.getByRole('region', { name: 'Does the score beat simply holding?' });
  const fund = page.getByRole('region', { name: 'Every Strong idea, against the fund' });
  const bands = page.getByRole('region', { name: 'Did stronger flags pay?' });
  await expect(bands).toBeVisible();
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    const left = (await verdict.boundingBox())!;
    const first = (await fund.boundingBox())!;
    const next = (await bands.boundingBox())!;
    if (width === 1280) expect(first.x).toBeGreaterThanOrEqual(left.x + left.width);
    else expect(first.y).toBeGreaterThanOrEqual(left.y + left.height);
    expect(Math.abs(first.x - next.x)).toBeLessThan(2);
    const gap = next.y - (first.y + first.height);
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(24);
  }
  expect(problems).toEqual([]);
});

/** Every state of "Every Strong idea, against the fund", with made-up figures: nothing is cut, runs off its card or is too small to press. */
for (const [width, theme] of [[320, 'light'], [320, 'dark'], [375, 'light'], [430, 'dark'], [1280, 'light'], [1280, 'dark']] as const) {
  test(`the ideas card fits at ${width} in ${theme}`, async ({ page, problems }) => {
    await page.setViewportSize({ width, height: 900 });
    if (theme === 'dark') await page.addInitScript(() => localStorage.setItem('lyra-theme', 'dark'));
    await asReturningVisitor(page);
    await page.goto('/visual-library/picks-proof');
    await expectNoCrash(page);
    await expect(page.locator('[data-proof-state]')).toHaveCount(9);

    const faults = await page.evaluate((floor) => {
      const found: string[] = [];
      const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      if (over > 0) found.push(`the page scrolls sideways by ${over}px`);
      for (const state of document.querySelectorAll<HTMLElement>('[data-proof-state]')) {
        const edge = state.getBoundingClientRect();
        for (const part of state.querySelectorAll<HTMLElement>('p, span, b, button')) {
          const box = part.getBoundingClientRect();
          if (box.width && box.right > edge.right + 1) found.push(`${state.dataset.proofState}: ${part.textContent} runs off its card`);
          if (box.height && part.matches('button') && box.height < floor) found.push(`${state.dataset.proofState}: ${part.textContent} is ${box.height}px high`);
        }
        const days = [...state.querySelectorAll('[data-idea-days] > span')].map((day) => day.getBoundingClientRect()).filter((box) => box.width);
        days.slice(1).forEach((box, i) => { if (box.left < days[i]!.right + 4) found.push(`${state.dataset.proofState}: two days under the bars meet`); });
      }
      return found;
    }, width < 700 ? 44 : 24);
    expect(faults).toEqual([]);

    // A press near either end still keeps the label inside the picture.
    const plot = page.locator('[data-proof-state="early"] [role="img"]');
    const box = (await plot.boundingBox())!;
    for (const x of [2, box.width / 2, box.width - 2]) {
      await plot.click({ position: { x, y: box.height / 2 } });
      const label = (await plot.locator('[data-idea-label] > span:nth-child(2)').boundingBox())!;
      expect(label.x).toBeGreaterThanOrEqual(box.x - 1);
      expect(label.x + label.width).toBeLessThanOrEqual(box.x + box.width + 1);
    }
    expect(problems).toEqual([]);
  });
}
