// @vitest-environment jsdom
/** Every capital news row opens the page it was read from, on Themes and inside a theme. */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeDossier } from '@/components/themes/ThemeDossier';
import { ThemeRadar } from '@/components/themes/ThemeRadar';
import { capitalEventSource, getCapitalEvents, getThemes, type CapitalEvent } from '@/lib/world-radar';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/themes', useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  window.history.replaceState(null, '');
  installMemoryStorage();
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The one news row that tells this story. It sits in a closed row, so it is read as hidden. */
const rowOf = (event: CapitalEvent) => screen.getByText(event.summary).closest('li') as HTMLElement;
function expectOpensItsSource(event: CapitalEvent) {
  const link = within(rowOf(event)).getByRole('link', { hidden: true });
  expect(link.getAttribute('href'), event.id).toBe(new URL(event.sourceUrl).toString());
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toContain('noopener');
  expect(link.textContent).toContain(capitalEventSource(event));
}
function dossier(slug: string, events: CapitalEvent[]) {
  render(<ThemeDossier theme={getThemes().find((theme) => theme.slug === slug)!} nodes={[]} companies={[]} events={events} investors={[]} />);
}
async function radar(newest: CapitalEvent[]) {
  const view = render(<div />);
  await act(async () => view.rerender(<ThemeRadar themes={getThemes()} day={Promise.resolve(null)} newest={newest} />));
}

describe('capital news and its source', () => {
  it.each(getThemes().map(({ slug }) => slug))('every row inside %s opens its own source', (slug) => {
    const events = getCapitalEvents(slug);
    expect(events.length).toBeGreaterThan(0);
    dossier(slug, events);
    for (const event of events) expectOpensItsSource(event);
  });

  it('every row shown on Themes opens its own source', async () => {
    const events = getCapitalEvents().slice(0, 2);
    expect(events).toHaveLength(2);
    await radar(events);
    for (const event of events) expectOpensItsSource(event);
  });

  it.each([undefined, 'javascript:alert(1)'])('a row whose stored address is %s names its source and says no link is stored', async (sourceUrl) => {
    const event = { ...getCapitalEvents('power-grid')[0]!, sourceUrl } as CapitalEvent;
    const check = () => {
      expect(within(rowOf(event)).queryByRole('link', { hidden: true })).toBeNull();
      expect(rowOf(event).textContent).toContain(`Source: ${capitalEventSource(event)} (no link stored)`);
    };
    dossier('power-grid', [event]);
    check();
    cleanup();
    await radar([event]);
    check();
  });
});
