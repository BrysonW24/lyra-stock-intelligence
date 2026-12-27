// @vitest-environment jsdom
/**
 * Message times v3 (account-schedule-v3.html): the day as one strip, with a mark at each read and the quiet hours in
 * grey, drawn from the fields under it; "Off" with no days on it; grey outlines while it loads; and what a failed save
 * says.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayMarks, quietParts } from '@/components/account/DayStrip';
import { SchedulePicker } from '@/components/account/SchedulePicker';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

beforeEach(() => {
  installMemoryStorage();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const week = [1, 2, 3, 4, 5];
const reads = (morning: string | null, evening: string | null, morningDays = week, days = week) => dayMarks({ morning, evening, morningDays, days });
const quiet = (quietStart: string, quietEnd: string, quietHoursEnabled = true) => quietParts({ quietHoursEnabled, quietStart, quietEnd });
const strip = () => document.querySelector<HTMLElement>('[data-day-strip]')!;
const said = () => within(strip()).getByRole('img').getAttribute('aria-label');
const placeOf = (selector: string) => Number.parseFloat(strip().querySelector<HTMLElement>(selector)!.style.left);
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('where things are on the day', () => {
  it('puts each read at its own time, in the order they come', () => {
    expect(reads('06:00', '18:00')).toEqual([
      { slot: 'morning', time: '06:00', at: 25, words: 25 },
      { slot: 'evening', time: '18:00', at: 75, words: 75 },
    ]);
    expect(reads('12:00', '09:00').map((mark) => mark.slot)).toEqual(['evening', 'morning']);
  });

  it('leaves out a read that is off or has no days', () => {
    expect(reads(null, '18:00').map((mark) => mark.slot)).toEqual(['evening']);
    expect(reads('06:00', '18:00', [], week).map((mark) => mark.slot)).toEqual(['evening']);
    expect(reads(null, null)).toEqual([]);
  });

  it('keeps the words on the card and clear of each other, with the marks still at the true times', () => {
    // Midnight and half past eleven at night would run off the two ends.
    expect(reads('00:00', '23:30').map(({ at, words }) => [Math.round(at), words])).toEqual([[0, 10], [98, 90]]);
    // Two reads half an hour apart, and two at the same time.
    const [early, late] = reads('12:00', '12:30');
    expect([early!.at, Math.round(late!.at)]).toEqual([50, 52]);
    expect(late!.words - early!.words).toBeCloseTo(20);
    const [one, two] = reads('00:00', '00:00');
    expect([one!.words, two!.words]).toEqual([10, 30]);
  });

  it('draws quiet hours that run past midnight at both ends of the day, and none when they are off or empty', () => {
    expect(quiet('18:00', '06:00')).toEqual([{ from: 0, to: 25 }, { from: 75, to: 100 }]);
    expect(quiet('12:00', '18:00')).toEqual([{ from: 50, to: 75 }]);
    // Until midnight is one part: the one before it would be empty.
    expect(quiet('18:00', '00:00')).toEqual([{ from: 75, to: 100 }]);
    expect(quiet('22:00', '22:00')).toEqual([]);
    expect(quiet('22:00', '07:00', false)).toEqual([]);
  });
});

describe('the strip on the page', () => {
  it('comes first, says the day in words, and moves with the fields', async () => {
    render(<SchedulePicker />);
    await screen.findByLabelText('Morning');
    const heading = screen.getByRole('heading', { level: 2, name: 'Your day' });
    expect(heading.compareDocumentPosition(screen.getByRole('heading', { name: 'Morning' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(said()).toBe('Reads: morning at 9:00am, evening at 9:00pm. Quiet from 10:00pm to 7:00am.');
    expect(strip().querySelector('[data-day-time="morning"]')!.textContent).toBe('9:00am');

    pick('Morning', '06:00');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '18:00' } });
    expect(placeOf('[data-day-mark="morning"]')).toBe(25);
    expect(said()).toBe('Reads: morning at 6:00am, evening at 9:00pm. Quiet from 6:00pm to 7:00am.');
    expect(strip().querySelectorAll('[data-day-quiet]')).toHaveLength(2);

    fireEvent.click(screen.getByRole('switch', { name: 'Quiet hours' }));
    expect(strip().querySelectorAll('[data-day-quiet]')).toHaveLength(0);
    expect(strip().querySelector('[data-day-key]')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Quiet hours' }).closest('li')!.textContent).toContain('Quiet hoursOff');
  });

  it('says no reads are chosen when both are off, and keeps the days for when a time comes back', async () => {
    render(<SchedulePicker />);
    await screen.findByLabelText('Morning');
    const tuesday = () => screen.getAllByRole('button', { name: 'Tuesday' })[0]!;
    expect(tuesday().getAttribute('aria-pressed')).toBe('true');
    pick('Morning', '');
    expect(tuesday().getAttribute('aria-pressed')).toBe('false');
    expect(tuesday().matches(':disabled')).toBe(true);
    // Off is said by the menu, so no line says that no days are picked.
    expect(screen.queryByText(/No days picked/)).toBeNull();
    pick('Evening', '');
    expect(within(strip()).getByText('No reads chosen')).toBeTruthy();
    expect(said()).toContain('No reads chosen.');
    expect(strip().querySelector('[data-day-mark]')).toBeNull();
    pick('Morning', '08:00');
    expect(tuesday().getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the other states', () => {
  const account = (answer: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => answer(url, init));
  };
  const settings = (url: string) => Response.json(url === '/api/preferences' ? { ok: true, stored: false } : {
    ok: true, briefingsOnly: false,
    preferences: { quietHoursEnabled: true, quietStart: '22:00', quietEnd: '07:00', timezone: 'Australia/Sydney' },
  });

  it('keeps grey outlines in the final shape until the times are read', async () => {
    let land: (value: Response) => void = () => {};
    account((url) => (url === '/api/preferences' ? new Promise<Response>((resolve) => { land = resolve; }) : settings(url)));
    render(<SchedulePicker />);
    expect(document.querySelector('[data-schedule-outline]')!.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('Loading your schedule...').className).toContain('sr-only');
    land(Response.json({ ok: true, stored: false }));
    await screen.findByLabelText('Morning');
    expect(document.querySelector('[data-schedule-outline]')).toBeNull();
  });

  it('says the choices are on this device when the account did not take them, and only when this device did', async () => {
    account((url, init) => (init?.method ? Response.json({ ok: false }, { status: 500 }) : settings(url)));
    render(<SchedulePicker />);
    await screen.findByLabelText('Morning');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Not saved to your account');
    expect(alert.textContent).toContain('Your choices are kept on this device.');

    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('This browser would not keep your choices either.')).toBeTruthy();
    expect(screen.queryByText(/kept on this device/)).toBeNull();
  });
});
