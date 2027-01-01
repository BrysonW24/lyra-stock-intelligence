'use client';

import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark } from 'lucide-react';
import { hasEarlierList, loadQueue, QUEUE_EVENT, queueState, removeSaved, updateNote, type SavedItem } from '@/lib/research-queue';
import { Action, IconTile, ListCard, Notice, RowActions, SourceLine, TextAction, TickerRow, kitChipClass, kitChipOnClass, type Reason } from '@/components/ScreenKit';
import { ConfirmSheet, compactFieldClass, fieldLabelClass } from '@/components/ScreenKitForms';
import { TryAgain } from '@/components/TryAgain';
import { RowLine, SavedChart, savedLines, useSavedCloses } from '@/components/research/SavedLines';
import { companyLine } from '@/lib/group-names';
import { tradeCurrency } from '@/lib/symbols';
import { priceSinceSaved, sessionDay, splitSinceSaved } from '@/lib/saved-price-since';
import { dayLabel } from '@/lib/local-day';
import { sharedCloseDay, sourceTimeWords } from '@/lib/price-as-of';
import { moveDayWords } from '@/lib/home-words';
import { markSourceWords, scoreDayWords, sessionsBehind } from '@/lib/mark-price';
import type { Split } from '@/lib/holding-splits';
import type { DashboardData } from '@/types/scanner';
import { formatSharePrice, formatSignedPercent, toneClass } from '@/lib/format';
import { endedListing, type EndedListing } from '@/lib/ended-listings';
import { howItWorks } from '@/lib/how-it-works-links';
import { isKnown } from '@/lib/score-words';
import { useWatchlistAdd } from '@/lib/use-watchlist-add';
import { SourceLink } from '@/components/SourceLink';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';
import { notStoredWords } from '@/components/research/SaveButton';

export interface CurrentSnapshot {
  /** null = no score yet. */
  score: number | null;
  /** null = a first scan. */
  scoreDelta: number | null;
  close: number;
  /** The latest session's move in percent. null or absent = not read, which is never shown as 0. */
  dayChangePct?: number | null;
  /** When the close was read. A split is counted only if it took effect by that session. */
  closeAt?: string;
  /** The exchange's session day (YYYY-MM-DD) of that close and whether the session had finished: the day every page names it by. */
  priceDay?: string | null;
  priceFinal?: boolean;
  /** The close the score counts to: while a session is open, the one before it. */
  scoreDay?: string | null;
  companyName: string;
  group?: string;
  status: string;
}

/** A count as the drawing draws it: a pill 44px high that is read and never tapped. The first is the list's own. */
const COUNT = 'inline-flex min-h-11 items-center rounded-full px-[16px] text-sub';
/** A note this short is a tag beside the change; a longer one is a line of words under them. */
const NOTE_TAG_LETTERS = 32;

/**
 * What happened to a saved company whose ticker no longer stands for it: bought, or trading under a new one. Letters the
 * scan reads again, saved after that day, are whatever they stand for now: that name keeps its own figures.
 */
function endedSince(item: SavedItem, scanned: boolean): EndedListing | null {
  const listing = endedListing(item.symbol);
  if (!listing || !scanned) return listing;
  const day = item.savedPriceDay ?? sessionDay(item.savedAt, item.symbol);
  return day === null || day < listing.ended ? listing : null;
}

/**
 * Research queue - the saved-dossier list, as saved-v3.html draws it. Reads saved items from localStorage and
 * merges them with the current signal snapshot passed from the server. A row leads with the price and the day's
 * move beside a 30-day line, and says the price change since the name was saved with its date; the scores when
 * saved and now are on the opened name, under a chart with the saved price dashed across it. Each item is editable
 * (note) and removable. `watchlist` is the names on the account's own list, so a row knows whether it still has one
 * to add. With `unavailable` the page's prices could not be read: the saved names still show, with their dates and
 * no figures.
 */
export function ResearchQueueView({ current, watchlist, mode, unavailable = false, questions }: { current: Record<string, CurrentSnapshot>; watchlist: string[]; mode: DashboardData['mode']; unavailable?: boolean; /** The questions kept under the other half of Saved: how many are open, and how to show them. Left out where there are none. */ questions?: { open: number; onShow: () => void } }) {
  const [items, setItems] = useState<SavedItem[] | null>(null);
  // The list could not be read, so an empty one is not called empty. Names already on screen stay, unless their reader has gone.
  const [unread, setUnread] = useState(false);
  const [earlier, setEarlier] = useState(false);
  // Split history for the saved names, read once the list is known. Until it is, no price change is
  // shown. A name whose history could not be read is absent from the record once the read has ended.
  const [splits, setSplits] = useState<Record<string, Split[]> | null>(null);
  const [splitReadEnded, setSplitReadEnded] = useState(false);

  useEffect(() => {
    const sync = () => {
      const state = queueState();
      setUnread(state !== 'read');
      setEarlier(hasEarlierList());
      setItems((shown) => (state === 'unread' ? shown ?? [] : loadQueue()));
    };
    sync();
    window.addEventListener(QUEUE_EVENT, sync);
    // Another tab changed the list.
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(QUEUE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // A failed scan read cannot say which letters it still reads, so only the day decides then.
  const endedFor = (item: SavedItem) => endedSince(item, unavailable || Boolean(current[item.symbol]));
  // One read for every saved name still under its ticker, after the rows are drawn: their 30-day lines and the opened name's chart.
  const saved = useSavedCloses(items?.filter((item) => !endedFor(item)).map((item) => item.symbol) ?? [], unavailable);

  // With no prices to set a saved one against, no split history is asked for.
  const symbolKey = items && !unavailable ? [...new Set(items.filter((item) => item.savedPrice && !endedFor(item)).map((item) => item.symbol))].sort().join(',') : null;
  useEffect(() => {
    if (symbolKey === null) return;
    if (!symbolKey) {
      setSplits({});
      setSplitReadEnded(true);
      return;
    }
    let live = true;
    setSplitReadEnded(false);
    fetch('/api/holdings/actions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ symbols: symbolKey.split(',') }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { actions?: Record<string, { splits?: Split[] } | null> } | null) => {
        if (!live) return;
        const next: Record<string, Split[]> = {};
        for (const [symbol, actions] of Object.entries(body?.actions ?? {})) if (Array.isArray(actions?.splits)) next[symbol] = actions.splits;
        setSplits(next);
      })
      // The request itself failed: no name's history was read.
      .catch(() => live && setSplits({}))
      .finally(() => live && setSplitReadEnded(true));
    return () => {
      live = false;
    };
  }, [symbolKey]);

  if (items === null) {
    // Grey outlines in the final shape: the two counts, then the card's title and three rows.
    return (
      <div aria-hidden data-saved-outline className="space-y-3">
        <div className="flex gap-[8px]">
          <span className="h-[44px] w-[24%] rounded-control bg-well" />
          <span className="h-[44px] w-[30%] rounded-control bg-well" />
        </div>
        <div className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
          <span className="h-[20px] w-[40%] rounded-control bg-well" />
          <span className="h-[52px] rounded-control bg-well" />
          <span className="h-[52px] rounded-control bg-well" />
          <span className="h-[52px] rounded-control bg-well" />
        </div>
      </div>
    );
  }

  const listNotices = (
    <>
      {unread ? <div className="grid gap-[8px]"><Notice kind="trouble" headline="Your saved names could not be read." lines={['Nothing saved was changed.']} /><TryAgain /></div> : null}
      {earlier ? <Notice headline="Some names saved here earlier are not shown." lines={['Lyra cannot tell who saved them.', 'They are still on this device.']} /> : null}
    </>
  );

  if (items.length === 0) {
    if (unread) return listNotices;
    return (
      <>
        {listNotices}
        <section className="terminal-panel grid justify-items-center rounded-panel p-[24px] text-center">
          <IconTile icon={Bookmark} />
          <p className="mt-[10px] text-body font-semibold text-ink">{questions ? 'No names saved yet.' : 'Nothing saved yet.'}</p>
          {questions?.open ? <p className="mt-1 text-sub text-ink-2">You have {questions.open} saved {questions.open === 1 ? 'question' : 'questions'}.</p> : null}
          <p className="mt-1 text-sub text-ink-3">Save a name to see what changes after.</p>
          {questions?.open ? <Action wide onClick={questions.onShow} className="mt-[16px] max-w-sm">{questions.open === 1 ? 'See your question' : 'See your questions'}</Action> : null}
          <Action wide quiet={Boolean(questions?.open)} href="/radar" className={`${questions?.open ? 'mt-[8px]' : 'mt-[16px]'} max-w-sm`}>Find a name</Action>
        </section>
        <SourceLine words="Tap the bookmark on any name to save it." href={howItWorks('watchlistPortfolio')} />
      </>
    );
  }

  const rows = items.map((item) => {
    // Figures under the letters of a company that has gone are not that company's.
    const ended = endedFor(item);
    const cur = unavailable || ended ? undefined : current[item.symbol];
    // Only a score read on daily prices names its close. One with a day and one without may be on different prices.
    // Every Solo score is daily, so a save from before the day was kept still has its change there.
    const samePrices = mode === 'solo' || Boolean(cur?.scoreDay) === Boolean(item.savedScoreDay);
    const scoreSince = cur && samePrices && isKnown(cur.score) && item.savedScore != null && Number.isFinite(item.savedScore)
      ? cur.score - item.savedScore
      : null;
    return { item, cur, ended, scoreSince };
  });
  // A shared price close only describes rows with a usable current price.
  const closeDay = sharedCloseDay(rows.filter(({ cur }) => cur && Number.isFinite(cur.close) && cur.close > 0).map(({ item, cur }) => ({ stamp: cur?.closeAt, symbol: item.symbol, priceDay: cur?.priceDay, priceFinal: cur?.priceFinal })));
  // With no one close to name, the prices and the scores each say their own days: while a session is open the prices
  // are from it and the scores count to the close before it. A row whose move was not read has no day of its own.
  const pricesFrom = markSourceWords(sessionsBehind(rows.flatMap(({ item, cur }) => (cur && Number.isFinite(cur.close) && cur.close > 0 ? [{ symbol: item.symbol, priceDay: cur.priceDay, priceFinal: cur.priceFinal, lastUpdated: cur.closeAt }] : []))));
  const scored = rows.flatMap(({ item, cur }) => (cur && isKnown(cur.score) ? [{ symbol: item.symbol, score: cur.score, scoredDay: cur.scoreDay }] : []));
  const scoresFrom = scored.length > 0 ? scoreDayWords(scored) ?? 'Scores: Lyra, not every close was recorded' : null;
  const figuresFrom = [closeDay ? `Prices: Yahoo Finance, ${closeDay} close` : pricesFrom, scoresFrom].flatMap((words) => (words ? [`${words}.`] : [])).join(' ');
  // Never advertise a partial count when a saved score or the corresponding scan is missing.
  const higher = rows.every(({ scoreSince }) => scoreSince !== null)
    ? rows.filter(({ scoreSince }) => scoreSince !== null && scoreSince > 0).length
    : null;

  const { lines, range, words: lineWords } = savedLines(saved.closes, items.map((item) => item.symbol));

  return (
    <>
      <ul aria-label="Saved in numbers" data-saved-counts className="flex flex-wrap gap-[8px]">
        <li className={`${COUNT} ${kitChipOnClass}`}>{`${items.length} saved`}</li>
        {higher === null ? null : <li className={`${COUNT} ${kitChipClass}`}>{`${higher} scoring higher`}</li>}
      </ul>
      {listNotices}
      {unavailable ? <Notice kind="caution" headline="Prices could not be read just now." lines={['Your saved names are still here.']} /> : null}
      <ListCard title="Your saved names">
        {/* What the rows' small lines show, said once. It keeps its room before they are read, and goes where they go: under 360px a row drops its line. */}
        {unavailable ? null : (
          <li data-lines-span aria-hidden={lineWords ? undefined : true} className="pb-[4px] text-xs text-ink-3 max-[359px]:hidden">
            {lineWords ? `Lines show ${lineWords}` : '\u00a0'}
          </li>
        )}
        {rows.map(({ item, cur, ended }) => {
          const history = splits?.[item.symbol] ?? null;
          const priceSince = cur && item.savedPrice ? priceSinceSaved(item.symbol, cur.close, item.savedPrice, item.savedAt, history, cur.closeAt) : null;
          const priceNotChecked = Boolean(cur && item.savedPrice) && splitReadEnded && history === null;
          const day = shortDay(item.savedAt);
          const company = cur?.companyName || item.label;
          const head = cur ? rowHead(item.symbol, cur) : null;
          const note = item.note?.trim() ?? '';
          // The change since the save, with its day; then why there is none; then the reader's own note. What happened to the company comes first.
          const tags: Reason[] = [priceSince != null ? `${formatSignedPercent(priceSince)} since saved, ${day}` : `Saved ${day}`];
          if (ended) tags.unshift(ended.short);
          if (priceNotChecked) tags.push({ short: 'Price change not checked', long: 'Price change not checked, because Lyra could not read the share-split history of this name' });
          if (note && note.length <= NOTE_TAG_LETTERS) tags.push(`Note: ${note}`);
          // The saved price is dashed on the chart only where it is in the shares the closes are in: the split history was read, and no split came after the save.
          const lineAt = item.savedPrice && item.savedPrice > 0 && history !== null && !splitSinceSaved(item.symbol, item.savedAt, history) ? item.savedPrice : null;
          return (
            <TickerRow
              key={item.symbol}
              symbol={item.symbol}
              company={companyLine(company === item.symbol ? null : company, cur?.group)}
              // A company that has gone has no setup to open: its ticker's own page says what happened.
              href={ended ? `/tickers/${item.symbol}` : `/tickers/${item.symbol}/more?view=setup`}
              prefetch={false}
              // The row leads with the price and the day's move; the score is in the opened row.
              value={head?.price}
              sub={head?.move.text}
              subTone={head?.move.tone}
              spark={unavailable || ended ? undefined : <RowLine line={lines.get(item.symbol)} range={range} />}
              reasons={tags}
              below={note.length > NOTE_TAG_LETTERS ? <p data-saved-note className="mt-[6px] break-words text-xs text-ink-3">{`Note: ${note}`}</p> : undefined}
              opened={
                <>
                  {unavailable || ended ? null : (
                    <SavedChart symbol={item.symbol} closes={saved.closes} reading={saved.reading} savedAt={lineAt} savedDay={item.savedPriceDay ?? sessionDay(item.savedAt, item.symbol)} />
                  )}
                  <Snapshot label={savedLabel(item)} symbol={item.symbol} score={item.savedScore} price={item.savedPrice} priceDay={item.savedPriceDay} scoreDay={item.savedScoreDay} />
                  {ended ? <EndedWords listing={ended} /> : !unavailable && (
                    cur && (isKnown(cur.score) || hasPrice(cur.close)) ? (
                      <Snapshot label={nowLabel(item.symbol, cur, closeDay)} symbol={item.symbol} score={cur.score ?? undefined} price={cur.close} priceDay={cur.priceDay} scoreDay={cur.scoreDay} change={priceSince} />
                    ) : <p className="text-ink-3">Current figures unavailable</p>
                  )}
                  {priceSince != null && splitSinceSaved(item.symbol, item.savedAt, history, cur?.closeAt) && (
                    <p className="text-xs text-ink-3">A share split since then is counted in the change, not in these two prices.</p>
                  )}
                  <NoteAndActions symbol={item.symbol} note={item.note ?? ''} watching={watchlist.includes(item.symbol.toUpperCase())} mode={mode} canAdd={!unavailable} ended={ended} />
                </>
              }
            />
          );
        })}
      </ListCard>
      {/* An opened row shows the score when saved and now. Said once for the list, never on each row. */}
      {items.some((item) => Number.isFinite(item.savedScore) || Number.isFinite(current[item.symbol]?.score)) && <ScoreLabel />}
      <SourceLine
        words={unavailable || !figuresFrom ? ON_THIS_DEVICE : `${ON_THIS_DEVICE} ${figuresFrom}`}
        href={howItWorks('watchlistPortfolio')}
      />
    </>
  );
}

/** A row's second figure when the day's move was not read: said in words, never as +0.0%. */
export const MOVE_NOT_READ = 'Move not read';

/**
 * What a saved row leads with: the latest price and the day's move, "+1.2% today" while the session is
 * open and "-0.4% on Friday" once it has closed. A price that is not usable (none, zero, not a number)
 * is left out: the row then leads with the move alone, and never with a lone dash or "$0.00".
 */
function rowHead(symbol: string, cur: CurrentSnapshot): { price: string | undefined; move: { text: string; tone: 'up' | 'down' | 'flat' } } {
  const price = Number.isFinite(cur.close) && cur.close > 0 ? formatSharePrice(cur.close, tradeCurrency(symbol)) : undefined;
  const pct = cur.dayChangePct;
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return { price, move: { text: MOVE_NOT_READ, tone: 'flat' } };
  const day = moveDayWords([{ symbol, priceDay: cur.priceDay, priceFinal: cur.priceFinal, lastUpdated: cur.closeAt }]);
  return { price, move: { text: `${formatSignedPercent(pct)} ${day}`, tone: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat' } };
}

const hasPrice = (price: number | undefined): price is number => Number.isFinite(price) && (price ?? 0) > 0;

/** Saved is kept on the device whether or not the reader is signed in. */
const ON_THIS_DEVICE = 'Saved on this device.';

/**
 * "Now". Its close is named under the list when every name shares it, and here when they do not.
 * A price that is not at a recent close is never called Now: a name whose scan has stopped keeps an
 * old price, and it says its own time ("Fri 4 Dec close"), as a session still open does ("15:42 New York").
 */
function nowLabel(symbol: string, cur: CurrentSnapshot, listDay: string | null): string {
  if (!hasPrice(cur.close)) return cur.scoreDay ? 'Recorded score' : 'Score date unavailable';
  const price = { stamp: cur.closeAt, symbol, priceDay: cur.priceDay, priceFinal: cur.priceFinal };
  const day = sharedCloseDay([price]);
  if (!day) return sourceTimeWords(price) ?? 'Price date unavailable';
  return listDay === day ? 'Now' : `Now, ${day}`;
}

/**
 * "When saved", with the day the price was from. The day of the tap is on the row already and can be a day later,
 * so a save from before the price's day was kept gives no day here.
 */
function savedLabel(item: SavedItem): string {
  if (!item.savedPriceDay) return 'When saved';
  const session = item.savedPriceFinal === undefined ? '' : item.savedPriceFinal ? ' close' : ' session';
  return `When saved, ${dayLabel(item.savedPriceDay)}${session}`;
}

/**
 * The reader's note. It is stored when they leave the box, or leave the app with the box still open. What they typed
 * stays in the box when it was not stored.
 */
function NoteField({ symbol, note, box }: { symbol: string; note: string; box: RefObject<HTMLInputElement | null> }) {
  const [failed, setFailed] = useState(false);
  const stored = useRef(note);
  const problem = useId();

  const store = () => {
    const words = box.current?.value;
    // An untouched box never writes: another tab may have changed the note since.
    if (words === undefined || words === stored.current) return setFailed(false);
    const kept = updateNote(symbol, words);
    if (kept) stored.current = words;
    setFailed(!kept);
  };
  const latest = useRef(store);
  useEffect(() => {
    latest.current = store;
  });

  // The note changed somewhere else: a box nobody has typed in shows it.
  useEffect(() => {
    if (box.current && box.current.value === stored.current) box.current.value = note;
    stored.current = note;
  }, [box, note]);

  useEffect(() => {
    const leaving = () => {
      if (document.visibilityState === 'hidden') latest.current();
    };
    document.addEventListener('visibilitychange', leaving);
    return () => document.removeEventListener('visibilitychange', leaving);
  }, []);

  return (
    <>
      <label className="my-1 min-w-0">
        <span className={fieldLabelClass}>Note</span>
        <input
          ref={box}
          defaultValue={note}
          placeholder="Add a note..."
          onBlur={store}
          aria-describedby={failed ? problem : undefined}
          className={compactFieldClass}
        />
      </label>
      {failed ? (
        <div className="flex flex-wrap items-center gap-x-3">
          <p id={problem} role="alert" className="text-sm text-negative">This note was not saved.</p>
          <TextAction label="Try again" ariaLabel={`Try saving the note on ${symbol} again`} onClick={store} />
        </div>
      ) : null}
    </>
  );
}

/** Why a saved company has no figures now, in the words its ticker's own page uses, with the notice they were read in. */
function EndedWords({ listing }: { listing: EndedListing }) {
  return (
    <div className="text-sub text-ink-2">
      <p>{listing.sentence}</p>
      {listing.note ? <p>{listing.note}</p> : null}
      <p>What you saved is kept.</p>
      <SourceLink name={listing.source.name} href={listing.source.url} className="-ml-2 flex" />
    </div>
  );
}

type ActionsProps = { symbol: string; watching: boolean; mode: DashboardData['mode']; canAdd?: boolean; ended?: EndedListing | null };

/** The note and the actions under it. Remove asks first while there are words in the note, stored or only typed. */
function NoteAndActions({ note, ...actions }: ActionsProps & { note: string }) {
  const box = useRef<HTMLInputElement>(null);
  return (
    <>
      <NoteField symbol={actions.symbol} note={note} box={box} />
      <SavedActions {...actions} hasNote={() => Boolean(note.trim() || box.current?.value.trim())} />
    </>
  );
}

/**
 * Open, Add to Watchlist and Remove. A name already on the list links to it instead. Without `canAdd` the reader's
 * list could not be read, so nothing says whether the name is on it: there is no add and no link.
 */
function SavedActions({ symbol, watching: onAccountList, mode, canAdd = true, ended = null, hasNote }: ActionsProps & { hasNote: () => boolean }) {
  const { watching, busy, problem, add, place, said } = useWatchlistAdd(symbol, onAccountList, mode);
  const [stillSaved, setStillSaved] = useState(false);
  const [asking, setAsking] = useState(false);
  const remove = () => setStillSaved(!removeSaved(symbol));
  return (
    // No box of its own: it only marks where the add's button and link are, for focus to follow.
    <div ref={place} className="contents">
      <RowActions>
        {/* An ended ticker opens its own page, and the page of the ticker it became. */}
        {[symbol, ended?.now].map((name) => (name ? <TextAction key={name} label={`Open ${name}`} href={`/tickers/${name}${ended ? '' : '/more?view=setup'}`} /> : null))}
        {/* A company that has gone can still be on the list, and there is nothing to add under its old letters. */}
        {!canAdd ? null : watching ? <TextAction label="On Watchlist" href="/watchlist" /> : ended ? null : <TextAction label="Add to Watchlist" onClick={add} disabled={busy} />}
        <TextAction label="Remove" ariaLabel={`Remove ${symbol}`} danger onClick={() => (hasNote() ? setAsking(true) : remove())} />
      </RowActions>
      {/* On the page itself: an opened row is a layer of its own, and the sheet would sit under the bottom bar. */}
      {asking ? createPortal(
        <ConfirmSheet
          open
          title={`Remove ${symbol} from Saved?`}
          loss={`Your note on ${symbol} is deleted from this device.`}
          lines={['This cannot be undone.']}
          confirmLabel={`Remove ${symbol} and its note`}
          onClose={() => setAsking(false)}
          onConfirm={() => { setAsking(false); remove(); }}
        />,
        document.body,
      ) : null}
      {problem && <p role="alert" className="text-sm text-negative">{problem}</p>}
      {stillSaved ? <p role="alert" className="text-sm text-negative">{notStoredWords(true)}</p> : null}
      {/* For a screen reader: the button has just become a link. Always here, so the words are heard when they arrive. */}
      <p role="status" className="sr-only">{said}</p>
    </div>
  );
}

function shortDay(stamp: string) {
  return Number.isFinite(Date.parse(stamp))
    ? new Date(stamp).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })
    : 'date unavailable';
}

/**
 * One line of the opened name: when, then the score and the price. The label gives the price's day, so the score's is
 * said only where it is another day, or there is no dated price. `change` is the price change since the save, on the
 * line for now.
 */
function Snapshot({ label, symbol, score, price, priceDay, scoreDay, change }: { label: string; symbol: string; score?: number; price?: number; priceDay?: string | null; scoreDay?: string | null; change?: number | null }) {
  const ownDay = scoreDay && !(hasPrice(price) && scoreDay === priceDay) ? ` (${dayLabel(scoreDay)} close)` : '';
  const figures = [
    Number.isFinite(score) ? `score ${score}${ownDay}` : null,
    hasPrice(price) ? formatSharePrice(price, tradeCurrency(symbol)) : null,
  ].filter(Boolean);
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-3">
      <span className="text-ink-3">{label}</span>
      <span className="min-w-0 text-right">
        <b className="break-words tabular-nums">{figures.join(' · ') || 'Unavailable'}</b>
        {change != null ? (
          <>
            {' '}
            <span data-since className={`tabular-nums ${toneClass(change)}`}>{formatSignedPercent(change)}</span>
          </>
        ) : null}
      </span>
    </p>
  );
}
