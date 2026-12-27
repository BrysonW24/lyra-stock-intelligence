import { onlyImportant } from '@/lib/alerts-control';
import { snoozeEndLabel, type AlertPrefs } from '@/lib/alert-prefs';
import { alertStatus } from '@/lib/alert-status';

/** How far the account's own alert settings have been read. Until they are, this device's copy may be another account's. */
export type AlertsRead = 'checking' | 'signed-out' | 'failed' | 'ok';

/** The one button under the words, where there is something to do about them. */
export type AlertsDoes = 'sign-in' | 'retry' | 'unmute' | 'turn-on' | 'turn-back-on' | 'settings';

/** What the top of the bell says (top-bar-v3.html): what reaches the reader, in one word and at most two lines. */
export interface AlertsHead {
  word: string;
  lines: string[];
  does?: AlertsDoes;
  /** Nothing about a stock is sent just now by the reader's own choice, so the bell is crossed out. */
  crossed?: boolean;
}

/** "8:40 pm" for a mute that ends today, with its day for a later one. */
export function mutedUntilWords(until: number, now: number): string {
  const end = new Date(until);
  return end.toDateString() === new Date(now).toDateString()
    ? end.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
    : snoozeEndLabel(until);
}

/**
 * The order is the senders' own (src/lib/alert-status.ts), so the bell never says less or more is sent than is. It
 * tells a mute from alerts switched off, which the shared word calls "Alerts off" alike, because each is undone in its own place.
 */
export function alertsHead({ solo, read, prefs, now }: { solo: boolean; read: AlertsRead; prefs: AlertPrefs; now: number }): AlertsHead {
  if (solo) return { word: 'Solo sends no alerts', lines: ['Everything is saved on this device.'] };
  if (read === 'signed-out') return { word: 'Sign in to set up alerts', lines: [], does: 'sign-in' };
  if (read === 'checking') return { word: 'Alerts', lines: ['Checking your alert settings.'] };
  if (read === 'failed') return { word: 'Alerts', lines: ['Could not read your alert settings.'], does: 'retry' };

  if (prefs.mode === 'muted') return { word: 'Muted', lines: ['Your alerts and briefs are stopped.'], does: 'turn-back-on', crossed: true };
  if (prefs.mutedUntil !== null && prefs.mutedUntil > now) {
    return { word: `Muted until ${mutedUntilWords(prefs.mutedUntil, now)}`, lines: ['Briefs are not sent until then either.'], does: 'unmute', crossed: true };
  }
  const { word } = alertStatus({
    briefsOnly: prefs.briefsOnly === true,
    muted: false,
    stockAlertsOff: prefs.stockAlertsOff === true,
    modeChosen: prefs.modeChosen,
    quietHoursEnabled: prefs.quietHoursEnabled,
    quietStart: prefs.quietStart,
    quietEnd: prefs.quietEnd,
  });
  if (word === 'Briefs only') return { word, lines: ['Your scheduled briefs arrive.', 'No alerts about a single stock.'] };
  if (word === 'Alerts off') return { word, lines: ['Alerts about a single stock are switched off for your account.'], does: 'settings', crossed: true };
  if (word === 'Not set') {
    return { word, lines: ['Alerts about a single stock are off.', ...(prefs.levelAlertsOff ? [] : ['Levels you set yourself still arrive.'])], does: 'turn-on' };
  }
  return {
    word,
    lines: [
      ...(onlyImportant(prefs) ? ['Only the important ones.'] : []),
      ...(prefs.quietHoursEnabled ? [`Quiet from ${prefs.quietStart} to ${prefs.quietEnd}.`] : []),
    ],
  };
}
