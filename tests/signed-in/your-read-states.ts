import type { Page } from '@playwright/test';
import type { ReadTune } from '../../src/lib/preferences/read-tune';
import { expect } from '../e2e/support';
import { reader } from './session';

/**
 * Your read, for a person to set beside telegram-tune-v3.html: the setting with three themes picked (frame 4,
 * and the laptop with its example), a save that failed (frame 13) and the page while the choice is read
 * (frame 12). The saved choice is made up and served here, and nothing is saved.
 */
const user = reader('alerts-reader@example.test');
const picked: ReadTune = { themes: ['cybersecurity', 'agi-infrastructure', 'semiconductors'], other: '', detail: 'headlines', when: 'both' };

const serve = (waits = false) => async (page: Page): Promise<void> => {
  await page.route('**/api/preferences', (route) => {
    if (route.request().method() !== 'GET') return route.fulfill({ status: 500, json: { ok: false } });
    // Not answered at all: the page is pictured while it waits.
    return waits ? undefined : route.fulfill({ json: { ok: true, stored: true, profile: { version: 1, readTune: picked } } });
  });
};

const drawn = async (page: Page) => {
  await expect(page.getByRole('region', { name: 'Your next read' })).toBeVisible({ timeout: 30_000 });
};

export const YOUR_READ_STATES = [
  { name: 'your-read', path: '/account/read', user, darkAt320: true, before: serve(), open: drawn },
  {
    name: 'your-read-not-saved', path: '/account/read', user, before: serve(),
    open: async (page: Page) => {
      await drawn(page);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('Your read did not save')).toBeVisible({ timeout: 30_000 });
    },
  },
  { name: 'your-read-reading', path: '/account/read', user, before: serve(true) },
];
