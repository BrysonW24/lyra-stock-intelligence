// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on the Connections map: the kind chosen and the name tapped. An opened name is an
 * entry of its own in the browser's history, so the choices are put on it too. "Back" is the page mounted again on the
 * same entry, and "a link" is a new entry, as in back-keeps-choice.test.tsx. The map is the example one, which says so.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let inv: string | null = null;
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {} }),
  usePathname: () => '/graph',
  useSearchParams: () => new URLSearchParams(inv ? { inv } : {}),
}));
vi.mock('@/lib/ticker-logos', async (original) => ({ ...(await original<typeof import('@/lib/ticker-logos')>()), tickerLogoSources: () => [] }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => ({}) }));

import { InvestigationGraph } from '@/components/findings/InvestigationGraph';

beforeEach(() => window.history.replaceState(null, '', '/graph'));
afterEach(() => {
  cleanup();
  inv = null;
  window.history.replaceState(null, '', '/');
});

const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;
const followALink = () => window.history.pushState({ __NA: true }, '', window.location.href);
/** What Next does when the address changes: the page reads the new `inv` and is drawn again. */
const readAddress = () => { inv = new URLSearchParams(window.location.search).get('inv'); };
const words = (node: Element) => (node.textContent ?? '').replace(/\u00a0/g, ' ');
const selected = () => screen.getByRole('region', { name: 'Selected name' });
const onMap = (id: string) => document.querySelector(`svg g[data-node="${id}"]`)!;
const chip = (name: string | RegExp) => within(screen.getByRole('group', { name: 'Show names by kind' })).getByRole('button', { name });
const pressed = (name: string | RegExp) => chip(name).getAttribute('aria-pressed') === 'true';
const CHOSEN = { 'graph.kind': 'company', 'graph.picked': 'XVOX1' };

describe('The Connections map, on Back', () => {
  it('keeps the kind chosen and the name tapped, and opens as usual from a link', () => {
    render(<InvestigationGraph />);
    expect(pressed(/^All \d+$/)).toBe(true);
    expect(words(selected())).toContain('XORB1 touches');
    fireEvent.click(chip('Companies'));
    fireEvent.click(onMap('XVOX1'));
    expect(kept()).toEqual(CHOSEN);

    cleanup();
    render(<InvestigationGraph />);
    expect(pressed('Companies')).toBe(true);
    expect(words(selected())).toContain('XVOX1 touches');

    cleanup();
    followALink();
    render(<InvestigationGraph />);
    expect(pressed(/^All \d+$/)).toBe(true);
    expect(words(selected())).toContain('XORB1 touches');
  });

  it('puts the choices on an opened name’s own entry, and Back from there finds them on the map', async () => {
    const page = render(<InvestigationGraph />);
    fireEvent.click(chip('Companies'));
    fireEvent.click(onMap('XVOX1'));
    fireEvent.click(within(selected()).getByRole('button'));
    expect(window.location.search).toContain('XVOX1');
    readAddress();
    page.rerender(<InvestigationGraph />);
    // The opened name's entry: it was pushed with nothing on it, and now holds the choices.
    expect(window.history.state).toEqual({ lyraKept: CHOSEN });

    // Back to the opened name from a company's page: the name is open, as the address says.
    cleanup();
    render(<InvestigationGraph />);
    expect(words(screen.getByRole('heading', { level: 1 }).parentElement!)).toContain('Example Voice Systems');

    // Its own Back: the map, with the kind and the name as they were left.
    await act(async () => {
      const there = new Promise((done) => window.addEventListener('popstate', done, { once: true }));
      window.history.back();
      await there;
    });
    expect(window.location.search).toBe('');
    expect(window.history.state).toEqual({ lyraKept: CHOSEN });
    cleanup();
    readAddress();
    render(<InvestigationGraph />);
    expect(pressed('Companies')).toBe(true);
    expect(words(selected())).toContain('XVOX1 touches');
  });

  it('goes back to every kind, and keeps that, when a name of another kind is tapped', () => {
    render(<InvestigationGraph />);
    fireEvent.click(chip('Companies'));
    fireEvent.click(onMap('theme:ai-voice'));
    expect(kept()).toEqual({ 'graph.kind': 'all', 'graph.picked': 'theme:ai-voice' });

    cleanup();
    render(<InvestigationGraph />);
    expect(pressed(/^All \d+$/)).toBe(true);
    expect(words(selected())).toContain('AI voice infrastructure touches');
  });

  it('ignores a kept kind and a kept name that are not on the map', () => {
    window.history.replaceState({ lyraKept: { 'graph.kind': 'toString', 'graph.picked': 'constructor' } }, '', '/graph');
    render(<InvestigationGraph />);
    expect(pressed(/^All \d+$/)).toBe(true);
    expect(words(selected())).toContain('XORB1 touches');
  });
});
