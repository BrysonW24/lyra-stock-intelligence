import { describe, expect, it } from 'vitest';
import { getThemeCompanies } from '@/lib/world-radar';
import { themePublication } from '../ThemeDossier';

describe('theme evidence publication link', () => {
  it('accepts a dated public HTTPS publication', () => {
    expect(themePublication('https://www.sec.gov/press/story', '2026-12-29')).toBe('https://www.sec.gov/press/story');
  });
  it('rejects an impossible or future publication while retaining a dated later source', () => {
    expect(themePublication('https://www.sec.gov/press/story', '2026-02-30')).toBeNull();
    expect(themePublication('https://www.sec.gov/press/story', '2099-01-01')).toBeNull();
    expect(themePublication('https://www.sec.gov/press/story', '2026-07-20')).toBe('https://www.sec.gov/press/story');
    expect(themePublication('https://www.sec.gov/', '2026-07-20')).toBeNull();
    expect(themePublication('https://www.sec.gov/press/story', undefined)).toBeNull();
  });
  it('offers a working link format for every company with a citation', () => {
    const companies = getThemeCompanies().filter((c) => c.sourceUrl || c.sourceDate);
    expect(companies.length).toBeGreaterThan(0);
    for (const c of companies) expect(themePublication(c.sourceUrl, c.sourceDate), c.symbol).toBeTruthy();
  });
  it.each([
    ['https://172.16.0.1/story', '2026-12-29'],
    ['https://169.254.1.1/story', '2026-12-29'],
    ['https://www.sec.gov.example.com/story', '2026-12-29'],
    ['https://account@www.sec.gov/story', '2026-12-29'],
    ['https://www.sec.gov/story', '2026-02-30'],
    ['https://www.sec.gov/', '2026-12-29'],
    ['https://example.com/story', undefined], [undefined, '2026-12-29'],
    ['http://example.com/story', '2026-12-29'], ['https://localhost/story', '2026-12-29'],
    ['https://192.168.1.2/story', '2026-12-29'], ['https://example.com/story', '2026-02-30'],
  ])('hides incomplete, private or invalid provenance', (url, day) => {
    expect(themePublication(url, day)).toBeNull();
  });
});
