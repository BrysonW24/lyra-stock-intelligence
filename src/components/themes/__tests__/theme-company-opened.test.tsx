// @vitest-environment jsdom
/** A company opened inside a theme leads to its stock page when Lyra scans it, and says everything in plain words. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/themes', useSearchParams: () => new URLSearchParams() }));

import { ThemeDossier } from '@/components/themes/ThemeDossier';
import type { TickerPageState } from '@/lib/scan-coverage';
import { STRONG_SCORE } from '@/lib/score-bands';
import { getThemeCompanies, getThemes, scoreCompany, STATE_WORDS, type ScoredCompany, type ThemeCompany } from '@/lib/world-radar';

afterEach(cleanup);

const theme = getThemes().find((t) => t.slug === 'power-grid')!;
const company = (patch: Partial<ThemeCompany> = {}): ScoredCompany => {
  const base: ThemeCompany = {
    symbol: 'ZZGRID', name: 'Zed Grid', theme: 'power-grid', nodes: [], sizeBucket: 'mid', exposure: 'direct', whyItMatters: 'It makes switches.',
    evidence: 55, evidenceSummary: 'Two signed orders.', financialQuality: 61, liquidity: 47, crowding: 36, hypeRisk: 36, dilutionRisk: 36, risks: ['One large customer'], ...patch,
  };
  return { ...base, score: scoreCompany(base, undefined, []) };
};
/** The theme with one company, opened. */
function open(one: ScoredCompany, tickerPages?: Record<string, TickerPageState>) {
  // A fresh visit: what was open is kept with the page's place in the history.
  window.history.replaceState(null, '');
  render(<ThemeDossier theme={theme} nodes={[]} companies={[one]} events={[]} investors={[]} tickerPages={tickerPages} />);
  const row = within(screen.getByRole('region', { name: 'Top companies' })).getByRole('button');
  fireEvent.click(row);
  return row.nextElementSibling as HTMLElement;
}
/** The figure beside a name. */
const beside = (opened: HTMLElement, label: string) => within(opened).getByText(label).nextElementSibling?.textContent;

describe('a company opened inside a theme', () => {
  it('shows the narrower supplier role for Howmet in the combined defence and drone theme', () => {
    const howmet = getThemeCompanies('defence-drones').find((c) => c.symbol === 'HWM');
    expect(howmet).toBeDefined();
    const opened = open(company(howmet));
    expect(beside(opened, 'Tie to the theme')).toBe('Defence aircraft parts supplier. No drone contract confirmed.');
  });

  it('opens the stock page of a company Lyra scans, its symbol made safe for an address', () => {
    expect(within(open(company(), { ZZGRID: 'scanned' })).getByRole('link', { name: 'Open ZZGRID' }).getAttribute('href')).toBe('/tickers/ZZGRID');
    cleanup();
    expect(within(open(company({ symbol: 'ZZ/B' }), { 'ZZ/B': 'scanned' })).getByRole('link', { name: 'Open ZZ/B' }).getAttribute('href')).toBe('/tickers/ZZ%2FB');
  });

  it('distinguishes post-research, earlier and undated theme publications', () => {
    const later = open(company({ sourceUrl: 'https://www.sec.gov/press/story', sourceDate: '2026-07-20' }));
    expect(later.textContent).toContain('Original publication · 20 July 2026');
    expect(later.textContent).toContain('Published after Lyra’s June 2026 role assessment. Review this later source separately.');
    cleanup();
    const earlier = open(company({ sourceUrl: 'https://www.sec.gov/press/story', sourceDate: '2026-05-20' }));
    expect(earlier.textContent).toContain('Original publication · 20 May 2026');
    expect(earlier.textContent).not.toContain('Published after Lyra');
    cleanup();
    const undated = open(company({ sourceUrl: 'https://www.sec.gov/press/story' }));
    expect(undated.textContent).toContain('Lyra assessed this role in June 2026.');
    expect(within(undated).queryByRole('link', { name: /Read original publication/ })).toBeNull();
    expect(undated.textContent).not.toContain('Published after Lyra');
  });

  it('keeps authored and original dates distinct even when publication follows the research', () => {
    const later = open(company({ sourceUrl: 'https://www.sec.gov/press/story', sourceDate: '2026-12-29' }));
    expect(later.textContent).toContain('Lyra assessed this role in June 2026.');
    expect(within(later).getByRole('link', { name: 'Read original publication for ZZGRID, 29 Dec 2026' })).toBeTruthy();
    cleanup();
    const undated = open(company({ sourceUrl: 'https://www.sec.gov/press/story' }));
    expect(undated.textContent).toContain('Lyra assessed this role in June 2026.');
    expect(within(undated).queryByRole('link', { name: /Read original publication/ })).toBeNull();
    cleanup();
    const prior = open(company({ sourceUrl: 'https://www.sec.gov/press/story', sourceDate: '2026-05-20' }));
    expect(within(prior).getByRole('link', { name: 'Read original publication for ZZGRID, 20 May 2026' })).toBeTruthy();
  });

  it('says when a role was checked and when it is due again, or that it is Lyra’s own view', () => {
    const checked = open(company({ sourceUrl: 'https://www.sec.gov/press/story', sourceDate: '2020-05-20', roleChecked: '2026-12-31', openQuestion: 'The plant was dropped. Does it still belong?' }));
    expect(checked.textContent).toContain('Lyra checked this role on 31 Dec 2026.');
    expect(checked.textContent).toContain('Role review overdue since 20 May 2021');
    expect(within(checked).getByText('Open question')).toBeTruthy();
    expect(within(checked).getByText('Does it still belong?')).toBeTruthy();
    cleanup();
    const view = open(company());
    expect(within(view).getByText('Lyra’s own view.')).toBeTruthy();
    expect(within(view).getByText('No dated source.')).toBeTruthy();
    expect(view.textContent).not.toContain('Role review');
    expect(within(view).queryByText('Open question')).toBeNull();
  });

  it('does not ask for a separate review of a later source the role was already checked against', () => {
    const source = { sourceUrl: 'https://www.sec.gov/press/story', sourceDate: '2026-07-20' };
    expect(open(company({ ...source, roleChecked: '2026-08-01' })).textContent).not.toContain('Published after Lyra');
    cleanup();
    expect(open(company({ ...source, roleChecked: '2026-07-01' })).textContent).toContain('Published after Lyra');
  });

  it('says what the theme covers and what it leaves out, under the longer idea', () => {
    open(company());
    for (const name of ['What counts', 'What is left out', 'A clear example', 'Also called']) expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText('Data centre owners')).toBeTruthy();
    expect(screen.getByText('It is not the industry a company files under.')).toBeTruthy();
  });

  it('says so, with no link, for a company Lyra does not scan, and does not guess when the scan was not read', () => {
    let opened = open(company(), { ZZGRID: 'not-scanned' });
    expect(within(opened).queryByRole('link')).toBeNull();
    expect(opened.textContent).toContain('Lyra does not scan ZZGRID yet');
    cleanup();
    opened = open(company());
    expect(within(opened).queryByRole('link')).toBeNull();
    expect(opened.textContent).toContain('could not read its scan');
    expect(opened.textContent).not.toContain('does not scan');
  });

  it('links the named evidence to its exact document and rejects a slash-only path', () => {
    const sourceDate = '2026-05-20';
    const sourceUrl = 'https://www.sec.gov/press/document-a';
    const opened = open(company({ sourceUrl, sourceDate, themeTieNote: 'Switchgear only.', evidenceSummary: 'Supplier named in document A.' }));
    expect(beside(opened, 'Tie to the theme')).toBe('Switchgear only.');
    expect(within(opened).getByText('Supplier named in document A.')).toBeTruthy();
    const link = within(opened).getByRole('link', { name: 'Read original publication for ZZGRID, 20 May 2026' });
    expect(link.getAttribute('href')).toBe(sourceUrl);
    cleanup();
    const empty = open(company({ sourceUrl: 'https://www.sec.gov//', sourceDate }));
    expect(within(empty).queryByRole('link', { name: /Read original publication/ })).toBeNull();
  });

  it('keeps a future source from lending authority to an earlier assessment', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-30T12:00:00Z'));
    try {
      const opened = open(company({
        sourceUrl: 'https://www.sec.gov/press/document-a', sourceDate: '2026-12-31',
        evidenceSummary: 'Order confirmed only by tomorrow’s release.',
      }));
      expect(opened.textContent).toContain('Lyra assessed this role in June 2026.');
      expect(opened.textContent).toContain('The cited publication is dated in the future.');
      expect(opened.textContent).not.toContain('Order confirmed');
      cleanup();
      const blank = open(company({ sourceUrl: 'https://www.sec.gov/%20/', sourceDate: '2026-05-20' }));
      expect(within(blank).queryByRole('link', { name: /Read original publication/ })).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it('never calls a Lyra score strong below the strong line every other screen uses', () => {
    const wordsAt = (score: number) => STATE_WORDS[scoreCompany(company(), score, []).state];
    expect(wordsAt(70)).toBe('Fair evidence, and a Lyra score of 70 or more');
    for (let score = 0; score < STRONG_SCORE; score += 1) expect(wordsAt(score)).not.toMatch(/strong Lyra score/i);
  });

  it('writes the size, the tie to the theme and the research in words, with no raw label left', () => {
    const opened = open(company(), { ZZGRID: 'scanned' });
    expect(beside(opened, 'Company size')).toBe('Mid-sized');
    expect(beside(opened, 'Tie to the theme')).toBe('Works in it directly');
    expect(beside(opened, 'Strength of the evidence')).toBe('55');
    // Crowding, hype and new shares at 36 each take 36 x 0.25 = 9 points off.
    expect(beside(opened, 'Taken off for risk')).toBe('9 points');
    expect(opened.textContent).not.toMatch(/\bmonitor\b|\bdirect\b|penalty|second-order|dilution|-9/i);
  });
});
