'use client';

/**
 * The four answers Ask gives as a tutor (learn-ai-v3.html): a lesson worked on what the reader holds, a quiz question
 * marked at once, three lessons with a reason each, and a pretend trade filled in. What each says is worked out in
 * tutor-answer.ts; this places the kit's pieces. It loads with the first answer it draws, not with every page.
 */
import Link from 'next/link';
import { FlaskConical } from 'lucide-react';
import { LogoTile } from '@/components/LogoTile';
import { Action, ICON, NOTICE_LINK, PlainRow } from '@/components/ScreenKit';
import { AnswerCard } from '@/components/ScreenKitCards';
import { ChartKeys, SplitBar, seriesSlots } from '@/components/ScreenKitCharts';
import { LessonAnswers, StepStrip } from '@/components/ScreenKitForms';
import { RangeBar } from '@/components/ScreenKitPlan';
import { ProgressTrack } from '@/components/ScreenKitTracks';
import { Sentences } from '@/components/Sentences';
import type { TutorCardData } from '@/lib/ai/tutor-question';
import { wholeMoneyNamed } from '@/lib/money-named';
import { clockIn, deviceTimezone } from '@/lib/timezone';
import { paperBotHref, whatIfHref } from '@/lib/trading/paper-bot-link';

type Of<K extends TutorCardData['kind']> = Extract<TutorCardData, { kind: K }>;

/** Names with a colour of their own. The rest are one grey part, counted. */
const NAMED = 6;
const percent = (share: number) => (share < 1 ? 'under 1%' : `${Math.round(share)}%`);
const readAt = (iso: string) => clockIn(new Date(iso), deviceTimezone());

function SourcesLine({ items }: { items: { words: string; href?: string }[] }) {
  return (
    <p className="text-small text-ink-3">
      Sources:{' '}
      {items.map(({ words, href }, index) => (
        <span key={words}>
          {index > 0 ? ' · ' : null}
          {href ? <Link href={href} className={NOTICE_LINK}>{words}</Link> : words}
        </span>
      ))}
    </p>
  );
}

const Notes = ({ notes }: { notes: string[] }) =>
  notes.length === 0 ? null : (
    <p className="text-small text-ink-3">
      <Sentences plain headline={notes[0]} lines={notes.slice(1)} />
    </p>
  );

function Explained({ card: { heading, words, book, fall, loss, lesson } }: { card: Of<'explain'> }) {
  const slots = seriesSlots(book.parts.map(({ symbol }) => symbol), NAMED);
  const rest = book.parts.slice(NAMED);
  const parts = [
    ...book.parts.slice(0, NAMED).map(({ symbol, share }) => ({ name: symbol, share, slot: slots.get(symbol) ?? ('other' as const) })),
    ...(rest.length > 0 ? [{ name: `${rest.length} more`, share: rest.reduce((sum, { share }) => sum + share, 0), slot: 'other' as const }] : []),
  ];
  const first = book.parts[0]!;
  const [lead, ...lines] = heading.split('\n');
  const worth = wholeMoneyNamed(first.value, book.currency);
  const lost = wholeMoneyNamed(-loss, book.currency);
  return (
    <AnswerCard
      chart={
        <div data-tutor="explain" className="grid gap-[12px]">
          <div className="grid gap-[8px]">
            <SplitBar parts={parts.map(({ name, share, slot }) => ({ name, share, tone: slot }))} label={parts.map(({ name, share }) => `${name} ${percent(share)}`).join(', ')} />
            <ChartKeys keys={parts.map(({ name, share, slot }) => ({ name, value: percent(share), slot }))} label="Your holdings by size" />
          </div>
          {/* The biggest holding is first by size, so its bar has the colour its part has above. */}
          <RangeBar head={{ name: `${first.symbol}, ${words}`, figure: worth }} fills={[{ name: first.symbol, share: 1, tone: 'own' }]} label={`${first.symbol}, all ${worth} of it`} bare />
          <RangeBar head={{ name: `A fall to an exit ${fall}% below`, figure: lost }} fills={[{ name: 'The fall', share: fall / 100, tone: 'negative' }]} label={`${fall}% of ${worth}, ${lost}`} bare />
          <Notes notes={book.notes} />
          <SourcesLine items={[{ words: `Your portfolio, ${readAt(book.readAt)}`, href: '/portfolio' }, { words: `Lesson: ${lesson.title}`, href: lesson.href }]} />
        </div>
      }
    >
      <p className="font-semibold text-ink">
        <Sentences headline={lead} lines={lines} />
      </p>
    </AnswerCard>
  );
}

function Quiz({ card: { questions, at, picked }, onPick }: { card: Of<'quiz'>; onPick: (value: string) => void }) {
  const question = questions[at]!;
  return (
    <AnswerCard>
      <div data-tutor="quiz" className="grid gap-[12px]">
        <p className="font-semibold text-ink">Quiz: {question.title}</p>
        <StepStrip done={at + 1} of={questions.length} says={`${at + 1} of ${questions.length}`} label="Question" />
        <p className="font-semibold text-ink">
          <Sentences headline={question.line} />
        </p>
        <LessonAnswers label={question.line} answers={question.answers} right={question.right} picked={picked} onPick={onPick} />
      </div>
    </AnswerCard>
  );
}

function Next({ card: { heading, rows, done, of, readAt: read, notes } }: { card: Of<'next'> }) {
  return (
    <AnswerCard
      rows={rows.map(({ title, why, href }, index) => <PlainRow key={href} number={index + 1} name={title} second={why} href={href} chevron />)}
      chart={
        <div data-tutor="next" className="grid gap-[12px]">
          <div className="flex items-center gap-[8px]">
            <div className="min-w-0 flex-1">
              <ProgressTrack share={of > 0 ? done / of : null} label={`${done} of ${of} lessons done on this device`} />
            </div>
            <span aria-hidden className="shrink-0 whitespace-nowrap text-xs text-ink-3">{`${done} of ${of} done`}</span>
          </div>
          <Notes notes={notes} />
          <SourcesLine items={[...(read ? [{ words: `Your portfolio and watchlist, ${readAt(read)}`, href: '/portfolio' }] : []), { words: 'Lessons done on this device', href: '/education/progress' }]} />
        </div>
      }
    >
      <p className="font-semibold text-ink">{heading}</p>
    </AnswerCard>
  );
}

function Trial({ card: { trial }, main }: { card: Of<'trial'>; main: boolean }) {
  const { symbol, company, shares, price, total, from } = trial;
  return (
    <div data-tutor="trial" className="space-y-[8px]">
      <div className="terminal-panel grid gap-[12px] rounded-card p-[16px]">
        <div className="flex items-center gap-[12px]">
          <LogoTile symbol={symbol} name={company} />
          <p className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">Practice trade in {symbol}</span>{' '}
            <span className="block text-small text-ink-2">{`${shares} ${shares === 1 ? 'share' : 'shares'} at about ${price}: ${total} of pretend money`}</span>
          </p>
        </div>
        {/* Neither page is loaded ahead: its address names the company, and nobody has chosen it yet. */}
        <Action wide quiet={!main} href={paperBotHref(symbol, shares, 'ask')} prefetch={false}>
          <FlaskConical aria-hidden size={ICON.small} /> Open in the practice account
        </Action>
        <Action quiet wide href={whatIfHref(symbol)} prefetch={false}>
          Open a what-if test
        </Action>
      </div>
      <p className="px-1 text-small text-ink-3">
        <Sentences plain headline="Pretend money only." lines={['Nothing is bought and no order is placed.', `Price: ${from}.`]} />
      </p>
    </div>
  );
}

/** `main`: this trial is the last thing said, so its button is the screen's one gradient. */
export function TutorCard({ card, main, onPick }: { card: TutorCardData; main: boolean; onPick: (value: string) => void }) {
  switch (card.kind) {
    case 'explain':
      return <Explained card={card} />;
    case 'quiz':
      return <Quiz card={card} onPick={onPick} />;
    case 'next':
      return <Next card={card} />;
    case 'trial':
      return <Trial card={card} main={main} />;
  }
}
