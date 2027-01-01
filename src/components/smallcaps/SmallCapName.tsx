import type { ReactNode } from 'react';
import { Action, ListCard, PlainRow, SourceLine } from '@/components/ScreenKit';
import { FactorCard } from '@/components/ScreenKitCards';
import { OpeningRow, PageHeader, StepStrip } from '@/components/ScreenKitForms';
import { SmallCapPrice } from '@/components/smallcaps/SmallCapPrice';
import { SourceLink } from '@/components/SourceLink';
import { WhatIsNewCard } from '@/components/tickers/WhatIsNew';
import { sourcesOf, type NewItem } from '@/components/tickers/what-is-new';
import { ONCE_A_DAY_PRICES } from '@/lib/bar-basis';
import { DAILY_SCORE_DAYS, type DailyScore } from '@/lib/daily-scores';
import { statusLabel } from '@/lib/format';
import { dayInWords } from '@/lib/local-day';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { noTickerPageWords, type TickerPageState } from '@/lib/scan-coverage';
import type { SmallCapDetail } from '@/lib/small-caps-view';

/** Said under the contracts: USAspending holds the defense department's own back for 90 days. */
const DEFENSE_IS_LATE = 'Defense contracts are published about 90 days late.';

/** A company's once-a-day read, or why there is none to show while other companies have one. */
export type LatestRead = DailyScore | 'not lately' | 'unavailable';

const NO_READ = { 'not lately': `No read in the last ${DAILY_SCORE_DAYS} days`, unavailable: 'Data unavailable' } as const;

/** The setup from the once-a-day read. Its close is on the price card. */
function LatestReadCard({ read }: { read: LatestRead }) {
  return (
    <ListCard title="Read once a day">
      {typeof read === 'string' ? <PlainRow name="Setup" value={NO_READ[read]} /> : <PlainRow name="Setup" second={`From hourly prices, ${dayInWords(read.day)}`} value={statusLabel(read.status)} />}
    </ListCard>
  );
}

/** The research's first sentence, and the rest of it. A full stop inside a figure ("2.26 billion") does not end one. */
function firstSentence(words: string): [string, string] {
  const end = words.search(/[.!?]\s+[A-Z]/);
  return end < 0 ? [words, ''] : [words.slice(0, end + 1), words.slice(end + 1).trim()];
}

/** What the contracts cover is said beside those from the week's list, which carry their signing day. */
const fromTheList = (item: NewItem) => item.kind === 'contract' && Boolean(item.dated);

/**
 * One small company opened from Small companies (explore-small-caps-v3.html, frames 3 and 3b): its last close with a
 * small line, its research score over the six parts behind it, each in words with a bar, why it matters, the evidence,
 * its step in the value chain, then its ticker page and that chain. The pages the backing was read from are linked under the evidence.
 * `news` is the stock page's own "What is new" rows, for the names with no stock page too. It is drawn straight above the
 * evidence, whose last line is the risk, and is left out when there is nothing to show: no contract here never means none was won.
 * `coverage` is how many of the week's largest contracts were read, and when.
 * `latest` is the once-a-day read,
 * for a company outside the scan; with no company read lately there is nothing to say, so the page leaves it out. `filings` is the company's own SEC filings, read after the page is drawn.
 */
export function SmallCapName({ detail, tickerPage, news = [], coverage, latest, filings }: { detail: SmallCapDetail; tickerPage: TickerPageState; news?: readonly NewItem[]; coverage?: readonly string[] | null; latest?: LatestRead; filings?: ReactNode }) {
  // Its price part names its own scan below, so the month is given to the written research alone.
  const scanned = detail.parts.some((part) => part.name === 'Price momentum' && part.share !== null);
  const [why, more] = firstSentence(detail.why);
  const stored = typeof latest === 'object' && latest.close && latest.currency ? { close: latest.close, currency: latest.currency, day: latest.day } : undefined;
  return (
    <div data-follows-text className="space-y-3 pb-28 xl:pb-6">
      <PageHeader title={detail.symbol} sub={detail.sub} backFallback="/small-caps" />
      <SmallCapPrice symbol={detail.symbol} stored={stored} />
      <FactorCard title="Lyra's research" label="Research score" head={{ value: detail.score, line: scanned ? `Research to ${RESEARCH_AS_OF}, ${typeof latest === 'object' ? 'price read once a day' : 'price from the scan'}` : `Research score · ${RESEARCH_AS_OF}` }} factors={detail.parts} />
      {latest ? <LatestReadCard read={latest} /> : null}
      <section aria-labelledby="why-it-matters" className="terminal-panel rounded-panel px-[16px] pb-[4px] pt-[12px]">
        <h2 id="why-it-matters" className="text-body font-[650] text-ink">Why it matters</h2>
        <p className="mt-[8px] pb-[12px] text-sub text-ink-2">{why}</p>
        {more ? (
          <ul className="border-t border-line">
            <OpeningRow name="Read the research">{more}</OpeningRow>
          </ul>
        ) : null}
      </section>
      <WhatIsNewCard items={news} foot={news.some((item) => item.kind === 'contract') ? [...(news.some(fromTheList) ? coverage ?? [] : []), DEFENSE_IS_LATE] : undefined} />
      {detail.evidence.length ? (
        <ListCard title="Evidence">
          {detail.evidence.map((line) => (
            <PlainRow key={`${line.name}|${line.second ?? ''}`} name={line.name} second={line.second} value={line.value} />
          ))}
        </ListCard>
      ) : null}
      {detail.sources.length ? (
        <div className="flex flex-wrap gap-2">
          {detail.sources.map((source) => (
            <SourceLink key={source.href} name={source.name} href={source.href} readAt={source.checkedOn} readDay />
          ))}
        </div>
      ) : null}
      {filings}
      {detail.place ? (
        <section aria-labelledby="where-it-sits" className="terminal-panel rounded-panel p-[16px]">
          <h2 id="where-it-sits" className="text-body font-[650] text-ink">Where it sits</h2>
          <p className="mb-[12px] mt-[4px] text-sub text-ink-2">{`${detail.place.theme} · ${detail.place.step}`}</p>
          <StepStrip label="Its step in the value chain" done={detail.place.at} of={detail.place.of} says={`Step ${detail.place.at} of ${detail.place.of}`} />
        </section>
      ) : null}
      {/* A button must lead somewhere: the ticker page only for a name the scan carries. */}
      {tickerPage === 'scanned' ? null : <p className="text-sub text-ink-2">{noTickerPageWords(detail.symbol, tickerPage, detail.noScore)}</p>}
      <div data-stack className={tickerPage === 'scanned' ? 'grid grid-cols-2 items-start gap-[8px]' : undefined}>
        {tickerPage === 'scanned' ? (
          <Action wide href={`/tickers/${detail.symbol}`}>
            Open {detail.symbol}
          </Action>
        ) : null}
        <Action quiet wide href={`/supply-chain?theme=${detail.themeSlug}`}>
          {detail.place ? 'Its value chain' : 'The theme’s supply chain'}
        </Action>
      </div>
      <SourceLine words={[`Lyra research, written ${RESEARCH_AS_OF}`, ...(typeof latest === 'object' ? [`Prices: ${ONCE_A_DAY_PRICES}`] : []), ...sourcesOf(news)].join(' · ')} />
    </div>
  );
}
