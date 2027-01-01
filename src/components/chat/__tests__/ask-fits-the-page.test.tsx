// @vitest-environment jsdom
/**
 * Ask's first questions fit the reader and the page it was opened from (v4-04, v4-05): what moved the portfolio for a
 * reader with a holding, and Portfolio's or Watchlist's own questions first when Ask was opened there.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import type { MouseEvent, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AskPage } from '@/components/chat/AskPage';
import { rememberPage } from '@/components/chat/ask-from';
import { ChatWidget } from '@/components/chat/ChatWidget';
import { forgetCardChats } from '@/components/chat/card-answers';
import { forgetChat } from '@/components/chat/kept-chat';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const nav = vi.hoisted(() => ({ path: '/ask' }));
vi.mock('@/lib/supabase/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase/client')>()),
  isSupabaseConfigured: () => true,
}));
vi.mock('next/navigation', () => ({ usePathname: () => nav.path, useRouter: () => ({ push() {}, back() {} }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, onClick, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; onClick?: (event: MouseEvent) => void; prefetch?: boolean }) => (
    <a href={href} {...rest} onClick={(event) => { event.preventDefault(); onClick?.(event); }}>
      {children}
    </a>
  ),
}));

const DAY = 'What moved my portfolio today?';
const PLAN = 'Is any holding past its stop or target?';
const LEVEL = 'Which names on my watchlist are closest to their level?';
const WATCHLIST = 'What changed on my watchlist?';
const CALENDAR = 'What is on the calendar this week?';
const MARKET = 'What moved the market today?';

/** What /api/ai/status says of the reader. */
let reader: Record<string, unknown>;

beforeEach(() => {
  installMemoryStorage();
  forgetCardChats();
  forgetChat();
  rememberPage('/');
  nav.path = '/ask';
  reader = { authenticated: true, account: 'reader-1', watches: true, owns: true, plans: true };
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/ai/status') return Response.json({ freeAvailable: true, ...reader });
    return new Promise<Response>(() => {});
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The questions offered, in order, once Lyra knows who is asking. */
async function offered(wait: string) {
  const one = await screen.findByRole('button', { name: wait });
  return within(one.closest('ul')!).getAllByRole('button').map((button) => button.textContent);
}
const fromPage = (path: string) => {
  rememberPage(path);
  render(<AskPage />);
};
const panelOn = (path: string) => {
  nav.path = path;
  render(<ChatWidget open onClose={() => {}} />);
};

describe('the five on the Ask page', () => {
  it('ask what moved the portfolio third, as drawn, of a reader with a holding', async () => {
    fromPage('/');
    expect(await offered(DAY)).toEqual(['What small companies stand out today?', WATCHLIST, DAY, MARKET, CALENDAR]);
  });

  it('never ask it of a reader with no holding saved, or one whose holdings could not be read', async () => {
    for (const owns of [false, undefined]) {
      reader = { ...reader, owns };
      fromPage('/');
      expect(await offered(CALENDAR)).toEqual(['What small companies stand out today?', WATCHLIST, 'What is new on the radar today?', MARKET, CALENDAR]);
      cleanup();
    }
  });

  it('lead with the portfolio when Ask was opened from Portfolio', async () => {
    fromPage('/portfolio');
    expect(await offered(DAY)).toEqual([DAY, PLAN, 'What small companies stand out today?', WATCHLIST, MARKET]);
  });

  it('never ask about a stop or target of a reader with none written, or one whose levels could not be read', async () => {
    for (const plans of [false, undefined]) {
      reader = { ...reader, plans };
      fromPage('/portfolio');
      expect(await offered(DAY)).toEqual([DAY, 'What small companies stand out today?', WATCHLIST, MARKET, CALENDAR]);
      cleanup();
    }
  });

  it('lead with the watchlist when Ask was opened from Watchlist', async () => {
    fromPage('/watchlist');
    expect(await offered(LEVEL)).toEqual([LEVEL, WATCHLIST, 'What small companies stand out today?', DAY, MARKET]);
  });
});

describe('the three in the panel', () => {
  it('lead with the page it is open over', async () => {
    panelOn('/portfolio');
    expect(await offered(DAY)).toEqual([DAY, PLAN, WATCHLIST]);
    cleanup();
    panelOn('/watchlist');
    expect(await offered(LEVEL)).toEqual([LEVEL, WATCHLIST, DAY]);
  });

  it('are the usual three anywhere else', async () => {
    panelOn('/calendar');
    expect(await offered(DAY)).toEqual([DAY, WATCHLIST, MARKET]);
  });

  it('never ask a visitor about a portfolio or a watchlist, on those pages either', async () => {
    reader = { authenticated: false };
    for (const path of ['/portfolio', '/watchlist']) {
      panelOn(path);
      expect(await offered(CALENDAR)).toEqual([MARKET, CALENDAR, 'What is new on the radar today?']);
      cleanup();
    }
  });
});
