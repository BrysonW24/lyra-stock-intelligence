# What a company might be worth: Vertiv, worked two ways

A study of method, from public accounts. It is not advice, and a range here is never a reason to buy or to sell. No page
in Lyra uses it.

| File | What it is |
|---|---|
| [`vertiv-2026-12-24.xlsx`](./vertiv-2026-12-24.xlsx) | The workbook. Start at "Read first" |
| [`vertiv.inputs.json`](./vertiv.inputs.json) | Every choice: three forecasts, the parts of the discount rate, the companies compared and the reason for each |
| [`vertiv.facts.json`](./vertiv.facts.json) | Every figure from the accounts, with its period, the day it was filed and its filing. Never edited by hand |

The sums are in [`src/lib/valuation/sums.ts`](../../src/lib/valuation/sums.ts). The lessons, the workbook and their tests
all use that one set. The fair-value card's own sums are in `src/lib/fair-value/estimate.ts`, on no screen yet. Where the two
do the same sum they give the same answer. The workbook also carries ordinary spreadsheet formulas, so a reader can follow and change
it. The build works each one out again and stops if any differs from the sums.

## Build it again

```bash
node scripts/valuation/build.mjs
```

The same three files give the same workbook, byte for byte. To try another forecast, change `vertiv.inputs.json` and build
again, or change a yellow cell in the workbook.

## Where the figures come from

`workers/valuation/read_accounts.py` reads SEC company facts, a closing price for each company from Yahoo Finance, and the US
Treasury's 10 year yield. It runs on GitHub only, stores nothing and is given no secret. It prints what it read, and
`scripts/valuation/keep-facts.mjs` keeps the lines the workbook uses.

- Nothing filed after the valuation date is used. Where a period was reported more than once by then, the newest report wins.
- Only annual and quarterly reports count. A proxy statement repeats net profit in its pay table, sometimes in the wrong unit.
- A figure that was not filed is shown as "Missing". It is never taken for zero without saying so.
- A multiple of a loss, or of a profit close to nothing, is left out and says why.
