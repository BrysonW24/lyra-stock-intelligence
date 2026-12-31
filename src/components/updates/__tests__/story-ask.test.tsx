// @vitest-environment jsdom
/**
 * "Ask about this" on Updates' "Where sources agree" (v4-10): one tap to Ask about the first of the reader's names the
 * card speaks of. That card names only names the reader holds or watches, so the row is for a signed-in account, and
 * only for a name the scan reads: Ask has a row for no other.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Fact, Story } from '@/lib/market-story/types';

const sent = vi.hoisted(() => vi.fn());
const at = vi.hoisted(() => ({ story: null as unknown }));
vi.mock('@/lib/launcher-events', async (original) => ({ ...(await original<typeof import('@/lib/launcher-events')>()), openLauncher: sent }));
vi.mock('@/lib/market-story/compose', () => ({ composeStory: () => at.story }));

import { askAgreed } from '@/components/chat/card-questions';
import { agreedNames, StoryParts, StoryPartsView } from '@/components/updates/StoryParts';
import { demoDashboardData } from '@/lib/demo-data';
import { signalsForStory } from '@/lib/market-story/load';

afterEach(() => {
  cleanup();
  sent.mockClear();
  vi.unstubAllGlobals();
});

type Page = Parameters<typeof askAgreed>[0];
const account: Page = { mode: 'supabase' };
const visitor: Page = { mode: 'supabase', lookAround: true };
const solo: Page = { mode: 'solo' };
const demo: Page = { mode: 'demo' };
const scan = [{ symbol: 'AAA' }, { symbol: 'BBB' }];

const fact = (over: Partial<Fact> & Pick<Fact, 'id' | 'text'>): Fact => ({
  kind: 'crossover', beat: 'agree', values: { count: 2 }, observedAt: '2026-12-23T00:00:00Z', source: { name: 'A source', url: null }, symbols: [], ...over,
});
const story = (agree: Fact[]): Story => ({
  generatedAt: '2026-12-23T11:03:00Z', timeZone: 'Australia/Sydney', sources: [], sourceCount: 0, notes: [], enough: true,
  beats: [{ beat: 'agree', facts: agree, emptyNote: 'None yet.' }, { beat: 'next', facts: [], emptyNote: 'Nothing dated yet.' }],
});
const theme = fact({ id: 'theme', text: '2 sources active on AI chips.' });
const onAaa = fact({ id: 'aaa', text: '2 sources active on AAA.', symbols: ['AAA'] });
const onZzz = fact({ id: 'zzz', text: '3 sources active on ZZZ.', symbols: ['ZZZ'] });

describe('the question on Where sources agree', () => {
  it('asks what is happening with the first name on the card that the scan reads', () => {
    expect(askAgreed(account, ['AAA', 'BBB'], scan)).toEqual({ card: 'Where sources agree', question: 'What is happening with AAA?', about: 'AAA' });
    // ZZZ is outside the scan, so Ask has no row for it: the next name is asked about.
    expect(askAgreed(account, ['ZZZ', 'BBB'], scan)?.question).toBe('What is happening with BBB?');
  });

  it('asks nothing when the card names no stock the scan reads', () => {
    expect(askAgreed(account, [], scan)).toBeNull();
    expect(askAgreed(account, ['ZZZ'], scan)).toBeNull();
    expect(askAgreed(account, ['AAA'], [])).toBeNull();
  });

  it('asks nothing about a name with no new price while the rest of the scan has one, as Portfolio and Watchlist do not', () => {
    expect(askAgreed(account, ['AAA'], [{ symbol: 'AAA', late: true }])).toBeNull();
    // The next name on the card has a new price, so it is the one asked about.
    expect(askAgreed(account, ['AAA', 'BBB'], [{ symbol: 'AAA', late: true }, { symbol: 'BBB' }])?.question).toBe('What is happening with BBB?');
  });

  it('is told which names are late by the story\'s own rows', () => {
    const row = demoDashboardData.signals[0]!;
    const [late, onTime] = signalsForStory({ ...demoDashboardData, signals: [{ ...row, symbol: 'AAA', late: true }, { ...row, symbol: 'BBB' }] });
    expect(late).toMatchObject({ symbol: 'AAA', late: true });
    expect(onTime).not.toHaveProperty('late');
  });

  it('is only for a signed-in account: the names on the card are the reader\'s own', () => {
    for (const page of [visitor, solo, demo]) expect(askAgreed(page, ['AAA'], scan)).toBeNull();
  });

  it('reads the names from the card\'s own lines, in order, and none from a line about a theme', () => {
    expect(agreedNames(story([theme, onZzz, onAaa]))).toEqual(['ZZZ', 'AAA']);
    expect(agreedNames(story([theme]))).toEqual([]);
  });
});

describe('the card', () => {
  const ask = { card: 'Where sources agree', question: 'What is happening with AAA?', about: 'AAA' };

  it('ends with the question and hands it to Ask', () => {
    render(<StoryPartsView story={story([onAaa])} today="2026-12-24" ask={ask} />);
    const card = screen.getByRole('region', { name: 'Where sources agree' });
    const row = card.querySelector('[data-card-ask]') as HTMLElement;
    expect(row.textContent).toBe('Ask about thisWhat is happening with AAA?');
    expect(card.lastElementChild).toBe(row);
    fireEvent.click(within(row).getByRole('button'));
    expect(sent).toHaveBeenCalledWith('chat', ask);
    // What is next has no question of its own.
    expect(screen.getByRole('region', { name: 'What is next' }).querySelector('[data-card-ask]')).toBeNull();
  });

  it('has no row with no question', () => {
    render(<StoryPartsView story={story([onAaa])} today="2026-12-24" />);
    expect(document.querySelector('[data-card-ask]')).toBeNull();
  });
});

describe('the two parts, read from the story', () => {
  const answer = (signals: { symbol: string; late?: true }[]) =>
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ now: '2026-12-23T11:03:00Z', mode: 'supabase', signals, held: ['AAA'], watched: [] })));
  const drawn = () => waitFor(() => expect(screen.getByRole('region', { name: 'Where sources agree' }).textContent).toContain('2 sources active on AAA.'));

  it('asks about a name of the account\'s that the scan reads', async () => {
    at.story = story([onAaa]);
    answer([{ symbol: 'AAA' }]);
    render(<StoryParts page={account} />);
    await drawn();
    expect(document.querySelector('[data-card-ask]')!.textContent).toBe('Ask about thisWhat is happening with AAA?');
  });

  it('asks nothing for a visitor, for a name outside the scan, for one with a late price, or where it is not told whose page it is', async () => {
    at.story = story([onAaa]);
    for (const [page, signals] of [[visitor, [{ symbol: 'AAA' }]], [account, []], [account, [{ symbol: 'AAA', late: true }]], [undefined, [{ symbol: 'AAA' }]]] as const) {
      answer([...signals]);
      const { unmount } = render(<StoryParts page={page} />);
      await drawn();
      expect(document.querySelector('[data-card-ask]')).toBeNull();
      unmount();
    }
  });
});
