/** An answer given no index figure never says what an index or the whole market did. Every company is made up. */
import { describe, expect, it } from 'vitest';
import { guardIndexClaims, indexMoveGiven, NO_INDEX_READ } from '@/lib/ai/index-claims';

/** Solo's read: the names Lyra lists, no index. */
const SOLO = [
  'MACRO: the market strip on screen is SAMPLE data - quote nothing from it. If asked about the market, answer from MARKET READ below and say what it covers.',
  "MARKET READ (Lyra's own read of the US session of Thu 31 Dec, worked out by code from the closing prices of the names Lyra lists - it covers those names, not an index or the whole market; the same read Updates shows):",
  '- The session: 43 closed higher, 17 lower, 2 flat. Middle move +0.4%.',
].join('\n');
/** The main site's hourly snapshot gives each index its own move. */
const MAIN = 'MACRO (live hourly snapshot): regime risk on, VIX 14.2 (+1.10%) on 2026-12-31, S&P500 -0.90% on 2026-12-31, Nasdaq -1.10% on 2026-12-31.';

describe('a claim about an index with no index figure', () => {
  it('knows when an index move was given', () => {
    expect(indexMoveGiven(SOLO)).toBe(false);
    expect(indexMoveGiven(MAIN)).toBe(true);
  });

  it.each([
    'This was not a story driven at the index level.',
    'The S&P 500 closed lower on the day.',
    'The major indexes were mixed.',
    'The broader market sold off.',
    'The Nasdaq led the way higher.',
    'It was a quiet day at the index level.',
    'The whole market was up.',
    'Nothing moved the indices today.',
    // Many companies under an index's name is the market, not one company: a reader's third round.
    'Nasdaq stocks fell on Thursday.',
    'S&P 500 companies mostly fell.',
    'Nasdaq stocks fell across the board.',
  ])('is replaced with what the read covers: %s', (claim) => {
    expect(guardIndexClaims(claim, SOLO)).toEqual({ text: NO_INDEX_READ, corrected: true });
  });

  it('is the walk\'s own answer, put right, with the figures beside it kept', () => {
    const said = 'Not a story driven at the index level: 43 of the names Lyra lists closed higher and 17 lower.\n- HLDN +6.2%\n- CNDL -4.1%';
    expect(guardIndexClaims(said, SOLO)).toEqual({
      text: `${NO_INDEX_READ} 43 of the names Lyra lists closed higher and 17 lower.\n- HLDN +6.2%\n- CNDL -4.1%`,
      corrected: true,
    });
  });

  it.each([
    ['HLDN rose 6.2% while the S&P 500 fell 0.9%.', `${NO_INDEX_READ} HLDN rose 6.2%.`],
    ['The broader market sold off, but HLDN closed at US$134.85.', `${NO_INDEX_READ} HLDN closed at US$134.85.`],
    ['The S&P 500 fell today, which may weigh on HLDN.', NO_INDEX_READ],
  ])('keeps the rest of the sentence: %s', (said, put) => {
    expect(guardIndexClaims(said, SOLO)).toEqual({ text: put, corrected: true });
  });

  it('is said once, however many sentences made the claim', () => {
    const out = guardIndexClaims('The S&P 500 fell. The Nasdaq fell too. 43 names closed higher.', SOLO);
    expect(out.text).toBe(`${NO_INDEX_READ} 43 names closed higher.`);
  });

  it('keeps a list row\'s mark', () => {
    expect(guardIndexClaims('Today:\n- The index was flat\n- HLDN +6.2%', SOLO).text).toBe(`Today:\n- ${NO_INDEX_READ}\n- HLDN +6.2%`);
  });

  it.each([
    'This read covers the names Lyra lists, not an index or the whole market.',
    'An index is a basket of shares that stands for a market.',
    'QQQT is a fund that tracks the Nasdaq 100 and it rose 1.2%.',
    'Of the names Lyra lists, 43 closed higher and 17 lower.',
    'HLDN rose 6.2%, the biggest rise on the list.',
    'The market read is the same one Updates shows.',
    "HLDN's relative strength index rose to 45, inside the reset band.",
    'DOWC rose 2.1% and closed higher.',
    // Two readers' sentences, each true and each replaced by the first rule. The Nasdaq as an exchange:
    'Halden closed at US$134.85 on the Nasdaq on Thursday.',
    'Halden (NASDAQ: HLDN) fell 1.3% on Thursday.',
    'HLDN is a Nasdaq-listed chip maker and it rose 6.2%.',
    // The index as what a company is in, and a currency's index: a reader's second round.
    'Halden, a Nasdaq stock, rose 2%.',
    'Halden is a Nasdaq 100 company and rose 6.2%.',
    'Candela, an S&P 500 member, fell 1.1% on Thursday.',
    'The trade-weighted index fell 0.4%.',
    // A general statement, a past year, and joining an index.
    'When the whole market falls, most shares fall with it.',
    'In 2008 the S&P 500 fell 38%.',
    'It was added to the S&P 500 in 2024 and its shares rose 6%.',
    // The read's own count, with what it covers, as the prompt asks for it.
    'Of the 62 names Lyra lists (not an index or the whole market), 43 closed higher and 17 closed lower.',
  ])('leaves alone: %s', (said) => {
    expect(guardIndexClaims(said, SOLO)).toEqual({ text: said, corrected: false });
  });

  it('changes nothing when the index figures were given', () => {
    const said = 'The S&P 500 fell 0.90% and the Nasdaq fell 1.10% on 31 Dec.';
    expect(guardIndexClaims(said, MAIN)).toEqual({ text: said, corrected: false });
  });
});
