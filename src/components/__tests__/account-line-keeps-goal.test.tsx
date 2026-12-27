// @vitest-environment jsdom
/**
 * Home's one account line, for someone signed out (first-goal-v3.html). Home already asks a visitor for an account
 * right under the portfolio, so the goal is said there and not in a second card with a second button.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GettingStartedBanner } from '@/components/GettingStartedBanner';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => '/' }));
vi.mock('@/lib/supabase/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase/client')>()),
  isSupabaseConfigured: () => true,
}));

beforeEach(() => {
  installMemoryStorage();
  document.cookie = 'lyra_demo=1; path=/';
});
afterEach(() => {
  cleanup();
  for (const name of ['lyra_demo', 'lyra_tour_book', 'lyra_tour_names']) document.cookie = `${name}=; path=/; max-age=0`;
});

describe("Home's account line for a visitor", () => {
  it('says an account keeps a goal too, under what it says of their holdings, with the one way to an account', async () => {
    render(<GettingStartedBanner tour="sample" keepsGoal />);
    expect(await screen.findByText('A free account keeps a goal too')).toBeTruthy();
    expect(screen.getByText('See your own holdings on every device')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Create account' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Sign in' })).toHaveLength(1);
  });

  it('says it in the one sentence where Home is not the tour', async () => {
    window.localStorage.setItem('lyra.tourSeen', 'true');
    render(<GettingStartedBanner keepsGoal />);
    expect(await screen.findByText('A free account keeps your setup and a goal.')).toBeTruthy();
    expect(screen.queryByText('A free account keeps a goal too')).toBeNull();
  });

  it('is as it was where no goal is on offer', async () => {
    render(<GettingStartedBanner tour="sample" />);
    expect(await screen.findByText('See your own holdings on every device')).toBeTruthy();
    expect(screen.queryByText('A free account keeps a goal too')).toBeNull();
  });
});
