'use client';

import { ListCard, PlainRow } from '@/components/ScreenKit';
import { QuestionRow } from '@/components/research/QuestionRow';
import { kindWords, questionHref } from '@/components/research/question-words';
import { newOnes, tickerNow } from '@/lib/research-questions';
import { useEvidence, useQuestions } from '@/lib/use-research-questions';

/** Home: a row for each question with something new to sort. Nothing at all when there is none. */
export function QuestionsOnHome() {
  const read = useQuestions();
  useEvidence(read);
  const waiting = (read?.state === 'read' ? read.items : []).map((item) => ({ item, fresh: newOnes(item) })).filter(({ fresh }) => fresh.length > 0);
  if (waiting.length === 0) return null;
  return (
    <div data-questions-home className="mt-[12px]">
      <ListCard label="Your questions">
        {waiting.slice(0, 3).map(({ item, fresh }) => (
          <PlainRow key={item.id} name={`${fresh.length} new for your ${tickerNow(item.symbol) ?? item.symbol} question`} second={kindWords(fresh)} href={questionHref(item.id)} chevron />
        ))}
        {waiting.length > 3 ? <PlainRow name="All your questions" second={`${waiting.length} have something new`} href="/saved?show=questions" chevron /> : null}
      </ListCard>
    </div>
  );
}

/** A company's page: the reader's open questions about it. Nothing when there is none. */
export function QuestionsOnStock({ symbol }: { symbol: string }) {
  const read = useQuestions();
  useEvidence(read, symbol);
  const mine = (read?.state === 'read' ? read.items : []).filter((item) => !item.closed && (tickerNow(item.symbol) ?? item.symbol).toUpperCase() === symbol.toUpperCase());
  if (mine.length === 0) return null;
  return (
    <div data-questions-stock className="mt-[12px]">
      <ListCard label="Your questions about this company">
        {mine.map((item) => {
          const fresh = newOnes(item).length;
          return <QuestionRow key={item.id} item={item} second={`Your question${fresh > 0 ? ` · ${fresh} new` : ''}`} />;
        })}
      </ListCard>
    </div>
  );
}
