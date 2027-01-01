import { expect, it } from 'vitest';
import { totalOf } from '@/components/gov/award-figures';
import { distinctAwards } from '@/lib/award-identity';
import { normaliseAward } from '@/lib/ingestion/usaspending';

const parent = { symbol: 'PAR', recipient: 'Seed Holdings', theme: 'power' };
const child = { symbol: 'SUB', recipient: 'Seed Inc', theme: 'power' };
const common = { 'Award ID': 'R7', 'Recipient Name': 'Seed Inc', 'Awarding Agency': 'Example', 'Recipient UEI': 'TEST00000001' };
const first = normaliseAward({ ...common, generated_internal_id: 'A', 'Award Amount': 100 }, parent);
const second = normaliseAward({ ...common, generated_internal_id: 'B', 'Award Amount': 200 }, child);
const late = normaliseAward({ ...common, 'Award Amount': 125 }, child);

it('preserves a genuine colon suffix when the corresponding unlinked revision arrives', () => {
  const raw = { ...first, id: 'usa-contract:A', recipientAwardKey: undefined };
  const changed = { ...late, id: raw.id, recipientAwardKey: undefined };
  expect(totalOf([raw, changed])).toBeNull();
  expect(totalOf([raw, { ...changed, id: 'usa-contract' }])).toBe(225);
});

it('keeps a split ambiguous across ticker aliases, JSON replay and a cap', () => {
  const split = distinctAwards([first, second]);
  const one = JSON.parse(JSON.stringify(split[0])) as typeof first;
  for (const input of [[one, late], [late, one]]) {
    const rows = distinctAwards(input);
    expect(totalOf(rows)).toBe(100);
    expect(rows.find((r) => r.amountIssue === 'unverified')?.amountUsd).toBeNull();
    expect(distinctAwards(rows)).toEqual(rows);
  }
  expect(totalOf([first, second, late])).toBe(300);
});

it('leaves other providers out of the USAspending subtotal even with a copied key or short ID', () => {
  const external = { ...late, source: { name: 'SAM.gov', domain: 'sam.gov', url: 'https://sam.gov/award/R7' } };
  for (const id of [first.id, 'sam-sub-r7']) {
    const rows = distinctAwards([{ ...external, id }, first]);
    expect(totalOf(rows)).toBe(100);
    expect(rows.find((r) => r.source.domain === 'sam.gov')?.amountIssue).toBe('unverified');
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
    expect(distinctAwards(rows)).toEqual(rows);
  }
});

it('recognises the legacy ticker slug when a previously split result was capped', () => {
  const old = { ...first, id: 'usa-zed-r7:A', tickers: ['ZED'], recipientAwardKey: undefined };
  const correction = { ...late, id: 'usa-zed-r7', tickers: ['ZED'], recipientAwardKey: undefined };
  const rows = distinctAwards([old, correction]);
  expect(totalOf(rows)).toBe(100);
  expect(rows[0]?.id).toBe(old.id);
  expect(rows[1]?.amountIssue).toBe('unverified');
});

it('keeps a split marker when the original local ID did not come from a ticker slug', () => {
  const raw = { ...first, id: 'usa-contract:A', recipientAwardKey: undefined };
  const other = { ...second, id: raw.id, recipientAwardKey: undefined };
  const saved = distinctAwards([raw, other]);
  const correction = { ...late, id: raw.id, recipientAwardKey: undefined };
  expect(totalOf([saved[0]!, correction])).toBe(100);
  expect(distinctAwards(saved)).toEqual(saved);
});
