// @vitest-environment jsdom
/**
 * The Economy tab of /charts as explore-charts-v3.html frame 1 draws it: one stored series leads with its figure,
 * a period switch and an ink line with its scale, and each other chart is a tile with its own small line.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChartsTabs } from '@/components/charts/ChartsTabs';
import type { EconomyIndicator } from '@/lib/economy/types';

afterEach(cleanup);

/** Quarters from the March quarter 2023; 15 of them end in the September quarter 2026. */
const quarters = (n: number) => Array.from({ length: n }, (_, k) => ({ period: `${2023 + Math.floor(k / 4)}-Q${(k % 4) + 1}`, value: 0.3 + (k % 3) * 0.1 }));
const ind = (id: string, over: Partial<EconomyIndicator> = {}): EconomyIndicator => ({
  id, label: id, value: 0.4, previous: 0.3, unit: 'percentChange', period: '2026-Q3', provenance: 'live', measures: '', agency: 'ABS',
  seriesKey: 'X', sourceUrl: 'https://abs.gov.au', history: quarters(15), annual: 1.9, annualSpan: '2025-Q3 to 2026-Q3', ...over,
});
/** Six years of quarters, ending in the September quarter 2026. */
const longQuarters = Array.from({ length: 25 }, (_, k) => ({ period: `${2020 + Math.floor((k + 2) / 4)}-Q${((k + 2) % 4) + 1}`, value: 0.3 + (k % 3) * 0.1 }));
const monthly = (id: string, value: number) => ind(id, { label: id, value, unit: 'percent', period: '2026-10', annual: Number.NaN, annualSpan: '' });
const missing = (id: string) => ind(id, { provenance: 'unavailable', value: Number.NaN });
const economy = (indicators: EconomyIndicator[]) => render(<ChartsTabs portfolio={null} pageMode="supabase" defaultTab="Economy" economy={indicators} />);

describe('the Economy tab on Production and Solo', () => {
  it('leads with growth over the year, says what the line is, and opens the figure from its number', () => {
    economy([ind('gdp'), ind('gdpPerCapita', { annual: 0.5 })]);
    const card = screen.getByRole('region', { name: 'Growth over the year' });
    expect(card.textContent).toContain('+1.9%');
    // The number is a year's growth and the stored series is each quarter's: a reader must not take one for the other.
    expect(card.textContent).toContain('September quarter 2026 \u00b7 line is quarterly growth');
    expect(within(card).getByRole('link').getAttribute('href')).toBe('/economy/gdp');
    expect(document.body.textContent).not.toMatch(/example|sample|illustrative/i);
    expect(document.body.textContent).toContain('Figures: ABS and RBA');
    expect(document.body.textContent).not.toContain('Nothing is drawn here');
  });

  it('offers only the periods the series covers, opens on all of a series shorter than 5 years, and redraws for another', () => {
    economy([ind('gdp')]);
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['1Y', '2Y', 'Max']);
    // The drawing opens on 5 years. Three and a half years are stored, so all of them are drawn.
    expect(screen.getByRole('radio', { name: 'Max' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('in March quarter 2023 to');
    fireEvent.click(screen.getByRole('radio', { name: '2Y' }));
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/^Growth each quarter, from .* in September quarter 2024 to .* in September quarter 2026$/);
  });

  it('opens on 5 years where the series reaches that far, and says so once over the tiles', () => {
    economy([ind('gdp', { history: longQuarters }), ind('gdpPerCapita', { annual: 0.5 })]);
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['1Y', '2Y', '5Y', 'Max']);
    expect(screen.getByRole('radio', { name: '5Y' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('in September quarter 2021 to');
    const more = screen.getByRole('region', { name: 'More economy charts' });
    expect(more.textContent).toContain('Lines show 5 years');
    // GDP per person has three and a half years stored, so its tile says where its own line starts.
    expect(within(more).getByRole('button').textContent).toContain('From Mar qtr 2023');
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(more.textContent).toContain('Lines show 1 year');
    expect(within(more).getByRole('button').textContent).not.toContain('From ');
  });

  it('draws the lead as an ink line with its scale in the figure\u2019s own unit and its periods along the foot', () => {
    economy([monthly('unemployment', 4.3)]);
    const chart = screen.getByRole('region', { name: 'unemployment' }).querySelector('[data-price-chart]')!;
    // Ink, not green or red: a rise in unemployment is not good news.
    expect(chart.querySelector('[data-line]')?.getAttribute('class')).toContain('stroke-ink');
    expect(chart.querySelector('[data-wash]')?.getAttribute('class')).toContain('fill-ink-3');
    // Readings of 0.3 to 0.5 as a rate: gridlines in percent, with no plus sign.
    expect(chart.textContent).toContain('0.50%');
    expect(chart.textContent).not.toContain('+');
    expect([...chart.querySelectorAll('[data-foot-day]')].map((day) => day.textContent)).toEqual(['Mar qtr 2023', 'Dec qtr 2024', 'Sep qtr 2026']);
  });

  it('gives each other chart a tile with its line, figure and period, and a tile puts its chart in the lead', () => {
    economy([monthly('cashRate', 3.6), monthly('unemployment', 4.3), ind('gdp'), ind('gdpPerCapita', { annual: 0.5 })]);
    const more = () => within(screen.getByRole('region', { name: 'More economy charts' }));
    const tiles = more().getAllByRole('button');
    // A screen reader hears the whole figure; the tile prints it short, as drawn.
    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual([
      'GDP per person: +0.5%, Year to Sep qtr 2026, line is quarterly growth',
      'unemployment: 4.3%, Oct 2026',
      // The RBA's monthly figure is the month's average, not its target.
      'Cash rate: 3.60%, Oct 2026 average',
    ]);
    expect(tiles[0]!.textContent).toBe('GDP per person+0.5%Sep qtr');
    expect(tiles[1]!.textContent).toBe('unemployment4.3%Oct');
    // Each line is grey and on its own scale: a rate and a growth figure cannot share one.
    for (const tile of tiles) expect(tile.querySelector('[data-line]')?.getAttribute('data-line')).toBe('plain');
    expect(document.querySelector('[data-line-range]')).toBeNull();

    fireEvent.click(tiles[1]!);
    const lead = screen.getByRole('region', { name: 'unemployment' });
    expect(lead.textContent).toContain('4.3%');
    // The lead's figure still opens its own page, where each reading is.
    expect(within(lead).getByRole('link').getAttribute('href')).toBe('/economy/unemployment');
    expect(more().getAllByRole('button').map((tile) => tile.getAttribute('aria-label'))).toContain('GDP growth: +1.9%, Year to Sep qtr 2026, line is quarterly growth');
  });

  it('sits beside the tiles from 1280, and alone where there is one chart', () => {
    economy([ind('gdp'), ind('gdpPerCapita', { annual: 0.5 })]);
    expect(screen.getByTestId('economy-charts').className).toContain('xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]');
    cleanup();
    economy([ind('gdp')]);
    expect(screen.getByTestId('economy-charts').className).not.toContain('xl:grid-cols');
  });

  it('does not call a quarter\u2019s growth a year\u2019s when the yearly figure is not for the same quarter', () => {
    economy([ind('gdp', { annualSpan: '2025-Q2 to 2026-Q2' })]);
    const card = screen.getByRole('region', { name: 'Growth in the quarter' });
    expect(card.textContent).toContain('+0.4%');
    expect(card.textContent).not.toContain('over the year');
  });

  it('leads with the next chart when growth could not be read, and says there are none when nothing could', () => {
    economy([missing('gdp'), monthly('unemployment', 4.3), monthly('cashRate', 3.6)]);
    expect(screen.getByRole('region', { name: 'unemployment' }).textContent).toContain('4.3%');
    expect(within(screen.getByRole('region', { name: 'More economy charts' })).getAllByRole('button')).toHaveLength(1);
    cleanup();
    economy([missing('gdp')]);
    expect(screen.queryByTestId('economy-charts')).toBeNull();
    expect(document.body.textContent).toContain('No charts yet.');
  });

  it('draws a US figure as a tile and says whose it is, when it was read and what the Bureau does not vouch for', () => {
    const us = ind('usUnemployment', { label: 'US unemployment', value: 4.4, unit: 'percent', period: '2026-11', agency: 'BLS', annual: Number.NaN, annualSpan: '' });
    render(<ChartsTabs portfolio={null} pageMode="supabase" defaultTab="Economy" economy={[ind('gdp'), us]} usReadOn="2026-12-30" />);
    expect(screen.getByRole('region', { name: 'Growth over the year' })).toBeTruthy();
    expect(document.body.textContent).toContain('Figures: ABS, RBA and US Bureau of Labor Statistics');
    expect(document.body.textContent).toContain('US figures were read on 30 Dec 2026.');
    expect(document.body.textContent).toContain('BLS.gov cannot vouch for the data');
    fireEvent.click(within(screen.getByRole('region', { name: 'More economy charts' })).getByRole('button', { name: /^US unemployment: 4\.4%, Nov 2026/ }));
    // It has no page of its own, so its number is not a link to one.
    expect(within(screen.getByRole('region', { name: 'US unemployment' })).queryByRole('link')).toBeNull();
  });

  it('says when US figures did not load, and when the ones drawn are the last ones read', () => {
    const us = (over: Partial<EconomyIndicator>) => ind('usUnemployment', { label: 'US unemployment', value: 4.4, unit: 'percent', period: '2026-11', agency: 'BLS', annual: Number.NaN, annualSpan: '', ...over });
    const draw = (indicators: EconomyIndicator[], readOn?: string) => render(<ChartsTabs portfolio={null} pageMode="supabase" defaultTab="Economy" economy={indicators} usReadOn={readOn} />);
    draw([ind('gdp')]);
    expect(screen.getByText('US figures did not load.')).toBeTruthy();
    cleanup();
    draw([ind('gdp'), us({ provenance: 'kept', kept: { readAt: '2026-12-20T15:00:00.000Z' } })], '2026-12-20');
    expect(screen.queryByText('US figures did not load.')).toBeNull();
    expect(screen.getByText('New US figures did not load.')).toBeTruthy();
    expect(screen.getByText('US figures were read on 20 Dec 2026.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^US unemployment: 4\.4%, Nov 2026/ })).toBeTruthy();
    cleanup();
    draw([ind('gdp'), us({})], '2026-12-30');
    expect(document.body.textContent).not.toContain('did not load');
    expect(screen.getByText('Some US figures are missing.')).toBeTruthy();
    cleanup();
    draw([ind('gdp'), us({}), us({ id: 'usCpi' }), us({ id: 'usCoreCpi' })], '2026-12-30');
    expect(document.body.textContent).not.toContain('are missing');
  });

  it('gives the Bureau\u2019s own mark on a US figure, and none where it gave none', () => {
    const us = ind('usUnemployment', { label: 'US unemployment', value: 4.4, unit: 'percent', period: '2026-11', agency: 'BLS', annual: Number.NaN, annualSpan: '', status: 'preliminary' });
    economy([ind('gdp'), us]);
    expect(screen.getByText('The Bureau marks US unemployment for Nov 2026 preliminary.')).toBeTruthy();
    cleanup();
    economy([ind('gdp'), { ...us, status: undefined }]);
    expect(document.body.textContent).not.toContain('The Bureau marks');
  });

  it('names only the Bureau when no Australian figure could be read, and never names it without a US one', () => {
    economy([missing('gdp'), ind('usUnemployment', { label: 'US unemployment', unit: 'percent', period: '2026-11', agency: 'BLS', annual: Number.NaN, annualSpan: '' })]);
    expect(document.body.textContent).toContain('Figures: US Bureau of Labor Statistics');
    cleanup();
    economy([ind('gdp')]);
    expect(document.body.textContent).not.toContain('BLS');
  });
});
