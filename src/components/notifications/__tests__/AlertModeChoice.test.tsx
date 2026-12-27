// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { saveAlertPrefs } from '@/lib/alert-prefs';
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

// The two choices; the switch is a switch, not a button.
const pressed = () => screen.getAllByRole('button').map((button) => button.getAttribute('aria-pressed'));
const important = () => screen.getByRole('switch', { name: 'Only the important ones' });

describe('the Alerts control on the Notifications page', () => {
  it('says single-stock alerts are off and marks nothing when nothing was chosen', () => {
    const onChoose = vi.fn();
    render(<AlertModeChoice choice={null} busy={false} onChoose={onChoose} />);
    expect(screen.getByText(/off until you choose On\./)).toBeTruthy();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['On', 'Muted']);
    expect(pressed()).toEqual(['false', 'false']);
    fireEvent.click(screen.getByRole('button', { name: 'On' }));
    expect(onChoose).toHaveBeenCalledWith('on');
  });

  it('marks the choice, and says when alerts are muted', () => {
    render(<AlertModeChoice choice="quiet-hours" busy={false} onChoose={() => {}} />);
    // Quiet hours, chosen in the account menu: alerts are on, so On is the one pressed.
    expect(pressed()).toEqual(['true', 'false']);
    expect(screen.queryByText(/Your alerts are muted/)).toBeNull();
    cleanup();
    render(<AlertModeChoice choice="muted" busy={false} onChoose={() => {}} />);
    expect(pressed()).toEqual(['false', 'true']);
    expect(screen.getByText('Your alerts are muted.')).toBeTruthy();
  });

  it('says quiet hours once, as a line that opens Message times', () => {
    const quiet = { quietHoursEnabled: true, quietStart: '22:00', quietEnd: '07:00' };
    const { container } = render(<AlertModeChoice choice="quiet-hours" busy={false} onChoose={() => {}} quiet={quiet} />);
    const row = screen.getByRole('link', { name: /Quiet from 10pm to 7am/ });
    expect(row.getAttribute('href')).toBe('/account/schedule');
    expect(row.textContent).toBe('Quiet from 10pm to 7amAlerts wait until morning');
    expect(container.textContent!.match(/quiet/gi)).toHaveLength(1);
    cleanup();
    // Muted: nothing arrives at any hour, so the line promises no alert in the morning.
    render(<AlertModeChoice choice="muted" busy={false} onChoose={() => {}} quiet={quiet} />);
    expect(screen.getByRole('link').textContent).toBe('Quiet from 10pm to 7am');
  });

  it.each([
    ['22:00', '07:00', true, 'alerts', 'Quiet from 10pm to 7am', 'Alerts wait until morning'],
    ['22:30', '06:15', true, 'alerts', 'Quiet from 10:30pm to 6:15am', 'Alerts wait until morning'],
    ['12:00', '15:00', true, 'alerts', 'Quiet from 12pm to 3pm', 'Alerts wait until 3pm'],
    ['22:00', '00:00', true, 'alerts', 'Quiet from 10pm to 12am', 'Alerts wait until 12am'],
    ['22:00', '07:00', true, 'briefs', 'Quiet from 10pm to 7am', 'Briefs are skipped in these hours'],
    ['22:00', '07:00', true, null, 'Quiet from 10pm to 7am', undefined],
    ['22:00', '07:00', false, 'alerts', 'Quiet hours are off', 'Alerts can come at any time'],
    // The same time twice holds nothing back.
    ['22:00', '22:00', true, 'alerts', 'Quiet hours are off', 'Alerts can come at any time'],
    ['22:00', '07:00', false, null, 'Quiet hours are off', undefined],
  ] as const)('from %s to %s, on %s, sending %s: "%s", "%s"', (quietStart, quietEnd, quietHoursEnabled, sending, name, second) => {
    expect(quietWords({ quietHoursEnabled, quietStart, quietEnd }, sending)).toEqual({ name, second });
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
