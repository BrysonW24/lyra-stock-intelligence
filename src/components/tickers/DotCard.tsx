import type { ReactNode } from 'react';
import { PlainRow } from '@/components/ScreenKit';
import { NumberDot } from '@/components/ScreenKitCharts';
import { safeSourceUrl } from '@/components/SourceLink';
import type { DotStory, StoryDay } from './dot-story';

const MOVE = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink' } as const;
const FIGURE = 'whitespace-nowrap px-[4px] py-[12px] text-right font-semibold tabular-nums min-[375px]:px-[8px]';

/** The closes either side of a mark, its own day tinted. */
export function DaysTable({ caption, unit, days }: { caption: string; unit: string; days: StoryDay[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sub">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Day</span></th>
            <th scope="col" className={`${FIGURE} text-ink`}>{unit}</th>
            <th scope="col" className={`${FIGURE} text-ink`}>Moved</th>
          </tr>
        </thead>
        <tbody>
          {days.map(({ day, name, note, close, move, marked }) => (
            <tr key={day} data-marked={marked || undefined} className={`border-t border-line ${marked ? 'bg-blue-tint' : ''}`}>
              <th scope="row" className="py-[12px] pl-[4px] text-left font-normal text-ink-2">
                {name}
                {note ? <span className="block text-small text-ink-3">{note}</span> : null}
              </th>
              <td className={`${FIGURE} ${close === null ? 'text-ink-2' : 'text-ink'}`}>{close ?? 'No close'}</td>
              <td className={`${FIGURE} ${move ? MOVE[move.tone] : ''}`}>{move?.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The panel a mark on the line opens, under the chart: the mark, its words, whatever it shows, and its foot. */
export function MarkCard({ label, mark, title, when, why, foot, rows, children }: { label: string; mark: ReactNode; title: string; when: string; why?: string; foot: string[]; rows?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label={label} data-testid="mark-card" className="terminal-panel rounded-panel px-[16px] pb-[4px] pt-[16px]">
      <div className="flex items-center gap-[12px]">
        {mark}
        <div className="min-w-0">
          <h3 className="break-words text-body font-semibold text-ink">{title}</h3>
          <p className="break-words text-sub text-ink-2">{when}</p>
        </div>
      </div>
      {why ? <p className="mt-[8px] text-sub text-ink-2">{why}</p> : null}
      {children}
      <p className="py-[12px] text-small text-ink-3">
        {foot.map((line) => <span key={line} className="block">{line}</span>)}
      </p>
      {rows ? <ul className="border-t border-line">{rows}</ul> : null}
    </section>
  );
}

/** A numbered dot's own panel (mockups/company-page-dots-v3.html, frame 2). */
export function DotCard({ story }: { story: DotStory }) {
  const { number, title, when, why, unit, days, foot, source, others } = story;
  const linked = safeSourceUrl(source.href);
  return (
    <MarkCard
      label={`Dot ${number}: ${title}`}
      mark={<NumberDot number={number} on />}
      title={title}
      when={when}
      why={why}
      foot={foot}
      rows={linked || others.length > 0 ? (
        <>
          {linked ? <PlainRow tall name={source.label} href={linked} external /> : null}
          {others.map((other) => <PlainRow key={other.id} tall name={other.title} second={`Also under this dot · ${other.when}`} href={other.href} external />)}
        </>
      ) : undefined}
    >
      <DaysTable caption={`Closes around ${days.find(({ marked }) => marked)?.name ?? 'the day'}`} unit={unit} days={days} />
    </MarkCard>
  );
}
