import type { Page, Route } from '@playwright/test';
import { STAND_IN } from '../../playwright.signed-in.config';
import { HOME_BAR, CLOCK, drawn, withClockAndHomeBar } from '../e2e/phone-insets';
import { expect, expectNoCrash, started, test } from '../e2e/support';
import { reader, sessionFor } from './session';

/**
 * Sign in, from the empty form to Home, in the build that knows about accounts. The account service's answers are held
 * and given by the test, so each wait can be pictured and Home's requests counted. Nobody here is real.
 * Pictures land in signed-in-pictures/sign-in.
 */
const SAM = reader('alerts-reader@example.test');
const PIN = '246813';
/** The stand-in is another address, so the browser asks leave before it reads an answer. */
const LEAVE = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

/** Holds what matches until the test lets it go. */
async function hold(page: Page, what: (url: URL) => boolean, go: (route: Route) => Promise<void>) {
  let release!: () => void;
  const until = new Promise<void>((resolve) => { release = resolve; });
  await page.route(what, async (route) => {
    await until;
    await go(route);
  });
  return release;
}
const pinCheck = (url: URL) => url.origin === STAND_IN && url.pathname === '/auth/v1/token';
const home = (url: URL) => url.pathname === '/' && url.origin !== STAND_IN;

for (const width of [320, 375, 1280]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`sign in, from the form to Home, at ${width} in ${theme}`, async ({ page }, { project }) => {
      const phone = width < 700;
      await page.setViewportSize({ width, height: phone ? 812 : 900 });
      if (phone) await withClockAndHomeBar(page);
      await page.addInitScript((chosen) => {
        window.localStorage.setItem('lyra-theme', chosen);
        window.localStorage.setItem('lyra.tourSeen', 'true');
      }, theme);
      const shot = async (name: string) => {
        await expectNoCrash(page);
        await page.screenshot({ path: `signed-in-pictures/sign-in/${name}-${project.name}-${width}-${theme}.png` });
      };
      const send = page.getByRole('button', { name: 'Sign in', exact: true });
      const fill = async () => {
        await page.getByLabel('Email').fill(SAM.email);
        await page.locator('input[name="pin"]').fill(PIN);
      };

      await page.goto('/auth/login');
      await started(send);
      await shot('1-form');
      if (phone) {
        const at = await drawn(page);
        expect(at.first, 'the mark, under the clock').toBeGreaterThanOrEqual(CLOCK + 8);
        // The last line follows the buttons. It is not down at the foot of the phone.
        const last = (await page.getByRole('link', { name: 'How it works' }).boundingBox())!;
        const above = (await page.getByRole('link', { name: 'Create an account' }).boundingBox())!;
        expect(last.y - (above.y + above.height), 'from the last button to How it works').toBeLessThanOrEqual(40);
        expect(812 - at.last, 'room under How it works').toBeGreaterThanOrEqual(HOME_BAR + 8);
      }

      // The stand-in knows no PIN for this reader, so it refuses this one itself.
      await fill();
      await send.click();
      await expect(page.getByText('That email and PIN do not match.')).toBeVisible();
      await expect(page.getByLabel('Email')).toHaveValue(SAM.email);
      await shot('2-refused');

      // The connection is lost on the way.
      await page.route(pinCheck, (route) => route.abort());
      await send.click();
      await expect(page.getByText('Could not sign in just now.')).toBeVisible();
      await shot('3-no-answer');
      await page.unroute(pinCheck);

      // The PIN is being checked, then right, and Home is on its way. The wait is up the whole time.
      const asked: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (home(url) && !request.headers()['next-router-prefetch']) asked.push(`${request.method()} ${request.resourceType()}`);
      });
      const sayYes = await hold(page, pinCheck, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: LEAVE, body: JSON.stringify(sessionFor(SAM)) }));
      const sendHome = await hold(page, home, (route) => route.continue());
      await send.click();
      const wait = page.getByTestId('sign-in-waiting');
      await expect(wait).toContainText('Checking your PIN');
      await expect(send).toHaveCount(0);
      await shot('4-checking');
      sayYes();
      await expect(wait).toContainText('You are signed in');
      await shot('5-opening');
      await expect(wait.getByText('Taking longer than usual.')).toBeVisible();
      await expect(wait.getByRole('button', { name: 'Try again' })).toBeVisible();
      await shot('6-slow');
      sendHome();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.locator('nav[aria-label="Primary"]').first()).toBeAttached();
      await shot('7-home');
      // Home was asked for once, as a page. It used to be asked for twice, one after the other.
      expect(asked).toEqual(['GET document']);
    });
  }
}
