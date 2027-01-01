import type { Page } from '@playwright/test';
import { asReturningVisitor, expect, test } from './support';

/**
 * A page's outline and the page that takes its place, on a slow line: the name stays where it was, and so does the first
 * card. The page's own answer is held back until the outline has been measured. At 1279 and 1280 because the side menu
 * and its columns start at 1280. Lyra on Telegram is left out: with no accounts it is the plain page a visitor gets.
 */
const box = async (page: Page, what: string) => {
  const at = (await page.locator(what).first().boundingBox())!;
  return { x: Math.round(at.x), y: Math.round(at.y), width: Math.round(at.width) };
};

for (const width of [390, 768, 1279, 1280]) {
  for (const { path, name, cards } of [
    { path: '/track-record', name: 'Track Record', cards: 'main section' },
    { path: '/calendar', name: 'Calendar', cards: null },
  ]) {
    test(`${name} stays where its outline put it at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await asReturningVisitor(page);
      // The figures never come, so the page is measured as it first draws itself.
      if (cards) await page.route('**/api/track-record*', () => {});
      await page.goto('/updates');
      await page.waitForFunction(() => Object.keys(document.querySelector('main') ?? {}).some((key) => key.startsWith('__react')));

      let letGo = () => {};
      const held = new Promise<void>((go) => { letGo = go; });
      const outline = page.waitForResponse((response) => new URL(response.url()).pathname === path && Boolean(response.request().headers()['next-router-prefetch']) && response.ok());
      await page.route((url) => url.pathname === path && url.search.includes('_rsc'), async (route) => {
        if (!route.request().headers()['next-router-prefetch']) await held;
        await route.continue().catch(() => {});
      });
      type Router = { prefetch: (to: string) => void; push: (to: string) => void };
      const go = (how: keyof Router) => page.evaluate(([to, step]) => (window as unknown as { next: { router: Router } }).next.router[step](to), [path, how] as const);
      await go('prefetch');
      await (await outline).finished();
      await go('push');

      const loading = page.getByTestId('explore-loading');
      await expect(loading.getByRole('heading', { level: 1, name })).toBeVisible();
      const before = { name: await box(page, '[data-testid="explore-loading"] h1'), card: cards && (await box(page, `[data-testid="explore-loading"] ${cards}`)) };
      letGo();
      await expect(loading).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      // The name's width is its own words', and the page may add to the line under it: only where it starts is held.
      const after = { name: await box(page, 'main h1'), card: cards && (await box(page, cards)) };
      expect({ x: after.name.x, y: after.name.y, card: after.card }).toEqual({ x: before.name.x, y: before.name.y, card: before.card });
    });
  }
}
