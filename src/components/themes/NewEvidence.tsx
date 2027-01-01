'use client';

import { Suspense, use, useLayoutEffect, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronRight, CircleAlert, Info } from 'lucide-react';
import { SKELETON } from '@/components/phone/Figure';
import { Action, ICON, ListCard, Notice, SourceLine } from '@/components/ScreenKit';
import { PageHeader, Segmented, Sheet } from '@/components/ScreenKitForms';
import { SentencesText } from '@/components/Sentences';
import { AskAgain } from '@/components/themes/AskAgain';
import { EvidenceBadge, EvidenceKeys, EvidenceLogo, EvidenceStrip } from '@/components/themes/EvidenceMarks';
import { themePublication } from '@/components/themes/ThemeDossier';
import { noYear, sevenDaysTo, withWeekday, writtenDay } from '@/lib/local-day';
import { evidenceByIndustry, evidenceWeek, type EvidenceCompany, type EvidenceTheme, type EvidenceWeek } from '@/lib/new-evidence';
import { filingsWatched, type FilingQuestions } from '@/lib/theme-filings';
import { roleReviewDue } from '@/lib/theme-library';
import { getThemes, type ThemeCompany } from '@/lib/world-radar';

/** 'none' where there is no database (Solo), so there is nothing to ask again. Null when the read failed. */
export type Industries = Promise<Record<string, string> | 'none' | null>;

/** What is open over the week. On a laptop the first two are on the page already, so only a theme takes its place. */
type View = 'questions' | 'themes' | `theme:${string}`;
const KEY = 'newEvidenceView';
const CARD = 'terminal-panel min-w-0 rounded-panel';
const CARD_TITLE = 'px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink';
/** Every row, day and company is a press of 44px or more, with a ring for the keyboard. */
const PRESS = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-focus';

const themeName = (slug: string) => getThemes().find((theme) => theme.slug === slug)?.name ?? slug;
const companies = (count: number) => `${count} ${count === 1 ? 'company' : 'companies'}`;

function viewIn(state: unknown): View | null {
  const kept = (state as Record<string, unknown> | null)?.[KEY];
  if (kept === 'questions' || kept === 'themes') return kept;
  return typeof kept === 'string' && getThemes().some(({ slug }) => kept === `theme:${slug}`) ? (kept as View) : null;
}
const toTop = () => document.documentElement.scrollTo?.({ top: 0, behavior: 'instant' });

/** The view, kept with the page's place in the history, so Back closes what was opened and then leaves the page. */
function useView(): { view: View | null; open: (next: View) => void; back: () => void } {
  const [view, setView] = useState<View | null>(null);
  useLayoutEffect(() => setView(viewIn(window.history.state)), []);
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      setView(viewIn(event.state));
      toTop();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return {
    view,
    open: (next) => {
      if (next === view) return;
      setView(next);
      // Next keeps its own values in the same place, so they are carried along.
      window.history.pushState({ ...(window.history.state as Record<string, unknown> | null), [KEY]: next }, '', window.location.href);
      toTop();
    },
    back: () => {
      if (viewIn(window.history.state)) window.history.back();
      else setView(null);
    },
  };
}

function Tile({ figure, label, tone, onOpen }: { figure: number; label: string; tone: string; onOpen?: () => void }) {
  const inside = (
    <>
      <span className={`block font-mono text-title font-bold tracking-[-0.01em] tabular-nums ${tone}`}>{figure}</span>{' '}
      <span className="flex items-center gap-[4px] text-small text-ink-3">
        {label}
        {onOpen ? <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0" /> : null}
      </span>
    </>
  );
  const look = 'terminal-panel min-h-11 min-w-0 rounded-card p-[12px] text-left';
  return onOpen ? <button type="button" onClick={onOpen} className={`${look} ${PRESS} transition hover:bg-well`}>{inside}</button> : <div className={look}>{inside}</div>;
}

/** Seven days as seven columns: what came out on each, or a dash. */
function DayByDay({ week, today, onDay }: { week: EvidenceWeek; today: string; onDay: (date: string) => void }) {
  return (
    <section aria-label="Day by day" className={CARD}>
      <h2 className={CARD_TITLE}>Day by day</h2>
      <ol data-days className="grid grid-cols-7 px-[6px] pb-[12px] pt-[8px]">
        {week.days.map(({ date, companies: out }) => {
          const [weekday, day] = withWeekday(date).split(' ');
          const look = `grid min-h-[92px] w-full content-start justify-items-center gap-[4px] rounded-control py-[6px] text-small text-ink-3 ${date === today ? 'bg-blue-tint' : ''}`;
          const inside = (
            <>
              <span>{weekday}</span>
              <b className="text-sub font-semibold text-ink">{day}</b>
              {out[0] ? <EvidenceLogo symbol={out[0].symbol} name={out[0].name} size={32} /> : <span aria-hidden className="mt-[14px] h-[2px] w-[12px] rounded-full bg-line-strong" />}
              {out.length > 1 ? <span aria-hidden>{`+${out.length - 1}`}</span> : null}
            </>
          );
          return (
            <li key={date} aria-current={date === today ? 'date' : undefined} className="min-w-0">
              {out.length ? (
                <button type="button" onClick={() => onDay(date)} className={`${look} ${PRESS}`}>
                  {inside}
                  <span className="sr-only">{out.map(({ name }) => name).join(', ')}</span>
                </button>
              ) : (
                <div className={look}>{inside}<span className="sr-only">Nothing came out</span></div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function CameOutRow({ one, onOpen }: { one: EvidenceCompany; onOpen: (symbol: string) => void }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" data-day-row onClick={() => onOpen(one.symbol)} className={`flex min-h-[52px] w-full items-center gap-[12px] py-[8px] text-left ${PRESS}`}>
        <EvidenceLogo symbol={one.symbol} name={one.name} size={36} />
        <span className="min-w-0 flex-1 break-words">
          <span className="block text-body font-semibold text-ink">{one.name}</span>
          <span className="block text-small text-ink-3"><SentencesText text={one.company.evidenceSummary} /></span>
        </span>
        {one.published ? <time dateTime={one.published} className="shrink-0 text-small text-ink-3">{withWeekday(one.published).split(' ').slice(0, 2).join(' ')}</time> : null}
        <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </button>
    </li>
  );
}

/** Companies as a grid of logos. `under` is a second line, such as a day. */
function LogoGrid({ list, onOpen, badge = false, under }: { list: EvidenceCompany[]; onOpen: (symbol: string) => void; badge?: boolean; under?: (one: EvidenceCompany) => ReactNode }) {
  return (
    <ul data-tight-words data-trend-tiles className="grid grid-cols-[repeat(auto-fill,minmax(70px,1fr))] gap-x-[4px] gap-y-[12px] px-[12px] pb-[12px] pt-[8px]">
      {list.map((one) => (
        <li key={one.symbol} className="min-w-0">
          <button type="button" onClick={() => onOpen(one.symbol)} className={`grid min-h-[64px] w-full content-start justify-items-center gap-[4px] rounded-control text-center text-small leading-[1.25] text-ink-2 ${PRESS}`}>
            <span className="relative">
              <EvidenceLogo symbol={one.symbol} name={one.name} size={44} />
              {badge && (one.state === 'new' || one.state === 'question') ? <EvidenceBadge state={one.state} /> : null}
            </span>
            <span className="max-w-full break-words">{one.name}</span>
            {under?.(one)}
          </button>
        </li>
      ))}
    </ul>
  );
}

function ThemeRows({ themes, onTheme }: { themes: EvidenceTheme[]; onTheme: (slug: string) => void }) {
  return (
    <section aria-label="One square, one company" className={`${CARD} overflow-hidden`}>
      <div className="grid grid-cols-1 lg:grid-cols-2">
        <h2 data-name-row="first" className={`${CARD_TITLE} flex justify-between gap-[8px]`}>
          <span>One square, one company</span>
          <span className="whitespace-nowrap">To check</span>
        </h2>
        <p aria-hidden className={`${CARD_TITLE} text-right max-lg:hidden`}>To check</p>
      </div>
      <div className="px-[16px] pb-[8px]"><EvidenceKeys /></div>
      <ul className="grid grid-cols-1 lg:grid-cols-2">
        {themes.map((theme) => (
          <li key={theme.slug} className="min-w-0 border-t border-line lg:even:border-l">
            <button type="button" onClick={() => onTheme(theme.slug)} className={`grid min-h-[58px] w-full content-center gap-[6px] px-[16px] py-[8px] text-left text-sub font-semibold text-ink ${PRESS}`}>
              <span className="flex items-center justify-between gap-[8px]">
                <span className="min-w-0 break-words">{theme.name}</span>
                <span className="tabular-nums">{theme.toCheck}<span className="sr-only"> to check. </span></span>
              </span>
              <EvidenceStrip companies={theme.companies} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function IndustryRows({ week, industries, onOpen }: { week: EvidenceWeek; industries: Industries; onOpen: (symbol: string) => void }) {
  const read = use(industries);
  const list = week.themes.flatMap((theme) => theme.companies).filter(({ state }) => state === 'new' || state === 'question');
  if (!list.length) return <Notice icon={Info} headline="Nothing new, and no open question" />;
  if (read === 'none') return <Notice icon={Info} headline="Industries are not connected on this site." lines={['The companies still show by theme.']} />;
  if (!read) return (
    <>
      <Notice kind="trouble" icon={CircleAlert} headline="The industries did not load" lines={['The companies still show by theme.']} />
      <AskAgain />
    </>
  );
  return (
    <section aria-label="New, or with a question" className={CARD}>
      <h2 className={CARD_TITLE}>New, or with a question</h2>
      <div className="px-[16px] pb-[8px]"><EvidenceKeys only={['new', 'question']} /></div>
      {evidenceByIndustry(list, (symbol) => read[symbol] ?? null).map(({ industry, companies: own }) => (
        <section key={industry ?? ''} aria-label={industry ?? 'No industry on file'} className="border-t border-line">
          <h3 className="px-[16px] pt-[12px] text-sub font-semibold text-ink">{industry ?? 'No industry on file'}</h3>
          <LogoGrid list={own} onOpen={onOpen} badge />
        </section>
      ))}
    </section>
  );
}

/** Whole months from the day a source came out to today. */
function monthsOld(published: string, today: string): number {
  const [from, to] = [published, today].map((day) => day.split('-').map(Number)) as [number[], number[]];
  return (to[0]! - from[0]!) * 12 + to[1]! - from[1]! - (to[2]! < from[2]! ? 1 : 0);
}
const DAY_MS = 86_400_000;
/** The bars run to two years, so the one-year mark is the middle. An older source fills its bar, and its months say how old. */
const SCALE_DAYS = 730;

function HowOld({ theme, today, onOpen }: { theme: EvidenceTheme; today: string; onOpen: (symbol: string) => void }) {
  const list = [...theme.companies].sort((a, b) => (a.published ?? '').localeCompare(b.published ?? '') || a.symbol.localeCompare(b.symbol));
  const row = 'grid grid-cols-[84px_minmax(0,1fr)_64px] items-center gap-[8px]';
  return (
    <section aria-label="How old is each source?" className={CARD}>
      <h2 className={CARD_TITLE}>How old is each source?</h2>
      <div aria-hidden data-pair-row className={`${row} px-[16px] text-small text-ink-2`}><span /><span className="text-center">1 year</span><span /></div>
      <ul className="px-[16px] pb-[8px]">
        {list.map((one) => {
          const share = one.published ? Math.min(1, (Date.parse(today) - Date.parse(one.published)) / DAY_MS / SCALE_DAYS) : 0;
          const colour = one.state === 'question' ? 'bg-pending' : one.state === 'old' ? 'bg-accent' : 'bg-teal';
          return (
            <li key={one.symbol}>
              <button type="button" data-pair-row="bar" onClick={() => onOpen(one.symbol)} className={`${row} min-h-11 w-full text-left text-sub ${PRESS}`}>
                <span className="font-semibold text-ink">{one.symbol}</span>
                <span aria-hidden className="relative block h-[12px]">
                  <span className="absolute -bottom-[6px] -top-[6px] left-1/2 w-px bg-line-strong" />
                  <span data-age={one.state} className={`absolute inset-y-0 left-0 rounded-r-[4px] ${colour}`} style={{ width: `${(share * 100).toFixed(1)}%` }} />
                </span>
                <span className="text-right tabular-nums text-ink">
                  {one.published ? `${monthsOld(one.published, today)} mo` : 'None'}
                  <span className="sr-only">{`${one.published ? '' : ', no source'}${one.state === 'question' ? ', open question' : one.state === 'old' ? ', to check' : ''}`}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <ul aria-label="What a colour means" className="flex flex-wrap gap-x-[12px] gap-y-[4px] px-[16px] pb-[12px] text-small text-ink-2">
        {([['bg-accent', 'To check'], ['bg-teal', 'Under a year'], ['bg-pending', 'Question']] as const).map(([colour, name]) => (
          <li key={name} className="inline-flex min-h-[24px] items-center gap-[6px]"><span aria-hidden className={`h-[10px] w-[10px] rounded-full ${colour}`} />{name}</li>
        ))}
      </ul>
    </section>
  );
}

/** Who put it out, as far as its address says: the SEC's own site, or the site it is on. */
function publisher(url: string): string {
  const host = new URL(url).hostname.replace(/^www\./, '');
  return host === 'sec.gov' ? 'filed with the SEC' : `on ${host}`;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="flex min-h-[52px] flex-col justify-center border-b border-line py-[6px] last:border-b-0">
      <span className="text-small text-ink-3">{label}</span>
      <span className="break-words text-body font-semibold leading-[1.3] text-ink">{children}</span>
    </li>
  );
}

function SourceOf({ one, today }: { one: EvidenceCompany; today: string }) {
  const { company, published } = one;
  const link = themePublication(company.sourceUrl, company.sourceDate);
  const due = published ? roleReviewDue(published) : null;
  return (
    <div className="grid gap-[12px]">
      <div className="flex items-center gap-[12px]">
        <EvidenceLogo symbol={one.symbol} name={one.name} size={44} />
        <p className="min-w-0 break-words text-body font-semibold leading-[1.35] text-ink"><SentencesText text={company.evidenceSummary} /></p>
      </div>
      <ul>
        <Fact label="Came out">{published ? `${withWeekday(published).split(' ')[0]} ${writtenDay(published)}${link ? `, ${publisher(link)}` : ''}` : 'No dated source'}</Fact>
        <Fact label="Backs its place in">{themeName(one.theme)}</Fact>
        {company.openQuestion ? <Fact label="What is still open"><SentencesText text={company.openQuestion} /></Fact> : null}
        {due ? <Fact label={due < today ? 'Was due a check by' : 'Check again by'}>{writtenDay(due)}</Fact> : null}
      </ul>
      {link ? (
        <Action wide external href={link}>
          Open the source
          <ArrowUpRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="ml-[6px] shrink-0" />
          <span className="sr-only">, opens in a new tab</span>
        </Action>
      ) : null}
      {one.filing ? (
        <Action wide quiet external href={one.filing.url}>
          Open the filing
          <ArrowUpRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="ml-[6px] shrink-0" />
          <span className="sr-only">, opens in a new tab</span>
        </Action>
      ) : null}
    </div>
  );
}

/**
 * New evidence across every theme (explore-new-evidence-v3.html): what came out in the seven days to today, what is due
 * a check and what is still open. A source counts by the day it was published, never by the day Lyra read it. On a
 * phone the week comes first and each part opens over it; a laptop has them on one page.
 */
export function NewEvidence({ today, industries, filings, companies: given }: {
  /** The reader's day, as YYYY-MM-DD. */
  today: string;
  /** Each company's own industry, still being read when the page is sent. Null when it could not be. */
  industries: Industries;
  /** What new SEC filings put in question. Null when no company's list could be read: the page says so. Left out, none were asked for. */
  filings?: FilingQuestions | null;
  /** Left out, it is every company in the themes. */
  companies?: ThemeCompany[];
}) {
  const week = useMemo(() => evidenceWeek(today, given, filings?.bySymbol), [today, given, filings]);
  const { view, open, back } = useView();
  const [by, setBy] = useState<'theme' | 'industry'>('theme');
  const [sheet, setSheet] = useState<{ day?: string; symbol?: string } | null>(null);
  const all = useMemo(() => new Map(week.themes.flatMap((theme) => theme.companies).map((one) => [one.symbol, one])), [week]);
  const openCompany = (symbol: string) => setSheet((was) => ({ day: was?.day, symbol }));
  const openDay = (date: string) => {
    const out = week.days.find((day) => day.date === date)?.companies ?? [];
    setSheet(out.length === 1 ? { symbol: out[0]!.symbol } : { day: date });
  };

  const one = sheet?.symbol ? all.get(sheet.symbol) : undefined;
  const day = sheet?.day ? week.days.find(({ date }) => date === sheet.day) : undefined;
  const sheets = one ? (
    <Sheet key="company" open title={one.name} onClose={() => setSheet(null)} onBack={day ? () => setSheet({ day: day.date }) : undefined}><SourceOf one={one} today={today} /></Sheet>
  ) : day ? (
    <Sheet key="day" open title={`Came out ${withWeekday(day.date)}`} onClose={() => setSheet(null)}>
      <ul>{day.companies.map((out) => <CameOutRow key={out.symbol} one={out} onOpen={openCompany} />)}</ul>
    </Sheet>
  ) : null;
  const source = filings === undefined ? <SourceLine source="Company filings and releases" /> : <SourceLine lines={[{ text: 'Company filings and releases' }, { text: filingsWatched(filings, week.counts.total) }]} />;

  const theme = view?.startsWith('theme:') ? week.themes.find(({ slug }) => view === `theme:${slug}`) : undefined;
  if (theme) {
    const asked = theme.companies.filter(({ state }) => state === 'question').length;
    const parts = [...(theme.toCheck ? [`${theme.toCheck} to check`] : []), ...(asked ? [`${asked} ${asked === 1 ? 'question' : 'questions'}`] : [])];
    return (
      <>
        <PageHeader title={theme.name} sub={`${companies(theme.companies.length)}${parts.length ? `: ${parts.join(', ')}` : ''}`} onBack={back} />
        <HowOld theme={theme} today={today} onOpen={openCompany} />
        {source}
        {sheets}
      </>
    );
  }

  const { counts, cameOut, questions, newest, dueNext } = week;
  const span = sevenDaysTo(today);
  /** Hidden on a phone unless it is what is open there. */
  const phone = (when: View | null) => (view === when ? '' : ' max-lg:hidden');
  const byTheme = by === 'theme';
  const last = newest?.published ? `The last one was ${newest.name}, ${withWeekday(newest.published)}${newest.published.slice(0, 4) === today.slice(0, 4) ? '' : ` ${newest.published.slice(0, 4)}`}.` : undefined;
  return (
    <>
      <div className={`grid min-w-0 grid-cols-1 items-start gap-[12px] lg:grid-cols-2 lg:gap-[16px] ${byTheme ? '' : 'lg:grid-rows-[auto_auto_1fr]'}`}>
        <div className="min-w-0 space-y-[12px]">
          {/* A laptop has the menu beside the page, so the drawing leaves the arrow out there. */}
          <div className="lg:[&_[aria-label=Back]]:hidden">
            {view ? <PageHeader title="New evidence" sub={view === 'themes' ? `Every theme, ${companies(counts.total)}` : span} onBack={back} /> : <PageHeader title="New evidence" sub={span} backHref="/themes" />}
          </div>
          <div data-stack className={`grid grid-cols-3 gap-[8px]${view === 'themes' ? ' max-lg:hidden' : ''}`}>
            <Tile figure={counts.new} label="New" tone="text-blue-info" />
            <Tile figure={counts.toCheck} label="To check" tone="text-accent" />
            <Tile figure={counts.questions} label={counts.questions === 1 ? 'Question' : 'Questions'} tone="text-pending" onOpen={questions.length ? () => { setBy('theme'); open('questions'); } : undefined} />
          </div>
        </div>
        {questions.length ? (
          <div className={`min-w-0${phone('questions')}${byTheme ? '' : ' lg:hidden'}`}>
            <div data-testid="questions-phone" className="lg:hidden">
              <ListCard title="Open questions">
                {questions.map((asked) => (
                  <li key={asked.symbol} className="border-b border-line last:border-b-0">
                    <button type="button" onClick={() => openCompany(asked.symbol)} className={`flex min-h-[76px] w-full items-center gap-[12px] py-[8px] text-left ${PRESS}`}>
                      <EvidenceLogo symbol={asked.symbol} name={asked.name} size={44} />
                      <span className="min-w-0 flex-1 break-words">
                        <span className="block text-body font-semibold leading-[1.3] text-ink"><SentencesText text={asked.company.openQuestion!} /></span>
                        <span className="block text-small text-ink-3">{`${asked.name} · ${themeName(asked.theme)}`}</span>
                      </span>
                      <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
                    </button>
                  </li>
                ))}
              </ListCard>
            </div>
            <section data-testid="questions-laptop" aria-label="Open questions" className={`${CARD} max-lg:hidden`}>
              <h2 className={CARD_TITLE}>Open questions</h2>
              <LogoGrid list={questions} onOpen={openCompany} />
            </section>
          </div>
        ) : null}
        <div className={`min-w-0 ${byTheme ? 'lg:col-span-2' : 'lg:col-start-1'}${phone(null)}`}>
          <DayByDay week={week} today={today} onDay={openDay} />
        </div>
        {cameOut.length ? (
          <div className={`min-w-0 ${byTheme ? 'lg:hidden' : 'lg:col-start-1'}${phone(null)}`}>
            <ListCard title="What came out">{cameOut.map((out) => <CameOutRow key={out.symbol} one={out} onOpen={openCompany} />)}</ListCard>
          </div>
        ) : (
          <div className={`min-w-0 space-y-[12px] ${byTheme ? 'lg:col-span-2' : 'lg:col-start-1'}${phone(null)}`}>
            <Notice headline="Nothing new this week" lines={last ? [last] : undefined} />
            {dueNext.length ? (
              <section aria-label="Turns a year old next" className={CARD}>
                <h2 className={CARD_TITLE}>Turns a year old next</h2>
                <LogoGrid list={dueNext.map(({ company }) => company)} onOpen={openCompany} under={({ published }) => (published ? <b className="font-semibold text-ink">{noYear(roleReviewDue(published))}</b> : null)} />
              </section>
            ) : null}
          </div>
        )}
        <div className={`min-w-0 space-y-[12px] ${byTheme ? 'lg:col-span-2' : 'lg:col-start-2 lg:row-span-3 lg:row-start-1'}${phone('themes')}`}>
          <div className={byTheme ? 'lg:w-1/2' : undefined}>
            <Segmented label="Show the companies" value={by} onChange={setBy} options={[{ value: 'theme', label: 'By theme' }, { value: 'industry', label: 'By industry' }]} />
          </div>
          {byTheme ? <ThemeRows themes={week.themes} onTheme={(slug) => open(`theme:${slug}`)} /> : (
            <Suspense fallback={<div aria-busy className={`${CARD} grid gap-[12px] p-[16px]`}><span className="sr-only">Reading the industries</span><span aria-hidden data-skeleton className={`block h-[14px] w-[55%] ${SKELETON}`} /><span aria-hidden data-skeleton className={`block h-[72px] ${SKELETON}`} /></div>}>
              <IndustryRows week={week} industries={industries} onOpen={openCompany} />
            </Suspense>
          )}
        </div>
        <div className={`min-w-0 lg:hidden${phone(null)}`}>
          <Action quiet wide onClick={() => open('themes')}>See every theme</Action>
        </div>
      </div>
      {view === 'themes' && !byTheme ? <SourceLine words="Industry: the SEC's own code for each company" /> : source}
      {sheets}
    </>
  );
}
