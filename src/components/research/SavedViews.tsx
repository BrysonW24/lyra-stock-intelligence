'use client';

import { useState } from 'react';
import { PageHeader, Segmented } from '@/components/ScreenKitForms';
import { QuestionRecord } from '@/components/research/QuestionRecord';
import { QuestionArchive, QuestionsList } from '@/components/research/QuestionsList';
import { ResearchQueueView, type CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { useQuestions } from '@/lib/use-research-questions';
import type { DashboardData } from '@/types/scanner';

export type SavedShow = 'names' | 'questions' | 'archive';

/** Saved: the names and the questions, one question, and the archive (research-record-v3.html). */
export function SavedViews({ show, question, current, watchlist, mode, unavailable }: {
  show: SavedShow;
  question?: string;
  current: Record<string, CurrentSnapshot>;
  watchlist: string[];
  mode: DashboardData['mode'];
  unavailable: boolean;
}) {
  const [side, setSide] = useState<'names' | 'questions'>(show === 'questions' ? 'questions' : 'names');
  const asked = useQuestions();
  // The address follows, so Back from a question comes back to the questions.
  const look = (next: 'names' | 'questions') => { setSide(next); window.history.replaceState(null, '', next === 'questions' ? '/saved?show=questions' : '/saved'); };
  // A list that was not read is not said to be empty either. Archived ones are saved too, and are not counted as open.
  const questions = asked && (asked.items.length > 0 || asked.state !== 'read') ? { open: asked.items.filter((item) => !item.closed).length, onShow: () => look('questions') } : undefined;
  if (question) {
    return <div data-follows-text className="mx-auto max-w-5xl space-y-3 pb-28 xl:pb-6"><QuestionRecord id={question} current={current} mode={mode} unavailable={unavailable} /></div>;
  }
  return (
    <div data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:pb-6">
      {show === 'archive' ? <QuestionArchive /> : (
        <>
          <PageHeader title="Saved" sub="What you want to come back to" />
          <Segmented
            label="What to show"
            value={side}
            onChange={look}
            options={[{ value: 'names', label: 'Names' }, { value: 'questions', label: 'Questions' }]}
          />
          {/* A failed read keeps the saved names, which live on the device, and draws no figure for them. */}
          {side === 'names'
            ? <ResearchQueueView current={current} watchlist={watchlist} mode={mode} unavailable={unavailable} questions={questions} />
            : <QuestionsList current={unavailable ? null : current} mode={mode} />}
        </>
      )}
    </div>
  );
}
