import { bookTotals } from '@/lib/portfolio-totals';
import { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { DailyBriefCard } from '@/components/DailyBriefCard';
import { MarketStoryCard } from '@/components/market-story/MarketStoryCard';
import { SimpleCheckNext } from '@/components/simple/SimpleCheckNext';
import { PrimeSetupsBoard } from '@/components/PrimeSetupsBoard';
import { NextForYou } from '@/components/simple/NextForYou';
import { QuestionsOnHome } from '@/components/research/QuestionWaysIn';
import { getNextReader } from '@/lib/next-reader';
import { SimpleNotLoaded } from '@/components/simple/SimpleNotLoaded';
import { CatalystCountdown } from '@/components/CatalystCountdown';
import { HomeEveningBriefing } from '@/components/simple/SimpleEveningBriefing';
import { getCalendarEventsLive } from '@/lib/calendar-live';
import { SimpleNearLevels } from '@/components/simple/SimpleNearLevels';
import { SimpleHoldings } from '@/components/simple/SimpleHoldings';
import { AlertsMutedNotice } from '@/components/simple/AlertsMutedNotice';
import { GoneNotice } from '@/components/simple/GoneNotice';
import { goneToTell } from '@/lib/gone-told';
import { GettingStartedBanner, WhenNoTopRow } from '@/components/GettingStartedBanner';
import { ProductTour } from '@/components/ProductTour';
import { FeedbackCard } from '@/components/feedback/FeedbackCard';
import { issuesAreOn } from '@/lib/feedback';
import { MarketContextStrip } from '@/components/MarketContextStrip';
import { MacroTapeLoader, MacroTapePending } from '@/components/MacroTape';
import { homeWait } from '@/components/home-wait';
import { IntelligenceTicker } from '@/components/IntelligenceTicker';
import { SimpleSignals } from '@/components/simple/SimpleSignals';
import { PracticeOnDevice } from '@/components/simple/PracticeOnDevice';
import { SimplePractice } from '@/components/simple/SimplePractice';
import { SimpleAsk } from '@/components/simple/SimpleAsk';
import { SimpleLesson } from '@/components/simple/SimpleLesson';
import { largestPastLimit } from '@/lib/today';
import { SimpleDateWeather } from '@/components/simple/SimpleDateWeather';
import { SimpleEvents } from '@/components/simple/SimpleEvents';
import { SimpleScores } from '@/components/simple/SimpleScores';
import { CommandLayout, type CommandSectionNode } from '@/components/CommandLayout';
import { HomeDate } from '@/components/HomeDate';
import { SimpleGoal } from '@/components/simple/SimpleGoal';
import { computeGoalProgress } from '@/lib/goal';
import { goalCardPlan, leftOutNote, noneCounted } from '@/lib/goal-now';
import { watchSize } from '@/lib/goal-size';
import { figureNotRead, goalState } from '@/lib/first-goal';
import { readSavedGoal } from '@/lib/goal-saved';
import { readGoalMonths } from '@/lib/goal-months-read';
import { readGoalColour } from '@/lib/goal-colour-read';
import { GOAL_CARD_TRADES_KEPT } from '@/lib/goal-next-idea';
import { readHomeIdea } from '@/lib/loop/home-idea';
import { FirstGoalCard } from '@/components/goal/FirstGoalCard';
import { GoalNextIdea } from '@/components/goal/GoalNextIdea';
import { localDayIso } from '@/lib/local-day';
import { computePortfolioActions } from '@/lib/portfolio-actions';
import { directCallsAllowed } from '@/lib/ai/recommend/levels';
import { after } from 'next/server';
import { callsFrom, recordCalls } from '@/lib/calls/record';
import { createSupabaseServiceClient, getSessionUser } from '@/lib/supabase/server';
import { getIntelligenceLive } from '@/lib/intelligence-live';
import { getUserConstraints } from '@/lib/ai/user-context';
import { cookies } from 'next/headers';
import { HOME_WIDE_COOKIE, parseHomeWide } from '@/lib/home-width';
import { getDashboardData, getSampleBook, getSampleWatchlist } from '@/lib/data';
import { TOUR_BOOK_COOKIE, TOUR_NAMES_COOKIE, tourShown } from '@/lib/looking-around';
import { TourHomeBook, TourHomeDate, TourHomeFoot, TourHomeMoved, TourHomeNext, TourHomeSwitch, TourHomeWatching } from '@/components/simple/TourHome';
import { getMarketContextLive } from '@/lib/market-context-live';
import { getSetupStatus } from '@/lib/setup-status';
import { onTourNow } from '@/lib/looking-around-server';
import { whyNotTry } from '@/lib/trading/can-try';
import { getPaperAccountSummaryAuthAware } from '@/lib/trading/paper-account-repo';
import { CurrencyNotSet } from '@/components/CurrencyNotSet';
import { DataUnavailable } from '@/components/DataUnavailable';
import { SoloCommandLayout } from '@/components/SoloCommandLayout';
import { HomeFootLink, homeWidgets } from '@/components/simple/SimpleHome';
import { SimpleSetups } from '@/components/simple/SimpleSetups';
import { SimpleSetupsLines } from '@/components/simple/SimpleSetupsLines';
import { readHomeWatchReasons } from '@/components/simple/read-watch-reasons';
import { readPlaces } from '@/lib/research/places-read';
import { TalkedAbout, withTalk } from '@/components/simple/TalkedAbout';
import { newsCountsOn } from '@/components/tickers/news-page-href';
import { readTalkedToday } from '@/lib/news/read-talk';
import { SimpleComingUp } from '@/components/simple/SimpleComingUp';
import { SimpleAlerts } from '@/components/simple/SimpleAlerts';
import { TelegramOffer } from '@/components/simple/TelegramOffer';
import { homeGradientHolder } from '@/lib/home-gradient';
import { getHomeAccount } from '@/lib/home-account';
import { SimpleEconomyLoader, SimpleEconomyPending } from '@/components/simple/SimpleEconomy';
import { MarketMapLoader } from '@/components/market/MarketMapLoader';
import { MarketMapPending } from '@/components/market/MarketMapCard';
import { SimpleNewThisWeek, SimpleNewThisWeekLoader } from '@/components/simple/SimpleNewThisWeek';
import { SimpleThemesLoader, SimpleThemesPending } from '@/components/simple/SimpleThemes';
import { MoodRowStreamed } from '@/components/market-mood/MoodRow';
import { HomeMarkets } from '@/components/simple/SimpleMarkets';
import { governmentBackedCount } from '@/lib/small-cap-lifecycle';
import { leadingThemes } from '@/lib/world-radar';

export const metadata = { title: { absolute: 'Home · Lyra' } };

/** A reader with a goal has the goal card on Home, right under Your portfolio, until they choose otherwise (founder, 24 and 27 Dec 2026). */
const GOAL_ON_HOME = ['goal-cockpit'] as const;

const NEEDS_DASHBOARD = new Set([
  'goal-cockpit', 'scores', 'daily-brief', 'next-best', 'prime', 'holdings', 'signals',
  'watchlist',
]);

/**
 * HOME - one screen for everyone, made of widgets (founder, 2026-12-13: "bring it all back...
 * give the user the power to customize with what they want"). The Simple and Full switch no
 * longer changes Home: the calm cards and the command centre's boards are all widgets here, a
 * few on by default, the rest one tap away in Customise. The order they are built in below is
 * the default order; which are on before the reader has chosen lives in `HOME_WIDGETS`.
 */
// The argument itself is required: Next's generated PageProps check refuses an optional one (only tsc in the build sees it).
export default async function OverviewPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  // "/?goal=1" (the goal-pace action and the /goal reply on Telegram) asks for the goal panel, which
  // is off by default: it is drawn first for this visit, and the reader's own layout is left alone.
  const asked = (await searchParams)?.goal === '1' ? { id: 'goal-cockpit', missing: 'Your goal could not load' } : undefined;
  const soloMode = !(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
  // These reads are independent - fetch them concurrently instead of one-after-another
  // so the server render waits on the slowest, not the sum. Each is timed, and the wait goes to the log (home-wait.ts).
  const wait = homeWait();
  const dashboard = getDashboardData();
  const goalRead = readSavedGoal();
  const money = getUserConstraints().catch(() => null);
  // Only a visitor on Look around has these: their Home opens on the sample. The read starts as soon as the lists say it is a visitor,
  // beside the other reads. Read after them all, it added its whole time to a visitor's wait: 0.6 to 0.8 seconds on the live build (1 Jan 2027).
  const sample = dashboard.then((read) => (read.lookAround ? wait.read('sample', Promise.all([getSampleBook().catch(() => null), getSampleWatchlist().catch(() => null)])) : null));
  const [data, marketContext, setupStatus, paperAccount, constraints, calendar, intel, user, account, savedGoal, next, sourcedReasons, goalMonths, goalColour, homeIdea, talked, sampleRead] = await Promise.all([
    wait.read('lists', dashboard),
    wait.read('markets', getMarketContextLive()),
    wait.read('setup', getSetupStatus()),
    // With no accounts it is kept in the reader's own browser, and PracticeOnDevice reads it there.
    soloMode ? null : wait.read('practice', getPaperAccountSummaryAuthAware()),
    wait.read('money', money),
    // Live calendar feeds the countdown hero (RBA/FOMC/IPO/earnings). Degrades to the
    // sample set inside getCalendarEventsLive; a hard failure just means no live moments.
    wait.read('calendar', getCalendarEventsLive().catch(() => null)),
    // Live news feeds the orientation + holdings intel; source 'sample' means the bundled
    // demo feed, which may only render on the demo tour - never against a real book.
    wait.read('news', getIntelligenceLive().catch(() => null)),
    wait.read('who', getSessionUser().catch(() => null)),
    wait.read('account', getHomeAccount()),
    wait.read('goal', goalRead),
    wait.read('next', getNextReader()),
    // The contracts and insider purchases behind Ones to watch. Read before the page is drawn, so no row grows later.
    wait.read('reasons', dashboard.then((read) => readHomeWatchReasons(read))),
    // What the reader said about their monthly amount, so the goal card's one question is in the page as drawn.
    wait.read('goal months', readGoalMonths()),
    // Amber or red in the goal card, read before the page is drawn so the card holds still. Only for a reader's own book with a goal saved.
    // It starts as soon as the holdings and the goal are read, with the day's rate that read carries (the one the totals use): the sales and the closes do not wait for the settings.
    wait.read('goal colour', Promise.all([dashboard, goalRead]).then(([read, saved]) =>
      saved.state === 'saved' && read.mode === 'supabase' && !read.unavailable ? readGoalColour({ holdings: read.portfolio, fx: read.fx ?? null, baseCurrency: money.then((own) => own?.baseCurrency ?? null), today: localDayIso(new Date()) }) : null,
    )),
    // The goal card's one idea, by the rule Test an idea uses. Read before the page is drawn, inside Home's own wait, and only for a reader with a goal.
    wait.read('idea', goalRead.then((saved) => (saved.state === 'saved' ? readHomeIdea(Date.now()) : null))),
    // The names talked about more than usual, for their own card and one reason under Ones to watch. Switched off, nothing is read.
    newsCountsOn() ? wait.read('talked', dashboard.then((read) => (read.mode === 'supabase' && !read.unavailable ? readTalkedToday() : null))) : null,
    sample,
  ]);
  const watchReasons = withTalk(sourcedReasons, talked);
  const [sampleBook, sampleNames] = sampleRead ?? [null, null];
  // The app's frame reads cookies on every page it draws, so this makes no page slower.
  const jar = await cookies();
  const tour = tourShown(sampleBook ? jar.get(TOUR_BOOK_COOKIE)?.value : undefined);
  const tourNames = tourShown(sampleBook ? jar.get(TOUR_NAMES_COOKIE)?.value : undefined);
  const startWide = parseHomeWide(jar.get(HOME_WIDE_COOKIE)?.value);

  // Goal cockpit inputs: standing (equity = holdings + cash), return basis, and the risk/goal profile
  // that personalises the action thresholds. Deterministic; safe in demo (constraints null -> cash 0).
  // One total in the base currency (other currencies converted at the day's rate, said beside it); priced holdings only.
  // A reader who saved no currency has none: it is said on the page, never filled in as US dollars, and their cash is left out.
  const baseCurrency = constraints?.baseCurrency ?? null;
  const cashAvailable = typeof constraints?.cashAvailable === 'number' && baseCurrency !== null ? constraints.cashAvailable : 0;
  // One that could not be read is said as that, not as "not set". When the whole read failed, the notice above the page says so.
  const currencyNotice = constraints?.unread
    ? !data.unavailable && <DataUnavailable what="your cash and currency" />
    : baseCurrency === null && <CurrencyNotSet holdings={data.portfolio} hasCash={(constraints?.cashAvailable ?? 0) > 0} />;
  // The same day's rate as the first card's total (`data.fx`), so the two figures on this page agree.
  const book = bookTotals(data.portfolio, baseCurrency, cashAvailable, data.fx ?? null);
  const inBase = book.currency === baseCurrency;
  const goalCurrency = savedGoal.state === 'saved' ? savedGoal.goal.currency : baseCurrency;
  const equity = book.value + cashAvailable;
  // A priced subtotal still belongs on Home. Only a complete balance can place the reader on their goal path.
  const accountBook = data.mode === 'supabase' && data.portfolio.length > 0;
  const cashUnknown = accountBook && (baseCurrency === null || constraints?.unread === true || !Number.isFinite(constraints?.cashAvailable));
  const incomplete = accountBook && (cashUnknown || data.unavailable === true || !(book.whole ?? !book.note));
  const sharesOnly = cashUnknown && setupStatus.signedIn && !data.unavailable && !constraints?.unread
    && baseCurrency !== null && constraints?.cashAvailable === null && book.valued.length > 0;
  const uncounted = noneCounted(data.portfolio, book);
  const bookNote = [leftOutNote(book.note, uncounted), book.gainNote].filter(Boolean).join('. ');
  const totalsNote = [sharesOnly && 'Shares only.', sharesOnly && 'No cash balance saved.', bookNote].filter(Boolean).join(' ') || null;
  // A goal that could not be read is never "no goal", nor is it when only the older dollar figure, kept with the
  // reader's settings, could not be. While the goal is unread that figure is not drawn as the goal either: it may differ.
  const figureUnread = figureNotRead(constraints);
  const goalUnread = data.mode === 'supabase' && !data.unavailable && (savedGoal.state === 'unread' || (savedGoal.state === 'none' && figureUnread));
  const goalTarget = goalUnread ? null : (constraints?.goalTargetAmount ?? null);
  const goal = computeGoalProgress({
    equity,
    investedBasis: book.cost,
    uncostedValue: book.uncostedValue,
    noReturn: book.noGain,
    returnDoubted: book.doubted,
    // This card writes its figures in whole dollars, so its sentences do.
    wholeMoney: true,
    currency: book.currency,
    cashAvailable,
    monthlyContribution: inBase ? (constraints?.monthlyContribution ?? null) : null,
    // A goal set before the account's currency changed is still in the old one: its figure is never read as the new one.
    targetAmount: inBase && goalCurrency === baseCurrency ? goalTarget : null,
    primaryGoal: constraints?.primaryGoal ?? null,
  });
  const direct = directCallsAllowed({ email: user?.email, solo: soloMode });
  const portfolioActions = computePortfolioActions({
    holdings: data.portfolio,
    cashAvailable: incomplete ? null : cashAvailable,
    equity: incomplete ? null : equity,
    riskComfort: constraints?.riskComfort ?? null,
    maxPositionPct: constraints?.maxPositionSizePct ?? null,
    // Only a reader who can set a target is sent to the goal panel about it.
    goalBehind: !incomplete && goal.pace === 'behind' && setupStatus.signedIn,
    direct,
  });
  // The owner's own direct calls are kept so how they turned out can be measured (rows 287, 288).
  // After the response, from a live book only; nothing on this page depends on it.
  if (direct && user && data.mode !== 'demo' && !data.unavailable) {
    const made = callsFrom(portfolioActions, data.portfolio);
    after(() => recordCalls(createSupabaseServiceClient(), user.id, made).then(() => {}));
  }
  // Honesty rule (2026-08-11 audit): LIVE news reaches the news tape; the bundled sample feed only
  // on the demo tour - fabricated headlines never touch a real holding.
  const intelIsLive = intel?.source === 'live';
  const orientationNews = intelIsLive || data.mode === 'demo' ? (intel?.feed ?? []) : [];
  // Ones to watch against the reader's own limit: only for a goal of their own, and never on a total that leaves something out.
  const ownSize = !incomplete && data.mode === 'supabase' && !data.unavailable && savedGoal.state === 'saved' && inBase
    ? watchSize({ cash: cashAvailable, total: equity, currency: book.currency, whole: book.whole ?? !book.note, maxPositionPct: constraints?.maxPositionSizePct ?? null })
    : null;
  const cockpitEmpty = data.portfolio.length === 0 && cashAvailable <= 0;
  // The reader's own plan. A goal that could not be read leaves the card as it was, never "no goal".
  const goalPlan = goalCardPlan({ saved: savedGoal, cashUnknown, live: data.mode === 'supabase' && !data.unavailable, baseCurrency, bookCurrency: book.currency, equity: cockpitEmpty ? null : equity, note: book.note, whole: book.whole, uncounted, today: localDayIso(new Date()), months: goalMonths, colour: goalColour });
  // The same rule for the calendar: stored dates, or sample ones on the marked demo only. Null means it was not
  // read or holds no dates, and then no card says who reports today or that nobody does.
  const reportDates = calendar && !calendar.unavailable && calendar.events.length > 0 && (calendar.source === 'live' || data.mode === 'demo') ? calendar.events : null;
  // The way to a first goal, under Your portfolio until one is saved. Never where a goal could not be read, and not beside
  // the goal panel a link asked for, which says the same. Someone signed out is told on Home's one account line.
  const ownGoal = goalState({ saved: savedGoal, money: constraints, solo: soloMode }).state;
  const firstGoal = data.mode === 'supabase' && !asked && (ownGoal === 'none' || ownGoal === 'signed_out') ? ownGoal : null;
  // The setup row lists the goal among its steps, except where the card under Your portfolio offers it: Home asks once.
  const setupWithGoal = setupStatus.signedIn && !goalUnread && firstGoal !== 'none' && (savedGoal.state === 'none' || savedGoal.state === 'saved') ? { ...setupStatus, goal: savedGoal.state } : setupStatus;
  // Not waited for: the card is drawn with its scores and each name's place joins them.
  const places = data.mode === 'supabase' && !data.unavailable ? readPlaces() : undefined;
  const calm = new Map(
    homeWidgets({
      data,
      governmentBacked: governmentBackedCount(),
      leadingThemes: leadingThemes(),
      setupStatus: setupWithGoal,
      market: marketContext,
      economySlot: (
        <Suspense fallback={<SimpleEconomyPending />}>
          <SimpleEconomyLoader />
        </Suspense>
      ),
      comingUpSlot: <SimpleComingUp data={data} events={calendar?.events ?? []} source={calendar?.source ?? 'sample'} unavailable={!calendar || Boolean(calendar.unavailable)} />,
      // The card is drawn at once without its small lines; they join it when the 30 days of closes are read.
      setupsSlot: (
        <Suspense fallback={<SimpleSetups data={data} sourced={watchReasons.bySymbol} size={ownSize} places={places} />}>
          <SimpleSetupsLines data={data} sourced={watchReasons.bySymbol} size={ownSize} places={places} />
        </Suspense>
      ),
    }).map((widget) => [widget.id, widget]),
  );
  const calmWidget = (id: string): CommandSectionNode => calm.get(id) ?? { id, node: null };

  // The goal card ends on one idea to try, for a signed-in reader with a goal and their own book.
  const nextIdea = savedGoal.state === 'saved' && setupStatus.signedIn && data.mode === 'supabase' && data.lookAround !== true ? homeIdea : null;
  const nextName = nextIdea?.state === 'idea' ? nextIdea.idea.symbol : null;
  // A scan that could not be read says nothing about whether it can be tried: the sheet asks again.
  const cannotTry = nextName && !data.unavailable ? whyNotTry(data.signals.find((row) => row.symbol === nextName), nextName, new Date()) : null;
  const goalMet = !incomplete && savedGoal.state === 'saved' && savedGoal.goal.kind === 'amount' && savedGoal.goal.currency === book.currency && !uncounted && equity >= savedGoal.goal.targetValue;

  // One gradient button on Home: the first day's setup row, else the first goal, else Connect Telegram while it is offered.
  const gradientHolder = homeGradientHolder(setupStatus, Boolean(user) && !soloMode && account.telegramConnected === false, firstGoal === 'none');

  const nextShared = {
    reader: next.reader,
    away: next.away,
    nowIso: new Date().toISOString(),
    events: calendar?.events ?? [],
    calendarSource: calendar?.source ?? ('sample' as const),
    calendarUnavailable: !calendar || Boolean(calendar.unavailable),
  };

  // The order here is the DEFAULT order; the reader reorders, adds and removes in Customise.
  // First the widgets that are on before the reader has chosen, then the ones that wait there.
  const sections: CommandSectionNode[] = [
    // Your own money first, then what needs you, then the opportunities, then the market (founder, 24 Dec; Lyra-comms, 25 Dec).
    sampleBook ? { id: 'book', node: <TourHomeBook data={data} sample={sampleBook} market={marketContext} start={tour} /> } : calmWidget('book'),
    // Right under Your portfolio, where the way to a first goal was (first-goal-v3.html). Off until there is a goal.
    { id: 'goal-cockpit', node: <>{currencyNotice}<SimpleGoal incomplete={incomplete} uncounted={uncounted} goal={goal} actions={portfolioActions} currency={book.currency} bookValue={book.value} cash={cashAvailable} totalsNote={totalsNote} currentTarget={goalTarget} accountCurrency={baseCurrency} goalCurrency={goalCurrency} canSetTarget={setupStatus.signedIn} noTarget={setupStatus.signedIn || goalUnread ? undefined : 'signed-out'} isEmptyState={cockpitEmpty} noHoldings={data.portfolio.length === 0} editing={Boolean(asked)} sample={data.mode === 'demo'} plan={goalPlan} goalUnread={goalUnread} cashUnread={Boolean(constraints?.unread)} next={nextIdea ? <GoalNextIdea read={nextIdea} reached={goalMet} trying={paperAccount ? paperAccount.positions.some(({ symbol }) => symbol === nextName) : null} cannotTry={cannotTry} twoTaps={GOAL_CARD_TRADES_KEPT} /> : null} /></> },
    {
      id: 'needs-you',
      node: (
        <>
          {currencyNotice}
          {sampleBook ? <TourHomeNext data={data} {...nextShared} start={tour} /> : (
            <NextForYou
              {...nextShared}
              place={data.mode === 'demo' ? 'sample' : user ? 'account' : 'visitor'}
              mode={data.mode}
              unavailable={data.unavailable}
              holdings={data.portfolio}
              watchlist={data.watchlist}
              watchedSymbols={data.watchlist.map((row) => row.symbol)}
              signals={data.signals}
              fx={data.fx}
              baseCurrency={baseCurrency}
              riskComfort={next.limits?.riskComfort ?? null}
              maxPositionPct={next.limits?.maxPositionPct ?? null}
              limitsUnread={Boolean(user) && next.limits === null}
              checkIns={next.checkIns}
              account={{ telegramConnected: account.telegramConnected, setupDone: next.setupDone, failedMessage: next.failedMessage, testResults: next.testResults }}
            />
          )}
          {/* Only a copy that stores filings and headlines has anything new to find. */}
          {sampleBook || data.mode !== 'supabase' ? null : <QuestionsOnHome signals={data.unavailable ? null : data.signals} />}
        </>
      ),
    },
    // The opportunities come after what needs you and ahead of the market (Lyra-comms, 25 Dec): third on a phone.
    // On a laptop the first row is still the two cards above, the tapes run across under it, and this card heads the left stack.
    calmWidget('setups'),
    // Straight after Ones to watch, as news-coverage-v3.html places it. Customise lists it only where a count can be read.
    ...(newsCountsOn() && data.mode === 'supabase' ? [{ id: 'talked-about', node: talked ? <TalkedAbout talked={talked} data={data} /> : null }] : []),
    { id: 'markets-tape', node: <MarketContextStrip data={marketContext} /> },
    // Lyra's own scan only: Solo and the sample have no company values to size it by, and before a first scan there is
    // nothing to draw. Home never waits on its read.
    {
      id: 'market-map',
      node: data.mode === 'supabase' && (data.unavailable || data.signals.length > 0) ? (
        <Suspense fallback={<MarketMapPending />}>
          <MarketMapLoader data={data} />
        </Suspense>
      ) : null,
    },
    // Under the markets, as home-v3.html has it; on a laptop it sits under the book. Only for someone who owns something.
    sampleBook ? { id: 'moved', node: <TourHomeMoved data={data} start={tour} /> } : calmWidget('moved'),
    sampleBook && sampleNames ? { id: 'watching', node: <TourHomeWatching data={data} sample={sampleNames} start={tourNames} /> } : calmWidget('watching'),
    // A public scan may be available even when the reader has no account.
    { id: 'telegram', node: user && !soloMode ? <TelegramOffer connected={account.telegramConnected} summary={account.telegramSummary} primary={gradientHolder !== 'setup' && gradientHolder !== 'goal'} /> : null },
    // Markets by region, as home-v3.html draws it. The closes are recorded in the database, so Solo and the sample have none.
    { id: 'world', node: data.mode === 'supabase' ? <HomeMarkets mood={<MoodRowStreamed />} /> : null },
    calmWidget('movers'),
    // Counted from Lyra's own stored reads, so only an account that has them gets the card.
    { id: 'new-this-week', node: data.mode === 'supabase' ? <Suspense fallback={<SimpleNewThisWeek />}><SimpleNewThisWeekLoader data={data} /></Suspense> : null },
    // The closes are recorded in the database, so Solo and the sample have none.
    { id: 'themes-week', node: data.mode === 'supabase' ? <Suspense fallback={<SimpleThemesPending />}><SimpleThemesLoader /></Suspense> : null },
    // orientationNews is already the rule's gate (live feed, or sample on the demo tour only) -
    // passing the raw sample feed here serialized fabricated Goldman headlines into the live
    // page payload even though the tape never drew them.
    { id: 'news-tape', node: <IntelligenceTicker feed={orientationNews} source={intel?.source ?? 'sample'} pageMode={data.mode} /> },
    calmWidget('coming-up'),
    { id: 'alerts', node: user && !soloMode ? <SimpleAlerts alerts={account.alerts} data={data} /> : null },
    // Home never waits on this tape: its cash rate asks the RBA and the ABS, for up to four seconds (v4-02).
    {
      id: 'au-tape',
      node: (
        <Suspense fallback={<MacroTapePending />}>
          <MacroTapeLoader />
        </Suspense>
      ),
    },
    { id: 'scores', node: <SimpleScores data={data} /> },
    { id: 'paper-bot', node: soloMode ? <PracticeOnDevice /> : <SimplePractice account={paperAccount} /> },
    { id: 'ai-offer', node: <SimpleAsk /> },
    // The share is of the reader's own holdings only: the sample's are nobody's, and a limit that could not be read is not guessed.
    { id: 'insight', node: <SimpleLesson largest={data.mode === 'supabase' && user && !data.lookAround && !data.unavailable && !constraints?.unread ? largestPastLimit({ holdings: data.portfolio, fx: data.fx, riskComfort: constraints?.riskComfort ?? null, maxPositionPct: constraints?.maxPositionSizePct ?? null }) : null} /> },
    { id: 'date-weather', node: <SimpleDateWeather /> },
    { id: 'daily-brief', node: <DailyBriefCard data={data} market={marketContext} events={reportDates} /> },
    { id: 'market-story', node: <MarketStoryCard /> },
    calmWidget('economy'),
    { id: 'next-best', node: <SimpleCheckNext signals={data.signals} portfolio={data.portfolio} watchlist={data.watchlist} tickers={data.tickers} events={reportDates} riskComfort={constraints ? (constraints.riskComfort ?? (constraints.unread ? undefined : null)) : undefined} /> },
    { id: 'prime', node: <PrimeSetupsBoard signals={data.signals} run={data.latestRun} demo={data.mode === 'demo'} /> },
    { id: 'countdown', node: <CatalystCountdown events={calendar?.events ?? []} calendarSource={calendar?.source ?? 'sample'} pageMode={data.mode} /> },
    { id: 'evening-briefing', node: <HomeEveningBriefing /> },
    { id: 'holdings', node: <SimpleHoldings holdings={data.portfolio} bookCurrency={book.currency} signals={data.signals} tickers={data.tickers} intel={intel && (intelIsLive || data.mode === 'demo') ? { feed: intel.feed, hypeMap: intel.hypeMap, source: intel.source } : null} pageMode={data.mode} sample={data.mode === 'demo'} /> },
    { id: 'signals', node: <SimpleSignals data={data} /> },
    { id: 'catalysts', node: <SimpleEvents data={data} events={calendar?.events ?? []} source={calendar?.source ?? 'sample'} unavailable={!calendar || Boolean(calendar.unavailable)} lastReadAt={calendar?.lastReadAt ?? null} /> },
    { id: 'watchlist', node: <SimpleNearLevels rows={data.watchlist} sample={data.mode === 'demo'} /> },
  ];

  const setupWidget = calmWidget('setup');
  sections.push(calmWidget('government'), {
    ...setupWidget,
    // The row is usually at the top of Home already: the widget then draws nothing.
    node: <WhenNoTopRow signedIn={setupStatus.signedIn}>{setupWidget.node}</WhenNoTopRow>,
  });

  // The default cards explain failed reads inline. Keep optional boards that would mistake a
  // failed read for an empty account out of the page until it recovers, preserving saved positions.
  // A widget the reader switched on never goes blank: it says it did not load, and that this is not an empty account.
  // The goal panel a link asked for keeps its own message (CommandLayout's `asked`).
  const availableSections = data.unavailable
    ? sections.map((section) => NEEDS_DASHBOARD.has(section.id) && section.id !== asked?.id
      ? { ...section, node: <SimpleNotLoaded id={section.id} /> }
      : section.id === asked?.id && NEEDS_DASHBOARD.has(section.id) ? { ...section, node: null } : section)
    : sections;

  const issuesOn = issuesAreOn();
  const header = {
    leading: sampleBook ? <TourHomeDate start={tour} /> : <HomeDate sample={data.mode === 'demo'} />,
    afterHeader: (
      <>
        <AlertsMutedNotice alerts={setupStatus.alerts} />
        {/* An account's own lists only: a visitor's are the sample, and a device's lists never reach the server. */}
        {user && data.mode === 'supabase' && !data.lookAround && !data.unavailable
          ? <GoneNotice gone={goneToTell(data, next.reader, next.away)} reader={next.reader} />
          : null}
        {sampleBook ? <TourHomeSwitch start={tour} /> : null}
      </>
    ),
    // The setup row sits under Your book, as the slim row it is.
    // Drawn here for everyone, and hidden before the first paint for whoever put it away or finished it.
    // On a first day the open setup row stays first, with the way to a goal under it (home-v3.html, frame 3).
    afterBook: (
      <>
        {firstGoal === 'none' && gradientHolder !== 'setup' ? <FirstGoalCard /> : null}
        <GettingStartedBanner status={setupWithGoal} visitor={await onTourNow()} tour={sampleBook ? tour : undefined} keepsGoal={firstGoal === 'signed_out'} />
        {firstGoal === 'none' && gradientHolder === 'setup' ? <FirstGoalCard quiet /> : null}
      </>
    ),
  };

  // The first card can be drawn from here. Who the reader is goes to the log as a kind only.
  wait.done(soloMode ? 'solo' : data.lookAround ? 'look around' : user ? 'account' : 'signed out');
  return (
    <AppShell data={data}>
      {/* Outside the column: in it, the open tour counts as a card and its gap pushes the whole of Home down. */}
      <ProductTour feedback={issuesOn} loaded={!data.unavailable} />
      <div data-follows-text className="mx-auto max-w-[1072px] space-y-[12px] pb-28 min-[1100px]:space-y-[16px] xl:pb-6">
        {soloMode ? (
          <SoloCommandLayout
            sourceData={data}
            market={marketContext}
            sections={availableSections}
            reportDates={reportDates}
            calendarUnavailable={nextShared.calendarUnavailable}
            nextAway={next.away}
            asked={asked}
            startWide={startWide}
            {...header}
          />
        ) : (
          <CommandLayout sections={availableSections} guestWatchFirst={Boolean(sampleBook && sampleNames && tour === 'sample' && tourNames === 'sample' && !data.unavailable)} asked={asked} gradientHolder={gradientHolder} startWide={startWide} {...(savedGoal.state === 'saved' || goalUnread || (ownGoal === 'figure' && data.mode === 'supabase') ? { alsoOn: GOAL_ON_HOME } : {})} {...header} />
        )}

        {/* The beta row is the last thing on Home: kept, slim, and still put away with its close button. */}
        {issuesOn ? <FeedbackCard /> : null}

        {sampleBook ? (
          <TourHomeFoot
            book={tour}
            names={tourNames}
            feet={{
              sample: <HomeFootLink data={data} also={watchReasons.sources} shown={[...sampleBook, ...(sampleNames ?? [])]} />,
              sampleBook: <HomeFootLink data={data} also={watchReasons.sources} shown={sampleBook} onDevice />,
              sampleNames: <HomeFootLink data={data} also={watchReasons.sources} shown={sampleNames ?? []} onDevice />,
              mine: <HomeFootLink data={data} also={watchReasons.sources} onDevice />,
            }}
          />
        ) : (
          <HomeFootLink data={data} also={watchReasons.sources} />
        )}
      </div>
    </AppShell>
  );
}
