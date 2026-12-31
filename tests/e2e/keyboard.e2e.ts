import { asReturningVisitor, expect, readLocal, started, stubTickerLookup, test } from './support';
import { contrast, parseColour, type Rgba } from './colour';

/**
 * Keyboard use in a real browser (rows 466 and 506; audit V4-154, V4-155, V4-156, V4-159, V5-063).
 * The jsdom tests in src/components/__tests__/keyboard-466.test.tsx cover the parts; this walks the same
 * promises with real focus, real Tab and a real stylesheet, which is where a focus ring or a trap can
 * quietly fail. Desktop width, so the rail and the Explore button are on screen.
 */
test.use({ viewport: { width: 1280, height: 800 } });

test.beforeEach(async ({ page }) => {
  await asReturningVisitor(page);
});

/** Tab until `done` says so, at most `limit` presses; fails loudly instead of looping. */
async function tabUntil(page: import('@playwright/test').Page, done: () => Promise<boolean>, limit = 30, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  for (let press = 1; press <= limit; press += 1) {
    await page.keyboard.press(key);
    if (await done()) return press;
  }
  throw new Error(`not reached in ${limit} ${key} presses`);
}

/** Tab to one control, once the app has started on it. */
async function tabTo(page: import('@playwright/test').Page, control: import('@playwright/test').Locator, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  await expect(control).toBeVisible();
  await started(control);
  await tabUntil(page, () => control.evaluate((element) => element === document.activeElement), 60, key);
}

test('the first Tab stop is "Skip to content", and Enter puts focus on the page', async ({ page }) => {
  await page.goto('/radar');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  expect(new URL(page.url()).hash).toBe('#main');
  // The next Tab press is inside the page, not back in the header or rail.
  await page.keyboard.press('Tab');
  const inMain = await page.evaluate(() => Boolean(document.activeElement?.closest('main')));
  expect(inMain).toBe(true);
});

test('the focus ring is 2px or more and at least 3:1 against the page', async ({ page }) => {
  await page.goto('/radar');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab'); // past the skip link, onto the first real control
  // The page hands back the computed colours as written; colour.ts reads them in Node, and throws on a
  // format it does not know, so a ring it cannot read fails instead of passing as black.
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const style = getComputedStyle(el);
    const backdrops: string[] = [];
    for (let node: HTMLElement | null = el; node; node = node.parentElement) backdrops.push(getComputedStyle(node).backgroundColor);
    return { width: parseFloat(style.outlineWidth), style: style.outlineStyle, color: style.outlineColor, backdrops };
  });
  // The first backdrop up the tree that is (near enough) solid; the page is white behind them all.
  const solid = (ring.backdrops as string[]).map(parseColour).find((colour: Rgba) => colour[3] > 0.9);
  const background: Rgba = solid ? [solid[0], solid[1], solid[2], 1] : [255, 255, 255, 1];
  const ringContrast = contrast(parseColour(ring.color), background);
  expect(ring.style).not.toBe('none');
  expect(ring.width).toBeGreaterThanOrEqual(2);
  expect(ringContrast, `ring ${ring.color} on rgb(${background.slice(0, 3).join(', ')})`).toBeGreaterThanOrEqual(3);
});

test('the Explore menu keeps Tab inside, and Escape returns focus to its button', async ({ page }) => {
  // A first visit opens the Quick tour on Home, which would be a second dialog; this test is about Explore.
  await page.addInitScript(() => window.localStorage.setItem('lyra.tourSeen', 'true'));
  await page.goto('/');
  const opener = page.locator('button[aria-haspopup="dialog"][aria-expanded]').first();
  // The button is on the page before the app has started on it, and pressed that soon it does nothing: the menu
  // never opened once on GitHub and opened on a second try (run 51767526555). The same wait as tests/signed-in/loop-page.ts.
  await expect.poll(() => opener.evaluate((button) => Object.keys(button).some((key) => key.startsWith('__reactProps')))).toBe(true);
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: /Explore|Research/ });
  await expect(dialog).toBeVisible();
  for (let press = 0; press < 60; press += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => /Explore|Research/.test(document.activeElement?.closest('[role="dialog"]')?.getAttribute('aria-label') ?? ''));
    expect(inside, `Tab press ${press + 1} left the menu`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('the Quick tour: Tab stays inside the card and Escape skips it', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.dispatchEvent(new Event('lyra:tour-open')));
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
    expect(inside, `Tab press ${press + 1} left the tour`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

for (const width of [375, 1280]) {
  test(`saving an edited holding plan returns focus to its opener at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    // The wide table, and its plan cell, is Full view's: Simple view keeps the list at every width.
    if (width >= 768) await page.context().addCookies([{ name: 'lyra_view', value: 'full', domain: 'localhost', path: '/' }]);
    await page.addInitScript(() => {
      window.localStorage.setItem('lyra.portfolio.holdings', JSON.stringify([{ symbol: 'BHP.AX', quantity: 10, averageBuyPrice: 40.5 }]));
      window.localStorage.setItem('lyra.holding.plans', JSON.stringify([{ symbol: 'BHP.AX', reason: 'iron ore', level: 40, reviewDate: null }]));
    });
    await page.goto('/portfolio');
    if (width < 768) {
      const details = page.getByRole('button', { name: 'BHP.AX details', exact: true });
      await details.focus();
      await page.keyboard.press('Enter');
      // On a phone the holding opens as its own page, with the keyboard on its name.
      await expect(page.getByRole('heading', { level: 1, name: /BHP/ })).toBeFocused();
    }
    const opener = page.getByRole('button', { name: width < 768 ? 'Edit plan for BHP.AX' : /Open your plan for BHP\.AX/ });
    await opener.focus();
    await page.keyboard.press('Enter');
    const reason = page.getByRole('textbox', { name: 'Why you own it' });
    await expect(reason).toBeFocused();
    await reason.fill('iron ore and copper');
    await page.getByRole('button', { name: 'Save plan' }).click();
    if (width < 768) {
      // The plan is a sheet there, and saving closes it.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(opener).toBeFocused();
      await page.getByRole('button', { name: 'Back to Portfolio' }).click();
      await expect(page.getByRole('button', { name: 'BHP.AX details', exact: true })).toBeFocused();
      return;
    }
    const plans = page.locator('[data-card="plans"]');
    await expect(plans.getByRole('button', { name: 'Edit plan for BHP.AX' })).toBeFocused();
    await plans.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(opener).toBeFocused();
  });
}

test('on the radar, after the skip link the Tab order stays in the page and reaches a name', async ({ page }) => {
  await page.goto('/radar');
  await page.keyboard.press('Tab'); // skip link
  await page.keyboard.press('Enter');
  // The radar has a back link and five status chips before its first row; the point is that none of
  // those stops is back in the header or the rail, and that a row is reached at all.
  const outside: string[] = [];
  const presses = await tabUntil(
    page,
    async () => {
      const where = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return { inMain: Boolean(el?.closest('main')), name: Boolean(el?.matches('main li > button')), label: el?.getAttribute('aria-label') ?? el?.textContent?.trim().slice(0, 40) ?? '' };
      });
      if (!where.inMain) outside.push(where.label);
      return where.name;
    },
    40,
  );
  expect(outside, 'stops outside the page after the skip link').toEqual([]);
  expect(presses).toBeLessThanOrEqual(40);
});

// A laptop with a mouse, which is what decides where Ask puts the keyboard after a question.
test.describe('the main tasks with keys only', () => {
  test.use({ isMobile: false, hasTouch: false });

  test('search, open a stock, save it, add a holding and ask, with the keyboard never lost', async ({ page }) => {
    test.setTimeout(150_000);
    await stubTickerLookup(page);
    await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
    await page.route('**/api/ai/status', (route) => route.fulfill({ json: { hostedOpenAi: false, hostedOpenAiModel: '', sharedGoogle: false, freeAvailable: true } }));
    await page.route('**/api/ai/chat', (route) => route.fulfill({ json: { ok: true, text: 'AMD was read an hour ago.', suggestions: [] } }));
    const keys = page.keyboard;
    const bar = page.getByRole('navigation', { name: 'Sections' });

    // Search: the stock's page opens with the keyboard on its content, not on nothing.
    await page.goto('/');
    await tabTo(page, page.getByRole('textbox', { name: 'Search a ticker' }));
    await keys.type('AMD');
    await keys.press('Enter');
    await expect(page).toHaveURL(/\/tickers\/AMD$/);
    await expect(page.getByRole('heading', { level: 1, name: 'AMD' })).toBeVisible();
    await expect(page.locator('main#main')).toBeFocused();

    // Open the stock's own page, and save it. The keyboard stays on the button.
    await tabTo(page, page.getByTestId('ticker-who'));
    await keys.press('Enter');
    await expect(page).toHaveURL(/\/tickers\/AMD\/more$/);
    const save = page.getByRole('button', { name: 'Save for research' });
    await tabTo(page, save);
    await keys.press('Enter');
    await expect(save).toHaveAttribute('aria-pressed', 'true');
    await expect(save).toBeFocused();

    // Add a holding. The form opens on its first box, and Tab goes from box to box past the names it suggests.
    await tabTo(page, bar.getByRole('link', { name: 'Portfolio', exact: true }), 'Shift+Tab');
    await keys.press('Enter');
    await expect(page).toHaveURL(/\/portfolio$/);
    await tabTo(page, page.getByRole('main').getByRole('button', { name: 'Add holding', exact: true }));
    await keys.press('Enter');
    const form = page.locator('#add-holding');
    await expect(form.getByPlaceholder('Ticker', { exact: true })).toBeFocused();
    await keys.type('AMD');
    await expect(form.getByRole('button', { name: /^AMD/ })).toBeVisible();
    await keys.press('Tab');
    await expect(form.getByRole('button', { name: /^AMD/ })).toHaveCount(0);
    await expect(form.getByPlaceholder('Quantity')).toBeFocused();
    await keys.type('4');
    await keys.press('Tab');
    await expect(form.getByPlaceholder('Average buy price')).toBeFocused();
    await keys.type('200');
    await tabTo(page, form.getByRole('button', { name: 'Add holding', exact: true }));
    await keys.press('Enter');
    await expect.poll(() => readLocal(page, 'lyra.portfolio.holdings')).toEqual([expect.objectContaining({ symbol: 'AMD', quantity: 4, averageBuyPrice: 200 })]);
    // The form has gone, and the keyboard is on the page's name.
    await expect(page.locator('[data-portfolio-start]')).toBeFocused();

    // Ask. The panel takes the keyboard, the box has it back after the answer, and closing gives it to the button.
    const ask = bar.getByRole('button', { name: 'Ask Lyra' });
    await tabTo(page, ask, 'Shift+Tab');
    await keys.press('Enter');
    const panel = page.getByRole('dialog', { name: 'Ask Lyra' });
    await expect(panel).toBeVisible();
    await expect.poll(() => panel.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    const box = panel.getByRole('textbox', { name: 'Message to Lyra' });
    await tabTo(page, box);
    await keys.type('What changed for AMD?');
    await keys.press('Enter');
    await expect(panel.getByText('AMD was read an hour ago.')).toBeVisible();
    await expect(box).toBeFocused();
    await keys.press('Escape');
    await expect(ask).toBeFocused();
  });
});
