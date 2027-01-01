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

Microsoft's 2026 fourth-quarter revenue grew 17.7% from the prior fourth quarter. Subtracting nine-month revenue of USD 241,832m and USD 205,283m from annual revenue of USD 331,839m and USD 281,724m gives USD 90,007m and USD 76,441m. The two differences match the company's separate earnings release. The [reporting test](../src/lib/sec/__tests__/performance.test.ts) independently computes the change and checks that the panel keeps it unavailable if the comparative period is missing from the matching filing, conflicts, has zero fourth-quarter sales, or includes discontinued operations. [2026 Form 10-K](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm), [March 2026 Form 10-Q](https://www.sec.gov/Archives/edgar/data/789019/000119312526191507/msft-20260331.htm), [fourth-quarter earnings release](https://www.sec.gov/Archives/edgar/data/789019/000119312526323632/msft-ex99_1.htm)

Primary sources for spot checks include [Apple's consolidated statements](https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20240928.htm), [Microsoft's 2016 annual report](https://www.microsoft.com/investor/reports/ar16/index.html), [JPMorgan's 2025 10-K](https://www.sec.gov/Archives/edgar/data/19617/000162828026008131/jpm-20251231.htm), and the [FASB net-premium and net-claims definitions](https://fasb.org/reinsurance_1#page=17).

### Specialist statements

The 2025 SEC Company Facts for three issuers were replayed through the reporting history and compared with the printed financial statements.

- JPMorgan Chase reports USD 95,443m of net interest income, USD 2,559,320m of deposits and USD 57,048m of consolidated net income. Opening and closing assets of USD 4,002,814m and USD 4,424,900m give a return on average assets of 1.4% at one decimal. The bank view withholds corporate gross margin and cash conversion. [JPMorgan Chase 2025 Form 10-K](https://www.sec.gov/Archives/edgar/data/19617/000162828026008131/jpm-20251231.htm)
- Travelers reports net earned premiums of USD 43,914m and USD 41,941m, up 4.7%, with USD 27,221m of claims and claim adjustment expense. The two income-statement lines give a claims-to-premiums ratio of 62.0%. The calculation uses the consolidated statement lines and is separate from the company's published underwriting ratios. [Travelers 2025 Form 10-K](https://www.sec.gov/Archives/edgar/data/86312/000008631226000065/trv-20251231.htm)
- Realty Income's rental line, including reimbursements, is tagged as total lease income. The amounts are USD 5,437.332m and USD 5,043.748m, up 7.8%. The replay rendered the total with its filing link. An operating-lease-only amount or a variable payment cannot supply the total for a peer. [Realty Income 2025 Form 10-K](https://www.sec.gov/Archives/edgar/data/726728/000072672826000011/o-20251231.htm)

### Source cross-check

The independent transcription review compared 360 statement fields. It matched 355 and documented five mixed short-term lines where the filing combines current portions of term debt with other borrowing. All 18 checked amounts from six restated periods matched. The additional debt sample matched its 19 issuer-period rows on their specified definition.

The follow-up reread confirmed the original [Oracle 2025 10-K](https://www.sec.gov/Archives/edgar/data/1341439/000095017025087926/orcl-20250531.htm), [Oracle 2026 10-K](https://www.sec.gov/Archives/edgar/data/1341439/000119312526277521/orcl-20260531.htm), [Western Digital 2025 10-K](https://www.sec.gov/Archives/edgar/data/106040/000010604025000038/wdc-20250627.htm) and [AMD 2017 10-K](https://www.sec.gov/Archives/edgar/data/2488/000000248818000042/amd-12302017x10k.htm).

- Oracle reports operating cash and investing capital expenditure of USD 20,821m and USD 21,215m in 2025, and USD 31,977m and USD 55,663m in 2026. The resulting free cash flows are USD -394m and USD -23,686m. Its debt note gives current and noncurrent borrowing of USD 7,271m and USD 85,297m in 2025, and USD 7,199m and USD 122,342m in 2026. The statement lines mix types of current borrowing, so the audited term-debt treatment uses the debt-note reconciliation.
- AMD's 2017 cash flow statement gives USD 68m of operating cash and USD 113m of investing expenditure on plant and equipment. The resulting free cash flow is USD -45m.
- Western Digital's diluted share counts were 359m and 326m for 2025 and 2024. Its 2025 consolidated net income of USD 1,889m includes USD 246m from the separated Sandisk operation. Note 3 confirms that operating cash flow also includes Sandisk. Reporting history preserves the consolidated figures. Fair value skips the affected businesses or years wherever their quote and accounts refer to different businesses.
- Intel reports further cash purchases of plant and equipment of USD 1,178m in 2024 and USD 3,026m in 2025 under financing activities. Lyra's stated definition uses investing cash outlays. The figures therefore retain a consistent cash-flow-statement definition across Oracle and Intel. [Intel 2025 Form 10-K](https://www.intc.com/filings-reports/all-sec-filings/content/0000050863-26-000011/0000050863-26-000011.pdf#page=65)

## Peer comparison and evidence

Company figures groups the issuers with recent SEC industry records using an exact SIC match. It counts a company once across its share classes, requires fiscal year-ends within 92 days, and gives the median and full included range once three peers have the measure. The group names excluded issuers and identifies the names for which industry could not be verified. Peer classification requires a stored industry source.

In a separate 1 Jan 2027 replay with six real issuers, the semiconductor comparison for Nvidia took AMD, Intel and Texas Instruments. They share SEC industry code 3674. The panel omitted [Micron](https://www.sec.gov/Archives/edgar/data/723125/000072312526000023/mu-20260903.htm) because its year-end was 221 days after Nvidia's, and [Qualcomm](https://www.sec.gov/Archives/edgar/data/804328/000080432826000128/qcom-20260927.htm) belonged to a different SEC industry. This was a six-company fixture built with fresh SEC records, so its counts describe that replay.

| Measure | Nvidia | Peer median | Peer range |
| --- | ---: | ---: | ---: |
| Revenue growth | 65.5% | 13.0% | -0.5% to 34.3% |
| Gross margin | 71.1% | 49.5% | 34.8% to 57.0% |
| Operating margin | 60.4% | 10.7% | -4.2% to 34.1% |

The independently transcribed revenue, gross profit and operating income reconciled with the component's calculation before rounding. The panel kept Intel's negative operating margin, withheld AMD's cash conversion because of discontinued operations, named the year-end exclusion and linked all three included filings. Nvidia's evidence showed higher sales as support and a lower operating margin as a challenge. [Nvidia](https://www.sec.gov/Archives/edgar/data/1045810/000104581026000021/nvda-20260125.htm), [AMD](https://www.sec.gov/Archives/edgar/data/2488/000000248826000018/amd-20251227.htm), [Intel](https://www.sec.gov/Archives/edgar/data/50863/000005086326000011/intc-20251227.htm), [Texas Instruments](https://www.sec.gov/Archives/edgar/data/97476/000009747626000059/txn-20251231.htm)

The reporting history gives signed financial evidence for and against improvement in operating performance, with dated statements. It links to the assessment's nine evidence factors on the account site. The [factor coverage test](../src/lib/research/__tests__/factors.test.ts) reconciles measured plus missing companies for each factor. The [evidence reconciliation](../src/lib/research/__tests__/evidence.test.ts) sums the nine factors back to the ranking for every horizon. The financial ranking factor still credits its own sourced Finnhub snapshot. The SEC history has no ranking weight of its own.

### Read-only production reconciliation

The saved 31 Dec 2026 assessment used `factors-1 weights-1` and held 98 companies. Each of its nine columns reconciled to 98 when measured and missing rows were added. There were zero inconsistent value/reason pairs and zero measured values without a source date.

On 1 Jan 2027 at 07:06 UTC, the branch's `factors-2 weights-1` ran against a read-only snapshot of the same production sources, using the public database role for the public source reads and the server role for daily scores. It assessed 98 companies and reproduced the evidence points shown by ranking for all 294 company-horizon combinations.

| Factor | Measured in saved assessment | Measured with current rules | Current gaps |
| --- | ---: | ---: | --- |
| Recovery score | 98 | 98 | 0 |
| Financials | 98 | 98 | 0 |
| Fund holdings | 41 | 41 | 3 not collected, 54 not applicable |
| Insiders | 92 | 97 | 1 not applicable |
| Contract awards | 15 | 15 | 83 not collected |
| Supply chain | 25 | 28 | 70 not collected |
| Themes and industry | 43 | 94 | 4 not collected |
| News | 95 | 96 | 2 not collected |
| Downside | 98 | 98 | 0 |

The saved and recalculated columns have different dates and rule versions, so the counts describe coverage for each snapshot.

## Fair value

The [estimate tests](../src/lib/fair-value/__tests__/estimate.test.ts) verify peer percentiles, historic multiples, share basis and cash-flow behaviour. The [stored input test](../src/lib/fair-value/__tests__/stored.test.ts) reconciles the historical and cash-flow ranges using annual filings on both sides of a split. In its independent cash-flow calculation, the starting cash is 130, net cash is 40 and the count is 100 shares. The low and high outputs are USD 14.577700 and USD 22.161577 per share.

### Microsoft replay with retained production data

On 1 Jan 2027 the company-accounts parser, fair-value calculation, card, and workings rendered in an offline replay. The inputs were Microsoft's [SEC Company Facts](https://data.sec.gov/api/xbrl/companyfacts/CIK0000789019.json), the SEC industry record, and the latest annual reading, 1,254 daily closes and split check retained in Lyra's production cache. The close on 31 Dec 2026 was USD 457.31. The retained split check recorded no splits and was read on 1 Jan 2027 at 02:43 UTC.

An independent calculation transcribed sales, net income, operating cash, investing capital expenditure, stock compensation and diluted shares from the [2023 annual report](https://www.microsoft.com/investor/reports/ar23/index.html) and the [2026 Form 10-K](https://www.sec.gov/Archives/edgar/data/789019/000119312526323660/msft-20260630.htm). The replay matched all six inputs for each of the five annual periods. It also matched the 2026 cash balance of USD 20,935m and debt of USD 40,294m, made up of USD 9,227m current and USD 31,067m noncurrent term debt. Operating and financing leases remain outside this debt measure.

| Fiscal year | Latest close on or before year-end | Close (USD) | Free cash flow (USD m) |
| --- | --- | ---: | ---: |
| 2022 | 30 Jun 2022 | 256.83 | 65,149 |
| 2023 | 30 Jun 2023 | 340.54 | 59,475 |
| 2024 | 28 Jun 2024 | 446.95 | 74,071 |
| 2025 | 30 Jun 2025 | 497.41 | 71,611 |
| 2026 | 30 Jun 2026 | 373.02 | 66,987 |

The calculation sorted each of the five year-end multiple series, took its second and fourth observations, and applied them to the 2026 amounts per diluted share. It separately forecast ten years from the 2024-2026 average of USD 59,185.333m after stock compensation. Annual sales growth over the preceding three years was 16.124%. The two cases began at 8% and 15% growth, faded to 2.5%, and used 11% and 8% discount rates respectively. Both the calculation and the components used the same filed yearly share count and closed market prices. The recomputed bounds agreed within USD 0.00000001 per share before the display rounded them.

| Method | Low (USD per share) | High (USD per share) |
| --- | ---: | ---: |
| Own year-end price to sales | 434.87 | 586.84 |
| Own year-end price to profit | 477.77 | 654.36 |
| Own year-end price to free cash flow | 373.02 | 405.07 |
| Discounted cash flow | 116.52 | 246.36 |

### Availability before release

At 07:53 UTC on 1 Jan 2027, a read-only inventory of the existing production cache found annual figures for 62 of the 63 Company figures tickers and quarterly records for 59. Five tickers, APP, MCHP, MSFT, CRWD and SNOW, had both the five-year closing-price series and a dated split read. The count measures the presence of those two inputs. With a live quote, fair value still checks the price period, split basis and filing match before using them. The new annual valuation payload was absent for all 63 because this revision was pending release. The separate production price ledger held closes from 1 through 31 Dec 2026 and zero saved split records, so it could not fill the five-year gap.

The deployed account route redirected an unauthenticated read to Welcome. This replay verifies the workings with real source inputs before release. A signed-in production walk of this revision with the estimate enabled and the forward performance study remain open.
