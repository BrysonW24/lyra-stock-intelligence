# Fundamentals and valuation reconciliation

## Reporting periods

The annual acceptance sample comprises 30 periods from ten issuers. The [statement transcription](../src/lib/sec/__tests__/fixtures/company-periods.printed.json) records a primary source URL for every period. Those printed amounts are separate from the [SEC Company Facts extraction](../src/lib/sec/__tests__/fixtures/company-periods.facts.json) fed into Lyra. The comparison uses each year's filing date as its cutoff.

| Issuer | Fiscal years ending in | Accounting cases |
| --- | --- | --- |
| Apple | 2024-2026 | 52- and 53-week fiscal years |
| Microsoft | 2016-2018 | Revenue recognition restatement |
| Oracle | 2024-2026 | Gross profit line absent |
| Western Digital | 2023-2025 | Losses and discontinued operations |
| AMD | 2017-2019 | Restated prior profit, and separate quarter share counts |
| Intel | 2023-2025 | Losses and reclassified results |
| Micron | 2023-2025 | Net loss followed by profit and lease treatment in debt |
| Snowflake | 2024-2026 | Losses, with monetary amounts printed in thousands |
| Salesforce | 2024-2026 | January year-end |
| Uber | 2019-2021 | Losses and current debt disclosed separately |

The [history reconciliation](../src/lib/sec/__tests__/performance.test.ts) independently recomputes revenue growth, gross and operating margins where printed, free cash flow and cash conversion. Monetary comparisons allow half the original reporting unit per input, USD 0.5 million for most statements and USD 500 for Snowflake. For ratios, the endpoints use the full rounding interval of each printed numerator and denominator. The [annual checks](../src/lib/sec/__tests__/company-periods.test.ts) also verify cash, share growth, restatements, and debt. Its issuer-specific debt reconciliations disclose where balance sheet presentation, issue costs or finance leases differ from Lyra's long-term debt definition. A line that cannot be reconciled as a whole is withheld on the additional debt cases.

The [quarterly reconciliation](../src/lib/sec/__tests__/company-quarters.test.ts) checks twenty quarter figures against primary 10-Q statement lines. Separate tests exercise cumulative quarterly cash flow subtraction, missing earlier quarters, a revised prior quarter, a loss, and specialist bank statements. Actual bank return on average assets is the two-endpoint calculation shown in the app. It can differ from a bank's published return calculated using daily or monthly averages.

Primary sources for spot checks include [Apple's consolidated statements](https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20240928.htm), [Microsoft's 2016 annual report](https://www.microsoft.com/investor/reports/ar16/index.html), [JPMorgan's 2025 10-K](https://www.sec.gov/Archives/edgar/data/19617/000162828026008131/jpm-20251231.htm), and the [FASB net-premium and net-claims definitions](https://fasb.org/reinsurance_1#page=17).

## Peer comparison and evidence

Company figures groups the issuers with recent SEC industry records using an exact SIC match. It counts a company once across its share classes, requires fiscal year-ends within 92 days, and gives the median and full included range once three peers have the measure. The group names excluded issuers and identifies the names for which industry could not be verified. Peer classification requires a stored industry source.

The reporting history gives signed financial evidence for and against improvement in operating performance, with dated statements. It links to the assessment's nine evidence factors on the account site. The [factor coverage test](../src/lib/research/__tests__/factors.test.ts) reconciles measured plus missing companies for each factor. The [evidence reconciliation](../src/lib/research/__tests__/evidence.test.ts) sums the nine factors back to the ranking for every horizon. The financial ranking factor still credits its own sourced Finnhub snapshot. The SEC history has no ranking weight of its own.

## Fair value

The [estimate tests](../src/lib/fair-value/__tests__/estimate.test.ts) verify peer percentiles, historic multiples, share basis and cash-flow behaviour. The [stored input test](../src/lib/fair-value/__tests__/stored.test.ts) reconciles the historical and cash-flow ranges using annual filings on both sides of a split. In its independent cash-flow calculation, the starting cash is 130, net cash is 40 and the count is 100 shares. The low and high outputs are USD 14.577700 and USD 22.161577 per share.

Local checks use fixed filing, market and database fixtures. Live deployment verification, production factor counts and the forward performance study are separate from these reconciliations.
