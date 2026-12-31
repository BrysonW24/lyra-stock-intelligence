// @vitest-environment jsdom
/**
 * Home on a phone, version 4 (founder, 31 Dec 2026). One column made a laptop's 17 cards a long scroll, with what moved
 * the reader's own portfolio eighth and the names they watch ninth. A phone now starts from its own shorter Home: their
 * money and their names first, then the ideas, and the tapes, the map and the other market cards one tap away in Customise.
 * A Home someone arranged is theirs and stays as saved, a laptop keeps every card, and the page as the server sends it
 * already shows a narrow screen the phone's Home, so nothing moves when the app starts.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandLayout } from '@/components/CommandLayout';
import { COMMAND_LAYOUT_KEY, HOME_WIDGETS, PHONE_HOME, defaultLayout, inPhoneOrder, loadCommandLayout, saveCommandLayout, waitsOnPhone } from '@/lib/command-layout';
import { SETUP_FIRST_DRAW_SCRIPT } from '@/lib/setup-first-draw';
import { installMemoryStorage } from '../../../tests/setup/memory-storage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }));

/** Home's cards in the page's own order (src/app/page.tsx): the ones on for a laptop, then two that wait in Customise. */
const PAGE = [
  'book', 'goal-cockpit', 'needs-you', 'setups', 'talked-about', 'markets-tape', 'market-map', 'moved', 'watching', 'telegram', 'world',
  'movers', 'new-this-week', 'themes-week', 'news-tape', 'coming-up', 'alerts', 'au-tape', 'scores', 'paper-bot',
];
const ON_A_PHONE = ['book', 'moved', 'needs-you', 'watching', 'setups', 'movers', 'coming-up', 'alerts', 'telegram'];
const WAITS = ['talked-about', 'markets-tape', 'market-map', 'world', 'new-this-week', 'themes-week', 'news-tape', 'au-tape'];
const sections = (ids: string[] = PAGE) => ids.map((id) => ({ id, node: <p>{`widget ${id}`}</p> }));
const drawn = (root: ParentNode = document) => [...root.querySelectorAll('[data-home-widgets] > [data-widget]')].map((cell) => cell.getAttribute('data-widget'));
const shown = (state: { order: string[]; hidden: string[] }) => state.order.filter((id) => !state.hidden.includes(id));

function screenWidth(wide: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: wide && query === '(min-width: 1100px)', addEventListener: () => {}, removeEventListener: () => {} }),
  });
}

beforeEach(() => {
  installMemoryStorage();
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Australia/Sydney' } as Intl.ResolvedDateTimeFormatOptions);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'matchMedia');
  document.documentElement.removeAttribute('data-setup');
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe("a phone's own Home, before the reader has chosen", () => {
  it('leads with their money and their names: what moved is second and the names they watch fourth', () => {
    expect(shown(defaultLayout(inPhoneOrder(PAGE), true, [], true))).toEqual(ON_A_PHONE);
  });

  it('keeps the goal card right under Your portfolio once there is a goal', () => {
    expect(shown(defaultLayout(inPhoneOrder(PAGE), true, ['goal-cockpit'], true)).slice(0, 3)).toEqual(['book', 'goal-cockpit', 'moved']);
  });

  it('leaves the tapes, the map and the other market cards in Customise, and nothing else', () => {
    expect(PAGE.filter(waitsOnPhone)).toEqual(WAITS);
    // Every card that is on for a laptop is either on a phone's Home or one of those.
    const onForALaptop = Object.keys(HOME_WIDGETS).filter((id) => HOME_WIDGETS[id]?.on);
    expect(onForALaptop.filter((id) => !PHONE_HOME.includes(id)).sort()).toEqual([...WAITS].sort());
    for (const id of PHONE_HOME) expect(HOME_WIDGETS[id], id).toBeTruthy();
  });

  it('still shows a card this module has never heard of, after its own', () => {
    expect(shown(defaultLayout(inPhoneOrder(['book', 'a-new-card', 'markets-tape', 'moved']), false, [], true))).toEqual(['book', 'moved', 'a-new-card']);
  });

  it('leaves a laptop every card, in the page order', () => {
    expect(shown(defaultLayout(PAGE, true))).toEqual(PAGE.filter((id) => HOME_WIDGETS[id]?.on));
    expect(shown(loadCommandLayout(PAGE, true))).toEqual(PAGE.filter((id) => HOME_WIDGETS[id]?.on));
  });

  it('reads a saved Home as it was saved, on a phone too', () => {
    const mine = { order: ['markets-tape', 'book', 'world'], hidden: PAGE.filter((id) => !['markets-tape', 'book', 'world'].includes(id)) };
    saveCommandLayout({ order: [...mine.order, ...mine.hidden], hidden: mine.hidden });
    expect(shown(loadCommandLayout(inPhoneOrder(PAGE), true, [], true))).toEqual(mine.order);
  });
});

describe('Home drawn on a phone', () => {
  it('draws the phone cards in the phone order, and lists the rest to add', async () => {
    screenWidth(false);
    render(<CommandLayout sections={sections()} />);
    await waitFor(() => expect(drawn()).toEqual(ON_A_PHONE));
    fireEvent.click(screen.getByText('Customise'));
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect([...dialog.querySelectorAll('[data-on-widget]')].map((row) => row.getAttribute('data-on-widget'))).toEqual(ON_A_PHONE);
    for (const id of WAITS) expect(dialog.querySelector(`[data-off-widget="${id}"]`), id).not.toBeNull();
  });

  it('puts a card back on Home with one press, and keeps that as their own', async () => {
    screenWidth(false);
    render(<CommandLayout sections={sections()} />);
    await waitFor(() => expect(drawn()).toEqual(ON_A_PHONE));
    fireEvent.click(screen.getByText('Customise'));
    fireEvent.click(document.querySelector('[role="dialog"] button[aria-label="Add Markets tape"]') as HTMLButtonElement);
    expect(drawn()).toEqual([...ON_A_PHONE, 'markets-tape']);
    const kept = JSON.parse(window.localStorage.getItem(COMMAND_LAYOUT_KEY) ?? 'null');
    expect(kept.hidden).not.toContain('markets-tape');
    expect(kept.bookFirst).toBe(true);
  });

  it('keeps a Home someone arranged, card for card', async () => {
    screenWidth(false);
    const mine = ['markets-tape', 'book', 'world'];
    window.localStorage.setItem(COMMAND_LAYOUT_KEY, JSON.stringify({ order: mine, hidden: PAGE.filter((id) => !mine.includes(id)), seen: PAGE, bookFirst: true }));
    render(<CommandLayout sections={sections()} />);
    await waitFor(() => expect(drawn()).toEqual(mine));
  });

  it('leaves a visitor on the sample every card, in the order Look around was given', async () => {
    screenWidth(false);
    render(<CommandLayout guestWatchFirst sections={sections()} />);
    await waitFor(() => expect(drawn().slice(0, 3)).toEqual(['book', 'watching', 'moved']));
    expect(drawn()).toContain('markets-tape');
    expect(drawn()).toContain('news-tape');
  });

  it('leaves a laptop every card', async () => {
    screenWidth(true);
    render(<CommandLayout sections={sections()} />);
    const all = () => [...document.querySelectorAll('[data-home-widgets] [data-widget]')].map((cell) => cell.getAttribute('data-widget'));
    // The Australia tape joins once the app starts, for a reader in Australia.
    await waitFor(() => expect(all()).toContain('au-tape'));
    for (const id of [...ON_A_PHONE, ...WAITS]) expect(all(), id).toContain(id);
  });
});

describe('the page as the server sends it, before the width is known', () => {
  const css = readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /** The real stylesheet's rules for a phone's first drawing, as a narrow screen applies them. */
  const rules = (css.match(/[^{}]+\{[^{}]*\}/g) ?? []).filter((rule) => rule.includes('data-phone-first')).join('\n');
  const at = (cell: Element) => Number(/--phone-at:\s*(\d+)/.exec(cell.getAttribute('style') ?? '')?.[1] ?? 0);
  /** What a narrow screen shows from the sent page: the cards the rules leave, in the order the rules give. */
  function firstDrawing(page: Element) {
    return [...page.querySelectorAll('[data-home-widgets] > [data-widget]')]
      .filter((cell) => getComputedStyle(cell).display !== 'none')
      .sort((a, b) => at(a) - at(b))
      .map((cell) => cell.getAttribute('data-widget'));
  }
  function send(layout: ReactElement) {
    const page = document.createElement('div');
    document.body.append(page);
    page.innerHTML = renderToString(layout);
    return page;
  }
  beforeEach(() => {
    const style = document.createElement('style');
    style.textContent = rules;
    document.head.append(style);
  });

  // This one reads the stylesheet's words, and is listed for it in tests/source-text-tests.json. The tests below run
  // these rules with their width taken off, because this test browser applies no width: nothing else here holds them
  // to narrow screens. In a real browser, "Home holds still" at 1280 goes red if a laptop is given them.
  it('has the rules, for narrow screens only', () => {
    expect(rules).toContain("[data-phone-first='off']");
    expect(rules).toContain("[data-phone-first='on']");
    expect(css).toMatch(/@media \(max-width: 1099\.98px\) \{\s*html:not\(\[data-setup~='own-home'\]\) \[data-phone-first='off'\]/);
  });

  it('shows a narrow screen exactly the Home the app then draws, so nothing moves', async () => {
    for (const alsoOn of [[], ['goal-cockpit']] as string[][]) {
      const page = send(<CommandLayout sections={sections()} alsoOn={alsoOn} />);
      // Every card a laptop needs is in the page: the same HTML serves both.
      expect(drawn(page)).toEqual(PAGE.filter((id) => HOME_WIDGETS[id]?.on === true || alsoOn.includes(id)));
      const first = firstDrawing(page);
      page.remove();
      screenWidth(false);
      render(<CommandLayout sections={sections()} alsoOn={alsoOn} />);
      // The Australia tape waits in Customise on a phone, so a reader in Australia is shown the same as the page sent.
      await waitFor(() => expect(drawn()).toEqual(first));
      expect(first).toEqual(alsoOn.length ? ['book', 'goal-cockpit', ...ON_A_PHONE.slice(1)] : ON_A_PHONE);
      cleanup();
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('puts no mark on a page sent for a laptop, or on a visitor’s sample', () => {
    expect(send(<CommandLayout sections={sections()} startWide />).querySelector('[data-phone-first]')).toBeNull();
    expect(send(<CommandLayout sections={sections()} guestWatchFirst />).querySelector('[data-phone-first]')).toBeNull();
  });

  it('drops the marks once the app has read the screen', async () => {
    screenWidth(false);
    render(<CommandLayout sections={sections()} />);
    await waitFor(() => expect(drawn()).toEqual(ON_A_PHONE));
    expect(document.querySelector('[data-phone-first]')).toBeNull();
  });

  describe('a device that keeps its own Home is left as sent', () => {
    const words = () => {
      document.documentElement.removeAttribute('data-setup');
      new Function(SETUP_FIRST_DRAW_SCRIPT)();
      return (document.documentElement.getAttribute('data-setup') ?? '').split(' ');
    };
    const OLD_DEFAULT = ['markets-tape', 'book', 'needs-you', 'watching', 'telegram', 'setups', 'movers', 'news-tape', 'coming-up', 'alerts', 'au-tape'];

    it('says so before the first drawing, and the rules then stand aside', () => {
      saveCommandLayout({ order: PAGE, hidden: ['moved'] });
      expect(words()).toContain('own-home');
      const page = send(<CommandLayout sections={sections()} />);
      // As sent: the laptop's cards in the page order, which is what the app is about to replace with their own.
      expect(firstDrawing(page)).toContain('markets-tape');
    });

    it('says nothing for a device that keeps none, or keeps only Lyra’s old default', () => {
      expect(words()).not.toContain('own-home');
      window.localStorage.setItem(COMMAND_LAYOUT_KEY, JSON.stringify({ order: OLD_DEFAULT, hidden: [], seen: OLD_DEFAULT }));
      expect(words()).not.toContain('own-home');
      // The app agrees: that saved order is nobody's choice, so a phone gets its own Home.
      expect(shown(loadCommandLayout(inPhoneOrder(PAGE), true, [], true))).toEqual(ON_A_PHONE);
    });

    it('counts an order saved before 24 Dec that is not the old default', () => {
      window.localStorage.setItem(COMMAND_LAYOUT_KEY, JSON.stringify({ order: ['watching', 'book', 'markets-tape'], hidden: [], seen: ['watching', 'book', 'markets-tape'] }));
      expect(words()).toContain('own-home');
    });

    it('is not thrown by something unreadable in its place', () => {
      window.localStorage.setItem(COMMAND_LAYOUT_KEY, '"not a layout"');
      expect(words()).not.toContain('own-home');
      window.localStorage.setItem(COMMAND_LAYOUT_KEY, '{');
      expect(words()).not.toContain('own-home');
    });
  });
});
