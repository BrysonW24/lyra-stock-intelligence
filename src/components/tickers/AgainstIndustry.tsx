import { cache, type ReactNode } from 'react';
import { HeadlineFigure, Notice, PlainRow } from '@/components/ScreenKit';
import { SKELETON } from '@/components/phone/Figure';
import { TryAgain } from '@/components/TryAgain';
import { readAgainstIndustry, type IndustryAnswer } from '@/lib/market/against-industry-read';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { SignalRow, TickerSetting } from '@/types/scanner';
import { AGAINST_TITLE, aheadWords, fewWords, industryHref, moveText, spanLabel } from './against-industry';
import { AgainstIndustryView } from './AgainstIndustryView';
import { CompanyCard } from './CompanyCard';
import { IndustryBreadth, IndustryStack } from './IndustryStack';
import { industryWords } from './where-it-sits';

interface Asked {
  symbol: string;
  tickers: readonly TickerSetting[];
  signals: readonly SignalRow[];
}

/** Read once for a page, whichever of its parts asks. */
const readIndustry = cache(async (symbol: string, tickers: readonly TickerSetting[], signals: readonly SignalRow[]): Promise<IndustryAnswer> =>
  readAgainstIndustry(await createSupabaseServerClient().catch(() => null), symbol, tickers, signals));

function Shapes() {
  return (
    <>
      <span aria-hidden className={`block h-[14px] w-[30%] ${SKELETON}`} />
      <span aria-hidden className={`block h-[34px] w-[70%] ${SKELETON}`} />
      <span aria-hidden className={`block h-[172px] w-full ${SKELETON}`} />
      <span aria-hidden className={`block h-[8px] w-full ${SKELETON}`} />
      <span aria-hidden className={`block h-[44px] w-full ${SKELETON}`} />
    </>
  );
}

/** What the card's place shows while the industry's closes are read. */
export function AgainstIndustryLoading() {
  return <CompanyCard title={AGAINST_TITLE} busy><Shapes /></CompanyCard>;
}

const Plain = ({ title, children }: { title: string; children?: ReactNode }) => (
  <p className="text-sub text-ink-2"><b className="font-semibold text-ink">{title}</b>{children ? <> {children}</> : null}</p>
);

/** Why there is no comparison, in plain words. Null when there is one. */
function noComparison(symbol: string, answer: IndustryAnswer): ReactNode {
  switch (answer.state) {
    case 'asx': return <Plain title="US companies only for now.">SEC does not name an industry for ASX companies.</Plain>;
    case 'none': return <Plain title="No industry on file.">Lyra has no industry from SEC for {symbol}.</Plain>;
    case 'few': return <Plain title={fewWords(answer.others)}>Lyra needs five.</Plain>;
    case 'failed': return (
      <>
        <Notice kind="trouble" headline="The comparison did not load." />
        <TryAgain />
      </>
    );
    default: return null;
  }
}

export function AgainstIndustryCard({ symbol, answer }: { symbol: string; answer: IndustryAnswer }) {
  const view = answer.state === 'ready' ? answer.views[0] : undefined;
  if (answer.state !== 'ready' || !view || view.middle === null || view.ahead === null) return <CompanyCard title={AGAINST_TITLE}>{noComparison(symbol, answer)}</CompanyCard>;
  const { mine, middle, others } = view;
  return (
    <CompanyCard title={AGAINST_TITLE}>
      <HeadlineFigure label={spanLabel(view, answer.latest)} value={aheadWords(view.ahead)} note={`${symbol} ${moveText(mine)}, middle of ${others.length} others ${moveText(middle)}`} />
      <IndustryStack symbol={symbol} mine={mine} middle={middle} others={others} />
      <IndustryBreadth others={others} />
      <ul className="-mb-[12px] border-t border-line">
        <PlainRow tall chevron name={`Compare with all ${others.length}`} second="Over a month, three months or a year" href={industryHref(symbol)} />
      </ul>
    </CompanyCard>
  );
}

/**
 * "Against its industry" on the stock page, straight after How it is doing: did it move with its industry at the last close, or
 * on its own? A US name SEC gives no industry for has no card, as with "Where it sits".
 */
export async function AgainstIndustry({ symbol, tickers, signals }: Asked) {
  const answer = await readIndustry(symbol, tickers, signals);
  return answer.state === 'none' ? null : <AgainstIndustryCard symbol={symbol} answer={answer} />;
}

const PANEL = 'terminal-panel grid gap-[8px] rounded-panel p-[16px]';

export function AgainstIndustryPageLoading() {
  return <section aria-label={AGAINST_TITLE} aria-busy="true" className={PANEL}><Shapes /></section>;
}

/** The comparison's own page: the same read, over each period the stock's record covers. */
export async function AgainstIndustryPage({ symbol, tickers, signals }: Asked) {
  const answer = await readIndustry(symbol, tickers, signals);
  if (answer.state === 'ready') return <AgainstIndustryView symbol={symbol} views={answer.views} latest={answer.latest} />;
  return <section aria-label={AGAINST_TITLE} className={PANEL}>{noComparison(symbol, answer)}</section>;
}

/** "AMD · semiconductors", once the industry is read. */
export async function IndustrySub({ symbol, tickers, signals }: Asked) {
  const answer = await readIndustry(symbol, tickers, signals);
  return <>{'industry' in answer ? `${symbol} · ${industryWords(answer.industry)}` : symbol}</>;
}

/** Where Lyra's own scan is not running there is no list of companies to compare with. */
export function NoIndustryHere() {
  return <section aria-label={AGAINST_TITLE} className={PANEL}><Plain title="No comparison here.">It needs Lyra&apos;s own scan, which is not running.</Plain></section>;
}
