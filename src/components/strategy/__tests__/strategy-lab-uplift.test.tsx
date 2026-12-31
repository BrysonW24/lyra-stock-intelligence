// @vitest-environment jsdom
/**
 * Strategy Lab as practice-strategy-lab-b-v3.html draws it: the count of matches leads, with a bar for each of
 * the seven rule sets; one rule set opens to its rules as bands with a mark at each matching name, its matches
 * leading with their price, and "How it has done"; the RSI range is edited in a sheet with the band in it.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a>,
}));
const address = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/strategy-lab', useSearchParams: () => address.params }));

import { StrategyLab } from '@/components/strategy/StrategyLab';
import { demoDashboardData } from '@/lib/demo-data';
import { matchStrategy, PRESET_STRATEGIES } from '@/lib/strategy';
import { rowMove } from '@/components/radar/words';
import { priceText } from '@/lib/ticker-screen';
import { formatSignedPercent } from '@/lib/format';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  address.params = new URLSearchParams();
  window.history.replaceState(null, '', '/');
});
const signals = demoDashboardData.signals;
const recovery = PRESET_STRATEGIES[0];
const bounce = PRESET_STRATEGIES.find((strategy) => strategy.id === 'oversold-bounce')!;
/** The names listed under Matches now, in the phone's rows. */
const matchedNames = () => within(screen.getByRole('region', { name: 'Matches now' })).queryAllByRole('listitem').map((row) => within(row).getByRole('link').getAttribute('href')!.replace('/tickers/', ''));
const symbolsOf = (strategy: (typeof PRESET_STRATEGIES)[number]) => matchStrategy(strategy, signals).map((signal) => signal.symbol);
/** A rule set's rules in words: the bands first, then the rules that keep their words ("Setup: Watchlist Setup"). */
const rulesOf = (name: string) =>
  within(screen.getByRole('region', { name: `${name} rules` })).getAllByRole('listitem').map(
    (row) => row.querySelector('[data-band-words]')?.textContent ?? [...row.firstElementChild!.children].map((part) => part.textContent).join(': '),
  );
/** What sits in each band of the open rule set: "ADBE 41", "6 names", "No names". */
const bandFigures = () => [...document.querySelectorAll('[data-band-bar] [data-band-figure]')].map((part) => part.textContent);
const countsOf = () => PRESET_STRATEGIES.map((strategy) => matchStrategy(strategy, signals).length);

describe('Strategy Lab uplift', () => {
  it('leads with the count of matches, then a bar for each of the seven rule sets as long as its share of the largest', () => {
    const { container } = render(<StrategyLab signals={signals} />);
    const counts = countsOf();
    const most = Math.max(...counts);
    expect(most, 'a list of noughts proves nothing').toBeGreaterThan(0);
    const lead = container.querySelector('aside')!.firstElementChild!;
    expect(lead.textContent).toMatch(new RegExp(`^Matches now${counts.reduce((sum, count) => sum + count, 0)}Seven rule sets · (latest scan|scan of \\w{3} \\d+ \\w{3})$`));
    expect(screen.getByRole('heading', { name: 'Matches by rule set' })).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Rule sets' });
    const rows = within(list).getAllByRole('button');
    expect(rows).toHaveLength(7);
    expect(screen.getByText(/^Matches from the /)).toBeTruthy();
    PRESET_STRATEGIES.forEach((strategy, index) => {
      expect(rows[index].textContent).toBe(`${strategy.name}${counts[index]} now`);
      const bar = rows[index].querySelector<HTMLElement>('[data-count-bar]');
      expect(bar?.style.width, strategy.name).toBe(counts[index] ? `${Number(((counts[index] / most) * 100).toFixed(1))}%` : undefined);
      // Its one line of description is one tap down, at the top of its own view.
      expect(rows[index].textContent).not.toContain(strategy.short);
    });
  });

  it('says what High Hype, Low Confirmation measures, in the same words as the setup picker (ruling, 21 Dec)', () => {
    const { container } = render(<StrategyLab signals={signals} />);
    fireEvent.click(within(screen.getByRole('list', { name: 'Rule sets' })).getByRole('button', { name: /High Hype, Low Confirmation/ }));
    expect(screen.getAllByText('High score, but trend and volume do not back it yet.').length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/buzz|rhythm/i);
  });

  it('says High score, flat momentum in the same words as setup, with the figures in its rules (ruling, 21 Dec)', () => {
    const { container } = render(<StrategyLab signals={signals} />);
    fireEvent.click(within(screen.getByRole('list', { name: 'Rule sets' })).getByRole('button', { name: /High score, flat momentum/ }));
    expect(screen.getAllByText('Scores well, but momentum is flat.').length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/RSI moving|barely|gone flat/);
    // The two rules with a figure on a scale are bands; the setup state keeps its words.
    expect(rulesOf('High score, flat momentum')).toEqual(['Score 70 or more', 'RSI change between -5 and 5', 'Setup: Watchlist Setup']);
  });

  it('draws each rule as a band on its scale, with a mark where each matching name sits', () => {
    render(<StrategyLab signals={signals} />);
    const matched = matchStrategy(recovery, signals);
    expect(matched.length).toBeGreaterThan(1);
    expect(screen.getByRole('heading', { name: 'The rules, as bands' })).toBeTruthy();
    expect(rulesOf(recovery.name)).toEqual(['RSI between 30 and 50', 'Price within 12% of its 60-day low', 'Volume at least 0.9x usual', 'RSI: Rising', 'MACD histogram: Rising']);
    const band = (field: string) => document.querySelector<HTMLElement>(`[data-rule="${field}"] [data-band-bar]`)!;
    const rsi = band('rsi');
    expect([rsi.querySelector<HTMLElement>('[data-band]')!.style.left, rsi.querySelector<HTMLElement>('[data-band]')!.style.width]).toEqual(['30%', '20%']);
    expect([...rsi.querySelectorAll<HTMLElement>('[data-band-mark]')].map((mark) => mark.style.left)).toEqual(matched.map((signal) => `${Number(signal.rsi.toFixed(1))}%`));
    // Within 12% of the low is a third of its track.
    const low = band('distanceFromLow').querySelector<HTMLElement>('[data-band]')!;
    expect([low.style.left, low.style.width]).toEqual(['0%', '33.3%']);
    expect(bandFigures()).toEqual(Array(3).fill(`${matched.length} names`));
    expect(screen.getByText('A mark is a name that matches')).toBeTruthy();
    // A rule that is only a direction keeps its words and gains the small line it describes.
    for (const field of ['rsiDelta', 'histDelta']) expect(document.querySelector(`[data-rule="${field}"] svg path[data-line="up"]`), field).toBeTruthy();
  });

  it('names the one match in each band, with its own figure', () => {
    const [first] = matchStrategy(recovery, signals);
    render(<StrategyLab signals={[first]} />);
    expect(bandFigures()).toEqual([`${first.symbol} ${Math.round(first.rsi)}`, `${first.symbol} ${formatSignedPercent(first.distanceFromLow)}`, `${first.symbol} ${first.volumeRatio.toFixed(1)}x`]);
    expect(screen.getByRole('region', { name: `${recovery.name} rules` }).querySelectorAll('[data-band-mark]')).toHaveLength(3);
    // Beside the list on a wide screen, the heading carries the count.
    expect(screen.getByRole('heading', { name: `${recovery.name} · 1 match` })).toBeTruthy();
  });

  it('opens a rule set to its own address and shows its rules and its matches', () => {
    const pushState = vi.spyOn(window.history, 'pushState');
    render(<StrategyLab signals={signals} />);
    fireEvent.click(within(screen.getByRole('list', { name: 'Rule sets' })).getByRole('button', { name: new RegExp(bounce.name) }));
    expect(pushState).toHaveBeenLastCalledWith(expect.objectContaining({ labStrategy: 'oversold-bounce' }), '', '?strategy=oversold-bounce');
    expect(screen.getAllByText('Extreme oversold names.').length).toBeGreaterThan(0);
    expect(rulesOf(bounce.name)).toEqual(['RSI below 30', 'Volume at least 1.2x usual', 'Price more than 8% below its 20-day average']);
    expect(matchedNames()).toEqual(symbolsOf(bounce));
    pushState.mockRestore();
  });

  it('shows a match as one row that leads with its price and the day\'s move; the score is one tap down', () => {
    const matched = matchStrategy(recovery, signals);
    const [first] = matched;
    const mode = first.sample ? 'demo' : 'supabase';
    render(<StrategyLab signals={signals} industries={{ [first.symbol]: 'Software' }} />);
    const box = screen.getByRole('region', { name: 'Matches now' });
    expect(box.querySelector('[data-match-line]')?.textContent).toBe(`${matched.length} names`);
    const row = within(box).getAllByRole('listitem')[0];
    expect(row.textContent).toContain(`${first.companyName} · Software`);
    expect(row.textContent).toContain(priceText(first, mode));
    expect(row.textContent).toContain(rowMove(first, mode)!.text);
    // With several matches each row says its own RSI and volume.
    expect(row.textContent).toContain(`RSI ${Math.round(first.rsi)}`);
    expect(row.textContent).toContain(`volume ${first.volumeRatio.toFixed(1)}x usual`);
    expect(row.textContent).not.toMatch(/Score|Strong/);
  });

  it('says one match\'s RSI and volume once, in the line over the list', () => {
    const [first] = matchStrategy(recovery, signals);
    render(<StrategyLab signals={[first]} />);
    const box = screen.getByRole('region', { name: 'Matches now' });
    expect(box.querySelector('[data-match-line]')?.textContent).toBe(`1 name · RSI ${Math.round(first.rsi)} · volume ${first.volumeRatio.toFixed(1)}x usual`);
    const row = within(box).getAllByRole('listitem')[0];
    expect(row.textContent).not.toMatch(/RSI|usual/);
  });

  it('says nought and when they are checked again when no name passes, and draws the bands with no marks', () => {
    // Every name overbought: none passes Oversold Recovery.
    render(<StrategyLab signals={signals.map((signal) => ({ ...signal, rsi: 90 }))} />);
    const box = screen.getByRole('region', { name: 'Matches now' });
    expect(box.textContent).toBe('Matches now0Lyra checks again at the next scan');
    expect(screen.queryByRole('table')).toBeNull();
    expect(bandFigures()).toEqual(['No names', 'No names', 'No names']);
    expect(document.querySelectorAll('[data-band]')).toHaveLength(3);
    expect(document.querySelectorAll('[data-band-mark]')).toHaveLength(0);
    expect(screen.getByRole('heading', { name: recovery.name, level: 2 })).toBeTruthy();
  });

  it('labels a sample match "Sample" in the phone row and the table, as Radar does, and a read one not', () => {
    const matched = matchStrategy(PRESET_STRATEGIES[0], signals);
    expect(matched.length).toBeGreaterThan(1);
    const [sampled, read] = matched;
    const mixed = signals.map((signal) => (signal.symbol === sampled.symbol ? { ...signal, sample: true } : { ...signal, sample: false }));
    const { container } = render(<StrategyLab signals={mixed} />);
    const row = (symbol: string) => [...container.querySelectorAll('ul.md\\:hidden > li')].find((li) => li.querySelector(`a[href="/tickers/${symbol}"]`))!;
    const cell = (symbol: string) => container.querySelector(`tbody a[href="/tickers/${symbol}"]`)!.closest('td')!;
    for (const place of [row(sampled.symbol), cell(sampled.symbol)]) {
      expect(place.querySelector('[data-mark="sample"]')?.textContent).toBe('Sample');
    }
    for (const place of [row(read.symbol), cell(read.symbol)]) {
      expect(place.querySelector('[data-mark="sample"]')).toBeNull();
    }
  });

  it('says "Not measured yet" and draws no illustrative figure', () => {
    const { container } = render(<StrategyLab signals={signals} />);
    expect(screen.getByText('Not measured yet')).toBeTruthy();
    expect(container.textContent).not.toMatch(/illustrative|pending/i);
  });

  /** Oversold Recovery with another RSI range. */
  const ranged = (low: number, high: number) => ({ ...recovery, rules: recovery.rules.map((rule) => (rule.field === 'rsi' ? { ...rule, value: [low, high] } : rule)) });
  const counted = (count: number, low: number, high: number) => `${count} ${count === 1 ? 'name matches' : 'names match'} at ${low} to ${high}`;
  /** The words over the band in the sheet. */
  const said = (sheet: HTMLElement) => within(sheet).getByRole('status').querySelector('[data-band-words]')?.textContent;

  it('adjusts the RSI range in a sheet: it counts the names first, Show matches applies, Reset returns', () => {
    render(<StrategyLab signals={signals} />);
    const before = symbolsOf(recovery);
    fireEvent.click(screen.getByRole('button', { name: 'Adjust RSI range' }));
    const sheet = screen.getByRole('dialog', { name: 'RSI range' });
    expect(said(sheet)).toBe(counted(before.length, 30, 50));
    // The band in the sheet marks each name inside it.
    expect(sheet.querySelectorAll('[data-band-mark]')).toHaveLength(before.length);
    const after = symbolsOf(ranged(45, 50));
    expect(after.length, 'the new range must change the list, or this proves nothing').toBeLessThan(before.length);
    expect(after.length).toBeGreaterThan(0);
    const low = within(sheet).getByLabelText('RSI low');
    fireEvent.change(low, { target: { value: '45' } });
    fireEvent.blur(low);
    expect(said(sheet)).toBe(counted(after.length, 45, 50));
    expect(sheet.querySelectorAll('[data-band-mark]')).toHaveLength(after.length);
    // Not applied until Show matches.
    expect(matchedNames()).toEqual(before);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show matches' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(matchedNames()).toEqual(after);
    expect(rulesOf(recovery.name)[0]).toBe('RSI between 45 and 50');
    fireEvent.click(screen.getByRole('button', { name: 'Adjust RSI range' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }));
    expect(matchedNames()).toEqual(before);
    expect(rulesOf(recovery.name)[0]).toBe('RSI between 30 and 50');
  });

  it('moves the range by its two handles, which cannot pass each other', () => {
    render(<StrategyLab signals={signals} />);
    fireEvent.click(screen.getByRole('button', { name: 'Adjust RSI range' }));
    const sheet = within(screen.getByRole('dialog', { name: 'RSI range' }));
    const box = (name: string) => (sheet.getByLabelText(name) as HTMLInputElement).value;
    fireEvent.change(sheet.getByRole('slider', { name: 'Slide RSI low' }), { target: { value: '45' } });
    fireEvent.change(sheet.getByRole('slider', { name: 'Slide RSI high' }), { target: { value: '60' } });
    expect([box('RSI low'), box('RSI high')]).toEqual(['45', '60']);
    expect(sheet.getByRole('status').querySelector('[data-band-words]')?.textContent).toBe(counted(symbolsOf(ranged(45, 60)).length, 45, 60));
    expect(symbolsOf(ranged(45, 60)).length).not.toBe(symbolsOf(recovery).length);
    fireEvent.change(sheet.getByRole('slider', { name: 'Slide RSI low' }), { target: { value: '80' } });
    expect(box('RSI low')).toBe('59');
    fireEvent.change(sheet.getByRole('slider', { name: 'Slide RSI high' }), { target: { value: '10' } });
    expect(box('RSI high')).toBe('60');
  });

  it('adjusts any rule set with an RSI rule, as the drawing shows on Oversold Bounce, and no other', () => {
    render(<StrategyLab signals={signals} />);
    const list = screen.getByRole('list', { name: 'Rule sets' });
    for (const strategy of PRESET_STRATEGIES) {
      fireEvent.click(within(list).getByRole('button', { name: new RegExp(strategy.name) }));
      const offered = screen.queryByRole('button', { name: 'Adjust RSI range' }) !== null;
      expect(offered, strategy.name).toBe(strategy.rules.some((rule) => rule.field === 'rsi'));
    }
    fireEvent.click(within(list).getByRole('button', { name: new RegExp(bounce.name) }));
    fireEvent.click(screen.getByRole('button', { name: 'Adjust RSI range' }));
    // "RSI below 30" opens as 0 to 30, and is left as written until it is changed.
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Show matches' }));
    expect(rulesOf(bounce.name)[0]).toBe('RSI below 30');
  });

  it('drops a changed range when another rule set is opened', () => {
    render(<StrategyLab signals={signals} />);
    fireEvent.click(screen.getByRole('button', { name: 'Adjust RSI range' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Slide RSI low' }), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show matches' }));
    const list = screen.getByRole('list', { name: 'Rule sets' });
    fireEvent.click(within(list).getByRole('button', { name: new RegExp(bounce.name) }));
    expect(rulesOf(bounce.name)[0]).toBe('RSI below 30');
    fireEvent.click(within(list).getByRole('button', { name: new RegExp(recovery.name) }));
    expect(rulesOf(recovery.name)[0]).toBe('RSI between 30 and 50');
  });

  describe('Back from an open rule set', () => {
    const openBounce = () => fireEvent.click(within(screen.getByRole('list', { name: 'Rule sets' })).getByRole('button', { name: new RegExp(bounce.name) }));

    it('goes back one entry when this page opened the rule set, so the phone\'s Back does not return to it', () => {
      const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
      const pushState = vi.spyOn(window.history, 'pushState');
      render(<StrategyLab signals={signals} />);
      openBounce();
      fireEvent.click(screen.getByRole('button', { name: 'Back to Test a rule' }));
      expect(back).toHaveBeenCalledTimes(1);
      // No second entry is pushed for the list.
      expect(pushState).toHaveBeenCalledTimes(1);
    });

    it('gives Next only its own mark, never a copy of Next\'s state, so Next follows the address and Back shows the list', () => {
      // Next's patched pushState and replaceState skip an entry that carries its own __NA key.
      window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ['tree'] }, '', '/strategy-lab');
      const pushState = vi.spyOn(window.history, 'pushState');
      render(<StrategyLab signals={signals} />);
      openBounce();
      expect(pushState.mock.lastCall?.[0]).toEqual({ labStrategy: 'oversold-bounce' });
      cleanup();
      // A link opened directly: its entry becomes the list, again without Next's keys.
      window.history.replaceState({ __NA: true }, '', '/strategy-lab?strategy=oversold-bounce');
      address.params = new URLSearchParams('strategy=oversold-bounce');
      const replaceState = vi.spyOn(window.history, 'replaceState');
      render(<StrategyLab signals={signals} />);
      fireEvent.click(screen.getByRole('button', { name: 'Back to Test a rule' }));
      expect(replaceState.mock.lastCall?.[0]).toEqual({});
    });

    it('turns a ?strategy link opened directly into the list in place, and stays on the page', () => {
      const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
      const replaceState = vi.spyOn(window.history, 'replaceState');
      window.history.replaceState(null, '', '/strategy-lab?strategy=oversold-bounce');
      address.params = new URLSearchParams('strategy=oversold-bounce');
      const { container } = render(<StrategyLab signals={signals} />);
      expect(container.querySelector('aside')!.className).toContain('max-lg:hidden');
      fireEvent.click(screen.getByRole('button', { name: 'Back to Test a rule' }));
      expect(back).not.toHaveBeenCalled();
      expect(replaceState).toHaveBeenLastCalledWith(expect.anything(), '', '/strategy-lab');
      expect(container.querySelector('aside')!.className).not.toContain('max-lg:hidden');
    });

    it('after a reload of a rule set it opened, still goes back to the list entry behind it', () => {
      const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
      window.history.replaceState({ labStrategy: 'oversold-bounce' }, '', '/strategy-lab?strategy=oversold-bounce');
      address.params = new URLSearchParams('strategy=oversold-bounce');
      render(<StrategyLab signals={signals} />);
      fireEvent.click(screen.getByRole('button', { name: 'Back to Test a rule' }));
      expect(back).toHaveBeenCalledTimes(1);
    });

    it('a page restored from the back/forward cache shows what its address names', () => {
      address.params = new URLSearchParams('strategy=oversold-bounce');
      const { container } = render(<StrategyLab signals={signals} />);
      expect(container.querySelector('aside')!.className).toContain('max-lg:hidden');
      window.history.replaceState(null, '', '/strategy-lab');
      const shown = new Event('pageshow');
      Object.defineProperty(shown, 'persisted', { value: true });
      act(() => { window.dispatchEvent(shown); });
      expect(container.querySelector('aside')!.className).not.toContain('max-lg:hidden');
    });
  });

  describe('with no scan', () => {
    it('an opened rule set says nothing was checked, not that no names match', () => {
      render(<StrategyLab signals={[]} />);
      fireEvent.click(within(screen.getByRole('list', { name: 'Rule sets' })).getAllByRole('button')[0]);
      expect(screen.getByRole('region', { name: 'Matches now' }).textContent).toBe('No scan yet, so nothing was checked.Matches show here after the first scan.');
      expect(screen.queryByText('No names match now.')).toBeNull();
      expect(screen.queryByText(/checks again at the next scan/)).toBeNull();
      expect(screen.getAllByText('No scan')).toHaveLength(7);
      // The bands are still the rules; nothing was placed on them.
      expect(bandFigures()).toEqual(['Not checked', 'Not checked', 'Not checked']);
      expect(document.querySelectorAll('[data-band-mark], [data-count-bar]')).toHaveLength(0);
      expect(screen.getByText('No scan yet, so nothing was counted.')).toBeTruthy();
    });

    it('a scan that could not be read says so over the seven rule sets, with no counts and no sample rows', () => {
      const { container } = render(<StrategyLab signals={signals} failed />);
      {
        const lead = container.querySelector('aside')!.firstElementChild!;
        // Sentences joins the last words with a no-break space, so compare with whitespace folded.
        const said = lead.textContent!.replace(/\s+/g, ' ');
        for (const words of ['The last scan could not be read.', 'So no counts are shown.', 'The rule sets are below.', 'Try again']) expect(said).toContain(words);
        expect(said).not.toMatch(/\d/);
        const rows = within(screen.getByRole('list', { name: 'Rule sets' })).getAllByRole('button');
        expect(rows.map((row) => row.textContent)).toEqual(PRESET_STRATEGIES.map((strategy) => strategy.name));
        expect(container.querySelectorAll('[data-count-bar], [data-band-mark], table')).toHaveLength(0);
        expect(container.textContent).not.toContain('Matches from the');
        // A rule set still opens to its rules.
        fireEvent.click(rows[1]);
        expect(rulesOf(bounce.name)).toEqual(['RSI below 30', 'Volume at least 1.2x usual', 'Price more than 8% below its 20-day average']);
        expect(screen.getByRole('region', { name: 'Matches now' }).textContent).toBe('The last scan could not be read.So no names were checked.');
      }
      const reload = vi.fn();
      vi.stubGlobal('location', { ...window.location, reload });
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(reload).toHaveBeenCalledTimes(1);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  it('names the scan day in the source line when every match shares one close', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T02:00:00Z'));
    try {
      const dated = signals.map((signal) => ({ ...signal, priceDay: '2026-12-11', priceFinal: true }));
      const { container } = render(<StrategyLab signals={dated} />);
      expect(container.textContent).toMatch(/Matches from the last scan, Fri 11 Dec, on Yahoo Finance prices\./);
      // The count says the same day, on the list and on the open rule set.
      expect(container.textContent).toContain('Seven rule sets · scan of Fri 11 Dec');
      expect(container.textContent).toContain('At the scan on Fri 11 Dec');
      cleanup();
      // Names scanned at different closes: the line says the days they run between.
      const mixed = dated.map((signal, i) => (i === 0 ? { ...signal, priceDay: '2026-12-10' } : signal));
      expect(render(<StrategyLab signals={mixed} />).container.textContent).toContain('Matches from the latest scan, on Yahoo Finance prices between Thu 10 Dec and Fri 11 Dec.');
      cleanup();
      // Samples are nobody's prices, so no source is named for them.
      expect(render(<StrategyLab signals={dated.map((signal) => ({ ...signal, sample: true }))} />).container.textContent).not.toContain('Yahoo');
    } finally {
      vi.useRealTimers();
    }
  });
});
