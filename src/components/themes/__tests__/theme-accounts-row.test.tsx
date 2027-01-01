// @vitest-environment jsdom
/** The way in to a theme's own accounts: one row on the opened theme, over the supply chain. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/themes', useSearchParams: () => new URLSearchParams() }));

import { ThemeDossier } from '@/components/themes/ThemeDossier';
import { getThemes } from '@/lib/world-radar';

afterEach(cleanup);

const theme = getThemes().find((t) => t.slug === 'power-grid')!;
function ways(accounts: { read: number; total: number } | null) {
  render(<ThemeDossier theme={theme} nodes={[]} companies={[]} accounts={accounts} events={[]} investors={[]} />);
  return within(screen.getByRole('region', { name: 'Top companies' })).getAllByRole('link');
}

describe('By their own accounts on an opened theme', () => {
  it('says how many companies were read, and comes before the supply chain', () => {
    const [own, supply] = ways({ read: 11, total: 16 });
    expect(own!.getAttribute('href')).toBe('/themes/power-grid/accounts');
    expect(own!.textContent).toContain('Sales growth and profit, 11 of 16 read');
    expect(supply!.textContent).toContain('See the supply chain');
  });

  it('gives no count when what is kept could not be read', () => {
    const [own] = ways(null);
    expect(own!.textContent).toContain('Sales growth and profit');
    expect(own!.textContent).not.toMatch(/\d/);
  });
});
