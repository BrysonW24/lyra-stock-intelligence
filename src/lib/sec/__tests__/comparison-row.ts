/** One made-up row of filing_comparisons, as workers/filing_compare/nightly.py writes it. */
const OLD = { filed: '2025-02-05', url: 'https://www.sec.gov/Archives/edgar/data/77/000000007725000001/old.htm' };
const NEW = { filed: '2026-02-04', url: 'https://www.sec.gov/Archives/edgar/data/77/000000007726000001/new.htm' };
const section = { part: null, before_report: OLD, after_report: NEW, before_url: null, after_url: null, moved: 0, words: null, tables_left_out: { before: 0, after: 0 }, changes_total: 0, changes: [] as unknown[] };

export const COMPARISON_ROW = {
  accession: '0000000077-26-000001', symbol: 'ADBE', form: '10-K', filed: NEW.filed, url: NEW.url, state: 'compared', reason: null,
  earlier: { accession: '0000000077-25-000001', period: '2024-12-31', ...OLD }, corrected: [], read_at: '2026-12-30T12:00:00+00:00',
  sections: [
    {
      ...section, item: '1A', state: 'changed', after_url: `${NEW.url}#risks`, words: { before: 100, after: 100, removed: 10, added: 16 }, changes_total: 3,
      changes: [
        { kind: 'changed', before: [['We buy from ', false], ['one supplier', true], ['.', false]], after: [['We buy from ', false], ['two suppliers', true], ['.', false]] },
        { kind: 'added', before: null, after: [['Some customers now make their own.', true]], moved_from: [null, '3'] },
        { kind: 'removed', before: [['We have one site.', true]], after: null },
      ],
    },
    { ...section, item: '3', state: 'changed', words: { before: 1000, after: 900, removed: 4, added: 0 }, changes_total: 1, changes: [{ kind: 'removed', before: [['A case was closed.', true]], after: null }] },
    { ...section, item: '7A', state: 'same' },
    { ...section, item: '9A', state: 'not_found', not_found_in: ['before'], before_report: null },
  ],
};
