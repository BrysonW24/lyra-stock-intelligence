/**
 * The tutor's read of a portfolio kept on this device. It is priced as every page here prices it, by ticker alone, and
 * worked out in the browser: no holding is sent. There is no scan to read, so no lesson is suggested from one.
 */
import { tutorBook } from '@/lib/ai/tutor-book';
import type { TutorBook } from '@/lib/ai/tutor-question';
import { loadLocalHoldings } from '@/lib/local-portfolio';
import { dayInWords } from '@/lib/local-day';
import { loadOnboardingSummary } from '@/lib/onboarding-summary';
import { fxFromAudUsd } from '@/lib/portfolio-totals';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';
import { readHoldings } from '@/lib/use-solo-quotes';

export async function bookOnDevice(now: Date = new Date()): Promise<TutorBook> {
  const [{ rows }, market] = await Promise.all([readHoldings(loadLocalHoldings()), requestPortfolioFrame()]);
  const capital = loadOnboardingSummary()?.capital;
  const day = market?.rateSession ? dayInWords(market.rateSession).replace(/^\S+ /, '') : null;
  return tutorBook(
    {
      portfolio: rows,
      watched: [],
      signals: [],
      fx: day ? fxFromAudUsd(market?.audPerUsd ? 1 / market.audPerUsd : null, day) : null,
      baseCurrency: capital?.baseCurrency?.toUpperCase() ?? null,
      cashAvailable: capital?.cashAvailable,
    },
    now,
  );
}
