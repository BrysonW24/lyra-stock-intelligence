// @vitest-environment jsdom
/**
 * Account's "Your goal" row (first-goal-v3.html): near the top, it opens Set a goal until there is one, then shows the
 * amount and opens Your goal. A goal that could not be read is never "Not set yet", and Solo has no row.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetOwner } from '@/lib/device-owner';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const at = vi.hoisted(() => ({ saved: { state: 'none' } as unknown, money: null as unknown, fails: false }));
vi.mock('next/navigation', () => ({ usePathname: () => '/account', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => true,
  createSupabaseBrowserClient: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }), signOut: vi.fn() } }),
}));
vi.mock('@/lib/goal-saved', () => ({ readSavedGoal: async () => at.saved }));
vi.mock('@/lib/ai/user-context', () => ({
  getUserConstraints: async () => {
    if (at.fails) throw new Error('no reply');
    return at.money;
  },
}));

import { AccountHub } from '@/components/account/AccountHub';
import { AccountGoalRow, GoalRow, GoalRowPending } from '@/components/account/GoalRow';

const goal = { kind: 'amount' as const, targetValue: 250_000, targetDate: '2034-06-30' as string | null, startAmount: 82_000, startDate: '2026-06-24', monthlyAddition: 500, additionDay: 24, currency: 'AUD' };
const row = () => screen.getByRole('link', { name: /^Your goal/ });
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  installMemoryStorage();
  Object.assign(at, { saved: { state: 'none' }, money: null, fails: false });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ account: { profile: { display_name: 'Sam' } } })));
});
afterEach(() => {
  cleanup();
  // Each test is a page newly opened.
  forgetOwner();
  vi.unstubAllGlobals();
});

describe('the goal row on Account', () => {
  it('says "Not set yet" and opens Set a goal', () => {
    render(<GoalRow goal={{ state: 'none' }} />);
    expect(row().textContent).toBe('Your goalNot set yet');
    expect(row().getAttribute('href')).toBe('/goal/set');
  });

  it('shows the amount and the month once saved, and opens Your goal', () => {
    render(<GoalRow goal={{ state: 'saved', goal }} />);
    expect(row().textContent).toContain('A$250,000');
    expect(row().textContent).toContain('By Jun 2034');
    expect(row().getAttribute('href')).toBe('/goal');
    expect(text()).not.toContain('Not set yet');
  });

  it('shows a rate as a rate, and no month where none was given', () => {
    render(<GoalRow goal={{ state: 'saved', goal: { ...goal, kind: 'yearly_rate', targetValue: 8, targetDate: null } }} />);
    expect(row().textContent).toBe('Your goal8% a year');
  });

  it('shows the older dollar figure, and opens Set a goal to give it a date', () => {
    render(<GoalRow goal={{ state: 'figure', amount: 120_000, currency: 'AUD' }} />);
    expect(row().textContent).toContain('A$120,000');
    expect(row().textContent).toContain('Add a date to see the road to it');
    expect(row().getAttribute('href')).toBe('/goal/set');
  });

  it('offers someone signed out a goal, and leaves the free account to the button above it', () => {
    render(<GoalRow goal={{ state: 'signed_out' }} />);
    expect(row().textContent).toBe('Your goalNot set yet');
    expect(row().getAttribute('href')).toBe('/goal/set');
  });

  it('never says "Not set yet" for a goal that could not be read', () => {
    render(<GoalRow goal={{ state: 'unread' }} />);
    expect(row().textContent).toBe('Your goalCould not be read just now');
    expect(row().getAttribute('href')).toBe('/goal');
  });

  it('is not drawn on Solo, which keeps no goal', () => {
    const { container } = render(<GoalRow goal={{ state: 'solo' }} />);
    expect(container.innerHTML).toBe('');
  });

  it('holds its place with its name while the goal is read, and no amount', () => {
    render(<GoalRowPending />);
    expect(text()).toBe('Your goal');
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});

describe('the row as the account reads it', () => {
  it('is the saved goal for a reader with one', async () => {
    at.saved = { state: 'saved', goal };
    render(await AccountGoalRow());
    expect(row().textContent).toContain('A$250,000');
  });

  it('is "Not set yet" for a new account with nothing answered', async () => {
    render(await AccountGoalRow());
    expect(row().textContent).toBe('Your goalNot set yet');
  });

  it('says it could not be read when the settings that keep an older goal did not answer', async () => {
    at.fails = true;
    render(await AccountGoalRow());
    expect(text()).toContain('Could not be read just now');
    expect(text()).not.toContain('Not set yet');
  });
});

describe('where the row sits', () => {
  const sections = (container: HTMLElement) => [...container.querySelectorAll('section[aria-label]')].map((section) => section.getAttribute('aria-label'));

  it('is right under who you are, above the four settings', async () => {
    const { container } = render(<AccountHub goal={<GoalRow goal={{ state: 'none' }} />} />);
    await screen.findByRole('button', { name: 'Sign out' });
    expect(sections(container)).toEqual(['You', 'Your goal', 'Your settings', 'More']);
  });

  it('is left out where the page hands none, as on Solo', async () => {
    const { container } = render(<AccountHub />);
    await screen.findByRole('button', { name: 'Sign out' });
    expect(sections(container)).toEqual(['You', 'Your settings', 'More']);
  });
});
