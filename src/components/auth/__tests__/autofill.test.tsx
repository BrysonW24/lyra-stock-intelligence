// @vitest-environment jsdom
/** What a phone goes by to fill in a name, an email and a PIN, and to offer to save them. Lyra itself never keeps the PIN in the browser. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const signUp = vi.fn();
const signInWithPassword = vi.fn();
const updateUser = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/auth/sign-in-return', async (original) => ({ ...(await original<typeof import('@/lib/auth/sign-in-return')>()), openSignedIn: vi.fn() }));
vi.mock('@/lib/own-from-account', () => ({ fillFromAccount: vi.fn(async () => {}) }));
vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseBrowserClient: () => ({ auth: { signUp, signInWithPassword, updateUser, getSession: async () => ({ data: { session: null } }) } }),
}));

import { AuthForm } from '@/components/auth/AuthForm';
import { ForgotPinForm } from '@/components/auth/ForgotPinForm';
import { NewPinForm } from '@/components/auth/NewPinForm';
import { openSignedIn } from '@/lib/auth/sign-in-return';

const EMAIL = 'sample@example.com';
/** The shape of what a phone makes up: 20 characters, and enough digits in it to pass for a PIN. */
const MADE_UP = 'ab1c2d-3efg4h-5ijk6l';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.clearAllMocks();
});

const box = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string | RegExp, value: string) => fireEvent.change(box(label), { target: { value } });
const marks = (label: string | RegExp) => {
  const { type: kind, name, autocomplete, inputMode } = box(label);
  return { kind, name, autocomplete, inputMode };
};
/** A phone offers to save only from a real form with a real submit button. */
const sendsAsAForm = (button: string) => {
  const form = document.querySelector('form')!;
  const press = screen.getByRole('button', { name: button }) as HTMLButtonElement;
  return press.type === 'submit' && press.form === form;
};

describe('what the phone can fill in', () => {
  it('on joining: both names, the email as the account name, and a new PIN', () => {
    render(<AuthForm mode="signup" />);
    expect(marks('First name')).toMatchObject({ kind: 'text', name: 'firstName', autocomplete: 'given-name' });
    expect(marks('Last name')).toMatchObject({ kind: 'text', name: 'lastName', autocomplete: 'family-name' });
    expect(marks('Email')).toEqual({ kind: 'email', name: 'email', autocomplete: 'username', inputMode: 'email' });
    expect(marks(/^PIN/)).toEqual({ kind: 'password', name: 'pin', autocomplete: 'new-password', inputMode: 'numeric' });
    expect(sendsAsAForm('Create account')).toBe(true);
  });

  it('on signing in: the saved email and the saved PIN', () => {
    render(<AuthForm mode="login" />);
    expect(marks('Email')).toEqual({ kind: 'email', name: 'email', autocomplete: 'username', inputMode: 'email' });
    expect(marks(/^PIN/)).toEqual({ kind: 'password', name: 'pin', autocomplete: 'current-password', inputMode: 'numeric' });
    expect(sendsAsAForm('Sign in')).toBe(true);
  });

  it('on asking for a new PIN: the email', () => {
    render(<ForgotPinForm />);
    expect(marks('Email')).toEqual({ kind: 'email', name: 'email', autocomplete: 'email', inputMode: 'email' });
  });

  it('on choosing a new PIN: whose it is, kept from the reader and from the keyboard', () => {
    render(<NewPinForm ready email={EMAIL} />);
    const whose = document.querySelector<HTMLInputElement>('form input[autocomplete="username"]')!;
    expect(whose.value).toBe(EMAIL);
    expect(whose.readOnly).toBe(true);
    expect(whose.tabIndex).toBe(-1);
    expect(whose.getAttribute('aria-hidden')).toBe('true');
    expect(box(/^New PIN/).autocomplete).toBe('new-password');
    expect(box('Type it again').autocomplete).toBe('new-password');
  });
});

describe('a long password the phone made up', () => {
  it('is never cut down to a PIN the reader has not seen', async () => {
    render(<AuthForm mode="signup" />);
    type('First name', 'Sam');
    type('Last name', 'Sample');
    type('Email', EMAIL);
    type(/^PIN/, MADE_UP);
    expect(box(/^PIN/).value).toBe('');
    fireEvent.submit(document.querySelector('form')!);
    expect(await screen.findByText('Choose 6 digits of your own, not the suggested password.')).toBeTruthy();
    expect(signUp).not.toHaveBeenCalled();
  });

  it('is known by a short one too, and a PIN pasted with its words is still taken', () => {
    render(<AuthForm mode="signup" />);
    type(/^PIN/, 'a1b2c3d4e5f6g7');
    expect(box(/^PIN/).value).toBe('');
    type(/^PIN/, 'Your PIN is 246810');
    expect(box(/^PIN/).value).toBe('246810');
  });

  it('still signs in someone whose PIN was cut from it when they joined', async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    render(<AuthForm mode="login" />);
    type('Email', EMAIL);
    type(/^PIN/, MADE_UP);
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalledWith(expect.objectContaining({ email: EMAIL, password: '123456' })));
  });

  it('is not saved as a new PIN, and is refused in words at once, under New PIN alone', () => {
    render(<NewPinForm ready email={EMAIL} />);
    type(/^New PIN/, MADE_UP);
    type('Type it again', MADE_UP);
    expect(box(/^New PIN/).value).toBe('');
    const said = () => screen.getAllByRole('alert').map((note) => note.textContent);
    expect(said()).toEqual(['Choose 6 digits of your own, not the suggested password.']);
    expect(box(/^New PIN/).getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
    // Save says the same, not only that a PIN is 6 digits.
    fireEvent.submit(document.querySelector('form')!);
    expect(said()).toEqual(['Choose 6 digits of your own, not the suggested password.']);
    expect(updateUser).not.toHaveBeenCalled();
    // Typing a PIN takes the note away.
    type(/^New PIN/, '24');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is refused under the second box when only that one was given it', () => {
    render(<NewPinForm ready email={EMAIL} />);
    type(/^New PIN/, '246810');
    type('Type it again', MADE_UP);
    expect(box(/^New PIN/).value).toBe('246810');
    expect(box('Type it again').getAttribute('aria-describedby')).toBe(screen.getByText('Choose 6 digits of your own, not the suggested password.').id);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});

it('keeps the PIN out of this browser after signing in', async () => {
  signInWithPassword.mockResolvedValue({ error: null });
  render(<AuthForm mode="login" />);
  type('Email', EMAIL);
  type(/^PIN/, '246810');
  fireEvent.submit(document.querySelector('form')!);
  await waitFor(() => expect(openSignedIn).toHaveBeenCalled());
  const kept = JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }, document.cookie]);
  expect(kept).not.toContain('246810');
});
