import { describe, expect, it } from 'vitest';
import { countWords } from '../EconomyReport';
import { indicator } from '@/lib/economy/__tests__/fixtures';

const seen = { value: 4.6, period: '2026-10' };
const rba = indicator('cashRate', { ...seen, agency: 'RBA', provenance: 'live' });
const abs = indicator('cpi', { ...seen, agency: 'ABS', provenance: 'live' });
const through = indicator('gdp', { ...seen, agency: 'ABS', provenance: 'kept', kept: { readAt: '2026-12-25T01:00:00Z', via: 'H1' } });
const earlier = indicator('wages', { ...seen, agency: 'ABS', provenance: 'kept', kept: { readAt: '2026-12-24T01:00:00Z' } });
const blank = indicator('housePrices', { agency: 'ABS', provenance: 'unavailable' });

describe('the count over the Economy page', () => {
  it('says where each group of figures came from', () => {
    expect(countWords([rba, rba, through, through, earlier, blank])).toBe('6 figures · 2 from the RBA · 2 ABS figures through the RBA · 1 from an earlier read · 1 not read');
  });
  it('names both agencies when both answered', () => {
    expect(countWords([rba, abs, blank])).toBe('3 figures · 2 from the ABS and RBA · 1 not read');
  });
  it('leaves out a group with none in it, and says one figure as one', () => {
    expect(countWords([through])).toBe('1 figure · 1 ABS figure through the RBA');
  });
});
