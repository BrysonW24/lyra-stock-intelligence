import Link from 'next/link';
import { ArrowUpRight, ChevronRight, Search, Sparkles, User, type LucideIcon } from 'lucide-react';
import { Fragment, type MouseEvent, type ReactNode } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { GitHubMark } from '@/components/GitHubMark';
import { RowButton, RowOpener } from '@/components/ScreenKitOpen';
import { Sentences } from '@/components/Sentences';
import { loadsAhead } from '@/components/kitLink';
import { LogoTile } from '@/components/LogoTile';
import { safeSourceUrl } from '@/components/SourceLink';
import { NumberDot, PinShape, SeriesDot, type PinKind, type SeriesSlot } from '@/components/ScreenKitCharts';
import type { AiCompany } from '@/lib/ai/companies';

/**
 * The pieces a redesigned screen is made of (lyra-ux/PATTERNS.md "Screen kit"). Fewer words, one
 * main action, and provenance kept to one small line at the bottom.
 */

/** The kit's .btn: 16px, 44px tall, the control radius. The gradient is the primary; quiet is the panel with a border. */
const BUTTON = 'items-center justify-center gap-[6px] rounded-control px-[16px] py-[6px] text-center text-body leading-tight transition disabled:opacity-60';
const PRIMARY = 'bg-[image:var(--lyra-brand-gradient)] font-semibold text-[color:var(--lyra-on-brand)] hover:brightness-105';
const QUIET = 'border border-line-strong bg-panel font-medium text-ink hover:bg-well';
/**
 * The renders' chip (.chips span) and its pressed look (.chips .on), shared so a chip, a link chip and a
 * pressed toggle cannot drift apart: a pill on the panel with the strong line, ink-2; pressed, the blue
 * tint with blue words, semibold, and the line kept clear so nothing moves.
 */
export const kitChipClass = 'border border-line-strong bg-panel text-ink-2';
export const kitChipOnClass = 'border border-transparent bg-blue-tint font-semibold text-blue-info';
/** A button that waits: muted, the not-allowed cursor, and no hover lift. Tied to aria-disabled so it outranks the hover. */
const WAITING = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:brightness-100';

type ActionProps = {
  children: ReactNode;
  quiet?: boolean;
  /** Full width, 44px tall. */
  wide?: boolean;
  /** Full width and 52px tall: the renders' .btn.block, for the main action at the foot of a form or a setup step. */
  block?: boolean;
  className?: string;
} & (
  /** `external`: another site, opened in a new tab so the app (and the iOS shell) stays where it was. */
  | { href: string; external?: boolean; prefetch?: boolean; onClick?: never; type?: never; disabled?: never; waits?: never; pressed?: never }
  | {
      href?: never;
      external?: never;
      prefetch?: never;
      onClick?: () => void;
      type?: 'button' | 'submit';
      disabled?: boolean;
      /**
       * Makes the button a toggle that stays quiet: off it is the quiet button, on it takes the pressed
       * chip's look (the renders draw no other "on" for a control), and aria-pressed says which. For
       * "Save for research" on More about. A toggle keeps its words: aria-pressed already says it is on.
       * Where a render draws the word changing instead ("Save" to "Saved"), that caller follows the render
       * and leaves this out, so nothing is said twice. Leave out for a button that does not stay on.
       */
      pressed?: boolean;
      /**
       * The id of the line that says why this button waits. While it is set the button stays in the
       * tab order (aria-disabled, not disabled), looks muted, is described by that line, and a tap
       * does nothing: no onClick, and a submit button does not send its form.
       */
      waits?: string;
    }
);


/** The one button style: a screen has one primary (the Lyra gradient) at most, and anything else is quiet. */
export function Action({ children, quiet = false, wide = false, block = false, className = '', href, external = false, prefetch, onClick, type = 'button', disabled, waits, pressed }: ActionProps) {
  const size = block ? 'flex w-full min-h-[52px]' : wide ? 'inline-flex w-full min-h-11' : 'inline-flex min-h-11';
  // A toggle is always quiet: never a second gradient on the screen.
  const tone = pressed === undefined ? (quiet ? QUIET : PRIMARY) : pressed ? kitChipOnClass : QUIET;
  const look = `${BUTTON} ${size} ${tone}${waits ? ` ${WAITING}` : ''} ${className}`;
  if (href && external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={look}>
        {children}
      </a>
    );
  }
  return href ? (
    <Link href={href} prefetch={loadsAhead(href, prefetch)} className={look}>
      {children}
    </Link>
  ) : (
    <button
      type={type}
      onClick={waits ? (event: MouseEvent<HTMLButtonElement>) => event.preventDefault() : onClick}
      disabled={disabled}
      aria-disabled={waits ? true : undefined}
      aria-describedby={waits}
      aria-pressed={pressed}
      className={look}
    >
      {children}
    </button>
  );
}

const TONE = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink-2' } as const;

/** The kit's small capitals label: 12px, the floor. The older statLabelClass keeps its wider letter spacing for old screens. */
export const kitLabelClass = 'text-xs font-semibold uppercase tracking-[0.08em] text-ink-3';

/** Label, big number, change and one muted line. The caller formats every figure. */
/** A line under the headline figure: a toned figure, then muted words ("+$58 (+0.6%)" "today"). */
export type FigureLine = { figure: string; tone?: keyof typeof TONE; words?: string };

/** A headline line's figure: green or red when it moved; ink, not grey, when flat. */
const lineTone = (tone: keyof typeof TONE = 'flat') => (tone === 'flat' ? 'text-ink' : TONE[tone]);

/**
 * The number a screen is about, as the renders draw it (.fig, .hero): an optional small-capitals label,
 * the figure at 34px, an optional unit word and tags beside it ("4 watching", "1 strong"), then lines
 * under it: `sub` (16px words in ink-2, what the figure means), `change` (16px, toned), `lines` (the
 * first 16px, the rest 14px, each a toned figure and muted words) and a 12px note. All spans, so it
 * can sit inside a link or a button.
 */
export function HeadlineFigure({
  label,
  value,
  valueTone,
  unit,
  tags,
  change,
  tone = 'flat',
  lines = [],
  note,
  sub,
}: {
  /** Leave out where the figure names itself ("4 watching"). */
  label?: string;
  value: string;
  /** Where the figure is itself a rise or a fall ("+9.6%" ahead). Leave out for ink. */
  valueTone?: keyof typeof TONE;
  /** A word after the figure, as in "4 watching". */
  unit?: string;
  /** Tags after the figure, such as `<Tag kind="caution">1 near your level</Tag>`. */
  tags?: ReactNode;
  change?: string;
  tone?: keyof typeof TONE;
  lines?: FigureLine[];
  note?: ReactNode;
  /**
   * Words that say what the figure means, right under it: the renders' `.hero .sub`, 16px at 600 in
   * ink-2 ("0 of 7 gates met", "All 99 scored on the last scan"). Not a change, so not toned.
   */
  sub?: string;
}) {
  return (
    <span className="block">
      {label ? <span className={`block ${kitLabelClass}`}>{label}</span> : null}
      <span className={`${label ? 'mt-[2px] ' : ''}flex flex-wrap items-baseline gap-x-[8px] gap-y-[4px]`}>
        <span className={`min-w-0 break-words font-mono text-figure font-bold leading-[1.1] tracking-[-0.02em] tabular-nums ${valueTone && valueTone !== 'flat' ? TONE[valueTone] : 'text-ink'}`}>{value}</span>
        {unit ? <span className="mr-[4px] text-body font-semibold text-ink">{unit}</span> : null}
        {tags}
      </span>
      {sub ? <span className="mt-[2px] block text-body font-semibold text-ink-2">{sub}</span> : null}
      {change ? <span className={`mt-[2px] block font-mono text-body font-semibold tabular-nums ${lineTone(tone)}`}>{change}</span> : null}
      {lines.map((line, index) => (
        <span key={`${line.figure}-${index}`} className={`mt-[2px] block ${index === 0 ? 'text-body' : 'text-sub'}`}>
          <span className={`font-mono font-semibold tabular-nums ${lineTone(line.tone)}`}>{line.figure}</span>
          {line.words ? (
            <>
              {' '}
              <span className="text-ink-3">{line.words}</span>
            </>
          ) : null}
        </span>
      ))}
      {note ? <span className="mt-[2px] block text-xs text-ink-3">{note}</span> : null}
    </span>
  );
}

/**
 * The row whose own view is open, beside the list on a laptop or in a half-height sheet over it on a phone, as
 * kit-charts-lyra-draw-1-v3.html draws both: a blue tint to both edges of the `ListCard` or `Sheet` it sits in, which have the same 16px sides.
 * It starts with a space, so a row that is not picked keeps its classes exactly.
 */
const PICKED = ' -mx-4 bg-blue-tint px-4';

/** One thing in a list: its name, its value or state, and at most one muted line under them. */
export function PlainRow({
  buttonLabel,
  name,
  value,
  tone = 'flat',
  progressTone = 'blue',
  second,
  secondStrong = false,
  href,
  onClick,
  icon,
  company,
  lead,
  group = 'desk',
  chevron = false,
  number,
  tag,
  progress,
  below,
  external = false,
  tall = false,
  valueNote,
  valueNoteTone,
  strong = false,
  mark,
  picked = false,
  slot,
}: {
  /** Spoken name for a button whose adjacent lines would otherwise run together. */
  buttonLabel?: string;
  name: string;
  /** Leave out for a menu row, which names a place and has no value. */
  value?: string;
  /**
   * A small quiet line under the value, at the right, as explore-calendar.html draws "12:30am" over
   * "Sydney" and ticker-v3.html a deal's size over its share count. The second line then sits under the
   * name, beside it. Drawn only with a value.
   */
  valueNote?: string;
  /** The dot before the second line, in the row's colour in a picture on the same screen. See `TickerRow`. */
  slot?: SeriesSlot;
  /** What the row opens is showing beside the list. See `TickerRow`. */
  picked?: boolean;
  /** Green or red for a note that is itself a move, as chart-candles-v3.html draws "+2.5% on the day" under a close. Quiet without it. */
  valueNoteTone?: keyof typeof TONE;
  /** The value at 16px and semibold in ink, as chart-candles-v3.html draws a day's prices: for a row whose figure is what it is for. */
  strong?: boolean;
  /**
   * A small picture before the value, as ticker-v3.html draws a line or a row of check dots beside a
   * figure: pass `<Spark />` or `<CheckDots />` from ScreenKitCharts. With no value it stands alone at the right,
   * as economy-chart-pack-v3.html draws a figure's line beside its name with the figure in the second line.
   */
  mark?: ReactNode;
  tone?: keyof typeof TONE;
  /** The bar's fill: blue, or amber for the one that stands out, as explore-supply-chain.html draws its tightest link. */
  progressTone?: 'blue' | 'accent';
  second?: string;
  /** The second line in ink and semibold, as practice-account-orders-v3-c.html draws "Stop US$140: not checked": for the one line that warns. Never red, which is a fall. */
  secondStrong?: boolean;
  /**
   * An icon tile before the name, coloured by its Explore group. The row is then the Account hub
   * render's: 52px high, a 36px tile and a 16px name.
   */
  icon?: LucideIcon;
  /** The mark of a company the AI screens name, in place of an icon tile: the row is about that company. */
  company?: AiCompany;
  /**
   * A chart's own mark before the name in place of a tile, as portfolio-v3.html's "On your line" starts each row with
   * the shape drawn on the chart. Say in the name what the shape says: it is silent.
   */
  lead?: ReactNode;
  group?: keyof typeof GROUP;
  /** The arrow at the end of a row that opens a page. */
  chevron?: boolean;
  /**
   * A round number tile in place of the icon tile, as learn-home.html draws a track's lessons: 36px,
   * the number bold at 14px. The row is then 52px with a 16px name, as with an icon.
   */
  number?: number;
  /** A tag at the end in place of the arrow ("Done" good, "Next" info), as learn-home.html's lessons. */
  tag?: { label: string; kind?: TagKind };
  /**
   * The share done, 0 to 1, drawn as learn-home.html's track bar under the second line: 8px, round,
   * the empty track with a blue fill. The second line says it in words ("2 of 5 lessons"), so the bar is not
   * read out.
   */
  progress?: number;
  /**
   * The renders' plain row with no tile: 52px high with a 16px name (.rows li, .nm b), as /trading,
   * /transparency and More about draw it. Without it a row with no tile is the denser 44px list row.
   */
  tall?: boolean;
  /** Anything under the row across its whole width, as in `TickerRow`: a `RowBar`, so its bars match a company's in the same list. */
  below?: ReactNode;
  /**
   * `href` is another site, as explore-data-v3.html ends an opened row on its source: a new tab, with the arrow out. An
   * address that is not a web address is never linked, so the row then opens nothing and has no arrow.
   */
  external?: boolean;
} & (
  | { href?: string; onClick?: never }
  | {
      /**
       * Runs something in place of opening a page, as explore-economy.html's "Ask Lyra about
       * inflation" opens Ask. The row keeps its look (tile, chevron, 44 or 52px, `tall` too) and is a
       * button named by the row.
       */
      onClick: () => void;
      href?: never;
    }
)) {
  const tiled = Boolean(icon) || Boolean(company) || number !== undefined;
  const big = tiled || tall;
  const out = external ? safeSourceUrl(href) : null;
  const figure = `font-mono tabular-nums ${strong ? 'text-[16px] font-semibold leading-6' : 'text-sm'} ${strong && tone === 'flat' ? 'text-ink' : TONE[tone]}`;
  // Between a tile and an arrow, both mid-row, the value is mid-row too, as account-ai-v3.html draws "Off".
  const level = Boolean(mark) || (tiled && chevron && !tag);
  // With a note, a picture or that middle place, the value is its own column at the right, and the second line stays under the name.
  const column = Boolean(mark) || (Boolean(value) && (Boolean(valueNote) || (level && Boolean(second))));
  const under = second ? <SecondLine slot={slot} look={`mt-0.5 text-xs ${secondStrong ? 'font-semibold text-ink' : 'text-ink-3'}`}>{second}</SecondLine> : null;
  const text = (
    <>
      {column ? (
        <span data-value-column className={`flex justify-between gap-3 ${level ? 'items-center' : 'items-baseline'}`}>
          <span className="min-w-0">
            <span className={`block break-words font-semibold text-ink ${big ? 'text-[16px] leading-6' : 'text-sm'}`}>{name}</span>
            {under}
          </span>
          {/* A picture alone has no box round it: Spark drops out under 360px, and the name then has the whole width. */}
          {value ? (
            <span className="flex shrink-0 items-center gap-[10px]">
              {mark}
              <span className="text-right">
                <span className={`block ${figure}`}>{value}</span>
                {valueNote ? <span className={`block text-xs ${valueNoteTone && valueNoteTone !== 'flat' ? TONE[valueNoteTone] : 'text-ink-3'}`}>{valueNote}</span> : null}
              </span>
            </span>
          ) : mark}
        </span>
      ) : (
        <>
          <span data-name-row={value ? '' : undefined} className="flex items-baseline justify-between gap-3">
            {/* 16px by pixels: on the 15px root, `text-base` paints 15px. */}
            <span className={`min-w-0 break-words font-semibold text-ink ${big ? 'text-[16px] leading-6' : 'text-sm'}`}>{name}</span>
            {value ? <span className={`shrink-0 ${figure}`}>{value}</span> : null}
          </span>
          {under}
        </>
      )}
      {progress !== undefined ? (
        <span aria-hidden className="mt-[6px] block h-[8px] overflow-hidden rounded-full bg-track">
          <span className={`block h-full rounded-full ${progressTone === 'accent' ? 'bg-accent' : 'bg-blue'}`} style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }} />
        </span>
      ) : null}
    </>
  );
  const rowish = tiled || Boolean(lead) || chevron || Boolean(out) || Boolean(tag);
  const inside = rowish ? (
    <>
      {company ? <LogoTile company={company} /> : icon ? <IconTile icon={icon} group={group} row /> : number !== undefined ? <NumberTile n={number} /> : lead ? <span className="grid w-[20px] shrink-0 place-items-center">{lead}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col justify-center">{text}</span>
      {tag ? (
        <span className="shrink-0 whitespace-nowrap">
          <Tag kind={tag.kind}>{tag.label}</Tag>
        </span>
      ) : out ? (
        <ArrowUpRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      ) : chevron && !external ? (
        <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      ) : null}
    </>
  ) : (
    text
  );
  const look = `flex ${big ? 'min-h-[52px]' : 'min-h-11'} py-1.5 ${rowish ? 'items-center gap-3' : 'flex-col justify-center'}`;
  return (
    <li data-picked={picked || undefined} className={`border-b border-line last:border-b-0${below ? ' pb-2' : ''}${picked ? PICKED : ''}`}>
      {out ? (
        <a href={out} target="_blank" rel="noopener noreferrer" className={`${look} transition hover:bg-panel`}>
          {inside}
          <span className="sr-only">, opens in a new tab</span>
        </a>
      ) : href && !external ? (
        <Link href={href} prefetch={loadsAhead(href)} aria-current={picked || undefined} className={`${look} transition${picked ? '' : ' hover:bg-panel'}`}>
          {inside}
        </Link>
      ) : onClick ? (
        <button type="button" aria-label={buttonLabel} onClick={onClick} aria-current={picked || undefined} className={`${look} w-full text-left transition${picked ? '' : ' hover:bg-panel'}`}>
          {inside}
        </button>
      ) : (
        <div className={look}>{inside}</div>
      )}
      {below}
    </li>
  );
}

/**
 * The row at the foot of a card that asks Lyra about it, as ask-next-steps-v3.html draws it: "Ask about
 * this" with the question written out under it ("Why did NVDA move today?"), so a reader sees what will be
 * asked before the tap. The whole row is one button, 52px or taller; a long question wraps and is never cut.
 * `onAsk` is handed the question exactly as it is shown, to open Ask with it:
 * `onAsk={(question) => openLauncher('chat', { question, card })}`. One a card, last in it. It is its own list with a
 * line above it, so it sits under rows, a chart or a legend alike. With no question there is no row: a card
 * never offers to ask something it cannot name.
 */
export function AskRow({ question, onAsk }: { question: string; onAsk: (question: string) => void }) {
  const asked = question.trim();
  if (!asked) return null;
  return (
    <ul className="border-t border-line">
      <PlainRow icon={Sparkles} group="research" name="Ask about this" second={asked} onClick={() => onAsk(asked)} chevron />
    </ul>
  );
}

/**
 * The one small line at the bottom of a screen: where the figures came from, that this is research,
 * and the single link to how it works. Method and builder talk live behind that link.
 */
export function SourceLine({
  source,
  lines,
  words,
  href = '/account/how-it-works',
  linkLabel = 'How it works',
  onOpen,
}: {
  /** Short, no full stop: "Prices: Yahoo Finance, read 9:41pm". */
  source?: string;
  /**
   * In place of `source`, where a screen has several things to say and must stay one height: each on a line of its
   * own, short enough for one line at 320 (about 40 letters), then the disclaimer and the link on the last. A line's
   * `className` can hide it with the style sheet.
   */
  lines?: readonly { text: string; className?: string }[];
  /**
   * The screen's own words in place of `source` and the disclaimer, as the Watchlist and Portfolio
   * renders draw it: "Prices at the last close, Fri 11 Dec." The link follows after a space, or after
   * a middle dot when the words end without a full stop.
   */
  words?: string;
} & ({
  href?: string;
  /**
   * The link's name when the screen points at its own explainer, as the renders name it ("How alerts
   * work", "How the score works", "Why it stays off", "AI system card"). Leave out for How it works.
   */
  linkLabel?: string;
  onOpen?: undefined;
} | {
  href?: undefined;
  /** Asked for here, so a sheet never opens under "How it works". */
  linkLabel: string;
  /** In place of `href`, where the screen's own explainer is a sheet on the same page ("How it is counted"). */
  onOpen: () => void;
})) {
  // Blue as the renders draw it. The underline stays: the blue and the grey around it are the same
  // lightness, so colour alone would not mark it as a link (WCAG 1.4.1).
  // Height by padding with the same margin taken back, so the line does not move.
  const look = 'inline-block py-[calc((44px-1lh)/2)] -my-[calc((44px-1lh)/2)] text-blue-info underline underline-offset-2 hover:text-ink';
  const link = onOpen ? (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className={look}>{linkLabel}</button>
  ) : (
    <Link href={href} prefetch={loadsAhead(href)} className={look}>
      {linkLabel}
    </Link>
  );
  if (words) {
    return (
      <p className="text-xs leading-relaxed text-ink-3">
        {words}
        {/[.!?]$/.test(words.trim()) ? ' ' : ' · '}
        {link}
      </p>
    );
  }
  // The disclaimer is fixed on every screen; the link is How it works unless the screen names its own.
  if (lines) {
    return (
      <p className="text-xs leading-relaxed text-ink-3">
        {lines.map((line) => <span key={line.text} data-source-line className={`block ${line.className ?? ''}`}>{line.text}</span>)}
        <span className="block">{'Research,\u00a0not\u00a0advice'} · {link}</span>
      </p>
    );
  }
  return (
    <p className="text-xs leading-relaxed text-ink-3">
      {source ? `${source} · ` : ''}
      {/* No-break spaces: the phrase stays on one line. */}
      {'Research,\u00a0not\u00a0advice'} ·{' '}
      {link}
    </p>
  );
}

/** Icons: Lucide only, one stroke weight, three sizes. */
export const ICON = { stroke: 1.75, small: 16, body: 20, large: 24 } as const;

/** The five Explore groups, as on the Explore menu. A tile's colour is its group, never a status. */
const GROUP = {
  desk: 'bg-blue-tint text-blue-info',
  discover: 'bg-positive-tint text-positive',
  research: 'bg-pending-tint text-pending',
  practice: 'bg-accent-tint text-accent',
  learn: 'bg-teal-tint text-teal',
} as const;

/** The Explore group a tile takes its colour from. */
export type TileGroup = keyof typeof GROUP;

/**
 * An icon in a soft tile, coloured by the group its row belongs to. Decoration: the row names itself.
 * GitHub's mark is a brand, not a group, so its tile is the text colour with the mark cut out of it.
 */
export function IconTile({
  icon: Icon,
  group = 'desk',
  small = false,
  row = false,
  round = false,
  glyph = small ? ICON.small : ICON.body,
}: {
  icon: LucideIcon;
  group?: keyof typeof GROUP;
  /** For a one-line menu row. */
  small?: boolean;
  /** PlainRow's tile: the render's 36px. The root is 15px, so `h-9` would paint 33.75px. */
  row?: boolean;
  /** A step in `FlowSteps`: a 44px circle. */
  round?: boolean;
  /** The icon's own size, where a render draws it larger than the tile's usual. */
  glyph?: number;
}) {
  const box = round ? 'h-[44px] w-[44px] rounded-full' : `rounded-cell ${small ? 'h-7 w-7' : row ? 'h-[36px] w-[36px]' : 'h-9 w-9'}`;
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center ${box} ${Icon === GitHubMark ? 'bg-ink text-panel' : GROUP[group]}`}>
      <Icon size={glyph} strokeWidth={ICON.stroke} />
    </span>
  );
}

/** A lesson's number in a round tile (learn-home.html, a track's lesson rows): 36px, bold 14px. */
export function NumberTile({ n }: { n: number }) {
  return <span className="grid h-[36px] w-[36px] shrink-0 place-items-center rounded-full bg-blue-tint text-[14px] font-bold text-blue-info">{n}</span>;
}

/** Which band a score sits in, by the strong and watch lines. */
function scoreBand(score: number | null, strongAt: number, watchAt: number) {
  return score == null ? 'none' : score >= strongAt ? 'strong' : score >= watchAt ? 'watch' : 'none';
}

/**
 * How far a score runs, as ticker.html draws it under the big score: an 8px track filled to the score
 * in its band's colour (amber for Watch, as drawn; green for Strong, grey below the watch line), and a
 * 2px tick at the strong line. It brings the render's 12px above and 6px below.
 */
export function ScoreMeter({ score, strongAt = 75, watchAt = 60 }: { score: number | null; strongAt?: number; watchAt?: number }) {
  const shown = score == null || !Number.isFinite(score) ? null : Math.min(Math.max(score, 0), 100);
  const fill = { strong: 'bg-positive', watch: 'bg-accent', none: 'bg-ink-3' }[scoreBand(shown, strongAt, watchAt)];
  return (
    <div
      role="img"
      aria-label={`${shown == null ? 'Not scored yet' : `Score ${Math.round(shown)} of 100`}; strong setups start at ${strongAt}`}
      className="relative mb-[6px] mt-[12px] h-[8px] rounded-full bg-track"
    >
      {shown == null ? null : <span className={`absolute inset-y-0 left-0 rounded-full ${fill}`} style={{ width: `${shown}%` }} />}
      <span className="absolute -bottom-[4px] -top-[4px] w-[2px] bg-ink-2" style={{ left: `${strongAt}%` }} />
    </div>
  );
}

/** The score as a chip: green from the strong line, amber from the watch line, grey below. */
export function ScoreChip({
  score,
  strongAt = 75,
  watchAt = 60,
  word = false,
}: {
  score: number | null;
  strongAt?: number;
  watchAt?: number;
  /**
   * Adds "Strong" or "Watch": beside the chip, as Home draws it, or `'inside'` the chip, as the
   * Watchlist render draws "68 Watch". Below the watch line there is no word.
   */
  word?: boolean | 'inside';
}) {
  const band = scoreBand(score, strongAt, watchAt);
  const look = { strong: 'bg-positive-tint text-positive', watch: 'bg-accent-tint text-accent', none: 'bg-well text-ink-2' }[band];
  const said = band === 'strong' ? 'Strong' : 'Watch';
  const inside = word === 'inside' && band !== 'none';
  // As every render's .score: 28px high, 44px at least, 8px in, 8px corners.
  const chip = (
    <span className={`relative inline-grid min-h-[28px] min-w-11 grid-flow-col place-items-center gap-[6px] overflow-hidden rounded-[8px] px-[8px] font-mono text-sm font-bold tabular-nums ${look}`}>
      <span className="sr-only">Score </span>
      {score == null ? '-' : Math.round(score)}
      {inside ? <span>{said}</span> : null}
    </span>
  );
  if (!word || inside || band === 'none') return chip;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
      {chip}
      {said}
    </span>
  );
}

// `muted` is the renders' .tag.mut (the well, ink-2: 6.45:1 light, 9.26:1 dark): Not met, Inactive, Sample.
// `plain` is the render kit's .tag.plain (kit v1.3): the same well and ink-2 with a hairline round it, for
// words that are read and never tapped, such as a reason. The hairline keeps it a chip on a panel in dark.
// `bad` is the theme page's red tag (quantum-second-2026-12-25.html): a date missed, a claim in dispute.
const TAG = {
  info: 'bg-blue-tint text-blue-info',
  good: 'bg-positive-tint text-positive',
  caution: 'bg-accent-tint text-accent',
  bad: 'bg-negative-tint text-negative-soft',
  muted: 'bg-well text-ink-2',
  plain: 'bg-well text-ink-2 ring-1 ring-inset ring-line-strong',
} as const;
export type TagKind = keyof typeof TAG;

/** A short label, never a sentence. */
export function Tag({ children, kind = 'info', slot, icon: Icon, pin }: { children: string; kind?: keyof typeof TAG; /** A dot in a picture's colour before the words, as explore-smart-money-v3.html ties an event to its dot on the line. */ slot?: SeriesSlot; /** A small icon there instead, in the words' own colour, as explore-emerging-winners-b-v3.html marks a name's theme. */ icon?: LucideIcon; /** A chart's own mark there instead, as explore-flows-v3.html ties "Bought US$1.2M" to its ring on the line. */ pin?: PinKind }) {
  const look = `rounded-full px-[10px] py-[2px] text-xs font-semibold ${TAG[kind]}`;
  if (slot === undefined && !Icon && pin === undefined) return <span className={`inline-block ${look}`}>{children}</span>;
  return (
    // Level with the first line where the words take two.
    <span className={`inline-flex items-start gap-[6px] ${look}`}>
      <span className="flex h-[1lh] shrink-0 items-center">
        {Icon ? <Icon aria-hidden size={14} strokeWidth={ICON.stroke} /> : pin !== undefined ? <PinShape kind={pin} /> : slot === undefined ? null : <SeriesDot slot={slot} />}
      </span>
      {children}
    </span>
  );
}

/** Under either of these the news is as usual: one more story than none is not "3 times". */
export const NEWS_TIMES = 3;
export const NEWS_STORIES = 5;

/**
 * "News 3x usual" with two small bars before it, the usual week in grey and this week in blue, to one scale, as
 * news-against-usual-v3.html draws it. It shows only from 3 times the usual and 5 stories; otherwise it draws
 * nothing. A count, so never green or red. Leave `count` or `usual` null where the news was not counted: that is not
 * a quiet week, and the caller's source line says so. `from` is who counted it and to which day ("CISA, Thu 24 Dec").
 */
export function NewsTag({ count, usual, from }: { count: number | null; usual: number | null; from?: string }) {
  if (count === null || usual === null || !Number.isFinite(count) || !(usual > 0)) return null;
  if (count < NEWS_STORIES || count < usual * NEWS_TIMES) return null;
  const usualHigh = Math.max(1, (usual / count) * 12);
  return (
    <span data-news-tag className="inline-flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-xs text-ink-3">
      <span className={`inline-flex items-center gap-[6px] whitespace-nowrap rounded-full px-[10px] py-[2px] font-semibold ${TAG.plain}`}>
        <svg aria-hidden viewBox="0 0 12 12" className="h-[12px] w-[12px] shrink-0">
          <rect data-bar="usual" x={0} y={12 - usualHigh} width={5} height={usualHigh} className="fill-ink-3" />
          <rect data-bar="now" x={7} y={0} width={5} height={12} className="fill-series-1" />
        </svg>
        {/* Rounded down, so the words never say more than the count does. */}
        News {Math.floor(count / usual)}x usual
      </span>
      {from}
    </span>
  );
}

/**
 * "Sample", beside a page's title, as look-around-v3.html and ask-next-steps-v3.html draw it: the amber tag, on
 * every page that shows the sample portfolio and not the reader's own. `PageHeader sample` draws it for a page
 * with that header; a page that draws its own title puts this straight after the title's words. One a page.
 * A single figure or card that is a sample keeps `DataMark` (phone/DataLabel.tsx), as now.
 */
export function SampleTag() {
  return (
    <span data-page-sample className="inline-flex shrink-0">
      <Tag kind="caution">Sample</Tag>
    </span>
  );
}

/** The most reasons a row or a card shows, as home-v3.html and ticker-v3.html draw them. */
export const REASONS_SHOWN = 3;

/**
 * A reason as its chip, or as its chip with the longer words a screen reader is given in its place. `kind` is for a
 * status that leads the reasons, as explore-findings-v3.html leads a finding with New in blue or Risk in amber. It
 * colours the first chip only: every one after it is evidence, and evidence is grey. `slot` puts a dot before the
 * words, in the colour the same thing has in the picture above the list. `icon` puts a small
 * icon there, for what the thing is known by elsewhere, as explore-emerging-winners-b-v3.html marks a name's theme.
 * `pin` puts a mark there, the shape the same thing has in the picture above the list.
 */
export type Reason = string | { short: string; long: string; kind?: 'info' | 'caution'; slot?: SeriesSlot; icon?: LucideIcon; pin?: PinKind };
type ShownReason = { short: string; long: string; kind?: 'info' | 'caution'; slot?: SeriesSlot; icon?: LucideIcon; pin?: PinKind };

/** The reasons a piece draws: no empty one, none twice, three at most, in the caller's order. */
function shownReasons(reasons: Reason[] | undefined): ShownReason[] {
  const seen = new Map<string, ShownReason>();
  for (const reason of reasons ?? []) {
    const short = (typeof reason === 'string' ? reason : reason.short).trim();
    const long = typeof reason === 'string' ? short : reason.long.trim() || short;
    const kind = seen.size === 0 && typeof reason !== 'string' ? reason.kind : undefined;
    const slot = typeof reason === 'string' ? undefined : reason.slot;
    const icon = typeof reason === 'string' ? undefined : reason.icon;
    const pin = typeof reason === 'string' ? undefined : reason.pin;
    if (short && !seen.has(short)) seen.set(short, { short, long, kind, slot, icon, pin });
  }
  return [...seen.values()].slice(0, REASONS_SHOWN);
}

/** One reason's chip. Where it has a longer form, a screen reader is given that and not the short words too. */
function ReasonTag({ short, long, kind: lead, slot, icon, pin }: ShownReason) {
  // A reason with no status of its own is plain grey.
  const kind: TagKind = lead ?? 'plain';
  if (short === long) return <Tag kind={kind} slot={slot} icon={icon} pin={pin}>{short}</Tag>;
  return (
    <span className="relative inline-flex">
      <span aria-hidden className="inline-flex">
        <Tag kind={kind} slot={slot} icon={icon} pin={pin}>{short}</Tag>
      </span>
      <span className="sr-only">{long}</span>
    </span>
  );
}

const REASONS = 'flex flex-wrap gap-[6px]';

/**
 * Why a name is one to watch, as home-v3.html and ticker-v3.html draw it: plain grey tags that wrap,
 * 6px apart. A reason is read and never tapped, so it is grey; blue stays for what can be tapped. Each
 * is a fact the caller holds, with its number where there is one ("Volume 2x usual"); a reason with no
 * true fact is left out by the caller, never filled. Three at most, in the caller's order; none draws
 * nothing. A reason given as `{ short, long }` shows the short words and is heard as the long ones ("Volume
 * 3x usual", "Volume 3 times its 20-day average"). `label` names the list for a screen reader. Under a row, use `TickerRow reasons` instead,
 * so the whole row stays one tap.
 */
export function ReasonTags({ reasons, label = 'Reasons' }: { reasons: Reason[]; label?: string }) {
  const shown = shownReasons(reasons);
  if (!shown.length) return null;
  return (
    <ul aria-label={label} className={REASONS}>
      {shown.map((reason) => (
        <li key={reason.short} className="flex">
          <ReasonTag {...reason} />
        </li>
      ))}
    </ul>
  );
}

const TEXT_ACTION = 'inline-flex min-h-11 min-w-11 justify-center shrink-0 items-center text-sub font-medium hover:underline';

/**
 * A word that acts, in the link colour, as the renders' .link: "Alert me on all", "Edit", "Connect".
 * `danger` is for Remove, in the softer red that holds 4.5:1 at 14px on the ground colour.
 */
type TextActionProps = {
  label: string;
  ariaLabel?: string;
  danger?: boolean;
  href?: string;
  /** Only with `href`. A ticker page is never loaded ahead of a tap unless this says so, as Action's. */
  prefetch?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  /** Only for a button that opens something in place: whether it is open, said to a screen reader. */
  expanded?: boolean;
};

export function TextAction({ label, ariaLabel, href, prefetch, onClick, danger = false, disabled, expanded }: TextActionProps) {
  const look = `${TEXT_ACTION} ${danger ? 'text-negative-soft' : 'text-blue-info'}`;
  return href && !disabled ? (
    <Link href={href} prefetch={loadsAhead(href, prefetch)} aria-label={ariaLabel} className={look}>
      {label}
    </Link>
  ) : (
    <button type="button" aria-label={ariaLabel} aria-expanded={expanded} onClick={onClick} disabled={disabled} className={look}>
      {label}
    </button>
  );
}

/**
 * A setting and its value as a row of a card, as account-strategy-rules.html draws "Strong setup ... 75"
 * and learn-practice.html its figures: 48px or taller, 16px, the label in the second ink at the left and
 * the value semibold at the right, a line between rows. Read, never tapped: a row that goes somewhere is
 * a `PlainRow`. `second` is a small quiet line under the label. A long value wraps under itself at the
 * right and is never cut. In a `ul` (a `ListCard`); the quiet pair inside an opened row is `KeyValueLine`.
 */
export function KeyValueRow({ label, value, second }: { label: string; value: string; second?: string }) {
  return (
    <li data-key-value className="flex min-h-[48px] items-center justify-between gap-[12px] border-b border-line py-[6px] text-[16px] leading-6 last:border-b-0">
      <span className="min-w-0">
        <span className="block break-words text-ink-2">{label}</span>
        {second ? <span className="mt-0.5 block text-xs text-ink-3">{second}</span> : null}
      </span>
      {/* No `min-w-0`: a long label never squeezes a figure in two ("US$100." then "00"). Only a word wider than the 60% breaks. */}
      <b className="max-w-[60%] break-words text-right font-semibold tabular-nums text-ink">{value}</b>
    </li>
  );
}

/** A label and its value on one line, as in a row's opened area: "You hold" (muted) ... "20 at $120.20" (bold). */
export function KeyValueLine({ label, value }: { label: string; value: string }) {
  return (
    <p data-name-row className="flex items-baseline justify-between gap-[12px]">
      <span className="min-w-0 text-ink-3">{label}</span>
      <b className="shrink-0 text-right tabular-nums">{value}</b>
    </p>
  );
}

/**
 * The two ends of a scale in words, as learn-topic.html draws RSI: "Below 30 oversold" at the left and
 * "Above 70 overbought" at the right, both bold ink at 14px, with no bar. Where the two do not fit side
 * by side (in a card at 320), the right one drops to its own line, still at the right, and neither is cut.
 */
export function EndsLine({ left, right }: { left: string; right: string }) {
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[4px] text-sub text-ink">
      <b>{left}</b>
      <b className="ml-auto text-right">{right}</b>
    </p>
  );
}

/**
 * The opened area's actions on one line, 20px apart, as the renders draw Add plan, Edit and Remove.
 * The render draws each 28px high; each keeps a 44px target, with 8px of it reaching past the line.
 * When they wrap, 16px between the lines keeps those targets apart: without it a tap low on Open
 * landed on the Remove under it (tests/e2e/row-actions-wrap.e2e.ts).
 */
export function RowActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-[20px] gap-y-[16px] [&>*]:-my-[8px]">{children}</div>;
}

/** The renders' bell, drawn as they draw it: filled when on, and the clapper stays a line. */
function BellGlyph({ size, filled = false }: { size: number; filled?: boolean }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={ICON.stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" fill="none" />
    </svg>
  );
}

/**
 * The alert bell for one name, at the end of its row: filled in blue when alerts are on, a grey
 * outline when they are off. It opens the screen's alert sheet, so the label carries the state
 * ("Alerts on for NVDA").
 */
export function AlertBell({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={label}
      onClick={onClick}
      className={`grid h-11 w-11 shrink-0 place-items-center ${on ? 'text-blue-info' : 'text-ink-3'}`}
    >
      <BellGlyph size={ICON.body} filled={on} />
    </button>
  );
}

/**
 * The line under a list's headline: how many names have alerts on, with one action at its end
 * ("Alerts on for 3 of 4" ... "Alert me on all"). Without an action it is one line, as on Solo
 * ("Alerts need an account.").
 */
export function AlertsLine({ line, action, onOpen }: { line: string; action?: TextActionProps; onOpen?: () => void }) {
  const summary = (
    <>
      <span className="flex text-blue-info">
        <BellGlyph size={ICON.small} />
      </span>
      <span className="min-w-0">{line}</span>
    </>
  );
  const look = 'inline-flex min-w-0 items-center gap-[6px] text-left font-medium text-ink';
  return (
    <div className="-my-[6px] flex min-h-11 items-center justify-between gap-[8px] text-sub">
      {onOpen ? (
        <button type="button" aria-haspopup="dialog" className={`${look} min-h-11`} onClick={onOpen}>
          {summary}
        </button>
      ) : (
        <span className={look}>{summary}</span>
      )}
      {action ? <TextAction {...action} /> : null}
    </div>
  );
}

/**
 * A row's second line. With `slot` it starts with the dot that ties the row to its colour in a picture on the same
 * screen, as explore-calendar-v3.html marks each date with its kind.
 */
function SecondLine({ slot, look, children }: { slot?: SeriesSlot; look: string; children: ReactNode }) {
  if (slot === undefined) return <span className={`block ${look}`}>{children}</span>;
  return (
    <span className={`flex items-start gap-[6px] ${look}`}>
      <span className="flex h-[1lh] shrink-0 items-center">
        <SeriesDot slot={slot} />
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </span>
  );
}

/**
 * A company in a list: logo, symbol, company name, then one value or a score chip.
 *
 * A row that opens something (`href` or `onOpen`) and has neither figure nor chip ends in the arrow,
 * as the renders draw it. The caller passes nothing for it.
 *
 * With `opened` or `bell` it is the Watchlist and Portfolio renders' row: a tap anywhere on it opens
 * `opened` underneath, only the ticker stays a link to `href`, and `bell` sits at the head's right
 * edge, outside the link. A score chip is drawn top right but read after the second line and
 * `below` (the level), so a screen reader meets the figures first.
 */
type TickerRowBase = {
  symbol: string;
  /** Reserve the full company line below a long dated quote on a phone. */
  companyBelow?: boolean;
  company?: string;
  /** The dot before the company's line, in the row's colour in a picture on the same screen: a date's kind, as explore-calendar-v3.html draws it. */
  slot?: SeriesSlot;
  value?: string;
  sub?: string;
  tone?: keyof typeof TONE;
  /**
   * Tones the line under the value instead of the value, as the Portfolio render draws a holding:
   * the value in ink at 16px over "+0.6% today" in green or red at 14px.
   */
  subTone?: keyof typeof TONE;
  /** Shown in place of the value. */
  score?: number | null;
  /**
   * Where the score chip turns green and amber, for a list scored on its own bands (Small caps: 72 and
   * 58). Left out, the chip keeps its own 75 and 60.
   */
  strongAt?: number;
  watchAt?: number;
  /** "Strong" or "Watch" beside the score chip, or `'inside'` it, as the Watchlist render draws "68 Watch". */
  word?: boolean | 'inside';
  /** A short mark under the company name, such as the session being open. */
  note?: ReactNode;
  /**
   * A small line before the value, as home-v3.html draws a setup's month beside its price: pass
   * `<Spark values={...} />` from ScreenKitCharts. Drawn with a value, not with a score chip. In a row
   * with a bell or one that opens, it sits at the end of the company's line, as in a row with reasons:
   * across the row under the head on a phone, where a price, a move with its day and a bell leave it no
   * room, and beside the figure from 640px. Give every row of the list one, a line or its empty room,
   * so the rows are one height.
   */
  spark?: ReactNode;
  /**
   * The row's second line, under the logo and name, across the full width: price, move, level and
   * score, in that order, joined by a middle dot. The caller formats every figure.
   */
  facts?: Fact[];
  /** How the second line joins its figures: a middle dot, or spaces as the Watchlist render draws it. */
  factsJoin?: FactJoin;
  /** A tag at the end of the second line, such as "Near your level". */
  factsTag?: ReactNode;
  /**
   * Anything after the second line: a level bar, a tag, a More. Sits outside the row's link. In a row
   * that opens, it brings its own space above, as the renders do: `LevelBar short` has its 10px, and
   * a tag line under a holding takes `mt-[6px]`.
   */
  below?: ReactNode;
  /**
   * Why this name is one to watch, as home-v3.html draws a row of Ones to watch: up to three plain grey
   * tags under the logo and name, across the full width. They sit inside the row's link or button, so
   * the whole row is one tap and a screen reader hears them with the name. See `ReasonTags`. In a row with
   * no bell and nothing to open, the company takes the full width too on a phone, with `spark` at its end.
   */
  reasons?: Reason[];
  /** The last line inside the row's link or button, after `reasons`: a company's place on all nine kinds of evidence. Not with `bell` or `opened`. */
  place?: ReactNode;
  /**
   * What the row opens is showing, beside the list on a laptop or in a half-height sheet over it on a phone: the row is
   * tinted blue and a screen reader hears "current". One row a list, in a `ListCard` or a `Sheet`.
   */
  picked?: boolean;
};

type TickerRowProps = TickerRowBase &
  (
    | {
        href?: string;
        /** False for a link built from the reader's own names, so nothing is sent before they choose. */
        prefetch?: boolean;
        /** The alert bell (`AlertBell`) at the head's right edge, outside the ticker link. */
        bell?: ReactNode;
        /**
         * What opens under the row on a tap, in the renders' ground-coloured box: `KeyValueLine`s, a line of
         * words, `RowActions`. With it, only the ticker is a link to `href`, and anything interactive in
         * `below` must sit above the row's button (`relative z-10`).
         */
        opened?: ReactNode;
        /** Names the row's open button for a screen reader. Defaults to "SYMBOL details". */
        openLabel?: string;
        onOpen?: never;
      }
    | {
        /**
         * The row opens its own view on a tap (a sheet or a panel with why it scored), as the Discover
         * renders draw an opened name: the whole row is one button, the ticker is not a separate link and
         * nothing opens in place. Nothing is fetched ahead of the tap, where a link would prefetch, so
         * it suits a list of the reader's own names. Not with `href` or `opened`.
         */
        onOpen: () => void;
        /** The alert bell at the head's right edge, with its own tap: the rest of the row still opens. */
        bell?: ReactNode;
        /** With `bell`, names the row's button for a screen reader. Defaults to "SYMBOL details". */
        openLabel?: string;
        href?: never;
        prefetch?: never;
        opened?: never;
      }
  );

export function TickerRow({
  symbol,
  companyBelow = false,
  company,
  value,
  sub,
  tone = 'flat',
  score,
  strongAt,
  watchAt,
  word = false,
  note,
  spark,
  href,
  prefetch,
  facts,
  factsJoin,
  factsTag,
  subTone,
  below,
  reasons,
  place,
  bell,
  opened,
  openLabel,
  onOpen,
  picked = false,
  slot,
}: TickerRowProps) {
  const why = shownReasons(reasons);
  // A row with only a figure beside its symbol: the symbol keeps its whole width, and where both do not fit the day of
  // the move goes to a second line.
  const symbolWhole = Boolean(subTone) && score === undefined && !company && !spark;
  const figure =
    score !== undefined ? (
      sub ? (
        <span className="flex shrink-0 flex-col items-end gap-[2px]">
          <ScoreChip score={score} strongAt={strongAt} watchAt={watchAt} word={word} />
          <span className="text-xs text-ink-3">{sub}</span>
        </span>
      ) : (
        <ScoreChip score={score} strongAt={strongAt} watchAt={watchAt} word={word} />
      )
    ) : subTone ? (
      <span className={`${symbolWhole ? 'shrink' : 'shrink-0'} text-right font-mono tabular-nums`}>
        <span className="block text-body font-semibold text-ink">{value}</span>
        {sub ? <span className={`block whitespace-pre-line text-sub font-semibold ${TONE[subTone]}`}>{sub}</span> : null}
      </span>
    ) : (
      <span className={`shrink-0 text-right font-mono text-body font-semibold tabular-nums ${TONE[tone]}`}>
        {value}
        {sub ? <span className="block text-xs font-normal text-ink-3">{sub}</span> : null}
      </span>
    );
  if (opened !== undefined || bell !== undefined) {
    // Right-aligned here as well: a figure shorter than the line under it takes its side from this block, not from its own span.
    // The company is under the symbol, with the rest centred on both. In a row with a bell a phone gives it the full width
    // under the head, as in the row with reasons: beside the figure and the bell it had 55px and its words broke in the middle.
    const named = Boolean(company || note);
    // A small line goes at the end of the company's line, which then runs the row's width on a phone as it does with a bell.
    const lined = score === undefined && Boolean(spark);
    const beside = bell === undefined && !lined;
    const both = !named ? '' : beside ? 'row-span-2' : 'sm:row-span-2';
    const corner = `col-start-3 row-start-1 min-w-0 justify-self-end text-right ${both}`;
    // The symbol keeps its whole width: where both do not fit, the day of the move goes to a second line.
    const columns = bell ? 'grid-cols-[auto_minmax(min-content,1fr)_minmax(0,auto)_auto]' : 'grid-cols-[auto_minmax(min-content,1fr)_minmax(0,auto)]';
    // What spans the row takes its width from it and never widens the symbol's column.
    const across = 'col-span-full w-0 min-w-full';
    // The marks (data-figure-row, data-row-figure, data-row-bell, data-row-under) are for larger text on a phone, where the
    // figure goes to the next line with its bell when it does not fit beside the symbol (globals.css). That rule counts on
    // this order: mark, symbol, then the rest.
    return (
      <li data-picked={picked || undefined} data-figure-row={bell ? 'bell' : ''} className={`relative grid min-w-0 ${columns} items-center gap-x-[12px] border-b border-line py-[12px] last:border-b-0${picked ? PICKED : ''}`}>
        <span className={`col-start-1 row-start-1 flex ${both}`}>
          <LogoTile symbol={symbol} name={company} />
        </span>
        <span className={`col-start-2 row-start-1 min-w-0 ${!named ? '' : beside ? 'self-end' : 'sm:self-end'}`}>
          {href ? (
            <Link
              href={href}
              prefetch={prefetch}
              aria-current={picked || undefined}
              className="relative z-10 -my-[calc((44px-1lh)/2)] inline-block min-w-11 max-w-full truncate py-[calc((44px-1lh)/2)] align-top text-body font-semibold text-ink hover:underline"
            >
              {symbol}
            </Link>
          ) : (
            <span className="block truncate text-body font-semibold text-ink">{symbol}</span>
          )}
        </span>
        {lined ? (
          <span data-company data-row-under className={`${across} row-start-2 mt-[4px] flex min-h-[24px] items-center gap-[12px] sm:col-span-1 sm:col-start-2 sm:mt-0 sm:w-auto sm:min-w-0 sm:self-start`}>
            <span className="min-w-0 flex-1">
              {company ? <span className="block break-words text-xs text-ink-3">{company}</span> : null}
              {note}
            </span>
            {spark}
          </span>
        ) : named ? (
          <span data-company data-row-under className={beside ? 'col-start-2 row-start-2 min-w-0 self-start' : `${across} row-start-2 mt-[4px] sm:col-span-1 sm:col-start-2 sm:mt-0 sm:w-auto sm:min-w-0 sm:self-start`}>
            {company ? <SecondLine slot={slot} look="break-words text-xs text-ink-3">{company}</SecondLine> : null}
            {note}
          </span>
        ) : null}
        {score === undefined ? <span data-row-figure className={corner}>{figure}</span> : null}
        {facts?.length || factsTag ? (
          <div data-row-under className={`${across} row-start-3 mt-[8px]`}>
            <FactLine facts={facts ?? []} join={factsJoin} end={factsTag} />
          </div>
        ) : null}
        {why.length || below ? (
          <div data-row-under className={`${across} row-start-4`}>
            {/* Under the row's own button, so a tap on a reason opens the row as a tap on its name does. */}
            {why.length ? (
              <span data-reasons className={`mt-[6px] ${REASONS}`}>
                {why.map((reason) => <ReasonTag key={reason.short} {...reason} />)}
              </span>
            ) : null}
            {below}
          </div>
        ) : null}
        {score !== undefined ? <span data-row-figure className={corner}>{figure}</span> : null}
        {bell ? <span data-row-bell className={`relative z-10 col-start-4 row-start-1 -my-[4px] -ml-[4px] -mr-[12px] flex ${both}`}>{bell}</span> : null}
        {opened !== undefined ? (
          <RowOpener label={openLabel ?? `${symbol} details`} className={`${across} row-start-5`}>
            {opened}
          </RowOpener>
        ) : onOpen ? (
          <RowButton label={openLabel ?? `${symbol} details`} onClick={onOpen} current={picked} />
        ) : null}
      </li>
    );
  }
  const inside = (
    <>
      <LogoTile symbol={symbol} name={company} />
      <span className={`flex-1 ${symbolWhole ? 'min-w-min' : 'min-w-0'}`}>
        <span className="block truncate text-body font-semibold text-ink">{symbol}</span>
        {company ? <SecondLine slot={slot} look="break-words text-xs text-ink-3">{company}</SecondLine> : null}
        {note}
      </span>
      {(onOpen || href) && !value && !sub && score === undefined ? (
        <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      ) : (
        <>
          {score === undefined ? spark : null}
          {figure}
        </>
      )}
    </>
  );
  // Truthy, not `!= null`: `below={open && <More />}` passes false when shut, and must keep the one-line row.
  const extra = Boolean(facts?.length) || Boolean(factsTag) || Boolean(below);
  const look = 'flex min-h-[52px] min-w-0 items-center gap-[12px] py-1.5';
  // With reasons the head is a block, all inside the one link or button. From 640px it is the row as drawn: the
  // company under the symbol, the small line before the price. On a phone the company had under 50px there and its
  // words broke in the middle, so it takes the full width under the symbol and price, with the small line at its end.
  // Then the reasons, 12px above the line.
  const twoLines = why.length > 0 || companyBelow || Boolean(place);
  const frame = why.length || place ? 'block min-w-0 pb-[12px]' : companyBelow ? 'block min-h-[52px] min-w-0' : look;
  const body = twoLines ? (
    <>
      {/* The symbol keeps its whole width: where both do not fit, the day of the move goes to a second line. At larger
          text on a phone the figure takes a line of its own where it does not fit beside the symbol (data-head-row in
          globals.css), so a price is never broken in two. That rule counts on this order: mark, symbol, company, figure. */}
      <span data-head-row className="grid min-w-0 grid-cols-[auto_minmax(min-content,1fr)_minmax(0,auto)] items-center gap-x-[12px] gap-y-[4px] py-1.5 sm:gap-y-0">
        <span className="flex sm:row-span-2">
          <LogoTile symbol={symbol} name={company} />
        </span>
        <span className="col-start-2 row-start-1 min-w-0 truncate text-body font-semibold text-ink">{symbol}</span>
        {company || note || (spark && score === undefined) ? (
          <span data-company className="col-span-full row-start-2 flex min-h-[24px] min-w-0 items-center gap-[12px] sm:col-span-1 sm:col-start-2">
            <span className="min-w-0 flex-1 text-xs text-ink-3">
              {company ? <SecondLine slot={slot} look="break-words">{company}</SecondLine> : null}
              {note}
            </span>
            {score === undefined ? spark : null}
          </span>
        ) : null}
        <span className="col-start-3 row-start-1 min-w-0 text-right sm:row-span-2">{figure}</span>
      </span>
      {why.length > 0 ? (
        <span data-reasons className={REASONS}>
          {why.map((reason) => <ReasonTag key={reason.short} {...reason} />)}
        </span>
      ) : null}
      {place ? <span className={`block ${why.length > 0 ? 'mt-[8px]' : ''}`}>{place}</span> : null}
    </>
  ) : (
    inside
  );
  // At larger text a row of one line lets its figure go under the name (globals.css), so a ticker is never cut.
  const oneLine = twoLines ? undefined : '';
  const head = onOpen ? (
    <button type="button" data-name-row={oneLine} onClick={onOpen} aria-current={picked || undefined} className={`${frame} w-full text-left transition${picked ? '' : ' hover:bg-panel'}`}>
      {body}
    </button>
  ) : href ? (
    <Link href={href} data-name-row={oneLine} prefetch={prefetch} aria-current={picked || undefined} className={`${frame} transition${picked ? '' : ' hover:bg-panel'}`}>
      {body}
    </Link>
  ) : (
    <div data-name-row={oneLine} className={frame}>{body}</div>
  );
  // The line between rows sits on the li: on the head, the row's only child, `last:` always matched it.
  if (!extra) return <li data-picked={picked || undefined} className={`border-b border-line last:border-b-0${picked ? PICKED : ''}`}>{head}</li>;
  return (
    <li data-picked={picked || undefined} className={`min-w-0 border-b border-line pb-2 last:border-b-0${picked ? PICKED : ''}`}>
      {head}
      {facts?.length || factsTag ? <FactLine facts={facts ?? []} join={factsJoin} end={factsTag} /> : null}
      {below}
    </li>
  );
}

/** One figure in a row's second line. `muted` is for words, such as "Reading price". */
export type Fact = { text: string; tone?: keyof typeof TONE | 'muted'; strong?: boolean };

/** How a second line joins its figures. */
export type FactJoin = 'dot' | 'space';

const factLook = (fact: Fact) =>
  fact.strong
    ? 'text-body font-semibold text-ink'
    : fact.tone === 'muted'
      ? 'font-sans text-ink-3'
      : // A figure that moved is semibold, as the renders draw .up and .down.
        `${TONE[fact.tone ?? 'flat']} ${fact.tone === 'up' || fact.tone === 'down' ? 'font-semibold' : ''}`;

/**
 * A row's second line, wrapping whole figures, never cutting one. Joined by a middle dot, or by spaces
 * as the Watchlist render draws it ("$439.91 +0.6% today"). `end` is a tag after the last figure.
 */
export function FactLine({ facts, join = 'dot', end }: { facts: Fact[]; join?: FactJoin; end?: ReactNode }) {
  if (join === 'space') {
    return (
      <p className="font-mono text-sub tabular-nums">
        {facts.map((fact, index) => (
          <Fragment key={`${index}-${fact.text}`}>
            {index > 0 ? ' ' : null}
            <span data-whole-line className={`whitespace-nowrap ${factLook(fact)}`}>{fact.text}</span>
          </Fragment>
        ))}
        {end ? (
          <>
            {facts.length ? ' ' : null}
            <span className="inline-block font-sans">{end}</span>
          </>
        ) : null}
      </p>
    );
  }
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 font-mono text-sub tabular-nums">
      {facts.map((fact, index) => (
        <span key={`${index}-${fact.text}`} data-whole-line className="inline-flex items-baseline gap-x-1.5 whitespace-nowrap">
          {index > 0 ? <span aria-hidden className="text-ink-3">·</span> : null}
          <span className={factLook(fact)}>{fact.text}</span>
        </span>
      ))}
      {end ? <span className="font-sans">{end}</span> : null}
    </p>
  );
}

/**
 * A white card holding a list of rows, with the kit's padding. Give it a name when the page has several.
 * `title` draws that name inside the card, above the first row with no line between, as the renders
 * do: 16px semibold for a card's own title (ticker.html "Your book", "News"), or `titleLook="label"`
 * for the small capitals a settings section carries (account-notifications.html "Send to"). The title
 * also names the card for a screen reader. `foot` is a small muted note inside the card under the
 * last row, one sentence to a line, as explore-economy.html closes its digest ("Lyra's comparison ...").
 * `actions` are the card's own buttons, inside it under the last row and stacked, as look-around-v3.html
 * closes "Still to ask" with "Answer 4 questions" over "Skip for now": pass `Action`s with `wide`.
 * `ask` is the card's "Ask about this" row (`AskAbout`), last in the card, its line from edge to edge.
 */
export function ListCard({
  children,
  label,
  title,
  titleLook = 'title',
  sub,
  foot,
  actions,
  ask,
}: {
  children: ReactNode;
  label?: string;
  title?: string;
  /**
   * A few quiet words under the title, as goal-limit-home-card-v3.html counts its rows ("2 holdings"). Drawn only with a
   * title. A node is for words that go where the rows lose what they speak of (`LINES_SHOWN`): "Lines show 30 days"
   * leaves a narrow screen with its lines.
   */
  sub?: ReactNode;
  titleLook?: 'title' | 'label';
  /** The note's sentences, one to a line. */
  foot?: string[];
  /** The card's buttons, stacked under the last row. */
  actions?: ReactNode;
  /** `<AskAbout ask={...} />`. Leave it out when the card has no question, so no room is held for one. */
  ask?: ReactNode;
}) {
  return (
    <section aria-label={label ?? title} className="terminal-panel rounded-panel px-4">
      {title ? (
        // -mx-4 undoes the card's 15px sides, so the title starts 16px in, as drawn (12px above, 4px below).
        <h2 className={`-mx-4 px-[16px] pb-[4px] pt-[12px] ${titleLook === 'label' ? kitLabelClass : 'text-body font-[650] text-ink'}`}>{title}</h2>
      ) : null}
      {title && sub ? <p className="-mx-4 px-[16px] pb-[4px] text-xs text-ink-3">{sub}</p> : null}
      {/* A picked first or last row has the card's own corners: its tint reaches the card's edges. */}
      <ul className={`${title ? '' : '[&>li:first-child]:rounded-t-panel'} ${actions || foot?.length || ask ? '' : '[&>li:last-child]:rounded-b-panel'}`}>{children}</ul>
      {actions ? <div data-card-actions className="grid gap-[12px] py-[16px]">{actions}</div> : null}
      {foot?.length ? <p className="pb-[12px] pt-[6px] text-small leading-[1.4] text-ink-3"><Sentences plain headline={foot[0]} lines={foot.slice(1)} /></p> : null}
      {/* -mx-4 undoes the card's sides, so the row's line and its tap reach both edges. */}
      {ask ? <div data-card-ask className="-mx-4 [&>ul>li]:px-[16px]">{ask}</div> : null}
    </section>
  );
}

/** On words about a row's small line, which `Spark` leaves out under 360px wide: they go with it. */
export const LINES_SHOWN = 'max-[359px]:hidden';

const NOTICE = { info: 'bg-blue-tint', good: 'bg-positive-tint', caution: 'bg-accent-tint', trouble: 'bg-negative-tint' } as const;
/** A link inside a small line: blue and underlined, 44px to tap without making the line taller. */
export const NOTICE_LINK = 'inline-block min-w-11 py-[calc((44px-1lh)/2)] -my-[calc((44px-1lh)/2)] text-blue-info underline underline-offset-2 hover:text-ink';

/**
 * A notice: one sentence to a line, the first bold, dates small below. Trouble is announced at once.
 * As the kit's .notice: the first line 16px semibold, the rest 14px ink-2, dates 12px ink-3, card corners.
 * `good` is for something that worked ("Check your email"); info is for something to know.
 */
export function Notice({
  headline,
  lines,
  facts,
  kind = 'info',
  icon: Icon,
  link,
}: {
  headline: string;
  lines?: string[];
  /** Small muted lines. A node is for a time in the reader's own zone (LocalTime). */
  facts?: ReactNode[];
  kind?: keyof typeof NOTICE;
  /** The small 20px icon at the start, as the renders draw it (a clock for dated research, a flask for examples). */
  icon?: LucideIcon;
  /**
   * One place to go, as the notice's last line at 12px (desk-plan.html: "Your money, in setup"). Blue
   * and underlined, as the source line's link is, and 44px to tap without moving the line.
   */
  link?: { label: ReactNode; href: string; /** Another site, such as the post on GitHub: a new tab, with the arrow out. */ external?: boolean };
}) {
  const role = kind === 'trouble' ? 'alert' : 'status';
  const words = (
    <>
      <Sentences headline={headline} lines={lines} facts={facts} headlineClassName="text-body text-ink" />
      {link ? (
        <>
          {' '}
          <span className="mt-1 block text-xs">
            {link.external ? (
              <a href={link.href} target="_blank" rel="noopener noreferrer" className={NOTICE_LINK}>
                {link.label}
                <ArrowUpRight aria-hidden size={12} strokeWidth={ICON.stroke} className="ml-[2px] inline align-[-1px]" />
              </a>
            ) : (
              <Link href={link.href} prefetch={loadsAhead(link.href)} className={NOTICE_LINK}>
                {link.label}
              </Link>
            )}
          </span>
        </>
      ) : null}
    </>
  );
  if (!Icon) {
    return (
      <p role={role} className={`rounded-card px-[16px] py-[12px] text-sub text-ink-2 ${NOTICE[kind]}`}>
        {words}
      </p>
    );
  }
  return (
    <p role={role} className={`flex gap-[12px] rounded-card px-[16px] py-[12px] text-sub text-ink-2 ${NOTICE[kind]}`}>
      <Icon aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="mt-[2px] shrink-0" />
      <span className="min-w-0">{words}</span>
    </p>
  );
}

/**
 * The bar on pages outside the app shell (legal-page.html, support.html, transparency, onboarding):
 * the 32px mark and a plain "Lyra" at 16px bold in ink, not the gradient wordmark, so the screen keeps
 * its one gradient. 10px by 16px inside, a line under it. `href` makes it the way home; pass null
 * where leaving would lose the reader's place (onboarding).
 */
export function BrandBar({ href = '/' }: { href?: string | null }) {
  const mark = (
    <>
      <span aria-hidden className="inline-flex shrink-0">
        <BrandLogo size={32} />
      </span>
      <span className="text-[16px] font-bold tracking-[-0.01em] text-ink">Lyra</span>
    </>
  );
  return (
    <header className="flex items-center gap-[12px] border-b border-line bg-panel/80 px-[16px] py-[10px]">
      {href ? (
        <Link href={href} aria-label="Lyra home" className="-my-[6px] inline-flex min-h-11 items-center gap-[12px]">
          {mark}
        </Link>
      ) : (
        <span className="inline-flex items-center gap-[12px]">{mark}</span>
      )}
    </header>
  );
}

/** The one app header: the Lyra mark, search ticker, profile. Settings live in Account. */
export function AppHeader({ onSearch, accountHref = '/account', showName = false }: { onSearch: () => void; accountHref?: string; showName?: boolean }) {
  return (
    <header className="flex items-center gap-3 border-b border-line bg-panel/80 px-4 py-2.5">
      <Link href="/" aria-label="Lyra home" className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center">
        <BrandLogo size={32} showWordmark={showName} />
      </Link>
      <button
        type="button"
        onClick={onSearch}
        className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-cell border border-line-strong bg-panel px-3 text-left text-base text-ink-3"
      >
        <Search aria-hidden size={ICON.small} strokeWidth={ICON.stroke} />
        Search ticker
      </button>
      <Link href={accountHref} aria-label="Account" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line-strong bg-panel text-ink-2">
        <User aria-hidden size={ICON.body} strokeWidth={ICON.stroke} />
      </Link>
    </header>
  );
}

/** A day or section name above a card. */
export function GroupLabel({ children, id }: { children: string; id?: string }) {
  return <h2 id={id} className={kitLabelClass}>{children}</h2>;
}

/**
 * A headline in a list, as ticker.html draws its news: up to two lines at 16px, its source and age
 * small below, and a chevron when it opens the story. The line under a row sits on the row itself.
 * `icon` puts a 36px tile before the headline in place of a logo, as explore-intelligence.html draws a story.
 * `tag` sits before the arrow, as explore-filings.html ends a filing with its form ("10-K").
 * `under` is a quiet second action below the words, outside the row's link and 44px tall, as feedback.html
 * draws "Remove from this list". `value` is a figure before the arrow, with `valueNote` small under it.
 * `number` starts the row with the numbered dot that marks it on the chart above, as ticker-v3.html draws
 * What is new; null leaves the dot's width empty, so a row with no dot lines up with the rows that have one.
 * `whole` shows every word of both lines, on as many lines as they need. `valueUnder` puts the figure on the small
 * line, so a long title has the row's full width. `onOpen` makes the row a button that opens a sheet over the page,
 * with the same arrow, as feedback-v3.html opens a post in Lyra; a row has `href` or `onOpen`, never both. With
 * `opensView` what it opens is a view of its own, not a sheet. `valueNoteTone` makes the note a move, green or red
 * under its price, as explore-briefing-v3.html draws an item: like a `TickerRow` that row has no arrow. `symbolHref`
 * makes the logo a link of its own, 44px to tap, to the stock's page while the rest of the row opens the item.
 */
export function HeadlineRow({ onOpen, opensView = false, valueNoteTone, symbolHref, title, meta, metaWraps = false, href, symbol, icon, group = 'desk', external = false, tag, under, value, valueNote, number, whole = false, valueUnder = false, wholeWords = false }: { /** Opens a sheet in place of a page. The row is then one button, named by its words. */ onOpen?: () => void; /** `onOpen` opens a view of its own in place of a sheet. */ opensView?: boolean; /** The note is a day's move: green up, red down, quiet flat. */ valueNoteTone?: keyof typeof TONE; /** Where the logo goes on its own, with `symbol` and `onOpen` or a row that opens nothing. */ symbolHref?: string; /** The figure sits at the end of the small line, not beside the title. */ valueUnder?: boolean; /** With `whole`: the title wraps between words and never inside one, as a name must. A word wider than the row is cut with an ellipsis; all of it is still read aloud. */ wholeWords?: boolean; title: string; /** Show every word: nothing is cut to two lines. */ whole?: boolean; /** The number of its dot on the chart (`NumberDot`), or null for a row with no dot in a list that has some. */ number?: number | null; /** A figure before the arrow, with `valueNote` small under it, as ticker-v3.html ends a deal with its size ("US$1.0m" over "5,400 shares"). */ value?: string; valueNote?: string; meta?: ReactNode; /** The small line wraps and is never cut, for a line that ends in a date or a figure. */ metaWraps?: boolean; href?: string; symbol?: string; /** A tile before the headline, coloured by its Explore group, in place of a logo. */ icon?: LucideIcon; group?: TileGroup; /** The link leaves Lyra for the story's own site: it opens in a new tab and shows the arrow out. */ external?: boolean; /** A short kit tag before the arrow. */ tag?: { label: string; kind?: TagKind }; /** `ariaLabel` starts with the label and names this row ("Remove from this list: Add a dark mode"), since every row says the same words. */ under?: { label: string; ariaLabel: string; onClick: () => void } }) {
  // The logo has its own link beside the row's button: a link inside a button is neither.
  const alone = Boolean(symbolHref && symbol && !icon && !href);
  const inside = (
    <>
      {number === undefined ? null : number === null ? (
        <span aria-hidden data-no-dot className="w-[20px] shrink-0" />
      ) : (
        <>
          <span className="sr-only">{`Dot ${number} on the chart. `}</span>
          <NumberDot number={number} />
        </>
      )}
      {icon ? <IconTile icon={icon} group={group} row /> : symbol && !alone ? <LogoTile symbol={symbol} /> : null}
      <span data-row-words className="min-w-0 flex-1">
        {/* The number takes room from the words, so on a small phone they go onto another line and none are cut. */}
        <span data-whole-words={whole && wholeWords ? '' : undefined} className={`${whole ? (wholeWords ? 'block overflow-hidden text-ellipsis [overflow-wrap:normal]' : 'block break-words') : number === undefined ? 'line-clamp-2' : 'line-clamp-3'} text-body font-semibold leading-[1.3] text-ink`}>{title}</span>
        {valueUnder && value ? (
          <span className="mt-[2px] flex flex-wrap items-end gap-x-[12px]">
            <span className="min-w-0 grow basis-[140px] break-words text-xs text-ink-3">{meta}</span>
            <span data-headline-value className="ml-auto shrink-0 whitespace-nowrap text-body font-semibold tabular-nums text-ink">
              {value}
              {valueNote ? <span className="text-xs font-normal text-ink-3">{` ${valueNote}`}</span> : null}
            </span>
          </span>
        ) : meta ? <span data-whole-line className={`block ${number === undefined && !whole && !metaWraps ? 'truncate' : 'break-words'} text-xs text-ink-3`}>{meta}</span> : null}
      </span>
      {tag ? (
        <span className="shrink-0 whitespace-nowrap">
          <Tag kind={tag.kind}>{tag.label}</Tag>
        </span>
      ) : null}
      {value && !valueUnder ? (
        <span data-headline-value data-row-figure className="shrink-0 text-right text-body font-semibold tabular-nums text-ink">
          {value}
          {valueNote ? <span className={`block ${valueNoteTone ? `text-sub font-semibold ${TONE[valueNoteTone]}` : 'text-xs font-normal text-ink-3'}`}>{valueNote}</span> : null}
        </span>
      ) : null}
      {valueNoteTone ? null : href ? (external ? <ArrowUpRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" /> : <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />) : onOpen ? <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" /> : null}
    </>
  );
  // The render's two-line row: 8px above and below; a one-line row keeps the 52px floor.
  const look = `flex min-h-[52px] items-center gap-[12px] ${under ? 'pt-[8px]' : 'py-[8px]'}`;
  // At a larger text size a figure that does not fit beside the words goes under them (globals.css).
  const wraps = value && !valueUnder ? '' : undefined;
  return (
    <li className={`border-b border-line last:border-b-0${alone ? ' flex items-center gap-[12px]' : ''}`}>
      {/* A 44px tap round the 36px logo: the 8px over comes out of the gap, so the words line up with any other row's. */}
      {alone ? (
        <Link href={symbolHref!} prefetch={loadsAhead(symbolHref!)} aria-label={`${symbol} page`} className="-mr-[8px] flex min-h-11 min-w-11 shrink-0 items-center">
          <LogoTile symbol={symbol!} />
        </Link>
      ) : null}
      {href && external ? (
        <a href={href} target="_blank" rel="noopener noreferrer" data-fact-row={wraps} className={`${look} transition hover:bg-panel`}>
          {inside}
        </a>
      ) : href ? (
        <Link href={href} prefetch={loadsAhead(href)} data-fact-row={wraps} className={`${look} transition hover:bg-panel`}>
          {inside}
        </Link>
      ) : onOpen ? (
        <button type="button" aria-haspopup={opensView ? undefined : 'dialog'} onClick={onOpen} data-fact-row={wraps} className={`${look} w-full text-left transition hover:bg-panel${alone ? ' min-w-0 flex-1' : ''}`}>
          {inside}
        </button>
      ) : (
        <div data-fact-row={wraps} className={`${look}${alone ? ' min-w-0 flex-1' : ''}`}>{inside}</div>
      )}
      {under ? (
        <button type="button" aria-label={under.ariaLabel} onClick={under.onClick} className={`flex min-h-[44px] items-center text-left text-sub text-ink-2 transition hover:text-ink ${icon || symbol ? 'ml-[48px]' : ''}`}>
          {under.label}
        </button>
      ) : null}
    </li>
  );
}

/** The cells of a `tinted` table: a move that rose or fell. Anything else has no fill. */
const CELL_TINT: Partial<Record<keyof typeof TONE, string>> = { up: 'bg-positive-tint', down: 'bg-negative-tint' };
/** One such cell, for a table that draws its own rows as New or lasting does: the fill, and the figure in ink. */
export const tintedCellClass = (tone: keyof typeof TONE = 'flat') => `text-ink min-[375px]:font-semibold shadow-[inset_0_0_0_1px_var(--lyra-panel)] ${CELL_TINT[tone] ?? ''}`;

/**
 * Up to six names side by side: one column a name, one row a measure. The measure column stays put
 * while the names scroll sideways on a phone. The caller formats every figure.
 *
 * `tight` is for short columns that must all show at once, as the four spans of kit-charts-lyra-draw-1-v3.html ("1D",
 * "1W", "1M", "3M"): the columns shrink to their figures, and the words are 14px, or 12px under 375 wide. Four figures
 * of up to six characters ("+12.4%") fit a 320 phone. The names take the room that is left, so a word as long as
 * "Semiconductors" beside four such figures can go on to a second line. Longer figures still scroll.
 *
 * `tinted` fills the cell in place of colouring the figure, as New or lasting is drawn on the same sheet: green where the
 * price rose, red where it fell, the figure in ink. The tint says which way and never how far, so every figure keeps its
 * sign. It marks what a price did and nothing else: never a score, and never a signal to buy or sell.
 */
export function CompareTable({
  caption,
  names,
  rows,
  sorted,
  onSort,
  tight = false,
  tinted = false,
}: {
  /** Says what is compared; read out, not drawn. */
  caption: string;
  names: string[];
  /** `picked` tints the one row the others are set around, as company-page-dots-v3.html draws a pressed day. */
  rows: { measure: string; picked?: boolean; values: { text: string; tone?: keyof typeof TONE }[] }[];
  /** The measure the names are ordered by, and which way; the caller orders `names` and `values`. */
  sorted?: { measure: string; direction: 'ascending' | 'descending' };
  /** With it, a tap on a measure sorts the names by it (explore-comparison.html). */
  onSort?: (measure: string) => void;
  /** Columns no wider than their figures, so four spans show at once on a phone. */
  tight?: boolean;
  /** Moves only: a green or red cell with the figure in ink, in place of a green or red figure. */
  tinted?: boolean;
}) {
  const side = tight ? 'px-[2px]' : 'px-2';
  const shown = names.slice(0, 6);
  return (
    <div className="overflow-x-auto">
      <table data-tight={tight || undefined} className={`w-full border-collapse ${tight ? 'text-small min-[375px]:text-sub' : 'text-sm'}`}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <td className="sticky left-0 bg-panel" />
            {shown.map((name) => (
              <th key={name} scope="col" className={`${tight ? '' : 'min-w-[72px]'} ${side} py-2 text-right text-base font-semibold text-ink`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.measure} data-picked={row.picked || undefined} className={`border-t border-line ${row.picked ? 'bg-blue-tint' : ''}`}>
              <th
                scope="row"
                aria-sort={sorted?.measure === row.measure ? sorted.direction : undefined}
                className={`sticky left-0 text-left font-normal text-ink-2 ${row.picked ? 'bg-blue-tint' : 'bg-panel'} ${onSort ? 'p-0' : tight ? 'hyphens-auto py-3 pr-[2px] [overflow-wrap:anywhere]' : 'py-3 pr-3'}`}
              >
                {onSort ? (
                  <button
                    type="button"
                    aria-label={`Sort by ${row.measure}`}
                    onClick={() => onSort(row.measure)}
                    className={`flex min-h-11 w-full items-center gap-[4px] py-[4px] pr-3 text-left hover:text-ink ${sorted?.measure === row.measure ? 'font-semibold text-ink' : ''}`}
                  >
                    {row.measure}
                    {sorted?.measure === row.measure ? <span aria-hidden className="text-ink-3">{sorted.direction === 'descending' ? '↓' : '↑'}</span> : null}
                  </button>
                ) : (
                  row.measure
                )}
              </th>
              {shown.map((name, index) => (
                <td key={name} className={`${side} py-3 text-right font-mono tabular-nums ${tinted ? tintedCellClass(row.values[index]?.tone) : TONE[row.values[index]?.tone ?? 'flat']}`}>
                  {row.values[index]?.text ?? '-'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Nothing here yet. With an icon: the tile, one line, one button. Without one, as the Watchlist and
 * Portfolio renders draw it: a 20px bold line, a muted line, then an optional button and a link.
 */
export function EmptyState({
  icon,
  line,
  second,
  action,
  link,
  group = 'desk',
}: {
  icon?: LucideIcon;
  line: string;
  /** The muted line under the bold one ("Add a ticker below."); 12px under an icon, as system-states.html draws it. */
  second?: string;
  action?: ReactNode;
  /** A quiet link under the button ("Import from a broker"). */
  link?: { label: string; href: string };
  group?: keyof typeof GROUP;
}) {
  if (!icon) {
    return (
      <div className="px-[16px] py-[32px] text-center">
        <p className="text-title font-bold tracking-[-0.01em] text-ink">{line}</p>
        {second ? <p className="mt-[4px] text-sub text-ink-3">{second}</p> : null}
        {action ? <div className="mt-[16px]">{action}</div> : null}
        {link ? (
          <Link href={link.href} prefetch={loadsAhead(link.href)} className="inline-flex min-h-11 items-center text-sub font-medium text-blue-info hover:underline">
            {link.label}
          </Link>
        ) : null}
      </div>
    );
  }
  // As the renders' .empty with a tile (system-states.html, account-usage.html, _template.html): 32px
  // above and below, 12px between, a 36px tile, the line 16px semibold, a 12px line under it.
  return (
    <div className="grid justify-items-center gap-[12px] px-[16px] py-[32px] text-center">
      <IconTile icon={icon} group={group} row />
      <p className="text-body font-semibold text-ink">{line}</p>
      {/* At most 26 characters wide, as system-states.html draws it (.empty .src). */}
      {second ? <p className="max-w-[26ch] text-xs text-ink-3">{second}</p> : null}
      {action}
      {link ? (
        <Link href={link.href} prefetch={loadsAhead(link.href)} className="inline-flex min-h-11 items-center text-sub font-medium text-blue-info hover:underline">
          {link.label}
        </Link>
      ) : null}
    </div>
  );
}
