'use client';

import { Suspense, use, useState, type ReactNode } from 'react';
import { Banknote, CalendarClock, CircleAlert, RotateCw } from 'lucide-react';
import { Action, HeadlineFigure, ICON, IconTile, Notice } from '@/components/ScreenKit';
import { oneOf, onOrOff, useKeptChoice } from '@/components/use-kept-choice';
import { ChartKeys, DatesLine, SplitBar, type SeriesSlot } from '@/components/ScreenKitCharts';
import { Chips, PageHeader, Segmented } from '@/components/ScreenKitForms';
import { SeriesTiles, type SeriesTile } from '@/components/ScreenKitSeriesTiles';
import { SKELETON } from '@/components/phone/Figure';
import { OPENED_COLUMN, useBeside, useCursorBeside } from '@/components/radar/Beside';
import { LinedList } from '@/components/radar/LinedList';
import { useSmallCapCloses } from '@/components/smallcaps/useSmallCapCloses';
import { ThemeScores } from '@/components/themes/ThemeScores';
import { ThemeToday, averageOf } from '@/components/themes/ThemeToday';
import { themeSides, type ThemesDay } from '@/components/themes/day';
import { themeIcon } from '@/components/themes/theme-icons';
import { NoFiguresYet } from '@/components/market/NoFiguresYet';
import { SourceLink } from '@/components/SourceLink';
import { AskAgain } from '@/components/themes/AskAgain';
import { TurningCard } from '@/components/themes/TurningCard';
import { TryAgain } from '@/components/TryAgain';
import type { TurningRead } from '@/lib/market/turning-read';
import { capitalAmount, capitalEventSource, capitalEventWords, getThemeCompanies, themeStage, themeStageLine, type Theme, type CapitalEvent } from '@/lib/world-radar';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { withWeekday, writtenDay } from '@/lib/local-day';
import { formatMove, moveSide } from '@/lib/updates/flat-band';

/** The page carries the name the menu opens it by (nav-pages.ts). explore-themes.html still heads it World Radar, the name it had before. */
const TITLE = 'Themes';

/** The card's name says how many, in a word, as the drawing writes "All eleven themes"; digits past twenty. */
const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const allThemes = (count: number) => (count === 1 ? 'The one theme' : `All ${COUNT_WORDS[count] ?? count} themes`);
const companyCount = (count: number) => `${count} ${count === 1 ? 'company' : 'companies'}`;

/** The dot each stage has on its tiles, in the drawing's colours. Bubble risk and Cooling have no colour in it, and no theme today. */
const STAGE_SLOT: Record<string, SeriesSlot> = { Early: 0, Scaling: 6, Mature: 1 };

/** Keeps a line of figures open while it is read, so nothing moves when it arrives. */
const HELD_OPEN = '\u00a0';

/** "Nuclear and Uranium", as the render writes the research's "Nuclear & Uranium". */
const themeWords = (name: string) => name.replace(/\s*&\s*/g, ' and ');
const sentenceStart = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** A news row's day, as the render writes it: "2 Jun" in the year the research was written, "3 Nov 2025" in any other. */
const RESEARCH_YEAR = RESEARCH_AS_OF.match(/\d{4}/)?.[0] ?? '';
const newsDay = (date: string) => (RESEARCH_YEAR && date.startsWith(RESEARCH_YEAR) ? writtenDay(date).replace(/ \d{4}$/, '') : writtenDay(date));

/** The news rows the render shows before Show more. The page holds only the newest few, so the button never says all. */
const NEWS_SHOWN = 3;

/** When each news row on screen happened, as a line from the oldest of them to the newest (explore-themes-v3.html). Give it two days or more. */
function NewsDates({ events }: { events: CapitalEvent[] }) {
  const days = events.map(({ date }) => date).sort();
  const [oldest, newest] = [days[0]!, days.at(-1)!];
  const [from, to] = [Date.parse(oldest), Date.parse(newest)];
  return (
    <DatesLine
      label={`${events.length} pieces of capital news, from ${newsDay(oldest)} to ${newsDay(newest)}`}
      dots={events.map(({ date }) => ({ name: newsDay(date), at: (Date.parse(date) - from) / (to - from), slot: 'ink' as const }))}
      ticks={[{ text: newsDay(oldest), at: 0 }, { text: newsDay(newest), at: 1 }]}
    />
  );
}

/** The themes whose pages rest on newer sources than the written research, a line for each day they were checked. */
function newerPages(themes: Theme[], checked: Record<string, string>): string[] {
  const days = new Map<string, string[]>();
  for (const { slug, name } of themes) {
    const day = checked[slug];
    if (day) days.set(day, [...(days.get(day) ?? []), themeWords(name)]);
  }
  return [...days].map(([day, names]) => {
    const said = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)!} have newer pages` : `${names[0]!} has a newer page`;
    return `${said}, with sources checked ${writtenDay(day)}.`;
  });
}

type Sort = 'confidence' | 'capitalFlow' | 'crowdingRisk';
const OPTIONS: { value: Sort; label: string }[] = [
  { value: 'confidence', label: 'Highest score' }, { value: 'capitalFlow', label: 'Most capital' }, { value: 'crowdingRisk', label: 'Least crowded' },
];
const VIEWS = ['list', 'turning'] as const;
type View = (typeof VIEWS)[number];
const keptView = oneOf(VIEWS);
const keptSort = oneOf(OPTIONS.map((option) => option.value));

/** What the closes said, once they are in. */
function WithDay({ day, children }: { day?: Promise<ThemesDay | null>; children: (read: ThemesDay | null) => ReactNode }) {
  return children(day ? use(day) : null);
}

/** How many themes rose on the newest finished day, as one bar. */
function DayCard({ count, read }: { count: number; read: ThemesDay | null | 'reading' }) {
  if (read === null) return (
    <>
      <Notice kind="trouble" icon={CircleAlert} headline="Data unavailable" lines={["Lyra could not read the themes' prices.", 'Nothing is shown in their place.']} />
      <TryAgain />
    </>
  );
  const look = 'terminal-panel grid gap-[12px] rounded-panel p-[16px]';
  if (read === 'reading') {
    return (
      <section aria-label="Themes, the day" aria-busy className={look}>
        <span className="sr-only">Reading the prices</span>
        {/* The loading frame's own shapes, so the card does not change as the page takes its place. */}
        {['h-[14px] w-[40%]', 'h-[38px] w-[50%]', 'h-[8px]'].map((shape) => <span key={shape} aria-hidden data-skeleton className={`block ${shape} ${SKELETON}`} />)}
      </section>
    );
  }
  const { up, down, flat } = themeSides(read);
  const known = up + down + flat;
  // The bar shows them, so the words name them: a theme that stood still, and one with too few prices to count.
  const rest = [...(flat ? [`${flat} flat`] : []), ...(known < count ? [`${count - known} with too few prices`] : [])].join(' · ');
  return (
    <section aria-label="Themes, the day" className={look}>
      <HeadlineFigure label={`Themes, ${withWeekday(read.day)}`} value={`${up} of ${known} up`} note={rest || undefined} />
      <SplitBar label={`${up} up, ${flat} flat, ${down} down`} parts={[{ name: 'Up', share: up, tone: 'positive' }, { name: 'Flat', share: flat, tone: 'rest' }, { name: 'Down', share: down, tone: 'negative' }]} />
    </section>
  );
}

/** A tile for every theme, in the chosen order: its move on the day, its companies' 30-day line, its stage and how many companies it holds. */
function ThemeTiles({ themes, read, label, picked, onPick }: {
  themes: Theme[];
  read: ThemesDay | null | 'reading';
  label: string;
  picked?: string;
  /** On a laptop a tile opens its theme beside the list. Without it, a tile is a link to the theme's page. */
  onPick?: (slug: string) => void;
}) {
  const reading = read === 'reading';
  const known = reading ? null : read;
  const stages = [...new Set(themes.map((theme) => themeStage(theme.maturity)))];
  const tiles = themes.map((theme): SeriesTile => {
    const [name, stage, companies] = [themeWords(theme.name), themeStage(theme.maturity), getThemeCompanies(theme.slug).length];
    const figures = known?.themes[theme.slug];
    const about = `${name}, ${stage}, ${companyCount(companies)}`;
    return {
      name,
      icon: themeIcon(theme.slug),
      figure: figures ? formatMove(figures.move) : known ? 'Too few prices' : undefined,
      figureTone: figures ? moveSide(figures.move) : 'quiet',
      reading,
      values: figures?.line,
      note: figures && figures.counted < companies ? `${figures.counted} of ${companyCount(companies)}` : companyCount(companies),
      noteSlot: STAGE_SLOT[stage] ?? 'other',
      said: figures && known ? `${about}: ${formatMove(figures.move)} on ${withWeekday(known.day)}, the average of ${averageOf(figures.counted, companies)}` : about,
      ...(onPick ? { onOpen: () => onPick(theme.slug), picked: picked === theme.slug } : { href: `/themes/${theme.slug}` }),
    };
  });
  return (
    <section aria-label={allThemes(themes.length)} className="terminal-panel rounded-panel px-4 pb-[16px]">
      <h2 className="pt-[12px] text-body font-[650] text-ink">{allThemes(themes.length)}</h2>
      {read === null ? null : (
        <p aria-hidden={known ? undefined : true} className="text-xs text-ink-3">{known ? `Average move, ${withWeekday(known.day)} · lines show 30 days` : HELD_OPEN}</p>
      )}
      <div className="py-[12px]">
        <ChartKeys label="What a dot means" keys={stages.map((stage) => ({ name: stage, slot: STAGE_SLOT[stage] ?? 'other' }))} />
      </div>
      <SeriesTiles label={label} tiles={tiles} />
    </section>
  );
}

/** The theme pressed on a laptop, beside the list (explore-themes-v3.html, 1280): its price, how it scores, and the way to its page. */
function OpenedTheme({ theme, onBack }: { theme: Theme; onBack: () => void }) {
  const companies = getThemeCompanies(theme.slug).map(({ symbol }) => symbol);
  const read = useSmallCapCloses(companies);
  const name = themeWords(theme.name);
  return (
    <>
      <PageHeader title={name} sub={themeStageLine(theme.maturity, companies.length)} onBack={onBack} />
      <ThemeToday name={name} companies={companies} read={read} />
      <ThemeScores theme={theme} />
      <Action quiet wide href={`/themes/${theme.slug}`}>{`Open ${name}`}</Action>
    </>
  );
}

export function ThemeRadar({ themes, day, newest = [], turning = { status: 'none' }, checked = {}, source, evidence }: {
  themes: Theme[];
  /** Every theme's move and 30-day line, still being read when the page is sent. Left out, it is as if they could not be read. */
  day?: Promise<ThemesDay | null>;
  newest?: CapitalEvent[];
  turning?: TurningRead;
  /** The day each theme's own page had its sources checked, by slug. A theme with no such page is not in it. */
  checked?: Record<string, string>;
  /** Where the list's research is from. The Turning chart has a source line of its own. */
  source?: ReactNode;
  /** The way in to New evidence, first under the page's name. The page writes it, as it knows the reader's day. */
  evidence?: ReactNode;
}) {
  // Kept with the page's place in history, so Back from a theme's page finds the list as it was left. With no
  // database (Solo) there is no switch, so no view is kept or read.
  const [view, setView] = useKeptChoice<View>(turning.status === 'none' ? null : 'themes.view', 'list', keptView);
  const [sort, setSort] = useKeptChoice<Sort>('themes.sort', 'confidence', keptSort);
  const [allNews, setAllNews] = useKeptChoice('themes.news', false, onOrOff);
  const beside = useBeside();
  const [pressed, setPressed] = useState<string | null>(null);
  const sorted = [...themes].sort((a, b) => sort === 'crowdingRisk' ? a[sort] - b[sort] : b[sort] - a[sort]);
  const order = OPTIONS.find((option) => option.value === sort)!.label.toLowerCase();
  const opened = beside ? sorted.find((theme) => theme.slug === pressed) : undefined;
  const { list, column } = useCursorBeside(beside, opened?.slug, sorted.map((theme) => theme.slug));
  const tiles = (read: ThemesDay | null | 'reading') => <ThemeTiles themes={sorted} read={read} label={`Themes, ${order} first`} picked={opened?.slug} onPick={beside ? setPressed : undefined} />;
  const newsShown = newest.slice(0, allNews ? undefined : NEWS_SHOWN);
  // Beside the tiles, or under them while a theme is open there.
  const news = (
    <>
      <LinedList title={`Capital archive · ${RESEARCH_AS_OF}`} lines={false} drawn={false} range={null} head={new Set(newsShown.map(({ date }) => date)).size > 1 ? <NewsDates events={newsShown} /> : undefined}>
        {newsShown.map((event) => {
          const amount = capitalAmount(event.amountUsdM);
          const words = capitalEventWords(event);
          return (
            <li key={event.id} className="border-b border-line last:border-0">
              <details>
                {/* The render's row: what happened, then the theme and who put the money in, then the day. The full story and its source open under it. */}
                <summary data-day-row className="flex min-h-11 cursor-pointer list-none items-center gap-[12px] py-[10px] hover:bg-well [&::-webkit-details-marker]:hidden">
                  <IconTile group="discover" icon={Banknote} row />
                  <span className="min-w-0 flex-1 break-words">
                    <span className="block text-body font-semibold leading-tight text-ink">
                      {amount ? (
                        <>
                          <span>{amount}</span>
                          {` ${words}`}
                        </>
                      ) : (
                        sentenceStart(words)
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs text-ink-3">{themeWords(themes.find((t) => t.slug === event.theme)?.name ?? event.theme)} · {event.actor}</span>
                  </span>
                  <time className="shrink-0 text-right text-body font-semibold text-ink" dateTime={event.date}>{newsDay(event.date)}</time>
                </summary>
                <p className="text-sub text-ink-2">{event.summary}</p>
                <div className="pb-3 pt-1"><SourceLink name={capitalEventSource(event)} href={event.sourceUrl} /></div>
              </details>
            </li>
          );
        })}
        {!newest.length && <li className="py-3 text-sub text-ink-3">No capital events tracked yet.</li>}
      </LinedList>
      {newest.length > NEWS_SHOWN && <Action quiet wide onClick={() => setAllNews(!allNews)}>{allNews ? 'Show fewer' : `Show ${newest.length - NEWS_SHOWN} more`}</Action>}
    </>
  );
  if (!themes.length) return (
    <>
      <PageHeader title={TITLE} backHref="/" />
      <Notice kind="trouble" icon={CircleAlert} headline="Data unavailable" lines={['Lyra could not read the themes.', 'Nothing is shown in its place.']} />
      <Action quiet wide onClick={() => window.location.reload()}>
        <RotateCw aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0" />
        Try again
      </Action>
    </>
  );
  return (
    <>
      {/* The version 3 drawing has no line under the name: the first card and the tiles' own heading count the themes. */}
      <PageHeader title={TITLE} backHref="/" />
      {evidence}
      {/* No database here (Solo): there will never be figures, so there is no switch. */}
      {turning.status === 'none' ? null : (
        <Segmented label="Show the themes as" value={view} onChange={setView} options={[{ value: 'list', label: 'List' }, { value: 'turning', label: 'Turning' }]} />
      )}
      {view === 'turning' ? (
        turning.status === 'ok' && turning.turning ? <TurningCard turning={turning.turning} /> : turning.status !== 'failed' ? <NoFiguresYet name="Ahead or behind, and turning" /> : (
          <>
            <Notice kind="trouble" icon={CircleAlert} headline="Data unavailable" lines={["Lyra could not read the themes' prices.", 'Nothing is shown in its place.']} />
            <AskAgain />
          </>
        )
      ) : (
      <>
      <Notice kind="caution" icon={CalendarClock} headline={`Written research to ${RESEARCH_AS_OF}`} lines={['The themes are not a live feed.', 'Daily prices can change without a new review.', ...newerPages(themes, checked)]} />
      <div className="grid min-w-0 grid-cols-1 items-start gap-[12px] lg:grid-cols-2">
        <div className="min-w-0 space-y-[12px]">
          <Suspense fallback={<DayCard count={themes.length} read="reading" />}>
            <WithDay day={day}>{(read) => <DayCard count={themes.length} read={read} />}</WithDay>
          </Suspense>
          <div className="min-w-0 overflow-x-auto pb-1 [&>div]:flex-nowrap [&_button]:shrink-0 [&_button]:px-[10px]">
            <Chips<Sort> label="Order themes" value={sort} options={OPTIONS} onChange={setSort} />
          </div>
          {/* Every theme is on the first view, Cybersecurity among them: the founder asked for that (24 Dec 2026). */}
          <div ref={list}>
            <Suspense fallback={tiles('reading')}>
              <WithDay day={day}>{tiles}</WithDay>
            </Suspense>
          </div>
          {opened ? news : null}
        </div>
        {opened ? (
          <section ref={column} tabIndex={-1} aria-label={`${themeWords(opened.name)} opened`} className={`${OPENED_COLUMN} space-y-[12px]`}>
            <OpenedTheme key={opened.slug} theme={opened} onBack={() => setPressed(null)} />
          </section>
        ) : (
          <div className="min-w-0 space-y-[12px]">{news}</div>
        )}
      </div>
      {source}
      </>
      )}
    </>
  );
}
