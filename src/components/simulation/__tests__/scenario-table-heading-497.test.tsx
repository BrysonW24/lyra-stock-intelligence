// @vitest-environment jsdom
/**
 * The outcomes were a sortable six-column table (row 497 gave its headings hints and 44px taps). The drawing
 * makes them three bars, Bull, Base and Bear, in that order. They open nothing, so there is nothing to tap.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SimulationLab } from '@/components/simulation/SimulationLab';
import { bareDollars } from '../../../../tests/setup/bare-dollars';

vi.mock('@/lib/use-solo-quotes', () => ({ useSoloQuotes: () => ({}) }));
afterEach(cleanup);

it('keeps Bull, Base and Bear in that order as three bars, with nothing to sort', () => {
  // The example: $2,000 at $100 is 20 shares, a 6% stop and a 14% target, moves of +20% and -15%, and $16.40 to buy and sell.
  const { container } = render(<SimulationLab portfolio={[]} signals={[{ symbol: 'AMD', close: 100 }] as never} />);
  expect(container.querySelector('table')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Sort by/ })).toBeNull();
  const rows = [...screen.getByRole('region', { name: 'Three outcomes' }).querySelectorAll('li')];
  expect(rows.map((row) => row.textContent)).toEqual([
    'Bull +20%+US$384',
    'Base 0%-US$16',
    'Bear -15%-US$136',
  ]);
  for (const row of rows) expect(row.querySelector('a, button')).toBeNull();
});

it('says US$ on every amount of the example trade', () => {
  const { container } = render(<SimulationLab portfolio={[]} signals={[{ symbol: 'AMD', close: 100 }] as never} />);
  expect(container.textContent).toContain('US$120.00');
  expect(bareDollars(container)).toEqual([]);
});
