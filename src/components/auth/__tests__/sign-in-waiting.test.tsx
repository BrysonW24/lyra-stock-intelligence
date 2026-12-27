// @vitest-environment jsdom
/**
 * Sign in, from the press until the next page shows. The founder pressed Sign in on a phone and saw nothing move for
 * ten seconds (27 Dec 2026): the form came back while Home was still loading, and Home was asked for twice.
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
const says = () => screen.getByRole('status').textContent;
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const press = () => {
  render(<AuthForm mode="login" />);
  fireEvent.change(box('Email'), { target: { value: 'ana@example.com' } });
  fireEvent.change(box(/PIN/), { target: { value: '123456' } });
  fireEvent.submit(document.querySelector('form')!);
};

describe('the waiting screen', () => {
  it('shows at once and stays until the next page has taken over', async () => {
    press();
    expect(says()).toBe('Checking your PIN');
    expect(document.querySelector('form')).toBeNull();

    await tries[0]!.answer(YES);
    expect(opened.mock.calls).toEqual([['/']]);
    // The next page is still on its way: nothing offers Sign in again.
    await wait(LOADING_PATIENCE_MS - 1);
    expect(says()).toBe('You are signed in, opening Lyra');
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('gives way to the form when the PIN is refused, with the email kept and the PIN box ready', async () => {
    press();
    await tries[0]!.answer(NO);
    expect(waitingScreen()).toBeNull();
    expect(box('Email').value).toBe('ana@example.com');
    expect(screen.getByText('That email and PIN do not match.')).toBeTruthy();
    expect(document.activeElement).toBe(box(/PIN/));
    expect(opened).not.toHaveBeenCalled();
    // The next try waits again.
    fireEvent.submit(document.querySelector('form')!);
    expect(says()).toBe('Checking your PIN');
    expect(signInWithPassword).toHaveBeenCalledTimes(2);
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
    expect(screen.queryByText('Taking longer than usual.')).toBeNull();
    await wait(1);
    expect(screen.getByText('Taking longer than usual.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(signInWithPassword.mock.calls).toEqual([[{ email: 'ana@example.com', password: '123456' }], [{ email: 'ana@example.com', password: '123456' }]]);
    // The new try gets the same wait before it is called slow.
    expect(screen.queryByText('Taking longer than usual.')).toBeNull();
    await wait(LOADING_PATIENCE_MS);
    expect(screen.getByText('Taking longer than usual.')).toBeTruthy();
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
    expect(says()).toBe('Checking your PIN');
    await tries[1]!.answer(YES);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('asks for the page again, not the PIN, once the PIN was right', async () => {
    window.sessionStorage.setItem('lyra.signInReturn', JSON.stringify({ to: '/track-record#pretend-trades', at: Date.now() }));
    press();
    await tries[0]!.answer(YES);
    await wait(LOADING_PATIENCE_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(opened.mock.calls).toEqual([['/track-record#pretend-trades'], ['/track-record#pretend-trades']]);
    expect(signInWithPassword).toHaveBeenCalledTimes(1);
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
    expect(waitingScreen()).toBeNull();
    const told = screen.getByRole('alert').textContent;
    expect(told).toContain('Could not sign in just now.');
    expect(told).toContain('Your email and PIN were not checked.');
    expect([box('Email').value, box(/PIN/).value]).toEqual(['ana@example.com', '123456']);
    // Nothing is marked wrong, and the service's own words are not shown.
    expect(box(/PIN/).getAttribute('aria-describedby')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Load failed|Database error|Unexpected token/);
    fireEvent.submit(document.querySelector('form')!);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(says()).toBe('Checking your PIN');
  });
});

it('Back from the next page brings the form up, not the wait, and the PIN is no longer in it', async () => {
  press();
  await tries[0]!.answer(YES);
  // A page opened again for any other reason keeps waiting.
  act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false })));
  expect(waitingScreen()).toBeTruthy();
  act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
  expect(waitingScreen()).toBeNull();
  expect([box('Email').value, box(/PIN/).value]).toEqual(['ana@example.com', '']);
  // Signing in from it works as it did the first time.
  fireEvent.change(box(/PIN/), { target: { value: '123456' } });
  fireEvent.submit(document.querySelector('form')!);
  await tries[1]!.answer(YES);
  expect(opened).toHaveBeenCalledTimes(2);
});
