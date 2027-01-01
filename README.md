<p align="center">
<picture>
  <source media="(max-width: 640px)" srcset="docs/screens/cover-mobile.png">
  <img src="docs/screens/cover.png" width="100%" alt="Lyra. Spot stocks showing early signs of recovery. Design preview of Signal Radar and Ask Lyra on a phone.">
</picture>
</p>

<p align="center">
  <a href="https://solo.lyra.vivacityai.com.au"><strong>Try Solo</strong></a> &nbsp;·&nbsp;
  <a href="https://lyra.vivacityai.com.au">Open Lyra</a> &nbsp;·&nbsp;
  <a href="docs/screens/README.md">Gallery</a> &nbsp;·&nbsp;
  <a href="#run-locally">Setup</a>
</p>

# Lyra on your phone

**You have a goal for your money. Which stocks deserve a closer look today, and would acting on them have worked?**

Lyra helps you find opportunities and test them before you act. Set a goal on Home and see how far your portfolio is from it. Start with a ranked scan of stocks showing early signs of recovery: each row leads with the price and the day’s move, and opening one shows its score and what made it. Then check how past signals did, test a rule or use a practice account with no real money.

Lyra is free to use: there is no paid plan and nothing sits behind a payment. It is research, not advice. It never places a trade for you, and live trading is switched off.

**Solo** keeps your watchlist, holdings and trade log in this browser without a sign-up. **An account** lets you sync across devices and set up [background alerts](docs/walkthroughs/06-alerts-on-your-phone.md).

[Feedback](#tell-us-what-to-change) · [Telegram](#telegram-updates) · [Models](#models-and-evidence) · [Roadmap](#roadmap) · [Architecture](#architecture)

## Tell us what to change

Lyra is in beta. Ask for a feature, ask for a change or report a bug from inside the app.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screens/feedback-how-dark.png">
  <img src="docs/screens/feedback-how-light.png" width="318" alt="How feedback works. Write it. See what will be public. Post it, and get its number. The example reads Idea: Show the price before the market opens, and is posted as number 1512, open.">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screens/feedback-sheet-dark.png">
  <img src="docs/screens/feedback-sheet-light.png" width="318" alt="The Send feedback sheet with Idea chosen. Under the words, a box headed What goes on GitHub shows the exact post: its title, one line, the note Sent from the feedback box in the Lyra app, and the labels enhancement and beta.">
</picture>
</p>

*Design renders with sample words. No real person or post is shown.*

1. **Write it** in Lyra's feedback box, and choose Idea, Bug or Other.
2. **See it first.** Lyra shows the exact post before anything is sent.
3. **Post it.** It becomes a public issue on GitHub.
4. **Get its number** and a link to it.

**What is posted:** your words, the kind you chose, and two labels. Nothing else about you is added, and the post goes up from the account that runs Lyra, not under your name. It is public, so anyone can read it. You can email us to have yours taken down ([Privacy](PRIVACY.md)).

[See what beta readers have raised](https://github.com/BrysonW24/lyra-stock-intelligence/issues?q=label%3Abeta). You can read the list without a GitHub account.

## What can I do in Lyra?

<p align="center">
<picture>
  <source media="(max-width: 640px)" srcset="docs/screens/capabilities-mobile.png">
  <img src="docs/screens/capabilities.png" width="100%" alt="Lyra at a glance. Eight groups cover 48 tools and views, from Signal Radar to portfolio tracking and practice. AI Briefing is paused and live trading is off.">
</picture>
</p>

[Open the slide (PDF)](docs/screens/lyra-capabilities.pdf) · [Phone version](docs/screens/capabilities-mobile.png) · [Browse the slide’s 48 in text](docs/screens/README.md#tools-and-views)

The slide was drawn before the menu was regrouped. Today Lyra has more than 40 pages in five groups. **Explore** in the bottom bar lists most of them, and the rest open from Settings, from the foot of the menu or by their own address:

- **Your desk** · what you own and act on. Home, Portfolio, Watchlist, Plan a trade, Your trades, How you trade and Set a goal.
- **Discover** · find the next opportunity. Today’s scan, Themes, Rising names, Small companies, New listings, Calendar, Latest news, What Lyra found, Well-known investors and Smart Money.
- **Research** · dig into the evidence. Updates, News that matters, Charts, Compare names, Company figures, Company filings, Insiders and expansion, Government contracts, Supply chains, Connections map, The world today, Commodities, Australian Economy and Stored data, plus the Evening Brief when it is switched on.
- **Practice** · test ideas with no real money. Track Record, Test a rule, What-if tests, Practice account and Calculators.
- **Learn** · get better, tune the rules. Guides, AI models, Saved, Scan list, Appearance and What’s New. Live trading is listed as switched off.

Themes groups companies by what they work on, Cybersecurity among them. **Ask** in the bottom bar answers a question about a stock or the scan in plain words, and the [scoring rules](docs/walkthroughs/05-understand-the-score.md) work without it.

## Inside the running apps

**Why is Cognizant at the top of today’s scan?** Each row leads with the price and the day’s move. Open the stock, then open **Lyra’s score** to see what moved it: here 75, with momentum improving but not yet confirmed.

<p align="center">
  <a href="docs/screens/lyra-radar.png"><img src="docs/screens/lyra-radar.png" width="318" alt="Today’s scan in the Lyra sample: 99 stocks scored at the 24 December close, 4 strong and 13 forming. Each row shows the logo, price and day’s move"></a>
  <a href="docs/screens/lyra-score.png"><img src="docs/screens/lyra-score.png" width="318" alt="Cognizant’s score opened: 75, strong, beaten down and turning up, with RSI 47, MACD improving, 10.9% above its 60-day low and a strong trend"></a>
</p>

**Would acting on the score have worked?** Lyra shows its own record, and on 25 December 2026 the answer was too early to say.

<p align="center">
  <a href="docs/screens/lyra-track-record.png"><img src="docs/screens/lyra-track-record.png" width="318" alt="Track Record, headed How past signals did when this was taken. Does the score beat simply holding? Too early to say, with four-week bars against the average scanned stock"></a>
  <a href="docs/screens/lyra-themes.png"><img src="docs/screens/lyra-themes.png" width="318" alt="Themes: eleven themes and the companies in them, with Power Grid, Semiconductors and Cybersecurity at the top"></a>
</p>

*Lyra on 25 December 2026 · v0.980.3 · 390 × 844, signed out. Prices and scores are snapshots, not advice.*

Choose **Look around** on the welcome screen. Finish or skip the quick tour, then open **Explore → Discover → Today’s scan** and tap a stock.

[See what is behind the score](docs/screens/README.md#where-the-points-came-from) · [Walk through both apps](docs/screens/README.md#running-apps)

## Telegram updates

<a href="docs/screens/telegram-three-reads.png"><img src="docs/screens/telegram-three-reads.png" width="100%" alt="Three sample Telegram reads side by side, one short message each. Morning opens with a table of the main exchanges by continent, then what is new, small caps, large caps, government spending, themes and your names. Midday shows what is trading now and evening what closed, each with what is new since the read before"></a>

The figures and company names are made up. An account set to briefings only gets three reads a day in Sydney time: 8am, 12pm on weekdays and 6pm. Each is one short message that opens with the world pulse, then only what is new since the read before. **Full read** opens the rest in Lyra, and **Explore themes** opens the themes.

<p align="center">
  <a href="docs/screens/telegram-morning.png"><img src="docs/screens/telegram-morning.png" width="318" alt="Sample 8am Telegram read: a table of the main exchanges by continent, new today, small caps, large caps, government spending, themes on the move and your names, with Full read and Explore themes buttons"></a>
  <a href="docs/screens/telegram-alerts.png"><img src="docs/screens/telegram-alerts.png" width="318" alt="Sample personal alerts for two made-up companies: Tallow’s score rising from 64 to 78 and Kestrel Micro closing below a $170 watch level"></a>
</p>

These previews use Lyra’s Telegram templates with sample figures.

**Market summaries** go to invited Circle members. The morning read covers the overnight markets. The evening read follows the Australian close and looks ahead to the US session.

**Personal alerts** follow the rules you set in your account. In this example, with made-up companies, Tallow’s recovery score rose to **78**, while Kestrel Micro fell below a **$170** watch level. You can follow a change in the score, a move in the price or both.

[Compare morning and evening reads](docs/screens/README.md#telegram-updates) · [Set up personal alerts](docs/integrations/telegram.md)

## Design preview

*These design mockups use sample data. For the current interface, see [the running apps](#inside-the-running-apps). Tap any image to enlarge it.*

<p align="center">
  <a href="docs/screens/radar.png"><img src="docs/screens/radar.png" width="318" alt="Signal Radar ranks sample stocks by score, with filters for your watchlist and holdings"></a>
  <a href="docs/screens/ask.png"><img src="docs/screens/ask.png" width="318" alt="Ask Lyra shows the same three leaders, a 30-day score chart and follow-up questions"></a>
</p>

In this example, **12 of 99** stocks have a strong setup. Ask “Which names are strongest today?” and the same three companies lead both lists. Tap **Why is NVDA scoring 88?** to dig into the inputs.

A score of 88 measures how closely a stock matches Lyra’s recovery criteria. It does **not** mean an 88% chance of a rise. The [scoring rules](docs/walkthroughs/05-understand-the-score.md) work without AI.

### What deserves another look?

<p align="center">
  <a href="docs/screens/watchlist.png"><img src="docs/screens/watchlist.png" width="318" alt="Four watched stocks, their latest prices and distances from saved price levels"></a>
  <a href="docs/screens/portfolio.png"><img src="docs/screens/portfolio.png" width="318" alt="Portfolio value, daily change and a holding expanded to show cost and quantity"></a>
</p>

In the Watchlist example, Microsoft is **2% above** a saved price level. In Portfolio, Apple is **31% of the book**. One number tells you how close a stock is to a price you picked. The other tells you how much of your portfolio depends on one company.

### What’s coming up?

<p align="center">
  <a href="docs/screens/market-story.png"><img src="docs/screens/market-story.png" width="318" alt="Market summary with the source and read time for each observation"></a>
  <a href="docs/screens/calendar.png"><img src="docs/screens/calendar.png" width="318" alt="A week of earnings announcements and economic events filtered by date"></a>
</p>

Check the source and time beside a market move. Then open Calendar to see which companies report next or switch to **My names** for a shorter list.

<p align="center"><a href="docs/screens/README.md"><strong>Full gallery</strong></a> &nbsp;·&nbsp; <a href="docs/screens/README.md#light-and-dark">Light and dark</a> &nbsp;·&nbsp; <a href="docs/screens/README.md#desktop">Desktop</a></p>

## Models and evidence

What made Tallow score 78 in the sample alert? And how well does a model pick out companies that later double in price? Lyra uses a different method for each question.

<p align="center">
  <a href="docs/screens/recovery-score.png"><img src="docs/screens/recovery-score.png" width="318" alt="Worked example of a 78-point recovery score. RSI contributes 25, MACD 8, price 15, trend 15 and volume 15."></a>
  <a href="docs/screens/winner-backtest.png"><img src="docs/screens/winner-backtest.png" width="318" alt="Emerging Winner backtest. The current classifier achieved 1.69 times the baseline frequency, compared with 1.40 for volatility and 2.13 for a challenger."></a>
</p>

**Recovery score · In the app.** Five [scoring rules](docs/walkthroughs/05-understand-the-score.md) add up to 78 points in this example. The score measures how closely a stock fits the recovery pattern. It gives no probability of a price rise. The team trained the separate **Recovery Probability Model** on synthetic examples. It still needs validation on real prices.

**Emerging Winner · Research.** The team tracked 27,420 quarterly observations of 991 US stocks from 2016 to 2025. The target was a stock that doubled within 12 months, stayed listed and gained liquidity. The data excludes delisted companies, so this test misses some failures.

On the 2024–25 test data, the highest-ranked 5% met that target **1.69 times as often** as the full test set. The backtest measured how often stocks qualified. It did not measure portfolio returns. Picking the stocks whose prices jump about most scored 1.40×, and the model's lead over that is not clear of chance. A challenger scored 2.13×, but the comparison was too uncertain to justify switching models.

[Open Model Lab](https://lyra.vivacityai.com.au/models) · [Inspect the model registry](src/lib/models/registry.ts) · [Read the backtest results](lyra-evals/generations/GENERATION-LOG.md)

<details>
<summary><strong>Emerging Winner research and model limitations</strong></summary>

## 6 - The Modelling Stack

The experimental [Emerging Winner Engine](workers/emerging_winner/) is separate from the recovery score. Its example queue illustrates how the ranking works. It combines a trained classifier, historical comparisons and rules to build a small-cap research queue. The analogue library uses illustrative profiles. Missing inputs remain unassessed.

| Part | Implementation |
| --- | --- |
| Domain Score Engine | Deterministic rules score the domains with available data and mark gaps as unassessed. |
| Emerging Winner Classifier | Calibrated logistic regression trained on real historical outcomes. Its backtest excludes delisted companies. |
| Historical Analogue Model | Cosine similarity over an illustrative reference library while point-in-time comparison data is built. |
| Archetype and Research Queue Ranker | Rules group companies by archetype and rank them for further research. |
| Risk Gate Stack | Five deterministic gates assess whether a finding belongs in the research queue. |
| Timing and Network Intelligence | Rules combine timing and relationship signals. |

The [model catalogue](https://lyra.vivacityai.com.au/models) lists the data available to each part and its operating stage.

See the [model design](lyra-modelling/) and [historical assessment](lyra-audits/2026-08-01-model-analysis-harness-audit.md) for the research limits.

## ✨ What you get

A research queue with supporting evidence and gaps. The models do not issue trade instructions or price targets.

</details>

## Roadmap

<p align="center">
<picture>
  <source media="(max-width: 640px)" srcset="docs/screens/roadmap-mobile.png">
  <img src="docs/screens/roadmap.png" width="100%" alt="Lyra’s 2026 timeline. Signal Radar launched in June, Solo and accounts in July, Model Lab in August and Telegram Circle in November. The December focus is the mobile redesign.">
</picture>
</p>

The December redesign is visible in [the running apps](#inside-the-running-apps). The release history tracks changes since this roadmap was drawn.

[Open the 16:9 slide (PDF)](docs/screens/lyra-roadmap.pdf) · [Phone version](docs/screens/roadmap-mobile.png) · [Release history](CHANGELOG.md)

## Run locally

The demo includes sample data and can refresh prices when a feed is available. You can explore it without an account, database, Python installation or AI key. Use Git, npm 10 or later and a supported Node.js release (22.22.2+ on 22.x or 24.15.0+ on 24.x).

```sh
git clone https://github.com/BrysonW24/lyra-stock-intelligence.git
cd lyra-stock-intelligence
npm ci
npm run dev -- -p 3042
```

1. Wait for **Ready**. Open [localhost:3042](http://localhost:3042) and choose **Look around**.
2. Open [Today’s scan](http://localhost:3042/radar). Tap a ticker and look for a score out of 100.
3. Open [the health check](http://localhost:3042/api/health). In a fresh checkout you should see `"ok":true` and `"mode":"demo"`. Run `npm run doctor` in a second terminal if the mode differs.

Use **Control-C** to stop the server. The [illustrated setup guide](docs/walkthroughs/README.md) shows the first screens. See [Architecture](#architecture) for the path from market data to your phone.

<details>
<summary><strong>Set up live data, alerts or your own deployment</strong></summary>

1. [Connect Supabase](docs/walkthroughs/03-go-live-supabase.md) and apply the [migrations](supabase/migrations/) in order. Keep the service role key on the server.
2. Install the [worker dependencies](requirements.txt) and configure its environment separately from Next.js. Run `npm run worker:scan` against your own instance when you are ready to write a scan.
3. [Deploy the app](docs/walkthroughs/04-deploy-your-own.md) or [self-host with Coolify](docs/runbooks/coolify-deploy.md). Check `/api/health` for the running mode and version.
4. [Choose alert channels](docs/walkthroughs/06-alerts-on-your-phone.md) and set quiet hours. Review [service costs](COSTS.md) and [storage usage](DATA-ECONOMICS.md) before turning on scheduled jobs.

For guided setup, start with the [agent onboarding guide](AGENT-ONBOARDING.md) or the [Claude Code setup playbook](.claude/commands/setup.md).

</details>

## Architecture

The scanner calculates the numbers. An optional AI model can explain them. Changing the model leaves the score unchanged.

These four diagrams come from **Lyra Oversight**. Tap one to open it at full size.

[Two sites](#one-app-two-sites) · [Data](#how-a-scan-reaches-your-phone) · [AI](#how-ask-lyra-explains-a-score) · [Releases](#how-a-release-reaches-both-sites)

### One app, two sites

Solo keeps your watchlist and holdings in browser storage. The account site uses Supabase to sync them and check your saved levels against scheduled scans. Both sites share the scoring rules and the published daily read.

<p align="center">
  <a href="docs/architecture/lyra-overview.png"><img src="docs/architecture/lyra-overview.png" width="100%" alt="Solo stores the book in the browser. Both builds share Next.js, scoring and Redis. Production adds Supabase, scheduled workers and alerts."></a>
</p>

### How a scan reaches your phone

Follow a price from left to right. The scanner stores a history of prices and signals. Solo can also fetch daily bars when you open a page.

<p align="center">
  <a href="docs/architecture/lyra-data.png"><img src="docs/architecture/lyra-data.png" width="100%" alt="Market feeds, research and reader inputs flow through scheduled jobs or page requests to Supabase, Redis, notifications and the browser."></a>
</p>

```text
      GitHub Actions
             |
             v
       Scanner <-- Prices
             |
     indicators + scores
             |
             v
         Supabase
             |
             v
      Next.js <--- Daily bars
             |
             v
      Radar on your phone
```

### How Ask Lyra explains a score

The gateway gives the model figures Lyra has already calculated. If the model is unavailable or its answer fails the checks, you can still read the figures.

<p align="center">
  <a href="docs/architecture/lyra-ai.png"><img src="docs/architecture/lyra-ai.png" width="100%" alt="Ask Lyra sends computed facts through the AI gateway, selects an available provider and checks the answer against the facts and safety rules."></a>
</p>

```text
  Question + computed figures
               |
               v
           AI gateway
           /        \
     available     unavailable
         |              |
         v              |
    Check answer        |
      /      \          |
   pass     reject      |
     |         |        |
     v         v        v
 Explanation   Scan figures
```

### How a release reaches both sites

A merge updates the code on GitHub. Production and Solo each need a separate deployment. After a release, compare the version on [Production](https://lyra.vivacityai.com.au/api/health) and [Solo](https://solo.lyra.vivacityai.com.au/api/health). The modes should read `live` and `demo` respectively.

<p align="center">
  <a href="docs/architecture/lyra-release.png"><img src="docs/architecture/lyra-release.png" width="100%" alt="After pull request checks and merge, separate Production and Solo builds each get a version and mode check."></a>
</p>

### Find the code

- **Scheduler:** GitHub Actions (twice an hour, about every 30 minutes). The [workflow](.github/workflows/hourly-stock-scanner.yml) requests scans at 17 and 47 minutes past the hour. Check the time of the latest completed scan.
- **Scoring.** The [Python worker](workers/stock_scanner/) uses price history, momentum, moving averages and volume. The [data flow guide](DATA-FLOW.md) explains how Solo and account views get their figures.
- **Interface.** [Next.js routes](src/app/), [React components](src/components/) and [shared UI patterns](lyra-ux/PATTERNS.md) present the results. Supabase stores account data. Solo keeps your personal records on the device.
- **Explanations.** The [AI gateway](src/lib/ai/gateway.ts) connects configured providers. [Guardrails](src/lib/ai/guardrails/) check the output. You can still inspect the underlying figures if an explanation is unavailable.

[System overview](docs/architecture/system-overview.md) · [Data flow](docs/architecture/data-flow.md) · [Research models](https://lyra.vivacityai.com.au/models)

<details>
<summary><strong>Developer commands and checks</strong></summary>

| Command | Purpose |
| --- | --- |
| `npm run test:slot` | Run frontend tests through the shared test runner. |
| `npm run worker:test` | Run the Python test suite. |
| `npm run type-check` | Check TypeScript. |
| `npm run lint` | Check code style. |
| `npm run build` | Build the production frontend. |
| `npm run content:build` | Regenerate content, documentation search and build history. |
| `npm run release` | Sync package and changelog from the release entries. |
| `npm run check:version` | Check the version against main. |

Read [AGENTS.md](AGENTS.md) before contributing. [HARNESS.md](HARNESS.md) describes the checks, [SKILL-CHAIN.md](SKILL-CHAIN.md) maps ownership and [LOOPS.md](LOOPS.md) traces the jobs.

</details>

<details>
<summary><strong>Build history</strong></summary>

Generated from [release entries](src/lib/version.ts). See the [changelog](CHANGELOG.md) for full notes.

<!-- BUILD-HISTORY:START (generated from src/lib/version.ts by scripts/build-content.mjs - do not edit by hand) -->
```text
BUILD    DATE        FEATURE THEME
-------  ----------  ----------------------------------------------------------------------
0.1302.0  2027-01-01  Full guides to ETFs, options, shorts, futures and borrowing
0.1301.3  2027-01-01  Market mood and Linked holdings are in the Explore menu
0.1301.2  2027-01-01  Clearer company figures and portfolio history
0.1301.1  2027-01-01  Investor filings on the project map
0.1301.0  2027-01-01  Clearer fund movements and practice balances
0.1300.0  2027-01-01  Follow a story across publishers
0.1299.0  2027-01-01  Compare company reporting periods and industry peers
0.1298.3  2027-01-01  Check contract changes against the committed total
0.1298.2  2027-01-01  Lists load lighter, and a week is a week
0.1298.1  2027-01-01  Ask says when some holdings were not checked
0.1298.0  2027-01-01  Open a pretend short, and see that its loss has no limit
0.1297.1  2027-01-01  A forgotten PIN shows what a reset clears
0.1297.0  2027-01-01  See a theme by its companies' own accounts
0.1296.0  2027-01-01  What the news was about
0.1295.0  2027-01-01  See who supplies a company and who it supplies
0.1294.0  2027-01-01  See which of your holdings are linked
0.1293.12  2027-01-01  A count of every large fund's holdings is ready to try
0.1293.11  2027-01-01  A finished day keeps its score
0.1293.10  2027-01-01  The year review leaves out a share with no price at the start of the year
0.1293.9  2027-01-01  The goal message calls a score a reading list
0.1293.8  2027-01-01  Home opens sooner for a visitor looking around
0.1293.7  2027-01-01  A test follows the daily score
0.1293.6  2027-01-01  The funds figure in the company ranking counts small purchases too
0.1293.5  2027-01-01  The price record keeps each price once
0.1293.4  2027-01-01  Ask, with no AI model: your own portfolio and watchlist
0.1293.3  2027-01-01  How Lyra is checked: every proposed change
0.1293.2  2027-01-01  WhatsApp notices of an IPO or earnings no longer show a score
0.1293.1  2027-01-01  Your account's rows are easier to read
0.1293.0  2027-01-01  The one-year holding message says when the tax rule changes
0.1292.0  2027-01-01  Alerts no longer show a second figure out of 100
0.1291.0  2027-01-01  Slack messages say which prices a score is from
0.1290.0  2027-01-01  The Reserve Bank message says where each figure is from
0.1289.2  2027-01-01  A valuation workbook anyone can build again
0.1289.1  2027-01-01  The sums behind the valuation lessons
0.1289.0  2027-01-01  Days and times in messages read the way people say them
0.1288.0  2027-01-01  The year review compares like with like
0.1287.36  2027-01-01  A reader for who each company says it buys from and sells to
0.1287.35  2027-01-01  The ranking's test reads a mistake put right in time
0.1287.34  2027-01-01  See how a price compares, and who is counted
0.1287.33  2027-01-01  Lyra notes when a stored story was edited
0.1287.32  2027-01-01  Ask calls a stock's low by one name
0.1287.31  2027-01-01  Ask can say how far a stock is above its low
0.1287.30  2027-01-01  Ask corrects a wrong count of watchlist setups in more sentences
0.1287.29  2027-01-01  Ask no longer says what an index did when it has no index figure
0.1287.28  2027-01-01  Ask knows more ways of asking for the evidence on a company
0.1287.27  2027-01-01  Ask answers the evidence for and against a company from all nine factors
0.1287.26  2027-01-01  Government contracts names the companies it looks for
0.1287.25  2027-01-01  A results day is called expected, not confirmed
0.1287.24  2027-01-01  News on a stock page says what it is counting
0.1287.23  2027-01-01  Filing summaries keep the limits
0.1287.22  2027-01-01  Your reason for a practice buy is not lost
0.1287.21  2027-01-01  The stock page's row of links shows when it has more
0.1287.20  2027-01-01  Larger text on Welcome
0.1287.19  2027-01-01  Larger text on your trades and practice pages
0.1287.18  2027-01-01  Larger text on every page of a theme
0.1287.17  2027-01-01  Larger text on the news, contracts and Rising names
0.1287.16  2027-01-01  Larger text on Track record, investors, filings and supply chains
0.1287.15  2027-01-01  Larger text in the Model Lab
0.1287.14  2027-01-01  More Explore pages follow your text size
0.1287.13  2027-01-01  Clear names on the score chart
0.1287.12  2027-01-01  A month and a year count the same everywhere
0.1287.11  2027-01-01  One size for each company
0.1287.10  2027-01-01  Every quarter's results on the year's chart
0.1287.9  2027-01-01  The check for late prices keeps a record
0.1287.8  2027-01-01  Updates counts only companies still listed
0.1287.7  2027-01-01  Gold and silver each show a buyer
0.1287.6  2027-01-01  More buyers on Commodities
0.1287.5  2027-01-01  Commodities shows the first price hedge and a lithium buyer
0.1287.4  2027-01-01  The ranking and a company's page now use the same recovery score
0.1287.3  2027-01-01  Microchip Technology and PTC get their news
0.1287.2  2027-01-01  Two pages agree about supply chains
0.1287.1  2027-01-01  Foreign companies' insider filings are read the same day
0.1287.0  2027-01-01  Follow a supply two steps
0.1286.0  2027-01-01  Supply records say what was supplied
0.1285.0  2027-01-01  Ask draws on the updated security guide
0.1284.0  2027-01-01  Ask draws on the refreshed guide to Lyra
0.1283.0  2027-01-01  See the history of a holding
0.1282.10  2027-01-01  Ask knows Lilly and Mercado Libre by the names people use
0.1282.9  2027-01-01  Ask counts insider selling as the other side of a company's read
0.1282.8  2027-01-01  Lyra's Telegram messages can be checked in pictures
0.1282.7  2027-01-01  A growth figure says whose it is and which filing it is from
0.1282.6  2027-01-01  Small fixes on Settings, Account and Practice
0.1282.5  2027-01-01  A chart for companies Lyra does not score
0.1282.4  2027-01-01  Lyra no longer asks a news site that turns it away
0.1282.3  2027-01-01  Australian bond yields say how often they come out
0.1282.2  2027-01-01  Where your practice trades are kept
0.1282.1  2027-01-01  Ask gives a short read when you ask about a company
0.1282.0  2027-01-01  See when a busy day's news was cut short
0.1281.0  2027-01-01  Where each company stands on all nine kinds of evidence, on the lists too
0.1280.4  2027-01-01  Home stays still while the Australia figures load
0.1280.3  2027-01-01  Watchlist and Portfolio rows stay clear at a larger text size
0.1280.2  2027-01-01  Your reason goes with a limit order
0.1280.1  2027-01-01  Contract figures for companies with one-word names
0.1280.0  2027-01-01  See how a government contract reached its amount
0.1279.6  2027-01-01  A large amount stays whole at a larger text size
0.1279.5  2027-01-01  One first day for a stock's year
0.1279.4  2027-01-01  Ask no longer opens an ordinary answer with its reply to a request for tips
0.1279.3  2027-01-01  The deepest fall says when currency moves are left out
0.1279.2  2027-01-01  Contracts not checked yet now say so
0.1279.1  2027-01-01  The practice account can keep which way a pretend trade goes
0.1279.0  2027-01-01  MercadoLibre and Eli Lilly join the scan
0.1278.16  2027-01-01  A supply chain gap says it is a gap
0.1278.15  2027-01-01  Ask gives every company you name its place in the ranking
0.1278.14  2027-01-01  Ask answers how a company stands over six months or three years
0.1278.13  2027-01-01  A fault that stopped the site from building is mended
0.1278.12  2027-01-01  Practice alerts: a fault that stopped the site from building is mended
0.1278.11  2027-01-01  Ask gives the ABS and RBA dates the Calendar page shows
0.1278.10  2027-01-01  Insider filings of foreign companies are read
0.1278.9  2027-01-01  Theme evidence for nearly every company
0.1278.8  2027-01-01  Prices stay whole at the largest text size
0.1278.7  2027-01-01  Ask ranks companies when you ask in everyday words
0.1278.6  2027-01-01  More ranked companies get a government contract figure
0.1278.5  2027-01-01  Today in the market leads with the latest session
0.1278.4  2027-01-01  A stopped scan is noticed sooner
0.1278.3  2027-01-01  Portfolio says where a score is, and after tax can read the rates again
0.1278.2  2027-01-01  One day's move is one figure everywhere
0.1278.1  2027-01-01  Ask on Solo no longer says what an index did
0.1278.0  2027-01-01  Supply records say what was supplied
0.1277.4  2027-01-01  Share splits in practice trading
0.1277.3  2027-01-01  Filter and sort is at the top of Today's scan
0.1277.2  2027-01-01  Watchlist says when a score rule was last checked
0.1277.1  2027-01-01  Watchlist names the company on an Australian share
0.1277.0  2027-01-01  News names the outlet that opens
0.1276.3  2027-01-01  Big government contractors get their full contract total
0.1276.2  2027-01-01  Commodities starts to show who buys each material
0.1276.1  2027-01-01  NOVONIX says it missed a debt payment
0.1276.0  2027-01-01  A story sent twice shows once
0.1275.12  2027-01-01  Ask keeps a company's own statement beside Lyra's theme note
0.1275.11  2027-01-01  The new practice file has an owner in the skill map
0.1275.10  2027-01-01  The count of Lyra's shared store includes Solo
0.1275.9  2027-01-01  Ask no longer reads a lost score rule as what happened
0.1275.8  2027-01-01  Government contracts says when every search answered
0.1275.7  2027-01-01  Scores keep the last hour of a short trading day
0.1275.6  2027-01-01  Your practice account starts with an amount you pick
0.1275.5  2027-01-01  New SEC filings are watched for almost every theme company
0.1275.4  2027-01-01  New SEC filings now raise questions about a theme
0.1275.3  2027-01-01  Ask no longer ends an answer on half a line
0.1275.2  2027-01-01  Ask no longer gives Lyra's own theme note to a company
0.1275.1  2027-01-01  Ask gives a closing price to the cent
0.1275.0  2027-01-01  Back keeps what you chose on the Connections map
0.1274.0  2027-01-01  Back keeps what you chose on Smart Money, Well-known investors and Filings
0.1273.0  2027-01-01  An archived question says a limit was under, and Solo names only what it keeps
0.1272.5  2027-01-01  An edited story no longer stops a company's story count
0.1272.4  2027-01-01  Practice trades on Solo stay on your device
0.1272.3  2027-01-01  Updates no longer says a check failed when nothing did
0.1272.2  2027-01-01  Solo no longer points at messages it cannot send
0.1272.1  2027-01-01  The economy pages give the right reason for no call
0.1272.0  2027-01-01  The score over time, on every stock's page
0.1271.0  2027-01-01  The score over time says when prices were cut short
0.1270.0  2027-01-01  A newer stock says why it has no past scores
0.1269.4  2027-01-01  Chip deals count as chip news
0.1269.3  2027-01-01  Ask offers the stop or target question only when you have one
0.1269.2  2027-01-01  What Lyra sends: every connected place fits its row
0.1269.1  2027-01-01  The Ask button sits neatly in its bar
0.1269.0  2027-01-01  Chips and robotics pages say who gave each figure
0.1268.4  2027-01-01  Computer chips, in ten parts you can open
0.1268.3  2027-01-01  Robotics, in ten parts you can open
0.1268.2  2027-01-01  Ask reads more ways of saying a risk is not there
0.1268.1  2027-01-01  Lyra asks its shared store for far less
0.1268.0  2027-01-01  A story's category fits the story
0.1267.3  2027-01-01  Stored data says when the next scan is due
0.1267.2  2027-01-01  Reply to an answer in Telegram to ask another question
0.1267.1  2027-01-01  Saved prices say when a company that left has gaps
0.1267.0  2027-01-01  Explore on Solo: a tag keeps to one line
0.1266.0  2027-01-01  Today's scan says how past Strong setups did against the fund
0.1265.0  2027-01-01  Home no longer waits on the Australia tape
0.1264.0  2027-01-01  Back keeps what you chose on The world today and a sector's map
0.1263.0  2027-01-01  Back keeps what you chose on Government contracts and Stored data
0.1262.0  2027-01-01  Back keeps what you chose on a company's coverage and comparisons
0.1261.0  2027-01-01  Back keeps what you chose on New listings
0.1260.0  2027-01-01  Back keeps what you chose on the Calendar, All topics and What Lyra found
0.1259.0  2027-01-01  Back keeps what you chose on Themes, Charts, Market and Commodities
0.1258.0  2027-01-01  Back keeps what you chose on Portfolio's cards and Home's chart
0.1257.0  2027-01-01  Account: one list of what Lyra sends you, and when
0.1256.0  2027-01-01  Watchlist: ask about a name in one tap
0.1255.0  2027-01-01  Updates: ask about a name several sources are active on
0.1254.0  2027-01-01  Portfolio: ask about a holding in one tap
0.1253.0  2027-01-01  Solo: the Explore menu says which pages have nothing to show there
0.1252.0  2027-01-01  Updates, Today in the market and the Full read each say what they are
0.1251.0  2027-01-01  Portfolio: what needs a look comes first
0.1250.0  2027-01-01  Back keeps what you chose
0.1249.0  2027-01-01  Ask starts from what you hold and the page you are on
0.1248.0  2027-01-01  Bars keep clear of their words
0.1247.0  2027-01-01  Larger text in Setup
0.1246.1  2027-01-01  Ask no longer takes a denial for the other side of a read
0.1246.0  2027-01-01  Larger text on Charts, What's new and Shares you sold
0.1245.2  2027-01-01  Ask answers plainly when it cannot see your holdings
0.1245.1  2027-01-01  A company's figures give SEC a rest after it refuses
0.1245.0  2027-01-01  Larger text on Plan a trade
0.1244.0  2027-01-01  Larger text on Market and How Lyra's AI works
0.1243.0  2027-01-01  Maps stay readable with larger text
0.1242.1  2027-01-01  Ask reads a comparison by company name, not only by ticker
0.1242.0  2027-01-01  Larger text on a company's More page
0.1241.0  2027-01-01  Larger text on World
0.1240.0  2027-01-01  Larger text on Calculators and Guides
0.1239.0  2027-01-01  Larger text on Goal
0.1238.0  2027-01-01  Larger text on signing in
0.1237.0  2027-01-01  Larger text on New listings, Calendar and Small caps
0.1236.0  2027-01-01  Larger text on Economy and Commodities
0.1235.0  2027-01-01  Larger text on a company's own pages
0.1234.6  2027-01-01  Ask, with no AI model: more questions answered plainly
0.1234.5  2027-01-01  Practice says what its results leave out
0.1234.4  2027-01-01  A model that fails its test stops ordering companies
0.1234.3  2027-01-01  A day sent twice keeps its own volume and low
0.1234.2  2027-01-01  Holdings a fund reports later are counted
0.1234.1  2027-01-01  Company figures gives SEC a rest too
0.1234.0  2027-01-01  One search for companies, pages and questions
0.1233.18  2027-01-01  Lyra gives SEC a rest when it says no
0.1233.17  2027-01-01  Lyra gets ready to keep each day's news themes
0.1233.16  2027-01-01  MYR Group and Linde rest on 2026 sources
0.1233.15  2027-01-01  Eight more theme companies rest on late 2026 sources
0.1233.14  2027-01-01  Pages stop waiting for a database that does not answer
0.1233.13  2027-01-01  More about a late company leaves out its old score
0.1233.12  2027-01-01  A corrected price keeps the first one
0.1233.11  2027-01-01  Pages no longer wait over a minute for slow prices
0.1233.10  2027-01-01  The company ranking now has a challenger
0.1233.9  2027-01-01  Practice buys wait for the market to open
0.1233.8  2027-01-01  Learn says how free cash flow is worked out
0.1233.7  2027-01-01  Groundwork: two stories with one headline
0.1233.6  2027-01-01  Clearer marks on materials and new evidence
0.1233.5  2027-01-01  Connections map says when only some prices are missing
0.1233.4  2027-01-01  Company facts come only from a reply that names the company
0.1233.3  2027-01-01  Tidier stock page on a phone
0.1233.2  2027-01-01  Contracts with nothing committed are counted
0.1233.1  2027-01-01  Contract lists say how many they left out
0.1233.0  2027-01-01  See what a government contract could be worth, and the payments on its record
0.1232.12  2027-01-01  CNBC and Benzinga stories show the right time
0.1232.11  2027-01-01  A level you just moved is heard in the same hour
0.1232.10  2027-01-01  Nine more theme companies rest on 2026 sources
0.1232.9  2027-01-01  33 theme roles on 2026 sources
0.1232.8  2027-01-01  Type a question to Lyra in Telegram
0.1232.7  2027-01-01  A day the price source sends twice is one day
0.1232.6  2027-01-01  A bought-out idea waits for its result on Track Record
0.1232.5  2027-01-01  Past alerts give you a way to sign in
0.1232.4  2027-01-01  Index fund or stocks opens sooner
0.1232.3  2027-01-01  Your watchlist points to a score it does not show
0.1232.2  2027-01-01  Ask answers its own suggested questions with no AI model
0.1232.1  2027-01-01  Your saved questions are easier to find
0.1232.0  2027-01-01  A stock Lyra does not score shows its day's move
0.1231.4  2027-01-01  Practice shows its alerts plainly
0.1231.3  2027-01-01  A second chart on the Model page fits a small laptop
0.1231.2  2027-01-01  Ask says when it does not know a company
0.1231.1  2027-01-01  Wrong dividend prices no longer make or hide a winner
0.1231.0  2027-01-01  Themes explains its dates, lists and moves
0.1230.41  2027-01-01  Home says which S&P 500 figure is missing
0.1230.40  2027-01-01  A company's events stop reporting a failure in Look around
0.1230.39  2027-01-01  Your watchlist says which numbers are yours
0.1230.38  2027-01-01  The chart key names only what is on the page
0.1230.37  2027-01-01  Portfolio says why a holding is flagged
0.1230.36  2027-01-01  Portfolio says which high a worst fall counts from
0.1230.35  2027-01-01  Portfolio keeps to one currency
0.1230.34  2027-01-01  The Model page explains its grades in plain words
0.1230.33  2027-01-01  Ask keeps to the company you asked about
0.1230.32  2027-01-01  The first chart on the Model page fits a small laptop
0.1230.31  2027-01-01  Welcome in Solo names only the sources it reads
0.1230.30  2027-01-01  Lyra's research assistant no longer ranks a company by an old price
0.1230.29  2027-01-01  The Model page says which test each figure is from
0.1230.28  2027-01-01  Ask compares a company with the one you asked about before
0.1230.27  2027-01-01  Plan a trade says why a late company is not listed
0.1230.26  2027-01-01  Your watchlist says when a price is late
0.1230.25  2027-01-01  Ask says when a company's score is from an older price
0.1230.24  2027-01-01  A stock page says when a report check failed
0.1230.23  2027-01-01  Try again when a report check fails
0.1230.22  2027-01-01  Ask knows a company with a late price is one Lyra scans
0.1230.21  2027-01-01  The model check fails when it has nothing to check
0.1230.20  2027-01-01  Long-term debt is called long-term debt
0.1230.19  2027-01-01  Solo says which company figures are real
0.1230.18  2027-01-01  Company figures no longer waits without end
0.1230.17  2027-01-01  Sample headlines stand on their own
0.1230.16  2027-01-01  Four theme roles on newer sources
0.1230.15  2027-01-01  Past alerts for one company
0.1230.14  2027-01-01  Goal message in Solo no longer asks you to sign in
0.1230.13  2027-01-01  The Economy page says where its figures came from
0.1230.12  2027-01-01  Ask opens a company read with how its score moved
0.1230.11  2027-01-01  Why a company has no industry
0.1230.10  2027-01-01  Clearer words on supply chains and practice
0.1230.9  2027-01-01  Iridium no longer has a theme rule
0.1230.8  2027-01-01  A lost connection no longer says an undo failed
0.1230.7  2027-01-01  Company tags on news are kept when two stories share a headline
0.1230.6  2027-01-01  See when your price level was last checked
0.1230.5  2027-01-01  The late-price strip opens with one press
0.1230.4  2027-01-01  A company with no new price still opens everywhere
0.1230.3  2027-01-01  A company with no new price says so first
0.1230.2  2027-01-01  Ask says which 12 months a growth figure covers
0.1230.1  2027-01-01  Radar says when company figures did not load
0.1230.0  2027-01-01  No alert just because the scoring rules changed
0.1229.10  2027-01-01  Old company figures left out
0.1229.9  2027-01-01  The live model must be right about several companies
0.1229.8  2027-01-01  The morning message says when a fund move is left out
0.1229.7  2027-01-01  Bought-out companies count in the market test
0.1229.6  2027-01-01  Ask says its contract figure is net
0.1229.5  2027-01-01  An older story still opens
0.1229.4  2027-01-01  A stopped scan is noticed sooner
0.1229.3  2027-01-01  Companies with no new price leave the ranking
0.1229.2  2027-01-01  Plainer words under Most talked about
0.1229.1  2027-01-01  A company that has left the market is not ranked
0.1229.0  2027-01-01  Splits and dividends on a stock's chart
0.1228.2  2027-01-01  The daily factor job waits for the evening's company figures
0.1228.1  2027-01-01  A company's P/E beside its industry
0.1228.0  2027-01-01  Larger text in every sheet
0.1227.0  2027-01-01  Your watchlist opens on what is closest
0.1226.0  2027-01-01  Larger text on Ask, Saved, Updates, Account and Settings
0.1225.2  2027-01-01  News tone and counts say what is not known
0.1225.1  2027-01-01  Corrections can keep what was there before
0.1225.0  2027-01-01  A score limit on a saved question is checked at every close
0.1224.2  2027-01-01  The evening briefing opens on Solo again
0.1224.1  2027-01-01  Two tests follow the pages they check
0.1224.0  2027-01-01  The three days on a pretend trade
0.1223.1  2027-01-01  Compare builds with its company figures
0.1223.0  2027-01-01  A crossed limit on a saved question is noticed without opening it
0.1222.0  2027-01-01  A shorter Home on a phone
0.1221.20  2027-01-01  Groundwork for the news by theme
0.1221.19  2027-01-01  A contract whose amount no longer stands stops showing
0.1221.18  2027-01-01  The top bar says when some prices are late
0.1221.17  2027-01-01  Company filings says when it could not check
0.1221.16  2027-01-01  See what changed in a company's report from its stock page
0.1221.15  2027-01-01  Four more SEC filing types named in words
0.1221.14  2027-01-01  Where a company's P/E comes from
0.1221.13  2027-01-01  Track Record says what it leaves out
0.1221.12  2027-01-01  The company ranking gets a monthly check
0.1221.11  2027-01-01  Company figures on Compare names
0.1221.10  2027-01-01  Try again on Themes
0.1221.9  2027-01-01  Commodities loads without a jump
0.1221.8  2027-01-01  A score alert says what moved the score
0.1221.7  2027-01-01  A score is never compared across a change of scoring rules
0.1221.6  2027-01-01  Ask keeps the company through later follow-ups, and gives each compared company its other side
0.1221.5  2027-01-01  One story from two outlets shows once more often
0.1221.4  2027-01-01  Jump to any part of a company's page
0.1221.3  2027-01-01  Your own shares come first on a company you hold
0.1221.2  2027-01-01  Try again on a report that did not load
0.1221.1  2027-01-01  See which news is new since you last looked
0.1221.0  2027-01-01  The days behind a dot on a stock's chart
0.1220.0  2027-01-01  Saved asks before it removes a name with a note
0.1219.2  2027-01-01  Terms of trade says why it can differ from the ABS
0.1219.1  2027-01-01  A stricter test for the company model
0.1219.0  2027-01-01  Who supplies whom, for 34 more stages
0.1218.9  2027-01-01  Supply deals say when they are due
0.1218.8  2027-01-01  A practice sale is saved whole
0.1218.7  2027-01-01  A checked backer for American Superconductor
0.1218.6  2027-01-01  The Saved page builds again
0.1218.5  2027-01-01  Try again reads as two words
0.1218.4  2027-01-01  Open what changed in a report straight from the filings list
0.1218.3  2027-01-01  One set of words for a company and its theme
0.1218.2  2027-01-01  Capital news opens its source
0.1218.1  2027-01-01  An undo that got no answer says so, and shows what really happened
0.1218.0  2027-01-01  Search and add a holding with the keyboard alone
0.1217.2  2027-01-01  No fair flag without a figure
0.1217.1  2027-01-01  Updates and Radar agree on Solo
0.1217.0  2027-01-01  US figures keep their earlier readings
0.1216.15  2027-01-01  Open deals show their source
0.1216.14  2027-01-01  First and newest reads better in dark
0.1216.13  2027-01-01  Try again wherever a list's prices did not load
0.1216.12  2027-01-01  Ask starts with what changed
0.1216.11  2027-01-01  A slow price source no longer holds up a long list
0.1216.10  2027-01-01  The first visit after a quiet spell shows the latest close
0.1216.9  2027-01-01  A price from mid-session is never scored as the close
0.1216.8  2027-01-01  New evidence, a new page in Themes
0.1216.7  2027-01-01  Corrected insider trades
0.1216.6  2027-01-01  Share grants named for more companies
0.1216.5  2027-01-01  Government backing means agreed money
0.1216.4  2027-01-01  One price for each deal
0.1216.3  2027-01-01  Every capital news row dated and sourced
0.1216.2  2027-01-01  Try again on lists whose prices did not load
0.1216.1  2027-01-01  A grouped midday message, a shorter evening one, and safer sending
0.1216.0  2027-01-01  Ask keeps each company's figures with that company
0.1215.3  2027-01-01  Tell a planned supply from a delivered one
0.1215.2  2027-01-01  One story counts once a day
0.1215.1  2027-01-01  A warning before the shared store runs out
0.1215.0  2027-01-01  See a stock against its industry
0.1214.6  2027-01-01  Small company scores skip a missing day
0.1214.5  2027-01-01  Ask gives the same reasons for a score change
0.1214.4  2027-01-01  No score change shown across a missing day
0.1214.3  2027-01-01  See why a score changed
0.1214.2  2027-01-01  No score change across a missed scan day
0.1214.1  2027-01-01  The average scanned stock
0.1214.0  2027-01-01  Save a question and see what is new
0.1213.2  2027-01-01  Radar sorts the whole list by company size
0.1213.1  2027-01-01  Radar keeps its daily scores
0.1213.0  2027-01-01  Say why, then see if you were right
0.1212.0  2027-01-01  Pretend trades from the evening message count
0.1211.6  2027-01-01  Ask's practice trade fits your pretend money
0.1211.5  2027-01-01  Older story counts named plainly
0.1211.4  2027-01-01  Newer sources for 22 companies
0.1211.3  2027-01-01  Lists say so when no price could be read
0.1211.2  2027-01-01  When a company's news is behind
0.1211.1  2027-01-01  Who supplies whom
0.1211.0  2027-01-01  The Emerging Winner page says its lead over volatility isn't clear
0.1210.1  2027-01-01  The daily read says nothing of change after a missed day
0.1210.0  2027-01-01  Who makes, buys and hedges each material
0.1209.22  2027-01-01  Home and company pages follow your text size
0.1209.21  2027-01-01  Radar, Portfolio and the watchlist follow your text size
0.1209.20  2027-01-01  One headline, one row in News that matters
0.1209.19  2027-01-01  A holding's score line respects a missed trading day
0.1209.18  2027-01-01  Fairer practice results
0.1209.17  2027-01-01  The full read no longer compares across a missed trading day
0.1209.16  2027-01-01  See when a company changed a figure after reporting it
0.1209.15  2027-01-01  A corrected insider trade is no longer shown as first filed
0.1209.14  2027-01-01  See what a company changed in its report since last year
0.1209.13  2027-01-01  Rankings can be tested on what was known
0.1209.12  2027-01-01  A daily job to keep the ranking's factors
0.1209.11  2027-01-01  A company's place says when it may change
0.1209.10  2027-01-01  Company debt is the whole debt, or it says not known
0.1209.9  2027-01-01  The daily read no longer compares across a missed day
0.1209.8  2027-01-01  Credit growth matches the RBA
0.1209.7  2027-01-01  Try again when a price chart does not load
0.1209.6  2027-01-01  The evening AI briefing no longer counts a missed copy as sent
0.1209.5  2027-01-01  Evening messages: late runs are reported and the AI briefing is not marked failed by mistake
0.1209.4  2027-01-01  Ask dates a company's place in a theme
0.1209.3  2027-01-01  Ask puts a wrong count right when you are signed in
0.1209.2  2027-01-01  Ask names every company it left out
0.1209.1  2027-01-01  Ask gives the other side
0.1209.0  2027-01-01  An alert is no longer lost or repeated if Lyra stops while sending it
0.1208.5  2027-01-01  Impossible prices never reach a score
0.1208.4  2027-01-01  Ask says when a bottleneck was scored
0.1208.3  2027-01-01  Ask starts with the company you asked about
0.1208.2  2027-01-01  Varonis is shown as bought
0.1208.1  2027-01-01  Lyra tells you when a company has gone
0.1208.0  2027-01-01  Saved says when a company was bought or changed its ticker
0.1207.5  2027-01-01  Skip price crossings from before you set a level
0.1207.4  2027-01-01  Ask no longer risks saving a holding twice
0.1207.3  2027-01-01  Ask reads three companies at once
0.1207.2  2027-01-01  New evidence across every theme
0.1207.1  2027-01-01  A check on which headlines are one story
0.1207.0  2027-01-01  Ask says which period a growth figure covers
0.1206.4  2027-01-01  Which price came first
0.1206.3  2027-01-01  News that says what it left out
0.1206.2  2027-01-01  Home says when a busy day's news was cut short
0.1206.1  2027-01-01  Ask never says it saved something before you confirm it
0.1206.0  2027-01-01  Messages no longer compare scores across a missed day
0.1205.4  2027-01-01  Two share classes count as one company
0.1205.3  2027-01-01  Fund filings say when holdings were added later
0.1205.2  2027-01-01  Companies you add yourself follow the same price rule
0.1205.1  2027-01-01  Part sales against the index
0.1205.0  2027-01-01  Ask checks more of the prices it gives you
0.1204.0  2027-01-01  How much Lyra has read about a company
0.1203.5  2027-01-01  Capital news corrected and sourced
0.1203.4  2027-01-01  Plain words for the ranking's test
0.1203.3  2027-01-01  Insider awards, exercises and gifts are named
0.1203.2  2027-01-01  Company accounts: checked against 30 real company years
0.1203.1  2027-01-01  Older company reports are found again
0.1203.0  2027-01-01  US inflation and unemployment on Charts
0.1202.0  2027-01-01  Ask can rank every company Lyra scans
0.1201.4  2027-01-01  A commodity price keeps its first close when it is corrected
0.1201.3  2027-01-01  Steadier loading and clearer labels
0.1201.2  2027-01-01  Practice sales answer once
0.1201.1  2027-01-01  Company charts mark results on the right trading day
0.1201.0  2027-01-01  Prices that stopped arriving are said to be old
0.1200.11  2027-01-01  Company figures: old, missing and changed numbers no longer pass as current
0.1200.10  2027-01-01  Supply links say who supplies whom, and when nothing proves it
0.1200.9  2027-01-01  Clearer answers when a save is cut off
0.1200.8  2027-01-01  A fair test for the new company ranking
0.1200.7  2027-01-01  Contract amounts say what they are
0.1200.6  2027-01-01  Old alerts stay quiet, and a moved level is heard
0.1200.5  2027-01-01  Sourced company roles in every theme
0.1200.4  2027-01-01  Economy figures remember what they said before a revision
0.1200.3  2027-01-01  See how Radar's list is ordered
0.1200.2  2027-01-01  Nine measured factors for every scanned company
0.1200.1  2027-01-01  Amended SEC filings are told apart
0.1200.0  2027-01-01  Saved names are kept for each account
0.1199.2  2027-01-01  Counts that say what they cover
0.1199.1  2027-01-01  Clearer dates for SEC filings
0.1199.0  2027-01-01  Portfolio imports and progress on Home
0.1198.1  2027-01-01  Shorter briefings and clearer market comparisons
0.1198.0  2027-01-01  Clearer imports and more control in practice
0.1197.20  2027-01-01  Commodity dates
0.1197.19  2027-01-01  More reliable filing dates
0.1197.18  2027-01-01  Welcome page: two small faults in The models and Ask Lyra
0.1197.17  2027-01-01  Routine package updates
0.1197.16  2027-01-01  Four small fixes to how screens read
0.1197.15  2027-01-01  A scheduled message that could not be sent is never shown as sent
0.1197.14  2027-01-01  A watch rule alert on WhatsApp gives the stock's own score
0.1197.13  2027-01-01  Logs say less
0.1197.12  2027-01-01  Retry a stalled portfolio chart
0.1197.11  2027-01-01  What the Radar chart and Portfolio totals include
0.1197.10  2027-01-01  Keep market times and price alerts accurate
0.1197.9  2027-01-01  Keep muted price alerts quiet
0.1197.8  2027-01-01  Count only the price moves Lyra can compare
0.1197.7  2027-01-01  Keep saved Ask questions with each reader
0.1197.6  2027-01-01  Keep alternate news links and check practice sale dates
0.1197.5  2027-01-01  Consistent checks for tied research scores
0.1197.4  2027-01-01  Open original theme research publications
0.1197.3  2027-01-01  Keep track of incomplete filing checks
0.1197.2  2027-01-01  Dated public company facts in Ask
0.1197.1  2027-01-01  Check model results against complete evidence
0.1197.0  2027-01-01  Do not show a zero gain when portfolio prices are missing
0.1196.16  2027-01-01  Refuse redirected Form 4 documents
0.1196.15  2027-01-01  Withhold incomplete insider net amounts
0.1196.14  2027-01-01  Bind Form 4 reads to issuer and document identity
0.1196.13  2027-01-01  Test strict Form 4 issuer identity
0.1196.12  2027-01-01  Keep Form 4 identity fixtures and roles honest
0.1196.11  2027-01-01  Keep future scores out of historical tests
0.1196.10  2027-01-01  More reliable insider totals, market updates and economic figures
0.1196.9  2027-01-01  Keep keyboard focus after comparing names reloads
0.1196.8  2027-01-01  Verify Ask company evidence at the request boundary
0.1196.7  2027-01-01  Company names and individual insider trades in Ask
0.1196.6  2027-01-01  Circle identity caller regressions
0.1196.5  2027-01-01  Circle identity failure regression
0.1196.4  2027-01-01  Persisted mute dispatch regression
0.1196.3  2027-01-01  Check portfolio and stock price sources together
0.1196.2  2027-01-01  Recover when a question cannot be saved
0.1196.1  2027-01-01  Explain separate portfolio totals
0.1196.0  2027-01-01  Keep local holdings clear during price outages
0.1195.1  2027-01-01  Check each chat before preparing a briefing
0.1195.0  2027-01-01  Retry company comparison prices
0.1194.20  2027-01-01  A corrected grid supplier note
0.1194.19  2027-01-01  Clearer company answers when Ask has only scan figures
0.1194.18  2027-01-01  Cover exchange holiday price dates
0.1194.17  2027-01-01  Clearer checks for conflicting news
0.1194.16  2027-01-01  Fund move evidence regression
0.1194.15  2027-01-01  Fewer Circle member reads
0.1194.14  2027-01-01  Clearer insider trades on the stock page
0.1194.13  2027-01-01  Easier navigation on Live Wire and steadier news strips
0.1194.12  2027-01-01  Clearer Telegram delivery checks
0.1194.11  2027-01-01  Emerging Winner unavailable readings
0.1194.10  2027-01-01  A clearer daily goal message when sales data is unavailable
0.1194.9  2027-01-01  Keep separate reports from rolling news pages
0.1194.8  2027-01-01  Clearer gaps in filings, contracts and economic data
0.1194.7  2027-01-01  Match price moves on your goal and practice trade
0.1194.6  2027-01-01  Government contracts distinguishes the company search
0.1194.5  2027-01-01  See what Ask Lyra shares
0.1194.4  2027-01-01  Check the price date when the scan time is missing
0.1194.3  2027-01-01  Make Ask's AI settings link easier to reach
0.1194.2  2027-01-01  Clearer sources for repeated news
0.1194.1  2027-01-01  A clearer count on Radar
0.1194.0  2027-01-01  Check the case behind a theme
0.1193.0  2027-01-01  A clearer choice in Ask Lyra
0.1192.8  2027-01-01  Know when company figures change
0.1192.7  2027-01-01  Clearer saved briefings and safer Telegram delivery
0.1192.6  2027-01-01  Ask explains when the current scan cannot be read
0.1192.5  2027-01-01  Warn before replacing briefs when they cannot be restored
0.1192.4  2027-01-01  Keep Home steady and explain the change from briefs
0.1192.3  2027-01-01  Clearer briefings, company research and daily moves
0.1192.2  2027-01-01  Clearer headlines in Latest News and Market Story
0.1192.1  2027-01-01  Clearer dates on market reads and daily moves
0.1192.0  2027-01-01  Clarify peer-only fair-value ranges
0.1191.0  2027-01-01  A fair-value estimate on US stock pages, built and switched off
0.1190.1  2027-01-01  Stock alerts, or briefs only, from Notifications
0.1190.0  2027-01-01  Fund moves in the morning read
0.1189.18  2027-01-01  Keep muted price alerts quiet
0.1189.17  2027-01-01  Which days your Telegram briefs run
0.1189.16  2027-01-01  Open examples in the visual library
0.1189.15  2027-01-01  Keep details open on a laptop
0.1189.14  2027-01-01  More room for names on a phone
0.1189.13  2027-01-01  Steadier pages while details load
0.1189.12  2027-01-01  What the records cover
0.1189.11  2027-01-01  The date and source beside each figure
0.1189.10  2027-01-01  Clearer comparisons in Track Record and What if
0.1189.9  2027-01-01  Home tour on a quiet day
0.1189.8  2027-01-01  Clearer times on portfolio prices
0.1189.7  2027-01-01  Market Story keeps later headlines out of an earlier close
0.1189.6  2027-01-01  A clearer count on Updates
0.1189.5  2026-12-28  Two easier taps in Ask and Paper Bot
0.1189.4  2026-12-28  More room for news dates and a better fit on Home
0.1189.3  2026-12-28  Easier access to sources under an Ask answer
0.1189.2  2026-12-28  A clearer market read and better order on a phone
0.1189.1  2026-12-28  Every group name on Updates is shown whole
0.1189.0  2026-12-28  Sell what your practice account holds
0.1188.0  2026-12-28  Who supplies whom: who sits at the tightest link, with prices
0.1187.0  2026-12-28  Stored data says how fresh it is, at a glance
0.1186.0  2026-12-28  What is usual for a company in the news: built, not switched on yet
0.1185.0  2026-12-28  A short lesson beside what you are reading
0.1184.0  2026-12-28  News that matters shows how companies in a story moved
0.1183.0  2026-12-28  How much a company is talked about, against its own usual: built, not switched on yet
0.1182.0  2026-12-28  An opened holding shows its own line against the price you paid
0.1181.0  2026-12-28  How confident are you today? Check in on a holding
0.1180.0  2026-12-28  What a share means for your goal
0.1179.0  2026-12-28  Insiders and expansion: 30 days in one picture, and each trade on its price
0.1178.0  2026-12-28  Company filings lead with the company and its price
0.1177.0  2026-12-28  Australian Economy opens on a chart, with a line on every figure
0.1176.0  2026-12-28  Connections map: every name in its own colour, with prices
0.1175.0  2026-12-28  Company figures you can rank at a glance
0.1174.0  2026-12-28  Charts leads with one chart and shows the rest as small ones
0.1173.0  2026-12-28  The Chart Pack shows a figure and a line for every section
0.1172.0  2026-12-28  AI Briefing, one item at a time
0.1171.0  2026-12-28  Government contracts: who is winning them, with every price
0.1170.3  2026-12-28  Ask catches one more way of picking a stock
0.1170.2  2026-12-28  Ask counts your one-share limit as Portfolio does
0.1170.1  2026-12-28  Messages, with your week on one line
0.1170.0  2026-12-28  More figures say whose they are and which day they are from
0.1169.0  2026-12-28  Themes: how each one moved today, with its last 30 days as a line
0.1168.1  2026-12-28  Today's scan and What Lyra found mark each company's theme
0.1168.0  2026-12-28  Smart Money: when each event surfaced on a line, with a price and a 30-day line on each name
0.1167.0  2026-12-28  Small companies: a map of the themes, and a 30-day line on every name
0.1166.0  2026-12-28  Rising names shows its themes, what each company does, and where every reason is from
0.1165.2  2026-12-28  Rising names opens faster
0.1165.1  2026-12-28  Rising names says what kind of company each name is
0.1165.0  2026-12-28  Rising names: the run as a bar, and a 30-day line on every ranked name
0.1164.0  2026-12-28  New listings: a small chart of each company since it listed
0.1163.1  2026-12-28  Rising names, Small companies and New listings show their own outline while they load
0.1163.0  2026-12-28  Latest news: what is new today, and each company's price on its row
0.1162.0  2026-12-28  Well-known investors: each quarter as a bar, and what the names do today
0.1161.0  2026-12-28  What Lyra found: a price and a 30-day line on every finding
0.1160.1  2026-12-28  Explore pages keep their shape while they load
0.1160.0  2026-12-28  Calendar: the week as dots, and each company with its price
0.1159.4  2026-12-28  A short trade fills its row on a small phone
0.1159.3  2026-12-28  Notifications as one plain list
0.1159.2  2026-12-28  What's New says what you will see today
0.1159.1  2026-12-27  Compare names shows each company whole on a small phone
0.1159.0  2026-12-27  How loud the news on a company is: built, not switched on yet
0.1158.0  2026-12-27  Ask's answers open with one line and end with their sources
0.1157.1  2026-12-27  The briefing sign-up shows the price of each share you type
0.1157.0  2026-12-27  A calmer top bar, and a bell for your alerts
0.1156.0  2026-12-27  How you trade leads with the gap as a picture
0.1155.0  2026-12-27  Plan a trade leads each name with its price and its last 30 days
0.1154.2  2026-12-27  Small corrections to the desk and practice screens
0.1154.1  2026-12-27  The quick tour points at what is on Home
0.1154.0  2026-12-27  Lyra can keep how many stories each company gets a day
0.1153.2  2026-12-27  Ask can teach you with what you hold
0.1153.1  2026-12-27  Your phone can fill in your name, email and PIN
0.1153.0  2026-12-27  What if you sold some? See it before you decide
0.1152.2  2026-12-27  Your read: choose what a read is built around
0.1152.1  2026-12-27  Ask keeps every line of a list
0.1152.0  2026-12-27  A pretend sale at an old price says the day
0.1151.0  2026-12-27  Your practice account has a line
0.1150.1  2026-12-27  Saved shows a 30-day line by every name, and a chart with the price you saved it at
0.1150.0  2026-12-27  Commodities shows each price as a small chart
0.1149.5  2026-12-27  Setting a goal is easier to fill in
0.1149.4  2026-12-27  The Telegram card shows an example alert and where connecting stands
0.1149.3  2026-12-27  Sign in moves while you wait, and shows a sample on a laptop
0.1149.2  2026-12-27  Pick a strategy by its shape
0.1149.1  2026-12-27  Pages send no code older iPhones can't read
0.1149.0  2026-12-27  Compare names shows which did better, as lines on one chart
0.1148.0  2026-12-27  The Trade log marks your trades on your own line
0.1147.8  2026-12-27  Small mends from an outside review
0.1147.7  2026-12-27  Ask leaves forum posts out of the news and checks for stock picks
0.1147.6  2026-12-27  Adding a watched stock again keeps the level you saved
0.1147.5  2026-12-27  Your money, drawn beside what you hold
0.1147.4  2026-12-27  Not found, error, offline and loading screens, redrawn
0.1147.3  2026-12-27  Rules and checks for Lyra's AI, with the answer first
0.1147.2  2026-12-27  Message times shows your day as one strip
0.1147.1  2026-12-27  Watchlist shows a 30-day line by every name, and a chart with your level on it
0.1147.0  2026-12-27  Each calculator draws its answer
0.1146.0  2026-12-27  Test a rule draws its rules as bands
0.1145.0  2026-12-27  What-if tests draw the trade as a picture
0.1144.0  2026-12-27  Changes Lyra made opens with the month
0.1143.0  2026-12-27  Ask's answers lead each name with its price
0.1142.0  2026-12-27  Ask's confirm card leads with the price
0.1141.1  2026-12-27  A small chart tile for the screen kit
0.1141.0  2026-12-27  Today's scan: the scan as a bar, a 30-day line on every row
0.1140.1  2026-12-27  Today in the market leads with the pulse and shows the day as pictures
0.1140.0  2026-12-27  Explore: every page is a tile
0.1139.0  2026-12-27  The day a company next reports, on its page
0.1138.8  2026-12-27  Headlines that say what their figures say
0.1138.7  2026-12-27  The stock list holds what Lyra scans and your own names
0.1138.6  2026-12-27  Sign in shows it is working until your page opens
0.1138.5  2026-12-27  The bottom bar stays while a page loads
0.1138.4  2026-12-27  Routine clean-up
0.1138.3  2026-12-27  Three small lines put right
0.1138.2  2026-12-27  Clearer lines under prices and scores
0.1138.1  2026-12-27  One bad link no longer hides a whole list on the market story
0.1138.0  2026-12-27  A first goal is easy to find
0.1137.1  2026-12-27  Models opens faster
0.1137.0  2026-12-27  An empty Watchlist says what it is for
0.1136.3  2026-12-27  The price beside your watch level says where it is from
0.1136.2  2026-12-27  Charts, Simulation and How you trade say US$
0.1136.1  2026-12-27  Home's new theme opens that theme
0.1136.0  2026-12-27  Government contracts shows this week's
0.1135.15  2026-12-27  The market test's rules cover a ticker that changes hands
0.1135.14  2026-12-27  Pages stay quick when a service is down
0.1135.13  2026-12-27  A stock's page says what day its figures are from
0.1135.12  2026-12-27  What could go wrong, with no account too
0.1135.11  2026-12-27  A small company's stock page opens its research
0.1135.10  2026-12-27  A place for what small companies file with the SEC
0.1135.9  2026-12-27  Contracts small companies win, built and switched off
0.1135.8  2026-12-27  Clearer cards on a small company's page
0.1135.7  2026-12-27  Small companies show their latest close
0.1135.6  2026-12-27  The company size choices say what an uncertain size means
0.1135.5  2026-12-27  Setup says US$
0.1135.4  2026-12-27  Stock search puts bigger companies first
0.1135.3  2026-12-27  A company Lyra scanned but could not score says so
0.1135.2  2026-12-27  New listings and Portfolio say when a company was scanned but not scored
0.1135.1  2026-12-27  Rows on Well-known investors open the stock they name
0.1135.0  2026-12-27  A pretend trade's result leads to a lesson
0.1134.7  2026-12-27  Track Record calls a setup on its way Forming
0.1134.6  2026-12-27  Stocks named on Track Record open their own page
0.1134.5  2026-12-27  A market read you have seen is not written twice
0.1134.4  2026-12-27  Today's scan and Findings say the day behind their figures
0.1134.3  2026-12-27  Notifications says quiet hours once, in plain times
0.1134.2  2026-12-27  Track Record, the trade plan and a logged trade say where their figures come from
0.1134.1  2026-12-27  A pretend trade keeps the price it was checked at
0.1134.0  2026-12-27  Practise a limit order with pretend money
0.1133.1  2026-12-27  Practice trades have one name
0.1133.0  2026-12-27  Buy with pretend money in two taps from your practice account
0.1132.3  2026-12-27  Rules for starting a practice account again
0.1132.2  2026-12-27  Practice account rests in a hidden tab
0.1132.1  2026-12-27  The rules for practice orders that wait for a price
0.1132.0  2026-12-27  Practice and goal screens say what they know when an answer is missing
0.1131.0  2026-12-27  Your practice line ends on your newest trade
0.1130.9  2026-12-27  Practice charts name their currency
0.1130.8  2026-12-27  The practice trade and a new idea in Ask are easier to read
0.1130.7  2026-12-27  More figures say where they came from
0.1130.6  2026-12-27  Your practice account, in one picture
0.1130.5  2026-12-27  A holding's fall says where its price is from while it loads
0.1130.4  2026-12-27  Plan a trade says US$
0.1130.3  2026-12-27  The sums for comparing Strong setups with an index fund
0.1130.2  2026-12-27  The card for every Strong idea against an index fund
0.1130.1  2026-12-27  Each Strong idea is measured on its own company's price
0.1130.0  2026-12-27  Track Record sets Strong ideas against the fund
0.1129.0  2026-12-27  A link can open one share, ready to try
0.1128.5  2026-12-27  One name for Track Record
0.1128.4  2026-12-27  Past setups are counted the same way everywhere
0.1128.3  2026-12-27  The stock page names the source of a once-a-day score
0.1128.2  2026-12-27  A headline on Home opens its story
0.1128.1  2026-12-27  The sums for how your holdings move together
0.1128.0  2026-12-27  How your holdings move together
0.1127.13  2026-12-27  More about a stock says which scan its count is from
0.1127.12  2026-12-27  Latest market events counts only what it shows
0.1127.11  2026-12-27  A company's details stay its own
0.1127.10  2026-12-27  Stock search fills in the stocks Lyra follows first
0.1127.9  2026-12-27  More companies can be found by name
0.1127.8  2026-12-27  Saved company details are not lost
0.1127.7  2026-12-27  Signing straight back in works on a slow connection
0.1127.6  2026-12-27  The labs say which days their figures are from
0.1127.5  2026-12-27  All events drops rows that are gone
0.1127.4  2026-12-27  Joining says when it is saving
0.1127.3  2026-12-27  Clearer words when joining cannot save
0.1127.2  2026-12-27  Setup's last screen says whose prices it shows
0.1127.1  2026-12-27  Joining Lyra says where a price came from
0.1127.0  2026-12-27  Index fund or stocks
0.1126.8  2026-12-27  Ask why a holding moved, from Home
0.1126.7  2026-12-27  Home says where your total comes from, and the day of its prices
0.1126.6  2026-12-27  The Australian dollar says which day it is for
0.1126.5  2026-12-27  Home's cards are as tall as what they hold
0.1126.4  2026-12-27  An opened holding has one main button
0.1126.3  2026-12-27  The log of the scheduled messages says when one is tried again
0.1126.2  2026-12-27  Your goal in setup is one card
0.1126.1  2026-12-27  A goal in US dollars says US$
0.1126.0  2026-12-27  A range of outcomes for your goal
0.1125.2  2026-12-27  The sums for a range of outcomes for your goal
0.1125.1  2026-12-27  A bad run and a good run for your goal, worked out
0.1125.0  2026-12-27  Your goal messages, and what became of each idea
0.1124.1  2026-12-27  A clear way on when something is missing
0.1124.0  2026-12-27  One clear idea on your goal card
0.1123.2  2026-12-27  Your goal's range stays the same until there is new history
0.1123.1  2026-12-27  The Full read says the day and source of every figure
0.1123.0  2026-12-27  Coming up leads to where you add a name
0.1122.8  2026-12-27  More figures say the day they are from
0.1122.7  2026-12-27  A figure stays on one line
0.1122.6  2026-12-27  A market read that is still owed is not passed over
0.1122.5  2026-12-27  Example scores say they are a reading list
0.1122.4  2026-12-27  More figures say where they are from and which day
0.1122.3  2026-12-27  The empty part of a bar shows in dark mode
0.1122.2  2026-12-27  Economy, Themes and the market story name each figure's source and day
0.1122.1  2026-12-27  Did it pay leads with the amount
0.1122.0  2026-12-27  Deals and funding on a stock's page
0.1121.20  2026-12-27  Groundwork for scoring more companies
0.1121.19  2026-12-27  Commodity prices say US$
0.1121.18  2026-12-27  Check your setup answers asks one picture question
0.1121.17  2026-12-27  Charts say whose closes they draw and which day
0.1121.16  2026-12-27  A missing market cap says why
0.1121.15  2026-12-27  The day's story says which headlines it shows
0.1121.14  2026-12-27  The evening briefing keeps going when Lyra's shared store is away
0.1121.13  2026-12-27  Setup says where a holding's price came from
0.1121.12  2026-12-27  Setup dates every price and says where it came from
0.1121.11  2026-12-27  A price and its move are from the same moment
0.1121.10  2026-12-27  Every picture server keeps its own prices
0.1121.9  2026-12-27  Test an idea is easier to read at a glance
0.1121.8  2026-12-27  How Lyra's AI works, brought up to date
0.1121.7  2026-12-27  Ask says when the free answers are used up
0.1121.6  2026-12-27  Five questions to start from in Ask
0.1121.5  2026-12-27  Small companies in an answer show their risk
0.1121.4  2026-12-27  Ask says what you can still do
0.1121.3  2026-12-27  Ask and Home show the same idea
0.1121.2  2026-12-27  Your goal counts the shares you sell through Ask
0.1121.1  2026-12-27  Figures on Ask's cards say where and when they are from
0.1121.0  2026-12-27  Ask Lyra has a page of its own
0.1120.9  2026-12-27  Ask's other names read out clearly
0.1120.8  2026-12-27  Ask says so when nothing is new
0.1120.7  2026-12-27  Ask no longer calls the last scan today's
0.1120.6  2026-12-27  Ask's figures and the daily brief say their day and source
0.1120.5  2026-12-27  Ask fits a small phone better
0.1120.4  2026-12-27  A chat stays with the account it was for
0.1120.3  2026-12-27  The alerts sheet's move sizes sit in the chart's card
0.1120.2  2026-12-27  Prices on the alerts chart say US$
0.1120.1  2026-12-27  Set an alert opens on the right company
0.1120.0  2026-12-27  Follow each AI job, step by step
0.1119.0  2026-12-27  How Lyra's AI works, on one map
0.1118.1  2026-12-27  Company logos on how Lyra's AI works
0.1118.0  2026-12-27  Which model does which job, and what Lyra's AI may never do
0.1117.2  2026-12-27  The sums behind what you would keep after tax
0.1117.1  2026-12-27  What you would keep after tax
0.1117.0  2026-12-27  Home shows what moved your portfolio
0.1116.3  2026-12-27  Work behind the scenes
0.1116.2  2026-12-27  New listings no longer calls a filing a listing
0.1116.1  2026-12-27  A holiday no longer looks like a failed market read
0.1116.0  2026-12-27  A stock's page says what could go wrong
0.1115.15  2026-12-27  US dollars are named on Home and in your trades
0.1115.14  2026-12-27  Undo in your trade log goes newest first
0.1115.13  2026-12-27  Track Record opens with its last results
0.1115.12  2026-12-27  Not scanned yet reads the same on both pages
0.1115.11  2026-12-27  Selling on the day a share splits
0.1115.10  2026-12-27  Small companies say when they are not scanned yet
0.1115.9  2026-12-27  What is new on a small company's page
0.1115.8  2026-12-27  Skip to content shows the top of the page
0.1115.7  2026-12-27  Scores in Ask carry the reading-list line
0.1115.6  2026-12-27  Portfolio's sample chart holds its place
0.1115.5  2026-12-27  Prices are checked against the company's name
0.1115.4  2026-12-27  A fee can't be more than the sale
0.1115.3  2026-12-27  Your return stays on Portfolio after you sell
0.1115.2  2026-12-27  The last good figures when new ones do not load
0.1115.1  2026-12-27  The pretend-money sheet stays open when you turn a tablet
0.1115.0  2026-12-27  See why, and what you could lose, before you approve a practice trade
0.1114.4  2026-12-27  Dividends and splits are looked up less often
0.1114.3  2026-12-27  One figure since you bought, on Portfolio
0.1114.2  2026-12-27  Trades says when a currency is unknown
0.1114.1  2026-12-27  Do more before you have an account
0.1114.0  2026-12-27  News for more of the companies Lyra scans
0.1113.6  2026-12-27  Ask finds news about quieter companies
0.1113.5  2026-12-27  Names wrap between words
0.1113.4  2026-12-27  Bars you can compare from row to row
0.1113.3  2026-12-27  Model Lab opens on a picture
0.1113.2  2026-12-27  Market caps are shown for US companies only
0.1113.1  2026-12-27  Every new result has its fund beside it
0.1113.0  2026-12-27  Joining Lyra is five short screens
0.1112.0  2026-12-27  Your pretend trades report back on Home
0.1111.2  2026-12-27  Ones to watch says what was checked
0.1111.1  2026-12-27  Your US holdings say US$ too
0.1111.0  2026-12-27  How long do you hold? One question, three pictures
0.1110.20  2026-12-27  An easier way from a goal to a pretend trade
0.1110.19  2026-12-27  Home's goal card says when it could not be read
0.1110.18  2026-12-27  More figures say where they are from
0.1110.17  2026-12-27  Rising names looks sooner at a company with news
0.1110.16  2026-12-27  Your place stays in Ask
0.1110.15  2026-12-27  Prices and their day agree
0.1110.14  2026-12-27  All events keeps its rows when a read fails
0.1110.13  2026-12-27  You can delete your account before finishing setup
0.1110.12  2026-12-27  Buying more of a share with no cost saved
0.1110.11  2026-12-27  Clear edges on the map, and room in every switch
0.1110.10  2026-12-27  ASX closes count on the day
0.1110.9  2026-12-27  Ask knows the currency and day of your logged trades
0.1110.8  2026-12-27  Ask Lyra knows more about small companies
0.1110.7  2026-12-27  Ask says what went wrong
0.1110.6  2026-12-27  Ask shows both sides
0.1110.5  2026-12-27  Ask about this, on every stock Lyra scans
0.1110.4  2026-12-27  Ask knows which stock you are on
0.1110.3  2026-12-27  Ask knows more of the companies Lyra covers
0.1110.2  2026-12-27  Ask starts with your gain or loss
0.1110.1  2026-12-27  Ask gives its figures their day
0.1110.0  2026-12-27  See where your next alert fires
0.1109.15  2026-12-27  The news job no longer reports a failure when there is nothing new
0.1109.14  2026-12-27  US share prices say US$
0.1109.13  2026-12-27  Telegram says when today's free answers are used up
0.1109.12  2026-12-27  Lyra says its Strong list is a reading list
0.1109.11  2026-12-27  A sale's fee comes off your cash
0.1109.10  2026-12-27  The privacy page says more about where your data goes
0.1109.9  2026-12-27  Share splits and sale fees are counted properly
0.1109.8  2026-12-27  A score's change is always its own
0.1109.7  2026-12-27  The page stays where you went while it loads
0.1109.6  2026-12-27  Less motion now covers scrolling
0.1109.5  2026-12-27  Could not load is never shown as empty
0.1109.4  2026-12-27  Copy on Support, and Back from a pretend trade
0.1109.3  2026-12-27  Ask picks a news report over a forum post
0.1109.2  2026-12-27  World markets says which day its count is from
0.1109.1  2026-12-27  One main button on an opened Watchlist name
0.1109.0  2026-12-27  Updates says which day its news and moves are from
0.1108.3  2026-12-27  Figures say where they are from, or show a dash
0.1108.2  2026-12-27  Topic figures say where they come from
0.1108.1  2026-12-27  Tech pulse says which days it is from
0.1108.0  2026-12-27  The Tech pulse line in messages says which day it is from
0.1107.6  2026-12-27  Home's Telegram card reads whole on the smallest phones
0.1107.5  2026-12-27  Lyra says which prices a score comes from
0.1107.4  2026-12-27  A name opened on Today's scan shows the day its past results are measured to
0.1107.3  2026-12-27  A name opened on Today's scan names its price feed wherever Lyra can be sure of it
0.1107.2  2026-12-27  Your whole name shows on Profile
0.1107.1  2026-12-27  The pretend trade sheet names where its price and rate come from
0.1107.0  2026-12-27  One return on Portfolio that counts shares you sold
0.1106.2  2026-12-27  Portfolio names where each price came from
0.1106.1  2026-12-27  Each Portfolio row says its price's day on a phone
0.1106.0  2026-12-27  Plan: one stand-in for a company with no logo
0.1105.0  2026-12-27  One loss mark on every list
0.1104.0  2026-12-27  Model Lab's verdict says only what its chart shows
0.1103.0  2026-12-27  Model Lab says where a run's figures are from
0.1102.0  2026-12-27  Model Lab's map and older charts fit a phone
0.1101.0  2026-12-27  Telegram says which prices a score is from
0.1100.2  2026-12-27  More ways through: log a trade and check a trade from where you are
0.1100.1  2026-12-27  Lessons call the usual chart settings usual
0.1100.0  2026-12-27  Six new lessons on reading a chart
0.1099.1  2026-12-27  Two lessons now say where a quote comes from
0.1099.0  2026-12-27  Privacy, Terms and Disclaimer fold their full text by its headings
0.1098.2  2026-12-27  The level you choose on Your learning path is kept
0.1098.1  2026-12-27  Home says whose exchange rate your total uses
0.1098.0  2026-12-27  Two new market charts: how many are holding up, and which themes are turning
0.1097.1  2026-12-27  The goal card writes whole dollars throughout
0.1097.0  2026-12-27  See where the figures on your goal come from
0.1096.0  2026-12-27  Try the goal card's idea with pretend money in two taps
0.1095.2  2026-12-27  What Lyra found opens on its count
0.1095.1  2026-12-27  More figures say where they came from and which day
0.1095.0  2026-12-27  Your feedback, redrawn: send first, and a post opens in Lyra
0.1094.5  2026-12-27  Two Explore pages open on their finding
0.1094.4  2026-12-27  What AI and free hosting cost you, said correctly
0.1094.3  2026-12-27  A commodity's move says what it is against
0.1094.2  2026-12-27  Commodities opens on its finding
0.1094.1  2026-12-27  The 12-month tax date explains the rule change on 1 July 2027
0.1094.0  2026-12-27  Ask checks what it says about your watchlist
0.1093.1  2026-12-27  Ask sets a company's records side by side
0.1093.0  2026-12-27  Ask tells you when no headline explains a fall
0.1092.0  2026-12-27  What Lyra knows starts with how much
0.1091.2  2026-12-27  Watchlist opens on your names
0.1091.1  2026-12-27  See how close the score's verdict is
0.1091.0  2026-12-27  Updates reads as one page
0.1090.0  2026-12-27  Updates shows the newest read it can find
0.1089.0  2026-12-27  Pages hold still on a phone when the last scan is old
0.1088.0  2026-12-27  Updates keeps a saved copy of the market read
0.1087.2  2026-12-27  See the practice trades behind How you trade
0.1087.1  2026-12-27  A logged trade keeps the source of its exchange rate
0.1087.0  2026-12-27  Topics, redrawn
0.1086.6  2026-12-27  Appearance says when your theme was not kept
0.1086.5  2026-12-27  The Telegram card stays put
0.1086.4  2026-12-27  Support's Ask row says when it is opening
0.1086.3  2026-12-27  Strategy rules shows what the score is made of
0.1086.2  2026-12-27  A stock's page leads with a dated price chart
0.1086.1  2026-12-27  Account says when your sign-in could not be checked
0.1086.0  2026-12-27  Settings shows the names Lyra scans, with their prices
0.1085.1  2026-12-27  Advanced says when the scan list could not be read
0.1085.0  2026-12-27  Sales with no purchase in the file are now saved
0.1084.0  2026-12-27  See what changed in the Radar's top eight
0.1083.9  2026-12-27  The same privacy words in two places
0.1083.8  2026-12-27  Your pretend trades are shown whole or not at all
0.1083.7  2026-12-27  A pretend trade keeps the reasons Lyra showed
0.1083.6  2026-12-27  Practice account and plan: say what isn't known
0.1083.5  2026-12-27  The pretend-trade sheet shows the exchange rate and what it does to the trade
0.1083.4  2026-12-27  Practice trading says where its prices are from
0.1083.3  2026-12-27  Practice shows the chart before it asks
0.1083.2  2026-12-27  Portfolio opens on what it is worth
0.1083.1  2026-12-27  Portfolio's one line for US and Australian shares
0.1083.0  2026-12-27  Each small chart on Portfolio names its first and last day
0.1082.0  2026-12-27  Home shows a holding that is past the limit you set
0.1081.1  2026-12-27  Practice trades have one name
0.1081.0  2026-12-27  Every lesson has a picture
0.1080.0  2026-12-27  News this week, against a company's usual week
0.1079.0  2026-12-27  Model Lab, simpler
0.1078.0  2026-12-27  Model Lab says where a run stopped
0.1077.0  2026-12-27  Market mood: how nervous or confident US shares look, on one arc
0.1076.0  2026-12-27  Test an idea: the whole loop on one page
0.1075.0  2026-12-27  Seven new lessons: orders and instruments
0.1074.0  2026-12-27  How markets behave: lessons 6 to 10
0.1073.0  2026-12-27  How markets behave: five new lessons
0.1072.0  2026-12-27  Your lessons, as pictures
0.1071.0  2026-12-27  Five more lessons: selling an option, futures, CFDs, franking and tax on a sale
0.1070.2  2026-12-27  Every lesson's Try it names what you will find
0.1070.1  2026-12-27  Your finished lessons stay ticked
0.1070.0  2026-12-27  The last eight picture lessons
0.1069.0  2026-12-27  Nine more picture lessons
0.1068.0  2026-12-27  Nine new lessons, each led by a picture
0.1067.0  2026-12-27  Your learning path, redrawn
0.1066.1  2026-12-27  Only real company logos on the welcome page
0.1066.0  2026-12-27  Bars you can read in dark
0.1065.2  2026-12-27  Suggestions says when a change was not kept
0.1065.1  2026-12-27  Well-known investors opens on its finding
0.1065.0  2026-12-27  How Lyra works is easier to take in at a glance
0.1064.0  2026-12-27  Ones to watch moves up Home
0.1063.2  2026-12-27  Your holdings says when they could not be read
0.1063.1  2026-12-27  How Lyra handles your data says who else can read it
0.1063.0  2026-12-27  Your goal in six pictures
0.1062.0  2026-12-27  See why you are ahead of or behind your goal
0.1061.0  2026-12-27  Your saved months stay in view after you clear a goal
0.1060.0  2026-12-27  A skipped month starts your path again, and you can give a different amount
0.1059.0  2026-12-27  Your goal card turns amber or red when your shares keep going backwards
0.1058.0  2026-12-27  Your monthly amount: asked once, and kept month by month
0.1057.0  2026-12-27  Setup asks about your goal
0.1056.0  2026-12-27  Your goal card ends on one idea to try
0.1055.3  2026-12-27  Forgot your PIN: a way back into your account
0.1055.2  2026-12-27  Sample notes and lessons state facts
0.1055.1  2026-12-27  Edit on the Watchlist brings the form into view and keeps it there
0.1055.0  2026-12-27  Did it pay? One pretend trade as its own page
0.1054.5  2026-12-27  Device lock no longer flashes Off
0.1054.4  2026-12-27  The Connections map opens on its finding
0.1054.3  2026-12-27  How Lyra checks its AI, in plain words
0.1054.2  2026-12-27  Home holds still as it opens
0.1054.1  2026-12-27  Ask says how each answer was made
0.1054.0  2026-12-27  Ask uses the same exchange rate as your total
0.1053.1  2026-12-27  Ask: log a sale you made
0.1053.0  2026-12-27  The Learn link sits under the confirm card
0.1052.0  2026-12-27  Ask points you to the lesson behind your question
0.1051.2  2026-12-27  Ask shows its reasons as rows, with sources
0.1051.1  2026-12-27  Choose more or fewer alerts
0.1051.0  2026-12-27  Company logos on the AI settings
0.1050.3  2026-12-27  Portfolio: clearer words when shares can't be added
0.1050.2  2026-12-27  Your activity says when it could not be read
0.1050.1  2026-12-27  Profile says when your account did not take a save
0.1050.0  2026-12-27  AI says On or Off, and means it
0.1049.0  2026-12-27  Your activity shows the days you opened Lyra
0.1048.0  2026-12-27  What's New opens on the newest update
0.1047.0  2026-12-27  Themes this week: a bigger block always holds more
0.1046.0  2026-12-27  Support shows you what to send, and copies the address
0.1045.1  2026-12-27  The strategy rules show the two score levels on one scale
0.1045.0  2026-12-27  See what kind of names Lyra scans
0.1044.0  2026-12-27  Your progress shows your lessons as a line
0.1043.1  2026-12-27  Your profile shows you as Lyra does
0.1043.0  2026-12-27  Practice opens on a real chart
0.1042.0  2026-12-27  Dividends coming, on Portfolio
0.1041.0  2026-12-27  Plan a trade: a loss is never drawn green
0.1040.1  2026-12-27  US and Australian shares in one line and one total
0.1040.0  2026-12-27  See whether a move is new or has lasted
0.1039.0  2026-12-27  See the whole scan's day as one shape
0.1038.0  2026-12-27  Live trading is off, and the page shows why
0.1037.0  2026-12-27  Guides opens on today's lesson
0.1036.0  2026-12-27  Small lines you can compare
0.1035.1  2026-12-27  Clearer short names on Home's Markets tiles
0.1035.0  2026-12-27  Home: Markets, a tile for each region
0.1034.1  2026-12-27  Home and the bottom bar read whole on a small phone, and Home's columns line up on a laptop
0.1034.0  2026-12-27  Edit on a holding opens that holding
0.1033.2  2026-12-27  A handful of results is said as its count
0.1033.1  2026-12-27  The glossary draws its first four words
0.1033.0  2026-12-27  Data and privacy at a glance
0.1032.0  2026-12-27  The position size calculator hands its figures to your trade plan
0.1031.0  2026-12-27  Appearance shows you what each choice looks like
0.1030.0  2026-12-27  Advanced is three settings, then help as four tiles
0.1029.1  2026-12-27  Adding shares keeps what you saved
0.1029.0  2026-12-27  Account shows your settings at a glance
0.1028.0  2026-12-25  Updates keeps showing the last read
0.1027.0  2026-12-25  Home opens on your portfolio against the S&P 500
0.1026.2  2026-12-25  Finish setting up stays put
0.1026.1  2026-12-25  A copied link opens at its section
0.1026.0  2026-12-25  Small holding charts say which day their figures are from
0.1025.0  2026-12-25  The score says what it has shown so far
0.1024.0  2026-12-25  Messages say a setup is a reading list
0.1023.3  2026-12-25  Home starts in two columns on a laptop
0.1023.2  2026-12-25  Home's top row keeps still on a small phone
0.1023.1  2026-12-25  Home's foot line says what is true
0.1023.0  2026-12-25  A move with no day is not printed
0.1022.0  2026-12-25  New signal results are read on the right trading day
0.1021.1  2026-12-25  A company's first results are sourced under its page
0.1021.0  2026-12-25  Markets, holdings and chart counts say what they mean
0.1020.0  2026-12-25  Holdings in two currencies are sized together
0.1019.0  2026-12-25  Where a company sits, on the stock page
0.1018.1  2026-12-25  Two stock page rows that could go missing
0.1018.0  2026-12-25  Everything older, on the stock page
0.1017.0  2026-12-25  The stock page shows a company's newest dividend
0.1016.0  2026-12-25  Big investors on the stock page
0.1015.0  2026-12-25  Investors, Calendar, the wire and Learn say where their figures are from
0.1014.0  2026-12-25  Practice, Charts, Compare and Track Record say whose prices they use
0.1013.2  2026-12-25  Results show on the first visit, and contracts keep every word
0.1013.1  2026-12-25  What moved your portfolio now says what the S&P 500 did that day
0.1013.0  2026-12-25  Portfolio: Needs a look
0.1012.0  2026-12-25  Portfolio shows how healthy each company is
0.1011.1  2026-12-25  Lyra can tell when a sale was saved twice
0.1011.0  2026-12-25  A pretend trade's result is always for the right day
0.1010.0  2026-12-25  Portfolio: what you bought and sold, on your line
0.1009.0  2026-12-25  Look around: a sample to explore, and one switch to your own holdings
0.1008.1  2026-12-25  A stop or target is not called wrong while you type it
0.1008.0  2026-12-25  Themes this week, on Home
0.1007.1  2026-12-25  Themes this week names its source
0.1007.0  2026-12-25  Ones to watch: contracts and company insiders
0.1006.0  2026-12-25  Home: Next for you
0.1005.0  2026-12-25  New this week, on Home
0.1004.0  2026-12-25  Biggest moves in what Lyra scans, as bars
0.1003.0  2026-12-25  Portfolio: a small chart for each holding
0.1002.1  2026-12-25  Lyra's health page says why its shared cache is down
0.1002.0  2026-12-25  The goal message never leaves a fall in sales unsaid
0.1001.2  2026-12-25  The road to your goal says whose figures it is drawn from
0.1001.1  2026-12-25  See how wide the road to your goal has spread before
0.1001.0  2026-12-25  The goal message can say how far a company has already run
0.1000.1  2026-12-25  Daily exchange rates from the European Central Bank
0.1000.0  2026-12-25  Ask opens on the question you tapped
0.999.0  2026-12-25  Ask about the card you are reading
0.998.0  2026-12-25  Every link and button checked each night
0.997.0  2026-12-25  Quantum computing, in ten parts you can open
0.996.0  2026-12-25  Cybersecurity, in ten parts you can open
0.995.0  2026-12-25  Did stronger flags pay?
0.994.0  2026-12-25  Candles on the stock page
0.993.0  2026-12-25  Every stock as a dot
0.992.0  2026-12-25  The stock page names the close its score counts to
0.991.0  2026-12-25  Home, Portfolio, Watchlist and Saved say where their figures are from
0.990.0  2026-12-25  See what a company keeps from each $1 of sales
0.989.1  2026-12-25  The same footnote is said once
0.989.0  2026-12-25  Is it the stock, or is everything rising?
0.988.1  2026-12-25  Signing in again straight after Sign out
0.988.0  2026-12-25  How they connect
0.987.0  2026-12-25  The market and your holdings as a map
0.986.1  2026-12-25  Set a goal and see the growth it needs
0.986.0  2026-12-25  Watchlist and Saved date each figure by its own day
0.985.0  2026-12-25  Set-up, Full read and Stored data give each date its true meaning
0.984.0  2026-12-25  Plan, Track Record, Practice and Models give each figure its own day
0.983.0  2026-12-25  The stock page gives a price its own day
0.982.0  2026-12-25  Awards, Small companies, Themes, Flows and Findings say what each date is
0.981.0  2026-12-25  How far you are below your peak
0.980.3  2026-12-25  The stock page can say who runs a company, and who is buying and selling
0.980.2  2026-12-25  The stock page can say what a company does
0.980.1  2026-12-25  What is new says what a contract bought, and shows results by itself
0.980.0  2026-12-25  The world today
0.979.0  2026-12-25  See what moved your day, step by step
0.978.0  2026-12-25  A shorter broker import that offers shares you have sold
0.977.1  2026-12-25  Setup says what is true when you look around with no account
0.977.0  2026-12-25  See and remove the sales your broker files saved
0.976.3  2026-12-25  Lyra checks if a pretend trade's stop or target was reached
0.976.2  2026-12-25  Plan a trade says to choose a company first
0.976.1  2026-12-25  Purchase date and trade check links open tidier pages
0.976.0  2026-12-25  Broker import saves what you have sold
0.975.1  2026-12-25  An insider sale with its price in a footnote is no longer missed
0.975.0  2026-12-25  The daily goal message is built, and switched off
0.974.0  2026-12-25  The market story dates each figure by its own day
0.973.0  2026-12-25  Dates on Portfolio, Home and Radar are the figures' own
0.972.0  2026-12-25  Three answers on a company's page
0.971.3  2026-12-25  What is wrong with a stop or target stays in view
0.971.2  2026-12-25  Groundwork for how far you are below your peak
0.971.1  2026-12-25  No "could not load" bar when you only left a page
0.971.0  2026-12-25  Scout stories sit under the right theme
0.970.3  2026-12-25  Lyra starts keeping count of how often each theme is in the news
0.970.2  2026-12-25  A stock's page says when you hold it, with or without an account
0.970.1  2026-12-25  What you type on a slow phone stays
0.970.0  2026-12-25  Try a plan with pretend money, in two taps
0.969.4  2026-12-25  Back in Themes returns to the company you had open
0.969.3  2026-12-25  Saves have a size limit
0.969.2  2026-12-25  One size limit for the remaining saves
0.969.1  2026-12-25  The Price level box reads in full on a small phone
0.969.0  2026-12-25  See how your pretend trades did
0.968.0  2026-12-25  Pretend trades stay out of AI
0.967.0  2026-12-25  Try any stock with pretend money, from its own page
0.966.7  2026-12-25  See how big a pretend trade is
0.966.6  2026-12-25  A company's name stays whole on small phones
0.966.5  2026-12-25  The practice price names its day
0.966.4  2026-12-25  Practice trades now pay to change money, as real ones do
0.966.3  2026-12-25  Trade log amounts and names read whole on a phone
0.966.2  2026-12-25  Holding names and alerts read right on a phone
0.966.1  2026-12-25  Small fixes on a phone, and model slides open full size
0.966.0  2026-12-25  Lists that read whole on a phone
0.965.1  2026-12-25  Sign out reaches your other open tabs
0.965.0  2026-12-25  News on the price line
0.964.0  2026-12-25  Pages no longer get stuck on the old screen
0.963.0  2026-12-25  When a stock you hold is bought or renamed
0.962.3  2026-12-25  Leaving a page early opens the page you chose
0.962.2  2026-12-25  A data source that stays shut is reported
0.962.1  2026-12-25  One closed data source no longer costs the day's read of the markets
0.962.0  2026-12-25  How a company makes money
0.961.1  2026-12-25  No blank half on Home when you take a card off
0.961.0  2026-12-25  Keep your goal on Home
0.960.8  2026-12-25  How the markets connect, worked out each weekday
0.960.7  2026-12-25  The laptop bar on smaller laptop windows
0.960.6  2026-12-25  The sign-out address opens a page
0.960.5  2026-12-25  Figures line up on the right
0.960.4  2026-12-25  Pretend trade results are due on the right day
0.960.3  2026-12-25  Plain words when something can't be saved
0.960.2  2026-12-25  Routine package updates
0.960.1  2026-12-25  Moving apart no longer depends on the day of the week
0.960.0  2026-12-25  Twice as many market charts behind the daily read of the markets
0.959.0  2026-12-25  The 5-day follow-up counts similar setups properly
0.958.0  2026-12-25  Economy figures while the ABS is switched off
0.957.4  2026-12-25  A long market holiday can no longer stop the morning's market charts from saving
0.957.3  2026-12-25  Visitor counts keep to the page and a fixed button name
0.957.1  2026-12-25  Log a share again after an undo
0.957.0  2026-12-25  Two slow pages open at once
0.956.0  2026-12-25  Signed out stays signed out
0.955.0  2026-12-25  Lyra says when it could not check your sign-in
0.954.4  2026-12-25  A price that could not be read says so
0.954.3  2026-12-25  A share Lyra couldn't look up is no longer taken as American
0.954.2  2026-12-25  One check tries every link and button
0.954.1  2026-12-25  Update Next.js to 15.5.31
0.954.0  2026-12-25  Say which day you bought
0.953.2  2026-12-25  Back works again after a jump within a page
0.953.1  2026-12-25  Contracts say what they were for
0.953.0  2026-12-25  Track Record opens without the wait
0.952.0  2026-12-25  Paste and Run command no longer do nothing
0.951.0  2026-12-25  A company's results join What is new
0.950.2  2026-12-25  Plan a trade shows a price for any name Lyra can look up
0.950.1  2026-12-25  Currency cost is counted only when a trade changes money
0.950.0  2026-12-25  No more -0.0%
0.949.1  2026-12-25  No buy day is said, not guessed
0.949.0  2026-12-25  The last month beside the price
0.948.0  2026-12-25  Home has no blank half on a laptop
0.947.2  2026-12-25  Getting ready to show what a company does, who runs it and where it sits
0.947.0  2026-12-25  Commodities has a price for every material
0.946.1  2026-12-25  Open a stock from its theme
0.946.0  2026-12-25  A stock's page, in a clearer order
0.945.0  2026-12-25  The Send feedback sheet reads from the left
0.944.5  2026-12-25  The first half of trying an idea with pretend money
0.944.3  2026-12-25  Your trading profile says when it couldn't read your practice account
0.944.2  2026-12-25  A pretend sale needs a real price
0.944.1  2026-12-25  New listings sort only by what Lyra holds
0.944.0  2026-12-25  Each account keeps its own settings on a shared browser
0.943.1  2026-12-25  Your trading profile counts every trade in one currency
0.943.0  2026-12-25  Track Record counts each stock once
0.942.0  2026-12-25  Telegram says when a price is not a close yet
0.941.0  2026-12-25  Moves read properly in the written market read
0.939.2  2026-12-25  Pretend trades stay within your practice cash
0.939.1  2026-12-25  Practice trading in your own currency
0.939.0  2026-12-25  Reward to risk counts the cost to buy and sell
0.938.0  2026-12-25  Ones to watch reads whole on a phone
0.937.0  2026-12-25  Every market price says when it is from
0.936.0  2026-12-25  Log a trade on a stock's page opens the form with that stock filled in
0.935.0  2026-12-25  Feedback never waits for ever
0.934.0  2026-12-25  Times read the same in Safari, and the looking-around note stays put
0.933.1  2026-12-25  Charts draws six commodities
0.933.0  2026-12-25  Sign out no longer waits for the sign-in service
0.932.0  2026-12-25  Figures say where they come from
0.931.0  2026-12-25  Track Record says less on its first screen
0.930.0  2026-12-25  Why a stock is one to watch, on its own page
0.929.4  2026-12-25  A share split history that can't be read is no longer taken as no splits
0.929.3  2026-12-25  Pretend trades add up in one currency
0.929.2  2026-12-25  A pretend trade is saved once, and in one go
0.929.1  2026-12-25  A typed practice order stays with the page that made it
0.928.1  2026-12-25  A loss at your stop now counts the full cost
0.928.0  2026-12-25  An old day shows its date
0.927.0  2026-12-25  Made-up win rates are gone from the preset strategies
0.925.0  2026-12-25  A goal's past range in today's money
0.924.0  2026-12-25  A corrected insider filing replaces the first one
0.923.0  2026-12-25  Feedback checks your tickers once
0.922.0  2026-12-25  Economy keeps its last figures, and the Calendar shows the ABS dates
0.920.4  2026-12-25  Getting ready to compare a stock with its sector
0.920.3  2026-12-25  Getting ready to show what each company is worth
0.920.2  2026-12-25  Ask keeps more true answers about your watchlist
0.920.1  2026-12-25  Ask is stricter about what is on your watchlist
0.920.0  2026-12-25  Track Record says when two score bands are too close to tell apart
0.919.0  2026-12-25  Facts on the Paper Bot now say where they come from
0.918.0  2026-12-25  The sums behind a goal's past range
0.917.0  2026-12-25  Lyra can choose the company for the daily goal message
0.916.0  2026-12-25  Three figures that were fixed in the code now say what Lyra knows
0.915.0  2026-12-25  Compare names says which day a move is from, and the market story tells reading a date from the date itself
0.914.0  2026-12-25  The daily goal message is written, and is not sent yet
0.913.0  2026-12-25  Past setups are counted one stock at a time
0.912.0  2026-12-25  Three figures now name the right source and day
0.909.0  2026-12-25  What is new on a stock's page
0.906.0  2026-12-25  Saved leaves a price out when it has none to show
0.904.2  2026-12-25  A pretend trade says so if it was not saved
0.904.1  2026-12-25  A practice account that can't be read says so
0.904.0  2026-12-25  Past results are always real, or Lyra says there are none
0.903.0  2026-12-25  Home says where its figures come from
0.902.1  2026-12-25  Groundwork for knowing when your shares go backwards
0.902.0  2026-12-25  Delete my account stays open while the delete runs
0.901.2  2026-12-25  Groundwork for setting a goal
0.901.1  2026-12-25  Groundwork for your own monthly amount
0.901.0  2026-12-25  Track Record can now count past flags by their score
0.900.0  2026-12-25  A sample portfolio is ready for Look around
0.899.3  2026-12-25  Each day's open, high, low, close and shares traded
0.899.2  2026-12-25  Getting ready for charts by sector
0.899.1  2026-12-25  Getting ready for a chart of every name at once
0.899.0  2026-12-25  Your position on a stock's page
0.898.1  2026-12-25  Stake: a workbook is never half read
0.898.0  2026-12-25  A link to the Paper Bot can open it on a company
0.897.2  2026-12-25  Briefings and filing summaries handle outside text more carefully
0.897.1  2026-12-25  Sharesies, Pearler and Sharesight files load, fees and all
0.897.0  2026-12-25  Home's alert count leaves out names you turned off
0.896.1  2026-12-25  CommSec: a reversed trade is left out, or shown to you
0.896.0  2026-12-25  Evening briefing headlines open their own story
0.895.0  2026-12-25  Ask knows whether you are signed in when it explains a page
0.894.0  2026-12-25  Alert switches say what is really sent
0.893.0  2026-12-25  Ones to watch: a small line of the last 30 days
0.892.1  2026-12-25  A purchase day Lyra doesn't know stays unknown
0.892.0  2026-12-25  Track Record opens on the score's verdict
0.891.0  2026-12-25  Topics: Show all sits in the list, and a topic ends on one quiet button
0.890.0  2026-12-25  Themes shows all eleven themes at once, so Cybersecurity is always on the list
0.889.0  2026-12-25  The AI system card lists only helpers that do work today
0.888.0  2026-12-25  The stock page ends on its source line: the setup read and the figures behind the score are on More about
0.887.0  2026-12-25  The rule for where a dated item sits on a stock's price line
0.886.3  2026-12-25  Clearer words when a trade meets a share split
0.886.2  2026-12-25  Groundwork: telling one sale from another in a broker file
0.886.1  2026-12-25  Portfolio: a place to keep what you have sold
0.886.0  2026-12-25  The whole search box takes your click
0.885.2  2026-12-25  The score's market test reports each four-week stretch
0.885.1  2026-12-25  The score cannot pass its market test on one falling stretch
0.885.0  2026-12-25  Saved: each row leads with the price and the day's move
0.884.1  2026-12-25  Logging a sale no longer changes the day you bought
0.884.0  2026-12-25  Strategy rules says when the last scan could not be read
0.883.0  2026-12-25  Two small corrections to the evening read and Messages
0.882.0  2026-12-25  Profile is laid out as drawn
0.881.0  2026-12-25  Practice money is called pretend money
0.880.0  2026-12-25  Practice: the three rows carry their tiles, and an unread trade log says so
0.879.0  2026-12-25  Plan a trade is a picture first, and checks the trade
0.878.0  2026-12-25  Home's tip of the day now says where it comes from
0.877.1  2026-12-25  Older trades logged after a share split count right
0.877.0  2026-12-25  Voice says what each choice sounds like
0.876.0  2026-12-25  Model Lab: a Back arrow in the head, and the drawn tiles on Theme and Universe
0.875.0  2026-12-25  Fuller midday and evening reads, in the shape of the morning one
0.874.0  2026-12-25  Messages tag a price level you set
0.873.0  2026-12-25  Setup after a look around asks only what it does not have
0.872.1  2026-12-25  On Look around a holding can be added without its cost
0.872.0  2026-12-25  One logo box across the kit, and Logo.dev as the source
0.871.0  2026-12-25  Your progress: one card for what you have learned and your week, and tracks drawn as on Learn
0.870.0  2026-12-25  What Lyra knows is laid out as drawn
0.869.0  2026-12-25  Kit rows carry more: a note under a value, a figure on a headline, a score on a row that opens
0.868.0  2026-12-25  More kit pieces: a settings row, buttons inside a card, a larger small chart
0.867.1  2026-12-25  New listings on a phone: each row leads with the move since listing
0.867.0  2026-12-25  Glossary: the foot line stands alone, as drawn
0.866.0  2026-12-25  Company figures says plainly when it did not load
0.865.0  2026-12-25  Commodities: prices for silver, copper, natural gas and platinum
0.864.0  2026-12-25  Insiders and expansion says who traded
0.863.1  2026-12-25  A public post waits until Lyra has checked it for your tickers
0.863.0  2026-12-25  Fair value covers US stocks only
0.862.0  2026-12-25  A spin-off is not read as a share split
0.861.1  2026-12-25  Five Discover pages say plainly when their data cannot be read
0.861.0  2026-12-25  Support links write to the support address
0.860.0  2026-12-25  The calendar's month is measured in a browser on every change
0.859.2  2026-12-25  Buying more after a share split counts your shares right
0.859.1  2026-12-25  Getting ready to show government contracts on the stock page
0.859.0  2026-12-25  Data and privacy is laid out as drawn
0.858.0  2026-12-24  Charts draws the market and commodity closes Lyra records
0.857.3  2026-12-24  Ask keeps an honest offer in its answer
0.857.2  2026-12-24  The score's market test counts each stock once
0.857.1  2026-12-24  Your trades: selling after a share split
0.857.0  2026-12-24  The sums behind a fair-value estimate for US stocks
0.856.0  2026-12-24  The Telegram reads now treat cybersecurity as one of their themes
0.855.1  2026-12-24  The backup drill covers every table again
0.855.0  2026-12-24  A new strong setup arrives as a short Telegram card
0.854.0  2026-12-24  A fuller morning read, with a marker on every section
0.853.0  2026-12-24  The calendar's month on a laptop now matches the rest of the page
0.852.0  2026-12-24  Account, Advanced: the page and its Device lock sheet match their drawing
0.851.0  2026-12-24  Themes: a back arrow on the list, and an opened theme's six readings as bars
0.850.1  2026-12-24  Stored data names an index, not its code
0.850.0  2026-12-24  Commodities: prices where Lyra has them, and a page for each material
0.849.0  2026-12-24  Your trades works for a visitor looking around
0.848.0  2026-12-24  Your activity: the bars, rows and empty state now match the drawing
0.847.0  2026-12-24  Live trading: Show all opens downward, and its chevron now says so
0.846.0  2026-12-24  Track Record says the score's verdict plainly, pass or fail
0.845.0  2026-12-24  How Lyra's AI works: the three pages open under the same bar as Support and the legal pages
0.844.0  2026-12-24  In the news, on a stock's page
0.843.0  2026-12-24  Your return since you bought can be drawn over time, against the same money in the index
0.842.0  2026-12-24  Today's scan leads each row with the price and the day's move
0.841.0  2026-12-24  Portfolio opens on a picture: your holdings against the S&P 500
0.840.0  2026-12-24  Portfolio: what it is worth, the day's move and a year of dividends, side by side
0.839.2  2026-12-24  A phone now says when the scan behind the page is old
0.839.1  2026-12-24  The offline notice says since when
0.839.0  2026-12-24  Privacy, Terms and Disclaimer: Back returns to the page you came from
0.838.2  2026-12-24  What Lyra knows: short links are thumb-sized
0.838.1  2026-12-24  Well-known investors: chips, and a plainer last line
0.838.0  2026-12-24  Compare names: price and move first, and an honest failed state
0.837.2  2026-12-24  CommSec: more of its files load
0.837.1  2026-12-24  Ask never says an order was placed
0.837.0  2026-12-24  Appearance: the foot line stands alone, as drawn
0.836.0  2026-12-24  Strategy rules: the page keeps to one centred column on a laptop
0.835.3  2026-12-24  Looking around no longer says your trade log could not be read
0.835.2  2026-12-24  Portfolio: groundwork for a return that counts what you sold
0.835.1  2026-12-24  Portfolio: groundwork for one return in Australian dollars
0.835.0  2026-12-24  Look around remembers Sample or Mine
0.834.0  2026-12-24  The weekly report on Telegram is short, and it replaces Friday's digest
0.833.0  2026-12-24  Monthly, quarterly and yearly reviews on Telegram are short and lead with your return
0.832.0  2026-12-24  Practice-order messages on Telegram are short and plain
0.831.0  2026-12-24  The daily digest on Telegram is short and names what is turning up
0.830.0  2026-12-24  How a stock is doing, against its index
0.829.0  2026-12-24  A watch rule on this device takes only plain numbers
0.828.1  2026-12-24  Portfolio: groundwork for counting shares you have sold
0.828.0  2026-12-24  Small companies: the theme chips stay on one row
0.827.2  2026-12-24  A part of a company's sales is never shown as the total, however long ago the total stopped
0.827.1  2026-12-24  Company figures say not known in three more cases
0.827.0  2026-12-24  The three daily reads wait longer for Telegram to answer.
0.826.0  2026-12-24  A price is only shown for the stock you asked about
0.825.0  2026-12-24  Price cross-check: the public log never gives a second source's price away
0.824.1  2026-12-24  moomoo and Webull order files load
0.824.0  2026-12-24  Losing your connection no longer costs you the page
0.823.1  2026-12-24  Groundwork for Next for you
0.823.0  2026-12-24  Lyra no longer says a message was not delivered when it does not know.
0.822.0  2026-12-24  Charts: a quieter time switch, and a mark where you bought
0.821.0  2026-12-24  Company health for every US stock you add
0.820.0  2026-12-24  Lyra can read five years of a US company's accounts
0.819.0  2026-12-24  Australian Economy: a chart names where its figures are published
0.818.0  2026-12-24  Government contracts: a back arrow, an opened contract on its own page, and a plainer could-not-load
0.817.1  2026-12-24  CMC Invest files: a sale is taken off what you hold, whatever else is in the file
0.817.0  2026-12-24  A clock fix in the scoring of names readers add.
0.816.0  2026-12-24  One person's failed read no longer holds up everyone else's
0.815.0  2026-12-24  Home's Ones to watch passes the type check again
0.814.1  2026-12-24  A trade your broker file lists twice is counted once
0.814.0  2026-12-24  Look around can edit the holdings you added
0.813.2  2026-12-24  The score's past calls can no longer be changed quietly
0.813.1  2026-12-24  What you kept on Look around comes along when you create an account
0.813.0  2026-12-24  The circle's welcome on Telegram is shorter and asks what you follow first
0.812.0  2026-12-24  Home: Ones to watch, with the reasons why
0.811.0  2026-12-24  The note about a name you hold is the short one from the mock
0.810.0  2026-12-24  Six more Telegram alerts read as the approved short message
0.809.1  2026-12-24  Lyra now keeps each company's last eight quarters
0.809.0  2026-12-24  A day's move is never shown as 0.0% when it was not read
0.808.0  2026-12-24  The Ask price alert card matches its drawing
0.807.1  2026-12-24  Look around keeps to the size limit you chose
0.807.0  2026-12-24  One way to work out your holdings over a week, a month or a year
0.806.0  2026-12-24  Connecting Telegram no longer says connected when the switch could not be saved
0.805.0  2026-12-24  Three Telegram alerts now read as the approved short message
0.804.0  2026-12-24  Portfolio shows the day's move of shares outside the scan
0.803.1  2026-12-24  Bringing the database back is now practised
0.803.0  2026-12-24  One size limit everywhere, and it is yours
0.802.4  2026-12-24  A scheduled read cannot be sent to you twice
0.802.3  2026-12-24  Your Stop now covers the friends read too
0.802.2  2026-12-24  A hand-started measure of free company facts
0.802.1  2026-12-24  Watch alerts: told once, and only for a real crossing
0.802.0  2026-12-24  The alerts sheet and list match their drawing
0.801.1  2026-12-24  Ask Lyra says when a company's accounts were not read
0.801.0  2026-12-24  Look around shows and prices the holdings you add
0.800.1  2026-12-24  Each price check asks Yahoo once, not twice
0.800.0  2026-12-24  Economy says only what it knows
0.799.0  2026-12-24  Ask and sample pages: three new building blocks
0.798.0  2026-12-24  Ask about this, and next steps: two new building blocks
0.797.1  2026-12-24  A busy stock no longer hides a quiet one in the reasons read
0.797.0  2026-12-24  Charts: a long note on a mark wraps, and two dates on one day both show
0.796.0  2026-12-24  One main button on the Telegram page when signed in, on Start and Alerts
0.795.0  2026-12-24  Government contracts is the page's own title
0.794.1  2026-12-24  Fixes reach Lyra sooner
0.794.0  2026-12-24  Your book counts its latest move in one currency
0.793.1  2026-12-24  A hand-started rehearsal for covering about 700 stocks
0.793.0  2026-12-24  Two release notes now say what each site really does
0.792.0  2026-12-24  Telegram sample pictures redrawn
0.791.0  2026-12-24  Telegram reads: a held name's move always says its day
0.790.1  2026-12-24  An order planted in a headline no longer reaches Ask Lyra's model
0.790.0  2026-12-24  Your book says a move was not read, not that there was none
0.789.0  2026-12-24  Your book's move names its day only when every holding shares it
0.788.2  2026-12-24  Signed-in screens are pictured on every change
0.788.1  2026-12-24  Public feedback leaves your details out
0.788.0  2026-12-24  A message Telegram refused offers Reconnect Telegram
0.787.0  2026-12-24  Home keeps recognising Lyra's old order
0.786.0  2026-12-24  A watch rule is saved only with plain numbers
0.785.0  2026-12-24  How it works: the one-name warning is about buying
0.784.0  2026-12-24  The line naming what your return left out reads true in three more cases
0.783.2  2026-12-24  Updates: a missed morning read is retried in the early afternoon
0.783.1  2026-12-24  Price cross-check: counts first, then the operator is told when two sources disagree
0.783.0  2026-12-24  The scan check on Stored data states its count once
0.782.0  2026-12-24  A day's move is no longer stretched over a session the price source left out
0.781.0  2026-12-24  Today's scan keeps your filters and sort when you come back
0.780.0  2026-12-24  Chart groundwork: truer gaps and days
0.779.0  2026-12-24  Groundwork for reasons on Ones to watch
0.778.0  2026-12-24  Groundwork for Portfolio's new pictures
0.777.0  2026-12-24  Economy figures name the period they are compared with when one is missing
0.776.2  2026-12-24  Ask Lyra's test question about a planted headline uses a line the screen does not catch
0.776.1  2026-12-24  Ask Lyra can say a government award in millions
0.776.0  2026-12-24  CMC Invest, Superhero, SelfWealth and Bell Direct files load right
0.775.0  2026-12-24  A broker file that contradicts itself is not guessed at
0.774.0  2026-12-24  Home's setups card no longer says strong
0.773.0  2026-12-24  Help in the Telegram chat is the short one from the mock
0.772.0  2026-12-24  The chat's cannot-answer reply is the short one from the mock
0.771.2  2026-12-24  Ask Lyra no longer answers a request to note a trade with a refusal
0.771.1  2026-12-24  Broker files are checked every night
0.771.0  2026-12-24  An ASX day's move now needs two sessions in a row
0.770.0  2026-12-24  A ticker Lyra cannot find says so
0.769.0  2026-12-24  The figures behind Portfolio's coming charts
0.768.1  2026-12-24  Delivery recovery: a setup fault that silences the read is noticed
0.768.0  2026-12-24  Notifications matches its drawing
0.767.0  2026-12-24  Company moves need half the list, and a late first Solo read is checked again
0.766.3  2026-12-24  One read of sourced reasons for a list of stocks
0.766.2  2026-12-24  Lyra now keeps the period and acceptance time of each company report
0.766.1  2026-12-24  A filing is only shown for the company it belongs to
0.766.0  2026-12-24  Your book shows the move of scanned shares again
0.765.3  2026-12-24  Delivery recovery: one rule for when a read is owed
0.765.2  2026-12-24  Delivery recovery: a read that never started is noticed within the hour
0.765.1  2026-12-24  Your book shows its move even when you hold names outside the scan
0.765.0  2026-12-24  Messages matches its drawing
0.764.2  2026-12-24  Ask on Solo answers from a company's accounts and insider trades
0.764.1  2026-12-24  Qwen now comes before GPT-OSS 120B where Lyra picks the order
0.764.0  2026-12-24  Small fixes to the file box and the tick row
0.763.1  2026-12-24  Two of Ask Lyra's sources now say where they came from
0.763.0  2026-12-24  Region markets data for Home
0.762.0  2026-12-24  Home's new order reaches everyone who did not choose their own
0.761.1  2026-12-24  Delivery recovery: a read that may have arrived is not sent twice
0.761.0  2026-12-24  Groundwork for Home's new pictures
0.760.0  2026-12-24  Groundwork for the new charts
0.759.0  2026-12-24  The calendar and an opened event match their render
0.758.0  2026-12-24  An opened name on Today's scan says its past results in the render's words
0.757.0  2026-12-24  Themes writes a theme's stage in plain words
0.756.0  2026-12-24  Australian Economy reads closer to its drawing
0.755.0  2026-12-24  How to import from a broker and check a trade
0.754.0  2026-12-24  Legal pages carry the same top bar as Support
0.753.0  2026-12-24  Updates never calls two days' move one day's
0.752.1  2026-12-24  A read that fails to send is kept on the record
0.752.0  2026-12-24  Your return against the index names what it left out
0.751.2  2026-12-24  Delivery recovery: four checks before it can be switched on
0.751.1  2026-12-24  Ask's test questions now match what the app sends
0.751.0  2026-12-24  Look around keeps a holding you add or import on this device
0.750.0  2026-12-24  Stored data says whether the US scan is complete
0.749.1  2026-12-24  Delivery recovery is built and switched off
0.749.0  2026-12-24  Message times always shows on a connected Telegram card
0.748.3  2026-12-24  The company health card says what its one test found
0.748.2  2026-12-24  Two lines no longer treat the score as a go-ahead to buy
0.748.1  2026-12-24  Track Record says the score's verdict plainly
0.748.0  2026-12-24  Connecting Telegram now answers with a short message and a button
0.747.0  2026-12-24  Company figures explain their limits
0.746.0  2026-12-24  Setups on Home lead with the price
0.745.0  2026-12-24  A strong setup alert no longer says "buy review"
0.744.0  2026-12-24  One price move sends one alert
0.743.1  2026-12-24  Ask no longer says a name was added before you confirm
0.743.0  2026-12-24  Groundwork for importing and undoing
0.742.0  2026-12-24  Home opens on your own money
0.741.0  2026-12-24  CommSec files load right, whichever one you download
0.740.0  2026-12-24  A holding offers its ticker page only when Lyra scans the name
0.739.0  2026-12-24  Adding a name on Solo never hangs
0.738.0  2026-12-24  More ways to ask for a price alert
0.737.1  2026-12-24  Ask knows Google, Facebook, TSMC and a lower-case meta
0.737.0  2026-12-24  Feedback posts can be found by the word feedback
0.736.5  2026-12-24  A second price source, counting first
0.736.4  2026-12-23  One share, counted once
0.736.3  2026-12-23  Imports count share splits
0.736.2  2026-12-23  Reports count share splits
0.736.1  2026-12-23  One holding, however often you bought it
0.736.0  2026-12-23  Import holdings from a PDF
0.735.0  2026-12-23  Import a file Lyra does not know, and fix a row before saving
0.734.0  2026-12-23  Insiders buying their own shares
0.733.0  2026-12-23  Does the score beat the market?
0.732.0  2026-12-23  Check a trade before you make it
0.731.0  2026-12-23  Are you beating an index fund?
0.730.0  2026-12-23  Price alerts in plain words
0.729.0  2026-12-23  Ask Lyra knows the company, not just the chart
0.728.0  2026-12-23  Is the company sound?
0.727.0  2026-12-23  What moved your portfolio, at the top of the morning guide
0.726.2  2026-12-23  A slow source no longer costs a night of Emerging Winners
0.726.1  2026-12-23  Where to find your broker file
0.726.0  2026-12-23  Interactive Brokers holdings keep their purchase dates
0.725.0  2026-12-23  Replacing a holding shows both amounts first
0.724.0  2026-12-23  Import several broker files together
0.723.0  2026-12-23  Stake's Excel report loads
0.722.2  2026-12-23  Broker files read the right share
0.722.1  2026-12-23  Ask tells AI topics apart from C3.ai
0.722.0  2026-12-21  Links follow the repository's new name
0.721.0  2026-12-21  Ask Lyra puts a score in context
0.720.0  2026-12-21  A move names the day it is from
0.719.0  2026-12-21  Groundwork for the RSI topic
0.718.0  2026-12-21  Gov Awards: shorter words, and an opened award reads in sentence case
0.717.1  2026-12-21  Ask Lyra's answers are easier to read
0.717.0  2026-12-21  Ask can send your feedback
0.716.1  2026-12-21  Back closes a holding and its plan together
0.716.0  2026-12-21  Buttons to a ticker page wait for your tap
0.715.1  2026-12-21  No currency warning on an empty Home
0.715.0  2026-12-21  Home opens the setup steps for someone with nothing added
0.714.1  2026-12-21  Ask Lyra's answers are tested on one set of questions
0.714.0  2026-12-21  Track Record: every signal row shows the company, not the ticker alone
0.713.0  2026-12-21  Practice account: told before a paper fill that will not be saved
0.712.0  2026-12-21  How you trade: clearer when there is no profile to show
0.711.0  2026-12-21  Telegram reads: company moves, government contracts and theme places
0.710.0  2026-12-21  The short reads, ready for friends and connected accounts
0.709.0  2026-12-21  Telegram reads: every move says its day
0.708.0  2026-12-21  The stock page ends where its drawing ends
0.707.0  2026-12-21  An opened small company offers its ticker page only when Lyra scans the name
0.706.0  2026-12-21  Watchlist and Practice account: three small fixes
0.705.0  2026-12-21  Updates leads each briefing row with its news
0.704.2  2026-12-21  Ask Lyra keeps the answers it got right
0.704.1  2026-12-21  Ask Lyra knows the score of the name you ask about
0.704.0  2026-12-21  Ask Lyra says each name once and shows its month
0.703.0  2026-12-21  Feedback side by side on a laptop
0.702.0  2026-12-21  Remove a post from Your feedback
0.701.0  2026-12-21  Ask for a change in one screen, and follow it
0.700.0  2026-12-21  One unclear holding no longer blanks your book's change
0.699.0  2026-12-21  Home cards say one thing each
0.698.0  2026-12-21  Sign-in pages without the dead end
0.697.0  2026-12-21  Lyra remembers which feedback is yours
0.696.1  2026-12-21  A daily summary of the feedback readers raise
0.696.0  2026-12-21  A listing offers its ticker page only when Lyra covers the name
0.695.1  2026-12-21  Solo Updates figures catch up with final volume
0.695.0  2026-12-21  A new landing page that shows how Lyra works
0.694.0  2026-12-21  A second action on a row in the visual library
0.693.0  2026-12-21  Room for two columns in a sheet
0.692.1  2026-12-21  Small companies show only backing that has been checked
0.692.0  2026-12-21  Saved never calls an old price Now
0.691.0  2026-12-21  Pieces for the new feedback screens
0.690.2  2026-12-21  Ask Lyra adds a name to your watchlist straight away
0.690.1  2026-12-21  A tap on a finding or a name on the Connections map always opens it
0.690.0  2026-12-21  See exactly what your feedback posts, and get its link
0.689.1  2026-12-21  A daily limit on public feedback posts
0.689.0  2026-12-21  A name on Today's scan opens on its own page
0.688.0  2026-12-21  An opened SPAC unit says what it is
0.687.0  2026-12-21  Prices say when and where they are from in more places
0.686.2  2026-12-21  Follow a stock from the scan to its chart
0.686.1  2026-12-21  Groundwork: trimming old signal notes
0.686.0  2026-12-21  Ask Lyra and the Several signals chip count real backing only
0.685.0  2026-12-21  Watchlist: Solo says what is true, and an empty list steps aside while you add
0.684.0  2026-12-21  Shorter Telegram reads that start with the world pulse
0.683.0  2026-12-21  Full read: the rest of each Telegram read, on one page
0.682.0  2026-12-21  Add holding: the ticker box shows the company
0.681.1  2026-12-21  Government contract list given time to finish
0.681.0  2026-12-21  A new listing opens on its own page
0.680.0  2026-12-21  A looked-up price is always fresh, and says when it is from
0.679.0  2026-12-21  A saved plan shows on its holding at once
0.678.0  2026-12-21  A shared look for figures side by side
0.677.0  2026-12-21  Add to Watchlist keeps your place for a keyboard or a screen reader
0.676.0  2026-12-21  Latest news: an opened date says if you hold the name
0.675.0  2026-12-21  Models: driver bars show their true size
0.674.0  2026-12-21  The connections map, drawn for your phone
0.673.0  2026-12-21  Practice account: a simpler page before your first paper trade
0.672.1  2026-12-21  Updates figures catch up with final volume
0.672.0  2026-12-21  Charts: the Markets tab says which close its scores are from
0.671.0  2026-12-21  Each economy figure opens on its own
0.670.0  2026-12-21  Charts, laid out as designed
0.669.0  2026-12-21  A money figure you clear stays cleared
0.668.0  2026-12-21  Themes: a shorter news list
0.667.0  2026-12-21  How past signals did: see every signal and what happened
0.666.0  2026-12-21  Position size says when it is more than the account can hold
0.665.0  2026-12-21  An opened small company reads its score in words
0.664.1  2026-12-21  Every news source now gets a turn
0.664.0  2026-12-21  An arrow on companies that open
0.663.0  2026-12-21  Filing summaries say in plain words what wrote them
0.662.1  2026-12-21  Groundwork: week-on-week theme ranks
0.662.0  2026-12-21  Trade log: tidier rows, and more room for your reason
0.661.0  2026-12-21  Topics: a plain line first
0.660.0  2026-12-21  Live trading's gates line and grey tags, on the shared pieces
0.659.0  2026-12-21  A Learn track opens the way it was drawn
0.658.0  2026-12-21  Commodities: each material has its own page to open
0.657.0  2026-12-21  Saved: add a name to your Watchlist in one tap
0.656.0  2026-12-21  Groundwork for long readings in a score
0.655.2  2026-12-21  Ask answers sooner again
0.655.1  2026-12-21  Large US companies are looked up first
0.655.0  2026-12-21  Updates says when the evening briefing could not be read
0.654.0  2026-12-21  Each rising name opens on its own page
0.653.0  2026-12-21  Rising names gets to the list sooner
0.652.0  2026-12-21  The AI Briefing, laid out as designed
0.651.1  2026-12-21  Ask about Canada, Brazil, Mexico or New Zealand
0.651.0  2026-12-21  The calendar opens on everything, in plain rows
0.650.0  2026-12-21  Insiders and expansion, laid out as designed
0.649.0  2026-12-21  Latest news reads as plain sentences, a card for each day
0.648.0  2026-12-21  Account pages: one Scan list count, and pages that line up
0.647.0  2026-12-21  Customise Home reads as a short list of names
0.646.0  2026-12-21  A holding opens as its own page on your phone
0.645.1  2026-12-21  The Track Record keeps reading as the record grows
0.645.0  2026-12-21  Well-known investors reads like its design
0.644.0  2026-12-21  Stored data: rows name the company, and shorter words
0.643.1  2026-12-21  This week's new US government contracts are kept
0.643.0  2026-12-21  Telegram reads arrive whole
0.642.1  2026-12-21  Emerging Winner now explains its scores the right way round
0.642.0  2026-12-21  A tap on Open no longer removes a name
0.641.0  2026-12-21  Groundwork for an opened holding
0.640.0  2026-12-21  Moving tapes you can read
0.639.0  2026-12-21  Test a rule says where Back goes
0.638.0  2026-12-21  Five settings and planning pages now say what is true
0.637.0  2026-12-21  Calculators put the answer first
0.636.1  2026-12-21  Canada, Brazil, Mexico and New Zealand markets are now read
0.636.0  2026-12-21  Your money figures stay in the currency you see
0.635.0  2026-12-21  Portfolio, as its design draws it
0.634.0  2026-12-21  Watchlist, as its design draws it
0.633.0  2026-12-21  What-if tests open in your own currency
0.632.0  2026-12-21  Your holdings writes the date in words
0.631.0  2026-12-21  Company figures: filing links that open, and clearer rows
0.630.0  2026-12-21  Compare names starts from your own holdings
0.629.0  2026-12-21  One page width on a computer, a quiet looking-around button, and Explore lit only on its own pages
0.628.0  2026-12-21  The Telegram card on Home says when each summary comes
0.627.1  2026-12-21  Headlines now refresh every day
0.627.0  2026-12-21  Groundwork for opening a name in Discover and a holding
0.626.0  2026-12-21  Smart Money reads like its design
0.625.0  2026-12-21  Delete your data on Support goes where you can use it
0.624.0  2026-12-21  What-if tests leads with what the trade makes and loses
0.623.0  2026-12-21  Company figures: a shorter list you can rank, with each company's detail one tap away
0.622.0  2026-12-21  Test a rule matches its drawing
0.621.0  2026-12-21  News stories open inside Lyra, and More about matches its design
0.620.0  2026-12-21  Updates keeps the last good read when a new one does not load
0.619.0  2026-12-21  Home has one coloured button
0.618.0  2026-12-21  Groundwork for an open track in Learn: its bar and its topics
0.617.0  2026-12-21  Groundwork for rows that run something, such as asking Lyra
0.616.1  2026-12-21  Lyra now keeps the price each signal is measured from
0.616.0  2026-12-21  Scan list: says so when the list did not load, with Try again
0.615.0  2026-12-21  Guides, as its design draws it
0.614.0  2026-12-21  Shorter tapes on Home
0.613.0  2026-12-21  Scan list: Sort is one button, names are no longer cut off, and Solo says what it scores in two short lines
0.612.1  2026-12-21  One way to count a supply chain's links
0.612.0  2026-12-21  Crypto Fear and Greed joins World markets on Updates
0.611.0  2026-12-21  How past signals did matches its drawing
0.610.0  2026-12-21  AI page: on a device without an account, your own key stays folded until you open it
0.609.1  2026-12-21  Solo's Updates says why its figures are a day behind
0.609.0  2026-12-21  Groundwork for the ticker's More about page and the trading pages
0.608.0  2026-12-21  A stock's page, closer to its design
0.607.0  2026-12-21  What Lyra knows is one short list, with the edit links on it and the detail one tap away
0.606.1  2026-12-21  The coaching follow-up counts a win the same way as the track record
0.606.0  2026-12-21  A second setup keeps the money figures you did not change
0.605.0  2026-12-21  Company filings, laid out as one clear list
0.604.0  2026-12-21  Pages named as they title themselves, and a calmer Ask
0.603.0  2026-12-21  Account list: Notifications has one name everywhere, and AI names your provider only if you added your own key
0.602.0  2026-12-21  Plan a trade looks as drawn, and sizes against your whole account
0.601.2  2026-12-21  Updates no longer says a newer US session may have closed after a market holiday
0.601.1  2026-12-21  A company's row says what it does in its own words
0.601.0  2026-12-21  An opened finding reads like its design
0.600.1  2026-12-21  Money a company raised reads as raised, and each government loan is listed once
0.600.0  2026-12-21  High score, flat momentum says one line everywhere
0.599.0  2026-12-21  How Lyra's AI works, in plain words
0.598.1  2026-12-21  News that matters matches its design
0.598.0  2026-12-21  Updates matches its design
0.597.0  2026-12-21  Live trading's checks say what they found
0.596.0  2026-12-21  Your money, as its design draws it
0.595.0  2026-12-21  Groundwork for Learn's journey picture
0.594.0  2026-12-21  Every company at a supply chain link
0.593.0  2026-12-21  Who supplies whom, drawn as one chain you can open link by link
0.592.1  2026-12-21  A price after a market holiday is no longer called stale
0.592.0  2026-12-21  Plan a trade: the price day, the invested warning and reward to risk agree with the page
0.591.0  2026-12-21  Groundwork for Support and Plan a trade
0.590.0  2026-12-21  Support, as its design draws it
0.589.0  2026-12-21  Today's scan follows its design more closely
0.588.1  2026-12-21  Corrections on four screens
0.588.0  2026-12-21  Scan list: a clearer page, and Advanced shows how many names it holds
0.587.0  2026-12-21  The AI page says less: a short switch line, and the details one tap away
0.586.0  2026-12-21  Small companies rows say what each company does
0.585.0  2026-12-21  Setup's first questions, as their design draws them
0.584.1  2026-12-21  The new listings table fits the one page width on a computer
0.584.0  2026-12-21  How you pick a name, as its design draws it
0.583.0  2026-12-21  Model Lab, as its design draws it
0.582.0  2026-12-21  Message times only says summaries still arrive when you have an account and are signed in
0.581.0  2026-12-21  Profile is shorter and clearer, and Messages, Strategy rules and Usage lose a few extra words
0.580.0  2026-12-21  Legal pages match their design
0.579.0  2026-12-21  The Account list ends with "Research only, not financial advice" and a link to How Lyra works
0.578.0  2026-12-21  Five Discover faults from the 20 Dec walk
0.577.0  2026-12-21  An opened theme, as the design draws it
0.576.0  2026-12-21  Groundwork for Learn on small phones
0.575.1  2026-12-21  The economy page now has Jobs growth and House prices
0.575.0  2026-12-21  What Lyra found follows its design more closely
0.574.0  2026-12-21  A figure's meaning under it, and a muted tag
0.573.0  2026-12-21  Small and body text at their drawn sizes
0.572.0  2026-12-21  Notifications offers Telegram as a card before you sign in
0.571.0  2026-12-21  New listings follows its design more closely on a phone
0.570.0  2026-12-21  AI, What Lyra knows and Advanced use the words of their renders
0.569.0  2026-12-21  Ask's Sign in is easier to tap, and the offline words match the design
0.568.0  2026-12-21  Empty pages drawn at their designed sizes
0.567.0  2026-12-21  World Radar follows its design more closely
0.566.0  2026-12-21  A new Account page cannot ship without a way back
0.565.1  2026-12-21  Solo's Updates reads the same session as its other screens
0.565.0  2026-12-21  Australia's economy matches its design
0.564.0  2026-12-21  Learn home pieces and a plain bar for pages outside the app
0.563.0  2026-12-21  More about a stock, with what each part holds at a glance
0.562.0  2026-12-21  Account pages: the way back is an arrow on the title row
0.561.0  2026-12-21  Two wording faults: Solo's Telegram page and the Daily brief reminder
0.560.0  2026-12-21  The footer's Disclaimer and Support links clear the tab bar on a phone
0.559.0  2026-12-21  AI Ops, for anyone but the owner, as its design draws it
0.558.0  2026-12-21  What's New matches its design
0.557.0  2026-12-21  Groundwork for the connected Telegram card on Home
0.556.0  2026-12-21  The Live trading page matches its design, and trading stays off
0.555.0  2026-12-21  One read of each stock, whichever prices it came from
0.554.1  2026-12-21  A daily read of the market charts, checked line by line
0.554.0  2026-12-20  Sign in and Create account match their design
0.553.0  2026-12-20  Support says what an account adds
0.552.0  2026-12-20  README: the three daily reads send in the pictured shape, bar one check
0.551.0  2026-12-20  Fuller morning, midday and evening reads on Telegram
0.550.0  2026-12-20  README: the sample Telegram alerts use made-up companies
0.549.1  2026-12-20  Daily market indicator facts, compiled each weekday
0.549.0  2026-12-20  The Telegram offer, as drawn
0.548.0  2026-12-20  Learn: How markets fit together
0.547.1  2026-12-20  Retention rules for signal history and raw news
0.547.0  2026-12-20  A Home card you switched on says so when it cannot load
0.546.0  2026-12-20  README: the three daily Telegram reads, side by side
0.545.0  2026-12-18  Each theme page lists where to research it
0.544.4  2026-12-18  Ask Lyra never shows its follow-up list as an answer
0.544.3  2026-12-18  Audited retention for score history and news tags, on their own switch
0.544.2  2026-12-18  Chart Pack: say where Lyra's line is not the one the RBA's chart title names
0.544.1  2026-12-18  Learn: one name per lesson, and a way to clear progress
0.544.0  2026-12-18  Needs you no longer repeats the split sentence
0.543.2  2026-12-18  An opened filing says plainly when it has no summary
0.543.1  2026-12-18  Groundwork for market indicator facts
0.543.0  2026-12-18  RBA and Fed dates name their source
0.542.1  2026-12-18  Your week, as dots
0.542.0  2026-12-18  Practice in Learn
0.541.1  2026-12-18  A truer line on exits
0.541.0  2026-12-18  Your progress in Learn
0.540.0  2026-12-18  Lessons: the first track
0.539.0  2026-12-18  Account has a list of the changes Lyra made for you
0.538.0  2026-12-18  Countdowns count calendar days, and US dates last through New York's day
0.537.0  2026-12-18  Economy: the RBA Chart Pack as its own page, drawn by Lyra
0.536.1  2026-12-18  Economy: the next decision date shows on the cash rate tile only, and the dollar shows four places
0.536.0  2026-12-18  Needs you waits for your holdings before it answers
0.535.0  2026-12-18  Scores: the Watch band reads "60 to under 75"
0.534.0  2026-12-18  Kit: the week of dots for Learn's progress page
0.533.1  2026-12-18  The glossary has its own page
0.533.0  2026-12-18  Every topic has its own page
0.532.2  2026-12-18  Economy: the next ABS release date on inflation, jobs, wages and growth tiles
0.532.1  2026-12-18  Checked summaries of new SEC filings, stored for the opened filing
0.532.0  2026-12-18  Economy: seven new tiles - the dollar, bond yields, trade and credit
0.531.0  2026-12-18  Home: each score band opens its names on the radar, and Setups says why it is empty
0.530.1  2026-12-18  Economy: the next RBA decision date on the cash rate
0.530.0  2026-12-18  Home: your names and holdings show three at a time, strongest name first
0.529.1  2026-12-18  Open a filing to read its checked AI summary
0.529.0  2026-12-18  What's new: the scout's story links are a full-size tap
0.528.0  2026-12-18  The Telegram page greets a signed-in reader as one
0.527.0  2026-12-18  Charts: the link to the Economy page is a full-size tap
0.526.0  2026-12-18  The 5-day follow-up says research, not advice once
0.525.1  2026-12-18  Shopify is listed on Nasdaq
0.525.0  2026-12-18  The Telegram page shows your own connection
0.524.0  2026-12-18  Stock pages are shorter, with the rest on More about
0.523.0  2026-12-18  Solo has the real calendar
0.522.0  2026-12-18  AI Ops on the kit
0.521.0  2026-12-18  Needs you is on Home, and Today now opens Home
0.520.0  2026-12-18  The top bar fits a tablet screen again when you are signed in
0.519.0  2026-12-18  Clearer daily digest and level alerts
0.518.0  2026-12-18  Easier taps on the last short links: Smart Money, calculators, findings, Emerging Winners, settings and ticker pages
0.517.1  2026-12-18  The nightly check watches the scheduled briefings, not the guide they replaced
0.517.0  2026-12-18  Coming up in Solo says Solo has no calendar yet; Ask says when the calendar was read
0.516.0  2026-12-18  Prime setups on Home in the new look
0.515.0  2026-12-18  More about a stock, one tap from its page
0.514.1  2026-12-18  Ideas and Scout in the new look
0.514.0  2026-12-18  The account menu's rows and snooze buttons are easier to tap on a tablet
0.513.0  2026-12-18  Models: the model list, run charts and saved runs are easier to read and tap
0.512.0  2026-12-18  Clean-up: twelve unused screen parts and their animations removed
0.511.0  2026-12-18  Home: the holdings board, goal target and alert controls are easier to read and tap
0.510.0  2026-12-18  Solo's read of a closed session no longer shrinks
0.509.1  2026-12-18  No currency is guessed as US dollars
0.509.0  2026-12-18  Setup: the market, holdings, capital, ticker search and finishing screens are easier to read and tap
0.508.0  2026-12-18  The help panel in the new look
0.507.0  2026-12-18  Solo says it does not have the calendar yet
0.506.0  2026-12-18  Ask Lyra's count of risers and fallers matches the read
0.505.0  2026-12-18  Ask Lyra's name rows follow the scores
0.504.0  2026-12-18  Old Home boards removed
0.503.2  2026-12-18  Filings page text is easier to read on a phone
0.503.1  2026-12-18  Setup answer chips reach their size floor, and Evening briefing gets its own icon
0.503.0  2026-12-18  Easier to read and tap: economy, price chart, figure sources, the Simple and Full switch, and more
0.502.0  2026-12-18  Home: Tip, Ask Lyra, date and weather and practice trading as short cards
0.501.0  2026-12-18  Model Lab: the run, results and verdict are easier to read and tap
0.500.1  2026-12-18  Home and Portfolio use the currency you chose in your profile
0.500.0  2026-12-18  Setup: the strategy, watchlist and alerts steps are easier to read and tap
0.499.0  2026-12-18  Home: World markets shows the recorded closes when no fresh board is stored
0.498.0  2026-12-18  Small text and taps: signal drawer, prime help, scan change, tips, lessons
0.497.2  2026-12-18  The 28px buttons are really 28px with a mouse
0.497.1  2026-12-18  Plan fields on Portfolio are a full 44px on touch
0.497.0  2026-12-18  Explore: the side panels and source lines are easier to read and tap
0.496.0  2026-12-18  Ask Lyra reads Lyra's calendar
0.495.0  2026-12-18  Home: Recent setup changes and Events as short cards
0.494.2  2026-12-18  Charts page text is easier to read on a phone
0.494.1  2026-12-18  Portfolio text and taps are big enough to read and press
0.494.0  2026-12-18  Home: Customise opens as a sheet, and works by keyboard
0.493.0  2026-12-18  Ask Lyra dates its catalyst list
0.492.0  2026-12-18  Home: Evening briefing, a card you can add
0.491.0  2026-12-18  Home: World markets, a card you can add
0.490.0  2026-12-18  Home: Your goal and cash as one calm card, with the goal set inside it
0.489.1  2026-12-18  The price chart no longer shows another company's chart
0.489.0  2026-12-18  Ask Lyra tells the truth about its own figures
0.488.0  2026-12-18  Full setup chips are easy to tap
0.487.0  2026-12-18  Portfolio: one primary button
0.486.1  2026-12-18  Base currency says Reading... while your account is checked
0.486.0  2026-12-18  One waiting button for the whole app
0.485.1  2026-12-18  The news source badge no longer breaks the ticker page when it loads
0.485.0  2026-12-18  Home: one Scores card instead of three boards
0.484.1  2026-12-18  Base currency says Not set until you pick one
0.484.0  2026-12-18  Home: the daily brief and the countdown as short cards
0.483.0  2026-12-18  Scan list: the count first, then a search and rows
0.482.0  2026-12-18  Home: backed small caps and themes as short cards; each backer in full on the company page
0.481.0  2026-12-18  Strategy rules on their own screen
0.480.0  2026-12-18  Home: one holdings card, and level distances that never round onto the level
0.479.0  2026-12-18  Home: Today's market story as a short card
0.478.1  2026-12-18  The scanner holds back a symbol whose price no longer follows on
0.478.0  2026-12-18  Scout ideas you decided stay decided
0.477.0  2026-12-18  The evening briefing sign-up is three short screens in the app's own look
0.476.0  2026-12-18  Opening rows turn their own arrow, and a topic shows a live example only where it has a rule
0.475.3  2026-12-18  Model Lab counts agree: ranked names, and surfaced means not blocked
0.475.2  2026-12-18  The account list shows the currency you saved
0.475.1  2026-12-18  Goal progress no longer counts London and Toronto names as dollars
0.475.0  2026-12-18  Charts opens on a real economy chart
0.474.0  2026-12-18  Setup: how you pick a name asks one question at a time, all four
0.473.0  2026-12-18  Company figures say where and when they were read once
0.472.0  2026-12-18  Setup says when your saved alert choice stays
0.471.0  2026-12-18  With no currency set, the notice says only what is left out
0.470.0  2026-12-18  Log trade waits when a buy is more than your saved cash
0.469.0  2026-12-18  Setup and settings no longer write over what you chose
0.468.0  2026-12-18  Home: names near your levels and what to check next, redrawn
0.467.1  2026-12-18  Saving your profile no longer changes other saved settings
0.467.0  2026-12-18  The AI can read the stored IPO listings again, never the samples
0.466.0  2026-12-18  Guides: topics are a short list, and one topic opens as one screen
0.465.0  2026-12-18  Alerts say the same thing everywhere
0.464.0  2026-12-18  An opened holding on Portfolio shows its money moves and its own trades
0.463.1  2026-12-18  The model run steps read in plain words
0.463.0  2026-12-18  Trade log: undo says what it will really do
0.462.0  2026-12-18  Ask Lyra: the confirm card names the company, and next steps can open a page or a card
0.461.1  2026-12-18  The Run Emerging Winner screen says what it is
0.461.0  2026-12-18  Latest news: every row is one tap, and a signal change opens its own view
0.460.0  2026-12-18  Well-known investors: a manager opens in a sheet, and the stat tiles are a plain line
0.459.0  2026-12-18  Smart Money: the headlines-only state reads like the rest of Lyra
0.458.0  2026-12-17  Home says when nothing is on it
0.457.0  2026-12-17  Time on Lyra counts only time you are reading
0.456.1  2026-12-17  A holding without a saved currency is read from its listing
0.456.0  2026-12-17  New listings on a phone: no old calendar card header, sector in the Sort sheet
0.455.0  2026-12-17  A missing score or a first scan is never shown as 0 or +0
0.454.0  2026-12-17  The trade form names the currency and says what comes off your saved cash before you log
0.453.0  2026-12-17  Setup asks "What you want most" once
0.452.0  2026-12-17  Profile, the form alone
0.451.0  2026-12-17  AI settings as one card
0.450.0  2026-12-17  Advanced settings, one row each
0.449.2  2026-12-17  No more US dollars when your currency isn't set
0.449.1  2026-12-17  Setting your currency is one tap away
0.449.0  2026-12-17  Rising names show the priority they are ranked by; clearer story counts
0.448.0  2026-12-17  Undo on an account keeps the changes you made since
0.447.0  2026-12-17  Your activity shows whole minutes
0.446.0  2026-12-17  Messages: the new layout
0.445.0  2026-12-17  What Lyra knows, as rows
0.444.0  2026-12-17  Sample IPO listings are all invented, and the AI no longer reads them
0.443.2  2026-12-17  AI models says whether the engine has run on this site
0.443.1  2026-12-17  Alert settings say when they could not be read
0.443.0  2026-12-17  Undo puts a holding back exactly as it was
0.442.1  2026-12-17  Alert badge says it is checking; findings carry their day
0.442.0  2026-12-17  A name added while fund filings could not be read is saved as unknown
0.441.0  2026-12-17  No made-up IPO cases, honest Solo notes, tidier dates and figures
0.440.1  2026-12-17  What-if tests: the win rate needed now matches your trade
0.440.0  2026-12-17  Fund backing only from filings Lyra has read
0.439.0  2026-12-17  Data and privacy: the new layout
0.438.0  2026-12-17  Links go where the setting is
0.437.0  2026-12-17  Withdrawn IPOs stop looking like they are coming
0.436.0  2026-12-17  Who supplies whom: the new layout
0.435.0  2026-12-17  Briefing rows show the takeaway; News stops showing a made-up buzz score
0.434.0  2026-12-17  Findings: examples marked first, short rows, and an opened finding that reads top to bottom
0.433.0  2026-12-17  Theme pages: investor activity from real filings
0.432.0  2026-12-17  Rising names: a test run, said first, and a short list that opens
0.431.0  2026-12-17  Today's scan: open a name to see why it scored
0.430.1  2026-12-17  Company figures: Show all and a clearer failed read
0.430.0  2026-12-17  How Lyra works, one section at a time
0.429.0  2026-12-17  Trade log: a trade in another currency takes the right amount from your cash
0.428.0  2026-12-17  IPO rows write the day out, and older listings sit under Earlier
0.427.0  2026-12-17  Connections map: the new layout
0.426.0  2026-12-17  Updates and Saved agree with the ticker pages
0.425.0  2026-12-17  An opened IPO listing reads at a glance
0.424.0  2026-12-17  Investor Radar opens short
0.423.0  2026-12-17  Appearance has its own page
0.422.0  2026-12-17  Calendar: pick an event type from a sheet
0.421.0  2026-12-17  Smart Money: Show older and clearer empty states
0.420.0  2026-12-17  New listings: Recent and Upcoming tabs on a phone
0.419.0  2026-12-17  Small taps made whole
0.418.0  2026-12-17  Test a rule: the seven rule sets as a list, one opens at a time
0.417.0  2026-12-17  Calculators say it once; Home's practice strip marked as practice
0.416.0  2026-12-17  Message times, a card for each time
0.415.0  2026-12-17  Plan a trade says what to change when nothing fits
0.414.0  2026-12-17  Your activity, on one card at a time
0.413.0  2026-12-17  A failed read looks the same everywhere
0.412.1  2026-12-17  Model Lab: Back returns to the question
0.412.0  2026-12-17  Gov Awards, closer to its design
0.411.1  2026-12-17  The version link on Welcome is easier to tap
0.411.0  2026-12-17  What's New is a plain list of releases
0.410.0  2026-12-17  How you trade: the attention shares say what they rest on
0.409.0  2026-12-17  Saved: scores dated, each name one tap away
0.408.0  2026-12-17  Pages load with a calm grey outline
0.407.0  2026-12-17  Compare names, redrawn
0.406.0  2026-12-17  Insiders and expansion, redrawn
0.405.1  2026-12-17  Model Lab domain names show in full
0.405.0  2026-12-17  Charts: the new layout
0.404.1  2026-12-17  Filings: a centred reading column
0.404.0  2026-12-17  What moves the score, on a ticker page
0.403.1  2026-12-17  Stored data: subjects in plain words
0.403.0  2026-12-17  Stored data: the new layout
0.402.0  2026-12-17  Intelligence: the new layout
0.401.0  2026-12-17  AI Briefing: the new layout
0.400.0  2026-12-17  Practice account: figures marked as practice, command line as a plain row
0.399.0  2026-12-17  How past signals did: one figure first, each holding period as a row
0.398.0  2026-12-17  Commodities, redrawn
0.397.1  2026-12-17  Economy: source links are easier to hit
0.397.0  2026-12-17  Watchlist and Portfolio buttons are easier to tap
0.396.0  2026-12-17  The Model Lab asks its question in five rows
0.395.0  2026-12-17  Calculators: pick one from the list, and it opens on its own
0.394.0  2026-12-17  Filings: the new layout
0.393.0  2026-12-17  A ticker page loads in its own shape
0.392.0  2026-12-17  New listings opens on ten on a phone
0.391.0  2026-12-17  Shorter first screens on Latest news, Rising names and New listings
0.390.0  2026-12-17  Today in the market reads in a column, and the sample strip is easier to read
0.389.0  2026-12-17  The looking-around note can be put away
0.388.1  2026-12-17  AI models: easier to tap on a phone
0.388.0  2026-12-17  What-if tests lead with what a trade makes or loses
0.387.0  2026-12-17  Guides opens on your lesson
0.386.0  2026-12-17  The Insight strip is easier to tap
0.385.1  2026-12-17  The privacy policy, easier to read
0.385.0  2026-12-17  Portfolio keeps one list on a wide screen
0.384.0  2026-12-17  The market read reaches Updates in the morning
0.383.0  2026-12-17  Bigger taps on a ticker page
0.382.2  2026-12-17  Intelligence: a shorter page and bigger filters
0.382.1  2026-12-17  Briefing: easier to tap earlier editions
0.382.0  2026-12-17  Today in the market, as one short page
0.381.0  2026-12-17  Updates names the day it is waiting for
0.380.0  2026-12-17  The AI system card, Support and the legal pages, easier to read
0.379.0  2026-12-17  Notices can carry a small icon
0.378.0  2026-12-17  Plain words when something goes wrong
0.377.3  2026-12-17  Filings: the real count, and how far the read has got
0.377.2  2026-12-17  Charts: a made-up book says so
0.377.1  2026-12-17  Connections map: filter chips on a phone
0.377.0  2026-12-17  Reliable touch targets for switches
0.376.0  2026-12-17  The scout lists only its free sources, and memory limits hold everywhere
0.375.0  2026-12-17  Setup answers we cannot be sure of, asked once
0.374.0  2026-12-17  A pull request that cannot run its checks is no longer read as clean
0.373.0  2026-12-17  The pilot gates page now covers all five gates
0.372.0  2026-12-17  The operator can see where the pilot gates stand
0.371.0  2026-12-17  Penny stocks have their own tick: shares under US$5
0.370.0  2026-12-17  A record of how calls turn out, for the owner
0.369.0  2026-12-17  Stored data says how each move was measured
0.368.0  2026-12-17  Lyra keeps what you open, search and ask, with a switch to turn it off
0.367.0  2026-12-16  A clearer view on your phone
0.366.0  2026-12-16  Three short Telegram briefings
0.365.0  2026-12-16  A shorter welcome
0.364.0  2026-12-15  See how your alerts will look
0.363.0  2026-12-15  Set up Lyra on Telegram
0.362.0  2026-12-15  A shorter setup and clearer mobile screens
0.361.0  2026-12-15  Your day in Lyra
0.360.0  2026-12-15  Watchlist and Portfolio match their drawings
0.359.0  2026-12-15  A simpler page for each stock
0.358.0  2026-12-15  Small companies matches its design
0.357.0  2026-12-15  Today's scan matches its design
0.356.0  2026-12-15  Clearer holding and watch rows
0.355.0  2026-12-15  Headline figures and empty lists as drawn
0.354.0  2026-12-15  Watchlist, Portfolio and Account pieces, as drawn
0.353.0  2026-12-15  Corners and colours as drawn
0.352.0  2026-12-15  Ticker page pieces, as drawn
0.351.0  2026-12-15  Lesson and setup pieces, as drawn
0.350.0  2026-12-15  Clearer buttons, boxes and notices
0.349.0  2026-12-15  Ask answers, choice lists, and lines between rows
0.348.0  2026-12-15  Home matches its new design
0.347.0  2026-12-15  Explore tidied to match its design
0.346.0  2026-12-15  Sign in and create account match the approved design
0.345.0  2026-12-15  Ask matches its design
0.344.0  2026-12-15  Alerts: On, Quiet hours or Muted
0.343.0  2026-12-15  Account list matches its design
0.342.0  2026-12-15  Building blocks for the new Home
0.341.0  2026-12-15  Tidier Watchlist and Portfolio rows
0.340.0  2026-12-15  The setup count appears once
0.339.0  2026-12-14  One setup row when you are signed in
0.338.0  2026-12-14  One setup row on Home
0.337.0  2026-12-14  A green note after creating an account
0.336.0  2026-12-14  Account rows have icons
0.335.0  2026-12-14  Steadier building blocks for the main screens
0.334.1  2026-12-14  A name you add again tells you its moves afresh
0.334.0  2026-12-14  Updates leads with the figures
0.333.0  2026-12-14  Edit and remove names on your account watchlist
0.332.0  2026-12-14  A shorter Watchlist
0.331.0  2026-12-14  The release step works with a protected main branch
0.330.0  2026-12-14  A new Ask Lyra screen
0.329.0  2026-12-14  A shorter Portfolio
0.328.0  2026-12-14  One Home, made of widgets you choose
0.327.0  2026-12-14  A new Explore menu
0.326.0  2026-12-14  Morning and evening reads for connected Telegram accounts
0.325.0  2026-12-14  A simpler sign in and create account
0.324.0  2026-12-14  Account is one list
0.323.0  2026-12-14  How updates are numbered
0.322.0  2026-12-14  A preview of Lyra on your phone
0.317.0  2026-12-14  Move alerts reach 20%
0.310.0  2026-12-13  More building blocks: switches, fields and sheets
0.309.0  2026-12-13  The building blocks for simpler screens
0.303.0  2026-12-13  Next steps under each answer, chosen for you
0.302.0  2026-12-13  Chat answers stay inside their box
0.300.0  2026-12-13  New sentences start new lines, beginning with four notices
0.296.0  2026-12-13  Company logos are back
0.295.0  2026-12-13  No Simple and Full switch in Explore
0.290.0  2026-12-13  No AI trial: AI stays free for every account
0.281.0  2026-12-13  Fewer wrong names and counts
0.280.0  2026-12-13  The read-only demo opens the app, and a week of small faults is fixed
0.279.0  2026-12-13  Solo's Ask Lyra names the same strong setups as Updates
0.278.0  2026-12-13  The second AI judge is checked too
0.277.0  2026-12-13  Every app AI call counted: which model, how fast, what happened
0.275.0  2026-12-13  The paid AI workers run only when the switch says paid
0.274.0  2026-12-13  The briefing check catches a share-price forecast with a number in it
0.273.0  2026-12-13  Plain answers on buy or sell, and ASX buys from chat
0.272.0  2026-12-13  The Langfuse check says why it failed
0.270.0  2026-12-13  Every screen says the same about your holdings
0.269.0  2026-12-13  The free writers report every model call to Langfuse
0.267.0  2026-12-13  The free read and briefing ask Groq first, and every evening is scored
0.266.0  2026-12-13  Groundwork for a tuned free writer
0.265.0  2026-12-13  IPOs: no profit figures is not zero
0.264.0  2026-12-13  Every AI answer in the app is now on the record in Langfuse
0.263.0  2026-12-13  The nightly AI writers can report how each call went
0.261.0  2026-12-13  One switch for who answers each AI feature, open models by default
0.260.0  2026-12-13  The AI checks run on every change, and the guardrails are locked
0.259.0  2026-12-13  The free AI models are now graded on what a reader needs
0.258.0  2026-12-13  Mutes on your message log, and a digest that says who it reached
0.257.0  2026-12-13  Currencies, price dates and counts read true
0.256.0  2026-12-13  The weekly stock list writes again, and worker reads count every row
0.255.0  2026-12-13  The Apple system typeface, and light by default
0.254.0  2026-12-13  Real filings, insider trades and news that names the right company
0.253.0  2026-12-13  Every free-model call is on the record
0.252.0  2026-12-13  A calmer phone bar and Simple screens that show what moved
0.251.0  2026-12-13  The chat guard stops plain trade instructions and lets refusals through
0.250.0  2026-12-13  Plainer pages for someone new
0.249.0  2026-12-13  The content review runs on free models
0.248.0  2026-12-13  Livelier free reads and briefing items
0.245.0  2026-12-13  A weekly test of the free AI models on every app prompt
0.244.0  2026-12-13  More of the AI writing on free open models
0.243.0  2026-12-13  Clearer score dates and fewer duplicate actions
0.242.0  2026-12-13  Bounded world-event source discovery
0.241.0  2026-12-13  Consistent held shares and grouped research sources
0.240.0  2026-12-13  Readable, sortable tables across research and account screens
0.239.0  2026-12-13  Persist the signed ASX listing directory
0.238.0  2026-12-13  Sourced signal figures and sortable tables
0.237.0  2026-12-13  Steady, readable setup actions
0.236.0  2026-12-13  Corroborated world events and clearer Trade Plan inputs
0.235.0  2026-12-13  Touchable Briefing sources and a sourced ticker MACD
0.234.0  2026-12-13  Same-run scan coverage and one plain glossary
0.233.0  2026-12-13  Solo setup skips unavailable alerts and phone forms read clearly
0.232.0  2026-12-13  Your names first, sourced RSI, and clearer Watchlist and Today
0.231.0  2026-12-13  Price chart first and clearer Radar action words
0.230.0  2026-12-13  Steadier setup questions on desktop
0.229.0  2026-12-13  Clearer Radar filters and safer holding plan ranges
0.228.0  2026-12-13  Readable trade log, sourced Market Story and honest first views
0.227.0  2026-12-13  Price session dates follow the price bar
0.226.0  2026-12-13  Clearer source notes and tables that keep actions visible
0.225.0  2026-12-13  Keep provenance on derived research figures
0.224.0  2026-12-13  Confirmed trade fills and clearer currency amounts
0.223.0  2026-12-13  Clearer briefing, sample marks and navigation
0.222.0  2026-12-13  Clearer research, setup and calculation readings
0.221.0  2026-12-13  Clearer controls and valid calculation inputs
0.220.0  2026-12-13  Clearer first visits, guidance and account controls
0.219.0  2026-12-13  Keep the latest news and its ticker tags together
0.218.0  2026-12-13  Reliable numeric drafts and clearer source coverage
0.217.0  2026-12-13  Clearer saved figures, sessions and source context
0.216.0  2026-12-13  Alert and trade input validation and scan schedule guidance
0.215.0  2026-12-12  Ticker price history and card recovery
0.214.0  2026-12-12  Clearer watch alerts and ticker bar units
0.213.0  2026-12-12  Watchlist edits, holding validation and setup counts
0.212.0  2026-12-12  Watchlist reads, reader days, book recovery and clearer setup
0.211.0  2026-12-11  Saved Briefing choices and clearer Trade log answers
0.210.0  2026-12-11  Today totals agree, workers read every page, and explanations are clearer
0.209.0  2026-12-11  Prices with sources, tables that fit, and clearer account pages
0.208.0  2026-12-11  Train 52: 44px touch targets, plainer onboarding and welcome, company figures with sources, RSI boxes that refuse bad numbers, and more
0.207.0  2026-12-11  Train 51: the price tile says which session, replay for Strategy and Markets, dividends read stored rows first, and more
0.206.0  2026-12-11  Train 50: one data-source wording, honest scan cadence, a calmer Home, and small fixes
0.205.0  2026-12-11  Train 49: source lines on the radar pages, 12px chart labels, dark-mode subscribe page
0.204.0  2026-12-11  Train 48: one book total on every surface, 44px links, honest live-trading wording
0.203.0  2026-12-11  Train 47: undo for a removed holding, quiet logo 404s, 44px links, small honesty fixes
0.202.0  2026-12-11  Train 46: a plain portfolio first view, one-step setup links, story counts, contrast and wording fixes
0.201.0  2026-12-11  Train 45: prices say when they were read, a plain radar first view, charts and Home fixes
0.200.0  2026-12-11  Train 44: Welcome follows dark mode, plain watchlist columns, plan any ticker
0.199.0  2026-12-11  Train 43: self-hosted logos, an empty book said once, themed learning path, a CI gate for conflict markers
0.198.0  2026-12-11  Train 42: awards show live rows only, readable buttons and contrast, company-size radar order, a quick search on unscored names
0.197.0  2026-12-11  Train 41: the nightly digest runs again, a shorter tour, one Solo chip
0.196.0  2026-12-11  Train 40: prices say when they were read, a running scan is flagged, a shorter tour
0.195.0  2026-12-11  Train 39: all seven Change my setup rows, watchlist and nav fixes, honest wording, three-item Home lists
0.194.0  2026-12-11  Train 38: a true privacy line, honest provenance, stored-scan wording, open models first
0.193.0  2026-12-11  Train 37: one total across currencies, a Today page, readable buttons and tips, data honesty
0.192.0  2026-12-11  Train 36: setup that only adds, labelled sign-in, honest figures, GMT days, phone and theme fixes
0.191.0  2026-12-11  Train 35: setup that never replaces what you saved, a truthful privacy page, readable examples, phone fixes
0.190.0  2026-12-11  Train 34: tables that fit, a simpler Radar and Portfolio on a phone, split-day levels, honest Ask Lyra
0.189.0  2026-12-11  Train 33: one write per exchange day, honest Solo charts, plain words, a market story, chat trades
0.188.0  2026-12-11  Train 32: your own today, phone fixes, a shared Source link
0.187.0  2026-12-11  Train 31: setup you can change, keyboard access, a simpler Explore menu, clearer trade screens
0.186.0  2026-12-11  Train 30: filings in the right units, a link to every news source, honest signed-out screens, phone screens you can read
0.185.0  2026-12-11  Train 29: a source on every row, a stricter market story, your own yesterday
0.184.0  2026-12-11  Train 28: your own day everywhere, honest chat, typed calculators, safer Solo
0.183.0  2026-12-10  Train 27: your own day, a reference stock list, marked samples, honest reads
0.182.0  2026-12-10  Train 26: SEC 13F filings, stock-only regime, level alert switch, one-a-day reads
0.181.27  2026-12-10  Investor Radar now reads the SEC filings
0.181.0  2026-12-10  Train 25: ticker pages lead with the score, honest alert and scan wording
0.180.0  2026-12-10  Train 24: honest simulation, split and price figures, readable chips
0.179.0  2026-12-10  Train 23: honest messages, send results, phone sizes and paper figures
0.178.49  2026-12-10  Setup steps show one idea at a readable size on a phone
0.178.0  2026-12-10  Train 22: RBA alert, share-split levels, safer Telegram connect, honest load states
0.177.0  2026-12-10  Share splits reach your price levels; no setup events without an account; tiles fit a phone
0.176.0  2026-12-07  Share splits counted in chat and marked where unchecked
0.175.6  2026-12-07  Without an account, a save stays on your device
0.175.5  2026-12-07  No position size notice from an unchecked share count
0.175.4  2026-12-07  No false loss while share splits are loading
0.175.3  2026-12-07  A trade has to start the sentence
0.175.2  2026-12-07  A question or a price is no longer logged as a trade
0.175.1  2026-12-07  The Solo trade log says what it sends
0.175.0  2026-12-07  Setup and tour name real coverage
0.174.4  2026-12-07  Two small readability fixes on a phone
0.174.3  2026-12-07  Chat keeps your logged trades from the AI unless you choose
0.174.2  2026-12-07  Editing a holding with no cost no longer fills in a zero
0.174.1  2026-12-07  Messages no longer show a gain for a holding with no cost saved
0.174.0  2026-12-07  A holding with no cost saved shows no gain
0.173.3  2026-12-07  One Solo sentence across setup
0.173.2  2026-12-07  Solo setup lists no sectors
0.173.1  2026-12-07  Setup names sectors only once read
0.173.0  2026-12-07  The home tiles no longer say you have no holdings when none has a price
0.172.9  2026-12-07  The scanned dot follows the real scan
0.172.8  2026-12-07  Solo setup no longer mentions scanning
0.172.7  2026-12-07  Setup welcome says what is scanned
0.172.6  2026-12-07  Setup names the sectors it scans
0.172.5  2026-12-07  The Live Bot summary labels show in full on a phone
0.172.4  2026-12-07  Warnings on the Live Bot page are easier to read
0.172.3  2026-12-07  The Signals list says ago once
0.172.2  2026-12-07  Times that read as ago no longer break the first load
0.172.1  2026-12-07  /forget says all that it does
0.172.0  2026-12-07  /forget deletes an ended briefing sign-up
0.171.8  2026-12-07  Long market names show in full
0.171.7  2026-12-07  Clearer rank numbers on the Models page
0.171.6  2026-12-07  The setup summary states real coverage
0.171.5  2026-12-07  STOP says what stays in the circle
0.171.4  2026-12-07  A failed STOP only says what was saved
0.171.3  2026-12-07  No price for a name Lyra no longer covers
0.171.2  2026-12-07  Your own lists no longer load ticker pages in advance
0.171.1  2026-12-07  The trade journal keeps tickers out of web addresses
0.171.0  2026-12-07  Dividends for your holdings, and splits no longer read as losses
0.170.5  2026-12-07  Your thumbs on circle reads are in the download
0.170.4  2026-12-07  What Lyra knows lists your Telegram circle and signed-out sign-ups
0.170.3  2026-12-07  Red, violet and the sign-in button are easier to read
0.170.2  2026-12-07  The linked record can be downloaded, and ends when a subscription does
0.170.1  2026-12-07  Lyra is in pilot beside every count of names
0.170.0  2026-12-07  Telegram connects with the Connect Telegram button only
0.169.8  2026-12-07  Setup sector figures are clearer in the dark theme
0.169.7  2026-12-07  The Solo updates page says Lyra is in pilot
0.169.6  2026-12-07  Alerts say what was measured
0.169.2  2026-12-07  Setup sector tiles can be read in the light theme
0.169.1  2026-12-07  The news wire says when part of it could not be read
0.169.0  2026-12-07  Main buttons are easier to read in the dark theme
0.168.15  2026-12-07  Your download and account deletion use confirmed details only
0.168.14  2026-12-07  Setup sector tiles add up to the names scanned
0.168.13  2026-12-07  An empty wire no longer says Live
0.168.12  2026-12-07  The empty wire in Solo says what is true
0.168.11  2026-12-07  Buttons you tap are the full size
0.168.10  2026-12-07  Long theme names show in full
0.168.9  2026-12-07  By theme says what Solo can show
0.168.8  2026-12-07  Fewer made-up counts get past the read check
0.168.7  2026-12-07  STOP from an operator chat says what still arrives
0.168.6  2026-12-07  A setting STOP could not save is now recorded
0.168.5  2026-12-07  The circle database copy keeps your choices
0.168.4  2026-12-07  A failed circle delete now says so
0.168.3  2026-12-07  The account menu keeps your snooze too
0.168.2  2026-12-07  The Models page is readable in the light theme
0.168.1  2026-12-07  No instructions to trade outside your own account
0.168.0  2026-12-07  Action cards state facts
0.167.10  2026-12-07  What Lyra knows now lists everything kept
0.167.9  2026-12-07  The privacy page describes the linked record
0.167.8  2026-12-07  A made-up count written in words is dropped too
0.167.7  2026-12-07  The portfolio page no longer scrolls sideways
0.167.6  2026-12-07  Choosing an alert mode keeps your snooze
0.167.4  2026-12-07  STOP tells the truth, and quiet hours cover the last direct alert
0.167.3  2026-12-07  Telegram commands say when your account could not be read
0.167.2  2026-12-07  A read that fails is said to have failed
0.167.1  2026-12-07  Muting a name keeps your earlier mutes
0.167.0  2026-12-07  Quiet hours and message buttons, tidied
0.166.32  2026-12-07  A tidier message schedule screen
0.166.31  2026-12-07  Chat says when a price was read
0.166.30  2026-12-07  No stored Quality score when a figure is missing
0.166.29  2026-12-07  The written reads state no fixed number of names
0.166.28  2026-12-07  Setup examples say they are examples
0.166.27  2026-12-07  Screens stop promising a nightly job, and weights show again
0.166.26  2026-12-07  The privacy page says who can read your notes
0.166.25  2026-12-07  The phone browser bar matches the theme
0.166.24  2026-12-07  One failed lookup no longer stops other notices
0.166.23  2026-12-07  Setup states the live number of names
0.166.22  2026-12-07  The same buttons under every scheduled message
0.166.21  2026-12-07  Your messages know your book
0.166.20  2026-12-07  A snooze stays a snooze
0.166.19  2026-12-07  Chat never calls your buy price a current price
0.166.18  2026-12-07  Chat no longer adds Australian and US dollars together
0.166.17  2026-12-07  Sign-up no longer saves everyday words as holdings
0.166.16  2026-12-07  Signals link to how past ones turned out
0.166.15  2026-12-07  A short navigation you can turn on
0.166.14  2026-12-07  The stored Quality score matches the one on screen
0.166.13  2026-12-07  The Quality figure states its real range
0.166.12  2026-12-07  Portfolio cost and the track record fit a phone
0.166.11  2026-12-07  Watch rule fields stay on screen
0.166.10  2026-12-07  A level alert says when you set the level
0.166.9  2026-12-07  Setup moves on to the next question
0.166.8  2026-12-07  Take a look: what happened to your names
0.166.7  2026-12-07  One check-in about what is useful
0.166.6  2026-12-07  Your reads pick up what you keep asking about
0.166.5  2026-12-07  Screens that state coverage say Lyra is in pilot
0.166.4  2026-12-07  Names you add yourself are now scored
0.166.3  2026-12-07  WhatsApp templates made ready, not switched on
0.166.1  2026-12-07  Your data export holds everything again
0.166.0  2026-12-07  A broker file with no dates still imports
0.165.21  2026-12-07  Fundamentals no longer calls a slow read a failed one
0.165.20  2026-12-07  Your morning days, on what Lyra knows about you
0.165.19  2026-12-07  Messages: what Lyra sent you, and why
0.165.18  2026-12-07  See what Lyra knows about you, and correct or clear it
0.165.17  2026-12-07  Quiet hours are read the way you set them
0.165.16  2026-12-07  The index comparison names its source and date
0.165.15  2026-12-07  Edit your holdings on a phone, one question at a time
0.165.14  2026-12-07  Earnings notices stay when the evening update is off
0.165.13  2026-12-07  Small labels at 12px
0.165.12  2026-12-07  Holdings open on your plan
0.165.11  2026-12-07  The morning slot covers Saturday
0.165.10  2026-12-07  A stock split no longer reads as a fall
0.165.9  2026-12-07  Groundwork for a record of what Lyra sent you and why
0.165.8  2026-12-07  Choose your alert mode where you set up messages
0.165.7  2026-12-07  Groundwork: circle members can live in the database
0.165.6  2026-12-07  Groundwork: one record for each person
0.165.4  2026-12-07  The privacy page shows when it really changed
0.165.3  2026-12-07  The privacy page names your holding and trade notes
0.165.1  2026-12-07  The feedback question no longer covers the phone menu
0.165.0  2026-12-07  Subscribe says what is true today
0.164.9  2026-12-07  Two notes that now say what is true
0.164.8  2026-12-07  Who has sat the messaging exam
0.164.7  2026-12-07  A send queue so a scheduled message goes once, and a missed one shows
0.164.6  2026-12-07  A test account that checks scheduled messages arrive
0.164.5  2026-12-07  A short update morning and evening, with one fact about how markets work
0.164.4  2026-12-07  A morning guide for your own holdings, and tonight's events for your names
0.164.3  2026-12-07  Appearance text matches the themes
0.164.2  2026-12-07  Memory you control
0.164.1  2026-12-07  The prediction engine says it is not switched on
0.164.0  2026-12-07  Levels: no promise Lyra cannot keep
0.163.9  2026-12-07  A decision journal on the Trade Log
0.163.8  2026-12-07  Deleting your account now reaches every store
0.163.7  2026-12-07  Harder examples for anything that writes your messages
0.163.6  2026-12-07  Telegram /when says your own quiet hours
0.163.5  2026-12-07  Lyra asks before it assumes
0.163.4  2026-12-07  Ready to score a local model
0.163.3  2026-12-07  Fundamentals are real company filings
0.163.2  2026-12-07  The first two steps of recommendations
0.163.1  2026-12-07  A day change figure for the portfolio
0.163.0  2026-12-07  Groundwork for market-move warnings (switched off)
0.162.8  2026-12-07  Chat shows your money in your currency
0.162.7  2026-12-07  Finish signing up inside Telegram
0.162.6  2026-12-07  Where you stand against your goal, in the weekly and monthly review
0.162.5  2026-12-07  Solo has its own market read
0.162.4  2026-12-07  The world board groups names by theme
0.162.2  2026-12-07  Groundwork: your account summary for messages
0.162.1  2026-12-07  A weekend move says which days it covers
0.162.0  2026-12-07  One loop report a Friday
0.161.4  2026-12-07  The weekly message report is off until switched on
0.161.3  2026-12-07  Your portfolio total comes first
0.161.2  2026-12-07  Emerging winners loads without a page error
0.161.1  2026-12-07  The track record says how old it is
0.161.0  2026-12-07  Your portfolio as a whole
0.160.9  2026-12-07  Readable chart labels and a taller switch on phones
0.160.8  2026-12-07  Settings and trade log read as cards on a phone
0.160.6  2026-12-07  Lyra opens in light, with dark one tap away
0.160.5  2026-12-07  On a phone, your five daily screens are one tap away
0.160.4  2026-12-07  Adding a name or a holding is shorter on a phone
0.160.3  2026-12-07  A plan for each holding
0.160.2  2026-12-07  Synced pages stop promising a nightly job
0.160.1  2026-12-07  Bigger reading text and buttons on phones, on every page
0.160.0  2026-12-07  Wider world feed
0.159.7  2026-12-07  Ask Lyra in Telegram about your levels, your goal and your week
0.159.6  2026-12-07  Pick when you hear from Lyra
0.159.4  2026-12-07  Chat answers from your own account summary
0.159.3  2026-12-07  Fewer messages, and your own levels reported in your words
0.159.2  2026-12-07  A weekly report on how messages are doing
0.159.1  2026-12-07  Every writer sits the same message exam
0.159.0  2026-12-07  Lyra counts what it sends, and its messaging exam covers every kind of message
0.158.0  2026-12-07  A command menu in Telegram, and the same buttons under every circle read
0.157.0  2026-12-07  Tick the company sizes you care about when you set up
0.156.0  2026-12-07  Set up what you follow inside Telegram, and ask Lyra to cover more
0.155.0  2026-12-07  A free evening briefing: news pages Lyra opens itself, written by an open model, your names first
0.154.1  2026-12-07  Import your holdings from a broker file
0.154.0  2026-12-07  Groundwork for importing your holdings from a broker file
0.153.13  2026-12-07  Solo shows only what it knows
0.153.12  2026-12-07  Easier to tap on a phone: small caps, themes and the radar
0.153.11  2026-12-07  A link from an update takes you to that screen, even if you have to sign in first
0.153.10  2026-12-07  Solo ticker pages say what they know
0.153.9  2026-12-07  A page left open through an update reloads itself
0.153.8  2026-12-07  Telegram updates open the right screen in Lyra
0.153.7  2026-12-07  When news, market or economy figures cannot be loaded, Lyra says so instead of showing examples
0.153.6  2026-12-07  Hand-written research says so at the top
0.153.5  2026-12-07  Solo setup ticks off, and says what its buttons do
0.153.4  2026-12-07  Setup no longer answers questions for you
0.153.3  2026-12-07  Groundwork: one summary of each reader
0.153.2  2026-12-07  A safe way to clear old scan data
0.153.1  2026-12-07  Robotics, quantum, AI, cybersecurity and chips, worldwide
0.153.0  2026-12-07  More of Europe and Asia on the world board
0.149.13  2026-12-07  Plan sizes in your currency, no advice to rebalance, no prices for retired tickers
0.149.9  2026-12-07  Retired companies show no price, and Solo says when prices were read
0.149.8  2026-12-07  The track record measures every setup, not just the oldest thousand
0.149.7  2026-12-07  Answering one setup question no longer overwrites the rest of your setup
0.149.6  2026-12-07  No alert offers without an account, old records say how old they are, and two phone pages fit
0.149.4  2026-12-07  The free AI pool says when it runs out
0.149.3  2026-12-07  Money totals that add up, live prices for every name you hold without an account, and no demo listings
0.149.2  2026-12-07  Ask Lyra what it alerted you to, and see real AI usage
0.149.1  2026-12-07  Every AI feature now has a test of its answers, and open models can be scored against it
0.149.0  2026-12-07  One door for every AI call: each one versioned, checked before you see it and recorded
0.148.1  2026-12-07  A backend you can rely on: a scan that sees nothing says so, your alerts only ever go to you, and the rate-decision dates run into 2028
0.148.0  2026-12-07  Honest states: no sample data passed off as yours, saves that say when they failed, and prices for names outside the scan
0.146.0  2026-12-07  Easier to read on every screen, and the calculators now show the right answer
0.144.0  2026-11-19  Lyra on Telegram for a few invited friends: ask anything privately, a world read twice a day, feedback straight to the owners
0.143.0  2026-11-18  Australia's economy, read as a whole: what growth, living standards, jobs and inflation mean together
0.142.0  2026-11-18  Free market updates with no account and no paid key, and Fusion Energy joins the themes
0.141.0  2026-11-07  The market read is checked for what its figures mean, and the bake-off finds the small model that got them right
0.140.0  2026-11-07  Ask Lyra is free for everyone: open-source models answer, no key and no sign-in needed
0.139.0  2026-11-06  Groundwork for free AI: an open-source writer, a bake-off to choose it, and stricter checks on what any model writes
0.138.2  2026-10-13  The morning guide tells a closing quote from a preliminary one by the session's own close
0.138.1  2026-10-13  Quotes taken right after the US close are dated to the right session and marked preliminary
0.138.0  2026-10-13  A morning guide before the market opens, and an evening briefing in short bites with a fun fact
0.137.0  2026-10-13  Every message on the record, a 👍 / 👎 under each one, and a nightly review of what was sent
0.136.0  2026-10-09  The AI briefing gets a spine: the app's themes, four standing desks, and topics to match
0.135.0  2026-10-09  The daily read calls out groups, threads them to your book, and drops the scoreboard
0.134.1  2026-10-08  The subscribe page footer no longer puts a gap before its full stop
0.134.0  2026-10-08  Subscribe to the evening AI briefing with one link - Telegram or email, no account
0.133.1  2026-10-08  A night the AI briefing could not run no longer counts as done
0.133.0  2026-10-07  The AI briefing: what moved in AI for investors, every evening, checked against its sources
0.132.3  2026-10-07  The read is now daily, at 8pm, and laid out to be scanned on a phone
0.132.2  2026-10-06  The hourly read: every completed hour of the US tech session, explained on your phone
0.132.1  2026-10-05  Hotfix: the dashboard was showing sample data to everyone for about half an hour
0.132.0  2026-10-05  The plumbing audit: faster pages, a scanner that cannot starve the database, and alarms that actually ring
0.131.0  2026-09-09  Simple view - a calm front door, and setup that waits until you have looked around
0.130.0  2026-08-14  The final sweep: all 35 remaining audit findings closed
0.129.1  2026-08-14  Sample headlines no longer ship in the live page source at all
0.129.0  2026-08-14  The re-audit verdict: every fix verified holding, and the three leaks it found are dead
0.128.0  2026-08-14  Honesty audit closed out: the last 12 findings patched, none deferred
0.127.0  2026-08-11  The honesty audit: every fabricated visual in the app, found and removed
0.126.0  2026-08-11  The ticker page stops faking history and shows the real decision
0.125.0  2026-08-05  A light theme, app-wide - dark stays the default
0.124.1  2026-08-03  Bulk insider ingestion passes its acceptance gate
0.124.0  2026-08-03  The build path, and the ingestion that makes it possible
0.123.1  2026-08-03  The audit corrects the release: "first ever" was false
0.123.0  2026-08-03  Generation 3: the system refuses its best-ever number
0.122.0  2026-08-03  The verdict comes into the app: run a model, see whether it actually predicts success
0.121.0  2026-08-03  The government domain lights up: federal contract flow, point-in-time honest
0.120.1  2026-08-03  The threshold sweep lands: the model knows quality, not touches
0.120.0  2026-08-02  The convergence completes: one visual language across the entire app
0.119.0  2026-08-02  The convergence, round one: most of the app now speaks the Model Lab language
0.118.0  2026-08-02  The Model Lab becomes the design north star, and the design system becomes law
0.117.0  2026-08-02  The volatility null: the right chance bar arrives, and Accuracy is regraded under it
0.116.0  2026-08-02  The cross-generation paired test exists before generation 3 needs it
0.115.1  2026-08-02  Backfill at the ceiling
0.115.0  2026-08-02  Tuning under discipline: a pre-committed sweep picks the gen-3 challenger config
0.114.0  2026-08-02  The evidence sprint: first estimator bake-off, calibration measured to its edges
0.113.0  2026-08-02  Valid statistics for the fight: paired tests, weak calibration, an attempt ledger
0.112.0  2026-08-02  Model evaluation operationalized: generation vs generation, forever
0.111.0  2026-08-01  The estimator seam is real: a nonlinear challenger family joins the lifecycle
0.110.0  2026-08-01  Evidence in the product, three dark domains lit, and the live loop finally closes
0.109.0  2026-08-01  The models face real history - and the one trained on real outcomes takes the champion seat
0.108.0  2026-08-01  Plain English: the "Shadow-live" badge is now "Beta"
0.107.0  2026-08-01  Global ingestion - the dynamic pool goes multi-market, small caps to mega caps, still $0/mo
0.106.0  2026-08-01  Coverage-honesty fixes from an adversarial audit - a data gap never reads as a low value
0.105.0  2026-08-01  Real SEC EDGAR fundamentals - the first deep-data domain, built without faking it
0.104.0  2026-08-01  Model Lab depth - more outcomes, inspectable step logs, a fuller board, and the small-cap universe made real
0.103.0  2026-08-01  Model Lab gains its visual half - see the data go in, read the results come out
0.102.0  2026-08-01  The Emerging Winner engine now scans the real SEC-listed universe with real fundamentals
0.101.0  2026-08-01  Model Lab made minimal - clean selectors, a collapsed catalogue, and every vertical on
0.100.0  2026-08-01  The Models page is now Model Lab - choose the question, watch it run, inspect why
0.99.0   2026-08-01  Run a model - pick an outcome, narrow the market, and rank your tracked universe
0.98.0   2026-07-31  Emerging Winners is now list-first, plain-English, and honest about what it is
0.97.0   2026-07-31  The signal detail view now has the chart in it - inspect a setup without leaving the drawer
0.96.0   2026-07-31  AI-written answers are now labelled as AI-generated, everywhere the AI writes
0.95.0   2026-07-31  The winner label learns from the evidence: durable-emergence definition, honest domain provenance
0.94.0   2026-07-31  The Emerging Winner model gets honest: leak-proof validation, per-cohort scoring, a floor gate, and a truthful headline
0.93.0   2026-07-31  The Emerging Winner model earns its way: a full training + deployment + monitoring lifecycle
0.92.0   2026-07-31  The modelling stack steps into the light: intro scene, landing section, README gallery
0.91.0   2026-07-30  A Models page: every model in Lyra, with its honest status, in one place
0.90.0   2026-07-29  The Emerging Winner Engine goes shadow-live: a research queue for small caps that resemble past winners
0.89.0   2026-07-28  Audit remediation wave 7: the last three verticals cleared - save safety, gate self-checks, and a fully accessible landing
0.88.0   2026-07-28  Audit remediation wave 6: the onboarding flow logic is pinned, and the quality gates now guard themselves
0.87.0   2026-07-28  Audit remediation wave 5: the radar is honest about its timeframe, and the numbers behind it are finally pinned
0.86.0   2026-07-28  Audit remediation wave 4: your data fence is now provably closed, and the AI can't dress a score up as a return
0.85.0   2026-07-28  Bigger tap targets on mobile + a hardened, tested nav bar
0.84.0   2026-07-28  Second remediation wave: more truthful defaults, hardened layout, deeper test coverage
0.83.0   2026-07-28  Honesty + polish pass: real search, truthful data labels, and controls that actually work
0.82.0   2026-07-27  A clear heads-up when you land: your first 2 weeks of AI are on us
0.81.1   2026-07-26  An always-there way back: keep your demo setup with a free account
0.81.0   2026-07-26  Explore the demo, then keep it - your whole setup now follows you into an account
0.80.1   2026-07-26  A one-image "How Lyra Works" explainer, for sharing at a glance
0.80.0   2026-07-26  Two ways to try Lyra, made official - Solo now points you to a Full account when you need one
0.79.0   2026-07-26  AI is now free for your first two weeks, then it is your own key - and the whole app works either way
0.78.0   2026-07-26  A "How Lyra Works" page in Settings - see the decision process for yourself
0.77.0   2026-07-26  The Ideas board now records where each idea came from - Solo or Community
0.76.0   2026-07-26  AI Settings tell the truth about hosted vs your-own-key on every deployment
0.75.0   2026-07-26  A Solo-to-account upgrade path, built behind a control and held dark
0.74.1   2026-07-26  A features-per-build table in the README, generated so it can never drift
0.74.0   2026-07-26  One codebase again - the Ideas board reaches Solo, and Solo's device-local polish reaches everyone
0.73.2   2026-07-24  Solo now behaves like one truthful device-local product from first run onward
0.73.1   2026-07-24  Solo BYOK credentials can be removed without wiping the console
0.73.0   2026-07-24  Solo first-run, install and BYOK grounding now tell one consistent truth
0.72.0   2026-07-20  Lyra Solo - the no-account, bring-your-own-key mode is now first-class
0.71.0   2026-07-20  Support and Terms pages, reachable without signing in
0.70.2   2026-07-18  Notch fix, without double-padding the ears
0.70.1   2026-07-18  Welcome screen clears the notch
0.70.0   2026-07-18  First-class inside the iOS app
0.69.1   2026-07-18  Home-Screen walkthrough polish
0.69.0   2026-07-18  Your phone stops buzzing: a real rate cap, and Quiet mode that means it
0.68.1   2026-07-18  A replay switch for the onboarding journey
0.68.0   2026-07-18  Onboarding now teaches you to put Lyra on your Home Screen
0.67.1   2026-07-18  Demo journey unblocked for everyone who tried the demo before
0.67.0   2026-07-18  The demo now takes you through the full onboarding journey
0.66.0   2026-07-18  Paper Bot page rebuilt from panels - same surface, half the moving parts
0.65.0   2026-07-18  The motion map - every loop, mapped and measured
0.64.0   2026-07-18  Thumb-sized tap targets everywhere, and the alert API contract is pinned
0.63.0   2026-07-18  Mute genuinely mutes, alerts never double-send, and reviews read right on WhatsApp
0.62.0   2026-07-18  Every AI call now shows its token cost
0.61.0   2026-07-18  Paper-bot approvals are tamper-proof, and your bot feed is private
0.60.0   2026-07-18  Retrieval quality: the right doc wins again
0.59.0   2026-07-18  The accumulator wave: five loops that store learnings and compound
0.58.0   2026-07-18  Prompt-injection fence on live news, resilient middleware pinned, honest copy
0.57.0   2026-07-18  The copilot can finally answer the macro questions it suggests
0.56.0   2026-07-18  Fabricated demo data can no longer masquerade as real
0.55.0   2026-07-17  The middleware can no longer take down the whole site
0.54.0   2026-07-17  The news intelligence layer can finally save, and the macro tapes stop showing frozen numbers
0.53.0   2026-07-17  AI spend controls that actually hold on serverless
0.52.0   2026-07-17  The scout loop closes: accepted cards queue a build, and your verdicts teach the machine
0.51.0   2026-07-17  Track Record: the real numbers, and one score that cannot silently drift
0.50.0   2026-07-17  Scout gets its own tab - perception and proposals, cleanly separated
0.49.0   2026-07-17  One doctrine for the copilot: research that checks your fit, never a trade to place
0.48.0   2026-07-17  See what the scout sees - the live feed, self-verifying evidence, and an AI read
0.47.0   2026-07-17  Honesty hardening: workers that store nothing now go red, and two privacy holes closed
0.46.0   2026-07-17  The macro fleet: RBA decisions in your channels, a live calendar, CGT radar, and your return in AUD
0.45.0   2026-07-17  The harness learns from its own gaps
0.44.1   2026-07-17  Scout demo-mode fix, proven by its first production run
0.44.0   2026-07-17  Your reviews now actually arrive - monthly, quarterly and yearly, with your real return
0.43.0   2026-07-17  Deploys verify themselves now - and a fresh clone is proven to build, on every push
0.42.0   2026-07-17  A background job that stores nothing now says so, instead of reporting success
0.41.0   2026-07-17  The calendar and fundamentals are storing real data for the first time
0.40.0   2026-07-17  The new reviews could never have been delivered - the API was rejecting them
0.39.0   2026-07-17  The AI scout: Lyra now reads the wide world nightly and files evidence-linked ideas on the board
0.38.0   2026-07-17  Weekly, monthly, quarterly and yearly reviews - see how you are actually doing
0.37.0   2026-07-17  Telegram alerts are readable now: colour-coded relevance, real formatting, no more wall of text
0.36.0   2026-07-17  The Ideas board can actually save your ideas now - four migrations had never reached production
0.35.0   2026-07-17  The chain explorer: every vertical traced end to end, and the chains are finally deep
0.34.0   2026-07-17  The nightly jobs were failing silently every night - your digest, calendar and fundamentals are fixed
0.33.0   2026-07-17  Product updates and Ideas get the premium glass treatment
0.32.0   2026-07-17  Settings split into three focused pages instead of one long scroll
0.31.0   2026-07-17  Lyra listens to your onboarding: the copilot now tailors itself to how YOU answered
0.30.0   2026-07-17  The floating button gently nudges Feedback into view now and then
0.29.0   2026-07-17  Product Updates gets an Ideas board: suggest features and upvote what we build next
0.28.0   2026-07-17  Clearer notifications: an honest per-device push badge, real Telegram and WhatsApp logos, and sharper alert copy
0.27.0   2026-07-17  Make it yours: a customisable bottom bar, a colourful Explore, cleaner type - and an honest goal bar
0.26.0   2026-07-17  Error monitoring verified live in production - and the setup scaffolding is removed
0.25.0   2026-07-17  Error monitoring: Sentry now catches crashes and server errors in production - optional and off by default
0.24.0   2026-07-17  Your Activity: a private, on-device dashboard of how you use Lyra - time, sessions, AI questions, and a surface heatmap
0.23.0   2026-07-17  Global rate limits: the abuse guard now counts across every serverless instance, not per-instance
0.22.0   2026-07-17  One clean rail and an Explore drawer: the daily-drivers up front, the deep research one tap away
0.21.0   2026-07-17  True orientation: both sides of every name you hold and watch, and a goal target that is your own number
0.20.0   2026-07-17  The goal cockpit: your target, your progress, and the exact moves your money needs - exits first
0.19.1   2026-07-17  Landing polish: the alert-channel pills get their own line
0.19.0   2026-07-17  Quantified upside and honest freshness: the high-upside shortlist finally puts a number on the payoff, the live scanner covers the small caps, and stale boards say so
0.18.0   2026-07-17  Portfolio-aware, honest about capital: no more fantasy $100k account, real small-account costs, and win rates that never masquerade as a track record
0.17.0   2026-07-17  Honest edge and a real trade plan: sizing to your own capital, netting costs against the signal, and never dressing up a guess as history
0.16.0   2026-07-16  The calendar tells the truth and every dialog behaves: live events, a real clock, and one shared focus system
0.15.0   2026-07-16  On the move: fresh IPO data, live-refreshing drawers, and a console that respects your thumb
0.14.0   2026-07-16  Signature onboarding: a branded terminal splash, gate micro-delight, a private commissioning card, and a live nervous-system map
0.13.0   2026-07-16  Your digital trading twin: Lyra now learns your interests, habits, and risk posture - and reflects them back
0.12.0   2026-07-16  The agent harness: every section of the codebase now has an owning maintenance chain, enforced in CI
0.11.2   2026-07-16  Onboarding stays honest: a parity gate + skill chain across the human, in-app, and agent surfaces
0.11.1   2026-07-16  The loop closes: measured outcomes, real digests, follow-up coaching + a console that cannot silently fail
0.11.0   2026-07-16  Security hardening: SSRF fences, tenant isolation, founder-gating
0.10.0   2026-07-16  AI you can measure: quality evals, a learned recovery model, hybrid retrieval, AI-ops
0.9.1    2026-07-16  Review hardening: honest copy, fresh fill prices, smarter doc answers
0.9.0    2026-07-16  Continuous intelligence + a robust agent harness
0.8.0    2026-07-16  Setup Companion, agent onboarding, Redis cache + a knowledge layer
0.7.0    2026-07-16  Replicate it: walkthroughs, /setup agent, Docker/Coolify, full costs
0.6.0    2026-06-27  TradingView Copilot + Pine strategy export
0.5.1    2026-06-20  Brand + UI polish, Find/Graph fixes
0.5.0    2026-06-20  Dogfooding gap-closers
0.4.0    2026-06-18  Currency-safe trades + the Investigation System
0.3.0    2026-06-18  Dogfooding-readiness pass
0.2.0    2026-06-12  Thematic intelligence + research platform
0.1.0    2026-06-08  Initial release

(2485 builds - full per-build highlights in CHANGELOG.md and in-app /whats-new)
```
<!-- BUILD-HISTORY:END -->

</details>

Lyra is for research only. It does not give financial advice or recommend trades.

[MIT license](LICENSE) · [Share Lyra](SHARE.md) · [Walkthroughs](docs/walkthroughs/README.md)
