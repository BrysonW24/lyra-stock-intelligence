// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { saveAlertPrefs, snoozeEndLabel } from '@/lib/alert-prefs';
import { alertStatus } from '@/lib/alert-status';
import { AlertModeChoice, ImportantAlerts, quietWords } from '../AlertModeChoice';

const hoisted = vi.hoisted(() => ({ account: true }));
vi.mock('@/lib/supabase/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase/client')>()),
  isSupabaseConfigured: () => hoisted.account,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const alerts = () => screen.getByRole('switch', { name: 'Alerts' });
const isOn = () => alerts().getAttribute('aria-checked') === 'true';
/** The words the switch is read out with, under its name. */
const says = () => document.getElementById(alerts().getAttribute('aria-describedby') ?? '')?.textContent ?? null;
/** Grey is on with nothing sent just now; blue is on and sending. */
const isGrey = () => Boolean(alerts().querySelector('[class*="bg-ink-3"]'));

const important = () => screen.getByRole('switch', { name: 'Only the important ones' });

describe('the Alerts control on the Notifications page', () => {
  it('is off when nothing was chosen, says what still arrives, and turns on with one tap', () => {
    const onChoose = vi.fn();
    render(<AlertModeChoice choice={null} busy={false} onChoose={onChoose} />);
    expect(isOn()).toBe(false);
    expect(says()).toBe('Levels you set still arrive');
    // One switch, and no pair of buttons.
    expect(screen.queryAllByRole('button')).toEqual([]);
    fireEvent.click(alerts());
    expect(onChoose).toHaveBeenCalledWith('on');
  });

  it('is on for On and for Quiet hours, and off says that alerts are muted', () => {
    const onChoose = vi.fn();
    for (const choice of ['on', 'quiet-hours'] as const) {
      cleanup();
      render(<AlertModeChoice choice={choice} busy={false} onChoose={onChoose} />);
      expect(isOn()).toBe(true);
      expect(isGrey()).toBe(false);
      expect(says()).toBeNull();
    }
    fireEvent.click(alerts());
    expect(onChoose).toHaveBeenLastCalledWith('muted');
    cleanup();
    render(<AlertModeChoice choice="muted" busy={false} onChoose={onChoose} />);
    expect(isOn()).toBe(false);
    expect(says()).toBe('Muted until you turn them on');
    fireEvent.click(alerts());
    expect(onChoose).toHaveBeenLastCalledWith('on');
  });

  it('is grey, and says why, when alerts are on but nothing is sent just now', () => {
    const facts = { briefsOnly: false, muted: false, stockAlertsOff: false, modeChosen: true, quietHoursEnabled: false, quietStart: '22:00', quietEnd: '07:00' };
    const show = (props: Partial<Parameters<typeof AlertModeChoice>[0]>) => {
      cleanup();
      render(<AlertModeChoice choice="on" busy={false} onChoose={() => {}} {...props} />);
      return [isOn(), isGrey(), says()];
    };
    const until = new Date(Date.now() + 3_600_000).toISOString();
    expect(show({ status: alertStatus(facts) })).toEqual([true, false, null]);
    expect(show({ choice: null, status: alertStatus({ ...facts, modeChosen: false }) })).toEqual([false, false, 'Levels you set still arrive']);
    expect(show({ status: alertStatus({ ...facts, stockAlertsOff: true }) })).toEqual([true, true, 'Stock alerts are off in More alerts']);
    expect(show({ snoozedUntil: until })).toEqual([true, true, `Snoozed until ${snoozeEndLabel(until)}`]);
    // Briefs come whether or not the account ever chose, so the switch is on and blue.
    expect(show({ status: alertStatus({ ...facts, briefsOnly: true }) })).toEqual([true, false, 'Three briefs a day, no stock alerts']);
    expect(show({ choice: null, status: alertStatus({ ...facts, briefsOnly: true, modeChosen: false }) })).toEqual([true, false, 'Three briefs a day, no stock alerts']);
  });

  it('says quiet hours once, as a row that opens Message times', () => {
    const quiet = { quietHoursEnabled: true, quietStart: '22:00', quietEnd: '07:00' };
    const { container } = render(<AlertModeChoice choice="quiet-hours" busy={false} onChoose={() => {}} quiet={quiet} />);
    const row = screen.getByRole('link', { name: /^Quiet hours/ });
    expect(row.getAttribute('href')).toBe('/account/schedule');
    expect(row.textContent).toBe('Quiet hoursAlerts wait until morning10pm to 7am');
    expect(container.textContent!.match(/quiet/gi)).toHaveLength(1);
    cleanup();
    // Muted: nothing arrives at any hour, so the row promises no alert in the morning.
    render(<AlertModeChoice choice="muted" busy={false} onChoose={() => {}} quiet={quiet} />);
    expect(screen.getByRole('link').textContent).toBe('Quiet hours10pm to 7am');
  });

  it.each([
    ['22:00', '07:00', true, 'alerts', '10pm to 7am', 'Alerts wait until morning'],
    ['22:30', '06:15', true, 'alerts', '10:30pm to 6:15am', 'Alerts wait until morning'],
    ['12:00', '15:00', true, 'alerts', '12pm to 3pm', 'Alerts wait until 3pm'],
    ['22:00', '00:00', true, 'alerts', '10pm to 12am', 'Alerts wait until 12am'],
    ['22:00', '07:00', true, 'briefs', '10pm to 7am', 'Briefs are skipped in these hours'],
    ['22:00', '07:00', true, null, '10pm to 7am', undefined],
    ['22:00', '07:00', false, 'alerts', 'Off', undefined],
    // The same time twice holds nothing back.
    ['22:00', '22:00', true, 'alerts', 'Off', undefined],
    ['22:00', '07:00', false, null, 'Off', undefined],
  ] as const)('from %s to %s, on %s, sending %s: "%s", "%s"', (quietStart, quietEnd, quietHoursEnabled, sending, value, second) => {
    expect(quietWords({ quietHoursEnabled, quietStart, quietEnd }, sending)).toEqual({ value, second });
  });

  it('shows the only-the-important-ones switch, which waits while alerts are muted', () => {
    const onImportant = vi.fn();
    render(<ul><ImportantAlerts muted={false} important busy={false} onImportant={onImportant} /></ul>);
    expect(important().getAttribute('aria-checked')).toBe('true');
    fireEvent.click(important());
    expect(onImportant).toHaveBeenCalledWith(false);
    cleanup();
    render(<ul><ImportantAlerts muted important={false} busy={false} onImportant={onImportant} /></ul>);
    expect(important().hasAttribute('disabled')).toBe(true);
  });

  it('does not send a mode when a snooze is saved, and does when one is picked', () => {
    const bodies: Array<{ preferences: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      return new Response('{"ok":true}');
    });
    saveAlertPrefs({ mutedUntil: Date.parse('2026-12-08T00:00:00Z') });
    saveAlertPrefs({ mode: 'live' });
    expect(bodies[0].preferences).not.toHaveProperty('alertMode');
    expect(bodies[1].preferences).toMatchObject({ alertMode: 'live' });
  });
});
