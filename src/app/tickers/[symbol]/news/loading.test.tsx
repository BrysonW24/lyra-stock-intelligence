// @vitest-environment jsdom
/** The news page while it loads: its own head and first two cards, never the stock page's frame, and no figure made up. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import NewsLoading from './loading';

vi.mock('next/navigation', () => ({ useParams: () => ({ symbol: 'brk.b' }), usePathname: () => '/tickers/BRK.B/news', useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/supabase/server', () => ({ getSessionUser: async () => null }));
afterEach(cleanup);

it('names the page and the way back, and holds the room of the first two cards', async () => {
  render(await NewsLoading());
  expect(screen.getByText('BRK.B · in the news')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/BRK.B');
  expect(screen.getAllByRole('heading', { level: 2 }).map((one) => one.textContent)).toEqual(['How loud is it?', 'Did the price care?']);
  expect(screen.getByTestId('in-the-news-loading').textContent).not.toMatch(/\d/);
});
