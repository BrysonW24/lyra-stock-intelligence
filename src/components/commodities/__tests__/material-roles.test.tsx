// @vitest-environment jsdom
/** Who makes, buys or hedges each material, as explore-material-roles-v3.html draws it. Every company here is made up. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaterialBoard, MaterialSides } from '@/components/commodities/MaterialRoles';
import { sidesOf, type MaterialRole } from '@/lib/world/material-roles';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));

afterEach(cleanup);

const row = (symbol: string, name: string, over: Partial<MaterialRole> = {}): MaterialRole => ({
  symbol, name, material: 'Copper', says: `${name} says so`,
  source: { kind: 'yearly-report', day: '2026-02-13', covers: 'Year to 31 Dec 2025', url: `https://www.sec.gov/${symbol}.htm` }, read: { by: 'lane one', on: '2026-12-30' }, openedAgain: { by: 'lane two', on: '2026-12-31' }, ...over,
});
const ROWS = [
  row('ZZMA', 'Made Up Mines', { makes: true, hedge: 'market' }),
  row('ZZWA', 'Wire Works', { buys: true, hedge: 'ahead' }),
  row('ZZGB', 'Grid Boxes', { buys: true, hedge: 'unclear' }),
  row('ZZPH', 'Phone Maker', { buys: true, filedBy: 'Made Up Mines', deal: { step: 'signed', when: 'July 2025' } }),
];
const copper = sidesOf('Copper', [{ symbol: 'ZZWA' }, { symbol: 'QQQ1' }, { symbol: 'QQQ2' }], ROWS);
const platinum = sidesOf('Platinum', [], ROWS);
const lane = (name: string) => within(screen.getByRole('region', { name }));

describe('MaterialBoard', () => {
  it('says how many materials have a source, and who is on each side of each', () => {
    render(<MaterialBoard sides={[copper, platinum]} />);
    expect(screen.getByText('1 of 2')).toBeTruthy();
    const [first, second] = within(screen.getByRole('list', { name: 'Materials, maker to buyer' })).getAllByRole('link');
    expect(first!.getAttribute('href')).toBe('/commodities/copper');
    expect(first!.textContent).toContain('makes: Made Up Mines');
    expect(first!.textContent).toContain('buys: Wire Works, Grid Boxes, Phone Maker');
    expect(first!.textContent).toContain('+2');
    // A laptop has the room for the other two marks, which take the count's place there.
    expect(first!.querySelector('[data-rest]')!.children).toHaveLength(2);
    // Hedging back to the market price, or not clearly, is no hedge on the board.
    expect(first!.textContent).toContain('hedges: Wire Works');
    expect(second!.textContent!.match(/not checked yet/g)).toHaveLength(3);
    expect(screen.queryByText('None in the reports read')).toBeNull();
    cleanup();
    // The one report read hedges back to the market price: no padlock, and not "not read" either.
    render(<MaterialBoard sides={[sidesOf('Copper', [], ROWS.slice(0, 1))]} />);
    expect(within(screen.getByRole('list', { name: 'Materials, maker to buyer' })).getByRole('link').textContent).toContain('hedges: none in the reports read');
    expect(screen.getByText('None in the reports read')).toBeTruthy();
  });
});

describe('what the board does not show yet', () => {
  const says = (rows: MaterialRole[]) => {
    cleanup();
    render(<MaterialBoard sides={[sidesOf('Copper', [], rows)]} />);
    expect(screen.getByText('A company shows once its page has been checked twice.')).toBeTruthy();
    return screen.queryByText(/not shown yet/)?.textContent ?? null;
  };
  it('says a padlock can be a lowest price, where the one hedge is a floor', () => {
    const floored: MaterialRole = { ...ROWS[0]!, hedge: 'floor' };
    render(<MaterialBoard sides={[sidesOf('Copper', [], [floored])]} />);
    expect(screen.getByText('Hedges: a price fixed ahead, or a lowest price')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Materials, maker to buyer' })).getByRole('link').textContent).toContain(`hedges: ${floored.name}`);
  });

  it('names buyers and hedges in words until the first of each shows', () => {
    const release = { ...ROWS[0]!.source, kind: 'release' as const };
    const maker = row('ZZMA', 'Made Up Mines', { makes: true, source: release });
    const buyer = row('ZZWA', 'Wire Works', { buys: true, source: release });
    expect(says([maker])).toBe('Buyers and hedges are not shown yet.');
    expect(says([maker, buyer])).toBe('Hedges are not shown yet.');
    expect(says([{ ...maker, hedge: 'floor' }])).toBe('Buyers are not shown yet.');
    expect(says([maker, { ...buyer, hedge: 'ahead' }])).toBeNull();
    // A row still waiting for its second reader is not shown, so it does not take the words away.
    expect(says([maker, { ...buyer, hedge: 'ahead', openedAgain: null }])).toBe('Buyers and hedges are not shown yet.');
  });
});

describe('MaterialSides', () => {
  it('puts makers over buyers, a padlock on the one real hedge, and counts who is not read', () => {
    const { container } = render(<MaterialSides sides={copper} />);
    expect(lane('Makes it').getAllByRole('button')).toHaveLength(1);
    expect(lane('Buys it').getAllByRole('button')).toHaveLength(3);
    // The linked companies nobody has read are on neither side: some of them may make it.
    expect(screen.getByText('2 linked companies not checked twice yet')).toBeTruthy();
    expect(lane('Buys it').queryByText('Not checked yet')).toBeNull();
    const locks = container.querySelectorAll('[data-padlock]');
    expect(locks).toHaveLength(1);
    expect(locks[0]!.closest('button')!.textContent).toContain('Wire Works, hedges');
  });

  it('never shows a signed deal as delivered', () => {
    render(<MaterialSides sides={copper} />);
    const track = screen.getByRole('img', { name: 'Phone Maker: signed, July 2025' });
    expect((track.querySelector('[data-progress-fill]') as HTMLElement).style.width).toBe('50%');
  });

  it('opens a company on what its filing says, with the filing itself', () => {
    render(<MaterialSides sides={copper} />);
    fireEvent.click(lane('Buys it').getByRole('button', { name: /Wire Works/ }));
    const sheet = within(screen.getByRole('dialog', { name: 'Wire Works and copper' }));
    expect(sheet.getByText('Wire Works says so')).toBeTruthy();
    expect(sheet.getByText('13 Feb 2026, Yearly report')).toBeTruthy();
    expect(sheet.getByText('Year to 31 Dec 2025')).toBeTruthy();
    expect(sheet.getByRole('link', { name: 'Open the filing' }).getAttribute('href')).toBe('https://www.sec.gov/ZZWA.htm');
  });

  it('says a hedge is not clear, or runs back to the market price, in words', () => {
    render(<MaterialSides sides={copper} />);
    fireEvent.click(lane('Buys it').getByRole('button', { name: /Grid Boxes/ }));
    expect(screen.getByText('Not clear yet')).toBeTruthy();
    expect(screen.getByText('No padlock until a filing names copper.')).toBeTruthy();
    cleanup();
    render(<MaterialSides sides={copper} />);
    fireEvent.click(lane('Makes it').getByRole('button', { name: /Made Up Mines/ }));
    expect(screen.getByText('Back to the market price')).toBeTruthy();
  });

  it('shows three pages first, then all of them', () => {
    render(<MaterialSides sides={copper} />);
    const pages = lane('The page behind each');
    expect(pages.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'All 4 pages' }));
    expect(pages.getAllByRole('listitem')).toHaveLength(4);
  });

  it('says so when no page has been read for a material', () => {
    render(<MaterialSides sides={platinum} />);
    expect(lane('Makes it').getByText('Not checked yet')).toBeTruthy();
    expect(lane('Buys it').getByText('Not checked yet')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'No page checked for platinum yet' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to all materials' }).getAttribute('href')).toBe('/commodities');
  });
});
