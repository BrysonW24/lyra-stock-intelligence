// @vitest-environment jsdom
/** How you trade, as desk-twin-b-v3.html draws it: the gap leads as one word over a scale, and each state says why it looks as it does. */
import type { ReactNode } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
const twin = vi.hoisted(() => ({ value: null as unknown, mode: 'supabase', user: null as unknown, checkFails: false }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ mode: twin.mode }) }));
vi.mock('@/lib/twin/repo', () => ({ loadTwinReflection: async () => twin.value }));
vi.mock('@/lib/supabase/server', () => ({
  getSessionUser: async () => {
    if (twin.checkFails) throw new Error('auth is down');
    return twin.user;
  },
}));

import TwinPage from '@/app/twin/page';

afterEach(() => {
  cleanup();
  Object.assign(twin, { value: null, mode: 'supabase', user: null, checkFails: false });
});

const SUMMARY = 'Your practice trades run larger than a balanced plan would.';
const reflection = (topThemes: Array<{ key: string; sharePct: number }>, interactions: number) => ({
  hasEnoughData: true,
  headline: '',
  observations: [],
  reconciliation: { statedRisk: 'balanced', revealedRisk: 'bold', gap: 'bolder-than-stated', summary: SUMMARY, factors: ['You hold through falls of more than 10%.'] },
  topThemes,
  topSymbols: [],
  topSignalKinds: [],
  stageLean: null,
  interactions,
});

describe('How you trade', () => {
  it('says how many actions the attention shares rest on, behind Why Lyra says so', async () => {
    twin.value = reflection([{ key: 'AI chips', sharePct: 46 }, { key: 'Power grid', sharePct: 12 }], 14);
    render(await TwinPage());
    expect(screen.getByText('46%')).toBeTruthy();
    const count = screen.getByText('The attention shares come from 14 things you watched or practised, recent ones counting more.');
    expect(within(count.closest('details')!).getByText('Why Lyra says so')).toBeTruthy();
  });

  it('keeps the sentence that names the gap one tap down, as the first line behind Why Lyra says so', async () => {
    twin.value = reflection([], 5);
    render(await TwinPage());
    const row = screen.getByText('Why Lyra says so').closest('li')!;
    const lines = within(row).getAllByRole('listitem', { hidden: true }).map((line) => line.textContent);
    expect(lines.slice(0, 2)).toEqual([SUMMARY, 'You hold through falls of more than 10%.']);
    // Inside the part that opens: the big word says the gap while the row is closed.
    expect(within(row).getByText(SUMMARY).closest('details')).not.toBeNull();
    expect(screen.getAllByText(SUMMARY)).toHaveLength(1);
  });

  describe('the gap as a picture', () => {
    const scale = () => document.querySelector<HTMLElement>('[data-step-scale]')!;
    const mark = (name: string) => scale().querySelector<HTMLElement>(`[data-step-mark="${name}"]`)?.style.left;
    const gap = () => scale().querySelector<HTMLElement>('[data-step-gap]');
    const keys = () => Array.from(document.querySelectorAll('[data-track-key]'), (key) => key.textContent);
    const lead = () => screen.getByRole('region', { name: 'What you said, and what you do' });
    const show = async (stated: string, revealed: string, verdict: string) => {
      twin.value = { ...reflection([], 30), reconciliation: { ...reflection([], 30).reconciliation, statedRisk: stated, revealedRisk: revealed, gap: verdict } };
      render(await TwinPage());
    };

    it('leads with Bolder, and fills from what you said to what you do in amber', async () => {
      await show('balanced', 'bold', 'bolder-than-stated');
      expect(lead().textContent).toContain('What you said, and what you doBolderthan you said30 things watched or practised');
      expect(Array.from(scale().querySelectorAll('p span'), (step) => step.textContent)).toEqual(['Conservative', 'Balanced', 'Aggressive']);
      expect([mark('said'), mark('does')]).toEqual(['50%', '99.5%']);
      expect([gap()?.dataset.stepGap, gap()?.style.left, gap()?.style.width, gap()?.className.includes('bg-accent')]).toEqual(['past', '50%', '50%', true]);
      expect(keys()).toEqual(['You said: Balanced', 'You trade: Aggressive']);
      expect(screen.getByRole('img', { name: 'You said balanced and you trade aggressive' })).toBeTruthy();
    });

    it('says More careful, and the fill is blue and runs left', async () => {
      await show('balanced', 'cautious', 'more-cautious-than-stated');
      expect(lead().textContent).toContain('More carefulthan you said');
      expect([mark('said'), mark('does')]).toEqual(['50%', '0.5%']);
      expect([gap()?.dataset.stepGap, gap()?.style.left, gap()?.style.width, gap()?.className.includes('bg-blue')]).toEqual(['short', '0%', '50%', true]);
      expect(keys()).toEqual(['You said: Balanced', 'You trade: Conservative']);
    });

    it('says In line with one key and no fill', async () => {
      await show('balanced', 'balanced', 'aligned');
      expect(lead().textContent).toContain('In linewith what you said');
      expect([mark('said'), mark('does')]).toEqual(['50%', '50%']);
      expect(gap()).toBeNull();
      expect(keys()).toEqual(['You said and you trade: Balanced']);
    });

    it('leaves out a mark it does not know, and says so in the key', async () => {
      await show('unknown', 'bold', 'insufficient-data');
      expect(lead().textContent).toContain('Not enough yet');
      expect([mark('said'), mark('does')]).toEqual([undefined, '99.5%']);
      expect(gap()).toBeNull();
      expect(keys()).toEqual(['You said: Not set', 'You trade: Aggressive']);
    });
  });

  describe('the practice trades behind the gap', () => {
    const trades = (count: number) => Array.from({ length: count }, (_, i) => ({ symbol: `N${i}`, day: '2026-12-01', size: 1500 - i, currency: 'USD', sizePct: 15 - i / 100, late: i === 0 }));
    const show = async (count: number, over: object = {}) => {
      twin.value = { ...reflection([], 5), practiceTrades: trades(count), ...over };
      render(await TwinPage());
      return screen.queryByText(/practice trades? behind this$/)?.closest('details') ?? null;
    };

    it('opens them from their count, each with its day, size and share of the cash', async () => {
      const opened = (await show(3))!;
      expect(within(opened).getByText('3 practice trades behind this')).toBeTruthy();
      // They are among the things counted, so they are not said as extra ones.
      expect(screen.getByText('5 things watched or practised, 3 of them practice trades')).toBeTruthy();
      const first = within(opened).getAllByRole('listitem', { hidden: true })[0];
      expect(first.textContent).toBe('N01 Dec 2026 · scaling or crowdedUS$1,50015.0% of cash');
    });

    it('calls the gap an early read under 20 trades, and names it from 20', async () => {
      await show(19);
      expect(screen.getByText('Early read')).toBeTruthy();
      expect(screen.getByText('Under 20 practice trades')).toBeTruthy();
      expect(screen.queryByText('Bolder')).toBeNull();
      // Both marks stand; the gap between them is not filled until it can be called.
      expect(document.querySelectorAll('[data-step-mark]')).toHaveLength(2);
      expect(document.querySelector('[data-step-gap]')).toBeNull();
      cleanup();
      await show(20);
      expect(screen.queryByText('Early read')).toBeNull();
      expect(screen.getByText('Bolder')).toBeTruthy();
      expect(screen.getByText('than you said')).toBeTruthy();
      expect(document.querySelector('[data-step-gap]')).not.toBeNull();
    });

    it('keeps the ones past ten behind one more tap, and leaves none out', async () => {
      const opened = (await show(14))!;
      const rest = within(opened).getByText('Show the other 4').closest('details')!;
      expect(within(rest).getByText('N10')).toBeTruthy();
      expect(within(rest).queryByText('N9')).toBeNull();
      expect(within(opened).getAllByText(/^N\d+$/)).toHaveLength(14);
    });

    it('offers the limits when the trades run bolder, and not when they are in line', async () => {
      await show(20);
      expect(screen.getByText('Check your limits').closest('a')!.getAttribute('href')).toBe('/onboarding?beat=capital&only=1');
      cleanup();
      await show(20, { reconciliation: { ...reflection([], 5).reconciliation, gap: 'aligned' } });
      expect(screen.queryByText('Check your limits')).toBeNull();
    });

    it('says a missing size, and draws no count when there are none', async () => {
      const opened = (await show(0, { practiceTrades: [{ symbol: 'N1', day: null, size: null, currency: null, sizePct: null, late: false }] }))!;
      expect(within(opened).getByText('1 practice trade behind this')).toBeTruthy();
      expect(within(opened).getByText('No size kept')).toBeTruthy();
      cleanup();
      expect(await show(0)).toBeNull();
    });
  });

  it('says how often each signal showed up, as a bar of its share of what you watched or practised', async () => {
    twin.value = { ...reflection([], 14), topSignalKinds: [{ key: 'momentum', label: 'Early turns', count: 9 }, { key: 'bottleneck', label: 'Bottlenecks', count: 1 }] };
    render(await TwinPage());
    expect(within(screen.getByText('Early turns').closest('li')!).getByText('9 times')).toBeTruthy();
    expect(within(screen.getByText('Bottlenecks').closest('li')!).getByText('1 time')).toBeTruthy();
    expect(screen.getByText('Of 14 things you watched or practised')).toBeTruthy();
    const width = (name: string) => screen.getByRole('img', { name }).querySelector<HTMLElement>('[data-range-fill]')?.style.width;
    expect([width('Early turns: 9 of 14'), width('Bottlenecks: 1 of 14')]).toEqual(['64.3%', '7.1%']);
  });

  it('draws attention as one bar split by theme, with what is left as Other', async () => {
    twin.value = reflection([{ key: 'AI chips', sharePct: 46 }, { key: 'Cybersecurity', sharePct: 22 }, { key: 'Power grid', sharePct: 12 }], 14);
    render(await TwinPage());
    const bar = screen.getByRole('img', { name: 'AI chips 46%, Cybersecurity 22%, Power grid 12%, Other 20%' });
    expect(Array.from(bar.querySelectorAll<HTMLElement>('[data-part]'), (part) => [part.dataset.part, part.style.flexGrow])).toEqual([['AI chips', '46'], ['Cybersecurity', '22'], ['Power grid', '12'], ['Other', '20']]);
    expect(within(screen.getByRole('list', { name: 'Themes in the bar' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['AI chips46%', 'Cybersecurity22%', 'Power grid12%', 'Other20%']);
  });

  it('says no count where no theme stands out', async () => {
    twin.value = reflection([], 5);
    render(await TwinPage());
    expect(screen.getByText('No one theme stands out yet')).toBeTruthy();
    expect(screen.queryByText(/things you watched or practised/)).toBeNull();
  });
});

describe('How you trade, with no profile to show', () => {
  const link = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

  it('says Lyra is still learning for a signed-in reader with little history, in the drawn words', async () => {
    twin.value = { ...reflection([], 2), hasEnoughData: false, observations: ['Watch a few names, build your watchlist, and paper-trade some setups.'] };
    render(await TwinPage());
    expect(screen.getByText('Lyra is still learning how you trade')).toBeTruthy();
    // How many it has is said; what it would read from two is not.
    expect(screen.getByText('2 things so far, and it takes 3.')).toBeTruthy();
    expect(screen.queryByText(/%|attention/)).toBeNull();
    expect(screen.queryByText(/paper-trade/)).toBeNull();
    expect(link('Add a name to watch')).toBe('/watchlist');
  });

  it('asks a guest to sign in, and does not read like an outage', async () => {
    render(await TwinPage());
    expect(screen.getByText('Sign in to see how you trade')).toBeTruthy();
    expect(link('Sign in')).toBe('/auth/login');
    expect(screen.queryByText(/unavailable|could not load/i)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Add a name to watch' })).toBeNull();
  });

  it('says the profile could not be read for a signed-in reader, with a way to try again and the two rows kept', async () => {
    twin.user = { id: 'reader-1' };
    render(await TwinPage());
    // Sentences joins the last words with a no-break space, so compare with whitespace folded.
    const said = screen.getByRole('alert').textContent!.replace(/\s+/g, ' ');
    expect(said).toContain('This could not be read just now.');
    expect(said).toContain('Nothing is shown from memory, and nothing here is a guess.');
    expect(link('Try again')).toBe('/twin');
    expect(screen.getByText('Change what you said').closest('a')!.getAttribute('href')).toBe('/onboarding?beat=profile&only=1');
    expect(screen.getByText('Delete this').closest('a')!.getAttribute('href')).toBe('/account/data');
    expect(screen.queryByText(/Sign in to see/)).toBeNull();
    expect(document.querySelector('[data-step-scale]')).toBeNull();
  });

  it('does not ask a reader to sign in when the sign-in check itself fails', async () => {
    twin.checkFails = true;
    render(await TwinPage());
    expect(screen.getByRole('alert').textContent).toContain('This could not be read just now.');
    expect(screen.queryByText(/Sign in to see/)).toBeNull();
  });

  it.each(['solo', 'demo'])('says profiles need an account on a site with none (%s)', async (mode) => {
    twin.mode = mode;
    twin.user = { id: 'never-asked' };
    render(await TwinPage());
    expect(screen.getByText('Trading profiles need an account')).toBeTruthy();
    expect(link('Add a name to watch')).toBe('/watchlist');
  });
});

