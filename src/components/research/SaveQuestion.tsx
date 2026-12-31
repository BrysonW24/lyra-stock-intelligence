'use client';

import { useState } from 'react';
import { MessageCircleQuestion } from 'lucide-react';
import { Action, ICON, ListCard, PlainRow } from '@/components/ScreenKit';
import { SaveQuestionSheet } from '@/components/research/QuestionSheets';
import { questionHref } from '@/components/research/question-words';
import type { Figures, NewQuestion } from '@/lib/research-questions';

/** The company's own "Save a question", beside its Save button. */
export function SaveQuestionButton({ symbol, company, figures }: { symbol: string; company?: string; figures?: Figures }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <>
      {saved ? <Action quiet href={questionHref(saved)}>Open your question</Action> : (
        <Action quiet onClick={() => setOpen(true)}><MessageCircleQuestion aria-hidden size={ICON.small} /> Save a question</Action>
      )}
      <SaveQuestionSheet open={open} symbol={symbol} company={company} figures={figures} onClose={() => setOpen(false)} onSaved={(id) => { setOpen(false); setSaved(id); }} />
    </>
  );
}

/** Ask, under an answer about one company: the question is kept with what the answer was read from. */
export function SaveAnswerQuestion({ symbol, company, asked, figures, sources }: {
  symbol: string;
  company?: string;
  asked: string;
  figures?: Figures;
  sources?: { name: string; detail?: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const kept: NewQuestion['sources'] = sources?.map(({ name, detail }) => ({ name, ...(detail ? { detail } : {}) }));
  return (
    <>
      <ListCard label="Save this question">
        {saved
          ? <PlainRow name="Question saved" second="Open it in Saved" href={questionHref(saved)} chevron />
          : <PlainRow name="Save this question" second={kept?.length ? "With the answer's sources" : `See what is new for ${symbol} later`} onClick={() => setOpen(true)} chevron />}
      </ListCard>
      <SaveQuestionSheet open={open} symbol={symbol} company={company} figures={figures} sources={kept} asked={asked} onClose={() => setOpen(false)} onSaved={(id) => { setOpen(false); setSaved(id); }} />
    </>
  );
}
