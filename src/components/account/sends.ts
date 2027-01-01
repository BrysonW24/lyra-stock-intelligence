/**
 * What Lyra sends an account, and when, as one list (v4-17): each row is a setting the reader already holds, with what
 * is really coming for it, and opens the page where it is set. It writes nothing and adds no rule of its own. Whether
 * a message goes is decided by the senders, and read here through the rules the other pages already use:
 *   - stock alerts by `alertStatus` (src/lib/alert-status.ts), a level the reader set by `levelHold`;
 *   - a mute, a running snooze or briefs only stops everything the router sends, the daily digest and the weekly
 *     report too (src/lib/notifications/dispatch.ts folds all three into `muteAll`);
 *   - the morning and evening reads go to Telegram alone, at the reader's own times, and to nobody until they are
 *     switched on for everyone (`marketReads` is null until then; src/lib/circle/account-reads.ts);
 *   - quiet hours by `quietWords`, as Notifications says them.
 * Imported by a browser file only: `quietWords` comes from one.
 */
import { snoozeEndLabel } from '@/lib/alert-prefs';
import { alertStatus, LEVEL_HELD, levelHold } from '@/lib/alert-status';
import { accountAlertsChoice, ONLY_IMPORTANT } from '@/lib/alerts-control';
import { BRIEFINGS_ONLY } from '@/lib/notifications/briefing-mode';
import { DEFAULT_NOTIFICATION_PREFERENCES, type NotificationPreferences } from '@/lib/notifications/types';
import { WATCHLIST_ALERTS_SENT } from '@/lib/notifications/watchlist-sending';
import type { Slot } from '@/lib/preferences/schedule';
import { shortClock, slotNote, WEEK, type ScheduleForm } from '@/lib/preferences/schedule-settings';
import { quietWords } from '@/components/notifications/AlertModeChoice';

export type Times = Pick<ScheduleForm, 'morning' | 'evening' | 'morningDays' | 'days'>;

export interface SendsFacts {
  /** As /api/notifications answers. */
  prefs: NotificationPreferences;
  briefingsOnly: boolean;
  /** When a running snooze ends. */
  snoozedUntil: string | null;
  /** Null: the morning and evening reads are not being sent to anyone yet. */
  marketReads: { on: boolean } | null;
  /** The reader's message times. Null: they could not be read. */
  times: Times | null;
}

export interface SendRow {
  id: string;
  name: string;
  /** What is coming, in a word or a time. Left out where it is not known. */
  value?: string;
  second?: string;
  href: string;
}

export interface Sends {
  /** Where a message can go: every place that is connected and on. */
  places: string[];
  /** Sent as it happens. */
  alerts: SendRow[];
  /** Sent on a schedule. Empty for a briefs only account, whose three briefs have fixed times of their own. */
  scheduled: SendRow[];
  /** The account gets the three briefs in place of stock alerts. */
  briefs: boolean;
  /** Where it goes, and when it waits. */
  reach: SendRow[];
}

const NOTIFICATIONS = '/account/notifications';
const TIMES = '/account/schedule';
/** The setting is on and nothing goes: a mute, a snooze, or nowhere to send. Never the reader's own Off. */
const NOT_SENDING = 'Not sending';
const NOWHERE = 'No place is connected';

/** The days a slot runs, Monday first: "Every day", "Tue to Sat", or the days named. */
export function daysWords(days: readonly number[]): string {
  const on = WEEK.map((day) => days.includes(day.id));
  const count = on.filter(Boolean).length;
  if (count === 0) return 'No days';
  if (count === 7) return 'Every day';
  const first = on.indexOf(true);
  const last = on.lastIndexOf(true);
  // One unbroken run of three days or more reads as a span.
  if (count >= 3 && last - first + 1 === count) return `${WEEK[first]!.short} to ${WEEK[last]!.short}`;
  return WEEK.filter((_, place) => on[place]).map((day) => day.short).join(', ');
}

export function placesOf(prefs: NotificationPreferences): string[] {
  return [
    prefs.telegramEnabled ? 'Telegram' : null,
    prefs.pushEnabled ? 'Phone notification' : null,
    prefs.whatsappEnabled ? 'WhatsApp' : null,
    prefs.slackEnabled ? 'Slack' : null,
  ].filter((place): place is string => place !== null);
}

/**
 * Where it goes. One place stands at the right, as the other rows' one word does. Two or more go under the name, where
 * a line wraps: at the right a row's value keeps its width, and four places are wider than a phone's row.
 */
function sentTo(places: string[]): Pick<SendRow, 'value' | 'second'> {
  if (places.length === 0) return { value: 'Nowhere yet' };
  return places.length === 1 ? { value: places[0] } : { second: places.join(', ') };
}

export function sendsOf({ prefs, briefingsOnly, snoozedUntil, marketReads, times }: SendsFacts): Sends {
  const places = placesOf(prefs);
  const nowhere = places.length === 0;
  const choice = accountAlertsChoice(prefs, snoozedUntil);
  const muted = choice === 'muted';
  const snoozed = snoozedUntil !== null;
  const snoozeWords = snoozed ? `Snoozed until ${snoozeEndLabel(snoozedUntil)}` : null;
  // The same facts Notifications gives the shared word.
  const status = alertStatus({
    briefsOnly: briefingsOnly,
    muted,
    snoozed,
    stockAlertsOff: prefs.instantAlerts === false,
    modeChosen: choice !== null,
    quietHoursEnabled: prefs.quietHoursEnabled,
    quietStart: prefs.quietStart,
    quietEnd: prefs.quietEnd,
  });
  /** Why nothing the router sends can go, or null. In the senders' order: a mute, a snooze, then nowhere to send. */
  const stopped = muted ? 'Alerts are muted' : snoozeWords ?? (nowhere ? NOWHERE : null);

  const level = ((): Pick<SendRow, 'value' | 'second'> => {
    // The stored row's own fields, so the senders' order in `levelHold` decides.
    const hold = levelHold(
      { frequency: briefingsOnly ? BRIEFINGS_ONLY : null, alerts_enabled: prefs.instantAlerts, alert_mode: prefs.alertMode, mute_all: prefs.muteAll, muted_until: snoozedUntil, level_alerts: prefs.levelAlerts },
      DEFAULT_NOTIFICATION_PREFERENCES,
    );
    if (hold === 'off') return { value: 'Off' };
    if (hold) return { value: NOT_SENDING, second: LEVEL_HELD[hold] };
    return nowhere ? { value: NOT_SENDING, second: LEVEL_HELD.nowhere } : { value: 'On' };
  })();

  const stock = (): Pick<SendRow, 'value' | 'second'> => {
    if (muted) return { value: 'Off', second: briefingsOnly ? 'Muted, and your briefs are stopped too' : 'Muted until you turn them on' };
    if (snoozeWords) return { value: 'Off', second: briefingsOnly ? `${snoozeWords}, with no briefs until then` : snoozeWords };
    if (briefingsOnly) return { value: 'Off', second: prefs.telegramEnabled ? 'You get up to three briefs a day instead' : 'Your briefs start once Telegram is connected' };
    if (prefs.instantAlerts === false) return { value: 'Off', second: 'Instant alerts are off in More alerts' };
    // Said only while the row under this one is On: with level alerts off, or nowhere to send, they do not arrive.
    if (status.word === 'Not set') return { value: 'Not set', ...(level.value === 'On' ? { second: 'Levels you set still arrive' } : {}) };
    if (nowhere) return { value: NOT_SENDING, second: NOWHERE };
    if (prefs.alertMode === 'quiet') return { value: 'On', second: ONLY_IMPORTANT.label };
    const about = [
      prefs.portfolioMovementAlerts ? 'My holdings' : null,
      prefs.watchlistMovementAlerts && WATCHLIST_ALERTS_SENT ? 'My watchlist' : null,
      prefs.paperTradeAlerts ? 'Practice trades' : null,
    ].filter(Boolean);
    return { value: 'On', second: about.length ? about.join(', ') : undefined };
  };

  const read = (slot: Slot): Pick<SendRow, 'value' | 'second'> => {
    if (!times) return { second: 'Could not be read just now' };
    const time = times[slot];
    const days = slot === 'morning' ? times.morningDays : times.days;
    if (!time || days.length === 0) return { value: 'Off', second: 'No time picked' };
    const set = `${shortClock(time)}, ${daysWords(days)}`;
    if (marketReads === null) return { value: 'Not sending yet', second: `Set for ${set}` };
    if (!marketReads.on) return { value: 'Off', second: `Set for ${set}` };
    if (muted) return { value: NOT_SENDING, second: 'Alerts are muted' };
    if (snoozeWords) return { value: NOT_SENDING, second: snoozeWords };
    if (!prefs.telegramEnabled) return { value: NOT_SENDING, second: 'Reads go to Telegram, which is not connected' };
    return { value: shortClock(time), second: slotNote({ ...times, quietHoursEnabled: prefs.quietHoursEnabled, quietStart: prefs.quietStart, quietEnd: prefs.quietEnd }, slot) ?? daysWords(days) };
  };

  /** A scheduled summary the router sends: on its own switch, and stopped by whatever stops the router. */
  const summary = (on: boolean, also: string): Pick<SendRow, 'value' | 'second'> => {
    if (!on) return { value: 'Off', second: also };
    return stopped ? { value: NOT_SENDING, second: stopped } : { value: 'On', second: also };
  };

  const sending = stopped || status.word === 'Not set' ? null : briefingsOnly ? 'briefs' : status.on ? 'alerts' : null;
  return {
    places,
    briefs: briefingsOnly,
    alerts: [
      { id: 'stock', name: 'Stock alerts', ...stock(), href: NOTIFICATIONS },
      { id: 'level', name: 'Price levels you set', ...level, href: NOTIFICATIONS },
    ],
    scheduled: briefingsOnly ? [] : [
      { id: 'morning', name: 'Morning read', ...read('morning'), href: TIMES },
      { id: 'evening', name: 'Evening read', ...read('evening'), href: TIMES },
      { id: 'daily', name: 'Daily digest', ...summary(prefs.dailyDigest, 'With the evening AI briefing'), href: NOTIFICATIONS },
      { id: 'weekly', name: 'Weekly report', ...summary(prefs.weeklyDigest, 'With the monthly, quarterly and yearly reviews'), href: NOTIFICATIONS },
    ],
    reach: [
      { id: 'places', name: 'Sent to', ...sentTo(places), href: NOTIFICATIONS },
      { id: 'quiet', name: 'Quiet hours', ...quietWords(prefs, sending), href: TIMES },
    ],
  };
}
