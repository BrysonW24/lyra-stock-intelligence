import type { ReactNode } from 'react';
import Link from 'next/link';
import { Check, ChevronRight, X } from 'lucide-react';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { PULSE_TWICE } from '@/components/phone/Figure';
import { BrandBar, ICON, ListCard, Notice, SourceLine, Tag } from '@/components/ScreenKit';
import { CheckDots } from '@/components/ScreenKitCharts';
import { PageHeader } from '@/components/ScreenKitForms';
import { RangeBar } from '@/components/ScreenKitPlan';
import { TryAgain } from '@/components/TryAgain';
import { SCALES, checkedAt, type Measure, type Scale } from './cardWords';

// The render's rows (.rows li): 52px, the name 16px semibold (by pixels: on the 15px root, `text-base`
// paints 15px), the line under it 12px.
const ROW = 'flex min-h-[52px] items-center gap-[12px] py-1.5';
const NAME = 'block text-[16px] font-semibold leading-6 text-ink';
const UNDER = 'block text-xs text-ink-3';
const LINE = 'border-b border-line last:border-b-0';

const ONE_COLUMN = 'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-[12px]';
/** The front page's two columns on a laptop, 3 to 2, and one on a phone. Each side is a `CARD_SIDE`. */
export const CARD_COLUMNS = `${ONE_COLUMN} xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]`;
export const CARD_SIDE = ONE_COLUMN;

/**
 * A page of the system card, as transparency-v3.html draws every frame: the bar every page outside the
 * app has (the mark and a plain "Lyra", a link Home), then the title with its back arrow. The screen
 * has no gradient but the mark. 16px at the sides, 12px between cards and 24px under the last, by
 * pixels: on the 15px root `px-4` paints 15px. `wide` is the front page, which has two columns on a laptop.
 */
export function CardPage({ title, sub, backHref, wide = false, busy = false, children }: { title: string; sub: string; backHref: string; wide?: boolean; busy?: boolean; children: ReactNode }) {
  return (
    <main aria-busy={busy || undefined} className="min-h-screen bg-ground pt-[env(safe-area-inset-top)] text-ink">
      <BrandBar />
      <div data-follows-text className={`mx-auto flex max-w-xl flex-col gap-[12px] px-[16px] pb-[24px] pt-[12px] ${wide ? 'xl:max-w-[1160px]' : ''}`}>
        <PageHeader title={title} sub={sub} backHref={backHref} />
        {children}
      </div>
    </main>
  );
}

/**
 * The render's source line, on every page of the card. "How it works" goes to Support from the front
 * page, which anyone can read, and back to the card's front from the two inner pages (ruling 21 Dec).
 */
export function CardSource({ href }: { href: '/support' | '/transparency' }) {
  return <SourceLine source="From Lyra’s code and stored model record" href={href} />;
}

function StateTag({ ok }: { ok: boolean }) {
  return <Tag kind={ok ? 'good' : 'caution'}>{ok ? 'Passing' : 'Failing'}</Tag>;
}

/**
 * A check that passes or fails: its plain name, then its state. `brief` is the front page's row, the name and the state
 * alone; the measures page leads with the check's own dot and says under the name what it checks.
 */
export function MeasureRow({ measure, brief = false }: { measure: Measure; brief?: boolean }) {
  return (
    <li className={`${ROW} ${LINE}`}>
      {!brief && measure.ok !== undefined ? <CheckDots passed={measure.ok ? 1 : 0} total={1} quiet /> : null}
      <span className="min-w-0 flex-1">
        <span className={NAME}>{measure.name}</span>
        {!brief && measure.line ? <span className={UNDER}>{measure.line}</span> : null}
      </span>
      {measure.ok !== undefined ? <StateTag ok={measure.ok} /> : null}
    </li>
  );
}

/**
 * The measures that are a figure and not a yes or no, each a bar on its own scale, and the scale said once under the
 * bars that share it. The bars are grey: a score is a measure, and only a pass is good news. One under its pass line
 * says Failing.
 */
export function ScoredMeasures({ measures }: { measures: Measure[] }) {
  return (
    <ListCard title="Scored measures">
      {(Object.keys(SCALES) as Scale[]).flatMap((scale) => {
        const on = measures.filter((measure) => measure.score?.scale === scale);
        return on.map(({ name, line, score, ok }, place) => (
          <li key={name} className="pb-[12px]">
            <RangeBar bare head={{ name, figure: score!.value }} fills={[{ name, share: score!.share, tone: 'quiet' }]} label={`${score!.value} on a scale from ${SCALES[scale].from} to 1`} />
            {ok === false ? <p className="mt-[8px]"><StateTag ok={false} /></p> : null}
            {line ? <p className="mt-[8px] text-sub text-ink-2">{line}</p> : null}
            {place === on.length - 1 ? <p data-scale className={`${line ? 'mt-[2px]' : 'mt-[12px]'} text-sub text-ink-2`}>{SCALES[scale].words}</p> : null}
          </li>
        ));
      })}
    </ListCard>
  );
}

/** The checks could not be run at all: said in red, with the time and Try again, and no result in its place. */
export function ChecksNotRun() {
  return (
    <>
      <Notice
        kind="trouble"
        headline="The checks could not be run just now."
        lines={['So no result is shown.', 'Lyra never shows a pass it has not run.']}
        facts={[`Tried ${checkedAt(new Date())}`]}
      />
      <TryAgain />
    </>
  );
}

/** A page of the card while its checks run: grey outlines in the front page's shape, and one line that says so. */
export function CardLoading({ title, sub, backHref, wide = false }: { title: string; sub: string; backHref: string; wide?: boolean }) {
  const card = 'terminal-panel grid gap-[12px] rounded-panel p-[16px]';
  const bar = (look: string, key?: number) => <span key={key} className={`block rounded-control bg-well ${PULSE_TWICE} ${look}`} />;
  const rows = [0, 1, 2].map((row) => bar('h-[44px]', row));
  return (
    <CardPage title={title} sub={sub} backHref={backHref} wide={wide} busy>
      <div className={wide ? CARD_COLUMNS : CARD_SIDE}>
        <div className={CARD_SIDE}>
          <div aria-hidden className={card}>
            {bar('h-[12px] w-[60%]')}
            {bar('h-[38px] w-[60%]')}
            {bar('h-[10px] w-[30%]')}
            {rows}
          </div>
          <p role="status" className="text-center text-xs text-ink-3">Running the checks</p>
          <div aria-hidden className={card}>
            {bar('h-[20px] w-[30%]')}
            {rows}
          </div>
          <LoadingWatchdog />
        </div>
      </div>
    </CardPage>
  );
}

/**
 * A rule, or a tool a helper has or never gets: a tick or a cross in a 36px tile, then the words. The tile shows the
 * rule's side, so it takes the status colours, not an Explore group's: a cross sits on amber, never red, because red
 * means a price fell.
 */
export function RuleRow({ text, second, allowed }: { text: string; second?: string; allowed: boolean }) {
  const Icon = allowed ? Check : X;
  return (
    <li className={`flex min-h-[52px] items-center gap-[12px] py-[8px] ${LINE}`}>
      <span aria-hidden className={`grid h-[36px] w-[36px] shrink-0 place-items-center rounded-cell ${allowed ? 'bg-positive-tint text-positive' : 'bg-accent-tint text-accent'}`}>
        <Icon aria-hidden size={ICON.body} strokeWidth={ICON.stroke} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold leading-[1.3] text-ink">{text}</span>
        {second ? <span className={UNDER}>{second}</span> : null}
      </span>
    </li>
  );
}

/** A row that opens another page, with the arrow. `plain` is for a file that is not a page (the JSON). */
export function LinkRow({ name, second, href, plain = false }: { name: string; second?: string; href: string; plain?: boolean }) {
  const inside = (
    <>
      <span className="min-w-0 flex-1">
        <span className={NAME}>{name}</span>
        {second ? <span className={UNDER}>{second}</span> : null}
      </span>
      <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
    </>
  );
  const look = `${ROW} transition hover:bg-panel`;
  return (
    <li className={LINE}>
      {plain ? (
        // A plain link: this is JSON, not a page, so the app router has nothing to prefetch.
        <a href={href} className={look}>{inside}</a>
      ) : (
        <Link href={href} className={look}>{inside}</Link>
      )}
    </li>
  );
}
