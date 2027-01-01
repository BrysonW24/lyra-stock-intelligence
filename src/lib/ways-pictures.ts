/**
 * The picture on each guide (learn-ways-to-invest-v4.html): one figure a reader can move, and what it comes to at every
 * point. Made-up prices throughout. Kept apart from the drawing so each sum is tested on its own.
 */
export type SliderPicture = 'call' | 'put' | 'short' | 'future' | 'margin' | 'fee' | 'lvr';
/** `four` is the one still picture: the four sides of an option. */
export type WayPicture = SliderPicture | 'four';

export interface Slider {
  title: string;
  min: number;
  max: number;
  step: number;
  start: number;
  ends: [string, string];
  /** What the handle is set to, in words. */
  says: (at: number) => string;
  /** A gain or a loss; an amount of money; or the loan as a percent of what the shares are worth. */
  kind: 'gain' | 'money' | 'loan';
  worth: (at: number) => number;
  /** The small line under the figure. */
  note: (at: number) => string;
  money: '$' | 'US$';
}

const signed = (n: number, unit: string) => `${n > 0 ? '+' : ''}${n}${unit}`;
const gained = (n: number) => (n > 0 ? 'Gained' : n < 0 ? 'Lost' : 'Even');

const OPTION = { strike: 50, premium: 3, shares: 100 };
const call = (price: number) => (Math.max(0, price - OPTION.strike) - OPTION.premium) * OPTION.shares;
const put = (price: number) => (Math.max(0, OPTION.strike - price) - OPTION.premium) * OPTION.shares;
const short = (price: number) => (50 - price) * 100;
const future = (points: number) => points * 5;
/** The deposit on the one futures contract, in US dollars. */
export const FUTURE_DEPOSIT = 2500;
/** $10,000 of your own beside $10,000 borrowed. */
const margin = (move: number) => 200 * move;
/** That loan over what the shares are worth, in percent. */
export const marginLoan = (move: number) => 10_000 / (200 * (1 + move / 100));
export const MARGIN_LIMIT = 70;
/** $15,000 lent on $50,000 of shares, in percent. */
const shareLoan = (move: number) => 15_000 / (500 * (1 + move / 100));
export const LOAN_LIMIT = 50;
/** $10,000 for 20 years at 7% a year, less the fee. `fee` is in hundredths of a percent. */
const afterFee = (fee: number) => 10_000 * Math.pow(1.07 - fee / 10_000, 20);

/** "+$700", "-US$3,000", "$0". */
export function moneyWords(amount: number, money: '$' | 'US$' = '$', sign = false): string {
  const whole = Math.round(amount);
  const mark = whole < 0 ? '-' : sign && whole > 0 ? '+' : '';
  return `${mark}${money}${Math.abs(whole).toLocaleString('en-AU')}`;
}

export const SLIDERS: Record<SliderPicture, Slider> = {
  call: { title: 'Try it', min: 30, max: 80, step: 1, start: 60, ends: ['$30', '$80'], says: (at) => `Share ends at $${at}`, kind: 'gain', worth: call, note: (at) => gained(call(at)), money: '$' },
  put: { title: 'Try it', min: 20, max: 70, step: 1, start: 40, ends: ['$20', '$70'], says: (at) => `Share ends at $${at}`, kind: 'gain', worth: put, note: (at) => gained(put(at)), money: '$' },
  short: { title: 'Try it', min: 10, max: 110, step: 1, start: 35, ends: ['$10', '$110'], says: (at) => `Share goes to $${at}`, kind: 'gain', worth: short, note: (at) => gained(short(at)), money: '$' },
  future: {
    title: 'Try it', min: -800, max: 800, step: 25, start: 100, ends: ['-800', '+800'],
    says: (at) => `Index moves ${signed(at, ' points')}`, kind: 'gain', worth: future, money: 'US$',
    note: (at) => (future(at) < -FUTURE_DEPOSIT ? 'You owe more than the US$2,500 deposit' : 'Deposit US$2,500'),
  },
  margin: {
    title: 'Try it', min: -50, max: 50, step: 1, start: 20, ends: ['-50%', '+50%'],
    says: (at) => `Shares move ${signed(at, '%')}`, kind: 'gain', worth: margin, money: '$',
    note: (at) => (marginLoan(at) > MARGIN_LIMIT ? 'Margin call: the loan is over 70%' : `With no loan: ${moneyWords(margin(at) / 2, '$', true)}`),
  },
  fee: {
    title: 'What a fee does', min: 0, max: 150, step: 5, start: 10, ends: ['0%', '1.5%'],
    says: (at) => `Fee of ${(at / 100).toFixed(2)}% a year`, kind: 'money', worth: afterFee, money: '$',
    note: () => '$10,000 after 20 years, growing 7% a year',
  },
  lvr: {
    title: 'Try it', min: -60, max: 20, step: 1, start: -10, ends: ['-60%', '+20%'],
    says: (at) => `Shares move ${signed(at, '%')}`, kind: 'loan', worth: shareLoan, money: '$',
    note: (at) => (shareLoan(at) >= LOAN_LIMIT ? 'At the limit: add money or sell' : 'The loan, next to what the shares are worth'),
  },
};

export function sliderFigure(slider: Slider, at: number): string {
  const worth = slider.worth(at);
  return slider.kind === 'loan' ? `${Math.round(worth)}%` : moneyWords(worth, slider.money, slider.kind === 'gain');
}
