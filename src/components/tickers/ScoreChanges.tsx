import Link from 'next/link';
import { Sentences } from '@/components/Sentences';
import { dateWords } from '@/lib/date-words';
import { writtenDay } from '@/lib/local-day';
import { FACTOR_NAMES, scoreChanges, signedPoints, whyNotSplit, type FactorChange } from '@/lib/score-change';
import type { SignalRow } from '@/types/scanner';

/** "25 Dec, 9:05am Sydney time": a stored scan's bar, which has a time of day. */
function scanTime(iso: string): string {
  const at = dateWords(new Date(iso), 'Australia/Sydney');
  return at ? `${at.day} ${at.month}, ${at.clock} Sydney time` : 'time not known';
}

function Factor({ change: { key, before, after, points, rules, reading } }: { change: FactorChange }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line py-2">
      <dt>{FACTOR_NAMES[key]}</dt>
      <dd className="tabular-nums">{before} to {after} <strong>({signedPoints(points)})</strong></dd>
      {reading ? <dd className="basis-full text-xs tabular-nums text-ink-3">{reading}</dd> : null}
      {/* Points before and after, never "Lost 10: RSI higher than the day before", which reads as if RSI had risen. */}
      {rules.map((rule) => (
        <dd key={rule.rule} className="basis-full text-xs text-ink-2">{rule.words}: {rule.before} to {rule.after} points</dd>
      ))}
    </div>
  );
}

/** Each part of the score that gained or lost points, then those that did not, with what the engine read. */
export function ScoreChanges({ signal }: { signal: SignalRow }) {
  const read = scoreChanges(signal);
  if (!read) {
    const why = whyNotSplit(signal);
    return why ? <p data-score-not-split className="text-xs leading-snug text-ink-3">{why}</p> : null;
  }
  const groups = [
    { title: 'Gained points', rows: read.changes.filter(({ points }) => points > 0) },
    { title: 'Lost points', rows: read.changes.filter(({ points }) => points < 0) },
    { title: 'No change', rows: read.changes.filter(({ points }) => points === 0) },
  ].filter(({ rows }) => rows.length > 0);
  const daily = read.basis === 'daily';
  return (
    <details className="rounded-panel border border-line bg-panel px-3 text-sub text-ink">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">What changed in the score</summary>
      <p className="text-xs text-ink-3">
        {daily ? `${writtenDay(read.from)} to ${writtenDay(read.to)} · Daily closes, Yahoo Finance` : `${scanTime(read.from)} to ${scanTime(read.to)} · Stored scans`}
      </p>
      {groups.map(({ title, rows }) => (
        <section key={title} aria-label={title} className="mt-3">
          <p className="text-xs font-semibold text-ink-3">{title}</p>
          <dl>{rows.map((change) => <Factor key={change.key} change={change} />)}</dl>
        </section>
      ))}
      <p className="pt-3">
        <Sentences plain headline={<>Total {signedPoints(read.delta)} points.</>} lines={['Points are not a price move.', 'The score measures a setup and cannot predict a return.']} />
      </p>
      <Link href="/settings/rules#points" prefetch={false} className="inline-flex min-h-11 items-center text-ink underline underline-offset-4">
        What earns each point
      </Link>
    </details>
  );
}
