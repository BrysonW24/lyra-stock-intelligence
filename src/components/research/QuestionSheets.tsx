'use client';

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Action, Notice } from '@/components/ScreenKit';
import { Segmented, Sheet, TextArea } from '@/components/ScreenKitForms';
import { TickerLogo } from '@/components/TickerLogo';
import type { TickerLookup } from '@/components/onboarding/TickerLookupInput';
import { currencySign, formatSharePrice } from '@/lib/format';
import { noYear } from '@/lib/local-day';
import { requestTickerLookup } from '@/lib/request-quote';
import {
  archiveQuestion, editQuestion, limitsFrom, MOST_QUESTIONS, OUTCOME_WORDS, QUESTION_LETTERS, saveQuestion,
  type Figures, type Limit, type NewQuestion, type Outcome, type ResearchQuestion,
} from '@/lib/research-questions';
import { sessionDay } from '@/lib/saved-price-since';
import { tradeCurrency } from '@/lib/symbols';

/** The company search brings the list of companies with it, so it loads only when a company has to be chosen. */
const TickerLookupInput = lazy(async () => ({ default: (await import('@/components/onboarding/TickerLookupInput')).TickerLookupInput }));

export const limitWords = (limit: Limit, symbol: string): string =>
  limit.kind === 'own' ? limit.words : limit.kind === 'score' ? `Score under ${limit.under}` : `Closes under ${currencySign(tradeCurrency(symbol))}${limit.under.toLocaleString('en-US')}`;

/** An example near the company's own price, to two figures. With no price known it is a score, which every company is measured on alike. */
const exampleLimit = (symbol: string, price: number | undefined): string =>
  limitWords(price === undefined || price <= 0 ? { kind: 'score', under: 50 } : { kind: 'price', under: Number((price * 0.9).toPrecision(2)) }, symbol);

/** A limit the kept figure is already under, with that figure and its day. Null when it is not, or is not known. */
function alreadyUnder(limit: Limit, symbol: string, figures: Figures | undefined): string | null {
  if (limit.kind === 'own' || !figures) return null;
  const [at, day] = limit.kind === 'price' ? [figures.price, figures.priceDay] : [figures.score, figures.scoreDay];
  if (at === undefined || at >= limit.under) return null;
  return `Already under it: ${limit.kind === 'price' ? formatSharePrice(at, tradeCurrency(symbol)) : at}${day ? ` on ${noYear(day)}` : ''}.`;
}

/** The question and what would weaken it, with how each line was understood said under the box. */
function QuestionFields({ symbol, question, weakens, figures, onQuestion, onWeakens }: {
  symbol: string;
  /** What is kept beside a new question. Left out on an edit, whose figures are from the day it was saved. */
  figures?: Figures;
  question: string;
  weakens: string;
  onQuestion: (value: string) => void;
  onWeakens: (value: string) => void;
}) {
  const limits = limitsFrom(weakens, symbol);
  return (
    <>
      <TextArea label="Your question" value={question} onChange={onQuestion} input={{ maxLength: QUESTION_LETTERS, required: true }} />
      <TextArea label="What would weaken it?" value={weakens} onChange={onWeakens} hint="Optional, and Lyra can watch a price or a score." placeholder={exampleLimit(symbol, figures?.price)} input={{ maxLength: 400 }} />
      {limits.length > 0 ? (
        <ul aria-label="How Lyra read that" className="grid gap-[4px] text-small text-ink-2">
          {limits.map((limit, index) => {
            const already = alreadyUnder(limit, symbol, figures);
            return (
              <li key={index} className="break-words">
                {limit.kind === 'own' ? `You check: ${limit.words}` : `Lyra watches: ${limitWords(limit, symbol)}`}
                {already ? <span className="block text-ink">{already}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}

const Company = ({ symbol, company }: { symbol: string; company?: string }) => (
  <div className="flex items-center gap-[12px]">
    <TickerLogo symbol={symbol} companyName={company} size={36} drawn />
    <div className="min-w-0">
      <p className="text-body font-semibold text-ink">{symbol}</p>
      {company && company !== symbol ? <p className="truncate text-small text-ink-3">{company}</p> : null}
    </div>
  </div>
);

/** The looked-up price with its exchange's own day. */
function priced(found: TickerLookup): Figures {
  if (typeof found.price !== 'number' || found.price <= 0) return {};
  const day = found.sessionDate ?? sessionDay(found.asOf, found.symbol);
  return { price: found.price, ...(day ? { priceDay: day } : {}) };
}

/**
 * "Save a question" (frame 3). With no `symbol` the company is chosen first. The day's price is looked up when the
 * screen it opened from has none. What was typed stays when it was not stored.
 */
export function SaveQuestionSheet({ open, onClose, onSaved, symbol, company, figures, figuresFor, sources, asked = '' }: {
  open: boolean;
  onClose: () => void;
  onSaved: (id: string) => void;
  symbol?: string;
  company?: string;
  figures?: Figures;
  /** The scan's figures for a company chosen in the sheet. */
  figuresFor?: (symbol: string) => Figures;
  sources?: NewQuestion['sources'];
  /** The words to start from: the question an answer was given to. */
  asked?: string;
}) {
  const [chosen, setChosen] = useState<TickerLookup | null>(null);
  const [looked, setLooked] = useState<Figures | null>(null);
  const [question, setQuestion] = useState(asked);
  const [weakens, setWeakens] = useState('');
  const [failed, setFailed] = useState<'full' | 'not' | null>(null);
  const name = symbol ?? chosen?.symbol;
  const needsPrice = open && Boolean(symbol) && figures?.price === undefined;

  // Each opening starts with the question it was opened on.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setQuestion(asked.slice(0, QUESTION_LETTERS));
      setWeakens('');
      setChosen(null);
      setFailed(null);
    }
    wasOpen.current = open;
  }, [open, asked]);

  useEffect(() => {
    if (!needsPrice || !symbol) return;
    let live = true;
    requestTickerLookup(symbol)
      .then((res) => (res.ok ? (res.json() as Promise<TickerLookup>) : null))
      .then((found) => { if (live && found?.valid) setLooked(priced(found)); })
      .catch(() => {});
    return () => { live = false; };
  }, [needsPrice, symbol]);

  const atSave: Figures = { ...(chosen ? priced(chosen) : looked ?? {}), ...(chosen ? figuresFor?.(chosen.symbol) : {}), ...figures };
  const keeps = [atSave.price !== undefined ? 'price' : null, atSave.score !== undefined ? 'score' : null].filter((word) => word !== null);

  const save = () => {
    if (!name || !question.trim()) return;
    const label = company ?? chosen?.name ?? undefined;
    const id = saveQuestion({ symbol: name, ...(label ? { company: label } : {}), question, atSave, limits: limitsFrom(weakens, name), ...(sources?.length ? { sources } : {}) });
    if (id === null || id === 'full') return setFailed(id === 'full' ? 'full' : 'not');
    onSaved(id);
  };

  return (
    <Sheet open={open} title="Save a question" onClose={onClose}>
      <form className="grid gap-[16px]" onSubmit={(event) => { event.preventDefault(); save(); }}>
        {failed === 'full' ? <Notice kind="caution" headline={`You have ${MOST_QUESTIONS} questions saved.`} lines={['Delete one to save another.']} /> : null}
        {failed === 'not' ? <Notice kind="trouble" headline="Not saved." lines={['Your words are still here.']} /> : null}
        {name ? <Company symbol={name} company={company ?? chosen?.name ?? undefined} /> : null}
        {name ? (
          <>
            <QuestionFields symbol={name} question={question} weakens={weakens} figures={atSave} onQuestion={setQuestion} onWeakens={setWeakens} />
            <Action type="submit" wide disabled={!question.trim()}>{failed === 'not' ? 'Try again' : 'Save'}</Action>
            <p className="text-small text-ink-3">{keeps.length > 0 ? `Lyra keeps the latest ${keeps.join(' and ')} beside it, with ${keeps.length > 1 ? 'their dates' : 'its date'}.` : 'Lyra keeps the date beside it.'}</p>
          </>
        ) : null}
      </form>
      {/* Outside the form: its own Enter key picks a company. */}
      {name ? null : (
        /* Room for the list of matches, which opens under the box. */
        <div className="grid min-h-[320px] content-start gap-[8px]">
          <p className="text-sub text-ink-2">Which company is it about?</p>
          {open ? <Suspense fallback={<span aria-hidden className="block h-11 rounded-control bg-well" />}><TickerLookupInput onAdd={setChosen} ctaLabel="Choose" placeholder="Search a company or ticker" /></Suspense> : null}
        </div>
      )}
    </Sheet>
  );
}

export function EditQuestionSheet({ item, symbol, open, onClose }: { item: ResearchQuestion; symbol: string; open: boolean; onClose: () => void }) {
  const [question, setQuestion] = useState(item.question);
  const [weakens, setWeakens] = useState('');
  const [failed, setFailed] = useState(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setQuestion(item.question);
      setWeakens(item.limits.map((limit) => limitWords(limit, symbol)).join('\n'));
      setFailed(false);
    }
    wasOpen.current = open;
  }, [open, item, symbol]);
  return (
    <Sheet open={open} title="Edit this question" onClose={onClose}>
      <form
        className="grid gap-[16px]"
        onSubmit={(event) => {
          event.preventDefault();
          if (!question.trim()) return;
          if (editQuestion(item.id, question, limitsFrom(weakens, symbol))) onClose();
          else setFailed(true);
        }}
      >
        {failed ? <Notice kind="trouble" headline="Not saved." lines={['Your words are still here.']} /> : null}
        <QuestionFields symbol={symbol} question={question} weakens={weakens} onQuestion={setQuestion} onWeakens={setWeakens} />
        <Action type="submit" wide disabled={!question.trim()}>{failed ? 'Try again' : 'Save'}</Action>
      </form>
    </Sheet>
  );
}

/** Frame 4b. The outcome is the reader's own word, so none is chosen for them. */
export function ArchiveQuestionSheet({ item, now, factor, open, onClose }: { item: ResearchQuestion; now: Figures; factor: number | null; open: boolean; onClose: () => void }) {
  const [outcome, setOutcome] = useState<Outcome | ''>(item.before?.outcome ?? '');
  const [why, setWhy] = useState(item.before?.why ?? '');
  const [failed, setFailed] = useState(false);
  return (
    <Sheet open={open} title="Archive this question" onClose={onClose}>
      <form
        className="grid gap-[16px]"
        onSubmit={(event) => {
          event.preventDefault();
          if (!outcome) return;
          if (archiveQuestion(item.id, outcome, why, now, factor)) onClose();
          else setFailed(true);
        }}
      >
        {failed ? <Notice kind="trouble" headline="Not archived." lines={['Your words are still here.']} /> : null}
        <div className="grid gap-[8px]">
          <p className="text-sub text-ink-2">How did it turn out?</p>
          <Segmented<Outcome | ''> label="How did it turn out?" value={outcome} onChange={setOutcome} options={(Object.keys(OUTCOME_WORDS) as Outcome[]).map((value) => ({ value, label: OUTCOME_WORDS[value] }))} />
        </div>
        <TextArea label="Why, in your words" hint="Optional" value={why} onChange={setWhy} input={{ maxLength: 400 }} />
        <Action type="submit" wide disabled={!outcome}>{failed ? 'Try again' : 'Archive'}</Action>
      </form>
    </Sheet>
  );
}
