import type { Page } from '@playwright/test';
import { biggest, brokenFigures, faults, pastCard, pastGlass, rowFaults } from './larger-text-faults';
import { asReturningVisitor, expect, expectNoCrash, test } from './support';

/**
 * A browser whose reader set its text to twice the usual size. Home, a stock's page and every page under it, Market, How Lyra's AI works, Plan a trade, Sold shares, What's new, Charts, Setup, Radar, Portfolio, the watchlist, Ask,
 * Saved, Updates, Account, Settings, Calculators, Guides, Goal, New listings, Calendar, Small caps, World, Economy, Commodities, Welcome, signing in, Support, the legal pages, the briefing sign-up, Lyra on Telegram, Track record, Well-known investors, Smart Money, Company filings, Supply chains, Themes, New evidence, Compare names, What Lyra found, Insiders and expansion, Company figures and two of Portfolio's own pages grow their words with it, and nothing runs off the side or is cut off by its box. A page that does not follow the setting yet is as it was.
 * An iPhone's own setting is read another way (text-size.test.ts), and needs a real iPhone to check.
 */
test.use({ launchOptions: { args: ['--blink-settings=defaultFontSize=32'] } });


for (const width of [320, 375, 430, 1280]) {
  for (const [name, path] of [['Home', '/'], ["a stock's page", '/tickers/NVDA'], ['a stock Lyra does not scan', '/tickers/ZZZZQQ']] as const) {
    test(`${name} holds twice the text at ${width}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await asReturningVisitor(page);
      await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
      await expect(page.locator('[data-follows-text]')).toBeVisible();
      await page.waitForTimeout(1500);
      await expectNoCrash(page);
      await page.screenshot({ path: `import-shots/larger-text-${path.replace(/\W+/g, '-')}-${info.project.name}-${width}.png`, fullPage: true });
      // The ticker heads its page: never smaller than the company's name under it.
      if (path !== '/') expect(await biggest(page, 'h1')).toBe(30);
      if (path !== '/tickers/ZZZZQQ') expect(await biggest(page, '.text-body')).toBe(32);
      expect(await faults(page)).toEqual([]);
    });
  }
}

/** The largest any of these words is drawn. A list's first one can sit in a chart, which keeps its size. */
const largest = (page: Page, look: string) => page.locator(`[data-follows-text] ${look}`).filter({ visible: true }).evaluateAll((all) => Math.max(...all.map((one) => parseFloat(getComputedStyle(one).fontSize))));

for (const width of [320, 375, 430, 1280]) {
  for (const [name, path, word] of [['Radar', '/radar', "Today's scan"], ['Portfolio', '/portfolio', 'NVDA'], ['the watchlist', '/watchlist', 'NVDA']] as const) {
    test(`${name} holds twice the text at ${width}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await asReturningVisitor(page);
      await page.addInitScript(() => {
        const names = ['NVDA', 'AMD', 'MSFT', 'BHP.AX'];
        localStorage.setItem('lyra.tourSeen', 'true');
        localStorage.setItem('lyra.portfolio.holdings', JSON.stringify(names.map((symbol) => ({ symbol, quantity: 1250, averageBuyPrice: 100, purchaseDate: '2026-01-05' }))));
        localStorage.setItem('lyra.watchlist.items', JSON.stringify(names.map((symbol, place) => ({ symbol, targetBuyPrice: 100 + place, targetSignalScore: 70 }))));
      });
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
      await expect(page.locator('[data-follows-text]').getByText(word).filter({ visible: true }).first()).toBeVisible();
      await page.waitForTimeout(1500);
      await expectNoCrash(page);
      await page.screenshot({ path: `import-shots/larger-text-${path.replace(/\W+/g, '-')}-${info.project.name}-${width}.png`, fullPage: true });
      expect(await largest(page, '.text-sub')).toBe(28);
      expect(await faults(page)).toEqual([]);
      // A price is never broken in two or drawn over its ticker, a bell is never left on a line of its own, and the line
      // beside the score keeps its words in its box.
      expect(await rowFaults(page)).toEqual([]);
    });
  }
}

/** A reader who holds and watches the same three names. */
const withNames = (page: Page) => page.addInitScript(() => {
  const names = ['NVDA', 'AMD', 'MSFT'];
  localStorage.setItem('lyra.tourSeen', 'true');
  localStorage.setItem('lyra.portfolio.holdings', JSON.stringify(names.map((symbol) => ({ symbol, quantity: 10, averageBuyPrice: 100, purchaseDate: '2026-01-05' }))));
  localStorage.setItem('lyra.watchlist.items', JSON.stringify(names.map((symbol) => ({ symbol, targetBuyPrice: 100 }))));
});

for (const path of ['/portfolio', '/watchlist']) {
  test(`New or lasting keeps its table in its card on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await asReturningVisitor(page);
    await withNames(page);
    // Held, so the table is drawn with its names while the closes are read.
    await page.route('**/api/holdings/closes', () => new Promise<void>(() => {}));
    await page.goto(path);
    await page.locator('summary').filter({ hasText: 'New or lasting' }).first().click();
    await expect(page.locator('[data-span-row="NVDA"]').filter({ visible: true })).toBeVisible();
    expect(await faults(page)).toEqual([]);
  });
}

test('every column of the holdings table grows with its words', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await asReturningVisitor(page);
  await withNames(page);
  await page.context().addCookies([{ name: 'lyra_view', value: 'full', domain: 'localhost', path: '/' }]);
  await page.goto('/portfolio');
  await page.getByRole('button', { name: /^Show \d+ more columns?$|^Show all columns$/ }).filter({ visible: true }).first().click();
  const table = page.locator('[data-view="table"] > table').filter({ visible: true });
  // 108rem is the width every column has at the usual size.
  await expect.poll(() => table.evaluate((one) => (one as HTMLElement).offsetWidth / parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeGreaterThanOrEqual(215.9);
  expect(await faults(page)).toEqual([]);
});

for (const width of [320, 375]) {
  test(`Home keeps long tickers whole beside their figures at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await asReturningVisitor(page);
    await page.addInitScript(() => {
      localStorage.setItem('lyra.tourSeen', 'true');
      localStorage.setItem('lyra.watchlist.items', JSON.stringify(['GOOGL', 'NVDA', 'WMWMW'].map((symbol) => ({ symbol, targetBuyPrice: 100 }))));
    });
    await page.goto('/');
    const row = page.locator('[data-name-row]').filter({ hasText: 'WMWMW' }).filter({ visible: true }).first();
    await expect(row).toBeVisible();
    expect(await faults(page)).toEqual([]);
  });
}

// Every page Account opens has the one frame, so each is looked at once on the narrowest phone.
const ACCOUNT = ['profile', 'notifications', 'schedule', 'messages', 'appearance', 'ai', 'knows', 'knows/where', 'read', 'data', 'data/handling', 'changes', 'advanced', 'how-it-works'].map((page) => `/account/${page}`);
// Guides and what it opens. The lessons are ones whose pictures write words beside the drawing.
const GUIDES = ['glossary', 'path', 'practice', 'progress', 'topics', 'topics/candle-closes', 'tracks', 'tracks/reading-a-chart', 'lesson/reading-a-chart/1', 'lesson/reading-a-chart/2', 'lesson/how-markets-fit-together/2'].map((page) => `/education/${page}`);
// What a visitor can open of Goal, and two of Portfolio's own pages. Goal's form, months and limits need an account, so tests/signed-in/larger-text.shots.ts opens those.
const GOAL = ['/goal', '/goal/pictures', '/goal/why', '/portfolio/after-tax', '/portfolio/index-or-stocks'];
// One theme, and the parts that between them hold every kind of picture a theme draws. Two open on Lyra's own research: the longer idea, and a theme with no parts.
const THEMES = ['quantum-computing', 'quantum-computing/idea', 'space-economy',
  ...['what-it-is', 'what-they-sell', 'market-now', 'where-it-could-go', 'where-it-could-go/all', 'where-the-money-is', 'where-the-money-is/all', 'companies', 'who-runs-them', 'funds', 'money-going-in', 'what-could-go-wrong', 'what-could-go-wrong/all'].map((part) => `quantum-computing/${part}`),
  ...['what-they-sell', 'where-the-money-is', 'money-going-in', 'what-could-go-wrong'].map((part) => `cybersecurity/${part}`),
  ...['what-they-sell', 'market-now', 'where-it-could-go', 'money-going-in', 'what-could-go-wrong'].map((part) => `robotics-automation/${part}`),
  ...['what-they-sell', 'where-the-money-is', 'funds', 'what-could-go-wrong'].map((part) => `semiconductors/${part}`)].map((page) => `/themes/${page}`);
for (const [paths, widths] of [
  [['/ask', '/saved', '/updates', '/updates/read', '/account', '/settings', '/settings/rules'], [320, 375, 430, 1280]],
  [['/calculators', '/education', '/education/topics/rsi', '/education/lesson/reading-a-chart/4'], [320, 375, 430, 1280]],
  [['/ipos', '/calendar', '/small-caps', '/plan', '/plan?names=all', '/charts', '/whats-new', '/whats-new?tab=ideas', '/whats-new?tab=scout'], [320, 375, 430, 1280]],
  // A visitor has no counted stories, so tests/signed-in/larger-text.shots.ts opens the news and its coverage in full.
  [['events', 'evidence', 'fair-value', 'first-and-newest', 'industry', 'news', 'coverage', 'more', 'more?open=read,metrics,figures,insider,prices,outcomes'].map((page) => `/tickers/NVDA/${page}`), [320, 375, 1280]],
  [['/economy', '/economy/cpi', '/economy/chart-pack', '/economy/how-to-read', '/commodities', '/commodities/copper'], [320, 375, 430, 1280]],
  // At 1280 the AI's map, list and table show the form a phone does.
  [['/market', '/market/technology', '/transparency', ...['can-do', 'can-do/answer', 'can-do/answer/in-ask', 'parts/reads', 'routes', 'routes/ask', 'models', 'models/chat', 'limits', 'limits/trade', 'tests', 'built-first', 'rules', 'measures', 'helpers'].map((page) => `/transparency/${page}`)], [320, 1280]],
  // The forms themselves need the build that knows about accounts, so tests/signed-in/larger-text.shots.ts opens those.
  [['/auth/login', '/auth/signup', '/auth/forgot-pin', '/auth/new-pin', '/support', '/terms', '/privacy', '/disclaimer', '/feedback', '/subscribe'], [320, 1280]],
  [['/track-record', '/track-record/practice-review', '/investors', '/smart-money', '/filings', '/supply-chain', '/supply-chain/how-to-read', '/supply-chain/space-launch-providers', '/supply-chain/space-launch-providers/two-steps', '/supply-chain/space-launch-providers/two-steps/1'], [320, 375, 430, 1280]],
  [['/themes', '/themes/new-evidence', '/comparison', '/comparison?name=NVDA', '/findings', '/flows', '/fundamentals'], [320, 375, 430, 1280]],
  [THEMES, [320, 1280]],
  [['/intelligence', '/wire', '/briefing', '/story', '/awards', '/emerging-winners', '/emerging-winners/ASTS', '/graph', '/data', '/usage'], [320, 375, 430, 1280]],
  [['/holdings', '/trades', '/trading', '/paper-bot', '/simulation', '/strategy-lab', '/twin', '/models', '/ai-ops'], [320, 375, 430, 1280]],
  // What a visitor sees of World is its empty pages. The full ones are in tests/signed-in/larger-text.shots.ts.
  [['/world', '/world/links', '/world/then', '/world/mood'], [320]],
  [[...ACCOUNT, ...GUIDES, ...GOAL], [320]],
] as const) {
  for (const path of paths) for (const width of widths) {
    test(`${path} holds twice the text at ${width}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      await asReturningVisitor(page);
      await page.addInitScript(() => {
        localStorage.setItem('lyra.tourSeen', 'true');
        localStorage.setItem('lyra.researchQueue.v1', JSON.stringify(['NVDA', 'BHP.AX'].map((symbol) => ({ symbol, kind: 'ticker', savedPrice: 100, savedScore: 61, savedAt: '2026-12-01T00:00:00.000Z' }))));
      });
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
      await expect(page.locator('[data-follows-text] h1').filter({ visible: true }).first()).toBeVisible();
      await page.waitForTimeout(1500);
      await expectNoCrash(page);
      await page.screenshot({ path: `import-shots/larger-text-${path.replace(/\W+/g, '-')}-${info.project.name}-${width}.png`, fullPage: true });
      // Signing in has the larger name, 34px, which grows a little less. The briefing sign-up may open on a name only a screen reader hears.
      if (path !== '/subscribe') expect(await biggest(page, 'h1')).toBeGreaterThanOrEqual(30);
      expect(await faults(page)).toEqual([]);
    });
  }
}

for (const width of [320, 375, 1280]) {
  test(`a plan with its figures holds twice the text at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await asReturningVisitor(page);
    await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
    await page.goto('/plan');
    await page.getByRole('textbox', { name: 'Ticker or company' }).fill('NVDA');
    await page.getByRole('textbox', { name: 'Ticker or company' }).press('Enter');
    await page.getByRole('textbox', { name: 'Price you would buy at' }).fill('100');
    // With only a buy price, a row asks for the rest in words.
    await expect(page.getByText('Add a stop and a target').first()).toBeVisible();
    expect(await faults(page)).toEqual([]);
    expect(await pastCard(page)).toEqual([]);
    await page.getByRole('textbox', { name: 'Get out at (stop)' }).fill('90');
    await page.getByRole('textbox', { name: 'Hope to sell at' }).fill('125');
    await expect(page.locator('[data-plan-line]')).toBeVisible();
    await page.locator('main summary').filter({ hasText: /^More/ }).click();
    await page.screenshot({ path: `import-shots/larger-text-a-plan-${info.project.name}-${width}.png`, fullPage: true });
    expect(await faults(page)).toEqual([]);
    expect(await pastCard(page)).toEqual([]);
  });
}

for (const width of [320, 375, 1280]) {
  test(`each tab of Charts holds twice the text at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await asReturningVisitor(page);
    await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
    await page.goto('/charts');
    for (const tab of ['Your book', 'Markets', 'Commodities']) {
      await page.getByRole('main').getByRole('button', { name: tab, exact: true }).click();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `import-shots/larger-text-charts-${tab.replace(' ', '-')}-${info.project.name}-${width}.png`, fullPage: true });
      expect(await faults(page), tab).toEqual([]);
      expect(await pastCard(page), tab).toEqual([]);
      expect(await brokenFigures(page), tab).toEqual([]);
    }
  });

  // Text only a little larger must not make more and narrower cards. The two longest words a card can end in are written in, since the sample book may hold neither.
  for (const size of [1.06, 2]) test(`a score card holds its words at ${size} times the text at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await asReturningVisitor(page);
    await page.addInitScript(() => {
      localStorage.setItem('lyra.tourSeen', 'true');
      localStorage.setItem('lyra.portfolio.holdings', JSON.stringify(['NVDA', 'GOOGL'].map((symbol) => ({ symbol, quantity: 10, averageBuyPrice: 100, purchaseDate: '2026-01-05' }))));
    });
    await page.goto('/charts');
    await page.getByRole('main').getByRole('button', { name: 'Your book', exact: true }).click();
    const cards = page.locator('section[aria-label$="what makes up each score"] a');
    await expect(cards.first()).toBeVisible();
    await page.evaluate((times) => document.documentElement.style.setProperty('--lyra-phone-text', String(times)), size);
    for (const words of ['72 not compared', 'no score yet']) {
      const over = await cards.evaluateAll((all, said) => all.filter((card) => {
        const end = card.querySelector('[data-name-row]')!.lastElementChild!;
        end.textContent = said;
        return end.getBoundingClientRect().right > card.getBoundingClientRect().right || card.scrollWidth > card.clientWidth + 1;
      }).length, words);
      expect(over, words).toBe(0);
    }
  });

  // This build has no account, so the sales are answered here. Every figure is made up.
  test(`shares you sold hold twice the text at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await asReturningVisitor(page);
    const sale = { shares: 4, price: 155, brokerage: 10, currency: 'AUD', soldOn: '2026-05-04', savedAt: '2026-12-25T03:14:00.654321+00:00', broker: 'CommSec' };
    await page.route('**/api/portfolio/sales', (route) => route.fulfill({ json: { ok: true, sales: [{ ...sale, id: 'a', symbol: 'CBA.AX' }, { ...sale, id: 'b', symbol: 'BRK-B', shares: 1234, price: 1234.5678, currency: 'USD', brokerage: 1234.56 }] } }));
    await page.goto('/portfolio/sold');
    await expect(page.locator('[data-sale]')).toHaveCount(2);
    await page.screenshot({ path: `import-shots/larger-text-sold-${info.project.name}-${width}.png`, fullPage: true });
    expect(await faults(page)).toEqual([]);
    expect(await pastCard(page)).toEqual([]);
  });
}

// Text a little larger never makes a detailed step's title smaller than it is at the usual size.
for (const width of [375, 1280]) {
  test(`Setup's title only ever grows at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await asReturningVisitor(page);
    await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
    await page.goto('/onboarding?beat=watchlist&only=1');
    const title = page.locator('[data-setup-title]');
    await expect(title).toBeVisible();
    const sizes = await title.evaluate((one) => {
      const root = document.documentElement;
      root.removeAttribute('data-larger-text');
      const all = [parseFloat(getComputedStyle(one).fontSize)];
      root.setAttribute('data-larger-text', '');
      for (const times of ['1.01', '1.06', '1.3', '2']) {
        root.style.setProperty('--lyra-phone-text', times);
        all.push(parseFloat(getComputedStyle(one).fontSize));
      }
      return all;
    });
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(sizes[1]).toBeGreaterThan(sizes[0]!);
  });
}

// Setup as someone new meets it, the list that changes one answer, and each answer opened from that list. Its detailed steps have a smaller title.
for (const path of ['/onboarding?fresh=1', '/onboarding?replay=1', ...['holdings', 'watchlist', 'markets', 'profile', 'strategy', 'capital', 'alerts'].map((beat) => `/onboarding?beat=${beat}&only=1`)]) for (const width of [320, 375, 1280]) {
  test(`${path} holds twice the text at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    if (!path.includes('fresh')) await asReturningVisitor(page);
    await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
    await page.goto(path);
    await expect(page.locator('[data-follows-text] h1').filter({ visible: true }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expectNoCrash(page);
    await page.screenshot({ path: `import-shots/larger-text-${path.replace(/\W+/g, '-')}-${info.project.name}-${width}.png`, fullPage: true });
    expect(await faults(page)).toEqual([]);
    expect(await pastCard(page)).toEqual([]);
  });
}

for (const name of ['Compound interest', 'Dividends', 'Position size', 'Growth rate', 'Dollar-cost averaging', 'Profit target']) {
  test(`the calculator ${name} holds twice the text on a narrow phone`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await asReturningVisitor(page);
    await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
    await page.goto('/calculators');
    await page.getByRole('list', { name: 'The six calculators' }).getByRole('button', { name }).click();
    await expect(page.locator('[data-follows-text] input').filter({ visible: true }).first()).toBeVisible();
    await page.waitForTimeout(500);
    await expectNoCrash(page);
    await page.screenshot({ path: `import-shots/larger-text-calculator-${name.replace(/\W+/g, '-')}-${info.project.name}.png`, fullPage: true });
    // One box to a line, so no name or amount is squeezed.
    const lefts = await page.locator('[data-follows-text] [data-stack] > *').filter({ visible: true }).evaluateAll((all) => [...new Set(all.map((one) => Math.round(one.getBoundingClientRect().left)))]);
    expect(lefts).toHaveLength(1);
    expect(await faults(page)).toEqual([]);
  });
}

for (const list of ['/ipos', '/small-caps']) {
  test(`a company opened from ${list} holds twice the text on a narrow phone`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await asReturningVisitor(page);
    await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
    await page.goto(list);
    const first = page.locator(`[data-follows-text] a[href^="${list}/"]`).filter({ visible: true }).first();
    await expect(first).toBeVisible();
    await page.goto((await first.getAttribute('href'))!);
    await expect(page.locator('[data-follows-text] h1').filter({ visible: true }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expectNoCrash(page);
    await page.screenshot({ path: `import-shots/larger-text-company${list.replace(/\W+/g, '-')}-${info.project.name}.png`, fullPage: true });
    expect(await biggest(page, 'h1')).toBe(30);
    expect(await faults(page)).toEqual([]);
  });
}

test('seven days of the calendar still fit a narrow phone, each number inside its round', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await asReturningVisitor(page);
  await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
  await page.goto('/calendar');
  const fits = async (box: string) => {
    const days = page.locator(`${box} [data-day-number]`).filter({ visible: true });
    await expect(days.first()).toBeVisible();
    // The drawn number, not its box: a number wider than its round still leaves the box as it was.
    expect(await days.evaluateAll((all) => all.filter((one) => {
      const range = document.createRange();
      range.selectNodeContents(one);
      return range.getBoundingClientRect().width > one.getBoundingClientRect().width || one.getBoundingClientRect().width > one.parentElement!.getBoundingClientRect().width + 1;
    }).length)).toBe(0);
    expect(await faults(page)).toEqual([]);
  };
  await fits('[data-week-card]');
  await page.getByRole('button', { name: 'More', exact: true }).filter({ visible: true }).first().click();
  await page.getByRole('dialog', { name: 'Show' }).getByRole('button', { name: 'Month view' }).click();
  await fits('table[data-day-grid]');
  // The month is as wide as its card: no day waits off to the side.
  expect(await page.locator('table[data-day-grid]').filter({ visible: true }).evaluate((one) => (one as HTMLElement).offsetWidth - one.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `import-shots/larger-text-calendar-month-${info.project.name}.png`, fullPage: true });
});

test('the words beside a chart keep their size, so none is cut off or meets another', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await asReturningVisitor(page);
  await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
  await page.goto('/education/lesson/how-markets-fit-together/2');
  const days = page.locator('[data-follows-text] [data-foot-day]').filter({ visible: true });
  await expect(days.first()).toBeVisible();
  expect(await days.evaluateAll((all) => [...new Set(all.map((one) => getComputedStyle(one).fontSize))])).toEqual(['12px']);
});

test('what is typed on a phone is as big as the words round it, and so is the example before it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await asReturningVisitor(page);
  await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
  await page.goto('/calculators');
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  await page.getByRole('list', { name: 'The six calculators' }).getByRole('button', { name: 'Compound interest' }).click();
  const box = page.locator('[data-follows-text] input').filter({ visible: true }).first();
  await expect(box).toBeVisible();
  expect(await box.evaluate((one) => [getComputedStyle(one).fontSize, getComputedStyle(one, '::placeholder').fontSize])).toEqual(['32px', '32px']);
});

test('the day written in a date box is as big as the box beside it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await asReturningVisitor(page);
  // Set a goal needs an account, so the same box is read where a visitor can open it, marked as that page is.
  await page.goto('/visual-library');
  await page.evaluate(() => document.querySelector('main')!.setAttribute('data-follows-text', ''));
  const words = page.locator('[data-day-words]').first();
  const size = () => words.evaluate((one) => [one, one.parentElement!.querySelector('input')!].map((each) => getComputedStyle(each).fontSize));
  await expect.poll(size).toEqual(['32px', '32px']);
});

// A sheet grows over any page, one that does not follow the setting yet included.
for (const [name, path, open] of [
  ['Filter and sort', '/radar', (page: Page) => page.getByRole('button', { name: 'Filter and sort' })],
  ['Try it with pretend money', '/visual-library/pretend-trade', (page: Page) => page.getByRole('region', { name: 'From a stock' }).getByRole('button', { name: 'Try it with pretend money' })],
  ['Send feedback', '/feedback', (page: Page) => page.locator('section').filter({ hasText: 'What should Lyra do next?' }).getByRole('button', { name: 'Send feedback' })],
] as const) for (const width of [320, 375, 430]) {
  test(`the sheet ${name} holds twice the text at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await asReturningVisitor(page);
    await page.addInitScript(() => localStorage.setItem('lyra.tourSeen', 'true'));
    await page.route('**/api/feedback', (route) => route.fulfill({ json: { publicRepo: 'example/repo', privateContact: false } }));
    await page.route('**/api/feedback/mine*', (route) => route.fulfill({ json: { ok: true, raised: [], states: {}, readAt: null } }));
    await page.goto(path);
    await open(page).click();
    const sheet = page.getByRole('dialog', { name });
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `import-shots/larger-text-sheet-${name.replace(/\W+/g, '-')}-${info.project.name}-${width}.png` });
    expect(await sheet.locator('h2').first().evaluate((one) => getComputedStyle(one).fontSize)).toBe('30px');
    // The sheet scrolls down by itself, so what runs off its side would not move the page.
    expect(await sheet.evaluate((one) => one.scrollWidth - one.clientWidth), 'nothing runs off the side of the sheet').toBeLessThanOrEqual(1);
    expect(await faults(page)).toEqual([]);
  });
}

// Welcome's title is its largest words, and its cards are glass: words that leave one do not move the page, so their edges are read here.
for (const width of [320, 375, 430, 768, 1280]) {
  test(`Welcome holds twice the text at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/welcome');
    await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
    await page.waitForTimeout(1000);
    await expectNoCrash(page);
    await page.screenshot({ path: `import-shots/larger-text-welcome-${info.project.name}-${width}.png`, fullPage: true });
    expect(await largest(page, '.text-base')).toBe(32);
    expect(await biggest(page, 'h1')).toBeGreaterThanOrEqual(await biggest(page, 'h2'));
    // The way in says its words on one line.
    const way = page.locator('section').first().locator('[data-stack] > a').first();
    expect(await way.evaluate((one) => {
      const words = document.createRange();
      words.selectNodeContents(one.firstChild!);
      return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
    })).toBe(1);
    expect(await faults(page)).toEqual([]);
    expect(await pastGlass(page)).toEqual([]);
    for (const more of await page.getByRole('button', { name: /^Show \d+ more in / }).filter({ visible: true }).all()) await more.click({ timeout: 2000 }).catch(() => {});
    expect(await faults(page), 'with every tool shown').toEqual([]);
    expect(await pastGlass(page), 'with every tool shown').toEqual([]);
  });

  test(`Lyra on Telegram holds twice the text at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/telegram');
    for (const tab of ['Start', 'Alerts', 'Commands']) {
      await page.getByRole('navigation', { name: 'Setup type' }).getByRole('link', { name: tab }).click();
      await expect(page.getByRole('navigation', { name: 'Setup type' }).getByRole('link', { name: tab })).toHaveAttribute('aria-current', 'page');
      await page.evaluate(() => document.querySelectorAll('details').forEach((one) => { one.open = true; }));
      await page.screenshot({ path: `import-shots/larger-text-telegram-${tab}-${info.project.name}-${width}.png`, fullPage: true });
      expect(await biggest(page, 'h1'), tab).toBeGreaterThan(29);
      expect(await largest(page, '.text-sm'), tab).toBe(28);
      expect(await faults(page), tab).toEqual([]);
    }
  });
}

for (const path of ['/support', '/terms']) {
  test(`the support address on ${path} breaks only after its @`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
    const gap = page.locator('[data-follows-text] wbr').first();
    await expect(gap).toBeAttached();
    // Each half of the address is drawn on one line of its own.
    expect(await gap.evaluate((one) => [one.previousSibling, one.nextSibling].map((half) => {
      const words = document.createRange();
      words.selectNodeContents(half!);
      return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
    }))).toEqual([1, 1]);
  });
}

test('two boxes side by side go one under the other', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await asReturningVisitor(page);
  await page.goto('/account/profile');
  const [currency, region] = [await page.locator('#acct-currency').boundingBox(), await page.locator('#acct-region').boundingBox()];
  expect(region!.y).toBeGreaterThan(currency!.y + currency!.height - 1);
  // "United States" at twice the text needs about 200px of the box.
  expect(region!.width).toBeGreaterThan(220);
});

test('a page that does not follow the setting yet keeps its size', async ({ page }) => {
  await asReturningVisitor(page);
  await page.goto('/visual-library');
  await expect(page.locator('html')).toHaveAttribute('data-larger-text', '');
  await expect(page.locator('[data-follows-text]')).toHaveCount(0);
  expect(await page.locator('main .text-body').filter({ visible: true }).first().evaluate((one) => getComputedStyle(one).fontSize)).toBe('16px');
});
