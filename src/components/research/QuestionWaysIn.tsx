'use client';

import { useMemo } from 'react';
import { ListCard, PlainRow } from '@/components/ScreenKit';
import { QuestionRow } from '@/components/research/QuestionRow';
import { crossedWords, kindWords, questionHref, scoresOf, UNDER_LIMIT } from '@/components/research/question-words';
import { crossedOnes, newOnes, tickerNow, type Figures } from '@/lib/research-questions';
import { useEvidence, useLimits, useQuestions } from '@/lib/use-research-questions';

/** Home: a row for each question with something new to sort, or a limit crossed since it was last opened. Nothing at all when there is none. */
export function QuestionsOnHome({ signals }: { signals: Parameters<typeof scoresOf>[0] | null }) {
  const read = useQuestions();
  useEvidence(read);
  const scores = useMemo(() => signals && scoresOf(signals), [signals]);
  const { limits } = useLimits(read, scores);
  const waiting = (read?.state === 'read' ? read.items : []).filter((item) => !item.closed).map((item) => {
    // One kept and not opened since, or found on this look and not stored yet.
    const under = crossedOnes(limits.get(item.id) ?? item.limits).find((limit) => limit.hit.unseen || !item.limits.includes(limit));
    return { item, fresh: newOnes(item), under };
  }).filter(({ fresh, under }) => fresh.length > 0 || under).sort((a, b) => Number(Boolean(b.under)) - Number(Boolean(a.under)));
  if (waiting.length === 0) return null;
  return (
    <div data-questions-home className="mt-[12px]">
      <ListCard label="Your questions">
        {waiting.slice(0, 3).map(({ item, fresh, under }) => {
          const symbol = tickerNow(item.symbol) ?? item.symbol;
          return (
            <PlainRow
              key={item.id}
              name={under ? `${symbol} went under your limit` : `${fresh.length} new for your ${symbol} question`}
              second={under ? [crossedWords(under, symbol), fresh.length > 0 ? `${fresh.length} new to sort` : null].filter(Boolean).join(' · ') : kindWords(fresh)}
              href={questionHref(item.id)}
              chevron
            />
          );
        })}
        {waiting.length > 3 ? <PlainRow name="All your questions" second={`${waiting.length} have something new`} href="/saved?show=questions" chevron /> : null}
      </ListCard>
    </div>
  );
}

/** A company's page: the reader's open questions about it. Nothing when there is none. */
export function QuestionsOnStock({ symbol, score, scoreDay }: { symbol: string; score?: number | null; scoreDay?: string | null }) {
  const read = useQuestions();
  useEvidence(read, symbol);
  const scores = useMemo((): Record<string, Figures> => scoresOf([{ symbol, score: score ?? null, scoredDay: scoreDay }]), [symbol, score, scoreDay]);
  const { limits, unchecked, unscored } = useLimits(read, scores, symbol);
  const mine = (read?.state === 'read' ? read.items : []).filter((item) => !item.closed && (tickerNow(item.symbol) ?? item.symbol).toUpperCase() === symbol.toUpperCase());
  if (mine.length === 0) return null;
  return (
    <div data-questions-stock className="mt-[12px]">
      <ListCard label="Your questions about this company">
        {mine.map((item) => {
          const fresh = newOnes(item).length;
          const under = crossedOnes(limits.get(item.id) ?? item.limits).length > 0;
          return (
            <QuestionRow
              key={item.id}
              item={item}
              second={['Your question', fresh > 0 ? `${fresh} new` : null, unchecked.has(item.id) ? 'limit not checked' : null, unscored.has(item.id) ? 'no score to check' : null].filter(Boolean).join(' · ')}
              tag={under ? { label: UNDER_LIMIT } : undefined}
            />
          );
        })}
      </ListCard>
    </div>
  );
}
