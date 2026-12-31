import { describe, it, expect, vi } from 'vitest';
import { buildDailyBrief } from '../daily-brief';
import type { DashboardData } from '@/types/scanner';
import type { MarketContextSnapshot } from '../market-context';

describe('buildDailyBrief', () => {
  const mockMarketContext: MarketContextSnapshot = {
    source: 'sample',
    capturedAt: new Date().toISOString(),
    sp500Price: 5200,
    sp500ChangePct: 0.5,
    nasdaqPrice: 18200,
    nasdaqChangePct: 1.2,
    dowPrice: 42000,
    dowChangePct: 0.2,
    vixPrice: 12.5,
    vixChangePct: -0.5,
    yield10y: 3.8,
    yield10yChangePct: 0.02,
    goldPrice: 2050,
    goldChangePct: 0.3,
    oilPrice: 78,
    oilChangePct: 1.5,
    btcPrice: 65000,
    btcChangePct: 5.2,
    fearGreedIndex: 55,
    fearGreedLabel: 'Greed',
    regime: 'risk_on' as const,
  };

  const mockDashboardData: DashboardData = {
    generatedFrom: 'demo',
    mode: 'demo',
    latestRun: {
      jobName: 'test',
      timeframe: '1h',
      status: 'success',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      tickersScanned: 100,
      candlesSaved: 1000,
      indicatorsSaved: 1000,
      signalsCreated: 50,
      portfolioOverlaysCreated: 5,
      watchlistOverlaysCreated: 10,
      alertsSent: 3,
    },
    signals: [
      {
        symbol: 'NVDA',
        companyName: 'NVIDIA',
        score: 85,
        scoreDelta: 5,
        status: 'strong_setup',
        actionState: 'buy_review',
        lifecycleState: 'upgraded',
        signalType: 'momentum',
        scoreBreakdown: {
          rsiScore: 75,
          macdScore: 80,
          priceLocationScore: 85,
          trendScore: 90,
          volumeScore: 70,
        },
        close: 900,
        priceChange1h: 1.5,
        priceChange1d: 3.2,
        rsi: 70,
        previousRsi: 65,
        rsiDelta: 5,
        macdHistogram: 1.2,
        previousMacdHistogram: 0.8,
        histDelta: 0.4,
        macdState: 'recovering',
        histogramSlope: 0.5,
        volumeRatio: 1.8,
        distanceFromLow: 15,
        priceVsSma20: 5,
        priceVsSma50: 8,
        priceVsSma200: 12,
        lastAlert: null,
        lastUpdated: new Date().toISOString(),
        explanation: {
          triggeredBecause: ['RSI crossing 70', 'MACD histogram positive'],
          missingConfirmation: [],
          riskNotes: [],
          action: 'buy_review',
        },
        summary: {
          rsi: 'Overbought',
          macd: 'Recovering',
          volume: 'Strong',
          trend: 'Uptrend',
          price: 'Near highs',
        },
      },
      {
        symbol: 'AMD',
        companyName: 'AMD',
        score: 45,
        scoreDelta: -3,
        status: 'watchlist_setup',
        actionState: 'watch',
        lifecycleState: 'downgraded',
        signalType: 'reversal',
        scoreBreakdown: {
          rsiScore: 40,
          macdScore: 45,
          priceLocationScore: 50,
          trendScore: 40,
          volumeScore: 55,
        },
        close: 150,
        priceChange1h: -0.5,
        priceChange1d: -2.0,
        rsi: 45,
        previousRsi: 48,
        rsiDelta: -3,
        macdHistogram: -0.5,
        previousMacdHistogram: -0.3,
        histDelta: -0.2,
        macdState: 'weakening',
        histogramSlope: -0.1,
        volumeRatio: 0.9,
        distanceFromLow: -5,
        priceVsSma20: -2,
        priceVsSma50: -3,
        priceVsSma200: -4,
        lastAlert: null,
        lastUpdated: new Date().toISOString(),
        explanation: {
          triggeredBecause: [],
          missingConfirmation: ['Price confirmation needed'],
          riskNotes: [],
          action: 'watch',
        },
        summary: {
          rsi: 'Neutral',
          macd: 'Weakening',
          volume: 'Weak',
          trend: 'Downtrend',
          price: 'Below averages',
        },
      },
    ],
    alerts: [],
    tickers: [],
    portfolio: [
      {
        symbol: 'MSFT',
        quantity: 10,
        averagePrice: 380,
        currentPrice: 420,
        marketValue: 4200,
        unrealisedPnl: 400,
        unrealisedPnlPercent: 10.5,
        portfolioWeight: 60,
        signalScore: 70,
        scoreDelta: 2,
        signalStatus: 'strong_setup',
        actionState: 'hold',
        rsi: 65,
        macdState: 'recovering',
        riskState: 'low_risk',
        suggestedAction: 'Hold',
        explanation: {
          triggeredBecause: [],
          missingConfirmation: [],
          riskNotes: [],
          action: 'hold',
        },
      },
      {
        symbol: 'TSLA',
        quantity: 5,
        averagePrice: 200,
        currentPrice: 180,
        marketValue: 900,
        unrealisedPnl: -100,
        unrealisedPnlPercent: -10,
        portfolioWeight: 12.8,
        signalScore: 35,
        scoreDelta: -8,
        signalStatus: 'weakening',
        actionState: 'sell_review',
        rsi: 30,
        macdState: 'invalidated',
        riskState: 'elevated_risk',
        suggestedAction: 'Review',
        explanation: {
          triggeredBecause: [],
          missingConfirmation: [],
          riskNotes: ['Signal invalidated'],
          action: 'sell_review',
        },
      },
    ],
    watchlist: [
      {
        symbol: 'GOOGL',
        companyName: 'Google',
        category: 'mega_cap_platforms',
        targetBuyZone: 140,
        currentPrice: 142,
        distanceToTarget: 0.02, // 2% away
        signalScore: 55,
        scoreDelta: 1,
        signalStatus: 'watchlist_setup',
        triggerState: 'approaching',
        targetSignalScore: 60,
        rsi: 55,
        macdHistogram: 0.2,
        volumeRatio: 1.0,
        alertStatus: 'active',
        notes: 'Watching for entry',
        explanation: {
          triggeredBecause: [],
          missingConfirmation: [],
          riskNotes: [],
          action: 'watch',
        },
      },
    ],
    signalChanges: [],
    scoreHistory: [],
    thresholds: {
      alert: 70,
      watchlist: 60,
      signalChange: 5,
    },
  };

  it('should return a brief with a headline', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    expect(brief.headline).toBeDefined();
    expect(brief.headline.length).toBeGreaterThan(0);
    expect(brief.headline).toContain('strong setup');
  });

  it('should include the correct count of strong setups in the headline', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    // mockDashboardData has 1 strong_setup signal (NVDA)
    expect(brief.headline).toContain('1 strong setup');
  });

  it('should include portfolio P&L in headline when portfolio exists', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    // Portfolio total: MSFT +400, TSLA -100 = +300 total; cost = 4200 + 900 - 500 = 4600
    // pnlPct = 300 / 4600 ≈ 6.5%
    expect(brief.headline).toContain('your book is');
  });

  it('should have at least 3 lines in the brief', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    expect(brief.lines.length).toBeGreaterThanOrEqual(3);
  });

  it('should include a Market line', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    const marketLine = brief.lines.find((l) => l.label === 'Market');
    expect(marketLine).toBeDefined();
    expect(marketLine?.tone).toBe('pos'); // risk_on regime
  });

  it('should include a Lead setup line when strong setups exist', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    const leadLine = brief.lines.find((l) => l.label === 'Lead setup');
    expect(leadLine).toBeDefined();
    expect(leadLine?.text).toContain('NVDA');
    expect(leadLine?.text).toContain('85');
  });

  it('should include a Risk watch line when holdings are flagged', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    const riskLine = brief.lines.find((l) => l.label === 'Risk watch');
    expect(riskLine).toBeDefined();
    expect(riskLine?.text).toContain('TSLA');
    expect(riskLine?.tone).toBe('warn');
  });

  it('should include a Watchlist line when watchlist items exist', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    const watchlistLine = brief.lines.find((l) => l.label === 'Watchlist');
    expect(watchlistLine).toBeDefined();
    expect(watchlistLine?.text).toContain('GOOGL');
  });

  it('should always include a Reminder line with disclaimer', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    const reminderLine = brief.lines.find((l) => l.label === 'Reminder');
    expect(reminderLine).toBeDefined();
    expect(reminderLine?.text).toContain('Research only');
    expect(reminderLine?.text).toContain('Lyra never trades');
  });

  it('should set regime label and tone from market context', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    expect(brief.regimeLabel).toBe('Risk-on');
    expect(brief.regimeTone).toBe('pos');
  });

  it('should handle neutral regime', () => {
    const neutralMarket: MarketContextSnapshot = {
      ...mockMarketContext,
      regime: 'neutral' as const,
      nasdaqChangePct: 0,
    };

    const brief = buildDailyBrief(mockDashboardData, neutralMarket);

    expect(brief.regimeLabel).toBe('Neutral');
    expect(brief.regimeTone).toBe('neutral');
  });

  it('should handle risk-off regime', () => {
    const riskOffMarket: MarketContextSnapshot = {
      ...mockMarketContext,
      regime: 'risk_off' as const,
      nasdaqChangePct: -2.5,
      vixPrice: 25,
    };

    const brief = buildDailyBrief(mockDashboardData, riskOffMarket);

    expect(brief.regimeLabel).toBe('Risk-off');
    expect(brief.regimeTone).toBe('neg');
  });

  it('should handle empty portfolio', () => {
    const dataNoPortfolio: DashboardData = {
      ...mockDashboardData,
      portfolio: [],
    };

    const brief = buildDailyBrief(dataNoPortfolio, mockMarketContext);

    expect(brief.headline).not.toContain('your book');
    const bookLine = brief.lines.find((l) => l.label === 'Your book');
    expect(bookLine).toBeUndefined();
  });

  it('should handle empty watchlist', () => {
    const dataNoWatchlist: DashboardData = {
      ...mockDashboardData,
      watchlist: [],
    };

    const brief = buildDailyBrief(dataNoWatchlist, mockMarketContext);

    const watchlistLine = brief.lines.find((l) => l.label === 'Watchlist');
    expect(watchlistLine).toBeUndefined();
  });

  it('should have correct tone for lead setup with positive delta', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    const leadLine = brief.lines.find((l) => l.label === 'Lead setup');
    expect(leadLine?.tone).toBe('pos'); // NVDA has +5 scoreDelta
  });

  it('should have correct tone for Your book with positive delta', () => {
    const brief = buildDailyBrief(mockDashboardData, mockMarketContext);

    const bookLine = brief.lines.find((l) => l.label === 'Your book');
    // TSLA is the biggest mover (abs(scoreDelta) = 8 vs MSFT's 2), and it's negative
    expect(bookLine?.tone).toBe('neg'); // TSLA has -8 scoreDelta (highest magnitude mover)
  });
});

/**
 * The no-account screen keeps an authored sample row on display when one name's live recompute
 * fails (`SignalRow.sample`). The brief is the engine speaking, so such a row is never counted as
 * a setup or named as the lead.
 */
describe('buildDailyBrief and sample rows', () => {
  it('does not count or name a row kept from the authored sample', async () => {
    const { demoDashboardData } = await import('../demo-data');
    const { demoMarketContext } = await import('../market-context');
    const market = { ...demoMarketContext, source: 'sample' as const };
    const [first, second] = demoDashboardData.signals;
    const live = { ...second, symbol: 'LIVE', score: 61, status: 'watchlist_setup' as const };
    const sample = { ...first, symbol: 'SMPL', score: 99, status: 'strong_setup' as const, sample: true };
    const brief = buildDailyBrief({ ...demoDashboardData, portfolio: [], watchlist: [], signals: [sample, live] }, market);

    expect(brief.headline).toBe('No strong setups on the radar right now.');
    expect(JSON.stringify(brief)).not.toContain('SMPL');
    expect(brief.lines.find((line) => line.label === 'Lead setup')?.text).toContain('LIVE leads at 61/100');
  });
});

/** Every figure the brief says has its day and whose it is, or says that the day is not known. */
describe('buildDailyBrief and where its figures are from', () => {
  const live = async (over: Partial<DashboardData> = {}) => {
    const { demoDashboardData } = await import('../demo-data');
    const { demoMarketContext } = await import('../market-context');
    const held = { ...demoDashboardData.portfolio[0]!, symbol: 'NVDA', scoreDelta: 6, priceBarDay: '2026-12-18', priceFinal: true };
    const watched = { ...demoDashboardData.watchlist[0]!, symbol: 'BHP.AX', triggerState: 'not_ready' as const, distanceToTarget: 3.2, priceBarDay: undefined, priceAsOf: undefined, priceSessionDate: '2026-12-17', priceSource: 'EODHD' };
    const scored = { ...demoDashboardData.signals[0]!, symbol: 'NVDA', score: 82, sample: undefined, scoredDay: '2026-12-18' };
    return buildDailyBrief({ ...demoDashboardData, mode: 'supabase', portfolio: [held], watchlist: [watched], signals: [scored], ...over }, { ...demoMarketContext, source: 'live' as const });
  };
  const line = (brief: Awaited<ReturnType<typeof live>>, label: string) => brief.lines.find((each) => each.label === label)?.text;

  it("names the headline's scores and prices, each with its source", async () => {
    const { sources } = await live();
    expect(sources).toHaveLength(2);
    expect(sources![0]).toMatch(/^Scores: Lyra, .*close/);
    expect(sources![1]).toMatch(/^Share prices: Yahoo Finance, .*close/);
  });

  it("dates the book's mover by its own scan row, and the watched name by its own price", async () => {
    const brief = await live();
    expect(line(brief, 'Your book')).toMatch(/^NVDA is strengthening \(\+6\) - .*, on the Fri 18 Dec close\.$/);
    expect(line(brief, 'Watchlist')).toBe('BHP.AX is closest to the level you set - ~3.2% away on the Thu 17 Dec price, from EODHD.');
  });

  it('calls a price so far while its own exchange is open', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Thursday 17 December, 1pm in Sydney: the ASX is open.
    vi.setSystemTime(new Date('2026-12-17T02:00:00Z'));
    try {
      const { demoDashboardData } = await import('../demo-data');
      const open = { ...demoDashboardData.watchlist[0]!, symbol: 'BHP.AX', triggerState: 'not_ready' as const, distanceToTarget: 3.2, priceBarDay: '2026-12-17', priceFinal: false, priceAsOf: '2026-12-17T01:55:00Z', priceSessionDate: undefined, priceSource: undefined };
      expect(line(await live({ watchlist: [open] }), 'Watchlist')).toBe('BHP.AX is closest to the level you set - ~3.2% away on the Thu 17 Dec price so far, from Yahoo Finance.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says a day is not known, and never guesses one', async () => {
    const { demoDashboardData } = await import('../demo-data');
    const undated = await live({
      signals: [{ ...demoDashboardData.signals[0]!, symbol: 'NVDA', score: 82, sample: undefined, scoredDay: null }],
      watchlist: [{ ...demoDashboardData.watchlist[0]!, symbol: 'AMD', triggerState: 'not_ready', distanceToTarget: 3.2, priceBarDay: undefined, priceAsOf: undefined, priceSessionDate: undefined, priceSource: undefined }],
    });
    expect(undated.sources![0]).toMatch(/^Scores: Lyra, .*not/);
    expect(line(undated, 'Your book')).toContain(', on a close whose day is not known.');
    expect(line(undated, 'Watchlist')).toBe('AMD is closest to the level you set - ~3.2% away on a price whose day is not known, from Yahoo Finance.');
  });

  it("gives the demo's made-up figures no source and no day", async () => {
    const demo = await live({ mode: 'demo' });
    expect(demo.sources).toEqual([]);
    expect(line(demo, 'Your book')).not.toContain('close');
    expect(line(demo, 'Watchlist')).toBe('BHP.AX is closest to the level you set - ~3.2% away.');
  });

  it('names no share prices when the brief has no book in it', async () => {
    expect((await live({ portfolio: [] })).sources).toEqual([expect.stringMatching(/^Scores: Lyra/)]);
  });
});
