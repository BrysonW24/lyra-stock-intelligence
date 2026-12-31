import { asReturningVisitor, expect, started, test } from './support';

/**
 * Ask's states as ask-v3.html draws them, in a real browser with made-up data: the answer's own shape in grey while
 * Lyra reads (frame 3), the names under an answer led by price (frame 4), and the meter on the day's shared allowance
 * (frame 10). No model is asked: every reply is faked. Each leaves a picture in import-shots, light and dark, on a
 * small phone, a phone and a laptop, which CI keeps whether or not the run passes.
 */
const DAYS = Array.from({ length: 22 }, (_, place) => `2026-12-${String(place + 1).padStart(2, '0')}`);
/** Made-up closes for a row's small line: 22 trading days. */
const closesFrom = (start: number, step: number) => ({ dates: DAYS, closes: DAYS.map((_, place) => start + (place % 4) + place * step), lastDayFinished: true });
const CLOSES = { NVDA: closesFrom(168, 0.7), CRWD: closesFrom(360, 1.3), SHOP: closesFrom(152, -0.4) };

const ANSWER = {
  ok: true,
  text: 'Three names stand out on the last scan:',
  suggestions: [],
  rows: [
    { symbol: 'NVDA', company: 'NVIDIA · Semiconductors', score: 81, scoredDay: '2026-12-22', price: { price: 'US$182.40', move: { text: '+1.8% today', tone: 'up' } }, reasons: [{ short: 'Volume 2x usual', long: 'Volume 2 times its 20-day average' }] },
    { symbol: 'CRWD', company: 'CrowdStrike · Software', score: 77, scoredDay: '2026-12-22', price: { price: 'US$388.00', move: { text: '+2.4% today', tone: 'up' } }, reasons: [{ short: 'Above its 50-day line', long: '4% above its 50-day average' }] },
    { symbol: 'SHOP', company: 'Shopify · Software', score: 72, scoredDay: '2026-12-22', price: { price: 'US$148.60', move: { text: '-0.9% today', tone: 'down' } } },
  ],
};

for (const theme of ['light', 'dark'] as const) {
  for (const width of [320, 375, 1280]) {
    test(`Ask draws its wait, an answer led by price and the daily limit at ${width}, ${theme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: width > 1000 ? 800 : 812 });
      await asReturningVisitor(page);
      await page.addInitScript((dark) => {
        localStorage.setItem('lyra.tourSeen', 'true');
        if (dark) localStorage.setItem('lyra-theme', 'dark');
      }, theme === 'dark');
      await page.route('**/api/ai/status', (route) =>
        route.fulfill({ json: { hostedOpenAi: false, hostedOpenAiModel: '', sharedGoogle: false, freeAvailable: true } }),
      );
      // The first answer waits until the picture of the wait is taken. The second says the day's allowance is spent.
      let answer = () => {};
      const waited = new Promise<void>((done) => {
        answer = done;
      });
      const replies: object[] = [ANSWER, { ok: false, reason: 'budget' }];
      await page.route('**/api/ai/chat', async (route) => {
        const reply = replies.shift() ?? { ok: true, text: 'Noted.' };
        if (reply === ANSWER) await waited;
        await route.fulfill({ json: reply });
      });
      // The rows' own read of the last 30 days, so each small line is drawn the same on every run.
      await page.route('**/api/holdings/closes', (route) => route.fulfill({ json: { closes: CLOSES } }));

      await page.goto('/');
      // A phone's bar opens Ask as a page. A wide screen's opens it as a panel beside the page.
      const ask = page.locator('[data-count="ask-open"]').filter({ visible: true }).first();
      await started(ask);
      await ask.click();
      const box = page.getByRole('textbox', { name: 'Message to Lyra' });
      await box.fill('Which names stand out?');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      const log = page.getByRole('log', { name: 'Conversation with Lyra' });
      const shot = (name: string) => page.screenshot({ path: `import-shots/ask-v3-${name}-${info.project.name}-${width}-${theme}.png` });

      // While Lyra reads: the answer's own shape in grey, and the words that say what is being read.
      await expect(log.locator('[data-answer-outline]')).toBeVisible();
      await expect(log.getByText("Reading Lyra's last scan")).toBeVisible();
      await shot('answering');
      answer();

      // Answered: each name led by its price and the day's move, with its score and the scan's facts under it.
      await expect(log.getByText('US$182.40')).toBeVisible();
      await expect(log.getByText('+1.8% today')).toBeVisible();
      await expect(log.getByText('Score 81')).toBeVisible();
      await expect(log.getByText('Volume 2x usual')).toBeVisible();
      // The words about the lines go where the lines go: neither is drawn under 360px wide.
      const caption = log.locator('[data-lines-caption]');
      if (width < 360) await expect(caption).toBeHidden();
      else await expect(caption).toHaveText(/^Lines show 30 days, -\d+% to \+\d+%$/);
      await expect(log.locator('[data-answer] svg [data-line]')).toHaveCount(3);
      await expect(log.locator('[data-answer-outline]')).toHaveCount(0);
      expect(await log.evaluate((element) => element.scrollWidth - element.clientWidth), 'nothing runs off the side').toBe(0);
      await shot('answered');

      // The day's shared allowance is spent: the notice, then the meter with when it comes back.
      await box.fill('What else stands out?');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(log.getByText('Free answers are used up for today')).toBeVisible();
      const meter = log.getByRole('img', { name: "Today's shared allowance, all used" });
      await expect(meter).toBeVisible();
      await meter.scrollIntoViewIfNeeded();
      expect(await log.evaluate((element) => element.scrollWidth - element.clientWidth), 'nothing runs off the side').toBe(0);
      await shot('allowance-used');
    });
  }
}
