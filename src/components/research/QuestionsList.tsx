'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Action, EmptyState, ListCard, Notice, PlainRow, SampleTag, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { EvidenceTimeline } from '@/components/research/EvidenceTimeline';
import { TryAgain } from '@/components/TryAgain';
import { QuestionRow, SOURCES } from '@/components/research/QuestionRow';
import { SaveQuestionSheet } from '@/components/research/QuestionSheets';
import { figuresOf, lookWords, questionHref } from '@/components/research/question-words';
import type { CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { howItWorks } from '@/lib/how-it-works-links';
import { localDayIso, noYear } from '@/lib/local-day';
import { newOnes, OUTCOME_WORDS, tickerNow, type ResearchQuestion } from '@/lib/research-questions';
import { useEvidence, useQuestions } from '@/lib/use-research-questions';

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

/** Saved, the Questions side (frame 1), with the archive one tap down. */
export function QuestionsList({ current }: { current: Record<string, CurrentSnapshot> }) {
  const router = useRouter();
  const read = useQuestions();
  const { looks, looking, keeps, again } = useEvidence(read);
  const [saving, setSaving] = useState(false);
  if (read === null) return <Outline />;

  const open = read.items.filter((item) => !item.closed);
  const archived = read.items.length - open.length;
  const save = (
    <SaveQuestionSheet
      open={saving}
      figuresFor={(symbol) => figuresOf(current[symbol])}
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
        <SourceLine lines={SOURCES} href={howItWorks('watchlistPortfolio')} />
        {save}
      </>
    );
  }

  const rows = open.map((item) => {
    const symbol = tickerNow(item.symbol);
    return { item, fresh: newOnes(item).length, words: lookWords(item, symbol ? looks.get(symbol) : undefined, looking || looks.size === 0) };
  });
  // Said once over the list. A row whose own look failed never says "Nothing new".
  const missed = rows.filter(({ words }) => words.kind === 'trouble');
  return (
    <>
      {read.state !== 'read' ? <NotRead /> : null}
      {keeps ? null : <Notice kind="trouble" headline="New evidence was not saved." lines={['This device would not store it.', 'What you had is still here.']} />}
      {missed.length > 0 ? (
        <div className="grid gap-[8px]">
          <Notice kind="caution" headline={missed.length === 1 ? missed[0]!.words.headline : 'New evidence did not load for every question.'} lines={missed.length === 1 && missed[0]!.words.line ? [missed[0]!.words.line] : undefined} />
          <Action quiet wide onClick={again} disabled={looking}>{looking ? 'Checking' : 'Try again'}</Action>
        </div>
      ) : null}
      <ListCard label="Your questions">
        {rows.map(({ item, fresh, words }) => {
          const now = tickerNow(item.symbol);
          const moved = now && now !== item.symbol ? `${item.symbol} is now ${now}` : undefined;
          const label = fresh > 0 ? `${fresh} new` : { looking: 'Checking', trouble: 'Not known if anything is new', none: 'Not looked for', nothing: words.short ?? 'Nothing new', found: 'Nothing new' }[words.kind];
          return <QuestionRow key={item.id} item={item} second={fresh > 0 ? moved : [moved, label].filter(Boolean).join(' · ')} tag={fresh > 0 ? { label } : undefined} />;
        })}
      </ListCard>
      <Action wide onClick={() => setSaving(true)}>Save a question</Action>
      {archive}
      <SourceLine lines={SOURCES} href={howItWorks('watchlistPortfolio')} />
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
