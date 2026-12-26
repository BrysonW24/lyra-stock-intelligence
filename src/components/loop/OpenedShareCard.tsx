import { Lightbulb } from 'lucide-react';
import type { ReactNode } from 'react';
import { Action, HeadlineRow, Notice, PlainRow, TickerRow } from '@/components/ScreenKit';
import { RiskCard } from '@/components/ScreenKitCards';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';
import { TryAgain } from '@/components/TryAgain';
import { CannotTry } from '@/components/practice/CannotTry';
import { displaySymbol } from '@/lib/format';
import { ideaSource, shortDay, signedPct } from '@/lib/loop/idea';
import type { OpenedShare } from '@/lib/loop/opened-share';
import { moneyNamed } from '@/lib/money-named';
import type { NotTried } from '@/lib/trading/can-try';
import type { PracticeEvidence } from '@/lib/trading/practice-evidence';
import { Sources } from './LoopCards';

/** Why it may be worth a look, each line with where it is from. A read that failed is never told as nothing found. */
function Evidence({ evidence }: { evidence: PracticeEvidence | null }) {
  if (!evidence) return <PlainRow tall name="Its evidence was not read" second="Lyra could not check the reasons for it just now" />;
  const { reasons, count } = evidence;
  return (
    <>
      {reasons === null ? <PlainRow tall name="Its daily prices were not read" second="Lyra could not check its volume, 60-day low or 50-day average" /> : null}
      {reasons?.length === 0 ? <PlainRow tall name="Nothing unusual in its volume, 60-day low or 50-day average" second={evidence.scan ?? "Lyra's scan"} /> : null}
      {reasons?.map(({ fact, from }) => <PlainRow key={fact} tall name={fact} second={from} />)}
      {count ? <PlainRow tall name={count.fact} second={count.from} /> : null}
    </>
  );
}

const RISK_NOT_READ = { fact: 'Lyra could not check what could go wrong.', from: 'That does not mean there is no risk.' };

/**
 * The share a link opened, in the place of today's idea: its price and its evidence, what could go wrong, then
 * `action`, the one main button on the page. `cannotTry`: why there is no button, kept in the share's own card. The lines
 * are the ones a practice trade shows before it is approved (practice-evidence.ts), so they are there for any share Lyra
 * scans, on any day. `failed`: the scan itself could not be read, so nothing is said about the share. There is always a
 * way on, to today's idea.
 */
export function OpenedShareCard({ share, trying, failed = false, cannotTry = null, action }: { share: OpenedShare; trying: boolean; failed?: boolean; cannotTry?: NotTried | null; action: ReactNode }) {
  const { symbol, price, evidence } = share;
  const known = !failed && evidence !== 'none';
  const shown = known && !trying;
  const why = failed || trying ? null : cannotTry;
  return (
    <div className="grid gap-[16px]" data-loop-card="opened">
      <section className="terminal-panel rounded-panel">
        <ul className="px-[16px]">
          <HeadlineRow title="The share you opened" icon={Lightbulb} group="discover" href={known ? `/tickers/${symbol}` : undefined} />
        </ul>
        <ul className="px-[16px]">
          <TickerRow
            symbol={symbol}
            company={share.company}
            value={price ? moneyNamed(price.value, price.currency) : undefined}
            sub={price?.change != null ? `${signedPct(price.change)} on ${shortDay(price.source.on)}` : undefined}
            subTone={!price?.change ? 'flat' : price.change > 0 ? 'up' : 'down'}
          />
          {shown ? <Evidence evidence={evidence} /> : null}
        </ul>
        {failed || trying || why || price ? (
          <div className="grid gap-[12px] px-[16px] pb-[16px] pt-[12px]">
            {failed ? (
              <>
                <Notice kind="trouble" headline={`${displaySymbol(symbol)} could not be read just now.`} lines={["Lyra's scan did not load."]} />
                <TryAgain />
              </>
            ) : null}
            {trying ? <p className="text-body font-semibold text-ink">You are trying it</p> : null}
            {why ? <CannotTry why={why} /> : null}
            {/* The count is a rise rate, so it carries the one line on what the score is worth. */}
            {shown && evidence?.count ? <ScoreLabel /> : null}
            <Sources lines={price ? [ideaSource(price.source)] : []} />
          </div>
        ) : null}
      </section>
      {shown ? <RiskCard risks={[evidence?.risk ?? RISK_NOT_READ]} /> : null}
      {failed || trying || why ? null : action}
      <Action quiet wide href="/test-an-idea">See today&apos;s idea</Action>
    </div>
  );
}
