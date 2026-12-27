import { describe, expect, it } from 'vitest';
import { ALERT_DEFAULTS, type AlertPrefs } from '@/lib/alert-prefs';
import { alertsHead, mutedUntilWords } from '@/lib/alerts-head';

// Built and read on the device's own clock, so the zone cancels out.
const now = new Date(2026, 11, 24, 18, 0).getTime();
const at = (hour: number, minute: number, day = 24) => new Date(2026, 11, day, hour, minute).getTime();
const head = (patch: Partial<AlertPrefs> = {}, extra: Partial<Parameters<typeof alertsHead>[0]> = {}) =>
  alertsHead({ solo: false, read: 'ok', now, prefs: { ...ALERT_DEFAULTS, quietHoursEnabled: false, ...patch }, ...extra });

describe('what the top of the bell says', () => {
  it.each<[string, Partial<AlertPrefs>, ReturnType<typeof alertsHead>]>([
    ['on', {}, { word: 'Alerts on', lines: [] }],
    ['on with quiet hours', { quietHoursEnabled: true, quietStart: '23:00', quietEnd: '06:00' }, { word: 'Alerts on', lines: ['Quiet from 23:00 to 06:00.'] }],
    ['only the important ones', { mode: 'quiet' }, { word: 'Alerts on', lines: ['Only the important ones.'] }],
    ['briefs only', { briefsOnly: true }, { word: 'Briefs only', lines: ['Your scheduled briefs arrive.', 'No alerts about a single stock.'] }],
    ['muted', { mode: 'muted' }, { word: 'Muted', lines: ['Your alerts and briefs are stopped.'], does: 'turn-back-on', crossed: true }],
    ['never chosen', { modeChosen: false }, { word: 'Not set', lines: ['Alerts about a single stock are off.', 'Levels you set yourself still arrive.'], does: 'turn-on' }],
    ['never chosen, with their own levels off', { modeChosen: false, levelAlertsOff: true }, { word: 'Not set', lines: ['Alerts about a single stock are off.'], does: 'turn-on' }],
    ['switched off', { stockAlertsOff: true }, { word: 'Alerts off', lines: ['Alerts about a single stock are switched off for your account.'], does: 'settings', crossed: true }],
  ])('%s', (_name, patch, words) => expect(head(patch)).toEqual(words));

  it('a timed mute says when it ends, stops briefs as well, and is over once its time has passed', () => {
    expect(head({ mutedUntil: at(20, 40), briefsOnly: true })).toEqual({
      word: `Muted until ${mutedUntilWords(at(20, 40), now)}`,
      lines: ['Briefs are not sent until then either.'],
      does: 'unmute',
      crossed: true,
    });
    expect(head({ mutedUntil: at(17, 59) }).word).toBe('Alerts on');
  });

  it('a mute with no end comes before a timed one, and before anything the account has switched off', () => {
    expect(head({ mode: 'muted', mutedUntil: at(20, 40) }).word).toBe('Muted');
    expect(head({ mode: 'muted', briefsOnly: true, stockAlertsOff: true }).word).toBe('Muted');
    expect(head({ briefsOnly: true, stockAlertsOff: true }).word).toBe('Briefs only');
  });

  it('names no mode until the account has answered, whatever this device last saved', () => {
    const saved = { mode: 'muted' as const, mutedUntil: at(20, 40) };
    expect(head(saved, { read: 'checking' })).toEqual({ word: 'Alerts', lines: ['Checking your alert settings.'] });
    expect(head(saved, { read: 'failed' })).toEqual({ word: 'Alerts', lines: ['Could not read your alert settings.'], does: 'retry' });
    expect(head(saved, { read: 'signed-out' })).toEqual({ word: 'Sign in to set up alerts', lines: [], does: 'sign-in' });
    expect(head(saved, { solo: true }).word).toBe('Solo sends no alerts');
  });

  it('a mute that ends another day names the day', () => {
    expect(mutedUntilWords(at(20, 40), now)).toMatch(/^8:40\s?pm$/i);
    expect(mutedUntilWords(at(1, 0, 25), now)).toMatch(/25|Fri/);
  });
});
