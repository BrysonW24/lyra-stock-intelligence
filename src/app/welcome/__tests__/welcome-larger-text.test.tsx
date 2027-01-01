// @vitest-environment jsdom
/** The welcome page follows the reader's text size: every rule it ships for larger words finds the part it is written for. */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WelcomePage from '@/app/welcome/page';
import { WELCOME_TEXT_CSS } from '@/app/welcome/welcome-text';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
// The account site asks its stored runs whether the rising names engine has run: no network in a test.
vi.mock('@/lib/emerging-winner/load', async (original) => ({ ...(await original<typeof import('@/lib/emerging-winner/load')>()), engineRunState: async () => 'ran' as const }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, prefetch: () => {} }),
  usePathname: () => '/welcome',
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

/** The marks the page's own rules look for, without the one every page shares. */
const MARKS = [...new Set([...WELCOME_TEXT_CSS.matchAll(/\[(data-[a-z-]+)\]/g)].map(([, mark]) => mark!))].filter((mark) => mark !== 'data-larger-text');

describe('the welcome page at a larger text size', () => {
  for (const site of ['Solo', 'the account site']) {
    it(`marks every part its rules name, on ${site}`, async () => {
      if (site !== 'Solo') {
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test');
      }
      const { container } = render(await WelcomePage());
      const page = container.querySelector('main[data-follows-text]');
      expect(page).not.toBeNull();
      expect(MARKS.length).toBeGreaterThan(8);
      expect(MARKS.filter((mark) => !page!.querySelector(`[${mark}]`))).toEqual([]);
      // A step of the day is its hour, its picture and what happens: the rules place the three by what they are.
      for (const step of page!.querySelectorAll('[data-day-step]')) expect([...step.children].map((part) => part.tagName)).toEqual(['SPAN', 'SPAN', 'B']);
    });
  }

  it('changes nothing at the usual size: every rule waits for the larger setting, or reads the size it gives', () => {
    const rules = WELCOME_TEXT_CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '').split('}').map((rule) => rule.split('{')).filter(([, body]) => body?.trim());
    expect(rules.length).toBeGreaterThan(20);
    for (const [who, body] of rules) if (!who!.includes('html[data-larger-text]')) expect(body).toMatch(/^\s*--lyra-text: min\(var\(--lyra-phone-text, 1\), [\d.]+\);\s*$/);
  });
});
