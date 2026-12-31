// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, screen, fireEvent, within } from '@testing-library/react';
import { CalculatorsView } from '../CalculatorsView';

/**
 * Every calculator once showed the answer for the PREVIOUS input, and nothing until something moved.
 * These pin the answer on screen to the inputs on screen.
 */

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(cleanup);

/** The answer: its label, the large figure, then the line under it, as one run of text. */
const answer = () => screen.getByRole('region', { name: 'Answer' }).textContent;
/** The value on a row under the answer. */
const row = (name: string) => screen.getByText(name).closest('li')?.textContent?.replace(name, '');
const partShares = () => screen.getByRole('switch', { name: 'Show part shares' });
// The list of six comes first and a calculator opens on its own step: go back to the list, then open one.
const open = (tab: string) => {
  // A browser Back lands as a popstate on the list's entry (the Back button itself is tested in calculators-uplift).
  if (screen.queryByRole('button', { name: 'Back to Calculators' })) fireEvent.popState(window, { state: null });
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${tab.replace(/ /g, '\\s')}`) }));
};

describe('CalculatorsView', () => {
  it('shows the position size for the risk on screen: 2% of $50,000 is 174 shares inside $1,000', () => {
    render(<CalculatorsView />);
    open('Position size');
    // $5 a share to the stop, and 0.72% of the price each to buy and sell: 500 / 5.72 is 87.4 shares.
    expect(answer()).toBe('Position size87shares$8,700, risking $497.64 with costs.');
    // 0.1% brokerage and 0.26% slip, each way, on $8,700.
    expect(row('Cost to buy and sell')).toContain('$62.64');

    fireEvent.change(screen.getByLabelText('Risk % a trade'), { target: { value: '2' } });

    expect(answer()).toBe('Position size174shares$17,400, risking $995.28 with costs.');
    expect(row('Risk a trade')).toBe('$1,000');
  });

  it('sizes the drawing\'s own example with its costs counted: 8 shares, not the 10 drawn', () => {
    render(<CalculatorsView />);
    open('Position size');
    for (const [label, value] of [['Account', '10000'], ['Risk % a trade', '1'], ['Entry price', '127.50'], ['Stop price', '117.50']]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    // The drawing left costs out: 10 shares lose $112.63. 8 lose $80, $6 brokerage and $5.30 slip.
    expect(answer()).toBe('Position size8shares$1,020, risking $91.30 with costs.');
    expect(row('Risk a trade')).toBe('$100');
    expect(row('Most you could hold')).toBe('78 shares');
  });

  it('shows an answer and every result on each calculator before anything is touched', () => {
    render(<CalculatorsView />);
    const results: Array<[string, RegExp, string[]]> = [
      // As practice-calculators-b-v3.html leads each: the answer, what it moved by, then what it rests on.
      ['Compound interest', /^Final balance\$106,639\+\$36,639 interestYou put in \$70,000$/, []],
      ['Dividends', /^Income in year 10\$350\$3,500 over the 10 years$/, ['Final value', 'Yield on cost', 'Shares at the end', 'Income in year 1']],
      ['Position size', /^Position size87shares/, ['Risk a trade', 'Cost to buy and sell', 'Most you could hold']],
      ['Growth rate and Rule of 72', /^Growth a year14\.9%Doubles every \d+(\.\d)? years at this rate \(Rule of 72\)$/, []],
      ['Dollar-cost averaging', /^Average cost\$\d+\.\d\d\+\$\d+\.\d\d \(\+\d\.\d%\) at the last price[\d,.]+ units for \$12,000$/, ['Worth now']],
      ['Profit target', /^Reward to risk\d+(\.\d+)? to 1Win \d+\.\d% of the time to break even$/, ['Cost to buy and sell']],
    ];
    for (const [tab, figure, rows] of results) {
      open(tab);
      expect(answer(), tab).toMatch(figure);
      for (const name of rows) expect(row(name), `${tab}: ${name}`).toMatch(/\d/);
    }
  });

  it('takes the yearly, quarterly or monthly choice into the balance', () => {
    render(<CalculatorsView />);
    open('Compound interest');
    const monthly = answer();
    expect(screen.getByRole('button', { name: 'Monthly' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Yearly' }));
    expect(answer()).not.toBe(monthly);
    expect(answer()).toContain('You put in $70,000');
  });

  it('adds reinvested dividends to the shares held', () => {
    render(<CalculatorsView />);
    open('Dividends');
    expect(row('Shares at the end')).toBe('200');
    fireEvent.click(screen.getByRole('switch', { name: 'Reinvest dividends' }));
    // 200 shares growing 3.5% a year for ten years.
    expect(Number(row('Shares at the end'))).toBeCloseTo(200 * 1.035 ** 10, 2);
  });

  it('shows calculator percentages to the same one decimal place as the other screens', () => {
    render(<CalculatorsView />);
    open('Dividends');
    expect(row('Yield on cost')).toMatch(/^-?\d+\.\d%$/);
    open('Growth rate and Rule of 72');
    expect(answer()).toContain('14.9%');
    open('Dollar-cost averaging');
    expect(answer()).toMatch(/\([-+]\d+\.\d%\)/);
  });

  it('shows no position size while a price box is empty', () => {
    render(<CalculatorsView />);
    open('Position size');
    fireEvent.change(screen.getByLabelText('Entry price'), { target: { value: '' } });
    expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
    expect(screen.getByText('Fix the marked box to see the answer.')).toBeTruthy();
  });
});

/** Board row 460: the calculators say what is wrong, keep a panel where the answer goes, and take a typed figure. */
describe('CalculatorsView, what a wrong figure gets', () => {
  const TABS = ['Compound interest', 'Dividends', 'Position size', 'Growth rate and Rule of 72', 'Dollar-cost averaging', 'Profit target'];
  const errorOf = (field: HTMLElement) => {
    const id = field.getAttribute('aria-describedby');
    return id ? document.getElementById(id)?.textContent ?? null : null;
  };
  const type = (label: string, value: string) => {
    const field = screen.getByLabelText(label) as HTMLInputElement;
    fireEvent.change(field, { target: { value } });
    return field;
  };

  it('keeps an emptied entry box empty, says what to type, and says why there is no answer', () => {
    render(<CalculatorsView />);
    open('Position size');
    const entry = type('Entry price', '');
    expect(entry.value).toBe('');
    expect(errorOf(entry)).toBe('Enter a price above 0.');
    expect(screen.getByText('Fix the marked box to see the answer.')).toBeTruthy();
  });

  it('does not size a stop above the entry, or one equal to it', () => {
    render(<CalculatorsView />);
    open('Position size');
    const stop = type('Stop price', '150');
    expect(errorOf(stop)).toBe('A stop for a buy sits below the entry. Enter a price under the entry.');
    expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
    fireEvent.change(stop, { target: { value: '100' } });
    expect(errorOf(stop)).toBe('Entry and stop are the same, so there is no risk to size. Enter a stop below the entry.');
    fireEvent.change(stop, { target: { value: '95' } });
    expect(stop.getAttribute('aria-invalid')).toBeNull();
    expect(answer()).toContain('Position size87shares');
  });

  it('names each box when more than one is wrong, since their lines sit together under the form', () => {
    render(<CalculatorsView />);
    open('Position size');
    const entry = type('Entry price', '');
    expect(errorOf(entry)).toBe('Enter a price above 0.');
    const account = type('Account', '10');
    expect(errorOf(entry)).toBe('Entry price: Enter a price above 0.');
    expect(errorOf(account)).toBe('Account: Enter a figure between $1,000 and $100,000,000.');
  });

  it('refuses a negative price and a price of twenty 9s in a sentence', () => {
    render(<CalculatorsView />);
    open('Position size');
    expect(errorOf(type('Entry price', '-50'))).toBe('Enter a price above 0.');
    expect(errorOf(type('Entry price', '9'.repeat(20)))).toBe('That price is too large. Enter a price under 1,000,000.');
    expect(document.body.textContent).not.toContain('100000000000000000000');
  });

  it('shows whole shares, and the fraction only when asked; what is at risk is for the shares shown', () => {
    render(<CalculatorsView />);
    open('Position size');
    type('Stop price', '93');
    // $7 a share to the stop and $0.72 of costs: 500 / 7.72 is 64.7668 shares. 64 lose $448 and $46.08 of costs.
    expect(answer()).toBe('Position size64shares$6,400, risking $494.08 with costs.');
    expect(row('Risk a trade')).toBe('$500');
    fireEvent.click(partShares());
    expect(answer()).toBe('Position size64.7668shares$6,476.68, risking $500 with costs.');
  });

  it('never hides a fraction: 10.0978 shares shows as 10 with the exact figure beside it, then in full', () => {
    render(<CalculatorsView />);
    open('Position size');
    // 0.1% of $61,740 is $61.74 at risk, less $6 of minimum brokerage; $5.52 a share is 10.0978 shares.
    type('Account', '61740');
    type('Risk % a trade', '0.1');
    expect(answer()).toContain('Position size10shares');
    expect(screen.getByText('Rounded down from 10.0978')).toBeTruthy();
    fireEvent.click(partShares());
    expect(answer()).toContain('Position size10.0978shares');
    expect(screen.queryByText(/Rounded down/)).toBeNull();
  });

  it('never hides a fraction: half a share shows as 0 with the exact figure in the sentence, then in full', () => {
    render(<CalculatorsView />);
    open('Position size');
    // 1% of $1,000 is $10 at risk, less $6 of minimum brokerage; $6.44 to the stop and $1.56 of slip is half a share.
    type('Account', '1000');
    type('Entry price', '300');
    type('Stop price', '293.56');
    expect(answer()).toBe('Position size0sharesLess than one whole share fits this risk: the exact figure is 0.5.');
    fireEvent.click(partShares());
    expect(answer()).toBe('Position size0.5shares$150, risking $10 with costs.');
  });

  it('says no share fits when the cost to buy and sell is over the risk on its own', () => {
    render(<CalculatorsView />);
    open('Position size');
    // 0.1% of $1,000 is $1; the brokerage alone is $6.
    type('Account', '1000');
    type('Risk % a trade', '0.1');
    expect(answer()).toBe('Position size0sharesNo share fits: the cost to buy and sell alone is over this risk.');
    fireEvent.click(partShares());
    expect(answer()).toBe('Position size0sharesNo share fits: the cost to buy and sell alone is over this risk.');
  });

  it('says when the size is more than the account can hold, and not when it is exactly the account', () => {
    render(<CalculatorsView />);
    open('Position size');
    // 2% of $10,000 is $200 at risk; $1 a share to the stop and $0.72 of costs is 116 shares, $11,600.
    type('Account', '10000');
    type('Risk % a trade', '2');
    type('Stop price', '99');
    expect(answer()).toBe('Position size116shares$11,600, risking $199.52 with costs.More than the $10,000 account can hold.');
    expect(row('Most you could hold')).toBe('100 shares');
    // 1.72% is $172 at risk: 100 shares, $10,000, the whole account and no more.
    type('Risk % a trade', '1.72');
    expect(answer()).toBe('Position size100shares$10,000, risking $172 with costs.');
  });

  it('checks the shares shown against the account: 3 whole shares fit where 3.3936 do not', () => {
    render(<CalculatorsView />);
    open('Position size');
    // 2.1% of $1,000 is $21 at risk, less $6 of brokerage; $2.86 to the stop and $1.56 of slip is 3.3936 shares.
    type('Account', '1000');
    type('Risk % a trade', '2.1');
    type('Entry price', '300');
    type('Stop price', '297.14');
    expect(answer()).toBe('Position size3shares$900, risking $19.26 with costs.');
    fireEvent.click(partShares());
    expect(answer()).toBe('Position size3.3936shares$1,018.08, risking $21 with costs.More than the $1,000 account can hold.');
  });

  it('says nothing about rounding when the figure is already whole', () => {
    render(<CalculatorsView />);
    open('Position size');
    // 1% of $57,200 is $572; $5.72 a share with costs is 100 shares.
    type('Account', '57200');
    expect(answer()).toContain('Position size100shares');
    expect(screen.queryByText(/exact figure|Rounded down/)).toBeNull();
  });

  it('takes any account size typed, and keeps its cents', () => {
    render(<CalculatorsView />);
    open('Position size');
    type('Account', '123456');
    expect(row('Risk a trade')).toBe('$1,234.56');
  });

  it.each(TABS)('%s: every figure is a labelled box, two across, with no slider', (tab) => {
    render(<CalculatorsView />);
    open(tab);
    const boxes = [...document.querySelectorAll<HTMLInputElement>('input')];
    expect(boxes.length).toBeGreaterThanOrEqual(3);
    for (const box of boxes) {
      expect(box.type, box.id).toBe('number');
      expect(box.labels?.length, box.id).toBe(1);
      expect(box.className, box.id).toContain('h-11');
      expect(box.parentElement?.parentElement?.className, box.id).toContain('grid-cols-2');
    }
  });

  it('says the range when a typed figure is outside it', () => {
    render(<CalculatorsView />);
    open('Compound interest');
    expect(errorOf(type('Yearly rate %', '250'))).toBe('Enter a figure between 0% and 20%.');
    expect(screen.getByText('Fix the marked box to see the answer.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
  });

  it('keeps a fractional month visible and refuses to round it into DCA purchases', () => {
    render(<CalculatorsView />);
    open('Dollar-cost averaging');
    const months = type('Months', '2.5');
    expect(months.value).toBe('2.5');
    expect(months.getAttribute('inputmode')).toBe('numeric');
    expect(errorOf(months)).toBe('Enter a whole number.');
    expect(screen.getByText('Fix the marked box to see the answer.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();

    fireEvent.change(months, { target: { value: '3' } });
    expect(errorOf(months)).toBeNull();
    expect(answer()).toContain('units for $3,000');
  });

  it('refuses part of a year where the sums run a whole year at a time', () => {
    render(<CalculatorsView />);
    for (const tab of ['Compound interest', 'Dividends']) {
      open(tab);
      expect(errorOf(type('Years', '2.5'))).toBe('Enter a whole number.');
      expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
    }
    // A growth rate can be worked out over any stretch of time.
    open('Growth rate and Rule of 72');
    expect(errorOf(type('Years', '2.5'))).toBeNull();
    expect(answer()).toContain('a year');
  });
});

describe('CalculatorsView, each answer as a picture (practice-calculators-b-v3.html)', () => {
  const picture = (name: RegExp) => screen.getByRole('img', { name });
  const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('compound interest draws the balance against what was put in, with the space between them shaded', () => {
    render(<CalculatorsView />);
    open('Compound interest');
    const chart = picture(/^The balance over 10 years: \$106,639 from \$70,000 put in$/);
    expect(chart.querySelector('[data-line="own"]')).toBeTruthy();
    expect(chart.querySelector('[data-line="index"]')).toBeTruthy();
    // The space between the lines is the interest.
    expect(chart.querySelector('[data-wash="ahead"]')).toBeTruthy();
    const plot = chart.parentElement!;
    expect(plot.textContent).toContain('$100k');
    expect(plot.textContent).toContain('$50k');
    expect(plot.textContent).toContain('$0');
    expect(Array.from(plot.querySelectorAll('[data-foot-day]'), (day) => day.textContent)).toEqual(['Now', 'Year 5', 'Year 10']);
    expect(within(screen.getByRole('list', { name: 'Lines in the chart' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Balance', 'What you put in']);
  });

  it('position size draws the account as one bar: the position, and the end of it lost at the stop', () => {
    render(<CalculatorsView />);
    open('Position size');
    for (const [label, value] of [['Account', '10000'], ['Entry price', '127.50'], ['Stop price', '117.50']]) set(label, value);
    const bar = picture(/^\$1,020 of the \$10,000 account is in the position, and \$91\.30 is lost at the stop$/);
    const fills = Array.from(bar.querySelectorAll<HTMLElement>('[data-range-fill]'), (fill) => [fill.dataset.rangeFill, fill.style.left, fill.style.width]);
    // The two together are the position's share of the account, 10.2%; the amber end is the 0.9% lost at the stop.
    expect(fills).toEqual([['In the position:', '0%', '9.3%'], ['Lost at the stop:', '9.3%', '0.9%']]);
    expect(bar.querySelector('[data-range-fill="Lost at the stop:"]')!.className).toContain('bg-accent');
    const drawn = bar.closest('[data-range-bar]')!;
    expect(drawn.querySelector('[data-range-head]')!.textContent).toBe('Your account $10,000');
    expect(drawn.textContent).toContain('In the position: $1,020');
    expect(drawn.textContent).toContain('Lost at the stop: $91.30');
  });

  it('draws no account bar when no share fits', () => {
    render(<CalculatorsView />);
    open('Position size');
    for (const [label, value] of [['Account', '1000'], ['Risk % a trade', '0.1'], ['Entry price', '300'], ['Stop price', '299']]) set(label, value);
    expect(answer()).toContain('Position size0shares');
    expect(document.querySelector('[data-range-bar]')).toBeNull();
  });

  it('dividends leads with the last year, and draws income for each year as a line', () => {
    render(<CalculatorsView />);
    open('Dividends');
    set('Dividend growth %', '5');
    expect(answer()).toMatch(/^Income in year 10\$\d+(\.\d\d)?\+\$\d+(\.\d\d)? on year 1\$[\d,]+ over the 10 years$/);
    const chart = picture(/^Income each year: \$350 in year 1, \$\d+(\.\d\d)? in year 10$/);
    expect(chart.querySelector('[data-line]')!.getAttribute('class')).toContain('stroke-positive');
    expect(Array.from(chart.parentElement!.querySelectorAll('[data-foot-day]'), (day) => day.textContent)).toEqual(['Year 1', 'Year 10']);
    // Reinvesting is a row of the answer's card now, with the results the face does not show one tap down.
    expect(screen.getByRole('switch', { name: 'Reinvest dividends' }).closest('ul')!.contains(screen.getByText('Final value'))).toBe(true);
    expect((screen.getByText('More results').closest('details') as HTMLDetailsElement).open).toBe(false);
  });

  it('growth rate draws the line from the start value to the end value', () => {
    render(<CalculatorsView />);
    open('Growth rate and Rule of 72');
    const chart = picture(/^\$10,000 to \$20,000 over 5 years, at 14\.9% a year$/);
    const points = chart.querySelector('[data-line]')!.getAttribute('d')!.slice(1).split(' L');
    expect(points).toHaveLength(25);
    expect(Array.from(chart.parentElement!.querySelectorAll('[data-foot-day]'), (day) => day.textContent)).toEqual(['Now', 'Year 5']);
    set('End value', '5000');
    expect(answer()).toContain('Doubling time: never at this rate (Rule of 72)');
    expect(picture(/^\$10,000 to \$5,000/).querySelector('[data-line]')!.getAttribute('class')).toContain('stroke-negative');
  });

  it('dollar-cost averaging marks each purchase on the price line, with the average cost dashed across it', () => {
    render(<CalculatorsView />);
    open('Dollar-cost averaging');
    set('Months', '6');
    const chart = picture(/^The price over 6 months, \$48\.00 to \$50\.00, with \$1,000 bought each month at an average cost of \$\d+\.\d\d$/);
    const plot = chart.parentElement!;
    expect(Array.from(plot.querySelectorAll<HTMLElement>('[data-buy]'), (mark) => mark.dataset.buy)).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(chart.querySelectorAll('[data-level]')).toHaveLength(1);
    expect(Array.from(plot.querySelectorAll('[data-foot-day]'), (day) => day.textContent)).toEqual(['Month 1', 'Month 6']);
    expect(within(screen.getByRole('list', { name: 'Marks on the chart' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Bought $1,000', 'Average cost']);
    // One month is one purchase: there is no line to draw.
    set('Months', '1');
    expect(screen.queryByRole('list', { name: 'Marks on the chart' })).toBeNull();
  });

  it('dollar-cost averaging gives each line its own price for a share under ten cents', () => {
    render(<CalculatorsView />);
    open('Dollar-cost averaging');
    set('Price at the start', '0.02');
    set('Price now', '0.03');
    const plot = picture(/^The price over 12 months/).parentElement!;
    const marks = (plot.textContent!.match(/\$[\d.]+/g) ?? []);
    expect(marks).toEqual(['$0.03', '$0.0275', '$0.025', '$0.0225', '$0.02']);
  });

  it('profit target puts the stop, the entry and the target on one price line', () => {
    render(<CalculatorsView />);
    open('Profit target');
    const line = picture(/^Entry \$100\.00 and target \$110\.00: \$928 profit at the target after costs, \$\d+(\.\d\d)? lost at the stop$/);
    const card = line.closest('.terminal-panel')!;
    for (const price of ['$95.00', '$100.00', '$110.00', '+$928']) expect(card.textContent).toContain(price);
    // A target the costs use up: the answer keeps its words, and green never sits on a minus.
    set('Target %', '0.1');
    expect(answer()).toBe('Reward to riskCosts use up the target');
    expect(screen.getByRole('img', { name: /loss at the target after costs/ })).toBeTruthy();
  });

  it('holds the answer back in an amber notice while a box is wrong', () => {
    render(<CalculatorsView />);
    open('Position size');
    set('Stop price', '100');
    const notice = screen.getByRole('status');
    expect(notice.textContent).toBe('Fix the marked box to see the answer.');
    expect(notice.className).toContain('bg-accent-tint');
    expect(screen.queryByRole('img')).toBeNull();
  });
});

describe('CalculatorsView on a laptop', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the list on the left with a calculator open beside it, the first until one is picked', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1024px)', addEventListener: () => {}, removeEventListener: () => {} }));
    render(<CalculatorsView />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Calculators');
    expect(screen.getByRole('list', { name: 'The six calculators' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Compound interest');
    expect(screen.getByRole('region', { name: 'Answer' }).textContent).toContain('Final balance');
    open('Profit target');
    expect(screen.getByRole('list', { name: 'The six calculators' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Calculators');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Profit target');
    expect(screen.queryByRole('button', { name: 'Back to Calculators' })).toBeNull();
    // One source line: the open calculator's.
    expect(screen.getAllByRole('link', { name: 'How it works' })).toHaveLength(1);
  });
});
