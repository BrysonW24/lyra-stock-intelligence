// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SignalTable } from '@/components/SignalTable';
import { demoDashboardData } from '@/lib/demo-data';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/use-company-tiers', () => ({ useCompanyTiers: () => ({ tiers: new Map(), usdPer: {} }) }));
afterEach(cleanup);

it('orders score ties by ticker after reordering and filtering, with zero before missing scores', () => {
  installMemoryStorage();
  const row = (symbol: string, score: number | null, scoreDelta: number | null) => ({
    ...demoDashboardData.signals[0]!, symbol, companyName: symbol, score, scoreDelta,
  });
  const signals = [row('ZZZ', null, null), row('CCC', 75, 10), row('BBB', 75, 9), row('DDD', 0, 8), row('AAA', null, null)];
  const { container, rerender } = render(<SignalTable signals={signals} />);
  const order = () => Array.from(container.querySelectorAll('tbody tr > td:first-child a'), link => link.getAttribute('href')?.split('/').pop());
  expect(order()).toEqual(['BBB', 'CCC', 'DDD', 'AAA', 'ZZZ']);
  rerender(<SignalTable signals={[...signals].reverse()} />);
  expect(order()).toEqual(['BBB', 'CCC', 'DDD', 'AAA', 'ZZZ']);
  fireEvent.click(within(screen.getByRole('group', { name: 'Filter the radar' })).getByRole('button', { name: 'Delta > 8' }));
  expect(order()).toEqual(['BBB', 'CCC']);
  fireEvent.change(screen.getByRole('combobox', { name: 'Sort signals by' }), { target: { value: 'delta' } });
  expect(order()).toEqual(['CCC', 'BBB']);
});
