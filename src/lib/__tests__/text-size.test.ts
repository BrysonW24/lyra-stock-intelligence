// @vitest-environment jsdom
/** The reader's own text size, read before the first paint: what each device gives body text, against what it gives by default. */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEXT_SIZE_SCRIPT } from '@/lib/text-size';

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

  it('runs before the first paint, and only marked pages grow', () => {
    expect(readFileSync('src/app/layout.tsx', 'utf8')).toMatch(/__html: THEME_INIT_SCRIPT \+ TEXT_SIZE_SCRIPT/);
    const css = readFileSync('src/app/globals.css', 'utf8');
    const growing = css.match(/^.*font-size: calc\([^;]*--lyra-text\)[^;]*;/gm) ?? [];
    expect(growing.length).toBeGreaterThan(15);
    for (const rule of growing) expect(rule).toContain(':where(html[data-larger-text] [data-follows-text])');
  });

  it('lets what is typed on a phone grow, and never drops it under the 16px that stops an iPhone zooming', () => {
    const css = readFileSync('src/app/globals.css', 'utf8');
    expect(css).toMatch(/@media \(pointer: coarse\) \{[^@]*textarea \{\s*font-size: max\(16px, 16px \* var\(--lyra-text, 1\)\) !important;/);
  });
});
