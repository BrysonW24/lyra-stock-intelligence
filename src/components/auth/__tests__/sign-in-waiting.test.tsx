// @vitest-environment jsdom
/**
 * Sign in, from the press until the next page shows (sign-in-waiting-v3.html). The founder pressed Sign in on a phone
 * and saw nothing move for ten seconds (27 Dec 2026): the form came back while Home was still loading, and Home was
 * asked for twice. The waiting screen now covers the form, which stays under it with everything typed.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signInWithPassword = vi.hoisted(() => vi.fn());
const opened = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseBrowserClient: () => ({ auth: { signInWithPassword } }),
}));
vi.mock('@/lib/auth/sign-in-return', async (original) => ({ ...(await original<typeof import('@/lib/auth/sign-in-return')>()), openSignedIn: opened }));

import { AuthForm } from '@/components/auth/AuthForm';
import { SHORTEST_WAIT_MS } from '@/components/auth/SignInWaiting';
import { LOADING_PATIENCE_MS } from '@/components/LoadingWatchdog';

type Answer = { error: { name?: string; message: string; status?: number } | null };
const YES: Answer = { error: null };
const NO: Answer = { error: { name: 'AuthApiError', message: 'Invalid login credentials', status: 400 } };
/** Each try's answer, given when the test says so. */
let tries: { answer: (value: Answer) => Promise<void>; lose: () => Promise<void> }[];

beforeEach(() => {
  // Only what the screen itself uses: React schedules its own work with the rest.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  window.sessionStorage.clear();
  opened.mockReset();
  tries = [];
  signInWithPassword.mockReset().mockImplementation(
    () => new Promise<Answer>((resolve, reject) => {
      tries.push({ answer: (value) => act(async () => resolve(value)), lose: () => act(async () => reject(new TypeError('Load failed'))) });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const box = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const waitingScreen = () => screen.queryByTestId('sign-in-waiting');
/** Up, and not on its way out. */
const up = () => waitingScreen()?.getAttribute('aria-hidden') === null;
/** Whether the form can be reached: under the waiting screen it cannot. */
const reachable = () => document.querySelector('form')!.closest('[inert]') === null;
const typed = () => [box('Email').value, box(/PIN/).value];
const says = () => screen.getByRole('status').textContent;
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const press = () => {
  render(<AuthForm mode="login" />);
  fireEvent.change(box('Email'), { target: { value: 'ana@example.com' } });
  fireEvent.change(box(/PIN/), { target: { value: '123456' } });
  fireEvent.submit(document.querySelector('form')!);
};

describe('the waiting screen', () => {
  it('shows at once, over the form, and stays until the next page has taken over', async () => {
    render(<AuthForm mode="login" />);
    expect(waitingScreen()).toBeNull();
    expect(reachable()).toBe(true);
    cleanup();

    press();
    expect(says()).toBe('Signing you in');
    // The form is not taken away: it is under the screen with everything typed, and cannot be reached.
    expect(reachable()).toBe(false);
    expect(typed()).toEqual(['ana@example.com', '123456']);

    // A right PIN opens the next page at once: nothing waits for the picture.
    await tries[0]!.answer(YES);
    expect(opened.mock.calls).toEqual([['/']]);
    // The next page is still on its way: nothing offers Sign in again.
    await wait(LOADING_PATIENCE_MS - 1);
    expect(says()).toBe('Opening LyraYou are signed in');
    expect(up()).toBe(true);
    expect(reachable()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('is read aloud as a status, and the moving picture is not', () => {
    press();
    const shown = waitingScreen()!;
    expect(shown.querySelectorAll('[role="status"]')).toHaveLength(1);
    // Every drawing is skipped: the line is not a price, and says nothing.
    for (const drawing of shown.querySelectorAll('svg')) expect(drawing.closest('[aria-hidden="true"]'), drawing.outerHTML.slice(0, 60)).not.toBeNull();
    expect(shown.textContent).toBe('Signing you in');
  });

  it('starts its mark where the mark sat beside the back arrow', () => {
    // The test page lays nothing out, so the place is given: a 32px mark, 20 from the left and 67 from the top.
    const place = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 67, width: 32, height: 32, right: 52, bottom: 99, x: 20, y: 67, toJSON: () => ({}) });
    press();
    place.mockRestore();
    const mark = screen.getByTestId('sign-in-waiting-mark');
    expect([mark.style.getPropertyValue('--dx'), mark.style.getPropertyValue('--dy')]).toEqual(['36px', '83px']);
  });

  it('gives way to the form when the PIN is refused, with the email and PIN kept and the PIN box ready', async () => {
    press();
    // A quick no: the screen stays for the time its mark takes to draw, so it does not flash.
    await tries[0]!.answer(NO);
    await wait(SHORTEST_WAIT_MS - 1);
    expect(up()).toBe(true);
    expect(screen.queryByText('That email and PIN do not match.')).toBeNull();
    await wait(1);
    expect(up()).toBe(false);
    expect(reachable()).toBe(true);
    expect(typed()).toEqual(['ana@example.com', '123456']);
    expect(screen.getByText('That email and PIN do not match.')).toBeTruthy();
    expect(document.activeElement).toBe(box(/PIN/));
    expect(opened).not.toHaveBeenCalled();
    // It fades for a fifth of a second, out of the way of a tap, and is then gone.
    expect(waitingScreen()).not.toBeNull();
    await wait(200);
    expect(waitingScreen()).toBeNull();
    // The next try waits again.
    fireEvent.submit(document.querySelector('form')!);
    expect(says()).toBe('Signing you in');
    expect(up()).toBe(true);
    expect(signInWithPassword).toHaveBeenCalledTimes(2);
  });

  it('gives way at once when the no took longer than the mark takes to draw', async () => {
    press();
    await wait(SHORTEST_WAIT_MS);
    await tries[0]!.answer(NO);
    expect(up()).toBe(false);
    expect(screen.getByText('That email and PIN do not match.')).toBeTruthy();
  });

  it('sends one request for two presses', async () => {
    render(<AuthForm mode="login" />);
    fireEvent.change(box('Email'), { target: { value: 'ana@example.com' } });
    fireEvent.change(box(/PIN/), { target: { value: '123456' } });
    const form = document.querySelector('form')!;
    // Both land before the waiting screen is drawn.
    act(() => {
      for (let i = 0; i < 2; i += 1) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(signInWithPassword).toHaveBeenCalledTimes(1);
    await tries[0]!.answer(YES);
    expect(opened).toHaveBeenCalledTimes(1);
  });
});

describe('a slow answer', () => {
  it('says so in a plain line, and Try again sends the same email and PIN', async () => {
    press();
    await wait(LOADING_PATIENCE_MS - 1);
    expect(says()).toBe('Signing you in');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await wait(1);
    // The PIN has had no answer, so the line does not say it was checked.
    expect(says()).toBe('Signing you inTaking longer than usual.No answer on your PIN yet.');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(signInWithPassword.mock.calls).toEqual([[{ email: 'ana@example.com', password: '123456' }], [{ email: 'ana@example.com', password: '123456' }]]);
    // The new try gets the same wait before it is called slow.
    expect(says()).toBe('Signing you in');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await wait(LOADING_PATIENCE_MS - 1);
    expect(says()).toBe('Signing you in');
    await wait(1);
    expect(says()).toBe('Signing you inTaking longer than usual.No answer on your PIN yet.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('opens the next page once when both tries say yes', async () => {
    press();
    await wait(LOADING_PATIENCE_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await tries[0]!.answer(YES);
    await tries[1]!.answer(YES);
    expect(opened.mock.calls).toEqual([['/']]);
  });

  it('keeps waiting for the newer try when the older one fails', async () => {
    press();
    await wait(LOADING_PATIENCE_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await tries[0]!.lose();
    await wait(SHORTEST_WAIT_MS);
    expect(says()).toBe('Signing you in');
    expect(up()).toBe(true);
    await tries[1]!.answer(YES);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('asks for the page again, not the PIN, once the PIN was right', async () => {
    window.sessionStorage.setItem('lyra.signInReturn', JSON.stringify({ to: '/track-record#pretend-trades', at: Date.now() }));
    press();
    await tries[0]!.answer(YES);
    await wait(LOADING_PATIENCE_MS);
    expect(says()).toBe('Opening LyraTaking longer than usual.You are signed in.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(opened.mock.calls).toEqual([['/track-record#pretend-trades'], ['/track-record#pretend-trades']]);
    expect(signInWithPassword).toHaveBeenCalledTimes(1);
    // That try has its own eight seconds too.
    expect(says()).toBe('Opening LyraYou are signed in');
    await wait(LOADING_PATIENCE_MS);
    expect(says()).toBe('Opening LyraTaking longer than usual.You are signed in.');
  });
});

describe('no answer about the PIN', () => {
  it.each([
    ['the connection was lost', { name: 'AuthRetryableFetchError', message: 'Load failed', status: 0 }],
    ['the service is down', { name: 'AuthRetryableFetchError', message: '{}', status: 503 }],
    ['the service failed', { name: 'AuthApiError', message: 'Database error querying schema', status: 500 }],
    ['the answer could not be read', { name: 'AuthUnknownError', message: 'Unexpected token <', status: undefined }],
    ['the library gave up', null],
  ])('%s: the form comes back with everything typed, and says the PIN was not checked', async (_why, error) => {
    press();
    await (error ? tries[0]!.answer({ error }) : tries[0]!.lose());
    // As quick as it was, the screen does not flash.
    expect(up()).toBe(true);
    await wait(SHORTEST_WAIT_MS);
    expect(up()).toBe(false);
    expect(reachable()).toBe(true);
    const told = screen.getByRole('alert').textContent;
    expect(told).toContain('Could not sign in just now.');
    expect(told).toContain('Your email and PIN were not checked.');
    expect(typed()).toEqual(['ana@example.com', '123456']);
    // Nothing is marked wrong, and the service's own words are not shown.
    expect(box(/PIN/).getAttribute('aria-describedby')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Load failed|Database error|Unexpected token/);
    fireEvent.submit(document.querySelector('form')!);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(says()).toBe('Signing you in');
  });
});

it('Back from the next page brings the form up, not the wait, and the PIN is no longer in it', async () => {
  press();
  await tries[0]!.answer(YES);
  // A page opened again for any other reason keeps waiting.
  act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false })));
  expect(up()).toBe(true);
  act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
  expect(up()).toBe(false);
  expect(reachable()).toBe(true);
  expect(typed()).toEqual(['ana@example.com', '']);
  // Signing in from it works as it did the first time.
  fireEvent.change(box(/PIN/), { target: { value: '123456' } });
  fireEvent.submit(document.querySelector('form')!);
  await tries[1]!.answer(YES);
  expect(opened).toHaveBeenCalledTimes(2);
});

it('an answer that arrives after Back opens nothing and marks nothing wrong', async () => {
  // Two tries: the first has no answer when the second is told yes and opens the page.
  press();
  await wait(LOADING_PATIENCE_MS);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await tries[1]!.answer(YES);
  expect(opened).toHaveBeenCalledTimes(1);
  act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
  expect(up()).toBe(false);

  // The first try's yes comes now. The reader is looking at the form, and it stays.
  await tries[0]!.answer(YES);
  await wait(SHORTEST_WAIT_MS);
  expect(opened).toHaveBeenCalledTimes(1);
  expect(up()).toBe(false);
  expect(reachable()).toBe(true);
  expect(screen.queryByRole('alert')).toBeNull();

  // A try sent before Back that is refused after it says nothing either, and a new try still works.
  fireEvent.change(box(/PIN/), { target: { value: '123456' } });
  fireEvent.submit(document.querySelector('form')!);
  act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
  await tries[2]!.answer(NO);
  await wait(SHORTEST_WAIT_MS);
  expect(screen.queryByText('That email and PIN do not match.')).toBeNull();
  fireEvent.submit(document.querySelector('form')!);
  await tries[3]!.answer(YES);
  expect(opened).toHaveBeenCalledTimes(2);
});
