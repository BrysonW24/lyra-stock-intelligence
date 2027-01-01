import type { ReactNode } from 'react';
import { Fingerprint } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Action, EmptyState, HeadlineFigure, ListCard, Notice, PlainRow, SourceLine } from '@/components/ScreenKit';
import { ChartKeys, SplitBar } from '@/components/ScreenKitCharts';
import { OpeningRow, PageHeader } from '@/components/ScreenKitForms';
import { RangeBar } from '@/components/ScreenKitPlan';
import { StepScale, TrackKey } from '@/components/ScreenKitTracks';
import { getDashboardData } from '@/lib/data';
import { MIN_TWIN_EVENTS } from '@/lib/twin/model';
import { loadTwinReflection } from '@/lib/twin/repo';
import type { TwinPracticeTrade, TwinReflection } from '@/lib/twin/reflect';
import { formatPercent, formatWholeMoney } from '@/lib/format';
import { dayWords, MIN_SAMPLE_FOR_CONFIDENCE } from '@/lib/track-record';

export const metadata = { title: 'How you trade' };
export const dynamic = 'force-dynamic';

/** The three risk answers of setup, in the order of the scale, under the names setup gives them. */
const STEPS = ['cautious', 'balanced', 'bold'] as const;
const STEP_NAME = { cautious: 'Conservative', balanced: 'Balanced', bold: 'Aggressive' } as const;
type Step = (typeof STEPS)[number];
const stepOf = (risk: string): number | null => (STEPS.includes(risk as Step) ? STEPS.indexOf(risk as Step) : null);

/** The gap as the biggest thing on the page: one word or two, and what they are measured against. */
const GAP = {
  aligned: { word: 'In line', against: 'with what you said' },
  'bolder-than-stated': { word: 'Bolder', against: 'than you said' },
  'more-cautious-than-stated': { word: 'More careful', against: 'than you said' },
  'insufficient-data': { word: 'Not enough yet', against: undefined },
};

const STAGE = {
  late: 'Scaling or crowded companies',
  early: 'Concept, funded or contracted companies',
  mixed: 'A mix of early and late stages',
};

/** A card's own title, as ListCard draws it: 16px semibold, 12px above and 4px below. */
const CARD_TITLE = 'pb-[4px] pt-[12px] text-body font-[650] text-ink';

/** The rows drawn before "Show the rest": the largest few carry the claim, and there can be hundreds. */
const TRADES_SHOWN = 10;

/** The practice trades the comparison rests on, each with the two things it counted: its size, and a company already late. */
function TradesBehind({ trades }: { trades: TwinPracticeTrade[] }) {
  const row = (trade: TwinPracticeTrade, at: number) => (
    <PlainRow
      key={`${trade.symbol}-${at}`}
      name={trade.symbol}
      second={[trade.day ? dayWords(trade.day) : null, trade.late ? 'scaling or crowded' : null].filter(Boolean).join(' · ') || undefined}
      value={trade.size === null ? 'No size kept' : formatWholeMoney(trade.size, trade.currency ?? 'unknown')}
      valueNote={trade.sizePct === null ? undefined : `${formatPercent(trade.sizePct)} of cash`}
    />
  );
  const rest = trades.slice(TRADES_SHOWN);
  return (
    <OpeningRow name={`${trades.length} practice ${trades.length === 1 ? 'trade' : 'trades'} behind this`} second="Largest first">
      <ul>
        {trades.slice(0, TRADES_SHOWN).map(row)}
        {rest.length > 0 && <OpeningRow name={`Show the other ${rest.length}`}><ul>{rest.map((trade, i) => row(trade, i + TRADES_SHOWN))}</ul></OpeningRow>}
      </ul>
    </OpeningRow>
  );
}

/** The two rows a reader can always reach: their risk answer, and their data. */
function Manage() {
  return (
    // The label names the card for a screen reader; it is not drawn.
    <ListCard label="Manage your data">
      <PlainRow name="Change what you said" second="Your risk answer, in setup" href="/onboarding?beat=profile&only=1" chevron />
      <PlainRow name="Delete this" second="In Account, Data and privacy" href="/account/data" chevron />
    </ListCard>
  );
}

function Reflection({ twin }: { twin: TwinReflection }) {
  const { statedRisk, revealedRisk, summary, gap, factors } = twin.reconciliation;
  // The sentence that names the gap is the first line behind "Why Lyra says so"; the big word says it on the page.
  const reasons = [...new Set([summary, ...factors, ...twin.observations])].filter(Boolean);
  const trades = twin.practiceTrades ?? [];
  // A comparison on a handful of trades is said as one, in place of a verdict. The same 20 as the track record's.
  const early = gap !== 'insufficient-data' && trades.length > 0 && trades.length < MIN_SAMPLE_FOR_CONFIDENCE;
  const things = `${twin.interactions} ${twin.interactions === 1 ? 'thing' : 'things'}`;
  const said = stepOf(statedRisk);
  const does = stepOf(revealedRisk);
  const saidName = said === null ? 'Not set' : STEP_NAME[STEPS[said]];
  const doesName = does === null ? 'Not enough yet' : STEP_NAME[STEPS[does]];
  // The practice trades are among the things counted, so they are never read as extra ones.
  const behind = [`${things} watched or practised`, trades.length > 0 ? `${trades.length} of them ${trades.length === 1 ? 'a practice trade' : 'practice trades'}` : null].filter(Boolean).join(', ');
  // What is left of the whole after the themes that stand out, so the bar is all of the reader's attention.
  const named = twin.topThemes.reduce((sum, theme) => sum + theme.sharePct, 0);
  const other = Math.max(0, Math.round(100 - named));
  const themes = [...twin.topThemes.map((theme, order) => ({ name: theme.key, share: theme.sharePct, slot: order as number | 'other' })), ...(other > 0 ? [{ name: 'Other', share: other, slot: 'other' as const }] : [])];
  const most = Math.max(twin.interactions, ...twin.topSignalKinds.map((kind) => kind.count));
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr] lg:items-start">
      <section aria-label="What you said, and what you do" className="terminal-panel rounded-panel lg:col-start-1 lg:row-start-1">
        <div className="px-4 pb-[12px] pt-[12px]">
          <HeadlineFigure
            label="What you said, and what you do"
            value={early ? 'Early read' : GAP[gap].word}
            sub={early ? `Under ${MIN_SAMPLE_FOR_CONFIDENCE} practice trades` : GAP[gap].against}
            note={behind}
          />
          <div className="mt-[12px]">
            <StepScale
              steps={STEPS.map((step) => STEP_NAME[step])}
              said={said}
              does={does}
              fill={!early}
              label={`You said ${saidName.toLowerCase()} and you trade ${doesName.toLowerCase()}`}
            />
            <p className="mt-[8px] flex flex-wrap gap-x-[12px] gap-y-[4px]">
              {said !== null && said === does ? (
                <TrackKey figure={saidName}>You said and you trade:</TrackKey>
              ) : (
                <>
                  <TrackKey quiet figure={saidName}>You said:</TrackKey>
                  <TrackKey figure={doesName}>You trade:</TrackKey>
                </>
              )}
            </p>
          </div>
        </div>
        <ul className="border-t border-line px-4">
          {trades.length > 0 && <TradesBehind trades={trades} />}
          {/* One tap down: the sentence that names the gap, then the facts behind it. */}
          <OpeningRow name="Why Lyra says so">
            <ul className="space-y-2">
              {reasons.map((reason) => <li key={reason}>{reason}</li>)}
              <li>Lyra compares your risk answer with your practice trades.</li>
              {early && <li>Under {MIN_SAMPLE_FOR_CONFIDENCE} practice trades is an early read: one large trade can change it.</li>}
              <li>This never changes a score or places a trade.</li>
              {/* What the attention shares rest on: they can come from as few as a handful of actions. */}
              {twin.topThemes.length > 0 && <li>The attention shares come from {things} you watched or practised, recent ones counting more.</li>}
            </ul>
          </OpeningRow>
          {gap === 'bolder-than-stated' && <PlainRow name="Check your limits" second="The most in one holding, in setup" href="/onboarding?beat=capital&only=1" chevron />}
        </ul>
      </section>

      <div className="grid gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <section aria-label="Where your attention goes" className="terminal-panel rounded-panel px-4 pb-[12px]">
          <h2 className={CARD_TITLE}>Where your attention goes</h2>
          {twin.topThemes.length ? (
            <>
              <SplitBar parts={themes.map((theme) => ({ name: theme.name, share: theme.share, tone: theme.slot }))} label={themes.map((theme) => `${theme.name} ${theme.share}%`).join(', ')} />
              <div className="mt-[8px]">
                <ChartKeys label="Themes in the bar" keys={themes.map((theme) => ({ name: theme.name, value: `${theme.share}%`, slot: theme.slot }))} />
              </div>
            </>
          ) : (
            <p className="py-[8px] text-sub text-ink-3">No one theme stands out yet</p>
          )}
        </section>
        <section aria-label="Signals you act on" className="terminal-panel rounded-panel px-4 pb-[12px]">
          <h2 className={CARD_TITLE}>Signals you act on</h2>
          {twin.topSignalKinds.length ? (
            <>
              <p className="pb-[8px] text-sub text-ink-3">Of {things} you watched or practised</p>
              <ul className="grid gap-[12px]">
                {twin.topSignalKinds.map((kind) => (
                  <li key={kind.key}>
                    <RangeBar
                      head={{ name: kind.label, figure: `${kind.count} ${kind.count === 1 ? 'time' : 'times'}` }}
                      fills={[{ name: kind.label, share: most > 0 ? kind.count / most : 0, tone: 'own' }]}
                      label={`${kind.label}: ${kind.count} of ${twin.interactions}`}
                    />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="py-[8px] text-sub text-ink-3">Not enough history yet</p>
          )}
          {twin.stageLean && (
            <ul className="mt-[8px] border-t border-line">
              <PlainRow name="Company stage" second={STAGE[twin.stageLean]} />
            </ul>
          )}
        </section>
      </div>

      <div className="lg:col-start-1 lg:row-start-2">
        <Manage />
      </div>
    </div>
  );
}

export default async function TwinPage() {
  const data = await getDashboardData();
  const twin = await loadTwinReflection();
  // No profile on a site with accounts is one of two things: nobody is signed in, or the read failed.
  const accounts = data.mode === 'supabase';
  // Loaded only when it is needed, so a site with no accounts never touches the account client here.
  // A check that fails is treated as signed in: the page then says it could not load, not "Sign in".
  const signedIn = twin ? true : accounts
    && (await import('@/lib/supabase/server').then((server) => server.getSessionUser()).then(Boolean).catch(() => true));
  const source = data.mode === 'solo'
    ? 'Your watchlist stays on this device'
    : twin?.hasEnoughData ? 'Private to you · From your watchlist and practice trades' : 'Private to you';
  const watch = <Action href="/watchlist" className="min-h-[44px]">Add a name to watch</Action>;
  // The reading is held back under the minimum (one watch would read as "100% of your activity"); how many it has is said.
  const soFar = twin && twin.interactions > 0 ? `${twin.interactions} ${twin.interactions === 1 ? 'thing' : 'things'} so far, and it takes ${MIN_TWIN_EVENTS}.` : undefined;
  // A signed-in reader whose profile did not come back: the read failed. Nothing is drawn in its place.
  const failed = !twin && accounts && signedIn;
  const empty: { line: string; second?: string; action: ReactNode } = twin
    ? { line: 'Lyra is still learning how you trade', second: soFar, action: watch }
    : !accounts
      ? { line: 'Trading profiles need an account', action: watch }
      : { line: 'Sign in to see how you trade', action: <Action href="/auth/login" className="min-h-[44px]">Sign in</Action> };
  return (
    <AppShell data={data}>
      <div data-follows-text className={`mx-auto space-y-3 pb-28 text-ink xl:pb-6 ${twin?.hasEnoughData ? 'max-w-3xl lg:max-w-[1160px]' : 'max-w-3xl'}`}>
        <PageHeader title="How you trade" sub="Learned from what you watch and practise" backHref="/" />
        {twin?.hasEnoughData ? <Reflection twin={twin} /> : failed ? (
          <>
            <Notice kind="trouble" headline="This could not be read just now." lines={['Nothing is shown from memory, and nothing here is a guess.']} />
            <Action href="/twin" quiet wide>Try again</Action>
            <Manage />
          </>
        ) : (
          <section className="terminal-panel rounded-panel">
            <EmptyState icon={Fingerprint} group="research" line={empty.line} second={empty.second} action={empty.action} />
          </section>
        )}
        <SourceLine source={source} />
      </div>
    </AppShell>
  );
}
