// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ImportHoldings } from '@/components/portfolio/ImportHoldings';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', async (original) => ({
  ...(await original<typeof import('@/lib/supabase/client')>()), isSupabaseConfigured: () => true,
}));

const [header, ...known] = ['Date,Reference,Type,Code,Quantity,Unit Price,Brokerage',
  '03/02/2025,N1,B,ZZA.AX,10,100,10', '04/05/2026,N2,S,ZZA.AX,-4,150,10'];
const unknown = '04/05/2026,N3,S,ZZD.AX,-10,150,10';
const actions = { actions: Object.fromEntries(['ZZA.AX', 'ZZD.AX'].map((symbol) => [symbol, { splits: [], closes: {}, dividends: [] }])) };

async function open(lines: string[]) {
  const file = [header, ...lines].join('\n');
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/holdings/actions') return { ok: true, status: 200, json: async () => actions };
    throw new Error('Save must not occur during the preview');
  });
  render(<ImportHoldings held={[]} onView={() => {}} />);
  fireEvent.change(screen.getByLabelText(/choose a file/i), { target: { files: [{ name: 'trades.csv', size: file.length, text: async () => file }] } });
  await screen.findByText('ZZA.AX').catch(async () => screen.findByText('ZZD.AX'));
}

beforeEach(installMemoryStorage);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('warns before Save when a selected sale has no purchase in the file', async () => {
  await open([...known, unknown]);
  expect(screen.getByText('Check before saving')).toBeTruthy();
  expect(screen.getByText(/Without a matching purchase, Lyra excludes them from gains and tax figures/)).toBeTruthy();
  expect(screen.getByText(/choose the purchase and sale files together/)).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Purchase cost warning' }).textContent).toContain('Purchase cost unknown for ZZD.AX');
  expect(screen.getByRole('region', { name: 'Purchase cost warning' }).getAttribute('aria-live')).toBe('polite');
  expect(screen.getByRole('button', { name: /^Save/ })).toBeTruthy();
});

it('removes that warning when the sale-only name is deselected', async () => {
  await open([...known, unknown]);
  fireEvent.click(screen.getByRole('checkbox', { name: /ZZD\.AX/ }));
  expect(screen.queryByText('Check before saving')).toBeNull();
});

it('does not warn for an ordinary sale with a matching purchase', async () => {
  await open(known);
  expect(screen.queryByText('Check before saving')).toBeNull();
});
