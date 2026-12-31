// @vitest-environment jsdom
/** The reader's own text size, read before the first paint: what each device gives body text, against what it gives by default. */
import { readFileSync } from 'node:fs';
import { Children, type ReactElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RootLayout from '@/app/layout';
import { TEXT_SIZE_SCRIPT } from '@/lib/text-size';

vi.mock('@/app/globals.css', () => ({}));

const root = document.documentElement;
/** What the device answers: `medium` for a browser, and Apple's body style where it has one. */
function device(medium: number, apple?: number) {
  vi.stubGlobal('CSS', { supports: () => apple !== undefined });
  let asked = '';
  const make = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    const made = make(tag);
    Object.defineProperty(made, 'style', { value: { set cssText(css: string) { asked = css; } } });
    return made;
  }) as typeof document.createElement);
  vi.stubGlobal('getComputedStyle', () => ({ fontSize: `${asked.includes('-apple-system-body') ? apple : medium}px` }));
}
const run = () => new Function(TEXT_SIZE_SCRIPT)();
const grown = () => (root.hasAttribute('data-larger-text') ? root.style.getPropertyValue('--lyra-phone-text') : null);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  root.removeAttribute('data-larger-text');
  root.style.removeProperty('--lyra-phone-text');
});

describe("the reader's own text size", () => {
  it.each([
    ['an iPhone as it comes', 16, 17, null],
    ['an iPhone two steps larger', 16, 21, '1.24'],
    ['an iPhone at its largest, held at twice the size', 16, 53, '2'],
    ['an iPhone set smaller', 16, 14, null],
    ['a Mac, whose body style is 13px', 16, 13, null],
    ['a browser as it comes', 16, undefined, null],
    ['a browser set to Large', 20, undefined, '1.25'],
    ['a browser set smaller', 12, undefined, null],
  ] as const)('%s', (_, medium, apple, expected) => {
    device(medium, apple);
    run();
    expect(grown()).toBe(expected);
    expect(root.querySelector(':scope > span')).toBeNull();
  });

  it('is read again when the reader comes back to the app', () => {
    device(16, 17);
    run();
    expect(grown()).toBeNull();
    vi.restoreAllMocks();
    device(16, 23);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(grown()).toBe('1.35');
  });

  it('leaves the page as it was when the size cannot be read', () => {
    vi.stubGlobal('getComputedStyle', () => { throw new Error('blocked'); });
    expect(run).not.toThrow();
    expect(grown()).toBeNull();
  });

  it('is read by the first thing every page runs, in its head, before anything is drawn', () => {
    const parts = (one: ReactElement<{ children?: ReactNode }>) => Children.toArray(one.props.children) as Array<ReactElement<{ children?: ReactNode; dangerouslySetInnerHTML?: { __html: string } }>>;
    const [head] = parts(RootLayout({ children: null }));
    const [first] = parts(head!);
    expect([head!.type, first!.type]).toEqual(['head', 'script']);
    device(20);
    new Function(first!.props.dangerouslySetInnerHTML!.__html)();
    expect(grown()).toBe('1.25');
  });

  // This one reads the stylesheet's words, and is listed for it in tests/source-text-tests.json: this test browser works
  // out no calc(), and one new rule without its guard would grow a page nobody has checked. tests/e2e/larger-text.e2e.ts
  // measures the words themselves, on marked pages and on one that is not.
  it('every rule that grows words is for marked pages only', () => {
    const css = readFileSync('src/app/globals.css', 'utf8');
    const growing = css.match(/^.*font-size: calc\([^;]*--lyra-text\)[^;]*;/gm) ?? [];
    expect(growing.length).toBeGreaterThan(15);
    for (const rule of growing) expect(rule).toContain(':where(html[data-larger-text] [data-follows-text])');
  });
});
