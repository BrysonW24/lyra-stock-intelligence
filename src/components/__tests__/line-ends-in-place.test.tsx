// @vitest-environment jsdom
/** On a wide screen an Economy figure's link opens its panel on the page. No page is on its way, so no line may run. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }) }));

import { TapLine } from '@/components/TapLine';
import { EconomyReport } from '@/components/economy/EconomyReport';
import { JUNE_2026 } from '@/lib/economy/__tests__/fixtures';
import { readEconomy } from '@/lib/economy/read';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('draws no line for a figure that opens beside the page', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('min-width: 1280px'), media: query, onchange: null, dispatchEvent: () => false,
    addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined,
  }));
  vi.useFakeTimers();
  render(<><TapLine /><EconomyReport read={readEconomy(JUNE_2026)} today="2026-12-15" /></>);
  fireEvent.click(document.querySelector('a[href="/economy/cpi"][aria-label]')!);
  expect(screen.getByLabelText('Inflation', { selector: '[role=dialog]' })).toBeTruthy();
  expect(screen.queryByTestId('tap-line')).toBeNull();
  act(() => void vi.advanceTimersByTime(1_000));
  expect(screen.queryByTestId('tap-line')).toBeNull();
});
