/**
 * A theme's companies listed outside the US and Australia, by the ending of their ticker: where they trade and in what
 * money. For printing a price only. Lyra has no trading calendar for these exchanges, so none has a day's move, and
 * lib/symbols.ts goes on calling their currency unknown wherever money is added up.
 */
const ABROAD: Record<string, { place: string; currency: string; money: string }> = {
  PA: { place: 'Paris', currency: 'EUR', money: 'euros' },
  T: { place: 'Tokyo', currency: 'JPY', money: 'yen' },
};

export const listedAbroad = (symbol: string) => (symbol.includes('.') ? ABROAD[symbol.split('.').at(-1)!.toUpperCase()] : undefined);
