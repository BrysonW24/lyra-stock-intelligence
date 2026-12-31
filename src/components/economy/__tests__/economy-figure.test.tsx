// @vitest-environment jsdom
/**
 * explore-economy-v3.html frame 2 as its own page, how a figure opens on a phone: its name over the page it belongs
 * to, the figure with its change, the chart with the figure it is read beside, then one card of rows: the next figures,
 * its Chart Pack section and what it measures, and Ask Lyra. What it means is one tap deeper.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

import { EconomyFigure, EconomyReport } from '@/components/economy/EconomyReport';
import { OPEN_LAUNCHER_EVENT } from '@/lib/launcher-events';
import { JUNE_2026, indicator } from '@/lib/economy/__tests__/fixtures';
import { readEconomy } from '@/lib/economy/read';

afterEach(cleanup);

/** The rows of the card under the chart, each in its own words. */
const about = () => screen.getByRole('region', { name: 'About this figure' });
const rowsOf = () => [...about().querySelectorAll(':scope > ul > li')].map((row) => (row.querySelector('summary') ?? row).textContent);
/** 37 months to Sep 2026, ending on the fixture's own reading. */
const months = (last: number) => Array.from({ length: 37 }, (_, n) => ({
  period: new Date(Date.UTC(2023, 8 + n, 1)).toISOString().slice(0, 7),
  value: n === 36 ? last : 4,
}));

it('heads the page with the figure\'s name over the page it belongs to, then its label and period, the figure, its change and its companion', () => {
  render(<EconomyFigure read={readEconomy(JUNE_2026)} id="cpi" today="2026-12-18" />);
  expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Inflation']);
  expect(screen.getByText('Australian Economy')).toBeTruthy();
  expect(screen.getByLabelText('Back')).toBeTruthy();
  expect(screen.getByText('Inflation, year to Sep 2026')).toBeTruthy();
  // As drawn, the change is in ink: a rise here can be good news or bad, and the page takes no side.
  expect(screen.getByText('Up from 4.0%').className).not.toMatch(/text-(positive|negative)/);
  // One thing to a line.
  expect(screen.getByText('Trimmed mean 3.6%.')).toBeTruthy();
  expect(screen.getByText('The RBA aims for 2 to 3%.')).toBeTruthy();
});

it('draws the chart in the figure\'s card from 3 years, credited to its publication, then the figure beside it and the next figures', () => {
  const history = months(4.3);
  const read = readEconomy(JUNE_2026.map((i) => i.id === 'cpi' ? { ...i, history: history.slice(-8), chartHistory: history } : i));
  const { container } = render(<EconomyFigure read={read} id="cpi" today="2026-12-18" />);
  expect(container.querySelector('[role=img]')?.getAttribute('aria-label')).toContain('September 2023');
  // It names the publication and the period as frame 2 writes them, not the agency's code for the series.
  expect(container.querySelector('figcaption')?.textContent).toBe("Lyra's chart from ABS data · Consumer Price Index, Sep 2026");
  // The card as frame 2 draws it: the periods, the chart under them, the credit. The page is headed with the
  // figure's name, so the chart does not repeat it.
  const figure = container.querySelector('figure')!;
  const range = within(figure).getByRole('radio', { name: '3Y' });
  expect(range.getAttribute('aria-checked')).toBe('true');
  expect(figure.querySelector('[role=img]')!.compareDocumentPosition(range) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  expect(within(figure).queryByText('Inflation')).toBeNull();
  // The line is in ink, neither green nor red.
  expect(figure.querySelector('path[data-line]')!.getAttribute('class')).not.toMatch(/positive|negative/);
  // Every reading is still one tap down, newest first.
  const readings = within(about()).getByText('View readings').closest('details')!;
  expect(readings.open).toBe(false);
  expect(readings.querySelectorAll('dt')).toHaveLength(37);
  expect(readings.querySelector('dl > div')?.textContent).toBe('September 20264.3%');
  // Trimmed mean has no line here, so it is a row. Both are for September, so its row does not repeat the period.
  expect(rowsOf().slice(0, 2)).toEqual(['Trimmed mean3.6%', 'Next figuresABS · 6 Jan 2027']);
});

it('draws inflation and the trimmed mean as two lines where both have one, named in the keys and nowhere else', () => {
  const lines: Record<string, number> = { cpi: 4.3, cpiTrimmed: 3.6 };
  const read = readEconomy(JUNE_2026.map((i) => lines[i.id] ? { ...i, chartHistory: months(lines[i.id]!) } : i));
  const { container } = render(<EconomyFigure read={read} id="cpi" today="2026-12-18" />);
  expect(container.querySelector('[role=img]')?.getAttribute('aria-label')).toBe('Headline from 4.0% in September 2023 to 4.3% in September 2026. Trimmed mean from 4.0% in September 2023 to 3.6% in September 2026');
  expect(screen.getByRole('list', { name: 'The lines in the chart' }).textContent).toBe('Headline4.3%Trimmed mean3.6%');
  // Said once: not again under the figure, nor as a row.
  expect(screen.queryByText('Trimmed mean 3.6%.')).toBeNull();
  expect(rowsOf()[0]).toBe('Next figuresABS · 6 Jan 2027');
  // The two are only one picture when they are for one period.
  cleanup();
  const late = readEconomy(JUNE_2026.map((i) => i.id === 'cpi' ? { ...i, chartHistory: months(4.3) } : i.id === 'cpiTrimmed' ? { ...i, period: '2026-08', chartHistory: months(3.6).slice(0, -1) } : i));
  render(<EconomyFigure read={late} id="cpi" today="2026-12-18" />);
  expect(screen.queryByRole('list', { name: 'The lines in the chart' })).toBeNull();
  expect(rowsOf()[0]).toBe('Trimmed mean3.6%Year to Aug 2026');
});

it('draws a year\'s growth as the year\'s at every quarter, with each quarter\'s own in the readings, and says so where it has only the quarters', () => {
  const quarters = [{ period: '2025-Q4', value: 0.6 }, { period: '2026-Q1', value: 0.3 }, { period: '2026-Q2', value: 0.4 }];
  const year = [{ period: '2025-Q4', value: 1.8 }, { period: '2026-Q1', value: 1.9 }, { period: '2026-Q2', value: 2.14 }];
  const hours = (over: object) => readEconomy(JUNE_2026.map((i) => i.id === 'gdp' ? { ...i, history: quarters, ...over } : i));
  const { container } = render(<EconomyFigure read={hours({ lineHistory: year })} id="gdp" today="2026-12-18" />);
  expect(container.querySelector('[role=img]')?.getAttribute('aria-label')).toBe('GDP growth over the year from +1.8% in December quarter 2025 to +2.1% in June quarter 2026');
  expect(screen.queryByText("Each quarter's change")).toBeNull();
  const row = within(about()).getByText('View readings').closest('details')!.querySelector('dl > div');
  expect(row?.textContent).toBe('June quarter 2026+2.1%+0.4% in the quarter');
  cleanup();
  const bare = render(<EconomyFigure read={hours({})} id="gdp" today="2026-12-18" />);
  expect(screen.getByText("Each quarter's change")).toBeTruthy();
  expect(bare.container.querySelector('[role=img]')?.getAttribute('aria-label')).toBe("Each quarter's change from +0.6% in December quarter 2025 to +0.4% in June quarter 2026");
});

it('credits an RBA chart without naming the RBA twice, and says where the line starts and ends when there is no period to choose', () => {
  const days = [{ period: '2026-11-17', value: 0.652 }, { period: '2026-12-17', value: 0.6603 }];
  const dollar = indicator('dollar', { agency: 'RBA', unit: 'usd', value: 0.6603, previous: 0.659, period: '2026-12-17', history: days });
  const { container } = render(<EconomyFigure read={{ ...readEconomy(JUNE_2026), context: [dollar] }} id="dollar" today="2026-12-18" />);
  expect(container.querySelector('figcaption')?.textContent).toBe("Lyra's chart from RBA data · statistical table F11.1, 17 Dec 2026");
  expect(screen.queryByRole('radiogroup')).toBeNull();
  // The foot says the line's months; the readings keep each day and its four places.
  expect(container.querySelector('figure')?.textContent).toContain('Nov 2026');
  expect(container.querySelector('[role=img]')?.getAttribute('aria-label')).toBe('The dollar from US$0.6520 on 17 Nov 2026 to US$0.6603 on 17 Dec 2026');
  expect([...about().querySelectorAll('dl > div')].map((row) => row.textContent)).toEqual(['17 Dec 2026US$0.6603', '17 Nov 2026US$0.6520']);
});

it('dates the figure read beside this one when it covers another period', () => {
  const partsOf = (id: string) => {
    cleanup();
    render(<EconomyFigure read={readEconomy(JUNE_2026)} id={id} today="2026-12-18" />);
    return rowsOf()[0];
  };
  // GDP per person is the June quarter's, Population the March quarter's.
  expect(partsOf('gdpPerCapita')).toMatch(/Population.*Year to Mar qtr 2026/);
  // Jobs growth is monthly, Hours worked quarterly.
  expect(partsOf('jobsGrowth')).toMatch(/Hours worked.*Year to Jun qtr 2026/);
});

it('opens its Chart Pack section and what it measures from one card of kit rows, and asks Lyra about it', () => {
  render(<EconomyFigure read={readEconomy(JUNE_2026)} id="cpi" today="2026-12-18" />);
  const card = screen.getByRole('region', { name: 'About this figure' });
  expect(within(card).getByRole('link', { name: /In the Chart Pack/ }).getAttribute('href')).toBe('/economy/chart-pack?section=australian-inflation');
  // What this measures opens in place, with the release and the calendar the next figures come from.
  const measures = within(card).getByText('What this measures').closest('details')!;
  expect(measures.open).toBe(false);
  expect(measures.textContent).toContain('ABS release');
  // The agency's own key for the series, which the chart's credit no longer carries, is kept here.
  expect(within(measures).getByText(/^Series: /).textContent).toBe(`Series: ${readEconomy(JUNE_2026).questions.flatMap((q) => q.indicators).find((i) => i.id === 'cpi')!.seriesKey}`);
  expect(measures.querySelector('a[href="https://www.abs.gov.au/release-calendar/future-releases"]')?.getAttribute('target')).toBe('_blank');
  // The card's rows in the drawing's order, then the two the drawing leaves out: nothing the page had is lost.
  expect(rowsOf()).toEqual(['Trimmed mean3.6%', 'Next figuresABS · 6 Jan 2027', expect.stringMatching(/^In the Chart Pack\d charts/), 'What this measures', 'View readings', expect.stringMatching(/^What this means/)]);
  // Ask is the page's one main button, under the card, and asks about this figure, naming where it was asked from.
  const heard = vi.fn();
  window.addEventListener(OPEN_LAUNCHER_EVENT, heard);
  const ask = screen.getByRole('button', { name: 'Ask Lyra about inflation' });
  expect(card.compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(ask);
  window.removeEventListener(OPEN_LAUNCHER_EVENT, heard);
  expect((heard.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ slot: 'chat', ask: { question: 'What is the latest on inflation in Australia?', card: 'Economy', about: 'inflation' } });
});

it('keeps the verdict as one line, and its answer, related figures and sources one tap down, each related figure opening its own page', () => {
  const read = readEconomy(JUNE_2026);
  render(<EconomyFigure read={read} id="unemployment" today="2026-12-18" />);
  const jobs = read.questions.find((q) => q.indicators.some((i) => i.id === 'unemployment'))!;
  const fold = screen.getByText('What this means').closest('details')!;
  expect(fold.open).toBe(false);
  // The row says the verdict while it is closed.
  expect(fold.querySelector('summary')?.textContent).toMatch(/^What this meansJobs: (improving|mixed|under pressure)$/);
  expect(fold.textContent).toContain(jobs.answer);
  expect(fold.textContent).toContain('What this cannot tell you');
  expect(fold.textContent).toContain('Where these numbers come from');
  const rows = [...fold.querySelectorAll('a[href^="/economy/"]')].map((a) => a.getAttribute('href'));
  expect(rows).toEqual(jobs.indicators.filter((i) => i.id !== 'unemployment').map((i) => `/economy/${i.id}`));
});

it('says the cash rate is the month\'s average, on its label and in what changed', () => {
  // A change compares two readings, so this one needs its month before.
  const history = [{ period: '2026-09', value: 4.36 }, { period: '2026-10', value: 4.6 }];
  const read = readEconomy(JUNE_2026.map((i) => i.id === 'cashRate' ? { ...i, history } : i));
  const one = render(<EconomyFigure read={read} id="cashRate" today="2026-12-18" />);
  expect(screen.getByText('Cash rate, Oct 2026 average')).toBeTruthy();
  expect(rowsOf()[0]).toBe('Next figuresRBA · 9 Feb 2027');
  expect(screen.getByRole('button', { name: 'Ask Lyra about the cash rate' })).toBeTruthy();
  one.unmount();
  render(<EconomyReport read={read} today="2026-12-18" />);
  const changed = within(screen.getByRole('region', { name: 'What changed since the last figures' }));
  expect(changed.getAllByRole('listitem')[0]!.textContent).toBe('Average cash rateOct · was 4.36%4.60%+0.24 pts');
  // The RBA's chart of that name draws its target, which this is not.
  expect(document.body.textContent).not.toContain('Cash Rate Target');
});

it.each([
  ['cpi', 'cpiTrimmed', 'Trimmed mean'],
  ['gdpPerCapita', 'population', 'Population'],
  ['jobsGrowth', 'hoursWorked', 'Hours worked'],
])('says in the detail of %s that its companion %s did not load, since it has no tile of its own', (id, companion, label) => {
  const read = readEconomy(JUNE_2026.map((i) => i.id === companion ? indicator(companion, { provenance: 'unavailable' }) : i));
  render(<EconomyFigure read={read} id={id} today="2027-02-11" />);
  // The figure itself loaded and is still drawn; the companion's row says what is missing and why.
  expect(rowsOf()[0]).toBe(`${label}Not readABS figure, tried 11 Feb`);
  // Nothing on the page starts a line with a figure for it, as the headline's note does when it loaded.
  expect(screen.queryByText(new RegExp(`^${label} [+-]?\\d`))).toBeNull();
});

it('names the source without opening a row when a release date is unknown', () => {
  const { container, unmount } = render(<EconomyFigure read={readEconomy(JUNE_2026)} id="cpi" />);
  expect(container.querySelector('figcaption')?.textContent).toContain('from ABS data');
  expect(rowsOf().some((row) => row?.startsWith('Next'))).toBe(false);
  unmount();

  const noMatch = readEconomy(JUNE_2026.map((i) => i.id === 'realWages' ? indicator('realWages', { provenance: 'unavailable' }) : i));
  render(<EconomyFigure read={noMatch} id="realWages" />);
  const missing = screen.getAllByText('Not read')[0]!.parentElement!;
  expect(missing.textContent).toContain('No matching wages and prices · ABS data');
  expect(missing.closest('details')).toBeNull();
});

it('names a figure that could not be read, and says so when nothing could be', () => {
  const read = readEconomy(JUNE_2026.map((i) => i.id === 'cashRate' ? indicator('cashRate', { provenance: 'unavailable' }) : i));
  const one = render(<EconomyFigure read={read} id="cashRate" today="2027-02-11" />);
  // The figure's own block comes first; its related figures, one tap down, name it again.
  const block = screen.getAllByText('Not read')[0]!.parentElement!;
  expect(block.firstElementChild?.textContent).toBe('Cash rate');
  expect(block.textContent).toContain('RBA table, tried 11 Feb');
  // The next release date does not depend on this one having loaded.
  expect(rowsOf()[0]).toBe('Next cash rate decisionRBA · 23 Mar 2027');
  expect(rowsOf()).not.toContain('View readings');
  one.unmount();
  // Only its companion is left above the date, so the row says whose date it is.
  const person = readEconomy(JUNE_2026.map((i) => i.id === 'gdpPerCapita' ? indicator('gdpPerCapita', { provenance: 'unavailable' }) : i));
  const two = render(<EconomyFigure read={person} id="gdpPerCapita" today="2026-12-18" />);
  expect(rowsOf()[0]).toContain('Population');
  expect(rowsOf()[1]).toMatch(/^Next GDP per person figuresABS · /);
  two.unmount();
  render(<EconomyFigure read={readEconomy([])} id="cpi" />);
  expect(screen.getByText('The figures could not be read just now.')).toBeTruthy();
  expect(screen.getByText('Nothing is shown in their place.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});
