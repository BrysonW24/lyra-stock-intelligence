import { BookOpen } from 'lucide-react';
import { ScanCoverageLine } from '@/components/ScanCoverageLine';
import { PlainRow } from '@/components/ScreenKit';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { TickerDetail } from '@/components/TickerDetail';
import { TickerNotScanned } from '@/components/TickerNotScanned';
import { NotScannedChart, NotScannedChartLoading } from '@/components/tickers/NotScannedChart';
import { QuestionsOnStock } from '@/components/research/QuestionWaysIn';
import { AskStock, AskStockLoading } from '@/components/tickers/AskStock';
import { ForYourGoal, ForYourGoalLoading, GoalNotRead, SetAGoalRow } from '@/components/goal/ForYourGoal';
import { AheadOrBehind, AheadOrBehindLoading } from '@/components/tickers/AheadOrBehind';
import { AgainstIndustry, AgainstIndustryLoading } from '@/components/tickers/AgainstIndustry';
import { PriceSpreadLoading, PriceSpreadOnPage } from '@/components/tickers/PriceSpreadCard';
import { isCompared } from '@/lib/price-context-live';
import { HowItIsDoing, HowItIsDoingLoading } from '@/components/tickers/HowItIsDoing';
import { closesBefore } from '@/components/tickers/read-doing';
import { ScoreOverTime, ScoreOverTimeLoading } from '@/components/tickers/ScoreOverTime';
import { NewsAgainstUsual } from '@/components/tickers/NewsAgainstUsual';
import { newsCountsOn } from '@/components/tickers/news-page-href';
import { StockTalk } from '@/components/tickers/StockTalk';
import { isCounted } from '@/lib/news/against-usual';
import { YourBookOnName } from '@/components/YourBookOnName';
import { WhatIsNew } from '@/components/tickers/WhatIsNew';
import { WhatItDoes, WhatItDoesLoading } from '@/components/tickers/WhatItDoes';
import { WhereItSits, WhereItSitsLoading } from '@/components/tickers/WhereItSits';
import { SuppliersAndCustomers } from '@/components/tickers/SuppliersAndCustomers';
import { WhoRunsIt, WhoRunsItLoading } from '@/components/tickers/WhoRunsIt';
import { EvidenceLoading } from '@/components/tickers/EvidenceCard';
import { EvidenceOnPage } from '@/components/tickers/EvidenceOnPage';
import { FairValueLoading } from '@/components/tickers/FairValueCard';
import { FairValueOnPage } from '@/components/tickers/FairValueOnPage';
import { MoneyLoading, MoneyOnPage } from '@/components/tickers/MoneyOnPage';
import { priceTime } from '@/lib/ticker-screen';
import { PriceSourceLine } from '@/components/tickers/PriceSourceLine';
import { SourcedSourceLine } from '@/components/tickers/SourcedSourceLine';
import { SourcedWatchTags } from '@/components/tickers/SourcedWatchTags';
import { WatchTags } from '@/components/tickers/WhyOneToWatch';
import { scanReasons } from '@/components/tickers/scan-reasons';
import { readingNudge } from '@/lib/learn-nudges';
import { NameFallCard } from '@/components/portfolio/FallCards';
import { YourPositionCard } from '@/components/tickers/YourPositionCard';
import { nextResultsOnce, nextResultsRow } from '@/components/tickers/next-results';
import { pricePaid } from '@/components/tickers/price-paid';
import { stockRisks } from '@/components/tickers/stock-risks';
import { closesOf, yourPosition } from '@/components/tickers/your-position';
import { TwinCaptureBeacon } from '@/components/twin/TwinCaptureBeacon';
import { readDailyScores } from '@/lib/daily-scores';
import { getDashboardData } from '@/lib/data';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { isKnown } from '@/lib/score-words';
import { getIntelligenceLive } from '@/lib/intelligence-live';
import { readCompanyNews, withCompanyNews } from '@/lib/news/company-news';
import { fairValueOn } from '@/lib/fair-value/on';
import { tradingCurrency } from '@/lib/fx';
import { readSavedGoal } from '@/lib/goal-saved';
import { readGoalSize } from '@/lib/goal-size-read';
import { getAccountLimits } from '@/lib/next-reader';
import { isRetired } from '@/lib/retired-symbols';
import { EODHD_ASX_SOURCE } from '@/lib/market/eodhd-asx';
import { listedByNameOnly } from '@/lib/market/listed-company';
import { lookupMarketQuote } from '@/lib/market/quote';
import { currencyOf } from '@/lib/portfolio-totals';

interface TickerPageProps {
  params: Promise<{
    symbol: string;
  }>;
  searchParams: Promise<{ view?: string }>;
}

/** The tab is named for the stock: "NVDA · Lyra". */
export async function generateMetadata({ params }: TickerPageProps) {
  const { symbol } = await params;
  return { title: decodeURIComponent(symbol).toUpperCase() };
}

// The two responsive slots share one request for this page only.
async function GoalOnStock({ size }: { size: ReturnType<typeof readGoalSize> }) {
  return <ForYourGoal size={await size} />;
}

export default async function TickerPage({ params, searchParams }: TickerPageProps) {
  const { symbol } = await params;
  const { view } = await searchParams;
  // The full setup (chart with every study on) now lives on More about; an old link lands there, open.
  if (view === 'setup') redirect(`/tickers/${encodeURIComponent(decodeURIComponent(symbol))}/more?view=setup`);
  // The engine's own year of daily closes for this name, from the same read that scores it: the price card's last month.
  const history: { series?: DailyPriceSeries } = {};
  const [data, intel, companyNews, savedGoal] = await Promise.all([
    getDashboardData({ symbol: symbol.toUpperCase(), receive: (series) => { history.series = series; } }),
    getIntelligenceLive().catch(() => null),
    readCompanyNews(symbol.toUpperCase()),
    // Beside the page's own reads, so whether there is a goal is known before the page is drawn and nothing moves.
    readSavedGoal(),
  ]);
  const signal = data.signals.find((candidate) => candidate.symbol.toLowerCase() === symbol.toLowerCase()) ?? data.asked;

  // Not a bare 404: a name the user typed but Lyra has not scanned gets an honest destination -
  // "not in the current scan set", plus the names it IS covering - rather than a dead end
  // (the 2026-07-27 audit V3 fix for the autocomplete -> 404 flow).
  // isRetired also knows the names retired by hand, which is all a copy with no database has.
  const retired = (data.retiredSymbols?.includes(symbol.toUpperCase()) ?? false) || (await isRetired(symbol));
  if (!signal || retired) {
    const [quote, listedName] = retired ? [null, null] : await Promise.all([lookupMarketQuote(symbol).catch(() => null), listedByNameOnly(decodeURIComponent(symbol))]);
    // Not in the half-hourly scan, but perhaps scored once a day. A failed scan read is not that, so it is not asked.
    const scores = !retired && data.mode === 'supabase' && !data.unavailable ? await readDailyScores() : [];
    const daily = scores === null ? 'unread' : scores.find((row) => row.symbol === symbol.toUpperCase());
    const asxClose = quote?.valid && quote.source === EODHD_ASX_SOURCE ? quote : null;
    // Three answers, kept apart: a price; a source that answered it has nothing under this symbol (the page says
    // no listing was found); and a read that did not come back, which the lookup gives as not valid without that
    // answer (the browser asks again, and the page claims neither).
    const priceRead = !quote || (!quote.valid && !quote.notFound)
      ? null
      : quote.valid && quote.price != null && !asxClose
        ? { valid: true, price: quote.price, currency: quote.currency, name: quote.name, changePercent: quote.changePercent, asOf: quote.asOf, sessionDate: quote.sessionDate, source: quote.source }
        : { valid: false };
    // The listing the price is for: "VAS" is answered as VAS.AX, and its closes are asked for by that name.
    const priced = quote?.valid && quote.price != null && quote.currency ? { listing: quote.symbol, currency: quote.currency } : null;
    const watched = data.mode === 'supabase' ? data.watchlist.find((row) => row.symbol.toUpperCase() === symbol.toUpperCase()) : undefined;
    return (
      <AppShell data={data}>
        <div data-follows-text>
          <TickerNotScanned
            symbol={symbol}
            retired={retired}
            asxClose={asxClose}
            daily={daily}
            // An ASX close comes with company basics on More about, so nothing is said to be unknown here.
            listedName={asxClose ? null : listedName}
            accountLots={(data.portfolio ?? []).filter((row) => row.symbol.toUpperCase() === symbol.toUpperCase()).map((row) => ({ quantity: row.quantity, averagePrice: row.averagePrice }))}
            priceRead={priceRead}
            examples={data.signals.slice(0, 6).map((s) => ({ symbol: s.symbol, companyName: s.companyName }))}
            coverage={<ScanCoverageLine data={data} />}
            chart={priced ? (
              <Suspense fallback={<NotScannedChartLoading />}>
                <NotScannedChart
                  symbol={priced.listing}
                  currency={priced.currency}
                  solo={data.mode === 'solo'}
                  accountLevel={watched && !watched.levelUnchecked ? watched.targetBuyZone ?? undefined : undefined}
                  paid={data.mode === 'supabase' ? pricePaid(data.portfolio ?? [], symbol, priced.currency) : null}
                />
              </Suspense>
            ) : undefined}
            doing={priced ? (
              <Suspense fallback={<HowItIsDoingLoading />}>
                <HowItIsDoing symbol={priced.listing} rowsShown={false} />
              </Suspense>
            ) : undefined}
          />
        </div>
      </AppShell>
    );
  }

  const watch = data.watchlist.find((row) => row.symbol.toUpperCase() === signal.symbol.toUpperCase());
  const scan = scanReasons(signal, data.mode === 'solo');
  const reading = readingNudge(scan);
  const held = data.portfolio.filter((h) => h.symbol.toUpperCase() === signal.symbol.toUpperCase());
  // An account's holdings arrive priced, so the card can draw their figures. A browser with no database, and
  // a visitor's, keeps its lots on the device, unpriced and with their splits unread: it has the plain sentence for now.
  const position = data.mode === 'supabase' ? yourPosition(held, signal.symbol, { signal, closes: closesOf(history.series, signal) }) : null;
  const bookSentence = <YourBookOnName symbol={signal.symbol} mode={data.mode} lookAround={data.lookAround === true} heldLots={position ? 0 : held.length} watching={Boolean(watch)} />;

  // Read before the page is drawn, so nothing under the price moves. The limits are read only for a name the reader holds.
  const account = data.mode === 'supabase' && data.lookAround !== true;
  // The next results day only for a name the reader holds or watches: for any other it stays in "How it makes money".
  const mine = data.mode === 'supabase' && !data.unavailable && signal.sample !== true && (held.length > 0 || Boolean(watch));
  const [limits, results] = await Promise.all([
    account && held.length > 0 ? getAccountLimits() : null,
    mine && tradingCurrency(signal.symbol) === 'USD' ? nextResultsOnce(signal.symbol) : undefined,
  ]);
  // A browser with no account reads the same year of closes, so it gets the line on the price; a sample row has none.
  const risks = data.mode !== 'demo' && signal.sample !== true
    ? stockRisks({
        symbol: signal.symbol, holdings: account ? data.portfolio : [], limits, fx: data.fx ?? null, baseCurrency: data.baseCurrency ?? null,
        unavailable: data.unavailable === true, prices: history.series ?? null, now: new Date(),
      })
    : undefined;

  // "In the news" with its count, read before the page is drawn for the same reason. While it is switched off, or where a
  // name is not counted, this is nothing and the page has the two cards it had: News this week and the headlines.
  const newsTalk = newsCountsOn() && data.mode === 'supabase' && signal.sample !== true && tradingCurrency(signal.symbol) === 'USD' ? await StockTalk({ symbol: signal.symbol }) : null;
  // News this week is read before the page is drawn (one small read, kept for the request), so what is below it
  // never moves: a name with nothing counted has no card and no waiting shape. A sample row is not a real name's read.
  const newsUsual = !newsTalk && data.mode === 'supabase' && signal.sample !== true && isCounted(signal.symbol) ? await NewsAgainstUsual({ symbol: signal.symbol }) : undefined;

  return (
    <AppShell data={data}>
      <div data-follows-text className="space-y-3 pb-28 xl:pb-6">
        <TwinCaptureBeacon eventType="ticker_open" entityType="ticker" entityId={signal.symbol} meta={{ stage: signal.status }} />
        <TickerDetail
          signal={signal}
          watching={Boolean(watch)}
          // Portfolio shows the trade check beside an account's holdings, so the link is offered only when there is one.
          tradeCheck={data.mode === 'supabase' && data.lookAround !== true && data.portfolio.length > 0}
          series={history.series}
          // Not waited for: the chart opens on a month, and its year takes its first close when this arrives.
          earlier={history.series && signal.sample !== true ? closesBefore(signal.symbol, history.series) : undefined}
          risks={risks}
          // A goal belongs to an account, and a made-up row means nothing for one.
          goal={
            // Nor does an old price, or the band of a score that is not shown.
            !account || signal.sample === true || signal.late || data.unavailable ? undefined : savedGoal.state === 'saved' ? (
              <Suspense fallback={<ForYourGoalLoading />}>
                <GoalOnStock size={readGoalSize({ symbol: signal.symbol, status: String(signal.status), goal: savedGoal.goal, data, prices: history.series ?? null })} />
              </Suspense>
            ) : savedGoal.state === 'none' ? (
              <SetAGoalRow />
            ) : savedGoal.state === 'unread' ? (
              <GoalNotRead />
            ) : undefined
          }
          chartLevel={data.mode === 'supabase' && watch && !watch.levelUnchecked ? watch.targetBuyZone ?? undefined : undefined}
          paid={data.mode === 'supabase' ? pricePaid(held, signal.symbol, history.series?.currency) : null}
          position={position ? <YourPositionCard symbol={signal.symbol} position={position} /> : undefined}
          results={nextResultsRow(results, null)}
          yours={data.mode === 'supabase' && (held.length > 0 || Boolean(watch))}
          // With a position the card says what is held, and the sentence under it is left to the watch rule.
          book={
            <>
              {position ? (
                <div data-book-cards className="grid gap-[12px]">
                  {/* A phone has it under the price instead: one copy is always hidden. */}
                  <div data-laptop-copy className="min-w-0 max-lg:hidden"><YourPositionCard symbol={signal.symbol} position={position} /></div>
                  <NameFallCard symbol={signal.symbol} currency={currencyOf(held[0]!)} account />
                  {bookSentence}
                </div>
              ) : (
                bookSentence
              )}
              {signal.sample ? null : <QuestionsOnStock symbol={signal.symbol} score={signal.sample ? null : signal.score} scoreDay={signal.scoredDay} />}
            </>
          }
          // From stored rows about every scanned company, shared by all readers. A sample row has no evidence behind it.
          evidence={
            data.mode === 'supabase' && signal.sample !== true && !data.unavailable ? (
              <Suspense fallback={<EvidenceLoading />}>
                <EvidenceOnPage symbol={signal.symbol} />
              </Suspense>
            ) : undefined
          }
          // The stored sentence from its annual report, and its accounts from the SEC: a sample row is not a real company's read.
          whatItDoes={
            data.mode === 'supabase' && signal.sample !== true ? (
              // An ASX company seldom has a sentence yet, so its card isn't promised while the read is out.
              <Suspense fallback={tradingCurrency(signal.symbol) === 'USD' ? <WhatItDoesLoading /> : null}>
                <WhatItDoes symbol={signal.symbol} />
              </Suspense>
            ) : undefined
          }
          // US filings only: an ASX name has neither card, so it has no loading card either.
          whoRunsIt={
            data.mode === 'supabase' && signal.sample !== true && tradingCurrency(signal.symbol) === 'USD' ? (
              <Suspense fallback={<WhoRunsItLoading />}>
                <WhoRunsIt symbol={signal.symbol} companyName={signal.companyName} />
              </Suspense>
            ) : undefined
          }
          whereItSits={
            data.mode === 'supabase' && signal.sample !== true && tradingCurrency(signal.symbol) === 'USD' ? (
              <Suspense fallback={<WhereItSitsLoading />}>
                <WhereItSits symbol={signal.symbol} exchange={signal.exchange} tickers={data.tickers} signals={data.signals} />
              </Suspense>
            ) : undefined
          }
          // From the checked records in the build, so there is no read to wait for. A sample row is not a real company's read.
          supply={data.mode !== 'demo' && signal.sample !== true ? <SuppliersAndCustomers symbol={signal.symbol} companyName={signal.companyName} /> : undefined}
          // Off unless its switch is on. An ASX name has the card too, to say why there is no range, and reads nothing for it.
          fairValue={
            fairValueOn() && data.mode === 'supabase' && signal.sample !== true ? (
              <Suspense fallback={tradingCurrency(signal.symbol) === 'USD' ? <FairValueLoading /> : null}>
                <FairValueOnPage symbol={signal.symbol} name={signal.companyName} signals={data.signals} />
              </Suspense>
            ) : undefined
          }
          // Only the names compared with each other have it, so nothing holds its place for any other.
          priceSpread={
            data.mode === 'supabase' && signal.sample !== true && isCompared(signal.symbol) ? (
              <Suspense fallback={<PriceSpreadLoading />}>
                <PriceSpreadOnPage symbol={signal.symbol} />
              </Suspense>
            ) : undefined
          }
          money={
            data.mode === 'supabase' && signal.sample !== true && tradingCurrency(signal.symbol) === 'USD' ? (
              <Suspense fallback={<MoneyLoading />}>
                <MoneyOnPage symbol={signal.symbol} price={{ price: signal.close, stamp: signal.lastUpdated, symbol: signal.symbol, priceDay: signal.priceDay, priceFinal: signal.priceFinal }} />
              </Suspense>
            ) : undefined
          }
          // Worked out from the closes the name is scored from, already read for this page. A sample row has none.
          // With no score there is a card only for a name too new to have one, so nothing holds its place.
          scoreLine={
            data.mode !== 'demo' && signal.sample !== true ? (
              <Suspense fallback={isKnown(signal.score) ? <ScoreOverTimeLoading /> : null}>
                <ScoreOverTime symbol={signal.symbol} today={isKnown(signal.score) ? signal.score : null} edges={data.thresholds} />
              </Suspense>
            ) : undefined
          }
          // A sample row has no real closes to draw, so the card is left out there.
          doing={
            data.mode !== 'demo' && signal.sample !== true ? (
              <>
                <Suspense fallback={<HowItIsDoingLoading />}>
                  <HowItIsDoing symbol={signal.symbol} rowsShown={data.mode === 'supabase'} />
                </Suspense>
                {data.mode === 'supabase' ? (
                  <Suspense fallback={<AgainstIndustryLoading />}>
                    <AgainstIndustry symbol={signal.symbol} tickers={data.tickers} signals={data.signals} />
                  </Suspense>
                ) : null}
                <Suspense fallback={<AheadOrBehindLoading />}>
                  <AheadOrBehind symbol={signal.symbol} />
                </Suspense>
              </>
            ) : undefined
          }
          // Counted from the settled feeds' stored days, and read before the page is drawn: see `newsUsual` above.
          newsUsual={newsUsual}
          newsTalk={newsTalk ?? undefined}
          // Read from the stored filings and awards once the page is open, so the page never waits on it. A sample
          // row is not a real name's read, and a copy with no database has nothing stored.
          whatIsNew={
            data.mode === 'supabase' && signal.sample !== true ? (
              <Suspense fallback={null}>
                <WhatIsNew symbol={signal.symbol} />
              </Suspense>
            ) : undefined
          }
          // The same read, once a page: the scan's own reasons show at once, and a contract or a purchase joins them.
          lesson={reading ? <PlainRow icon={BookOpen} group="learn" chevron {...reading} /> : undefined}
          watchTags={
            data.mode === 'supabase' && scan.length > 0 ? (
              <Suspense fallback={<WatchTags scan={scan} />}>
                <SourcedWatchTags symbol={signal.symbol} scan={scan} />
              </Suspense>
            ) : undefined
          }
          // The same read again: which question the card can ask depends on whether results are held for this name.
          ask={
            data.mode === 'supabase' && signal.sample !== true ? (
              <Suspense fallback={<AskStockLoading />}>
                <AskStock symbol={signal.symbol} mode={data.mode} reasons={scan.length > 0} />
              </Suspense>
            ) : undefined
          }
          // The same read again: the prices' source shows at once, and the rows' own sources join it.
          sourceLine={
            data.mode === 'supabase' && signal.sample !== true ? (
              <Suspense fallback={<PriceSourceLine {...priceTime(signal, data.mode)} />}>
                <SourcedSourceLine symbol={signal.symbol} {...priceTime(signal, data.mode)} />
              </Suspense>
            ) : undefined
          }
          intel={{
            // A sample row or a copy with no account is not a real name's read, so it takes the shared feed alone.
            ...withCompanyNews(signal.symbol, intel, data.mode === 'supabase' && signal.sample !== true ? companyNews : null),
            pageMode: data.mode,
          }}
        />
      </div>
    </AppShell>
  );
}
