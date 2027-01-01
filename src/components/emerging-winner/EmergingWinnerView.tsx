'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { Action, HeadlineFigure, KeyValueLine, ListCard, Notice, PlainRow, ScoreChip, SourceLine, Tag, TickerRow, type Reason } from '@/components/ScreenKit';
import { ChartKeys, CheckDots, SplitBar, oneScale, percentFromStart, type LineRange } from '@/components/ScreenKitCharts';
import { Chips, OpeningRow, PageHeader } from '@/components/ScreenKitForms';
import { SeriesTiles } from '@/components/ScreenKitSeriesTiles';
import { AboutName, AboutReading } from '@/components/emerging-winner/AboutName';
import { kindMark } from '@/components/emerging-winner/kind-mark';
import { DataMark } from '@/components/phone/DataLabel';
import { SKELETON } from '@/components/phone/Figure';
import { RangeBar } from '@/components/ScreenKitPlan';
import { Beside, OPENED_COLUMN, useBeside, useCursorBeside } from '@/components/radar/Beside';
import { LineRoom, LinedList } from '@/components/radar/LinedList';
import { ClosesPrice } from '@/components/radar/OpenedPrice';
import { useRowCloses, type RowCloses } from '@/components/radar/useRowCloses';
import { themeIcon, themeMark } from '@/components/themes/theme-icons';
import { Info, FlaskConical, ArrowRight } from 'lucide-react';
import type { EmergingWinnerResult, EWAbout, EWDomain, EWGate, EWTheme } from '@/lib/emerging-winner/types';
import { championBacktest, championCautionLine } from '@/lib/models/champion';
import { directionsKnown } from '@/lib/emerging-winner/explanation';
import { rankedByTheme, rowOf, type EmergingWinnerList, type EWListRow } from '@/lib/emerging-winner/list';
import { requestEmergingName, type NameAnswer } from '@/lib/emerging-winner/request-name';
import { runDay, runTime } from '@/lib/emerging-winner/run-time';
import { areaSourceWords, areaWords, effectWords, isUnclassified, labelWords, missingAreas, strengthWord, subsignalWords } from '@/lib/emerging-winner/words';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';

/**
 * Emerging Winner Engine research surface (shadow-live). List-first + progressive disclosure:
 * every candidate is a scannable collapsed row that expands into plain-English sections. The rules
 * this file lives by:
 *   - Provenance loud, before the score. Every card says what it is (illustrative / shadow-live,
 *     trained on a survivor-biased real-outcome corpus) at the TOP, before it prints a resemblance
 *     number.
 *   - No naked jargon. "P(2x·24m)" and "winner similarity" are decoded to plain English; the exact
 *     definition sits one tap away under a "?" toggle, never in the default view.
 *   - Nothing recalculates. Every number is engine-computed and read from the ledger. The AI/UI
 *     phrases; the deterministic engine decides. Research framing only, never buy/sell, never a target.
 *   - The risk half is always reachable, never hidden.
 */

const RISK_STYLE: Record<string, string> = {
  pass: 'bg-positive-tint text-positive',
  review: 'bg-accent-tint text-accent',
  block: 'bg-negative/10 text-negative-soft',
  insufficient: 'bg-line text-ink-3',
};

const RISK_WORD: Record<string, string> = {
  pass: 'gates pass',
  review: 'needs review',
  block: 'blocked',
};

const ACTION_LABEL: Record<string, string> = {
  deep_research: 'Deep research',
  paper_bot_candidate: 'Practice trade candidate',
  watchlist_candidate: 'Watchlist',
  needs_review: 'Needs review',
};

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

/** Where a likeness out of 100 is strong, and where it is worth a look: the chip's green and amber. */
const LIKENESS = { strongAt: 60, watchAt: 40 };

/** Compact value formatter for the inspectable sub-signal table. */
function fmtVal(v: number | string | null): string {
  if (v === null) return 'n/a';
  if (typeof v === 'string') return v.replace(/_/g, ' ');
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${Math.round(v / 1000)}k`;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

/** A "?" toggle that reveals a one-line plain-English definition on tap. Start simple, expand to complex. */
export function Explain({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span>{label}</span>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Hide explanation' : 'What does this mean?'}
        // A 44px button around the 15px dot (row 605); the margin, (44 - 15) / 2, gives the space back.
        className="-m-[14.5px] inline-flex h-11 w-11 shrink-0 items-center justify-center text-ink-3 hover:text-ink-title"
      >
        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-line">
          <Info aria-hidden size={10} />
        </span>
      </button>
      {open && (
        <span className="mt-1 block w-full text-xs leading-snug text-ink-3">{children}</span>
      )}
    </span>
  );
}

function Bar({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
      <div
        className="h-full rounded-full bg-blue-info"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

const COVERAGE_STYLE: Record<string, string> = {
  full: 'text-positive/80',
  partial: 'text-accent/80',
  unavailable: 'text-ink-dim',
};

function DomainRow({ domain, effect }: { domain: EWDomain; effect?: number }) {
  return (
    <div className="py-1.5">
      <div data-name-row="first" className="flex items-baseline justify-between gap-2">
        <span className="text-sub text-ink-2">
          {areaWords(domain.key, domain.label)}
          {effect !== undefined ? (
            <span className={`ml-1.5 font-mono text-xs tabular-nums ${effect >= 0 ? 'text-positive' : 'text-negative-soft'}`}>
              {effect >= 0 ? `adds ${Math.round(effect)}` : `takes off ${Math.round(Math.abs(effect))}`}
            </span>
          ) : null}
        </span>
        <span className="text-sub tabular-nums text-ink-title">
          {domain.score === null ? (
            <span className="text-ink-3">not yet assessed</span>
          ) : (
            <>
              {Math.round(domain.score)}
              <span className={`ml-1.5 text-xs ${COVERAGE_STYLE[domain.coverage] ?? ''}`}>{domain.coverage}</span>
            </>
          )}
        </span>
      </div>
      {domain.reason && <div className="mt-0.5 text-xs text-ink-3">{domain.reason}</div>}
      {domain.subsignals.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-3">
          {domain.subsignals.map((s) => (
            <span key={s.name}>
              {subsignalWords(s.name)} {fmtVal(s.value)}
              {s.score !== null && <span> · {Math.round(s.score)}</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function GateRow({ gate }: { gate: EWGate }) {
  return (
    <div className="py-1.5">
      <div data-name-row="first" className="flex items-center justify-between gap-2">
        <span className="text-sub text-ink-2">{gate.label}</span>
        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${RISK_STYLE[gate.verdict] ?? ''}`}>
          {gate.verdict}
        </span>
      </div>
      {gate.reasons.length > 0 && (
        <ul className="mt-0.5 space-y-0.5 text-xs text-ink-3">
          {gate.reasons.map((r, i) => (
            <li key={i}>· {r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The names an opened result is closest to, three at most. */
const closest = (matches: EmergingWinnerResult['analogues']['nearest_winners']) =>
  matches.slice(0, 3).map((m) => m.name).join(', ');

/** From here out of 100 a profile counts as one the name looks like. The card says so under its dots. */
const LOOKS_ALIKE = 50;

/** How alike the closest of them is, out of 100. Just under the mark stays under it: a 49.9 never prints as the 50 that fills a dot. */
const alike = (matches: EmergingWinnerResult['analogues']['nearest_winners']) => {
  const closestOne = matches[0]?.similarity ?? 0;
  return closestOne < LOOKS_ALIKE ? Math.min(Math.round(closestOne), LOOKS_ALIKE - 1) : Math.round(closestOne);
};

/**
 * "Closest winners": a dot for each of the three, filled for one the name looks like, then the closest one's figure
 * ("77 alike"). When even the closest rounds to 0, no name is a match, so none is given.
 */
function ClosestRow({ name, matches }: { name: string; matches: EmergingWinnerResult['analogues']['nearest_winners'] }) {
  if (matches.length === 0) return null;
  if (alike(matches) <= 0) return <PlainRow name={name} value="None alike" />;
  const three = matches.slice(0, 3);
  const like = three.filter(({ similarity }) => similarity >= LOOKS_ALIKE).length;
  return (
    <PlainRow
      name={name}
      second={`${like} of ${three.length} ${like === 1 ? 'looks' : 'look'} alike: ${closest(matches)}`}
      mark={<CheckDots passed={like} total={three.length} quiet />}
      value={`${alike(matches)} alike`}
    />
  );
}

/** The model's confidence as a word to start a value: "Medium". */
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** One plain reading as a bar to scale: its name, the reading in words, a line under it, then where its figures are from. With no reading the track is empty. */
function Reading({ name, words, share, under, from }: { name: string; words: string; share: number | null; under?: string; from?: string }) {
  return (
    <li className="py-[8px]">
      <RangeBar label={`${name}: ${words}`} head={{ name, figure: words }} fills={share === null ? [] : [{ name, share, tone: 'ink' }]} />
      {under ? <p className="mt-[6px] text-small text-ink-3">{under}</p> : null}
      {from ? <p data-reason-source className={`${under ? '' : 'mt-[6px] '}break-words text-small text-ink-3`}>{from}</p> : null}
    </li>
  );
}

/** What the test counts as a win (label_from_outcome in workers/emerging_winner/dataset.py): doubling alone is not enough. */
const COUNTED = 'doubled and still traded as much';

/** What the model's own test found, as bars to scale: its top names beside every name tested. Nothing when the file has no counts. */
function BacktestRows() {
  const test = championBacktest();
  if (!test) return null;
  return (
    <>
      <Reading name="Its top names, within 12 months" words={`${test.top} of 100 ${COUNTED}`} share={test.top / 100} under={`The ${test.highest} in 100 it scored highest`} />
      <Reading name="Every name in the test" words={`${test.every} of 100 ${COUNTED}`} share={test.every / 100} under="A name counts only if it doubled, was still listed after 12 months, and traded at least as much as before." />
      <PlainRow name="Backtest" value={test.from === test.to ? test.from : `${test.from} to ${test.to}`} />
    </>
  );
}

/**
 * A name opened, as explore-emerging-winners-v3.html draws it: its price over a dated chart, what drove its likeness
 * to past winners, what it looks like, how far to trust it, then Open. The risks, the full scorecard and the rough
 * scenarios wait one tap deeper, a closed row each.
 */
export function OpenedName({ result, demo, about, theme }: { result: EmergingWinnerResult; demo: boolean; about?: EWAbout | 'unread' | null; theme?: EWTheme }) {
  return (
    <Opened row={rowOf(result)} demo={demo}>
      <ModelRead result={result} demo={demo} about={about} theme={theme} />
    </Opened>
  );
}

/** The top of an opened name, which its row on the list already holds: whether the gates held it back, then its price. */
function Opened({ row, demo, children }: { row: EWListRow; demo: boolean; children: ReactNode }) {
  return (
    <div className="space-y-[16px]">
      {/* The list says this beside the name; on its own page it has to be said first, not only in a closed row. */}
      {!row.surfaced ? <Notice kind="caution" headline="Held back by the risk gates" lines={row.gate ? [`It failed the ${row.gate} gate.`] : []} /> : null}
      {/* A made-up name has no price to read. */}
      {demo ? null : <ClosesPrice symbol={row.symbol} />}
      {children}
    </div>
  );
}

/** The way on from an opened name: its own ticker page. */
function OpenPage({ symbol }: { symbol: string }) {
  return <Action wide href={`/tickers/${symbol}`}>Open {symbol}</Action>;
}

/**
 * The model's read of a name opened beside the list. The list is sent each name's words alone, so this is asked for
 * when the name opens, from the run the list is of.
 */
function AskedRead({ symbol, runAt, demo, theme, filed }: { symbol: string; runAt: string | null; demo: boolean; theme?: EWTheme; /** It has an industry on file, so there will be words for what it does. */ filed: boolean }) {
  const [answer, setAnswer] = useState<NameAnswer | null>(null);
  const [asks, setAsks] = useState(0);
  useEffect(() => {
    let here = true;
    void requestEmergingName(symbol, runAt).then((next) => {
      if (here) setAnswer(next);
    });
    return () => {
      here = false;
    };
  }, [symbol, runAt, asks]);
  if (answer?.status === 'read') return <ModelRead result={answer.result} demo={demo} about={answer.about} theme={theme} />;
  if (!answer) {
    return (
      <>
        {theme || filed ? <AboutReading theme={theme} /> : null}
        <section aria-label="What drove it" aria-busy="true" className="terminal-panel rounded-panel px-4 pb-[16px]">
          <h2 className="pt-[12px] text-body font-[650] text-ink">What drove it</h2>
          <span className="sr-only">Reading what the model found</span>
          {['w-1/2', 'w-full', 'w-full', 'w-3/4'].map((width, at) => (
            <span key={at} aria-hidden data-skeleton className={`mt-[16px] block h-[20px] ${width} ${SKELETON}`} />
          ))}
        </section>
      </>
    );
  }
  if (answer.status === 'newer-run') {
    return (
      <>
        <Notice kind="info" headline="A newer run is in" lines={['This list is from the run before it.']} />
        <Action quiet wide onClick={() => window.location.reload()}>Show the new run</Action>
      </>
    );
  }
  return (
    <>
      <Notice kind="trouble" headline="Data unavailable" lines={[`Lyra could not read what the model found for ${symbol}.`, 'Nothing is shown in its place.']} />
      <Action
        quiet
        wide
        onClick={() => {
          setAnswer(null);
          setAsks(asks + 1);
        }}
      >
        Try again
      </Action>
      <OpenPage symbol={symbol} />
    </>
  );
}

/** How many of the reasons show before the rest are asked for: the ones that moved the likeness most. */
const REASONS_FIRST = 4;

/** What it does, what drove the likeness, what the name looks like, how far to trust it, then Open, with the rest one tap deeper. */
function ModelRead({ result: d, demo, about, theme }: { result: EmergingWinnerResult; demo: boolean; about?: EWAbout | 'unread' | null; theme?: EWTheme }) {
  const [everyReason, setEveryReason] = useState(false);
  const dist = d.outcome_distribution;
  const directed = directionsKnown(d);
  // Every area the model has, the ones that moved the likeness first, so none is left out for having no figures.
  const moved = d.contributions.flatMap(({ domain: key, contribution }) => {
    const domain = d.domains.find((dom) => dom.key === key);
    return domain ? [{ domain, contribution }] : [];
  });
  const reasons: { domain: EWDomain; contribution?: number }[] = [...moved, ...d.domains.filter(({ key }) => !d.contributions.some((c) => c.domain === key)).map((domain) => ({ domain }))];
  // How much data is in moves the likeness too, but it is no area: it has no strength to draw and no source of its own.
  const besides = directed ? d.contributions.filter((c) => !d.domains.some(({ key }) => key === c.domain)) : [];
  const first = Math.min(REASONS_FIRST, moved.length);
  const drivers = everyReason ? reasons : reasons.slice(0, first);
  const effect = new Map(d.contributions.map((c) => [c.domain, c.contribution]));
  const missing = missingAreas(d.missing_domains, d.domains);
  const { nearest_winners: winners, nearest_failures: failures } = d.analogues;
  // Only the names the page prints: with none alike there is no name to explain.
  const references = [winners, failures].some((matches) => alike(matches) > 0 && /\(ref\)/.test(closest(matches)));
  const riskWord = RISK_WORD[d.risk.verdict] ?? d.risk.verdict;
  return (
    <>
      <AboutName about={about} theme={theme} />
      <section aria-label="What drove it" className="terminal-panel rounded-panel px-4">
        <h2 className="pt-[12px] text-body font-[650] text-ink">What drove it</h2>
        <p className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] pt-[8px]">
          <ScoreChip score={d.winner_similarity} {...LIKENESS} />
          <span className="min-w-0 text-sub text-ink-2">Likeness to past winners, out of 100</span>
          {demo ? <DataMark kind="sample" /> : <Tag kind="info">Test run</Tag>}
        </p>
        {/* The areas that moved the likeness most: how strong each scored, which way it moved the likeness, and where its figures are from. */}
        {drivers.length > 0 ? (
          <ul aria-label="What drove the score" className="mt-[4px] pb-[4px]">
            {drivers.map(({ domain, contribution }) => (
              <Reading
                key={domain.key}
                name={areaWords(domain.key, domain.label)}
                words={strengthWord(domain.score)}
                share={domain.score === null ? null : domain.score / 100}
                under={directed && contribution !== undefined ? effectWords(contribution) : undefined}
                from={demo ? undefined : areaSourceWords(domain, d.generated_at, d.symbol)}
              />
            ))}
          </ul>
        ) : null}
        {besides.map((c) => (
          <div key={c.domain} data-besides className="pb-[12px] pt-[4px] text-sub">
            <KeyValueLine label={areaWords(c.domain, c.label)} value={effectWords(c.contribution)} />
          </div>
        ))}
        {drivers.length > 0 && !directed ? <p className="pb-[12px] pt-[6px] text-xs text-ink-3">This run cannot say which way each area moved the score.</p> : null}
        {first > 0 && reasons.length > first ? (
          <div className="pb-[16px] pt-[4px]">
            <Action quiet wide onClick={() => setEveryReason(!everyReason)}>{everyReason ? `Show the first ${first}` : `Show all ${reasons.length} reasons`}</Action>
          </div>
        ) : null}
      </section>

      {winners.length > 0 || failures.length > 0 ? (
        <ListCard title="Looks like" foot={[`A filled dot is a profile at least ${LOOKS_ALIKE} out of 100 alike.`, 'This compares strong and weak areas with each profile, separately from the likeness score.', ...(references ? ['Names marked (ref) are reference profiles, not real companies.'] : [])]}>
          <ClosestRow name="Closest winners" matches={winners} />
          <ClosestRow name="Closest failures" matches={failures} />
        </ListCard>
      ) : null}

      <ListCard title="How far to trust it" foot={championBacktest() ? ['Companies that have since left the market are missing from the test, so the real figures are likely lower.'] : undefined}>
        <BacktestRows />
        <PlainRow name="How sure the model is" value={capital(d.confidence)} />
        <PlainRow name="Data the model reads" value={`${Math.round(d.completeness * 100)}% in`} />
        {missing.length > 0 ? <PlainRow name="No data yet for this name" second={missing.join(', ')} /> : null}
      </ListCard>

      <OpenPage symbol={d.symbol} />

      {/* Not in the render: the rest of what the model holds about the name, one tap deeper. */}
      <ListCard label="More about this name">
        <OpeningRow name="Risks and the risk gates" second={`Risk ${riskWord}`}>
          {d.risks.length > 0 && (
            <ul className="space-y-0.5 text-xs text-ink-2">
              {d.risks.slice(0, 5).map((r, i) => <li key={i}>· {r}</li>)}
            </ul>
          )}
          <div className="mt-2 divide-y divide-line">
            {d.risk.gates.map((g) => <GateRow key={g.key} gate={g} />)}
          </div>
          {/* risk.py checks the same figures the areas are scored from, and reads nothing of its own. */}
          {demo ? null : <p className="mt-2 text-xs text-ink-3">The gates check the figures the areas are scored from, read {runDay(d.generated_at)}.</p>}
        </OpeningRow>
        <OpeningRow name="Full scorecard" second={`${d.domains.length} areas · ${ACTION_LABEL[d.action] ?? d.action}`}>
          <KeyValueLine label="Type" value={isUnclassified(d.archetype) ? 'None found' : d.archetype} />
          <KeyValueLine label="Stage" value={capital(d.stage_label)} />
          <div className="mb-1 mt-2 text-xs text-ink-3">
            <Explain label="Data completeness">
              How many of the 10 winner domains have real data behind them. A domain with no
              pipeline yet reads &quot;not yet assessed&quot; and is never counted as a weakness.
            </Explain>
          </div>
          <Bar value={d.completeness * 100} />
          <div className="mt-2 divide-y divide-line">
            {d.domains.map((dom) => <DomainRow key={dom.key} domain={dom} effect={directed ? effect.get(dom.key) : undefined} />)}
          </div>
          {/* Likeness to winners over likeness to failures, so it means nothing with no failure alike. */}
          {alike(failures) > 0 ? <p className="mt-1 text-xs text-ink-3">Winner-to-failure likeness {d.analogues.winner_failure_ratio.toFixed(2)}; above 1 is closer to past winners.</p> : null}
          {alike(winners) > 0 && d.analogues.missing_vs_top_winner.length > 0 && (
            <p className="text-xs text-ink-3">The closest winner had what this lacks: {d.analogues.missing_vs_top_winner.map((label) => labelWords(label, d.domains)).join(', ')}.</p>
          )}
        </OpeningRow>
        <OpeningRow name="Rough scenarios" second="Worked out from the score, not a forecast">
          <p className="mb-2 text-xs text-ink-3">
            A coarse distribution derived from the classifier probability and the risk penalty, not a trained
            competing-risk model. A modelled estimate, never a promise.
          </p>
          <div data-part-tiles className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <OutlookStat title="Doubles (2x)" sub="within 24 months" value={pct(dist.p_2x_24m)} />
            <OutlookStat title="5x" sub="within 36 months" value={pct(dist.p_5x_36m)} />
            <OutlookStat title="10x" sub="within 60 months" value={pct(dist.p_10x_60m)} />
            <OutlookStat title="Ruin" sub="down 80%+ / delisting" value={pct(dist.p_ruin)} danger />
          </div>
          <p className="mt-1.5 text-xs text-ink-3">
            Survivability {dist.survivability} · expected catalyst ~{dist.expected_time_to_catalyst_months} months ·
            typical drawdown {Math.round(dist.expected_max_drawdown_pct)}%
          </p>
          <p className="mt-1 text-xs text-ink-3">{d.analogues.provenance}</p>
        </OpeningRow>
      </ListCard>
    </>
  );
}

const UNTYPED_WORDS = "Where a name has nothing under it, Lyra's rules found no type for it.";

/** Keeps a row's two lines of figures open while they are read, so nothing moves when they arrive. */
const HELD_OPEN = '\u00a0';

/**
 * One name, as the drawing draws it: its last close with that day's move, its last 30 days, and the one area that did
 * most for it, after its mark: the theme it is in, by the icon that theme has on Themes, or its industry where it is in
 * none. A name the gates held back says that in place of a price. A row opens the name's own page, or on a laptop
 * (`onOpen`) the name beside the list.
 */
function NameRow({ row: r, mark, demo, closes, values, range, picked, onOpen }: { row: EWListRow; mark?: Reason; demo: boolean; closes?: RowCloses; values?: Array<number | null>; range: LineRange | null; picked: boolean; onOpen?: () => void }) {
  const priced = r.surfaced && !demo;
  const row = {
    symbol: r.symbol,
    company: r.line ?? undefined,
    value: priced ? (closes?.price.value ?? HELD_OPEN) : undefined,
    sub: priced ? (closes?.price.sub ?? HELD_OPEN) : undefined,
    subTone: priced ? (closes?.price.tone ?? ('flat' as const)) : undefined,
    spark: priced ? <LineRoom values={values} range={range} /> : undefined,
    reasons: [...(mark ? [mark] : []), ...(r.driver ? [r.driver] : [])],
    picked,
    note:
      !r.surfaced || demo ? (
        <>
          {r.gate ? <span className="block break-words text-xs text-ink-2">Failed the {r.gate} gate</span> : null}
          <span className="mt-1 flex flex-wrap gap-1">
            {!r.surfaced ? <Tag kind="caution">Held back</Tag> : null}
            {demo ? <DataMark kind="sample" /> : null}
          </span>
        </>
      ) : undefined,
  };
  if (onOpen) return <TickerRow {...row} onOpen={onOpen} />;
  // Some 300 rows, each a page of its own: nothing is fetched before the reader chooses.
  return <TickerRow {...row} href={`/emerging-winners/${encodeURIComponent(r.symbol)}`} prefetch={false} />;
}

function OutlookStat({ title, sub, value, danger }: { title: string; sub: string; value: string; danger?: boolean }) {
  return (
    <div className="rounded-cell bg-well p-2 text-center">
      <div className={`text-base font-semibold ${danger ? 'text-negative-soft' : 'text-ink'}`}>{value}</div>
      <div className="text-xs text-ink-2">{title}</div>
      <div className="text-xs text-ink-3">{sub}</div>
    </div>
  );
}

/** What the model is trained on, its tested evidence and what is still illustrative: the truth, plainly. */
export function TrainedOnWords({ demo }: { demo: boolean }) {
  return (
    <div className="space-y-3 text-[12.5px] leading-relaxed text-ink-2">
      <p>
        <span className="font-semibold text-ink">Today: real historical outcomes, with a known
        bias.</span>{' '}
        The winner classifier (champion emerging-winner-classifier-real-v1) is a calibrated logistic
        trained on a point-in-time backtest corpus: 991 US symbols, 27,420 quarterly rows (2016-2025),
        matured 12-month first-touch labels, and EDGAR facts as-of entry dates. The corpus is
        survivor-biased - delisted names are absent - so precision is an optimistic bound, and curated
        names were quarantined from training. Every card still shows which domains drove the call:
        same inputs, same output, no black box.
      </p>
      <p>
        <span className="font-semibold text-ink">The backtest evidence, exactly.</span>{' '}
        The current exam is generation 3 (3 Aug 2026), on an untouched one-shot holdout: 1.69x lift at top-5% (90%
        range 1.39 to 2.10) and calibration error 0.084. Read it with three things: picking by volatility alone
        scores 1.40x, and the model&apos;s lead over that is not clear of chance; the sample leaves out delisted companies; and a challenger that scored 2.13x was refused
        because its lead over the champion was not clear of chance.
      </p>
      <p>
        <span className="font-semibold text-ink">What is still illustrative or missing.</span>{' '}
        The analogue library is unchanged: names marked &quot;(ref)&quot; are illustrative reference
        archetypes, not real tickers, until the real point-in-time snapshot store lands. A partial government
        record may show awards while the net amount remains unknown: net obligations include
        funding changes and reversals, while payments and contract ceilings are separate figures.
        Nothing is promoted: the worst quarterly cohort precision is still weak and the
        live-calibration gate has no matured ledger pairs yet, so nothing here is surfaced as truth,
        advice, or a price target.
      </p>
      <p className="text-ink-3">
        {demo
          ? 'You are viewing illustrative output: the engine is built, not switched on. Every card is sample data generated by the real engine.'
          : 'You are viewing beta output: real scores logged to an immutable ledger, not surfaced as truth until they earn it.'}
      </p>
      <Link href="/models" className="inline-flex min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 items-center gap-1 text-sm text-blue-info hover:text-blue-focus">
        Open Model Lab <ArrowRight aria-hidden size={13} />
      </Link>
    </div>
  );
}

/** Names shown before "Show all": the first screen is a short ranked list, not 40 open cards (uplift, mockup explore-emerging-winners). */
const TOP = 6;

const EVERY = 'all';

/** What is open is kept in the address, so a reload keeps it. Nothing is added to the history: the list never left the screen. */
function keepInAddress(all: boolean, name: string | null, group: string, theme: string) {
  const query = new URLSearchParams();
  if (all) query.set('all', '1');
  if (theme !== EVERY) query.set('theme', theme);
  if (group !== EVERY) query.set('group', group);
  if (name) query.set('name', name);
  const words = query.toString();
  window.history.replaceState(null, '', `/emerging-winners${words ? `?${words}` : ''}`);
}

/** Names a tile gives before it counts the rest. */
const NAMED = 3;

/** The names under a theme's count: "ASTS, LUNR, RKLB and 2 more". */
const namesOf = (symbols: string[]) => (symbols.length > NAMED ? `${symbols.slice(0, NAMED).join(', ')} and ${symbols.length - NAMED} more` : symbols.join(', '));
const rankedCount = (count: number) => `${count} ${count === 1 ? 'name' : 'names'}`;

/**
 * The run's ranked names by the Lyra theme they are in, a tile a theme (explore-emerging-winners-b-v3.html). Pressing one
 * lists its names. A theme with no ranked name has no tile, and the foot says how many names are in none.
 */
function ByTheme({ themes, ranked, onPick }: { themes: EWTheme[]; ranked: EWListRow[]; onPick: (slug: string) => void }) {
  const within = ranked.filter(({ theme }) => themes.some(({ slug }) => slug === theme)).length;
  return (
    <section aria-label="By theme" className="terminal-panel rounded-panel px-4 pb-[12px]">
      <h2 className="pt-[12px] text-body font-[650] text-ink">By theme</h2>
      <p className="pb-[12px] text-xs text-ink-3">Press one to see its companies</p>
      <SeriesTiles
        label="Themes with a ranked name"
        tiles={themes.map(({ slug, name }) => {
          const symbols = ranked.filter(({ theme }) => theme === slug).map(({ symbol }) => symbol);
          return { name, icon: themeIcon(slug), figure: rankedCount(symbols.length), note: namesOf(symbols), said: `${name}, ${rankedCount(symbols.length)}: ${namesOf(symbols)}`, onOpen: () => onPick(slug) };
        })}
      />
      <div className="pt-[8px] text-small text-ink-3">
        <p>{within} of the {ranked.length} ranked {within === 1 ? 'is' : 'are'} in a Lyra theme.</p>
        <p>Themes: Lyra research, {RESEARCH_AS_OF}</p>
      </div>
    </section>
  );
}

export function EmergingWinnerView({ list: run }: { list: EmergingWinnerList }) {
  const params = useSearchParams();
  const everyone = run.rows;
  // Kept in the address, so Back from a name's page returns to the whole list, not to its first six.
  const [all, setAll] = useState(params?.get('all') === '1');
  const [picked, setPicked] = useState(params?.get('group') ?? EVERY);
  const [pickedTheme, setPickedTheme] = useState(params?.get('theme') ?? EVERY);
  // On a laptop a name opens beside the list. On a phone it is the name's own page.
  const beside = useBeside();
  const [name, setName] = useState(params?.get('name') ?? null);
  const opened = beside ? everyone.find((r) => r.symbol === name) : undefined;
  const open = (next: string | null) => {
    setName(next);
    keepInAddress(all, next, group, theme?.slug ?? EVERY);
  };
  const showAll = () => {
    setAll(true);
    keepInAddress(true, name, group, theme?.slug ?? EVERY);
  };
  const pick = (next: string) => {
    setPicked(next);
    keepInAddress(all, name, next, EVERY);
  };
  // A theme takes the place of the run's own cards and its groups. Going in or coming out, what was pressed is no longer
  // on the page, so the keyboard goes to what took its place.
  const chooser = useRef<HTMLDivElement>(null);
  const swapped = useRef(false);
  const pickTheme = (next: string) => {
    swapped.current = (next === EVERY) !== (theme === undefined);
    setPickedTheme(next);
    setPicked(EVERY);
    keepInAddress(all, name, EVERY, next);
  };
  const counts = new Map<string, number>();
  for (const { group: its } of everyone) if (its) counts.set(its, (counts.get(its) ?? 0) + 1);
  const chips = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value]) => ({ value, label: value }));
  // A group from the address that this run does not have is every group.
  const group = counts.has(picked) ? picked : EVERY;
  // As with a group, a theme from the address with no ranked name in this run is every theme.
  const byTheme = rankedByTheme(everyone);
  const themes = run.themes.filter(({ slug }) => byTheme.has(slug));
  const theme = themes.find(({ slug }) => slug === pickedTheme);
  /** The theme of a row or an opened name: a name a gate held back has its own too. */
  const themeAtRow = (r: EWListRow) => run.themes.find(({ slug }) => slug === r.theme);
  /** What a row is marked with: its theme, or its industry when it is in none. No row repeats the theme or the group picked. */
  const markOf = (r: EWListRow): Reason | undefined => {
    if (theme) return undefined;
    const its = themeAtRow(r);
    if (its) return themeMark(its);
    const kind = kindMark(r.kind);
    return kind?.short === group ? undefined : kind;
  };
  const themeAt = theme?.slug;
  useEffect(() => {
    if (!swapped.current) return;
    swapped.current = false;
    chooser.current?.focus();
  }, [themeAt]);
  const ranked = theme ? everyone.filter((r) => r.theme === theme.slug) : group === EVERY ? everyone : everyone.filter((r) => r.group === group);
  // The names the risk gates held back come after every ranked name, so they show only when the whole list does:
  // the heading then counts all of them, never just the few that fit.
  const passed = ranked.filter((r) => r.surfaced).length;
  // With nobody past the gates the held-back names are the whole list, so they show straight away.
  const fits = all || ranked.length <= TOP || passed === 0;
  const shown = fits ? ranked : ranked.filter((r) => r.surfaced).slice(0, TOP);
  const surfaced = shown.filter((r) => r.surfaced);
  const blocked = shown.filter((r) => !r.surfaced);
  const { list, column } = useCursorBeside(beside, opened?.symbol, shown.map((r) => r.symbol));
  // The bar is the whole run, whichever group is picked under it. A theme takes its place.
  const past = everyone.filter((r) => r.surfaced).length;
  const heldBack = everyone.length - past;
  // A run has no prices, so each ranked name on screen is asked for by its ticker. A made-up name has none to read.
  const closes = useRowCloses(run.demo ? [] : surfaced.map((r) => r.symbol));
  const drawn = new Map(surfaced.flatMap(({ symbol }) => (closes.rows[symbol] ? [[symbol, percentFromStart(closes.rows[symbol].line)] as const] : [])));
  const range = oneScale([...drawn.values()]);
  const when = run.generated_at ? runTime(run.generated_at) : null;
  const row = (r: EWListRow) => (
    <NameRow
      key={r.symbol}
      row={r}
      mark={markOf(r)}
      demo={run.demo}
      closes={closes.rows[r.symbol]}
      values={drawn.get(r.symbol)}
      range={range}
      picked={opened?.symbol === r.symbol}
      onOpen={beside ? () => open(r.symbol) : undefined}
    />
  );
  const source = run.demo ? 'Emerging Winner model, sample output' : `Emerging Winner model, test run${run.generated_at ? ` ${runDay(run.generated_at)}` : ''}`;
  // Each source is named only when something from it is on the page.
  const also = [...(everyone.some(({ kind }) => kind) ? ['Names and industries: SEC.'] : []), ...(drawn.size > 0 ? ['Prices: Yahoo Finance.'] : [])];

  return (
    <div data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:max-w-none xl:pb-6">
      <PageHeader title="Rising names" sub={theme ? `${theme.name} · ${rankedCount(byTheme.get(theme.slug) ?? 0)} ranked` : 'Small companies that resemble past winners'} {...(theme ? { onBack: () => pickTheme(EVERY) } : { backHref: '/' })} />
      <Beside
        opened={
          opened ? (
            <section ref={column} tabIndex={-1} aria-label={`${opened.symbol} opened`} className={`${OPENED_COLUMN} space-y-[16px]`}>
              <PageHeader title={opened.symbol} sub={opened.line ?? undefined} onBack={() => open(null)} />
              <Opened row={opened} demo={run.demo}>
                <AskedRead key={opened.symbol} symbol={opened.symbol} runAt={run.generated_at} demo={run.demo} theme={themeAtRow(opened)} filed={opened.kind !== null} />
              </Opened>
            </section>
          ) : null
        }
      >
        <div className="space-y-3">
          {/* First on the screen, until the model has earned more: this is a model under test, not a live pick list. */}
          {run.demo ? (
            <Notice kind="caution" icon={FlaskConical} headline="Illustrative examples" lines={['These names are sample output from the engine, not a live run.']} />
          ) : (
            // runTime names its zone and locale, so the server and the browser print the same date.
            <Notice
              kind="caution"
              icon={FlaskConical}
              headline="A test run"
              lines={[
                'The model scores small companies on weekday nights while it is still being tested.',
                when ? `This list is its run of ${when}.` : 'This list is its latest run.',
                // A newer run had no complete result, so this is the whole run before it.
                ...(run.passedOver
                  ? [`A newer run, started ${runTime(run.passedOver.runAt)}, has no complete result yet.`, 'This is the one before it.']
                  : []),
                // Read from the model's own file, so it changes when the model does. Above the ranking, in sight.
                ...(everyone.length > 0 ? [championCautionLine()] : []),
              ]}
            />
          )}

          {/* The run as one bar, to scale: the names it ranked, and the ones a risk gate held back. */}
          {everyone.length > 0 && !theme && (
            <section aria-label="This run" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
              <HeadlineFigure label="Ranked in this run" value={String(past)} note={`from ${everyone.length} small ${everyone.length === 1 ? 'company' : 'companies'}`} />
              <SplitBar
                label={`${past} ranked, ${heldBack} not ranked`}
                parts={[
                  { name: 'Ranked', share: past, tone: 'ink' },
                  { name: 'Not ranked', share: heldBack, tone: 'rest' },
                ]}
              />
              <ChartKeys
                label="Parts of the bar"
                keys={[
                  { name: 'Ranked', slot: 'ink' },
                  { name: 'Not ranked', slot: 'rest' },
                ]}
              />
            </section>
          )}

          {everyone.length === 0 && <p className="text-sub text-ink-2">No candidates in the current run.</p>}
          {everyone.length > 0 && past === 0 && (
            <div className="text-sub text-ink-2">
              <p>No name passed the risk gates in this run.</p>
              <p>The {everyone.length === 1 ? 'name' : `${everyone.length} names`} held back {everyone.length === 1 ? 'is' : 'are'} below.</p>
            </div>
          )}

          {themes.length > 0 ? (
            <div ref={chooser} tabIndex={-1} role="group" aria-label="Choose a theme" className="outline-none">
              {theme ? (
                <Chips label="Themes" value={theme.slug} onChange={pickTheme} oneRow options={[{ value: EVERY, label: 'All' }, ...themes.map(({ slug, label }) => ({ value: slug, label }))]} />
              ) : (
                <ByTheme themes={themes} ranked={everyone.filter((r) => r.surfaced)} onPick={pickTheme} />
              )}
            </div>
          ) : null}

          {chips.length > 1 && !theme ? <Chips label="Groups" value={group} onChange={pick} oneRow options={[{ value: EVERY, label: 'All' }, ...chips]} /> : null}

          <div ref={list} className="space-y-3 empty:hidden">
            {surfaced.length > 0 && (
              <LinedList
                title={theme ? `${theme.label}, highest ranked first` : 'Highest ranked first'}
                label="Ranked names"
                lines={!run.demo}
                drawn={drawn.size > 0}
                range={range}
                more={theme ? <PlainRow name={`Open the ${theme.name} theme`} chevron href={`/themes/${theme.slug}`} /> : undefined}
              >
                {surfaced.map(row)}
              </LinedList>
            )}
            {closes.status === 'failed' ? <p role="status" className="text-sub text-ink-2">{drawn.size > 0 ? 'Some prices could not be read just now.' : 'Prices: data unavailable just now.'}</p> : null}
            <RetryPrices again={closes.again} />

            {blocked.length > 0 && (
              <>
                <h2 className="pt-2 text-sub font-semibold text-ink-2">Filtered out by the risk gates ({blocked.length})</h2>
                <ul className="terminal-panel rounded-panel !border-dashed border-line-strong px-4" aria-label="Held back by the risk gates">{blocked.map(row)}</ul>
              </>
            )}
          </div>

          {!fits && (
            <Action quiet wide onClick={showAll}>
              Show all {ranked.length}
            </Action>
          )}

          {/* Not in the render: how the list is ranked and what the model learned from, one tap deeper. */}
          <ListCard label="More about this list">
            {everyone.length > 0 ? (
              <OpeningRow name="How the list is ranked">
                <div className="space-y-1 text-sub text-ink-2">
                  <p>{run.rankedBy}</p>
                  {run.someUntyped ? <p>{UNTYPED_WORDS}</p> : null}
                </div>
              </OpeningRow>
            ) : null}
            <OpeningRow name="What the model is trained on">
              <TrainedOnWords demo={run.demo} />
            </OpeningRow>
          </ListCard>

          {/* Plain words only: the engine's version id ("emerging-winner-engine-v1-shadow-live") is for the run log, not the page. */}
          <SourceLine words={also.length > 0 ? `${source}. ${also.join(' ')}` : source} href="/models" />
        </div>
      </Beside>
    </div>
  );
}
