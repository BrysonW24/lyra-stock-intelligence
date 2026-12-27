import type { Page } from '@playwright/test';
import { bookSection, messageSection, noticedSection, recordsSection, setupSection, type KnowsSection } from '../../src/lib/knows/sections';
import type { MemoryFact } from '../../src/lib/knows/memory';
import type { UsageRecord } from '../../src/lib/usage';
import { asReturningVisitor, expect } from '../e2e/support';
import { keySheet, loaded, status } from './ai-logo-states';
import { reader } from './session';
import { beforeItRuns } from './still-loading';

/**
 * The Account pages in the frames their v3 drawings have after the first (account-hub, -profile, -ai, -knows, -data and
 * -usage-v3.html): signed out, nothing filled in, a sheet opened, a page loading, and a read or a save that fails.
 * learn-account-states.ts has each page as it opens. Every answer here is made up and stands in for the app's own, and
 * every name, address, fact and count is made up. Nothing is saved, deleted or sent.
 */
const answers = (address: string, json: object, code = 200) => (page: Page) => page.route(address, (route) => route.fulfill({ status: code, json }));
const fails = (address: string) => answers(address, { ok: false }, 500);
const both = (...steps: ((page: Page) => Promise<unknown>)[]) => async (page: Page) => {
  for (const step of steps) await step(page);
};

/** Nobody signed in: the sample sign-in goes, and what is left is a visitor looking around. */
const signedOut = async (page: Page) => {
  await page.context().clearCookies();
  await asReturningVisitor(page);
  await page.context().addCookies([{ name: 'lyra_demo', value: '1', domain: 'localhost', path: '/' }]);
};
/** This browser keeps nothing more, as one that is full or does not allow it. */
const keepsNothing = (page: Page) =>
  page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('made-up full storage', 'QuotaExceededError');
    };
  });
const says = (...words: string[]) => async (page: Page) => {
  for (const line of words) await expect(page.getByText(line, { exact: true }).filter({ visible: true }).first()).toBeVisible();
};
/** The line at the foot of a page: its link is in the same paragraph, so only how it starts is asked for. */
const foot = (line: string) => async (page: Page) => expect(page.getByRole('main').getByRole('paragraph').filter({ hasText: line }).filter({ visible: true }).last()).toBeVisible();
const press = (name: string) => (page: Page) => page.getByRole('button', { name, exact: true }).click();

/** A page before anything in it has run. Its name is asked for first: the app's own loading screen has outlines too, and no name. */
const loading = (heading: string) => ({
  loading: true as const,
  before: async (page: Page) => void (await beforeItRuns(page)),
  open: async (page: Page) => expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible(),
});

/* Profile */
const profileOf = (display_name: string | null) => answers('**/api/account', { ok: true, account: { profile: { display_name, base_currency: 'AUD' } } });
const saveRefused = (page: Page) =>
  page.route('**/api/account', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { ok: false } }) : route.fallback()));
const filledIn = async (page: Page) => {
  await expect(page.getByTestId('profile-shown')).toContainText('A$ · Australia');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Sam');
  await page.getByLabel('Email (optional)').fill('sam@example.test');
};

/* What Lyra knows: the app's own words, from made-up answers. */
const NOTHING_LINKED = { signups: 0, circle: { members: 0, messages: 0, requests: 0, notes: 0, ratings: 0 } };
const quiet = { quietStart: '22:00', quietEnd: '07:00' };
const SAM: KnowsSection[] = [
  setupSection({ displayName: 'Sam', baseCurrency: 'AUD', tradedBefore: 'yes', experienceLevel: 'intermediate', riskComfort: 'balanced', cashAvailable: 4200, monthlyContribution: 300, maxPositionSizePct: 15 }, 'account'),
  bookSection({ holdings: 3, watchlist: 5, levels: 2, trades: 4, plans: 1, reasons: 2 }, 'account'),
  messageSection({ ...quiet, quietHoursEnabled: true, timezone: 'Australia/Sydney', channels: ['telegram'], schedule: null }, 'account'),
  noticedSection({ profile: null, capture: { on: true, activity: 0, chat: 0 } }, 'account'),
  recordsSection([], NOTHING_LINKED),
];
const NEW_PERSON: KnowsSection[] = [
  setupSection({}, 'account'),
  bookSection({ holdings: 0, watchlist: 0, levels: 0, trades: 0, plans: 0, reasons: 0 }, 'account'),
  messageSection({ ...quiet, quietHoursEnabled: false, channels: [], schedule: null }, 'account'),
  noticedSection({ profile: null, capture: { on: true, activity: 0, chat: 0 } }, 'account'),
  recordsSection([], NOTHING_LINKED),
];
const told = (id: string, fact: string): MemoryFact => ({ id, fact, source: 'chat', createdAt: '2026-12-03T01:00:00Z', expiresAt: null });
const knows = (sections: KnowsSection[], facts: MemoryFact[]) =>
  both(answers('**/api/account/knows', { ok: true, sections }), answers('**/api/memory', { ok: true, ready: true, facts }));
const TOLD = [told('1', 'You hold for five years or more'), told('2', 'You want dividends over growth')];

/* Data and privacy: the one switch, kept on until it is pressed. */
const keeps = (saves: boolean) => (page: Page) =>
  page.route('**/api/account/capture', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { ok: true, on: true } }) : route.fulfill({ status: saves ? 200 : 500, json: { ok: saves } })));
const turnedOff = async (page: Page) => page.getByRole('switch', { name: 'Keep what I open, search and ask' }).click();

/* Your activity: three weeks of it up to today, in this browser's own days. Today's session is marked as counted, so the page adds none. */
const threeWeeks = (page: Page) =>
  page.addInitScript(() => {
    const at = (ago: number) => new Date(Date.now() - ago * 86_400_000);
    const day = (ago: number) => {
      const on = at(ago);
      return [on.getFullYear(), on.getMonth() + 1, on.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
    };
    const visits = { '/': 41, '/watchlist': 22, '/portfolio': 17, '/ask': 9, '/updates': 7, '/education': 6, '/radar': 5, '/charts': 4, '/track-record': 3, '/paper-bot': 2, '/usage': 1 };
    const record: UsageRecord = {
      version: 1,
      firstSeen: at(21).toISOString(),
      activeSince: at(21).toISOString(),
      lastActive: at(0).toISOString(),
      sessions: 14,
      totalMs: 192 * 60_000,
      aiRequests: 9,
      bySurface: Object.fromEntries(Object.entries(visits).map(([surface, count]) => [surface, { visits: count, ms: count * 60_000 }])),
      activeDays: [21, 20, 18, 17, 16, 14, 13, 11, 10, 9, 7, 6, 4, 2, 1, 0].map(day),
    };
    window.localStorage.setItem('lyra.usage.v1', JSON.stringify(record));
    window.sessionStorage.setItem('lyra.usage.session', '1');
  });
const clearSheet = async (page: Page) => {
  await press('Clear my activity')(page);
  const sheet = page.getByRole('dialog', { name: 'Clear your activity?' });
  await expect(sheet.getByText('The counts start again from zero.')).toBeVisible();
  return sheet;
};

const at = (path: string) => ({ path, user: reader('alerts-reader@example.test') });
const hub = at('/account');
const profile = at('/account/profile');
const ai = at('/account/ai');
const known = at('/account/knows');
const data = at('/account/data');
const activity = at('/usage');
/** The house's own model answers, so AI is on and no key is needed. */
const aiOn = status({ openFirst: false, freeAvailable: true, hostedOpenAi: true, sharedGoogle: true });

const STATES: { name: string; path: string; user: ReturnType<typeof reader>; loading?: true; before?: (page: Page) => Promise<unknown>; open?: (page: Page) => Promise<unknown> }[] = [
  { ...hub, name: 'account-hub-signed-out', before: signedOut, open: says('Not signed in') },
  { ...hub, name: 'account-hub-loading', ...loading('Account') },
  { ...hub, name: 'account-hub-not-read', before: fails('**/api/account'), open: says('Your account could not be read just now.') },

  { ...profile, name: 'account-profile-filled', before: profileOf('Sam'), open: filledIn },
  { ...profile, name: 'account-profile-empty', before: profileOf(null), open: says('Your name', 'A$ · Australia') },
  { ...profile, name: 'account-profile-loading', ...loading('Profile') },
  { ...profile, name: 'account-profile-not-saved', before: profileOf('Sam'), open: both(filledIn, keepsNothing, press('Save'), says('Not saved'), foot('Nothing was changed.')) },
  { ...profile, name: 'account-profile-not-saved-account', before: both(profileOf('Sam'), saveRefused), open: both(filledIn, press('Save'), says('Not saved to your account'), foot('Kept on this device only.')) },

  { ...ai, name: 'account-ai-on', before: aiOn, open: both(says('On', 'No key needed.'), loaded) },
  {
    ...ai, name: 'account-ai-actions', before: aiOn,
    open: async (page) => {
      await press('How suggested actions work')(page);
      await expect(page.getByRole('dialog', { name: 'How suggested actions work' }).getByText('Nothing happens until you confirm')).toBeVisible();
    },
  },
  {
    ...ai, name: 'account-ai-key-not-saved', before: aiOn,
    open: async (page) => {
      const sheet = await keySheet(page);
      await sheet.getByLabel('API key').fill('made-up-key');
      await keepsNothing(page);
      await sheet.getByRole('button', { name: 'Save AI settings' }).click();
      await expect(sheet.getByText('Not saved', { exact: true })).toBeVisible();
      await loaded(page);
    },
  },
  { ...ai, name: 'account-ai-signed-out', before: signedOut, open: says('Sign in to change AI settings on this site.') },
  { ...ai, name: 'account-ai-loading', ...loading('AI') },
  { ...ai, name: 'account-ai-not-checked', before: fails('**/api/ai/status'), open: says('Lyra could not check who answers just now.') },

  {
    ...known, name: 'account-knows-setup', before: knows(SAM, TOLD),
    open: async (page) => {
      await page.getByRole('button', { name: /^Setup answers/ }).click();
      await expect(page.getByRole('dialog', { name: 'Setup answers' }).getByText('AUD 4,200')).toBeVisible();
    },
  },
  {
    ...known, name: 'account-knows-facts', before: knows(SAM, TOLD),
    open: async (page) => {
      await page.getByRole('button', { name: /^Facts you told Lyra/ }).click();
      await expect(page.getByRole('dialog', { name: 'Facts you told Lyra' }).getByText(TOLD[1]!.fact)).toBeVisible();
    },
  },
  { ...known, name: 'account-knows-new', before: knows(NEW_PERSON, []), open: says('Answer the setup questions') },
  { ...known, name: 'account-knows-loading', ...loading('What Lyra knows') },
  { ...known, name: 'account-knows-not-read', before: fails('**/api/account/knows'), open: says('What Lyra holds could not be read.') },

  { ...data, name: 'account-data-switch-off', before: keeps(true), open: both(turnedOff, says('New keeping has stopped.')) },
  {
    ...data, name: 'account-data-delete', before: keeps(true),
    open: async (page) => {
      await press('Delete my account')(page);
      await expect(page.getByRole('dialog', { name: 'Delete my account' }).getByLabel('Type DELETE to confirm')).toBeVisible();
    },
  },
  {
    ...data, name: 'account-data-clear', before: keeps(true),
    open: async (page) => {
      await page.getByRole('button', { name: /^Clear this device/ }).click();
      await expect(page.getByRole('alertdialog', { name: 'Clear this device?' })).toBeVisible();
    },
  },
  { ...data, name: 'account-data-loading', ...loading('Data and privacy') },
  { ...data, name: 'account-data-not-saved', before: keeps(false), open: both(turnedOff, says('Not saved'), foot('Nothing was changed.')) },

  { ...activity, name: 'account-activity-weeks', before: threeWeeks, open: says('Opened on 16 of 22 days', '14', '41 visits') },
  { ...activity, name: 'account-activity-all', before: threeWeeks, open: both(press('See all 11'), says('Show fewer')) },
  { ...activity, name: 'account-activity-clear', before: threeWeeks, open: clearSheet },
  {
    ...activity, name: 'account-activity-empty', before: threeWeeks,
    open: async (page) => {
      await (await clearSheet(page)).getByRole('button', { name: 'Clear my activity' }).click();
      await says('No activity yet')(page);
    },
  },
  { ...activity, name: 'account-activity-loading', ...loading('Your activity') },
];

/** The run asks each step for nothing back. */
const quietly = (step?: (page: Page) => Promise<unknown>) => step && (async (page: Page) => void (await step(page)));
export const DRAWN_ACCOUNT_STATES = STATES.map((state) => ({ ...state, before: quietly(state.before), open: quietly(state.open) }));
