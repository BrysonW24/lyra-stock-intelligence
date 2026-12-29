import { describe, expect, it } from 'vitest';
import { themePublication } from '../ThemeDossier';

describe('theme evidence publication link', () => {
  it('accepts a dated public HTTPS publication', () => {
    expect(themePublication('https://example.com/press/story', '2026-12-29')).toBe('https://example.com/press/story');
  });
  it.each([
    ['https://example.com/story', undefined], [undefined, '2026-12-29'],
    ['http://example.com/story', '2026-12-29'], ['https://localhost/story', '2026-12-29'],
    ['https://192.168.1.2/story', '2026-12-29'], ['https://example.com/story', '2026-02-30'],
  ])('hides incomplete, private or invalid provenance', (url, day) => {
    expect(themePublication(url, day)).toBeNull();
  });
});
