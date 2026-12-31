# What the sources' own terms say

Read on 31 December 2026 from each source's own pages, by a page reader. This is a plain reading, not legal advice. The short version of each is in `lyra-audits/figure-register/feeds.json`. Yahoo and Finnhub were read on 24 December and are in `2026-12-24-company-page-sources.md`.

| Source | May a program read it | May others be shown it | Credit it asks for | Page |
|---|---|---|---|---|
| EODHD | Yes, with a key. Free plan: 20 calls a day | **Not on a personal plan.** Showing or passing on the data needs a commercial licence | None stated | [terms](https://eodhd.com/financial-apis/terms-conditions), [personal or commercial](https://eodhd.com/financial-apis/commercial-vs-personal-license-use) |
| SEC EDGAR | Yes, up to 10 requests a second in total from all machines, with a named contact. No crawling of the site | Yes, freely. No SEC seal or logo | Asked for, not required | [access](https://www.sec.gov/os/accessing-edgar-data), [reuse](https://www.sec.gov/privacy) |
| Reserve Bank of Australia | The page does not say | Yes, for personal or commercial use, without implying the RBA backs it. Most material is CC BY 4.0. Logo, banknote pictures and other people's data are left out | "Source: RBA" and the year | [copyright](https://www.rba.gov.au/copyright/) |
| CoinGecko | Yes, within its plan's limits. It asks that a kept copy be refreshed at least once a day and stored encrypted | Yes, inside your own product. Not as a resold feed | "Powered by CoinGecko", easy to see | [API terms](https://www.coingecko.com/en/api_terms), dated 5 September 2025 |
| alternative.me | Yes. No limit stated | Yes, but not to pass for their own service | The source named, right beside the figure if the use is commercial | [index page](https://alternative.me/crypto/fear-and-greed-index/) |

## Not read, and why

- **Australian Bureau of Statistics.** Its site is switched off for the holidays and is due back on 4 January 2027. Read its copyright page then.
- **USAspending.** Its site refuses page readers. Its public code page says the data is given to the public under the DATA Act, but the only licence named there covers the code. A person needs to open the site, and look for limits on Dun & Bradstreet company data.

## What Lyra does about each

- **EODHD:** the feed shows Australian prices to signed-in accounts, which a personal plan does not allow. It is off unless `ENABLE_EODHD_ASX` is `true`. Whether it is on for the live app was not checked, because settings are the owner's.
- **SEC:** the website starts its requests at least 0.15 seconds apart and the company facts job waits 0.2 seconds, both with a named contact. The limit is for all machines together, and nothing in Lyra adds up jobs running at the same time.
- **RBA:** Lyra names the RBA on the economy pages. Whether each figure also gives the year was not checked.
- **CoinGecko:** the Bitcoin price is stored with each scan and shown on no screen. The public page names CoinGecko as its source. A screen that starts showing the price needs the credit beside it. Whether the stored copy is encrypted as its terms ask was not checked.
- **alternative.me:** the figure links to its source beside it.

## How late each source says it can be

- SEC: a filing is often on the site one to three minutes after its time stamp, longer when the site is busy, with no promise ([questions page](https://www.sec.gov/about/webmaster-frequently-asked-questions)). Some filings begun after 5:30pm in New York come out the next business day. For Forms 3, 4 and 5 that time is 10pm ([access page](https://www.sec.gov/os/accessing-edgar-data)).
- alternative.me: worked out once a day.
- EODHD, the RBA and CoinGecko promise nothing about time.
