// @vitest-environment jsdom
/** "What Lyra has read" for a scanned name, a name that is not scanned, a sample and a failed read; and its card's place on the stock page. */
import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TickerDetail } from '@/components/TickerDetail';
import { demoDashboardData } from '@/lib/demo-data';
import EvidencePage from '../evidence/page';

const mocks = vi.hoisted(() => ({ data: vi.fn(), read: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/data', () => ({ getDashboardData: mocks.data }));
vi.mock('@/lib/research/evidence-read', () => ({ readEvidence: mocks.read }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));

const signal = { ...demoDashboardData.signals[0]!, symbol: 'AMD', companyName: 'Example Chips', sample: undefined };
const page = async (data: object = {}, symbol = 'amd') => {
  mocks.data.mockResolvedValue({ ...demoDashboardData, mode: 'supabase', signals: [signal], ...data });
  return render(await EvidencePage({ params: Promise.resolve({ symbol }) })).container.textContent;
};

beforeEach(() => void mocks.read.mockReset().mockResolvedValue(null));
afterEach(cleanup);

it('says a failed read did not load, and gives no place', async () => {
  mocks.read.mockResolvedValue('unread');
  expect(await page()).toContain('The evidence did not load.');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  cleanup();
  mocks.read.mockClear();
  expect(await page({ signals: [], unavailable: true })).toContain('The evidence did not load.');
  expect(mocks.read).not.toHaveBeenCalled();
});

it('says a new name has nothing read yet', async () => {
  expect(await page()).toContain('Nothing read for this company yet');
});

it('reads nothing for a sample or a name that is not scanned, and says which', async () => {
  expect(await page({ signals: [{ ...signal, sample: true }] })).toContain('Sample data has no evidence behind it.');
  cleanup();
  expect(await page({}, 'zzzq')).toContain('Lyra does not scan ZZZQ.');
  expect(mocks.read).not.toHaveBeenCalled();
});

it('still shows what was read of a name with no new price, though it has no row', async () => {
  const words = await page({ late: [{ symbol: 'WOLF', companyName: 'Wolfspeed', priceDay: '2026-12-24' }] }, 'wolf');
  expect(words).toContain('Nothing read for this company yet');
  expect(words).not.toContain('does not scan');
  expect(mocks.read).toHaveBeenCalled();
});

it('puts the card straight after why it is one to watch', () => {
  render(<TickerDetail signal={signal} intel={{ news: [], newsSource: 'live', pageMode: 'supabase' }} book={null} evidence={<p>Card</p>} whatItDoes={<p>What it does</p>} />);
  expect(screen.getByTestId('ticker-score').nextElementSibling).toBe(screen.getByTestId('ticker-evidence'));
});
