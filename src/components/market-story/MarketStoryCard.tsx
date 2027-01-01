'use client';

import { Action, Notice, Tag, TextAction } from '@/components/ScreenKit';
import { SimpleSection } from '@/components/simple/SimpleSection';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CircleAlert, Newspaper, RotateCw, Sparkles } from 'lucide-react';
import { AgreeCard, FactsCard, MovedCard, NextCard, StoryOutline, YoursCard, sourceNames, sourceWords } from '@/components/market-story/StoryCards';
import { NewsCutPicture, NewsReadCard, isCutDay } from '@/components/market-story/NewsCut';
import { NewsShareCard } from '@/components/market-story/NewsShareCard';
import { DisputedReports } from '@/components/market-story/HeadlineLinks';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';
import { localDayIso } from '@/lib/local-day';
import { composeStory, noteText } from '@/lib/market-story/compose';
import { figuresSession } from '@/lib/market-story/figure-day';
import { sessionLine, type StoryPayload } from '@/lib/market-story/load';
import type { Beat, Fact, Story } from '@/lib/market-story/types';
import { loadLocalHoldings } from '@/lib/local-portfolio';
import { loadLocalWatchlist } from '@/lib/local-watchlist';
import { panelClass } from '@/lib/ui';

/** What a part says when the source behind it has nothing: plain, never a guess. */
const EMPTY_MOVED = 'No market snapshot read yet.';
const EMPTY_WHY = 'No company events read yet.';

const FULL_STORY_READ_TTL_MS = 5 * 60_000;

/** One column on a phone. On a laptop two fixed stacks side by side, as market-story-v3.html draws them. */
const COLUMNS = 'grid grid-cols-[minmax(0,1fr)] items-start gap-[12px] xl:grid-cols-2 xl:gap-x-[16px]';
const STACK = 'grid grid-cols-[minmax(0,1fr)] gap-[12px]';

/** Lines of the story on Home: the first in the story's own order, the rest on /story. */
export const STORY_LINES_ON_HOME = 2;

/** The session the story's figures are from: its date once it has closed, and that it is still open until then. */
function toldDay(snapshot: StoryPayload['snapshot']): string | undefined {
  const session = figuresSession(snapshot);
  return session ? sessionLine(session.closed ? { date: session.date } : session) : undefined;
}

/** The gaps in the news that are told in words, each once: what could not be read. A day cut at its limit is drawn instead. */
const gapWords = (notes: StoryPayload['newsNotes'], timeZone: string): string[] =>
  [...new Set((notes ?? []).filter((note) => !isCutDay(note)).map((note) => noteText(note, timeZone)))];

type Loaded = { state: 'loading' } | { state: 'error' } | { state: 'ready'; payload: StoryPayload; timeZone: string; held: string[]; watched: string[] };
type Explained = { lines: Array<Fact & { authored: boolean }>; timeZone: string };

/**
 * The market story, drawn from stored facts only (row 527): no model, no secret. Each line names its
 * source with a link back to the origin and the time it was read, in the reader's own day and zone.
 * A beat with nothing behind it says so. `full` is the /story page; otherwise the Today card.
 */
export function MarketStoryCard({ full = false }: { full?: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [explained, setExplained] = useState<Explained | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [explainFailed, setExplainFailed] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        // Only the full page draws the pictures, so only it asks for their figures.
        const res = await fetch('/api/market-story', full ? { cache: 'no-store', headers: { 'x-story-pictures': '1' } } : { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const payload = (await res.json()) as StoryPayload;
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Australia/Sydney';
        // Solo keeps the book on the device: it is read here and never sent anywhere.
        const solo = payload.mode === 'solo';
        const held = solo ? loadLocalHoldings().map((h) => h.symbol.toUpperCase()) : payload.held;
        const watched = solo ? loadLocalWatchlist().map((w) => w.symbol.toUpperCase()) : payload.watched;
        if (live) setLoaded({ state: 'ready', payload, timeZone, held, watched });
      } catch {
        if (live) setLoaded({ state: 'error' });
      }
    })();
    return () => {
      live = false;
    };
  }, [attempt, full]);

  // A long-lived /story tab must not keep a once-fresh market read indefinitely.
  // Drop the old view before asking again; a failed refresh leaves the error state.
  useEffect(() => {
    if (!full || loaded.state !== 'ready') return;
    const timer = window.setTimeout(() => {
      setLoaded({ state: 'loading' });
      setAttempt((value) => value + 1);
    }, FULL_STORY_READ_TTL_MS);
    return () => window.clearTimeout(timer);
  }, [full, loaded]);

  const story = useMemo<Story | null>(() => {
    if (loaded.state !== 'ready') return null;
    const { payload, timeZone, held, watched } = loaded;
    return composeStory({ ...payload, solo: payload.mode === 'solo', now: new Date(payload.now), timeZone, held, watched });
  }, [loaded]);

  const explain = async () => {
    if (loaded.state !== 'ready' || explaining) return;
    setExplaining(true);
    setExplainFailed(false);
    try {
      const response = await fetch('/api/ai/market-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asked: true, timeZone: loaded.timeZone }),
      });
      const result = await response.json() as { ok?: boolean; lines?: Array<Fact & { authored: boolean }>; timeZone?: string };
      if (!result.ok || !Array.isArray(result.lines) || !result.timeZone) throw new Error('unavailable');
      setExplained({ lines: result.lines, timeZone: result.timeZone });
    } catch {
      setExplainFailed(true);
    } finally {
      setExplaining(false);
    }
  };

  if (full) {
    const retry = () => {
      setLoaded({ state: 'loading' });
      setAttempt((value) => value + 1);
    };
    const beat = (name: Beat) => story!.beats.find((each) => each.beat === name)!;
    const pictures = loaded.state === 'ready' ? loaded.payload.pictures : undefined;
    return (
      <div className="space-y-3">
        <h2 id="market-story-title" className="sr-only">Today in the market</h2>
        {loaded.state === 'loading' && (
          <div role="status" aria-busy="true" className={COLUMNS}>
            <span className="sr-only">Reading what Lyra has stored</span>
            <StoryOutline />
          </div>
        )}
        {loaded.state === 'error' && (
          <>
            <Notice kind="trouble" icon={CircleAlert} headline="The story could not be read just now" lines={['Nothing is shown rather than a guess.']} />
            <Action quiet wide onClick={retry}>
              <RotateCw aria-hidden size={16} strokeWidth={1.75} />
              Try again
            </Action>
          </>
        )}
        {story && loaded.state === 'ready' && (
          <>
            {explained && (
              <section aria-label="Checked model explanation" className={`${panelClass} px-4 pb-[12px]`}>
                <h2 className="-mx-4 px-[16px] pb-[4px] pt-[12px] text-body font-[650] text-ink">Checked explanation</h2>
                <ul className="pb-[6px]">
                  {explained.lines.map((fact) => (
                    <li key={fact.id} className="py-[6px]">
                      <p className="text-body leading-snug text-ink">{fact.text}</p>
                      {fact.source.url ? (
                        <Link href={fact.source.url} className="inline-flex min-h-[44px] items-center text-xs text-ink-3 underline underline-offset-2">
                          {sourceWords(fact.source, fact, explained.timeZone)}
                        </Link>
                      ) : (
                        <p className="text-xs text-ink-3">{sourceWords(fact.source, fact, explained.timeZone)}</p>
                      )}
                    </li>
                  ))}
                </ul>
                <Tag kind="plain">Your holdings and watchlist were not sent</Tag>
              </section>
            )}
            {explainFailed && <Notice kind="caution" headline="No checked explanation right now" lines={['The sourced story is still here.']} />}
            {!story.enough && <Notice headline="Not enough is stored yet to tell the day" lines={['Here is what there is.']} />}
            <div data-story-columns className={COLUMNS}>
              <div data-stack="left" className={STACK}>
                <MovedCard facts={beat('moved').facts} pictures={pictures} timeZone={story.timeZone} now={new Date(loaded.payload.now)} empty={EMPTY_MOVED} headingDay={figuresSession(loaded.payload.snapshot)?.date ?? null} />
                {/* Under what moved on a phone, and beside it on a laptop (theme-news-share-v3.html): one of the two is shown. */}
                {pictures?.news ? <div className="xl:hidden"><NewsShareCard news={pictures.news} onRetry={retry} /></div> : null}
                <FactsCard title="Why" facts={beat('why').facts} timeZone={story.timeZone} empty={EMPTY_WHY} />
                {/* A read that did not answer keeps its own words: "could not look" is never "there is none". */}
                <AgreeCard beat={beat('agree')} timeZone={story.timeZone} looked={(loaded.payload.crossoverStatus ?? 'available') === 'available'} />
              </div>
              <div data-stack="right" className={STACK}>
                {pictures?.news ? <div className="hidden xl:block"><NewsShareCard news={pictures.news} onRetry={retry} /></div> : null}
                <YoursCard beat={beat('yours')} pictures={pictures} timeZone={story.timeZone} held={loaded.held} hasBook={loaded.held.length + loaded.watched.length > 0} />
                <NextCard beat={beat('next')} timeZone={story.timeZone} today={localDayIso(new Date(loaded.payload.now), story.timeZone)} />
                {/* Your names are told by their score. On Home the line is in the page's foot. */}
                {story.beats.some((each) => each.facts.some((fact) => fact.kind === 'name_read' && typeof fact.values.score === 'number')) && <ScoreLabel />}
                {/* Days cut at the limit are listed by day. Any other gap keeps its own line: not reading and stopping are never mixed. */}
                <NewsReadCard days={(loaded.payload.newsNotes ?? []).filter(isCutDay)} timeZone={story.timeZone} />
                {gapWords(loaded.payload.newsNotes, story.timeZone).map((note) => (
                  <p key={note} className="text-xs text-ink-2">{note}</p>
                ))}
                <DisputedReports reports={story.disputed} zone={story.timeZone} />
                {story.enough && !explained && (
                  // After the facts, so the facts read first. Said before the tap: the reader's book is never sent.
                  <div className="space-y-1">
                    <Action block onClick={explain} disabled={explaining}>
                      <Sparkles aria-hidden size={16} strokeWidth={1.75} />
                      {explaining ? 'Checking the explanation...' : 'Explain these facts'}
                    </Action>
                    <p className="text-center text-xs text-ink-3">Your holdings and watchlist are not sent to the model.</p>
                  </div>
                )}
              </div>
            </div>
            {/* The kit's source line, with the link at the 44px floor every link on this page keeps. */}
            <p className="text-xs leading-relaxed text-ink-3">
              Every line is a stored fact with its source, times in {story.timeZone} · {'Research,\u00a0not\u00a0advice'} ·{' '}
              <Link href="/account/how-it-works" className="inline-flex min-h-[44px] items-center text-blue-info underline underline-offset-2 hover:text-ink">
                How it works
              </Link>
            </p>
          </>
        )}
      </div>
    );
  }

  // Home, as home-widgets-markets.html draws it: the session's date, two sentences and the arrow to the full
  // story. Each line's source and read time, every beat, each day that held more headlines than are read and the explanation are
  // on /story. News that could not be read stays said here: without it two lines would pass as the whole day.
  const retry = () => {
    setLoaded({ state: 'loading' });
    setAttempt((value) => value + 1);
  };
  const lines = story && story.enough ? story.beats.flatMap((beat) => beat.facts).slice(0, STORY_LINES_ON_HOME) : [];
  // Whose figures the lines are, each once, and every source of a line that several reported. The link and the read time of each stay on /story.
  const from = [...new Set(lines.flatMap(sourceNames))];
  const newsNotes = loaded.state === 'ready' ? loaded.payload.newsNotes ?? [] : [];
  // A list that stops at its limit is said once here, however many days it was reached on.
  const cut = lines.length > 0 ? newsNotes.find(isCutDay) : undefined;
  const gaps = loaded.state === 'ready' ? gapWords(newsNotes, loaded.timeZone) : [];
  const sub =
    loaded.state === 'loading'
      ? 'Reading what Lyra has stored'
      : loaded.state === 'error'
        ? 'The story could not be read just now'
        : story && !story.enough
          ? 'No story yet today'
          : loaded.state === 'ready'
            ? toldDay(loaded.payload.snapshot)
            : undefined;
  return (
    <SimpleSection title="Today's market story" icon={Newspaper} group="discover" sub={sub} href="/story" linkLabel="Open the full story">
      {loaded.state === 'error' ? (
        <div role="status">
          <TextAction label="Try again" onClick={retry} />
        </div>
      ) : lines.length > 0 || gaps.length > 0 ? (
        <>
          {lines.map((fact) => (
            <p key={fact.id} data-story-line className="text-body leading-snug text-ink">{fact.text}</p>
          ))}
          {from.length > 0 ? <p data-story-from className="mt-[4px] text-xs text-ink-3">{`${from.length > 1 ? 'Sources' : 'Source'}: ${from.join(', ')}`}</p> : null}
          {gaps.map((note) => (
            <p key={note} className="mt-[4px] text-xs text-ink-2">{note}</p>
          ))}
          {cut ? <NewsCutPicture limit={cut.limit} /> : null}
        </>
      ) : null}
    </SimpleSection>
  );
}
