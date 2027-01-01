// @vitest-environment jsdom
/** The welcome subtitle claims only what the mode it is shown in scans, and the quick tour claims no coverage at all. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProductTour } from '@/components/ProductTour';
import { WelcomeHero } from '@/components/onboarding/WelcomeHero';

const account = vi.hoisted(() => ({ on: false }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => account.on }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wholeTour = () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  Object.defineProperty(window, 'localStorage', { configurable: true, value: localStorage });
  const view = render(<ProductTour />);
  const cards: (string | null)[] = [view.container.textContent];
  for (const next of ['Ones to watch', 'Ask anything']) {
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: next })).toBeTruthy();
    cards.push(view.container.textContent);
  }
  return cards.join(' ');
};

describe('coverage wording per mode', () => {
  it('claims no major US tech coverage in the Solo subtitle', () => {
    account.on = false;
    const shown = render(<WelcomeHero onChoosePath={() => {}} />).container.textContent;
    expect(shown).toContain('beside the names Lyra scores');
    expect(shown).toContain('US tech names Lyra scores from daily prices');
    expect(shown).not.toMatch(/major US tech|momentum changes/i);
  });

  // The tour's second card said what is scanned; since onboarding-tour-v3.html it points at Ones to watch and says how to read a row.
  it.each([['Solo', false], ['an account', true]])('says nothing on the tour of what is scanned, on %s', (_, on) => {
    account.on = on;
    const shown = wholeTour();
    expect(shown).toContain('Tap a name for the reasons and its score.');
    expect(shown).not.toMatch(/US tech|hourly|an hour|every US|Lyra scores/i);
  });
});
