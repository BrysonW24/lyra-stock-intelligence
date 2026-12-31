'use client';

import { useState, type ReactNode } from 'react';
import { FileSearch } from 'lucide-react';
import { EmptyState, Tag } from '@/components/ScreenKit';
import { Segmented } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { TryAgain } from '@/components/TryAgain';
import type { Evidence, EvidencePart } from '@/lib/research/evidence';
import { HORIZONS, type Horizon } from '@/lib/research/horizons';
import { CompanyCard } from './CompanyCard';
import { PointsRead } from './EvidenceSquares';
import { FIRST_CHECK, HORIZON, NOTHING_READ, TOO_EARLY, kindName, missingWords, placeWords, readWords } from './evidence-words';

const CHOICES = HORIZONS.map((value) => ({ value, label: HORIZON[value].choice }));
const LONGEST = Math.max(...HORIZONS.map((horizon) => FIRST_CHECK[horizon].days));

/** One kind: its name and points, a bar as long as it counts, and where it came from or why it is missing. */
function Part({ part }: { part: EvidencePart }) {
  const gone = part.missing !== null;
  return (
    <li className="border-t border-line px-[16px] pb-[12px] pt-[8px]">
      <p className="flex justify-between gap-[8px] text-body font-semibold text-ink">
        <span>{kindName(part.factor)}</span> <span className="tabular-nums">{part.points}</span>
      </p>
      {part.points > 0 ? (
        <span aria-hidden data-bar={gone ? 'missing' : 'read'} className={`my-[6px] block h-[8px] rounded-full ${gone ? 'ring-1 ring-inset ring-ink-3' : 'bg-series-1'}`} style={{ width: `${part.length * 100}%` }} />
      ) : null}
      <p className="flex flex-wrap items-center gap-x-[8px] text-xs text-ink-3">
        <span>{gone ? missingWords(part) : readWords(part)}</span>
        {part.missing === 'not-read' ? <TryAgain small /> : null}
      </p>
    </li>
  );
}

function PartsCard({ title, parts, note }: { title: string; parts: EvidencePart[]; note?: string }) {
  if (!parts.length) return null;
  return (
    <CompanyCard title={title}>
      <ul className="-mx-[16px] -mb-[16px]">{parts.map((part) => <Part key={part.factor} part={part} />)}</ul>
      {note ? <p className="-mx-[16px] -mb-[16px] mt-[16px] border-t border-line px-[16px] py-[8px] text-xs text-ink-3">{note}</p> : null}
    </CompanyCard>
  );
}

function ThreeHorizons({ evidence }: { evidence: Evidence }) {
  return (
    <CompanyCard title="Three horizons">
      {HORIZONS.map((horizon) => {
        const { points, parts } = evidence.horizons[horizon];
        const counted = parts.filter((part) => part.points > 0);
        return (
          <div key={horizon} className="grid gap-[6px]">
            <p className="flex justify-between gap-[8px] text-sub font-semibold text-ink">
              <span>{HORIZON[horizon].name}</span> <span className="tabular-nums">{points} of 100</span>
            </p>
            <span aria-hidden className="flex h-[12px] gap-[2px] overflow-hidden rounded-full">
              {[...counted.filter((part) => !part.missing), ...counted.filter((part) => part.missing)].map((part) => (
                <span key={part.factor} className={`block min-w-[2px] ${part.missing ? 'ring-1 ring-inset ring-ink-3' : 'bg-series-1'}`} style={{ flex: part.points }} />
              ))}
            </span>
          </div>
        );
      })}
      <p className="text-sub text-ink-2">Each one weighs the evidence differently.</p>
    </CompanyCard>
  );
}

function DoesItWork() {
  return (
    <CompanyCard title="Does the ranking work?">
      <p className="text-title font-bold leading-[1.3] text-ink">It is too early to say it works.</p>
      <p className="text-sub text-ink-2">Time from the first saved day to a first check</p>
      <ul className="grid gap-[12px]">
        {HORIZONS.map((horizon) => (
          <li key={horizon} className="grid gap-[6px] text-sub text-ink-2">
            <p className="flex justify-between gap-[8px]">
              <span>{HORIZON[horizon].name}</span> <span className="whitespace-nowrap font-semibold text-ink">{FIRST_CHECK[horizon].words}</span>
            </p>
            <span aria-hidden className="block h-[8px] overflow-hidden rounded-full bg-track">
              <span className="block h-full rounded-full bg-series-1" style={{ width: `${(FIRST_CHECK[horizon].days / LONGEST) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
      <p className="text-sub text-ink-2">
        <Sentences plain headline="A check can show it failing." lines={['It is unlikely to prove it works.']} />
      </p>
    </CompanyCard>
  );
}

const Side = ({ at, children }: { at: string; children: ReactNode }) => <div className={`grid min-w-0 gap-[12px] empty:hidden ${at}`}>{children}</div>;

/**
 * "What Lyra has read" (mockups/evidence-coverage-v3.html). Every company is ranked, so its place always stands beside
 * its points, and the line that the ranking is unproven stands beside every place, on all three horizons.
 */
export function EvidenceScreen({ evidence }: { evidence: Evidence | null }) {
  const [horizon, choose] = useState<Horizon>('six-month');
  const switcher = <Segmented label="How far ahead" value={horizon} onChange={choose} options={CHOICES} />;
  // Nothing held at all, which a part that did not load is not.
  const nothing = !evidence || HORIZONS.every((one) => !evidence.horizons[one].place && evidence.horizons[one].parts.every((part) => part.missing !== 'not-read'));
  if (nothing) {
    return (
      <div className="grid gap-[12px]">
        {switcher}
        <section aria-label="Nothing read yet" className="terminal-panel rounded-panel">
          <EmptyState icon={FileSearch} line={NOTHING_READ} second="New names are read overnight." />
        </section>
      </div>
    );
  }
  const now = evidence.horizons[horizon];
  const counted = now.parts.filter((part) => part.points > 0);
  const missing = counted.filter((part) => part.missing);
  return (
    <div className="grid gap-[12px] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-x-[16px]">
      <Side at="lg:col-start-1 lg:row-start-1">
        {switcher}
        <CompanyCard title="Its place, and what it rests on">
          <PointsRead label="Based on" points={now.points} />
          <p className="-mx-[16px] border-t border-line px-[16px] pt-[12px]">
            <span className="block text-body font-semibold text-ink">{now.place ? placeWords(now.place.at, now.place.of, horizon) : `No place ${HORIZON[horizon].under}`}</span>{' '}
            <span className="block text-sub text-ink-3">{now.place ? 'Every company with evidence is ranked' : 'Nothing it counts was read'}</span>
          </p>
          <p><Tag kind="caution">{TOO_EARLY}</Tag></p>
        </CompanyCard>
      </Side>
      <Side at="lg:col-start-2 lg:row-start-3">
        <PartsCard title={`Missing, ${100 - now.points} points`} parts={missing} />
      </Side>
      <Side at="lg:col-start-1 lg:row-start-3">
        <PartsCard title={`Read, ${now.points} points`} parts={counted.filter((part) => !part.missing)} note="Longer bar: counts for more" />
        <PartsCard title={`Not counted ${HORIZON[horizon].under}`} parts={now.parts.filter((part) => part.points === 0)} />
      </Side>
      <Side at="lg:col-start-1 lg:row-start-2"><ThreeHorizons evidence={evidence} /></Side>
      <Side at="lg:col-start-2 lg:row-span-2 lg:row-start-1"><DoesItWork /></Side>
    </div>
  );
}
