// @vitest-environment jsdom
/** What's New while it loads, as learn-whats-new-v3.html draws it: its name, the count and the chips, over grey outlines. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/whats-new' }));

import WhatsNewLoading from '@/app/whats-new/loading';
import { RELEASES } from '@/lib/version';

afterEach(cleanup);

describe("What's New while it loads", () => {
  it('has its name, the count and the way back from the first moment, and says it is loading', () => {
    render(<WhatsNewLoading />);
    expect(screen.getByRole('heading', { level: 1, name: "What's New" })).toBeTruthy();
    expect(screen.getByText(`${RELEASES.length.toLocaleString('en-AU')} updates so far`)).toBeTruthy();
    expect(screen.getByRole('link', { name: /back/i }).getAttribute('href')).toBe('/education');
    expect(screen.getByRole('status').textContent).toBe('Loading the page');
    expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  });

  it('draws the three chips and offers none of them to press', () => {
    render(<WhatsNewLoading />);
    for (const chip of ['Updates', 'Ideas', 'Scout']) expect(screen.getByText(chip).closest('[aria-hidden]')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
