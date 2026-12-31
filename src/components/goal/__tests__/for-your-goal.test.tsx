/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForYourGoal, ForYourGoalLoading, GoalNotRead, SetAGoalRow } from '@/components/goal/ForYourGoal';
import { IdeaEvidence } from '@/components/chat/IdeaEvidence';
import type { GoalSize } from '@/lib/goal-size';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));
afterEach(cleanup);

const size: GoalSize = {
  symbol: 'VRT', cash: 5_000, currency: 'AUD', sharePct: 5.47, holds: false, limit: { pct: 15, own: true },
  fall: { pct: 21, source: 'The worst of 212 setups like it, over 20 trading days.', dropPct: 1.1, limitPct: 20, limitUnread: false, path: 'That fall leaves you A$1,250 ahead of your path.' },
};
const text = () => document.body.textContent ?? '';
const marks = () => [...document.querySelectorAll<HTMLElement>('[data-range-mark]')].map((mark) => mark.style.left);

describe('For your goal on the stock page', () => {
  it('draws both bars with the limit half way, the path, and the way to the limits', () => {
    render(<ForYourGoal size={size} />);
    expect(screen.getByRole('heading', { name: 'For your goal' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Your A$5,000 cash in this share: 5.5% of everything you have, against your limit of 15%.' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'If it fell 21%: 1.1% off everything you have, against your limit of 20%.' })).toBeTruthy();
    expect(marks()).toEqual(['50%', '50%']);
    expect(screen.getByText('The worst of 212 setups like it, over 20 trading days.')).toBeTruthy();
    expect(screen.getByText('This counts from today.')).toBeTruthy();
    expect(screen.getByText('Your limit counts from your high.')).toBeTruthy();
    expect(text()).toContain('That fall leaves you A$1,250 ahead of your path.');
    expect(text()).toContain('Past results do not predict the next one.');
    expect(screen.getByRole('link', { name: /Your limits/ }).getAttribute('href')).toBe('/goal/limits');
  });

  it("marks no limit on a fall they never set, and says whose the share limit is", () => {
    render(<ForYourGoal size={{ ...size, limit: { pct: 20, own: false }, fall: { ...size.fall!, limitPct: null } }} />);
    expect(marks()).toEqual(['50%']);
    expect(text()).toContain("Lyra's 20%, until you set yours");
    // With no limit of theirs on a fall there is nothing to tell apart.
    expect(text()).not.toContain('counts from');
  });

  it('says so where no past fall was read, and nothing of past results', () => {
    render(<ForYourGoal size={{ ...size, fall: null }} />);
    expect(text()).toContain('Lyra has no past fall to show for this share.');
    expect(text()).not.toContain('Past results');
    expect(marks()).toEqual(['50%']);
  });

  it('says a limit that was not read is not read', () => {
    render(<ForYourGoal size={{ ...size, fall: { ...size.fall!, limitPct: null, limitUnread: true } }} />);
    expect(text()).toContain('Your limit on a fall could not be read just now.');
  });

  it('says why where the sums are not made, with somewhere to go, and shows no figure', () => {
    for (const [why, words, href] of [
      ['no_cash', 'No cash is saved.', '/onboarding?beat=capital&only=1'],
      ['no_currency', 'No currency is saved.', '/onboarding?beat=capital&only=1'],
      ['not_whole', 'One of your holdings has no value yet.', '/holdings'],
    ] as const) {
      render(<ForYourGoal size={why} />);
      expect(text()).toContain(words);
      expect(screen.getByRole('link').getAttribute('href')).toBe(href);
      expect(text()).not.toMatch(/\d%/);
      cleanup();
    }
  });

  it('names what could not be read, says the rest is right, and can be tried again', () => {
    render(<><ForYourGoal size="unread" /><GoalNotRead /></>);
    expect(text()).toContain('Your cash and limits could not be read just now.');
    expect(text()).toContain('Your goal could not be read just now.');
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(2);
  });

  it('says what it is reading, and with no goal is one quiet row', () => {
    render(<ForYourGoalLoading />);
    expect(screen.getByRole('status').textContent).toBe('Reading your goal and limits');
    // The way to the limits waits for nothing.
    expect(screen.getByRole('link', { name: /Your limits/ }).getAttribute('href')).toBe('/goal/limits');
    cleanup();
    render(<SetAGoalRow />);
    expect(screen.getByRole('link', { name: /Set a goal/ }).getAttribute('href')).toBe('/goal/set');
    expect(document.querySelector('[data-range-bar]')).toBeNull();
  });
});

describe("the same part in Ask's answer", () => {
  const idea = { symbol: 'VRT', company: 'Vertiv', price: 'US$120.00', move: { text: 'Flat', tone: 'flat' as const }, groups: [], note: [] };

  it('draws the same bars, and nothing of a goal without one', () => {
    render(<ul><IdeaEvidence idea={{ ...idea, goal: size }} /></ul>);
    expect(text()).toContain('For your goal');
    expect(marks()).toEqual(['50%', '50%']);
    expect(screen.getByRole('link', { name: /Your limits/ })).toBeTruthy();
    cleanup();
    render(<ul><IdeaEvidence idea={idea} /></ul>);
    expect(text()).not.toContain('For your goal');
  });
});
