// @vitest-environment jsdom
/** A past listing the provider never confirmed is neither Upcoming nor Recent, and says so on its row. */
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// No daily close can be read here, so a listing is a row. With closes: new-listings-v3-pictures.test.tsx.
vi.mock('@/components/ipos/useListingRuns', () => ({ useListingRuns: () => ({ status: 'failed', runs: {} }) }));
import { IpoExplorer } from '@/components/ipos/IpoExplorer';
import { getIpos, type IpoCompany } from '@/lib/ipos';

vi.mock('@/components/SourceFavicon', () => ({ SourceFavicon: () => null }));
vi.mock('@/components/RotatingFaces', () => ({ RotatingFaces: ({ faces }: { faces: ReactNode[] }) => <div>{faces}</div> }));

afterEach(cleanup);

const ghost: IpoCompany = { ...getIpos()[0], symbol: 'GHOST', companyName: 'Ghost Systems', status: 'unconfirmed', ipoDate: '2026-07-31' };

describe('an unconfirmed listing', () => {
  it('is not under Upcoming and is not counted as listed', () => {
    render(<IpoExplorer ipos={[ghost]} source="live" updatedAt={null} />);
    fireEvent.click(screen.getAllByText('Upcoming').find((e) => e.closest('[role]'))!);
    expect(screen.queryByText(/GHOST ·/)).toBeNull();
    fireEvent.click(screen.getAllByText('Recent').find((e) => e.closest('[role]'))!);
    expect(screen.queryByText('Listed in the last 90 days')).toBeNull();
  });

  it('reads "Not confirmed" on the badge, never "unconfirmed"', () => {
    const { container } = render(<IpoExplorer ipos={[ghost]} source="live" updatedAt={null} />);
    expect(container.textContent).toContain('Not confirmed');
    expect(container.textContent?.toLowerCase()).not.toContain('unconfirmed');
  });

  it('is still shown, under Not confirmed, with "Expected 31 Jul 2026, not confirmed"', () => {
    render(<IpoExplorer ipos={[ghost]} source="live" updatedAt={null} />);
    expect(screen.getAllByText('Not confirmed').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Expected 31 Jul 2026, not confirmed/).length).toBeGreaterThan(0);
    // The phone's own list writes the day out too.
    expect(document.querySelector('[aria-label="Not confirmed listings"]')?.textContent).toContain('Expected 31 Jul 2026, not confirmed');
  });
});

describe('a company that has only filed', () => {
  const at = (symbol: string, companyName: string, status: IpoCompany['status'], ipoDate: string): IpoCompany => ({ ...ghost, symbol, companyName, status, ipoDate });
  const filed = at('FILD', 'Filed Systems', 'filed', '2026-11-25');
  const shell = at('SHEL', 'Shell Acquisition Corp', 'filed', '2026-12-02');
  const show = (ipos: IpoCompany[]) => render(<IpoExplorer ipos={ipos} source="live" updatedAt={null} />).container;
  const tab = (name: string) => fireEvent.click(screen.getAllByText(name).find((e) => e.closest('[role]'))!);

  it('says Filed with its filing day in the table, and never Listed or Expected', () => {
    const line = show([filed]).querySelector('tbody tr')?.textContent;
    expect(line).toContain('Filed 25 Nov 2026');
    expect(line).not.toMatch(/listed|expected|recent|upcoming/i);
  });

  it('waits under Upcoming in its own list, counted as neither upcoming nor listed, with a blank-cheque company marked', () => {
    const page = show([filed, shell]);
    expect(page.querySelector('[aria-label="Filed to list"]')).toBeNull();
    tab('Upcoming');
    expect(screen.getByText('No listings on the calendar')).toBeTruthy();
    const group = page.querySelector('[aria-label="Filed to list"]')!;
    expect(group.textContent).toContain('2 companies have filed to list, with no listing day on the calendar');
    expect(group.textContent).toContain('FILD · Filed 25 Nov 2026');
    expect([...group.querySelectorAll('a')].map((a) => [a.textContent?.includes('Shell'), Boolean(a.querySelector('[data-spac-mark]'))])).toEqual([[false, false], [true, true]]);
  });

  it('sits after what has listed in date order, however late it filed', () => {
    const page = show([filed, ghost, at('LSTD', 'Listed Systems', 'recent', '2026-06-01')]);
    expect([...page.querySelectorAll('tbody tr')].map((tr) => /LSTD|FILD|GHOST/.exec(tr.textContent ?? '')?.[0])).toEqual(['LSTD', 'FILD', 'GHOST']);
  });

  it('is left out of the tracked count and said beside it', () => {
    const summary = show([filed, at('LSTD', 'Listed Systems', 'recent', '2026-06-01')]).querySelector('details')!;
    expect(summary.textContent).toContain('Tracked IPOs1');
    expect(summary.textContent).toContain('1 more only filed');
  });
});
