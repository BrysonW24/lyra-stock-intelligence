// @vitest-environment jsdom
/**
 * practice-simulation-b-v3.html: the drawn four boxes first and the other eight behind More boxes, the trade as one
 * price line, three outcomes as bars, the win rate as a bar with the reader's own marked, the rest as rows that open
 * in place, and a box that shows a price as typed.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationLab } from '@/components/simulation/SimulationLab';
import { demoDashboardData } from '@/lib/demo-data';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('@/lib/use-solo-quotes', () => {
  const quotes = {};
  return { useSoloQuotes: () => quotes };
});

beforeEach(installMemoryStorage);
afterEach(cleanup);

const type = (label: string, next: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value: next } });
  fireEvent.blur(input);
};
const card = (name: string) => screen.getByRole('region', { name });
/** The Three outcomes bars: [name, figure, which way its bar runs]. */
const outcomes = () => [...card('Three outcomes').querySelectorAll('li')].map((li) => [li.firstElementChild?.textContent, li.lastElementChild?.textContent, li.querySelector('[data-bar]')?.getAttribute('data-bar') ?? null]);
/** The card's quiet lines: how an outcome ends. */
const ends = () => [...card('Three outcomes').querySelectorAll('p')].map((p) => p.textContent);
const row = (name: RegExp) => [...document.querySelectorAll('details')].find((d) => name.test(d.querySelector('summary')?.textContent ?? ''));
const figure = (label: string) => screen.getByText(label, { selector: 'p' }).nextElementSibling?.textContent;
const setUp = () => {
  render(<SimulationLab portfolio={[]} signals={[]} />);
  type('Trade amount', '1000');
  type('Entry price', '50');
  type('Stop loss %', '10');
  type('Target %', '20');
};

describe('Simulation Lab uplift', () => {
  it('keeps eight boxes behind More boxes, and the row opens them in place', () => {
    setUp();
    const more = screen.getByRole('button', { name: 'More boxes' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    // A whole row, as drawn: taller than a 44px tap and as wide as the card.
    expect(more.className).toContain('min-h-[52px]');
    expect(more.className).toContain('w-full');
    const hidden = document.getElementById('simulation-more');
    expect(hidden?.className).toBe('hidden');
    // As drawn: Ticker, Cash, Stop loss % and Target % first. Entry price and Trade amount are not drawn and lead the rest.
    for (const label of ['Entry price', 'Trade amount', 'Holding days', 'Bull move %', 'Bear move %', 'Monthly target %', 'Months', 'Win rate %']) {
      expect(hidden?.contains(screen.getByLabelText(label))).toBe(true);
    }
    for (const label of ['Ticker', 'Cash', 'Stop loss %', 'Target %']) {
      expect(hidden?.contains(screen.getByLabelText(label))).toBe(false);
    }
    // The measured win rate note sits with the win rate box, behind More.
    expect(screen.getByRole('note').className).toContain('hidden');
    fireEvent.click(more);
    expect(screen.getByRole('button', { name: 'Fewer boxes' }).getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById('simulation-more')?.className).not.toContain('hidden');
    expect(screen.getByRole('note').className).not.toContain('hidden');
  });

  it('leads with reward to risk over one price line, the loss on one side of the buy and the gain on the other', () => {
    setUp();
    // $200 and $100 on the price, and $11.20 to buy and sell: 188.80 over 111.20.
    expect(card('Reward to risk').textContent).toContain('1.7 to 120 shares of AMD · 20% of your cash');
    const line = card('Reward to risk').querySelector('[data-plan-line]')!;
    const side = (name: string) => line.querySelector<HTMLElement>(`[data-plan-side="${name}"]`)!;
    expect([side('loss').textContent, side('loss').style.width]).toEqual(['-US$111', '33.3%']);
    expect([side('gain').textContent, side('gain').style.width]).toEqual(['+US$189', '66.7%']);
    expect(line.querySelector<HTMLElement>('[data-plan-dot="buy"]')!.style.left).toBe('33.3%');
    expect([...line.querySelectorAll('[data-plan-word]')].map((word) => word.textContent)).toEqual(['Stop-10%', 'BuyUS$50.00', 'Target+20%']);
    // The picture says the prices and both figures to a screen reader.
    expect(line.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('AMD bought at US$50.00. Stop 10% under at US$45.00: -US$111. Target 20% over at US$60.00: +US$189.');
    // The shares of the cash the two tiles gave are one tap down.
    expect([figure('Risk % of cash'), figure('Reward % of cash')]).toEqual(['2.2%', '3.8%']);
  });

  it('draws the gain side as a loss when costs use up the target', () => {
    setUp();
    type('Target %', '0.5');
    const line = card('Reward to risk').querySelector('[data-plan-line]')!;
    // $5 on the price less $11.20 to buy and sell.
    expect(line.querySelector('[data-plan-key="gain"]')?.textContent).toBe('-US$6 at the target');
    expect(line.querySelector('[data-plan-dot="target"]')?.className).toContain('bg-negative');
    expect(card('Reward to risk').textContent).toContain('Costs use up the target');
  });

  it("says a price Lyra filled in is Yahoo Finance's, with its close, until the reader types over it", () => {
    const amd = { ...demoDashboardData.signals.find((signal) => signal.symbol === 'AMD')!, sample: false, close: 50, priceDay: '2026-12-11', priceFinal: true, lastUpdated: '2026-12-11T21:30:00Z' };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T02:00:00Z'));
    try {
      render(<SimulationLab portfolio={[]} signals={[amd]} />);
      type('Ticker', 'AMD');
      type('Trade amount', '1000');
      type('Entry price', '50');
      const line = () => document.body.textContent?.replace(/\u00a0/g, ' ');
      expect(line()).toContain("Worked out from what you typed and Yahoo Finance's AMD price, Fri 11 Dec close · Not a forecast · Research, not advice");
      type('Entry price', '51');
      expect(line()).toContain('Worked out from what you typed · Not a forecast');
    } finally {
      vi.useRealTimers();
    }
  });

  it("credits a price filled in from the reader's own holding, or says it is what they paid", () => {
    const held = { ...demoDashboardData.portfolio[0]!, symbol: 'ZZZZ', currency: 'USD', currentPrice: 50, averagePrice: 40, marketValue: 500, priceBarDay: '2026-12-11', priceFinal: true };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T02:00:00Z'));
    try {
      const line = () => document.body.textContent?.replace(/\u00a0/g, ' ');
      const open = (row: (typeof demoDashboardData.portfolio)[number], signals = demoDashboardData.signals.slice(0, 0)) => {
        cleanup();
        render(<SimulationLab portfolio={[row]} signals={signals} />);
        type('Ticker', 'ZZZZ');
        type('Trade amount', '1000');
        type('Entry price', '50');
      };
      // A sample book's price is nobody's.
      open(held, demoDashboardData.signals.map((signal) => ({ ...signal, sample: true })));
      expect(line()).toContain('Worked out from what you typed · Not a forecast');
      open({ ...held, priceBarDay: undefined, priceAsOf: undefined, priceSessionDate: undefined });
      expect(line()).toContain('Worked out from what you typed and the ZZZZ price from Yahoo Finance with no day recorded · Not a forecast');
      open(held);
      expect(line()).toContain('Worked out from what you typed and the ZZZZ price from Yahoo Finance, Fri 11 Dec close · Not a forecast');
      open({ ...held, priceFinal: false, priceSource: 'EODHD · ASX' });
      expect(line()).toContain('Worked out from what you typed and the ZZZZ price from EODHD · ASX dated Fri 11 Dec · Not a forecast');
      type('Entry price', '40');
      expect(line()).toContain('Worked out from what you typed and what you paid for ZZZZ · Not a forecast');
      type('Entry price', '41');
      expect(line()).toContain('Worked out from what you typed · Not a forecast');
    } finally {
      vi.useRealTimers();
    }
  });

  it("says Example beside the page's name only until a starting value is changed", () => {
    render(<SimulationLab portfolio={[]} signals={[]} />);
    const title = screen.getByRole('heading', { level: 1, name: 'What-if tests' });
    expect(title.nextElementSibling?.textContent).toBe('Example');
    expect(screen.getByText('Pretend money. Sums from what you type.')).toBeTruthy();
    type('Stop loss %', '9');
    expect(screen.queryByText('Example')).toBeNull();
  });

  it('draws the three outcomes as bars from one line, and says how one ends', () => {
    setUp();
    // Stop 10% and target 20%. The bear case falls 15%, but the stop sells at 10%, so it loses what the stop loses.
    expect(outcomes()).toEqual([
      ['Bull +20%', '+US$189', 'up'],
      ['Base 0%', '-US$11', 'down'],
      ['Bear -15%', '-US$111', 'down'],
    ]);
    expect(ends()).toEqual(['The bear case ends at your stop']);
    expect(document.querySelector('table')).toBeNull();
    // The price each case ends at is under Position size: the bear case at the stop's.
    expect([figure('Bull case price'), figure('Bear case price')]).toEqual(['US$60.00', 'US$45.00']);
  });

  it('marks the assumed win rate on the bar of the one this trade needs', () => {
    setUp();
    const needed = card('Win rate, size and compounding');
    // $111.20 lost against $188.80 made: 111.2 / 300.
    expect(needed.querySelector('[data-range-head]')?.textContent).toBe('Win rate needed to break even 37%');
    expect(needed.querySelector<HTMLElement>('[data-range-fill]')!.style.width).toBe('37.1%');
    expect(needed.querySelector<HTMLElement>('[data-range-mark]')!.style.left).toBe('55%');
    expect(needed.textContent).toContain('Your assumed win rate: 55%');
    type('Win rate %', '40');
    expect(needed.querySelector<HTMLElement>('[data-range-mark]')!.style.left).toBe('40%');
  });

  it('puts the size and the compounding in two rows that open, each with its figure', () => {
    setUp();
    expect([...document.querySelectorAll('details')].map((d) => d.querySelector('summary')?.textContent)).toEqual([
      'Position size20 shares · 20% of cash',
      // 5,000 at 2.5% a month for 12 months is 5,000 x 1.025^12 ($6,724.44), not 13 months of growth ($6,892).
      'Compounding, 12 monthsUS$6,724',
    ]);
    expect(screen.getByText(/Worked out from what you typed · Not a forecast/)).toBeTruthy();
  });

  it('takes no more months than it can draw, and says so', () => {
    render(<SimulationLab portfolio={[]} signals={[]} />);
    type('Months', '600');
    expect(screen.getByText('Compounding, 600 months')).toBeTruthy();
    type('Months', '200000');
    const months = screen.getByLabelText('Months') as HTMLInputElement;
    expect(months.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(months.getAttribute('aria-describedby')!)?.textContent).toMatch(/^Enter a whole number from 1 to 600\./);
    expect(screen.getByText('Compounding, 600 months')).toBeTruthy();
  });

  it('draws the compounding with its scale and months, and its span buttons write the Months box', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-27T02:00:00Z'));
    try {
      setUp();
      const open = row(/^Compounding/)!;
      expect(open.textContent).toContain('After 12 months at 2.5% a monthUS$6,724+US$1,724From your US$5,000.Not a forecast.');
      expect(open.querySelector('[data-price-chart] [role="img"]')?.getAttribute('aria-label')).toBe('After 12 months at 2.5% a month: from US$5,000 to US$6,724.');
      const days = () => [...open.querySelectorAll('[data-foot-day]')].map((day) => day.textContent);
      expect(days()).toEqual(['Dec 2026', 'Jun 2027', 'Dec 2027']);
      expect(screen.getByRole('radio', { name: '12M' }).getAttribute('aria-checked')).toBe('true');
      fireEvent.click(screen.getByRole('radio', { name: '24M' }));
      expect((screen.getByLabelText('Months') as HTMLInputElement).value).toBe('24');
      expect(open.textContent).toContain('After 24 months at 2.5% a month');
      // Any other number still works: no button is chosen, and half of 7 months is not a month, so only the ends are named.
      type('Months', '7');
      expect(screen.getAllByRole('radio').map((button) => button.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
      expect(days()).toEqual(['Dec 2026', 'Jul 2027']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses a number as it is typed, and shows what a box takes only while the number does not fit', () => {
    render(<SimulationLab portfolio={[]} signals={[{ symbol: 'AMD', close: 432.2000005449219 }] as never} />);
    const entry = screen.getByLabelText('Entry price') as HTMLInputElement;
    expect(entry.value).toBe('432.2');
    const hint = document.getElementById(entry.getAttribute('aria-describedby') ?? '');
    expect(hint?.className).toBe('sr-only');
    // A number that fits applies at once: no "Results still use" while the reader is still in the box.
    fireEvent.change(entry, { target: { value: '43' } });
    expect(hint?.className).toBe('sr-only');
    expect(hint?.textContent).not.toContain('Results still use');
    fireEvent.change(entry, { target: { value: '43x' } });
    expect(hint?.className).toBe('text-xs text-negative');
    expect(hint?.textContent).toContain('Results still use 43.');
  });

  it('works the win rate out from this trade: $2,000 at a 6% stop and 14% target needs 34% after costs', () => {
    render(<SimulationLab portfolio={[]} signals={[]} />);
    type('Trade amount', '2000');
    type('Entry price', '50');
    type('Stop loss %', '6');
    type('Target %', '14');
    expect(screen.getByText('Win rate needed to break even').textContent).toBe('Win rate needed to break even 34%');
    // 55% of $263.60 less 45% of $136.40.
    expect(figure('Result per trade (USD)')).toBe('US$83.60');
    expect(screen.getByText('The result per trade is at your 55% win rate.')).toBeTruthy();
  });

  it('gives no win rate, not 50%, with no stop or no target', () => {
    render(<SimulationLab portfolio={[]} signals={[]} />);
    type('Trade amount', '2000');
    type('Entry price', '50');
    type('Stop loss %', '0');
    const needed = screen.getByText('Win rate needed to break even');
    expect(needed.textContent).toBe('Win rate needed to break even');
    expect(needed.nextElementSibling?.textContent).toBe('Enter a stop loss and a target above 0% to see it.');
    expect(document.querySelector('[data-range-bar]')).toBeNull();
  });

  it('shows no reward to risk with no stop, and says the costs use up a target too small to cover them', () => {
    render(<SimulationLab portfolio={[]} signals={[]} />);
    type('Trade amount', '2000');
    type('Entry price', '50');
    type('Target %', '14');
    type('Stop loss %', '0');
    expect([figure('R:R ratio'), figure('Risk (USD)'), figure('Stop price')]).toEqual(['n/a', 'n/a', 'n/a']);
    // The $16.40 of costs is not what the stop would lose: there is no stop, so that side is not shaded.
    const line = () => card('Reward to risk').querySelector('[data-plan-line]')!;
    expect(card('Reward to risk').textContent).toContain('Add a stop');
    expect(line().querySelector('[data-plan-side="loss"]')).toBeNull();
    expect(line().querySelector('[data-plan-side="gain"]')?.textContent).toBe('+US$264');
    // With no stop nothing ends early: the bear case is the whole 15% fall and the costs.
    expect(outcomes()[2]).toEqual(['Bear -15%', '-US$316', 'down']);
    // $16.40 to buy and sell against the $10 a 0.5% target makes.
    type('Stop loss %', '6');
    type('Target %', '0.5');
    expect(figure('R:R ratio')).toBe('n/a');
    expect(screen.getByText('The cost to buy and sell uses up all this target makes, so even a win makes no money.')).toBeTruthy();
    expect(screen.queryByText(/Enter a stop loss/)).toBeNull();
  });

  it('says an outcome past the target is a trade still held, and one at it is not', () => {
    render(<SimulationLab portfolio={[]} signals={[]} />);
    type('Trade amount', '2000');
    type('Entry price', '50');
    type('Stop loss %', '6');
    type('Target %', '14');
    // The outcomes are +20% and -15%: past the 14% target, and past the 6% stop, which sells first.
    expect(outcomes().map(([, made]) => made)).toEqual(['+US$384', '-US$16', '-US$136']);
    expect(ends()).toEqual(['The bull case is held past your target', 'The bear case ends at your stop']);
    type('Target %', '20');
    expect(ends()).toEqual(['The bear case ends at your stop']);
  });

  it('keeps a long figure whole beside its bar', () => {
    render(<SimulationLab portfolio={[]} signals={[]} />);
    type('Cash', '5000000');
    type('Trade amount', '2500000');
    type('Entry price', '50');
    expect(outcomes().map(([, made]) => made)).toEqual(['+US$482,000', '-US$18,000', '-US$168,000']);
  });
});
