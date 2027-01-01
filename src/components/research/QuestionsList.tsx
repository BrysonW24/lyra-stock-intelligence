'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Action, EmptyState, ListCard, Notice, PlainRow, SampleTag, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { EvidenceTimeline } from '@/components/research/EvidenceTimeline';
import { TryAgain } from '@/components/TryAgain';
import { QuestionRow, sourcesFor } from '@/components/research/QuestionRow';
import { SaveQuestionSheet } from '@/components/research/QuestionSheets';
import { figuresOf, lookWords, questionHref, UNDER_LIMIT } from '@/components/research/question-words';
import type { CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { howItWorks } from '@/lib/how-it-works-links';
import { localDayIso, noYear } from '@/lib/local-day';
import { crossedOnes, newOnes, OUTCOME_WORDS, tickerNow, type ResearchQuestion } from '@/lib/research-questions';
import { useEvidence, useLimits, useQuestions } from '@/lib/use-research-questions';
import type { DashboardData } from '@/types/scanner';

const Outline = () => (
  <div aria-hidden data-questions-outline className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
    <span className="h-[52px] rounded-control bg-well" />
    <span className="h-[52px] rounded-control bg-well" />
    <span className="h-[52px] rounded-control bg-well" />
  </div>
);

export const NotRead = () => <div className="grid gap-[8px]"><Notice kind="trouble" headline="Your questions did not load." lines={['Nothing was changed or deleted.']} /><TryAgain /></div>;

/** What the picture will look like, on made-up evidence and marked as an example. */
const EXAMPLE: ResearchQuestion = {
  id: 'example', symbol: 'AMD', question: 'An example', savedAt: '2026-12-05T01:00:00Z', atSave: {}, limits: [],
  evidence: [
    { id: 'a', title: '', source: '', day: '2026-11-01', side: 'backs' },
    { id: 'b', title: '', source: '', day: '2026-11-13', side: 'weakens' },
    { id: 'c', title: '', source: '', day: '2026-12-12', side: 'backs' },
    { id: 'd', title: '', source: '', day: '2026-12-24' },
  ],
};
const EXAMPLE_END = new Date('2026-12-31T01:00:00Z');

/** Saved, the Questions side (frame 1), with the archive one tap down. `current` is null when the scan was not read. */
export function QuestionsList({ current, mode }: { current: Record<string, CurrentSnapshot> | null; mode: DashboardData['mode'] }) {
  const router = useRouter();
  const read = useQuestions();
  const { looks, looking, keeps, again } = useEvidence(read);
  const scores = useMemo(() => current && Object.fromEntries(Object.entries(current).map(([symbol, row]) => [symbol, figuresOf(row)])), [current]);
  const { limits, unchecked, unscored, checking, again: lookAtLimits } = useLimits(read, scores);
  const [saving, setSaving] = useState(false);
  if (read === null) return <Outline />;

  const open = read.items.filter((item) => !item.closed);
  const archived = read.items.length - open.length;
  const save = (
    <SaveQuestionSheet
      open={saving}
      figuresFor={(symbol) => figuresOf(current?.[symbol])}
      onClose={() => setSaving(false)}
      onSaved={(id) => { setSaving(false); router.push(questionHref(id)); }}
    />
  );
  const archive = archived > 0 ? (
    <ListCard label="Archive"><PlainRow name="Archive" second={`${archived} ${archived === 1 ? 'question' : 'questions'} you have finished with`} href="/saved?show=archive" chevron /></ListCard>
  ) : null;
  if (read.state !== 'read' && read.items.length === 0) return <NotRead />;

  if (open.length === 0) {
    return (
      <>
        <section aria-label="What it looks like" className="terminal-panel rounded-panel p-[16px]">
          <div className="mb-[12px] flex flex-wrap items-center gap-[8px]"><h2 className="text-body font-[650] text-ink">What it looks like</h2><SampleTag /></div>
          <EvidenceTimeline item={EXAMPLE} now={EXAMPLE_END} />
        </section>
        <EmptyState
          line={archived > 0 ? 'No open questions' : 'No questions saved yet'}
          second="Save one, and Lyra shows what is new when you come back."
          action={<Action wide onClick={() => setSaving(true)}>Save a question</Action>}
        />
        {archive}
        <SourceLine lines={sourcesFor(mode)} href={howItWorks('watchlistPortfolio')} />
        {save}
      </>
    );
  }

  const rows = open.map((item) => {
    const symbol = tickerNow(item.symbol);
    return { item, fresh: newOnes(item).length, under: crossedOnes(limits.get(item.id) ?? item.limits).length > 0, words: lookWords(item, symbol ? looks.get(symbol) : undefined, looking || looks.size === 0) };
  });
  // Said once over the list. A row whose own look failed never says "Nothing new".
  const missed = rows.filter(({ words }) => words.kind === 'trouble');
  return (
    <>
      {read.state !== 'read' ? <NotRead /> : null}
      {keeps ? null : <Notice kind="trouble" headline="New evidence was not saved." lines={['This device would not store it.', 'What you had is still here.']} />}
      {missed.length > 0 || unchecked.size > 0 ? (
        <div className="grid gap-[8px]">
          {unchecked.size > 0 ? <Notice kind="caution" headline={unchecked.size === 1 ? 'The limits on one question were not checked.' : `The limits on ${unchecked.size} questions were not checked.`} lines={['Prices or scores did not load.']} /> : null}
          {missed.length === 0 ? null : <Notice kind="caution" headline={missed.length === 1 ? missed[0]!.words.headline : 'New evidence did not load for every question.'} lines={missed.length === 1 && missed[0]!.words.line ? [missed[0]!.words.line] : undefined} />}
          <Action quiet wide onClick={() => { again(); lookAtLimits(); if (scores === null) router.refresh(); }} disabled={looking || checking.size > 0}>{looking || checking.size > 0 ? 'Checking' : 'Try again'}</Action>
        </div>
      ) : null}
      <ListCard label="Your questions">
        {rows.map(({ item, fresh, under, words }) => {
          const now = tickerNow(item.symbol);
          const moved = now && now !== item.symbol ? `${item.symbol} is now ${now}` : undefined;
          const nothing = words.short ?? 'Nothing new';
          const looked = { looking: 'Checking', trouble: 'Not known if anything is new', none: 'Not looked for', nothing, found: nothing }[words.kind];
          // "Nothing new" is said only once the limits were looked at too, and never beside one that was crossed.
          const quiet = looked === nothing;
          const said = fresh > 0 ? null
            : !quiet ? looked
              : checking.has(item.id) ? 'Checking'
                : unchecked.has(item.id) || unscored.has(item.id) ? nothing.replace(/^Nothing new/, 'No new evidence')
                  : under ? null : looked;
          const tag = [fresh > 0 ? `${fresh} new` : null, under ? UNDER_LIMIT : null].filter(Boolean).join(' · ');
          return <QuestionRow key={item.id} item={item} second={[moved, said, unchecked.has(item.id) ? 'Limit not checked' : null, unscored.has(item.id) ? 'No score to check' : null].filter(Boolean).join(' · ') || undefined} tag={tag ? { label: tag } : undefined} />;
        })}
      </ListCard>
      <Action wide onClick={() => setSaving(true)}>Save a question</Action>
      {archive}
      <SourceLine lines={sourcesFor(mode)} href={howItWorks('watchlistPortfolio')} />
      {save}
    </>
  );
}

/** Frame 4: the questions the reader has finished with, each with the outcome they chose. */
export function QuestionArchive() {
  const read = useQuestions();
  const closed = (read?.items ?? []).filter((item) => item.closed).sort((a, b) => b.closed!.at.localeCompare(a.closed!.at));
  return (
    <>
      <PageHeader title="Archive" sub="Questions you have finished with" backHref="/saved?show=questions" />
      {read === null ? <Outline /> : read.state !== 'read' ? <NotRead /> : closed.length === 0 ? (
        <EmptyState line="Nothing archived yet" second="A question you archive is kept here as it stood." />
      ) : (
        <>
          <ListCard label="Archived questions">
            {closed.map((item) => (
              <QuestionRow
                key={item.id}
                item={item}
                second={`${noYear(localDayIso(new Date(item.savedAt)))} to ${noYear(localDayIso(new Date(item.closed!.at)))}`}
                tag={{ label: OUTCOME_WORDS[item.closed!.outcome], kind: item.closed!.outcome === 'held' ? 'good' : 'info' }}
              />
            ))}
          </ListCard>
          <SourceLine lines={[{ text: 'You chose these words.' }, { text: 'Lyra does not mark you.' }]} href={howItWorks('watchlistPortfolio')} />
        </>
      )}
    </>
  );
}
