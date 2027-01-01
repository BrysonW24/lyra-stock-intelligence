// @vitest-environment jsdom
/**
 * "What Lyra sends" (v4-17): one list of what an account is sent and when. It writes nothing, so what is held here is
 * that each row says what is really coming, by the rules the senders use, and opens the page where it is set.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVEL_HELD } from '@/lib/alert-status';
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences } from '@/lib/notifications/types';
import { DEFAULT_SCHEDULE } from '@/lib/preferences/schedule';
import { snoozeEndLabel } from '@/lib/alert-prefs';
import { daysWords, placesOf, sendsOf, type SendsFacts } from '../sends';
import { WhatLyraSends } from '../WhatLyraSends';

const site = vi.hoisted(() => ({ accounts: true }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => site.accounts }));

beforeEach(() => {
  site.accounts = true;
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** An account that chose its alerts and connected Telegram. */
const chosen: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, telegramEnabled: true, perStockPings: true };
const facts = (over: Partial<SendsFacts> = {}, prefs: Partial<NotificationPreferences> = {}): SendsFacts => ({
  prefs: { ...chosen, ...prefs }, briefingsOnly: false, snoozedUntil: null, marketReads: null, times: DEFAULT_SCHEDULE, ...over,
});
const row = (sends: ReturnType<typeof sendsOf>, id: string) => {
  const found = [...sends.alerts, ...sends.scheduled, ...sends.reach].find((one) => one.id === id)!;
  return [found.value, found.second];
};
/** Well past any clock this runs on, so the snooze is still running. */
const LATER = '2099-01-01T03:00:00.000Z';

describe('the days a slot runs', () => {
  it('says a run as a span, every day as that, and broken days by name', () => {
    expect(daysWords([1, 2, 3, 4, 5])).toBe('Mon to Fri');
    expect(daysWords([2, 3, 4, 5, 6])).toBe('Tue to Sat');
    expect(daysWords([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(daysWords([1, 3, 5])).toBe('Mon, Wed, Fri');
    // Sunday is last in a week read from Monday, so it does not join Monday in a span.
    expect(daysWords([0, 1, 2])).toBe('Mon, Tue, Sun');
    expect(daysWords([6, 0])).toBe('Sat, Sun');
    expect(daysWords([])).toBe('No days');
  });
});

describe('what an account is sent', () => {
  it('lists an account with alerts on: what they are about, the reads not sending yet at the times set, both summaries', () => {
    const sends = sendsOf(facts());
    expect(sends.places).toEqual(['Telegram']);
    expect(sends.briefs).toBe(false);
    // Watchlist moves are not sent yet (watchlist-sending.ts), so they are not named as coming.
    expect(row(sends, 'stock')).toEqual(['On', 'My holdings, Practice trades']);
    expect(row(sends, 'level')).toEqual(['On', undefined]);
    expect(row(sends, 'morning')).toEqual(['Not sending yet', 'Set for 9am, Tue to Sat']);
    expect(row(sends, 'evening')).toEqual(['Not sending yet', 'Set for 9pm, Mon to Fri']);
    expect(row(sends, 'daily')).toEqual(['On', 'With the evening AI briefing']);
    expect(row(sends, 'weekly')).toEqual(['On', 'With the monthly, quarterly and yearly reviews']);
    expect(row(sends, 'places')).toEqual(['Telegram', undefined]);
    expect(row(sends, 'quiet')).toEqual(['10pm to 7am', 'Alerts wait until morning']);
  });

  it('sends every row to the page where it is set', () => {
    const sends = sendsOf(facts());
    const to = (id: string) => [...sends.alerts, ...sends.scheduled, ...sends.reach].find((one) => one.id === id)!.href;
    expect(['stock', 'level', 'daily', 'weekly', 'places'].map(to)).toEqual(Array(5).fill('/account/notifications'));
    expect(['morning', 'evening', 'quiet'].map(to)).toEqual(Array(3).fill('/account/schedule'));
  });

  it('says only the important ones where that is the mode, and names every place that is on', () => {
    expect(row(sendsOf(facts({}, { alertMode: 'quiet' })), 'stock')).toEqual(['On', 'Only the important ones']);
    expect(placesOf({ ...chosen, pushEnabled: true, whatsappEnabled: true, slackEnabled: true })).toEqual(['Telegram', 'Phone notification', 'WhatsApp', 'Slack']);
  });

  it('puts one place at the right and two or more under the name, where a line wraps', () => {
    // At the right a value keeps its width: all four are wider than a phone's row.
    expect(row(sendsOf(facts({}, { pushEnabled: true })), 'places')).toEqual([undefined, 'Telegram, Phone notification']);
    expect(row(sendsOf(facts({}, { pushEnabled: true, whatsappEnabled: true, slackEnabled: true })), 'places')).toEqual([undefined, 'Telegram, Phone notification, WhatsApp, Slack']);
    expect(row(sendsOf(facts({}, { telegramEnabled: false, slackEnabled: true })), 'places')).toEqual(['Slack', undefined]);
  });

  it('a mute stops the summaries and a level too, and no row says On', () => {
    const sends = sendsOf(facts({ marketReads: { on: true } }, { muteAll: true, alertMode: 'muted' }));
    expect(row(sends, 'stock')).toEqual(['Off', 'Muted until you turn them on']);
    expect(row(sends, 'level')).toEqual(['Not sending', LEVEL_HELD.paused]);
    expect(row(sends, 'morning')).toEqual(['Not sending', 'Alerts are muted']);
    expect(row(sends, 'daily')).toEqual(['Not sending', 'Alerts are muted']);
    expect(row(sends, 'weekly')).toEqual(['Not sending', 'Alerts are muted']);
    // The hours are said, with no claim about an alert.
    expect(row(sends, 'quiet')).toEqual(['10pm to 7am', undefined]);
  });

  it('a running snooze stops them until it ends', () => {
    const until = `Snoozed until ${snoozeEndLabel(LATER)}`;
    const sends = sendsOf(facts({ snoozedUntil: LATER, marketReads: { on: true } }, { muteAll: true }));
    expect(row(sends, 'stock')).toEqual(['Off', until]);
    expect(row(sends, 'level')).toEqual(['Not sending', LEVEL_HELD.paused]);
    expect(row(sends, 'evening')).toEqual(['Not sending', until]);
    expect(row(sends, 'daily')).toEqual(['Not sending', until]);
  });

  it('a briefs only account has its three briefs in place of the schedule rows, and no stock alerts', () => {
    const sends = sendsOf(facts({ briefingsOnly: true }));
    expect(sends.briefs).toBe(true);
    expect(sends.scheduled).toEqual([]);
    expect(row(sends, 'stock')).toEqual(['Off', 'You get up to three briefs a day instead']);
    expect(row(sends, 'level')).toEqual(['Not sending', LEVEL_HELD.briefs]);
    expect(row(sends, 'quiet')).toEqual(['10pm to 7am', 'Briefs are skipped in these hours']);
    expect(row(sendsOf(facts({ briefingsOnly: true }, { telegramEnabled: false, pushEnabled: true })), 'stock')).toEqual(['Off', 'Your briefs start once Telegram is connected']);
    expect(row(sendsOf(facts({ briefingsOnly: true }, { muteAll: true, alertMode: 'muted' })), 'stock')).toEqual(['Off', 'Muted, and your briefs are stopped too']);
  });

  it('an account that never chose gets its levels and the summaries, and its alerts are Not set', () => {
    const sends = sendsOf(facts({}, { perStockPings: false }));
    expect(row(sends, 'stock')).toEqual(['Not set', 'Levels you set still arrive']);
    expect(row(sends, 'level')).toEqual(['On', undefined]);
    expect(row(sends, 'daily')).toEqual(['On', 'With the evening AI briefing']);
    expect(row(sends, 'quiet')).toEqual(['10pm to 7am', undefined]);
  });

  it('an account that never chose is not told its levels arrive when the row under it says they do not', () => {
    // Level alerts switched off: the row under it reads Off.
    const off = sendsOf(facts({}, { perStockPings: false, levelAlerts: false }));
    expect(row(off, 'stock')).toEqual(['Not set', undefined]);
    expect(row(off, 'level')).toEqual(['Off', undefined]);
    // No place connected: the row under it reads Not sending.
    const nowhere = sendsOf(facts({}, { perStockPings: false, telegramEnabled: false }));
    expect(row(nowhere, 'stock')).toEqual(['Not set', undefined]);
    expect(row(nowhere, 'level')).toEqual(['Not sending', LEVEL_HELD.nowhere]);
  });

  it('instant alerts off holds a level, and leaves the summaries coming', () => {
    const sends = sendsOf(facts({}, { instantAlerts: false }));
    expect(row(sends, 'stock')).toEqual(['Off', 'Instant alerts are off in More alerts']);
    expect(row(sends, 'level')).toEqual(['Not sending', LEVEL_HELD.paused]);
    expect(row(sends, 'daily')).toEqual(['On', 'With the evening AI briefing']);
  });

  it('with no place connected nothing is said to be on', () => {
    const sends = sendsOf(facts({}, { telegramEnabled: false }));
    expect(sends.places).toEqual([]);
    expect(row(sends, 'stock')).toEqual(['Not sending', 'No place is connected']);
    expect(row(sends, 'level')).toEqual(['Not sending', LEVEL_HELD.nowhere]);
    expect(row(sends, 'daily')).toEqual(['Not sending', 'No place is connected']);
    expect(row(sends, 'places')).toEqual(['Nowhere yet', undefined]);
    expect(row(sends, 'quiet')).toEqual(['10pm to 7am', undefined]);
  });

  it('a switch of the reader\'s own that is off says Off', () => {
    const sends = sendsOf(facts({}, { levelAlerts: false, dailyDigest: false, weeklyDigest: false, quietHoursEnabled: false }));
    expect(row(sends, 'level')).toEqual(['Off', undefined]);
    expect(row(sends, 'daily')).toEqual(['Off', 'With the evening AI briefing']);
    expect(row(sends, 'weekly')).toEqual(['Off', 'With the monthly, quarterly and yearly reviews']);
    expect(row(sends, 'quiet')).toEqual(['Off', undefined]);
  });

  describe('the morning and evening reads, once they are being sent', () => {
    const on = { marketReads: { on: true } };

    it('say their time and days', () => {
      const sends = sendsOf(facts(on));
      expect(row(sends, 'morning')).toEqual(['9am', 'Tue to Sat']);
      expect(row(sends, 'evening')).toEqual(['9pm', 'Mon to Fri']);
    });

    it('say when a time waits for quiet hours to end', () => {
      expect(row(sendsOf(facts({ ...on, times: { ...DEFAULT_SCHEDULE, morning: '06:00' } })), 'morning')).toEqual(['6am', 'This is inside your quiet hours, so it waits until 7:00am.']);
    });

    it('are Off when the reader turned them off, or picked no time or no days', () => {
      expect(row(sendsOf(facts({ marketReads: { on: false } })), 'morning')).toEqual(['Off', 'Set for 9am, Tue to Sat']);
      expect(row(sendsOf(facts({ ...on, times: { ...DEFAULT_SCHEDULE, evening: null } })), 'evening')).toEqual(['Off', 'No time picked']);
      expect(row(sendsOf(facts({ ...on, times: { ...DEFAULT_SCHEDULE, morningDays: [] } })), 'morning')).toEqual(['Off', 'No time picked']);
    });

    it('go to Telegram alone, so with it off they are not sending', () => {
      expect(row(sendsOf(facts(on, { telegramEnabled: false, pushEnabled: true })), 'morning')).toEqual(['Not sending', 'Reads go to Telegram, which is not connected']);
    });

    it('say nothing of a time that could not be read', () => {
      expect(row(sendsOf(facts({ ...on, times: null })), 'morning')).toEqual([undefined, 'Could not be read just now']);
    });
  });
});

describe('the page', () => {
  type Answer = { status?: number; body: unknown };
  const answers = (settings: Answer, profile: Answer = { body: { ok: true, stored: false, profile: {} } }) => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      const { status = 200, body } = url === '/api/notifications' ? settings : profile;
      return new Response(JSON.stringify(body), { status });
    }));
    return calls;
  };
  const account = (over: Record<string, unknown> = {}, prefs: Partial<NotificationPreferences> = {}): Answer => ({ body: { ok: true, preferences: { ...chosen, ...prefs }, marketReads: null, snoozedUntil: null, ...over } });
  const link = (name: RegExp) => screen.getByRole('link', { name });

  it('reads the settings and the times once each, and lists what is coming with the page each row opens', async () => {
    const calls = answers(account());
    render(<WhatLyraSends />);
    expect(screen.getByRole('region', { name: 'Loading what Lyra sends' }).getAttribute('aria-busy')).toBe('true');
    const alerts = await screen.findByRole('region', { name: 'As it happens' });
    expect(calls.sort()).toEqual(['/api/notifications', '/api/preferences']);
    expect(within(alerts).getByRole('link', { name: /Stock alerts/ }).textContent).toBe('Stock alertsMy holdings, Practice tradesOn');
    expect(link(/Stock alerts/).getAttribute('href')).toBe('/account/notifications');
    const schedule = screen.getByRole('region', { name: 'On a schedule' });
    expect(within(schedule).getByRole('link', { name: /Morning read/ }).textContent).toBe('Morning readSet for 9am, Tue to SatNot sending yet');
    expect(link(/Morning read/).getAttribute('href')).toBe('/account/schedule');
    expect(link(/Daily digest/).textContent).toContain('On');
    expect(within(screen.getByRole('region', { name: 'Where and when' })).getByRole('link', { name: /Sent to/ }).textContent).toBe('Sent toTelegram');
    expect(link(/Messages/).getAttribute('href')).toBe('/account/messages');
    expect(screen.queryByText('Lyra has nowhere to send to yet.')).toBeNull();
    // One way back, on the title's row.
    expect(link(/^Back$/).getAttribute('href')).toBe('/account');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What Lyra sends');
  });

  it('draws four places under the name, in the part of a row that wraps, with nothing at the right', async () => {
    answers(account({}, { pushEnabled: true, whatsappEnabled: true, slackEnabled: true }));
    render(<WhatLyraSends />);
    const sentTo = await screen.findByRole('link', { name: /Sent to/ });
    expect(sentTo.textContent).toBe('Sent toTelegram, Phone notification, WhatsApp, Slack');
    const places = within(sentTo).getByText('Telegram, Phone notification, WhatsApp, Slack');
    expect(places.className).toContain('break-words');
    // A value at the right keeps its width: the row has none.
    expect(sentTo.querySelector('.shrink-0.text-right')).toBeNull();
    expect(link(/Quiet hours/).querySelector('.shrink-0.text-right')).not.toBeNull();
  });

  it('uses the times the account holds, when it holds some', async () => {
    answers(account(), { body: { ok: true, stored: true, profile: { schedule: { ...DEFAULT_SCHEDULE, morning: '07:00', morningDays: [1, 2, 3, 4, 5] } } } });
    render(<WhatLyraSends />);
    expect((await screen.findByRole('link', { name: /Morning read/ })).textContent).toContain('Set for 7am, Mon to Fri');
  });

  it('still lists the rest when the times cannot be read, and says so on their rows', async () => {
    answers(account(), { status: 500, body: null });
    render(<WhatLyraSends />);
    expect((await screen.findByRole('link', { name: /Morning read/ })).textContent).toBe('Morning readCould not be read just now');
    expect(link(/Stock alerts/).textContent).toContain('On');
  });

  it('shows a briefs only account its three briefs, with no schedule rows', async () => {
    answers(account({ briefingsOnly: true }));
    render(<WhatLyraSends />);
    const briefs = await screen.findByRole('region', { name: 'Your briefs' });
    expect(briefs.textContent).toContain('Morning news and themes');
    expect(briefs.textContent).toContain('Noon');
    expect(screen.queryByRole('region', { name: 'On a schedule' })).toBeNull();
    expect(link(/Stock alerts/).textContent).toBe('Stock alertsYou get up to three briefs a day insteadOff');
  });

  it('says first that there is nowhere to send, with the way to connect a place', async () => {
    answers(account({}, { telegramEnabled: false }));
    render(<WhatLyraSends />);
    expect(await screen.findByText('Lyra has nowhere to send to yet.')).toBeTruthy();
    expect(link(/Connect a place/).getAttribute('href')).toBe('/account/notifications');
    expect(link(/Sent to/).textContent).toBe('Sent toNowhere yet');
  });

  it('asks a signed-out reader to sign in, and lists nothing', async () => {
    answers({ status: 401, body: { ok: false } });
    render(<WhatLyraSends />);
    expect(await screen.findByText('Sign in to see what Lyra sends you.')).toBeTruthy();
    expect(link(/^Sign in$/).getAttribute('href')).toBe('/auth/login');
    expect(screen.queryByRole('region', { name: 'As it happens' })).toBeNull();
  });

  it('says the settings could not be read, never a default, and reads again on Try again', async () => {
    const calls = answers({ status: 503, body: { ok: false, readFailed: true } });
    render(<WhatLyraSends />);
    expect(await screen.findByText('What Lyra sends: data unavailable')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'As it happens' })).toBeNull();
    answers(account());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('region', { name: 'As it happens' });
    expect(calls).toHaveLength(2);
  });

  it('on Solo says that nothing is sent, and asks the server for nothing', async () => {
    site.accounts = false;
    const calls = answers(account());
    render(<WhatLyraSends />);
    expect(screen.getByText('Solo does not send messages.')).toBeTruthy();
    await waitFor(() => expect(calls).toEqual([]));
    expect(screen.queryByRole('region', { name: 'Loading what Lyra sends' })).toBeNull();
  });
});
