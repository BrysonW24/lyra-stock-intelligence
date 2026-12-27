/** How the practice account writes money. An account that does not name its currency is all in plain dollars. */
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';

/** "+$1,234", "-A$12.34": the sign goes before the currency's. */
export function signedMoney(value: number, digits = 0, currency?: string): string {
  const size = Math.abs(value);
  const rounded = Number(size.toFixed(digits));
  const text = currency !== undefined ? (digits ? moneyNamed(size, currency) : wholeMoneyNamed(size, currency))
    : `$${size.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
  return `${rounded === 0 ? '' : value < 0 ? '-' : '+'}${text}`;
}

/** A share's price in the currency it trades in. */
export const sharePrice = (price: number, currency: string | null | undefined) => (currency === undefined ? `$${price}` : moneyNamed(price, currency));

export const cashText = (amount: number, currency?: string) => currency !== undefined ? wholeMoneyNamed(amount, currency) : '$' + amount.toLocaleString('en-US', { maximumFractionDigits: 0 });

/** "US$101k", "US$2.5k", "US$500". */
function shortMoney(amount: number, currency?: string): string {
  if (amount < 1000) return cashText(amount, currency);
  const [whole, part] = String(Number((amount / 1000).toFixed(2))).split('.');
  return `${cashText(Number(whole), currency)}${part ? `.${part}` : ''}k`;
}

/**
 * The figures beside the account's line, in the 54px there is for them. `marks` are its gridlines, as changes from the
 * money it started with. What the account is worth where every gridline is short that way ("US$101k", "US$9,500"); the
 * change itself where one is not, as with cash that started at US$87,350 ("+US$500").
 */
export function scaleMoney(start: number, marks: number[], currency?: string): (change: number) => string {
  const worths = marks.map((mark) => start + mark);
  if (worths.every((worth) => worth >= 0 && worth < 10_000)) return (change) => cashText(start + change, currency);
  if (worths.every((worth) => worth >= 0 && worth % 1000 === 0)) return (change) => shortMoney(start + change, currency);
  return (change) => `${change > 0 ? '+' : change < 0 ? '-' : ''}${shortMoney(Math.abs(change), currency)}`;
}
