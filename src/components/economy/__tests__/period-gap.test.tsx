// @vitest-environment jsdom
/**
 * The opened figure's line and "What changed since the last figures": each compares a figure with the
 * reading before it. When the agency left a period out between the two, the words name the earlier
 * period; when they are neighbours they do not.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

import { EconomyReport } from '@/components/economy/EconomyReport';
import { secondaryFigure } from '@/components/economy/economy-format';
import { changeLine, changeRow, drawnObservation } from '@/components/economy/figure-words';
import { JUNE_2026, indicator } from '@/lib/economy/__tests__/fixtures';
import { readEconomy } from '@/lib/economy/read';

afterEach(cleanup);

type Point = { period: string; value: number };
/** A figure whose latest and previous are the last two rows of its run, as the snapshot builds it. */
const from = (id: string, history: Point[]) => {
  const latest = history[history.length - 1];
  return indicator(id, { value: latest.value, previous: history[history.length - 2].value, period: latest.period, history });
};

/** The change under an opened figure's number, as the page draws it. */
const moved = (i: ReturnType<typeof from>) => changeLine(i, drawnObservation);

describe('the line under an opened figure', () => {
  it('a level across a gap says since when; neighbours read as before', () => {
    expect(moved(from('unemployment', [{ period: '2026-08', value: 4.2 }, { period: '2026-09', value: 4.5 }]))).toEqual({ text: 'Up 0.3 pts', move: 1 });
    expect(moved(from('unemployment', [{ period: '2026-07', value: 4.2 }, { period: '2026-09', value: 4.5 }]))).toEqual({ text: 'Up 0.3 pts since Jul 2026', move: 1 });
    expect(moved(from('savingRatio', [{ period: '2025-Q4', value: 6.5 }, { period: '2026-Q2', value: 6.2 }]))).toEqual({ text: 'Down 0.3 pts since Dec qtr 2025', move: -1 });
    expect(moved(from('unemployment', [{ period: '2026-07', value: 4.5 }, { period: '2026-09', value: 4.5 }]))).toEqual({ text: 'Same as Jul 2026', move: 0 });
  });

  it('a growth rate across a gap names the quarter it moved from', () => {
    expect(moved(from('wages', [{ period: '2026-Q1', value: 3.2 }, { period: '2026-Q2', value: 3.4 }])).text).toMatch(/^Up from \+?3\.2%$/);
    expect(moved(from('wages', [{ period: '2025-Q4', value: 3.2 }, { period: '2026-Q2', value: 3.4 }])).text).toMatch(/^Up from \+?3\.2% in Dec qtr 2025$/);
  });

  it('the bond yield says "in a month" only for neighbours, and since when across a gap', () => {
    expect(moved(from('bondYield10', [{ period: '2026-10', value: 5.265 }, { period: '2026-11', value: 4.993 }])).text).toBe('Down 0.27 pts in a month');
    expect(moved(from('bondYield10', [{ period: '2026-09', value: 5.265 }, { period: '2026-11', value: 4.993 }])).text).toBe('Down 0.27 pts since Sep 2026');
  });
});

describe('"was X%" beside a figure', () => {
  it('names the earlier period only across a gap', () => {
    expect(secondaryFigure(from('unemployment', [{ period: '2026-08', value: 4.2 }, { period: '2026-09', value: 4.5 }]))).toBe('September 2026 - was 4.2%');
    expect(secondaryFigure(from('unemployment', [{ period: '2026-07', value: 4.2 }, { period: '2026-09', value: 4.5 }]))).toBe('September 2026 - was 4.2% in July 2026');
  });
});

describe('What changed since the last figures', () => {
  const rowsFor = (unemployment: Point[], cash: Point[]) => {
    const figures = JUNE_2026.filter((i) => i.id !== 'unemployment' && i.id !== 'cashRate')
      .concat([{ ...from('unemployment', unemployment), direction: 'up' }, { ...from('cashRate', cash), agency: 'RBA', direction: 'flat' }]);
    render(<EconomyReport read={readEconomy(figures)} today="2026-12-18" />);
    const rows = within(screen.getByRole('region', { name: 'What changed since the last figures' })).getAllByRole('listitem').map((row) => row.textContent);
    return { unemployment: rows.find((row) => row?.startsWith('Unemployment')), cash: rows.find((row) => row?.startsWith('Average cash rate')) };
  };

  it('neighbours: what it was, what it is and how far apart, or no change', () => {
    const rows = rowsFor([{ period: '2026-08', value: 4.2 }, { period: '2026-09', value: 4.5 }], [{ period: '2026-09', value: 4.6 }, { period: '2026-10', value: 4.6 }]);
    expect(rows).toEqual({ unemployment: 'UnemploymentSep · was 4.2%4.5%+0.3 pts', cash: 'Average cash rateOct4.60%No change' });
  });

  it('a move of a tenth names the earlier month only across a gap', () => {
    const cash = [{ period: '2026-09', value: 4.6 }, { period: '2026-10', value: 4.6 }];
    expect(rowsFor([{ period: '2026-08', value: 4.4 }, { period: '2026-09', value: 4.5 }], cash).unemployment).toBe('UnemploymentSep · was 4.4%4.5%+0.1 pts');
    cleanup();
    expect(rowsFor([{ period: '2026-07', value: 4.4 }, { period: '2026-09', value: 4.5 }], cash).unemployment).toBe('UnemploymentSep · was 4.4% in Jul4.5%+0.1 pts');
  });

  it('a left-out month: the row names the month it is compared with', () => {
    const rows = rowsFor([{ period: '2026-07', value: 4.2 }, { period: '2026-09', value: 4.5 }], [{ period: '2026-08', value: 4.6 }, { period: '2026-10', value: 4.6 }]);
    expect(rows).toEqual({ unemployment: 'UnemploymentSep · was 4.2% in Jul4.5%+0.3 pts', cash: 'Average cash rateOct4.60%Same as Aug' });
  });

  it('the same reading across a left-out period never says it held in between', () => {
    const row = (id: string, history: Point[], today = '2026-12-18') => changeRow(from(id, history), today);
    expect(row('unemployment', [{ period: '2026-07', value: 4.5 }, { period: '2026-09', value: 4.5 }])).toEqual({ name: 'Unemployment', second: 'Sep', value: '4.5%', note: 'Same as Jul' });
    // Last year's keeps its year, and so does every period once the year has turned.
    expect(row('savingRatio', [{ period: '2025-Q4', value: 6.2 }, { period: '2026-Q2', value: 6.2 }])?.note).toBe('Same as Dec qtr 2025');
    expect(row('savingRatio', [{ period: '2025-Q4', value: 6.5 }, { period: '2026-Q2', value: 6.2 }], '2027-01-10')).toEqual({ name: 'Household saving', second: 'Jun qtr 2026 · was 6.5% in Dec qtr 2025', value: '6.2%', note: '-0.3 pts' });
    expect(row('savingRatio', [{ period: '2026-Q1', value: 6.2 }, { period: '2026-Q2', value: 6.2 }])?.note).toBe('No change');
  });

  it('a year\'s growth is compared with the year to the quarter before, and only its quarters where that is all there is', () => {
    const quarters = [{ period: '2026-Q1', value: 0.3 }, { period: '2026-Q2', value: 0.4 }];
    const gdp = { ...from('gdp', quarters), annual: 1.9, annualSpan: '2025-Q2 to 2026-Q2' };
    expect(changeRow({ ...gdp, lineHistory: [{ period: '2026-Q1', value: 1.6 }, { period: '2026-Q2', value: 1.9 }] }, '2026-12-18')).toEqual({ name: 'GDP growth', second: 'Jun qtr · was 1.6%', value: '+1.9%', note: '+0.3 pts' });
    expect(changeRow(gdp, '2026-12-18')).toEqual({ name: 'GDP growth in the quarter', second: 'Jun qtr · was 0.3%', value: '+0.4%', note: '+0.1 pts' });
  });
});
