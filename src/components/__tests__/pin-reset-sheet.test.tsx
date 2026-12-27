// @vitest-environment jsdom
/**
 * "Forgot PIN? Reset this device" on the lock screen, as auth-forgot-pin-b-v3.html draws it (frame 11): a sheet that says
 * what is cleared and what is kept, in place of the browser's own confirm box. Nothing is cleared until its button is pressed.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';
import { CLEAR_LOCAL_REMOVES } from '@/lib/account';

let here: string | null = null;
vi.mock('@/lib/device-owner', async (actual) => ({ ...(await actual<typeof import('@/lib/device-owner')>()), accountHere: () => here }));

import { PinGate } from '@/components/PinGate';

const HELD = {
  'lyra.account.lock': JSON.stringify({ enabled: true, pinHash: 'made-up-hash' }),
  'lyra.portfolio.holdings': JSON.stringify([{ symbol: 'NWR', quantity: 3, averageBuyPrice: 10 }]),
  'lyra.learn.progress': '{"done":["example"]}',
  'another-site-key': 'stays',
};
const held = () => Object.fromEntries(Object.keys(HELD).map((key) => [key, window.localStorage.getItem(key)]));
const reload = vi.fn();
const confirm = vi.fn(() => true);

beforeEach(() => {
  here = null;
  // jsdom lays nothing out, so every control counts as hidden there and the sheet would have nowhere to put the focus.
  Object.defineProperty(HTMLElement.prototype, 'checkVisibility', { value: () => true, configurable: true });
  installMemoryStorage();
  for (const [key, value] of Object.entries(HELD)) window.localStorage.setItem(key, value);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubGlobal('location', { ...window.location, reload });
  vi.stubGlobal('confirm', confirm);
});
afterEach(() => {
  cleanup();
  delete (HTMLElement.prototype as { checkVisibility?: unknown }).checkVisibility;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const open = async () => {
  render(<PinGate />);
  fireEvent.click(await screen.findByRole('button', { name: 'Forgot PIN? Reset this device' }));
  return screen.getByRole('dialog', { name: 'Reset this device?' });
};

describe('nothing is cleared until the button is pressed', () => {
  it('opens the sheet, never the browser\'s own box, and clears nothing by opening', async () => {
    const sheet = await open();
    expect(confirm).not.toHaveBeenCalled();
    expect(held()).toEqual(HELD);
    // The keyboard starts on Close, never on the button that clears.
    expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: 'Close' }));
  });

  it.each([
    ['Cancel', (sheet: HTMLElement) => fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }))],
    ['Close', (sheet: HTMLElement) => fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['a press outside it', (sheet: HTMLElement) => fireEvent.click(sheet.parentElement!.firstElementChild!)],
  ])('%s leaves everything and goes back to the lock', async (_, leave) => {
    leave(await open());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Lyra is locked' })).toBeTruthy();
    expect(held()).toEqual(HELD);
    expect(reload).not.toHaveBeenCalled();
  });

  it('clears what Lyra keeps here, and only that, then loads the page afresh', async () => {
    fireEvent.click(within(await open()).getByRole('button', { name: 'Reset this device' }));
    expect(held()).toEqual({ 'lyra.account.lock': null, 'lyra.portfolio.holdings': null, 'lyra.learn.progress': null, 'another-site-key': 'stays' });
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('what it says is lost', () => {
  it('names every kind of thing the clear removes', async () => {
    const sheet = await open();
    for (const item of CLEAR_LOCAL_REMOVES) expect(within(sheet).getByText(item)).toBeTruthy();
    expect(within(sheet).getByText('It cannot be undone.')).toBeTruthy();
  });

  // Someone who kept holdings while looking around and has just joined is signed in before any of them is saved to the
  // account: the ones here may be the only copy.
  it('signed in: the holdings here are named as cleared, and only what was saved to the account is said to be kept', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.test');
    here = 'u1';
    const sheet = await open();
    expect(within(sheet).getByText(/^The lock, and your holdings, watchlist, plans/)).toBeTruthy();
    const kept = within(sheet).getByText('Kept').closest('li')!;
    expect(kept.textContent).toContain('Your account, and everything saved to it');
    expect(kept.textContent).not.toMatch(/holdings|names|watchlist/i);
    expect(sheet.textContent).not.toContain('no other copy');
  });

  it('a visitor: the holdings here are named as cleared, and no account is promised', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.test');
    const sheet = await open();
    expect(within(sheet).getByText(/^The lock, and your holdings, watchlist, plans/)).toBeTruthy();
    expect(within(sheet).getByText('Anything saved to a Lyra account')).toBeTruthy();
    expect(sheet.textContent).not.toContain('Your account');
  });

  it('Solo: nothing is said to be kept, and that this is the only copy is', async () => {
    const sheet = await open();
    expect(within(sheet).getByText(/^The lock, and your holdings, watchlist, plans/)).toBeTruthy();
    expect(within(sheet).queryByText('Kept')).toBeNull();
    expect(within(sheet).getByText('There is no other copy, unless you saved one.')).toBeTruthy();
  });
});
