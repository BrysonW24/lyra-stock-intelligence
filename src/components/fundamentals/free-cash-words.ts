import type { AnnualFigures } from '@/lib/sec/parse';

/** "US$5.2bn", "minus US$0.8bn". `beside` is the figure it is read against: both are then in one size, unless this one would show as nought. */
export function usdWords(value: number, beside: number | null = null): string {
  const own = Math.abs(value);
  const larger = Math.max(own, Math.abs(beside ?? 0));
  const size = larger >= 999.5e6 && own / (larger >= 999.5e9 ? 1e12 : 1e9) < 0.1 ? own : larger;
  const [scale, unit, places] = size >= 999.5e9 ? [1e12, 'tn', 2] : size >= 999.5e6 ? [1e9, 'bn', 1] : size >= 999.5e3 ? [1e6, 'm', 1] : [1, '', 0];
  const figure = own / scale;
  return `${value < 0 ? 'minus ' : ''}US$${figure.toLocaleString('en-US', { minimumFractionDigits: figure >= 100 ? 0 : places, maximumFractionDigits: figure >= 100 ? 0 : places })}${unit}`;
}

export interface FreeCashWords {
  title: string;
  /** One quiet sentence under the bars. */
  note: string;
  /** A second, only where a share below one can read low for this reason. */
  also?: string;
}

/** "75 cents", "US$1.20", for each dollar of profit. */
function perDollar(free: number, profit: number): string {
  const cents = Math.round((free / profit) * 100);
  if (cents < 1) return 'Less than 1 cent';
  return cents < 100 ? `${cents} ${cents === 1 ? 'cent' : 'cents'}` : `US$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Does profit turn into cash (free-cash-and-price-spread-v3.html)? A share is given only for a year with both a profit and
 * free cash. A loss, cash going out or a figure the report leaves out is said in words, and never counted as nought.
 */
export function freeCashWords({ netIncome: profit, freeCashFlow: free, bank }: Pick<AnnualFigures, 'netIncome' | 'freeCashFlow' | 'bank'>): FreeCashWords {
  if (bank) return { title: 'Free cash is not worked out for a bank', note: 'Loans and deposits run through a bank\u2019s cash, so none of it is cash to spare.' };
  // The accounts do not say which of the two was missing, so neither is named as the one.
  if (free === null) return { title: 'Free cash is not known', note: 'The report leaves out the cash from running the business, or the spending on equipment.' };
  if (profit === null) return { title: 'Profit is not known', note: 'The report does not give a profit to set the free cash against.' };
  if (profit < 0) return {
    title: 'It made a loss, so there is no share to show',
    note: free > 0 ? 'Free cash can be above nought in a year with a loss.' : free < 0 ? 'It used up cash as well.' : 'No cash was left over either.',
  };
  if (profit === 0) return { title: 'It made no profit, so there is no share to show', note: 'Free cash is what is left after running the business and buying equipment.' };
  if (free < 0) return { title: 'It used up cash while making a profit', note: 'It spent more on running and equipment than it took in.' };
  if (free === 0) return { title: 'No cash was left from its profit', note: 'It spent as much on running and equipment as it took in.' };
  return {
    title: `${perDollar(free, profit)} of free cash for each dollar of profit`,
    note: free > profit ? 'One year can be lifted by customers paying early.' : 'Free cash is what is left after running the business and buying equipment.',
    // Net income is the whole company's, a part sold that year and its gain included. Free cash is not.
    ...(free < profit ? { also: 'Profit can include a part of the business sold that year.' } : {}),
  };
}
