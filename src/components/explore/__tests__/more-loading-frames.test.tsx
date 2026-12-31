// @vitest-environment jsdom
/** Track Record, Lyra on Telegram and Appearance while they are fetched: each under its own name, in the shape it first draws. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/' }));

import AppearanceLoading from '@/app/account/appearance/loading';
import AppLoading from '@/app/loading';
import TelegramLoading from '@/app/telegram/loading';
import TrackRecordLoading from '@/app/track-record/loading';
import TradeLoading from '@/app/track-record/trade/[id]/loading';
import { TrackRecordView } from '@/components/track-record/TrackRecordView';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('pages on their way', () => {
  it('Track Record draws what the page itself draws before its figures arrive', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { container: page } = render(<TrackRecordView />);
    const card = within(page).getByRole('region', { name: 'Does the score beat simply holding?' }).outerHTML;
    const head = within(page).getByRole('heading', { level: 1 }).parentElement!.outerHTML;
    cleanup();
    render(<TrackRecordLoading />);
    expect(screen.getByRole('region', { name: 'Does the score beat simply holding?' }).outerHTML).toBe(card);
    expect(screen.getByRole('heading', { level: 1 }).parentElement!.outerHTML).toBe(head);
    expect(screen.queryByRole('link', { name: 'Back' })).toBeNull();
    expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
  });

  it("a pretend trade keeps the app's own loading page, not Track Record's", () => {
    expect(TradeLoading).toBe(AppLoading);
  });

  it('Lyra on Telegram and Appearance have their names, and say they are loading', () => {
    render(<TelegramLoading />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Lyra on Telegram');
    expect(screen.getByRole('status').textContent).toBe('Opening setup…');
    cleanup();
    render(<AppearanceLoading />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Appearance');
    expect(screen.getByRole('status').textContent).toBe('Loading Appearance');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/account');
  });
});
