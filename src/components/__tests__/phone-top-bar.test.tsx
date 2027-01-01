// @vitest-environment jsdom
/**
 * The top bar on a phone (audit V4-011, V4-012, V4-016; board row 465). Renders the real shell,
 * bell, search box and account menu and reads the rendered nodes.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountMenu } from '@/components/AccountMenu';
import { AlertsBell } from '@/components/AlertsBell';
import { AppShellClient } from '@/components/AppShellClient';
import { DemoConversionCta } from '@/components/DemoConversionCta';
import { GettingStartedBanner, WhenNoTopRow } from '@/components/GettingStartedBanner';
import { TickerQuickSearch } from '@/components/TickerQuickSearch';
import { saveAlertPrefsOnDevice } from '@/lib/alert-prefs';
import type { DashboardData } from '@/types/scanner';

let configured = true;
let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
/** The browser client; null for most tests. The bell waits on its session read before it names a mode. */
let client: { auth: { getSession: () => Promise<{ data: { session: null } }> } } | null = null;
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => configured, createSupabaseBrowserClient: () => client }));
vi.mock('@/components/DualLauncher', () => ({ DualLauncher: () => null }));
vi.mock('@/components/RatingPrompt', () => ({ RatingPrompt: () => null }));
vi.mock('@/components/simple/ViewModeToggle', () => ({ ViewModeToggle: () => null }));

const data = { generatedFrom: 'supabase', latestRun: { finishedAt: null, status: 'success', timeframe: '1h' } } as unknown as DashboardData;

/** A viewport `width` px wide, as far as the `(max-width: Npx)` queries the bar asks are concerned. */
function viewport(width: number) {
  window.matchMedia = ((query: string) => ({
    matches: width <= Number(/max-width: (\d+)px/.exec(query)?.[1] ?? 0),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  configured = true;
  client = null;
  Element.prototype.scrollIntoView = vi.fn();
  const store = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true })));
  viewport(375);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.cookie = 'lyra_demo=; path=/; max-age=0';
});

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;

describe('the top bar on a phone', () => {
  it('gives the search box room: only the logo, the search and the account picture are in the bar, each 44px', () => {
    render(
      <AppShellClient data={data} viewMode="simple" shortNav={false}>
        <p>page</p>
      </AppShellClient>,
    );
    const header = document.querySelector('header')!;
    // What is set once, or read once, is behind the picture at every width.
    for (const gone of ["What's new", 'Change my setup', 'Latest news']) expect(header.querySelector(`[aria-label="${gone}"]`), gone).toBeNull();
    // One logo, not the mark beside the mark and its word.
    const logos = [...header.querySelectorAll<HTMLElement>('[aria-label="Lyra home"]')];
    expect(logos).toHaveLength(1);
    expect(logos[0].className).toContain('min-w-11');
    expect(logos[0].className).toContain('min-h-11');
    expect(byLabel('Account menu').className).toMatch(/(^| )h-11 w-11( |$)/);
    // The bell is there from 640px.
    expect(byLabel('Alerts').closest('.hidden')!.className.split(' ')).toContain('sm:contents');
  });

  it('"Guided setup" is now "Change my setup" and opens the replay address, not a dead link', () => {
    render(
      <AppShellClient data={data} viewMode="simple" shortNav={false}>
        <p>page</p>
      </AppShellClient>,
    );
    expect(document.querySelector('[aria-label="Guided setup"]')).toBeNull();
    fireEvent.click(byLabel('Account menu'));
    expect(screen.getByRole('link', { name: 'Change my setup' }).getAttribute('href')).toBe('/onboarding?replay=1');
  });

  it('the search hint fits the box at each width and keeps its example from 640px up', () => {
    for (const [width, hint] of [[320, 'Search'], [375, 'Search ticker'], [414, 'Search ticker'], [1280, 'Search a ticker - e.g. NVDA']] as const) {
      viewport(width);
      const { unmount } = render(<TickerQuickSearch />);
      expect(screen.getByLabelText('Search a ticker').getAttribute('placeholder'), `at ${width}px`).toBe(hint);
      unmount();
    }
  });
});

describe('the unseen-release dot', () => {
  it('is on the account picture at every width, and on the row it is about', async () => {
    window.localStorage.setItem('lyra.seenVersion', '0.0.1');
    render(
      <AppShellClient data={data} viewMode="simple" shortNav={false}>
        <p>page</p>
      </AppShellClient>,
    );
    const dot = await screen.findByTestId('unseen-release-dot');
    expect(byLabel('Account menu').contains(dot)).toBe(true);
    expect(screen.getByRole('button', { name: 'Account menu', description: /New release notes/ })).toBeTruthy();
    expect(dot.className).not.toMatch(/hidden/);
    fireEvent.click(byLabel('Account menu'));
    expect(screen.getByRole('link', { name: /What's new/ }).querySelector('[data-testid="unseen-release-row-dot"]')).toBeTruthy();
  });

  it('shows no dot once this version has been seen', () => {
    render(<AccountMenu />);
    expect(screen.queryByTestId('unseen-release-dot')).toBeNull();
  });
});

describe('the bell, and Alerts on a phone', () => {
  // A mode is named only once the signed-in account has answered (PR #349). Signed out, still
  // checking or after a failed read it stays a plain "Alerts", whatever this device last saved.
  type Session = { user: { id: string } } | null;
  const browser = (session: Session) => ({ auth: { getSession: async () => ({ data: { session } }) } }) as unknown as typeof client;
  const reads = vi.fn();
  const accountAnswers = (alertMode: string, perStockPings: boolean, snoozedUntil: string | null = null) =>
    vi.stubGlobal('fetch', async () => {
      reads();
      return { json: async () => ({ snoozedUntil, preferences: { perStockPings, alertMode, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, quietHoursEnabled: false } }) };
    });
  const crossed = (bell: HTMLElement) => bell.querySelector('svg.lucide-bell-off') !== null;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  beforeEach(() => {
    reads.mockClear();
    viewport(1280);
  });

  it('is crossed out, with no red, once the account says alerts are muted', async () => {
    client = browser({ user: { id: 'u1' } });
    accountAnswers('muted', false);
    render(<AlertsBell />);
    const bell = await screen.findByRole('button', { name: 'Alerts: Muted' });
    expect(crossed(bell)).toBe(true);
    expect(bell.className).toContain('text-ink-2');
    expect(bell.outerHTML).not.toMatch(/negative|#f0758a|#7a2630|#260f12/);
  });

  it('says when a timed mute ends', async () => {
    client = browser({ user: { id: 'u1' } });
    accountAnswers('live', true, new Date(Date.now() + 12 * 60_000).toISOString());
    render(<AlertsBell />);
    expect(crossed(await screen.findByRole('button', { name: /^Alerts: Muted until .*\d/ }))).toBe(true);
  });

  it('never says Muted for a signed-out visitor whose device last saved muted', async () => {
    client = browser(null);
    saveAlertPrefsOnDevice({ mode: 'muted' });
    render(<AlertsBell />);
    await settle();
    expect(crossed(screen.getByRole('button', { name: 'Alerts' }))).toBe(false);
  });

  it('never says Muted after a failed account read, and a press says why', async () => {
    client = browser({ user: { id: 'u1' } });
    saveAlertPrefsOnDevice({ mode: 'muted' });
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')));
    render(<AlertsBell />);
    await settle();
    const bell = screen.getByRole('button', { name: 'Alerts' });
    expect(crossed(bell)).toBe(false);
    fireEvent.click(bell);
    expect(screen.getByRole('status').textContent).toBe('AlertsCould not read your alert settings.');
  });

  it('has no colour of its own while alerts are on: good news does not need one', async () => {
    client = browser({ user: { id: 'u1' } });
    accountAnswers('live', true);
    render(<AlertsBell />);
    const bell = await screen.findByRole('button', { name: 'Alerts on' });
    expect(crossed(bell)).toBe(false);
    expect(bell.outerHTML).not.toMatch(/positive|#43d18b/);
  });

  it('on a phone the account is read once as the page opens and again with the menu, and its Alerts row says the state', async () => {
    viewport(375);
    client = browser({ user: { id: 'u1' } });
    accountAnswers('live', true);
    render(<><AlertsBell /><AccountMenu /></>);
    await settle();
    // Once, from the menu alone: the bell is not on a phone.
    expect(reads).toHaveBeenCalledTimes(1);

    // Another device mutes the account. The menu says so when it opens, with no wait for the 30 seconds between reads.
    accountAnswers('muted', false);
    fireEvent.click(byLabel('Account menu'));
    const row = await screen.findByRole('button', { name: /^Alerts ?Muted$/ });
    expect(reads).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('link', { name: 'Latest news' }).getAttribute('href')).toBe('/wire');

    // One step in: the bell's own panel, with the way back in the sheet's head. Latest news is one step back.
    fireEvent.click(row);
    expect(screen.getByRole('dialog', { name: 'Alerts' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('MutedYour alerts and briefs are stopped.');
    expect(screen.getByRole('switch', { name: 'Quiet hours' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Latest news' })).toBeNull();
    const back = screen.getByRole('button', { name: 'Back' });
    expect(back.className.split(' ')).toEqual(expect.arrayContaining(['h-11', 'w-11']));
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('menu-alerts'));
  });
});

describe('the account menu', () => {
  it('carries "Change my setup" in words, as a 44px row', () => {
    render(<AccountMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    const item = screen.getByRole('link', { name: 'Change my setup' });
    expect(item.getAttribute('href')).toBe('/onboarding?replay=1');
    // 44px at every width, with a mouse as well.
    expect(item.className).toContain('min-h-11');
    expect(screen.getByRole('link', { name: /What's new/ }).className.split(' ')).toContain('min-h-11');
  });
});

describe('one row on Home when signed in', () => {
  const signedIn = { signedIn: true, profileComplete: false, hasPortfolio: false, hasWatchlist: false, hasNotifications: false };
  const row = <><GettingStartedBanner status={signedIn} /><WhenNoTopRow signedIn><p>the widget</p></WhenNoTopRow></>;

  it('is one row with everything the old checklist offered, counting the account only', async () => {
    window.localStorage.setItem('lyra.portfolio.holdings', JSON.stringify([{ symbol: 'BHP.AX', quantity: 1, averageBuyPrice: 1 }]));
    render(row);
    expect(await screen.findByText('Finish setting up')).toBeTruthy();
    expect(screen.getByText('0 of 4 done')).toBeTruthy();
    const hrefs = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    for (const href of ['/onboarding?beat=profile&only=1', '/onboarding?beat=holdings&only=1', '/onboarding?beat=watchlist&only=1', '/account/notifications', '/paper-bot']) expect(hrefs).toContain(href);
    expect(screen.queryByText('the widget')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Create account' })).toBeNull();
  });

  it('stays away once put away, the old checklist\'s dismissal included', async () => {
    render(<GettingStartedBanner status={signedIn} />);
    fireEvent.click(await screen.findByText('Finish setting up'));
    fireEvent.click(screen.getByRole('button', { name: 'Hide this' }));
    expect(screen.queryByText('Finish setting up')).toBeNull();
    expect(window.localStorage.getItem('lyra.setupChecklistDismissed')).toBe('true');
    cleanup();
    render(row);
    expect(await screen.findByText('the widget')).toBeTruthy();
    expect(screen.queryByText('Finish setting up')).toBeNull();
  });
});

describe('one row on Home while looking around', () => {
  beforeEach(() => {
    pathname = '/';
    configured = true;
  });

  it('signed out, Home has Sign in and Create account, and putting the row away keeps them', async () => {
    document.cookie = 'lyra_demo=1; path=/';
    window.localStorage.setItem('lyra.tourSeen', 'true');
    render(<GettingStartedBanner />);
    expect((await screen.findByRole('link', { name: 'Sign in' })).getAttribute('href')).toBe('/auth/login');
    fireEvent.click(screen.getByText('Finish setting up'));
    fireEvent.click(screen.getByRole('button', { name: 'Hide this' }));
    expect(screen.queryByText('Finish setting up')).toBeNull();
    for (const name of ['Sign in', 'Create account']) expect(screen.getByRole('link', { name }).className).toContain('min-h-11');
  });

  it('keeps the beginner walkthrough reachable, before setup and for someone who has never traded', async () => {
    document.cookie = 'lyra_demo=1; path=/';
    render(<GettingStartedBanner />);
    const start = await screen.findByRole('link', { name: /New to trading: start here/ });
    expect(start.getAttribute('href')).toBe('/education?track=beginner');
    cleanup();
    window.localStorage.setItem('lyra.onboarding.summary', JSON.stringify({ onboarded: true, tradedBefore: 'no', portfolioCount: 0, watchlistCount: 0 }));
    render(<GettingStartedBanner />);
    expect((await screen.findByRole('link', { name: /Continue the basics/ })).getAttribute('href')).toBe('/education?track=beginner');
  });

  it('gives a Solo reader who has set up nothing at the top, and leaves the widget to draw', async () => {
    configured = false;
    window.localStorage.setItem('lyra.onboarding.summary', JSON.stringify({ onboarded: true, tradedBefore: 'yes', portfolioCount: 0, watchlistCount: 0 }));
    render(<><GettingStartedBanner /><WhenNoTopRow><p>the widget</p></WhenNoTopRow></>);
    expect(await screen.findByText('the widget')).toBeTruthy();
    expect(screen.queryByText('Finish setting up')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('never shows the row twice: a Solo reader not yet set up gets it at the top only', async () => {
    configured = false;
    render(<><GettingStartedBanner /><WhenNoTopRow><p>the widget</p></WhenNoTopRow></>);
    expect(await screen.findByText('Finish setting up')).toBeTruthy();
    expect(screen.queryByText('the widget')).toBeNull();
  });

  it('carries the account line, and does not count alerts a visitor cannot set', async () => {
    document.cookie = 'lyra_demo=1; path=/';
    window.localStorage.setItem('lyra.tourSeen', 'true');
    render(<GettingStartedBanner />);
    expect(await screen.findByText('A free account keeps your setup.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe('/auth/signup');
    expect(screen.getByText('0 of 3 done')).toBeTruthy();
    expect(screen.queryByText('Alert channels and times')).toBeNull();
    expect(screen.queryByText('You are looking around.')).toBeNull();
  });
});

describe('the sign-up nudge while looking around', () => {
  it('uses the welcome screen\'s words and one 44px account door', async () => {
    document.cookie = 'lyra_demo=1; path=/';
    pathname = '/radar';
    render(<DemoConversionCta />);
    expect(await screen.findByText('You are looking around.')).toBeTruthy();
    expect(screen.queryByText(/Demo tour/)).toBeNull();
    const door = screen.getByRole('link', { name: 'Create account' });
    expect(door.getAttribute('href')).toBe('/auth/signup');
    expect(door.className).toContain('max-sm:min-h-11');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('offers setup only while exploring on an unfinished Solo device', async () => {
    configured = false;
    pathname = '/radar';
    document.cookie = 'lyra_explore=1; path=/';
    try {
      const view = render(<DemoConversionCta />);
      expect((await screen.findByRole('link', { name: 'Set up' })).getAttribute('href')).toBe('/onboarding');
      expect(screen.queryByText('Create account')).toBeNull();
      document.cookie = 'lyra_onboarded=1; path=/';
      pathname = '/watchlist';
      view.rerender(<DemoConversionCta />);
      expect(screen.queryByRole('link')).toBeNull();
    } finally {
      document.cookie = 'lyra_explore=; path=/; max-age=0';
      document.cookie = 'lyra_onboarded=; path=/; max-age=0';
    }
  });

  it('leaves Home to its one setup row', async () => {
    document.cookie = 'lyra_demo=1; path=/';
    pathname = '/';
    render(<DemoConversionCta />);
    await Promise.resolve();
    expect(screen.queryByText('You are looking around.')).toBeNull();
  });
});
