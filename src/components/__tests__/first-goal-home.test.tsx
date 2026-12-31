/** @vitest-environment jsdom */
/**
 * A first goal can't be missed (first-goal-v3.html). The founder looked on Home and on Account on 27 Dec 2026 and
 * found no way to set one. The real Home page, Account row and Set a goal page are drawn here with only their reads
 * stubbed, and each link is followed to the page it names.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

const goal = { kind: 'amount', targetValue: 250_000, targetDate: '2034-06-30', startAmount: 82_000, startDate: '2026-06-24', monthlyAddition: 500, additionDay: 24, currency: 'AUD' };
const RETURNING = { signedIn: true, alerts: null, hasPortfolio: true, hasWatchlist: true, hasNotifications: false, profileComplete: false };
const SETTINGS = { fromProfile: true, baseCurrency: 'AUD', cashAvailable: null, goalTargetAmount: null };
const at = vi.hoisted(() => ({ money: null as unknown, saved: null as unknown, mode: 'supabase', setup: {} as object, user: { id: 'reader' } as object | null }));
const push = vi.fn();

vi.mock('next/server', () => ({ after: vi.fn() }));
// Home reads its cookies on every visit; none is set here.
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/' }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
// A new person: nothing owned yet.
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ ...demoDashboardData, mode: at.mode, portfolio: [] }) }));
vi.mock('@/lib/goal-saved', () => ({ readSavedGoal: async () => at.saved }));
vi.mock('@/lib/ai/user-context', () => ({ getUserConstraints: async () => at.money }));
vi.mock('@/lib/market-context-live', () => ({
  getMarketContextLive: async () => ({ source: 'unavailable', regime: 'neutral' }),
  getMacroContextLive: async () => null,
  getFxRatesLive: async () => null,
}));
vi.mock('@/lib/setup-status', () => ({ getSetupStatus: async () => at.setup }));
vi.mock('@/lib/trading/paper-account-repo', () => ({ getPaperAccountSummaryAuthAware: async () => null }));
vi.mock('@/lib/twin/repo', () => ({ loadTwinAffinity: async () => null }));
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: async () => null }));
vi.mock('@/lib/intelligence-live', () => ({ getIntelligenceLive: async () => null }));
vi.mock('@/lib/supabase/server', () => ({ getSessionUser: async () => at.user, createSupabaseServiceClient: () => ({}) }));
vi.mock('@/lib/home-account', () => ({ getHomeAccount: async () => ({ telegramConnected: false, telegramSummary: null, alerts: null }) }));
vi.mock('@/lib/investor-filings', () => ({ getStoredFundMoves: async () => [] }));
vi.mock('@/lib/goal-colour-read', () => ({ readGoalColour: async () => null }));

import { AccountGoalRow } from '@/components/account/GoalRow';
import { CommandLayout } from '@/components/CommandLayout';
import { GettingStartedBanner } from '@/components/GettingStartedBanner';
import { FirstGoalCard } from '@/components/goal/FirstGoalCard';
import { GoalSetup } from '@/components/goal/GoalSetup';
import { EMPTY_DRAFT, amountTyped } from '@/lib/goal-setup';
import { TelegramOffer } from '@/components/simple/TelegramOffer';

const GRADIENT = 'bg-[image:var(--lyra-brand-gradient)]';
const isGradient = (element: Element) => element.className.split(/\s+/).includes(GRADIENT);
const text = () => document.body.textContent ?? '';

function find(node: unknown, type: unknown, seen = new Set<unknown>()): ReactElement | null {
  if (!node || typeof node !== 'object' || seen.has(node)) return null;
  seen.add(node);
  if (isValidElement(node) && node.type === type) return node;
  for (const value of Object.values(isValidElement(node) ? (node.props as object) : node)) {
    const found = find(value, type, seen);
    if (found) return found;
  }
  return null;
}

async function home(query: Record<string, string> = {}): Promise<ReactNode> {
  const page = (await import('@/app/page')) as unknown as { default: (props: object) => Promise<ReactNode> };
  return page.default({ searchParams: Promise.resolve(query) });
}
interface Layout {
  sections: { id: string }[];
  alsoOn?: readonly string[];
  gradientHolder?: string | null;
  afterBook?: ReactNode;
}
const layout = (tree: ReactNode) => find(tree, CommandLayout)!.props as Layout;
const card = (tree: ReactNode) => find(tree, FirstGoalCard);
/** What sits under Your portfolio, top to bottom: the way to a goal and the setup row. */
const underBook = (tree: ReactNode) =>
  ((layout(tree).afterBook as ReactElement).props as { children: ReactNode[] }).children
    .filter((one): one is ReactElement => isValidElement(one))
    .map((one) => (one.type === FirstGoalCard ? 'goal' : one.type === GettingStartedBanner ? 'setup' : 'other'));
/** What Home hands the setup row. */
const setupRow = (tree: ReactNode) => find(tree, GettingStartedBanner)!.props as { status: { goal?: string }; keepsGoal?: boolean };

/** What was sent, in order: "PUT /api/account/goal". */
const sent: Array<{ call: string; body: unknown }> = [];
/** The currency the account holds when the save asks again. */
let heldCurrency: string | null = null;

beforeEach(() => {
  installMemoryStorage();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
  push.mockReset();
  sent.length = 0;
  heldCurrency = null;
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    sent.push({ call: `${method} ${String(url)}`, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    const body = method === 'GET' ? { account: { profile: { base_currency: heldCurrency } } } : { ok: true };
    return { ok: true, status: 200, json: async () => body };
  }));
  Object.assign(at, { mode: 'supabase', saved: { state: 'none' }, money: SETTINGS, setup: RETURNING, user: { id: 'reader' } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Home, for a reader with no goal', () => {
  it('has one card right under Your portfolio: one line and one button, to Set a goal', async () => {
    const tree = await home();
    // First under Your portfolio, above the slim setup row.
    expect(underBook(tree)).toEqual(['goal', 'setup']);
    render(card(tree)!);
    expect(text()).toBe('Set a goal and Lyra measures each day against itSet a goal');
    const button = screen.getByRole('link', { name: 'Set a goal' });
    expect(button.getAttribute('href')).toBe('/goal/set');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    // As drawn, the button runs the width of the card.
    expect(button.className).toContain('w-full');
  });

  it('holds the one bright button, with Connect Telegram quiet beside it', async () => {
    const tree = await home();
    expect(layout(tree).gradientHolder).toBe('goal');
    expect((find(tree, TelegramOffer)!.props as { primary: boolean }).primary).toBe(false);
    render(card(tree)!);
    expect(isGradient(screen.getByRole('link', { name: 'Set a goal' }))).toBe(true);
  });

  it('sits under the open setup row on a first day, quiet, since "Add what you own" keeps the bright button', async () => {
    at.setup = { ...RETURNING, hasPortfolio: false, hasWatchlist: false };
    const tree = await home();
    expect(layout(tree).gradientHolder).toBe('setup');
    // home-v3.html, frame 3: "Finish setting up" stays first.
    expect(underBook(tree)).toEqual(['setup', 'goal']);
    render(card(tree)!);
    expect(isGradient(screen.getByRole('link', { name: 'Set a goal' }))).toBe(false);
  });

  it('is the one place Home asks: the setup row leaves its goal step out while the card is there', async () => {
    expect(setupRow(await home()).status.goal).toBeUndefined();
    // A link that asked for the goal panel draws no card, so the step stays.
    expect(setupRow(await home({ goal: '1' })).status.goal).toBe('none');
    // Saved, the step is back, and ticked.
    at.saved = { state: 'saved', goal };
    expect(setupRow(await home()).status.goal).toBe('saved');
  });

  it('is there for an account that has answered nothing in setup', async () => {
    at.money = null;
    expect(card(await home())).not.toBeNull();
  });

  it('is not drawn twice when a link asked for the goal panel, which offers the same', async () => {
    expect(card(await home({ goal: '1' }))).toBeNull();
  });
});

describe('Home, once a goal is saved', () => {
  it('has no such card, and the goal card is on in its place, right after Your portfolio', async () => {
    at.saved = { state: 'saved', goal };
    const tree = await home();
    expect(card(tree)).toBeNull();
    expect(layout(tree).alsoOn).toEqual(['goal-cockpit']);
    const ids = layout(tree).sections.map((section) => section.id);
    expect(ids.indexOf('goal-cockpit')).toBe(ids.indexOf('book') + 1);
    // Connect Telegram has the bright button back.
    expect(layout(tree).gradientHolder).toBe('telegram');
  });

  it('counts the older dollar figure as a goal: its card is on, and no first goal is offered', async () => {
    at.money = { ...SETTINGS, goalTargetAmount: 120_000 };
    const tree = await home();
    expect(card(tree)).toBeNull();
    expect(layout(tree).alsoOn).toEqual(['goal-cockpit']);
  });
});

describe('Home, where there is no goal to set', () => {
  it.each([
    ['the goal', { state: 'unread' }, SETTINGS],
    ['the settings that keep an older dollar goal', { state: 'none' }, { unread: true }],
    ['only the older dollar goal', { state: 'none' }, { ...SETTINGS, goalUnread: true }],
  ])('never offers a first goal when %s could not be read', async (_what, saved, money) => {
    Object.assign(at, { saved, money });
    const tree = await home();
    expect(card(tree)).toBeNull();
    // The goal card stays, and says it could not be read.
    expect(layout(tree).alsoOn).toEqual(['goal-cockpit']);
  });

  it('asks someone signed out for an account once: no card, and the account line says an account keeps a goal', async () => {
    Object.assign(at, { saved: { state: 'signed_out' }, money: null, user: null, setup: { ...RETURNING, signedIn: false } });
    const tree = await home();
    expect(card(tree)).toBeNull();
    expect(layout(tree).gradientHolder).not.toBe('goal');
    expect(setupRow(tree).keepsGoal).toBe(true);
  });

  it('says nothing about an account to a signed-in reader', async () => {
    expect(setupRow(await home()).keepsGoal).toBe(false);
  });

  it('shows nothing on Solo, which keeps no goal', async () => {
    vi.unstubAllEnvs();
    Object.assign(at, { mode: 'solo', saved: { state: 'signed_out' }, money: null, user: null, setup: { ...RETURNING, signedIn: false } });
    expect(card(await home())).toBeNull();
  });

  it('shows nothing on the sample, which is nobody\u2019s', async () => {
    Object.assign(at, { mode: 'demo', saved: { state: 'signed_out' }, money: null, user: null, setup: { ...RETURNING, signedIn: false } });
    expect(card(await home())).toBeNull();
  });
});

describe('from Home or Account to a saved goal, in three presses or fewer', () => {
  let presses = 0;
  const press = (target: HTMLElement) => {
    presses += 1;
    fireEvent.click(target);
  };
  /** A press on a link: the page its address names is drawn in its place. */
  async function follow(link: HTMLElement) {
    expect(link.getAttribute('href')).toBe('/goal/set');
    press(link);
    cleanup();
    const { default: SetGoalPage } = await import('@/app/goal/set/page');
    render(await SetGoalPage());
  }
  const starts = {
    Home: async () => {
      render(card(await home())!);
      return screen.getByRole('link', { name: 'Set a goal' });
    },
    Account: async () => {
      render(await AccountGoalRow());
      return screen.getByRole('link', { name: /^Your goal/ });
    },
  };

  beforeEach(() => {
    presses = 0;
  });

  it.each([
    ['Home', 'a currency saved', SETTINGS, 2, ['PUT /api/account/goal']],
    ['Account', 'a currency saved', SETTINGS, 2, ['PUT /api/account/goal']],
    ['Home', 'no currency yet', { ...SETTINGS, baseCurrency: null }, 3, ['GET /api/account', 'POST /api/account', 'PUT /api/account/goal']],
    ['Account', 'no currency yet', { ...SETTINGS, baseCurrency: null }, 3, ['GET /api/account', 'POST /api/account', 'PUT /api/account/goal']],
    ['Home', 'nothing answered in setup', null, 3, ['GET /api/account', 'POST /api/account', 'PUT /api/account/goal']],
    ['Account', 'nothing answered in setup', null, 3, ['GET /api/account', 'POST /api/account', 'PUT /api/account/goal']],
  ] as const)('from %s, with %s', async (from, _what, money, most, calls) => {
    at.money = money;
    await follow(await starts[from]());
    if (!money?.baseCurrency) press(screen.getByRole('button', { name: 'AUD' }));
    // Typing is not a press. Only the target is asked for.
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '250000' } });
    press(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/?goal=1#goal'));
    expect(presses).toBe(most);
    expect(presses).toBeLessThanOrEqual(3);
    expect(sent.map((one) => one.call)).toEqual(calls);
    expect(sent.at(-1)!.body).toMatchObject({ kind: 'amount', targetValue: 250_000, targetDate: null, startAmount: 0, monthlyAddition: 0 });
    if (!money?.baseCurrency) expect(sent[1]!.body).toEqual({ baseCurrency: 'AUD' });
  });

  it('never changes a currency the account was given since the page opened', async () => {
    at.money = { ...SETTINGS, baseCurrency: null };
    heldCurrency = 'USD';
    await follow(await starts.Home());
    press(screen.getByRole('button', { name: 'AUD' }));
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '250000' } });
    press(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(text()).toContain("Your account's currency is USD."));
    // Nothing was written: not the currency, and not a goal in the wrong one.
    expect(sent.map((one) => one.call)).toEqual(['GET /api/account']);
    expect(push).not.toHaveBeenCalled();
    // The amount is kept, now in the account's own currency.
    const target = (screen.getByLabelText('Target') as HTMLInputElement).value;
    expect(target).toMatch(/250,000$/);
    expect(target).not.toContain('A$');
    expect(screen.queryByRole('button', { name: 'AUD' })).toBeNull();
  });

  describe('where the account turns out to hold another currency', () => {
    const filled = (haveNow: string) => ({ initial: { ...EMPTY_DRAFT, haveNow }, haveNowNote: null, haveNowFrom: null });
    const box = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
    /** The form for an account with no currency on the page, whose holdings add up to A$100,000. */
    const open = (held: string, inHeld: string) => {
      heldCurrency = held;
      render(<GoalSetup initial={EMPTY_DRAFT} currency={null} starts={{ AUD: filled(amountTyped(100_000, 'AUD')), [held]: filled(inHeld) }} today="2026-12-27" additionDay={null} saved={false} />);
      press(screen.getByRole('button', { name: 'AUD' }));
      expect(box('Have now')).toBe(amountTyped(100_000, 'AUD'));
      fireEvent.change(screen.getByLabelText('Target'), { target: { value: '250000' } });
      fireEvent.change(screen.getByLabelText('Monthly (optional)'), { target: { value: '500' } });
      press(screen.getByRole('button', { name: 'Save goal' }));
    };

    it('gives a filled amount the account’s own figure, never the same number under another sign', async () => {
      open('USD', amountTyped(64_000, 'USD'));
      await waitFor(() => expect(text()).toContain("Your account's currency is USD."));
      expect(box('Have now')).toBe(amountTyped(64_000, 'USD'));
      // What the reader typed keeps its number.
      expect(box('Target')).toBe(amountTyped(250_000, 'USD'));
      expect(box('Monthly (optional)')).toBe(amountTyped(500, 'USD'));
      expect(sent.map((one) => one.call)).toEqual(['GET /api/account']);
      // Checked, then saved: the goal goes in with the account's own figure, and its currency is not written.
      // While a notice is up the button reads "Try again".
      press(screen.getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(push).toHaveBeenCalledWith('/?goal=1#goal'));
      expect(sent.map((one) => one.call)).toEqual(['GET /api/account', 'PUT /api/account/goal']);
      expect(sent.at(-1)!.body).toMatchObject({ targetValue: 250_000, startAmount: 64_000, monthlyAddition: 500 });
    });

    it('leaves a filled amount empty where there is no figure for it in that currency', async () => {
      open('NZD', '');
      await waitFor(() => expect(text()).toContain("Your account's currency is NZD."));
      expect(box('Have now')).toBe('');
      expect(box('Target')).toBe(amountTyped(250_000, 'NZD'));
    });
  });
});
