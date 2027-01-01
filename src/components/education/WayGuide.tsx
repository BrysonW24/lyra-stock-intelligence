import { Check } from 'lucide-react';
import { Action, ICON, ListCard, Notice, PlainRow } from '@/components/ScreenKit';
import { WayPictureCard } from '@/components/education/WayPictureCard';
import { Sentences } from '@/components/Sentences';
import { ETF_LIST_PAGE, type Way, type Words } from '@/lib/ways-to-invest';

const CARD = 'terminal-panel rounded-panel';
const TITLE = 'px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink';

/** One sentence to a line. */
function Lines({ words }: { words: Words }) {
  const [first, ...rest] = [words].flat();
  return <Sentences plain headline={first} lines={rest} />;
}

/**
 * One full guide (learn-ways-to-invest-v4.html): the three facts, what it is, a picture to move, how it is done, what to
 * look for, worked examples, what goes wrong, then the short lesson.
 */
export function WayGuide({ way }: { way: Way }) {
  return (
    <>
      <dl className={`${CARD} grid grid-cols-3`}>
        {way.facts.map(([label, value]) => (
          <div key={label} className="min-w-0 border-l border-line px-[10px] py-[12px] first:border-l-0">
            <dt className="text-small text-ink-3">{label}</dt>
            <dd className="mt-[2px] break-words text-sub font-semibold leading-[1.25] text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <section aria-label="What it is" className={CARD}>
        <h2 className={TITLE}>What it is</h2>
        <p className="px-[16px] pb-[14px] pt-[2px] text-body text-ink-2"><Lines words={way.what} /></p>
      </section>
      <WayPictureCard picture={way.picture} />
      {way.id === 'etfs' ? <Action wide href={ETF_LIST_PAGE}>See funds side by side</Action> : null}
      <section aria-label="How it is done" className={CARD}>
        <h2 className={TITLE}>How it is done</h2>
        <ol className="grid gap-[12px] px-[16px] pb-[14px] pt-[4px]">
          {way.how.map(([step, more], at) => (
            <li key={step} className="flex gap-[12px]">
              <span aria-hidden className="grid h-[28px] w-[28px] shrink-0 place-items-center rounded-full bg-blue-tint text-sub font-bold text-blue-info">{at + 1}</span>
              <span className="min-w-0">
                <span className="block text-body font-semibold text-ink">{step}</span>
                <span className="block text-sub text-ink-2"><Lines words={more} /></span>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <section aria-label="What to look for" className={CARD}>
        <h2 className={TITLE}>What to look for</h2>
        <ul className="px-[16px] pb-[6px]">
          {way.look.map(([name, why]) => (
            <li key={name} className="flex gap-[10px] border-b border-line py-[9px] last:border-b-0">
              <Check aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className="mt-[2px] shrink-0 text-blue-info" />
              <span className="min-w-0">
                <span className="block text-body font-semibold text-ink">{name}</span>
                <span className="block text-sub text-ink-2"><Lines words={why} /></span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Examples" className={CARD}>
        <h2 className={TITLE}>Examples</h2>
        <ul className="px-[16px] pb-[6px]">
          {way.examples.map((example) => (
            <li key={example.name} className="flex items-center justify-between gap-[12px] border-b border-line py-[10px] last:border-b-0">
              <span className="min-w-0">
                <span className="block text-body font-semibold text-ink">{example.name}</span>
                <span className="block text-sub text-ink-2"><Lines words={example.why} /></span>
              </span>
              <b className={`max-w-[40%] shrink-0 text-right text-body font-semibold tabular-nums ${example.good ? 'text-positive' : 'text-negative-soft'}`}>{example.result}</b>
            </li>
          ))}
        </ul>
      </section>
      <Notice kind="caution" headline="What goes wrong" lines={[way.wrong].flat()} />
      {way.also ? (
        <section aria-label={way.also.title} className={CARD}>
          <h2 className={TITLE}>{way.also.title}</h2>
          <p className="px-[16px] pb-[14px] pt-[2px] text-body text-ink-2"><Lines words={way.also.words} /></p>
        </section>
      ) : null}
      <ListCard>
        <PlainRow tall name="Two-minute lesson" second="A picture and one question" href={way.lesson} chevron />
        <PlainRow tall name="All guides" href="/education" chevron />
      </ListCard>
      <p className="px-[6px] text-center text-small leading-[1.6] text-ink-3">
        The examples use made-up prices.
        <br />
        This explains how it works.
        <br />
        It is not advice.
      </p>
    </>
  );
}
