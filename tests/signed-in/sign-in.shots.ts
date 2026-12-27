import type { Page, Route } from '@playwright/test';
import { STAND_IN } from '../../playwright.signed-in.config';
import { HOME_BAR, CLOCK, drawn, withClockAndHomeBar } from '../e2e/phone-insets';
import { expect, expectNoCrash, started, test } from '../e2e/support';
import { reader, sessionFor } from './session';

/**
 * Sign in, from the empty form to Home, in the build that knows about accounts (sign-in-waiting-v3.html). The account
 * service's answer is held and given by the test, so each wait can be pictured and Home's requests counted. Nobody
 * here is real. Pictures land in signed-in-pictures/sign-in.
 *
 * The next page is never held open: Playwright waits for a page that is on its way before it looks at anything, so
 * every check would stop. The first time Home is asked for it sends nothing back, and the browser stays on the
 * waiting screen as it does while a slow page loads.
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
    test(`sign in, from the form to Home, at ${width} in ${theme}`, async ({ page, browserName }, { project }) => {
      const phone = width < 700;
      // Only Chromium can pretend to have an iPhone's clock and home bar. Safari's engine is held to the same room without them.
      const insets = phone && browserName === 'chromium';
      const clock = insets ? CLOCK : 0;
      const homeBar = insets ? HOME_BAR : 0;
      await page.setViewportSize({ width, height: phone ? 812 : 900 });
      if (insets) await withClockAndHomeBar(page);
      await page.addInitScript((chosen) => {
        window.localStorage.setItem('lyra-theme', chosen);
        window.localStorage.setItem('lyra.tourSeen', 'true');
      }, theme);
      // Each picture is taken with the movement at rest: the mark in the middle, its arrow and its line drawn.
      const shot = async (name: string) => {
        await expectNoCrash(page);
        await page.screenshot({ path: `signed-in-pictures/sign-in/${name}-${project.name}-${width}-${theme}.png`, animations: 'disabled' });
      };
      const wait = page.getByTestId('sign-in-waiting');
      const says = wait.getByRole('status');
      const email = page.locator('input[name="email"]');
      const pin = page.locator('input[name="pin"]');
      const send = page.getByRole('button', { name: 'Sign in', exact: true });
      const fill = async () => {
        await email.fill(SAM.email);
        await pin.fill(PIN);
      };

      await page.goto('/auth/login');
      await started(send);
      await shot('1-form');
      if (phone) {
        const at = await drawn(page);
        expect(at.first, 'the mark, under the clock').toBeGreaterThanOrEqual(clock + 8);
        // The last line follows the buttons. It is not down at the foot of the phone.
        const last = (await page.getByRole('link', { name: 'How it works' }).boundingBox())!;
        const above = (await page.getByRole('link', { name: 'Create an account' }).boundingBox())!;
        expect(last.y - (above.y + above.height), 'from the last button to How it works').toBeLessThanOrEqual(40);
        expect(812 - at.last, 'room under How it works').toBeGreaterThanOrEqual(homeBar + 8);
        // The link has a line of its own, under the start of the sentence.
        const sentence = (await page.getByText('Your names and holdings are kept with your account').boundingBox())!;
        expect(last.x, 'How it works starts where its sentence starts').toBeLessThanOrEqual(sentence.x + 1);
        expect(last.y + last.height / 2, 'How it works is under the sentence').toBeGreaterThan(sentence.y + sentence.height / 2);
      }
      // auth-sign-in-v3.html: a laptop has a labelled sample beside the form. A phone has no room for it.
      const sample = page.getByRole('region', { name: 'A sample, until you sign in' });
      if (width < 1024) await expect(sample).toBeHidden();
      else {
        await expect(sample).toContainText('+2.1 points');
        const beside = (await sample.boundingBox())!;
        const boxes = (await page.locator('form').boundingBox())!;
        expect(beside.x, 'the sample is to the right of the form').toBeGreaterThanOrEqual(boxes.x + boxes.width);
      }

      // The stand-in knows no PIN for this reader, so it refuses this one itself.
      await fill();
      await send.click();
      await expect(page.getByText('That email and PIN do not match.')).toBeVisible();
      // The form was under the waiting screen all along: both boxes keep what was typed, and the cursor is in the PIN.
      await expect(email).toHaveValue(SAM.email);
      await expect(pin).toHaveValue(PIN);
      await expect(pin).toBeFocused();
      await expect(wait).toHaveCount(0);
      await shot('2-refused');

      // The connection is lost on the way.
      await page.route(pinCheck, (route) => route.abort());
      await send.click();
      await expect(page.getByText('Could not sign in just now.')).toBeVisible();
      await expect(wait).toHaveCount(0);
      await shot('3-no-answer');
      await page.unroute(pinCheck);

      const asked: string[] = [];
      let pinChecks = 0;
      page.on('request', (request) => {
        const url = new URL(request.url());
        if (pinCheck(url) && request.method() === 'POST') pinChecks += 1;
        if (home(url) && !request.headers()['next-router-prefetch']) asked.push(`${request.method()} ${request.resourceType()}`);
      });

      // The PIN is being checked: the answer is held, so the wait can be looked at for as long as it takes.
      const answer = await hold(page, pinCheck, (route) => route.continue());
      const mark = (await page.locator('main').getByRole('img', { name: 'Lyra', exact: true }).first().boundingBox())!;
      await send.click();
      await expect(says).toHaveText('Signing you in');
      // The form is under the screen with what was typed, and cannot be reached.
      expect(await page.locator('form').evaluate((form) => form.closest('[inert]') !== null), 'the form is out of reach').toBe(true);
      await expect(email).toHaveValue(SAM.email);
      // The screen fills the page, and its mark leaves from where the mark sat beside the back arrow.
      const cover = (await wait.boundingBox())!;
      expect([cover.x, cover.y]).toEqual([0, 0]);
      expect(cover.width).toBeGreaterThanOrEqual(width - 20);
      const flight = await wait.getByTestId('sign-in-waiting-mark').evaluate((box: HTMLElement) => ({
        dx: parseFloat(box.style.getPropertyValue('--dx')),
        dy: parseFloat(box.style.getPropertyValue('--dy')),
        // To the part of a pixel: the middle of 375 is 187.5, and offsetLeft can only say 187 or 188.
        x: box.getBoundingClientRect().left + box.getBoundingClientRect().width / 2,
        y: box.offsetTop + box.offsetHeight / 2,
        wide: box.offsetWidth,
      }));
      expect(flight.wide).toBe(88);
      expect(flight.x, 'the mark ends in the middle').toBeCloseTo(cover.width / 2, 0);
      expect(flight.x + flight.dx, 'the mark starts where it sat, across').toBeCloseTo(mark.x + mark.width / 2, 0);
      expect(flight.y + flight.dy, 'the mark starts where it sat, down').toBeCloseTo(mark.y + mark.height / 2, 0);
      await shot('4-checking');
      // Less motion: nothing in it moves, and the words are still there.
      const moving = () => wait.evaluate((shown) => shown.getAnimations({ subtree: true }).length);
      expect(await moving(), 'the mark, its arrow, the line and the grid').toBeGreaterThan(0);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await moving(), 'with less motion').toBe(0);
      await expect(says).toContainText('Signing you in');
      await shot('4-checking-less-motion');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      // The stand-in refuses it, and the form is back as it was.
      answer();
      await expect(page.getByText('That email and PIN do not match.')).toBeVisible();
      await expect(pin).toHaveValue(PIN);
      await expect(wait).toHaveCount(0);
      await page.unroute(pinCheck);

      // The PIN is right, and Home is on its way. The first time Home is asked for it sends nothing back.
      await page.route(pinCheck, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: LEAVE, body: JSON.stringify(sessionFor(SAM)) }));
      let stayed = false;
      await page.route(home, (route) => {
        if (stayed || !route.request().isNavigationRequest()) return route.continue();
        stayed = true;
        return route.fulfill({ status: 204 });
      });
      await send.click();
      await expect(says).toContainText('Opening Lyra');
      await expect(says).toContainText('You are signed in');
      await expect(wait.getByRole('button')).toHaveCount(0);
      expect(await page.locator('form').evaluate((form) => form.closest('[inert]') !== null), 'the form is still out of reach').toBe(true);
      await shot('5-opening');
      // Eight seconds on, it says so and offers the one button.
      await expect(says).toContainText('Taking longer than usual.');
      await expect(says).toContainText('You are signed in.');
      const again = wait.getByRole('button', { name: 'Try again' });
      await expect(again).toBeVisible();
      await expect(wait.getByRole('button')).toHaveCount(1);
      if (phone) {
        // At the foot of a phone, clear of its home bar.
        const at = (await again.boundingBox())!;
        expect(812 - (at.y + at.height), 'room under Try again').toBeGreaterThanOrEqual(homeBar + 8);
        expect(at.height).toBeGreaterThanOrEqual(44);
      }
      await shot('6-slow');
      // Try again asks for the page once more, and never for the PIN: it was sent twice here, once refused and once right.
      expect(pinChecks).toBe(2);
      await again.click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.locator('nav[aria-label="Primary"]').first()).toBeAttached();
      await shot('7-home');
      expect(pinChecks).toBe(2);
      // Home was asked for once a press, as a page. It used to be asked for twice, one after the other.
      expect(asked).toEqual(['GET document', 'GET document']);
    });
  }
}
