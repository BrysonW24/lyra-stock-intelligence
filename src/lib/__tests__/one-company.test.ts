/** Two share classes are one company, however the ticker is written; two companies never are. */
import { describe, expect, it } from 'vitest';
import { byCompany, companyCount, companyOf } from '@/lib/one-company';
import { countedAs } from '@/lib/news/read-story-days';

describe('one company behind two tickers', () => {
  it('joins the classes, with a dot or a dash', () => {
    expect(companyOf('GOOG')).toBe(companyOf('GOOGL'));
    expect(companyOf('BRK-A')).toBe(companyOf('BRK.B'));
    expect(companyCount(['BRK-B', 'BRK.B', 'FOX', 'FOXA', 'NVDA'])).toBe(3);
  });

  it('leaves every other name as it is', () => {
    expect(companyOf('BHP.AX')).toBe('BHP.AX');
    // News Corp on the ASX is another listing, not a class in this list.
    expect(companyOf('NWS.AX')).toBe('NWS.AX');
    expect(companyCount(['CBA.AX', 'NAB.AX'])).toBe(2);
  });

  it('puts the classes side by side in one order, whichever comes first', () => {
    expect(byCompany(['GOOG', 'NVDA', 'GOOGL', 'GOOG'])).toEqual([['GOOGL', 'GOOG'], ['NVDA']]);
  });

  it('agrees with the news count about which name a second class is counted under', () => {
    expect(countedAs('GOOG')).toBe(companyOf('GOOG'));
  });
});
