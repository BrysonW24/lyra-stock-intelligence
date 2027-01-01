import { expect, it } from 'vitest';
import { distinctReports } from '../distinct-reports';

const row = (title: string, symbols: string[], at: string) => ({
  title, symbols, publisher: 'North', url: 'https://north.example/live/market', publishedAt: at,
});

it('keeps separate rolling posts under a reused URL', () => {
  const first = row('SYN opens first facility', ['SYN'], '2026-12-29T12:00:00Z');
  const second = row('SYN closes second facility', ['SYN'], '2026-12-29T12:10:00Z');
  expect(distinctReports([first, second], x => x)).toHaveLength(2);
});

it('scopes a correction to its issuer on a reused rolling URL', () => {
  const syn = row('SYN ships 80 units today', ['SYN'], '2026-12-29T12:00:00Z');
  const other = row('ABC ships 80 units today', ['ABC'], '2026-12-29T12:00:00Z');
  const corrected = row('Correction: SYN ships 8 units today', ['SYN'], '2026-12-29T12:10:00Z');
  const shown = distinctReports([syn, other, corrected], x => x);
  expect(shown).toContain(other);
  expect(shown).toContain(corrected);
  // Rolling pages may contain both original and correction posts; no verified
  // article ID ties them, so their relationship remains unresolved here.
});
