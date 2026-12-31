import { describe, expect, it } from 'vitest';
import { distinctAwards } from '@/lib/award-identity';
import type { GovAward } from '@/lib/gov-awards';

const award: GovAward = {
  id: 'usa-orb-s1', region: 'US', kind: 'contract', recipient: 'Orbit Works', agency: 'Example',
  theme: 'power', date: '2026-03-01', amount: '$72', amountUsd: 72, summary: 'Synthetic', why: '',
  tickers: ['ORB'], source: { name: 'USAspending', domain: 'usaspending.gov', url: 'https://www.usaspending.gov/award/ONE' },
};
const alias = { ...award, id: 'usa-orb-z9', source: { ...award.source, url: award.source.url + '?view=history' } };

describe('award attribution on repeated reads', () => {
  it('preserves a common ticker and record key for aliases in either order', () => {
    for (const input of [[award, alias], [alias, award]]) {
      const once = distinctAwards(input);
      expect(once).toEqual([award]);
      expect(distinctAwards(once)).toEqual(once);
    }
  });

  it('does not let the first or last search assign a shared record to one ticker', () => {
    const parent = { ...alias, id: 'usa-top-z9', tickers: ['TOP'] };
    for (const input of [[award, parent], [parent, award], [award, parent, award], [award, { ...alias, tickers: [] }]]) {
      const once = distinctAwards(input);
      expect(once).toEqual([{ ...award, tickers: [] }]);
      expect(distinctAwards(once)).toEqual(once);
    }
  });
});
