'use client';

import { reviewedPublicationHost } from '@/lib/theme-publication-hosts';
import { Sentences, SentencesText } from '@/components/Sentences';
import { Action, KeyValueLine, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import { DataUnavailable } from '@/components/DataUnavailable';
import { SourceLink } from '@/components/SourceLink';
import { OpeningRow, PageHeader } from '@/components/ScreenKitForms';
import { LineRoom, LinedList } from '@/components/radar/LinedList';
import type { RowCloses } from '@/components/radar/useRowCloses';
import { useSmallCapCloses } from '@/components/smallcaps/useSmallCapCloses';
import { ThemeScores } from '@/components/themes/ThemeScores';
import { listedAbroad } from '@/components/themes/listed-abroad';
import { ThemeToday } from '@/components/themes/ThemeToday';
import { useState } from 'react';
import { useKeptOpen } from '@/components/themes/use-kept-open';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';
import { TickerLogo } from '@/components/TickerLogo';
import { RESEARCH_AS_OF, RESEARCH_MONTH } from '@/lib/research-as-of';
import { ResearchCheck } from '@/components/themes/ResearchCheck';
import type { FilingQuestions } from '@/lib/theme-filings';
import { localDayIso, writtenDay } from '@/lib/local-day';
import { noScoreReading, type NoScore } from '@/lib/no-score';
import { roleBasis, themeDefinition, type ThemeDefinition } from '@/lib/theme-library';
import { formatSharePrice } from '@/lib/format';
import { noTickerPageWords, type TickerPageState } from '@/lib/scan-coverage';
import {
  FILING_CAVEAT,
  SIZE_WORDS,
  STATE_WORDS,
  themeStageLine,
  type CapitalEvent,
  type Investor,
  type InvestorAction,
  type ScoredCompany,
  type SupplyChainNode,
  type Theme,
  type ThemeMaturity,
  type ThemeResearchPlace,
  capitalAmount,
  capitalEventSource,
  capitalEventWords,
  scoreParts,
  themeTie,
} from '@/lib/world-radar';

const publicationDay = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

/** Offer dated HTTPS links only on the reviewed issuer and distributor hosts. */
export function themePublication(url: string | undefined, date: string | undefined): string | null {
  if (!url || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const day = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date || day.getTime() > Date.now()) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port ||
        !reviewedPublicationHost(host) || !decodeURIComponent(parsed.pathname).split('/').some((part) => part.trim())) return null;
    return parsed.href;
  } catch { return null; }
}

interface ThemeDossierProps {
  theme: Theme;
  /** What new SEC filings put in question here. Null when none could be read. */
  filings?: FilingQuestions | null;
  /** Where Back goes: the theme's own page when this is its longer idea, else the theme list. */
  backHref?: string;
  nodes: SupplyChainNode[];
  companies: ScoredCompany[];
  /** How many of the companies have yearly figures kept. Null when that could not be read: the row then opens with no count. */
  accounts?: { read: number; total: number } | null;
  events: CapitalEvent[];
  /** Whether each company has a stock page to open. A symbol not named here was not read. */
  tickerPages?: Record<string, TickerPageState>;
  /** The companies the last scan covered and could not score, by symbol. */
  noScores?: Record<string, NoScore>;
  investors: Investor[];
  /** True when the stored filings could not be read: the hand-typed list is then NOT shown in their place. */
  investorsFailed?: boolean;
  /** False on a site with no database: the filings are not connected, which is not the same as none naming this theme. */
  filingsConnected?: boolean;
  /** True when today's scan could not be read: a company's momentum is then unavailable, not unmeasured. */
  scanFailed?: boolean;
}

/** The research's own stage word as a label: "accelerating" as "Accelerating", "bubble-risk" as "Bubble risk". */
const researchStage = (maturity: ThemeMaturity) => maturity.charAt(0).toUpperCase() + maturity.slice(1).replace(/-/g, ' ');

/** What a manager's filing shows they did - past tense, so it never reads as a step for the reader. */
const MOVE_WORD: Record<InvestorAction, string> = { new: 'new', increase: 'added', hold: 'held', reduce: 'trimmed', exit: 'exited', sold_options: 'shares sold, options held', listed: 'listed' };

const MOVE_TONE: Record<InvestorAction, string> = {
  new: 'border-positive/40 bg-positive-tint text-positive',
  increase: 'border-positive/40 bg-positive-tint text-positive',
  reduce: 'border-accent-border bg-accent-tint text-accent',
  exit: 'border-negative/40 bg-negative/10 text-negative-soft',
  sold_options: 'border-accent-border bg-accent-tint text-accent',
  hold: 'border-line-hair bg-panel text-ink-2',
  listed: 'border-line-hair bg-panel text-ink-2',
};

function SectionTitle({ title, meta }: { title: string; meta?: string }) {
  return (
    <div data-name-row="first" className="flex items-baseline justify-between gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-title">{title}</h2>
      {meta ? <span className="font-mono text-xs uppercase tracking-[0.08em] text-ink-3">{meta}</span> : null}
    </div>
  );
}

/** Where to research the theme: outside links from the theme's own content, in the economy report's source-list look. */
export function ResearchPlaces({ places, bare = false }: {
  places: ThemeResearchPlace[];
  /** Inside a row that opens: the row names the block, so its heading is for a screen reader and the card is the row's. */
  bare?: boolean;
}) {
  if (places.length === 0) return null;
  return (
    <section className={bare ? '' : 'terminal-panel rounded-panel p-3'} aria-labelledby="theme-research-title">
      <div className={bare ? 'sr-only' : 'flex items-baseline justify-between gap-2'}>
        <h2 id="theme-research-title" className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-title">Where to research this theme</h2>
        <span className="font-mono text-xs uppercase tracking-[0.08em] text-ink-3">{places.length}</span>
      </div>
      <p className="mt-1 text-xs leading-snug text-ink-3">Outside sources, free to read.</p>
      <p className="text-xs leading-snug text-ink-3">Places to read, not reasons to buy or sell.</p>
      <ul className="mt-2 space-y-2">
        {places.map((place) => (
          <li key={place.url} className="text-xs leading-snug text-ink-3">
            <a
              href={place.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-ink-2 underline-offset-2 hover:text-accent hover:underline min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11"
            >
              {place.name} <ArrowUpRight aria-hidden size={11} />
            </a>
            <p>{place.what}</p>
            <p>{place.limit}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MiniBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded border border-line bg-panel p-1.5">
      <div className="flex items-center justify-between gap-1">
        <p className="text-xs uppercase tracking-[0.12em] text-ink-3">{label}</p>
        <p className="font-mono text-xs font-semibold" style={{ color }}>
          {value}
        </p>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

function DetailBlock({ label, body, tone = 'text-ink-3' }: { label: string; body: string; tone?: string }) {
  return (
    <div>
      <p className={`text-xs font-semibold uppercase tracking-[0.12em] ${tone}`}>{label}</p>
      <p className="mt-0.5 text-xs leading-snug text-ink-title">{body}</p>
    </div>
  );
}

/** What the theme covers and what it leaves out, under the longer idea. */
function WhatCounts({ definition }: { definition: ThemeDefinition }) {
  const { includes, excludes, aliases, example, version, reviewed } = definition;
  const list = (items: string[]) => <ul className="text-sub text-ink-2">{items.map((item) => <li key={item}>{item}</li>)}</ul>;
  return (
    <div className="mt-3 space-y-2">
      <div><p className="text-xs font-semibold text-ink">What counts</p>{list(includes)}</div>
      <div><p className="text-xs font-semibold text-ink">What is left out</p>{list(excludes)}</div>
      <div><p className="text-xs font-semibold text-ink">A clear example</p><p className="text-sub text-ink-2">{example.why}</p></div>
      <div><p className="text-xs font-semibold text-ink">Also called</p><p className="text-sub text-ink-2">{aliases.join(', ')}</p></div>
      <p className="text-xs text-ink-3">A theme is Lyra’s own grouping.</p>
      <p className="text-xs text-ink-3">It is not the industry a company files under.</p>
      <p className="text-xs text-ink-3">Definition {version} · checked {writtenDay(reviewed)}</p>
    </div>
  );
}

/** Whether a dated publication stands behind a company's role, and when the role is due another look. */
function RoleSource({ company }: { company: ScoredCompany }) {
  const basis = roleBasis(company, localDayIso(new Date(Date.now())));
  if (basis.kind === 'lyra-view') return <p className="text-xs text-ink-3"><Sentences plain headline="Lyra’s own view." lines={['No dated source.']} /></p>;
  return <p className="text-xs text-ink-3">{basis.overdue ? 'Role review overdue since' : 'Role review due'} {writtenDay(basis.due)}</p>;
}

function RiskList({ risks }: { risks: string[] }) {
  return (
    <ul className="mt-0.5 space-y-0.5">
      {risks.map((r) => (
        <li key={r} className="text-xs leading-snug text-ink-2">
          • {r}
        </li>
      ))}
    </ul>
  );
}

/**
 * Full theme dossier, as explore-themes-v3.html opens a theme: its companies' average move over a dated chart, the
 * idea, the six readings, the bottlenecks, the top companies (each opening to its full deterministic breakdown) and the
 * way on to the supply map. Why now, the falsifier, the supply chain, capital news, investor activity, the risks and
 * the places to read each wait one tap deeper in a row that opens. Research surface only - every score is a
 * deterministic ranking.
 */
/** "Q4 2025" for a period ending 2025-12-31. */
function quarterOf(periodEnd: string | undefined): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(periodEnd ?? '');
  return m ? `Q${Math.ceil(Number(m[2]) / 3)} ${m[1]}` : null;
}

/** How many companies show before Show all, as the render keeps the list short. */
const TOP_COMPANIES = 5;

/** Keeps a figure's line open while it is read, so nothing moves when it arrives. */
const HELD_OPEN = '\u00a0';
const MOVE_COLOUR = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink-2' } as const;

/** A company's last close over that day's move, at the end of its row. One with no close says so. */
function RowFigure({ closes, reading, abroad }: { closes?: RowCloses; reading: boolean; /** For a listing outside the US and Australia: its price in its own money, and where it trades. */ abroad?: { price: string; place: string } }) {
  if (!closes && !reading) return <span className="shrink-0 text-right text-sub text-ink-3">Price not read</span>;
  return (
    <span className="shrink-0 text-right font-mono tabular-nums">
      <span className="block text-body font-semibold text-ink">{closes ? abroad?.price ?? closes.price.value : HELD_OPEN}</span>{' '}
      <span className={`block text-sub font-semibold ${MOVE_COLOUR[closes?.price.tone ?? 'flat']}`}>{closes ? `${abroad ? `${abroad.place}, ` : ''}${closes.price.sub}` : HELD_OPEN}</span>
    </span>
  );
}

export function ThemeDossier({ theme, filings, backHref = '/themes', nodes, companies, accounts, events, tickerPages = {}, noScores = {}, investors: allInvestors, investorsFailed = false, filingsConnected = true, scanFailed = false }: ThemeDossierProps) {
  // Only managers whose filing is stored are shown, each with its quarter. A hand-typed list is never passed off as a filing.
  const investors = allInvestors.filter((i) => i.source === 'sec');
  const definition = themeDefinition(theme.slug);
  const [openNode, setOpenNode] = useState<string | null>(null);
  const [{ company: openCompany, all: allCompanies }, keepOpen] = useKeptOpen();

  const sortedNodes = [...nodes].sort((a, b) => a.layer - b.layer);
  const sortedEvents = [...events].sort((a, b) => b.date.localeCompare(a.date));
  const themeSymbols = new Set(companies.map((c) => c.symbol));
  const shownCompanies = allCompanies ? companies : companies.slice(0, TOP_COMPANIES);
  // What a company does: its own words from the research, else the first link of the supply chain it sits on.
  const whatItDoes = (company: ScoredCompany) => company.whatItDoes ?? nodes.find((n) => n.id === company.nodes[0])?.name;
  const symbols = companies.map((company) => company.symbol);
  const read = useSmallCapCloses(symbols);
  // Every line on the list shares one scale, so a longer rise is drawn taller.
  const drawn = new Map(shownCompanies.flatMap(({ symbol }) => (read.rows[symbol] ? [[symbol, percentFromStart(read.rows[symbol]!.line)] as const] : [])));
  const range = oneScale([...drawn.values()]);
  const lines = read.status !== 'failed';

  return (
    <div className="min-w-0 space-y-[12px]">
      {/* The render writes the stage into the sub ("Early · 16 companies"), in the same words as the theme list. */}
      <PageHeader title={theme.name} sub={themeStageLine(theme.maturity, companies.length)} backHref={backHref} />
      {companies.length > 0 ? <ThemeToday name={theme.name} companies={symbols} read={read} /> : null}
      <section className="terminal-panel rounded-card p-[16px]">
        <h2 className="text-body font-semibold text-ink">The idea</h2>
        <p className="whitespace-pre-line text-xs text-ink-3">Written in {RESEARCH_AS_OF}.{'\n'}The chart updates separately.</p>
        <p className="mt-1 text-sub text-ink-2">{theme.thesis}</p>
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-sub font-medium text-blue-info">More about the idea</summary>
          <p className="text-sub text-ink-2">{theme.thesisLong}</p>
          {/* One tap deeper, as the render leaves them off the opened theme: how sure the write-up is, the years it covers, and the research's own word for the stage. */}
          <div className="mt-2 space-y-1 text-sub">
            <KeyValueLine label="Confidence" value={`${theme.confidence} of 100`} />
            <KeyValueLine label="Years it covers" value={theme.horizon.replace('-', ' to ')} />
            <KeyValueLine label="Stage in the research" value={researchStage(theme.maturity)} />
          </div>
          {definition ? <WhatCounts definition={definition} /> : null}
        </details>
      </section>
      <ResearchCheck slug={theme.slug} filings={filings} />
      <ThemeScores theme={theme} />
      {theme.bottlenecks.length > 0 && (
        <ListCard title="Bottlenecks">
          {/* The render's row: the bottleneck's name in the row's own weight. The wait it draws beside each is not in the research, so none is shown. */}
          {theme.bottlenecks.map((name) => <PlainRow key={name} name={name} />)}
        </ListCard>
      )}

      {/* The drawing's rows: the logo, the ticker over the company, its 30 days, its price and the day's move. What it does, its score and the rest open under it. */}
      <LinedList title="Top companies" lines={lines && companies.length > 0} drawn={drawn.size > 0} range={range}>
        {companies.length === 0 && <li className="py-3 text-sub text-ink-3">No companies mapped to this theme yet.</li>}
        {shownCompanies.map((company) => {
          const open = openCompany === company.symbol;
          const what = whatItDoes(company);
          const closes = read.rows[company.symbol];
          const abroad = listedAbroad(company.symbol);
          const lastClose = read.closes[company.symbol]?.points.at(-1)?.value;
          const publication = themePublication(company.sourceUrl, company.sourceDate);
          const futureSource = company.sourceDate && Date.parse(company.sourceDate) > Date.now();
          const published = publication && company.sourceDate
            ? publicationDay.format(new Date(company.sourceDate))
            : null;
          const tickerPage = tickerPages[company.symbol] ?? 'unread';
          const noScore = noScores[company.symbol];
          return (
            <li key={company.symbol} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => keepOpen({ company: open ? null : company.symbol })}
                aria-expanded={open}
                data-name-row
                className="flex min-h-[52px] w-full items-center gap-[12px] py-[10px] text-left"
              >
                <TickerLogo symbol={company.symbol} companyName={company.name} size={36} drawn />
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-ink">{company.symbol}</span>{' '}
                  <span data-company className="block break-words text-xs text-ink-3">{company.name}</span>
                </span>{' '}
                {lines ? <LineRoom values={drawn.get(company.symbol)} range={range} /> : null}
                <RowFigure closes={closes} reading={read.status === 'reading'} abroad={abroad && lastClose !== undefined ? { price: formatSharePrice(lastClose, abroad.currency), place: abroad.place } : undefined} />
              </button>
              {open && (
                <div className="mb-3 space-y-2 rounded-control bg-ground p-[12px]">
                  <div className="space-y-1 text-sub">
                    <KeyValueLine label="Company size" value={SIZE_WORDS[company.sizeBucket]} />
                    <KeyValueLine label="Tie to the theme" value={themeTie(company)} />
                  </div>
                  {abroad ? (
                    <div className="text-xs text-ink-3">
                      <p>{`It trades in ${abroad.place}, in ${abroad.money}.`}</p>
                      <p>{`Lyra does not keep ${abroad.place}'s trading days, so it gives no day's move.`}</p>
                      <p>It is not in the theme&apos;s average.</p>
                    </div>
                  ) : null}
                  <p className="text-xs text-ink-3">{company.roleChecked ? `Lyra checked this role on ${writtenDay(company.roleChecked)}.` : `Lyra assessed this role in ${RESEARCH_AS_OF}.`}</p>
                  <RoleSource company={company} />
                  {company.openQuestion ? (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-3">Open question</p>
                      <p className="mt-0.5 text-xs leading-snug text-ink-title"><SentencesText text={company.openQuestion} /></p>
                    </div>
                  ) : null}
                  {what ? <DetailBlock label="What it does" body={what} /> : null}
                  <DetailBlock label="The research so far" body={STATE_WORDS[company.score.state]} />
                  {/* A button must lead somewhere: the stock page only for a name the scan carries, and otherwise the words that say why not. */}
                  {tickerPage === 'scanned' ? (
                    <Action quiet wide href={`/tickers/${encodeURIComponent(company.symbol)}`} prefetch={false}>Open {company.symbol}</Action>
                  ) : (
                    <p className="text-sub text-ink-2">{noTickerPageWords(company.symbol, tickerPage, noScore)}</p>
                  )}
                  <DetailBlock label="Why it matters" body={company.whyItMatters} tone="text-pending" />
                  <DetailBlock
                    label="Evidence"
                    body={futureSource ? 'The cited publication is dated in the future.' : company.evidenceSummary}
                    tone={futureSource ? 'text-ink-3' : 'text-positive'}
                  />
                  {publication && published && (
                    <a href={publication} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm text-blue-info underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-info" aria-label={`Read original publication for ${company.symbol}, ${published}`}>
                      Original publication · {published} <ArrowUpRight size={16} aria-hidden="true" />
                    </a>
                  )}
                  {publication && company.sourceDate && !(company.roleChecked && company.roleChecked >= company.sourceDate) && company.sourceDate.slice(0, 7) > RESEARCH_MONTH && (
                    <p className="text-xs text-ink-3"><Sentences plain headline={`Published after Lyra’s ${RESEARCH_AS_OF} role assessment.`} lines={['Review this later source separately.']} /></p>
                  )}
                  <div>
                    <KeyValueLine label="Research score" value={`${company.score.total} of 100`} />
                    <p className="mt-1 text-xs font-semibold uppercase tracking-[0.12em] text-ink-3">The main parts of its score, each out of 100</p>
                    <div className="mt-1 space-y-1 text-sub">
                      {scoreParts(company.score, scanFailed, noScore && noScoreReading(noScore)).map(({ label, value }) => <KeyValueLine key={label} label={label} value={value} />)}
                    </div>
                    {/* Momentum is the scan's own score, under the name this page gives it. */}
                    {company.score.momentumMeasured && <ScoreLabel />}
                  </div>
                  {company.risks.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-negative-soft">Risks</p>
                      <RiskList risks={company.risks} />
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
        {companies.length > shownCompanies.length ? <PlainRow tall chevron name={`Show all ${companies.length}`} onClick={() => keepOpen({ all: true })} /> : null}
        {accounts === undefined ? null : <PlainRow tall chevron name="By their own accounts" second={accounts ? `Sales growth and profit, ${accounts.read} of ${accounts.total} read` : 'Sales growth and profit'} href={`/themes/${theme.slug}/accounts`} />}
        <PlainRow tall chevron name="See the supply chain" href={`/supply-chain?theme=${theme.slug}`} />
      </LinedList>

      {/* The render stops at See the supply chain. The rest of the dossier waits one tap deeper, a row each. */}
      <ListCard label="More about this theme">
        <OpeningRow name={`The case in ${RESEARCH_AS_OF}`}>
          <p className="text-sub text-ink-2">{theme.whyNow}</p>
        </OpeningRow>
        <OpeningRow name="What would prove this wrong">
          <p className="text-sub text-ink-2">{theme.falsifier}</p>
        </OpeningRow>
        <OpeningRow name="Supply chain">
          <p className="pb-2 text-xs text-ink-3"><Sentences plain headline="Layer 1 shows demand." lines={['A research link alone does not establish a contract.']} /></p>
          <div className="space-y-1.5">
            {sortedNodes.length === 0 && <p className="text-xs text-ink-3">No supply-chain nodes mapped for this theme yet.</p>}
            {sortedNodes.map((node) => {
              const open = openNode === node.id;
              return (
                <div key={node.id} className="overflow-hidden rounded-cell border border-line bg-panel-deep">
                  <button
                    type="button"
                    onClick={() => setOpenNode(open ? null : node.id)}
                    aria-expanded={open}
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left transition hover:bg-panel max-md:min-h-11"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span data-keeps-size className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-blue-deep bg-blue-tint font-mono text-xs font-semibold text-pending">
                        {node.layer}
                      </span>
                      <div className="min-w-0">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <p className="text-[12px] font-semibold text-ink">{node.name}</p>
                          {node.bottleneck >= 70 && (
                            <span className="shrink-0 rounded border border-accent-border bg-accent-tint px-1.5 py-0.5 font-mono text-xs uppercase tracking-[0.08em] text-accent">
                              Bottleneck
                            </span>
                          )}
                        </div>
                        {!open && <p className="text-xs text-ink-3">{node.description}</p>}
                      </div>
                    </div>
                    <ChevronDown aria-hidden size={14} className={`shrink-0 text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && (
                    <div className="space-y-2 border-t border-line px-2.5 py-2">
                      <p className="text-xs leading-snug text-ink-3">{node.description}</p>
                      <DetailBlock label="Why it matters" body={node.whyItMatters} tone="text-pending" />
                      <div data-stack className="grid gap-1.5 sm:grid-cols-3">
                        <MiniBar label="Scarcity" value={node.scarcity} color="var(--lyra-blue-info)" />
                        <MiniBar label="Bottleneck" value={node.bottleneck} color="var(--lyra-accent)" />
                        <MiniBar label="Pricing power" value={node.pricingPower} color="var(--lyra-positive)" />
                      </div>
                      {node.commodities.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-3">Commodities</p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {node.commodities.map((c) => (
                              <span key={c} className="rounded border border-line-strong bg-panel px-1.5 py-0.5 font-mono text-xs text-ink-2">
                                {c}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {node.risks.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-negative-soft">Risks</p>
                          <RiskList risks={node.risks} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </OpeningRow>
        {/* Each event as the theme list writes it: what happened in words, who and when, then the story and its source. */}
        <OpeningRow name="Capital archive">
          {sortedEvents.length === 0 && <p className="text-xs text-ink-3">No capital events in this archive.</p>}
          <ul>
            {sortedEvents.map((event) => {
              const amount = capitalAmount(event.amountUsdM);
              const words = capitalEventWords(event);
              return (
                <li key={event.id} className="border-b border-line py-2 last:border-0">
                  <p className="text-sub font-semibold text-ink">{amount ? `${amount} ${words}` : `${words.charAt(0).toUpperCase()}${words.slice(1)}`}</p>
                  <p className="text-xs text-ink-3">{event.actor} · {writtenDay(event.date)}</p>
                  <p className="mt-1 text-sub text-ink-2">{event.summary}</p>
                  <SourceLink name={capitalEventSource(event)} href={event.sourceUrl} className="mt-1" />
                </li>
              );
            })}
          </ul>
        </OpeningRow>
        <OpeningRow name="Investors in this theme">
          <div className="space-y-2">
            {investorsFailed && (
              <DataUnavailable what="the investor filings" />
            )}
            {!investorsFailed && !filingsConnected && (
              <Notice kind="info" headline="Filings are not connected on this site." lines={['Investor activity appears here once they are.']} />
            )}
            {!investorsFailed && filingsConnected && investors.length === 0 && (
              <Notice kind="info" headline="No stored filing names this theme's companies yet." lines={['Investor activity appears here when one does.']} />
            )}
            {!investorsFailed && filingsConnected && investors.length > 0 && (
              <>
                <section>
                  <SectionTitle title="Investor activity" meta={`${investors.length} tracked managers`} />
                  <div className="mt-2 space-y-1.5">
                    {investors.map((investor) => {
                      const moves = investor.moves.filter((m) => themeSymbols.has(m.symbol));
                      if (moves.length === 0) return null;
                      return (
                        <div key={investor.id} className="rounded-cell border border-line bg-panel-deep p-2">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <p className="text-xs font-semibold text-ink">{investor.firm}</p>
                            <p className="min-w-0 text-xs text-ink-3">{investor.name}</p>
                            <p className="ml-auto shrink-0 font-mono text-xs uppercase tracking-[0.08em] text-ink-3">
                              {investor.filingType} · {quarterOf(investor.periodEnd) ?? investor.filingDate}
                            </p>
                            {moves.some((m) => m.action === 'new' || m.action === 'increase') && (
                              <p className="basis-full text-xs text-ink-3">
                                {investor.comparedWithPeriod
                                  ? `New and added are against ${quarterOf(investor.comparedWithPeriod) ?? 'its previous filing'}.`
                                  : 'New and added are against its previous filing.'}
                              </p>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {moves.map((move) => (
                              <span
                                key={`${investor.id}-${move.symbol}`}
                                className={`rounded border px-1.5 py-0.5 font-mono text-xs ${MOVE_TONE[move.action]}`}
                              >
                                {move.symbol} · {MOVE_WORD[move.action]}
                                {move.weightPct !== undefined ? ` · ${move.weightPct}%` : ''}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
                <p className="text-xs leading-snug text-ink-3">{FILING_CAVEAT}</p>
                <p className="text-xs leading-snug text-ink-3">Each manager&apos;s stored filing holds its 15 largest positions, so a name that is not listed may still be held.</p>
              </>
            )}
          </div>
        </OpeningRow>
        <OpeningRow name="Theme risks">
          <ul className="space-y-1">
            {theme.risks.map((r) => (
              <li key={r} className="text-sub text-ink-2">
                • {r}
              </li>
            ))}
          </ul>
        </OpeningRow>
        {/* Shown only when the theme carries a list of places to read. */}
        {(theme.research ?? []).length > 0 && (
          <OpeningRow name="Where to research this theme">
            <ResearchPlaces places={theme.research ?? []} bare />
          </OpeningRow>
        )}
      </ListCard>
    </div>
  );
}
