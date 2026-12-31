'use client';

import { useCallback, useEffect, useState } from 'react';
import { Briefcase, CircleCheck, Star } from 'lucide-react';
import { changeFigures, changeTitle, monthOfChanges, undoneLine, undoParts, type MadeChange } from '@/lib/changes/made';
import { soloMadeChanges, undoSoloChange } from '@/lib/local-changes';
import { openLauncher } from '@/lib/launcher-events';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { Action, EmptyState, HeadlineFigure, IconTile, kitLabelClass, Notice, SourceLine, Tag, TextAction } from '@/components/ScreenKit';
import { DatesLine } from '@/components/ScreenKitCharts';
import { PageHeader, Sheet } from '@/components/ScreenKitForms';
import { undoLines as tradeUndoLines } from '@/components/trades/TradeLogView';

/**
 * An account lists Ask's watchlist and portfolio adds only once migration 118 is applied; until then
 * it lists the Ask trades alone, and "Lyra has changed nothing" would be untrue for a reader who added
 * a name through Ask. So the empty page says only what this list can hold. Solo lists both.
 *
 * A price level set through Ask on a name already watched is not recorded for an account (the watchlist route's
 * `levelOnly`), so an account's list is never every change, and its empty page never says nothing was changed.
 * Ask sets no level on Solo, so there the drawing's own words are true.
 */
const EMPTY = {
  device: { line: 'Lyra has changed nothing', listed: 'Changes you confirm in Ask are listed here.' },
  account: { line: 'No changes listed yet', listed: 'Changes you confirm in Ask are listed here.' },
  trades: { line: 'Lyra has logged no trades for you', listed: 'Trades you confirm in Ask are listed here.' },
} as const;
const LEVELS_NOT_LISTED = 'Price levels set on names you already watch are not listed yet.';

/** `onDevice`: the list is this browser's own, as on Solo, and not an account's. */
type Loaded =
  | { status: 'ready'; signedIn: boolean; changes: MadeChange[]; addsListed: boolean; onDevice: boolean }
  | { status: 'unavailable' }
  | null;

async function read(accounts: boolean): Promise<Loaded> {
  if (!accounts) return { status: 'ready', signedIn: true, changes: soloMadeChanges(), addsListed: true, onDevice: true };
  try {
    const response = await fetch('/api/account/changes', { cache: 'no-store' });
    const body = (await response.json()) as { ok?: boolean; demo?: boolean; changes?: MadeChange[]; addsListed?: boolean };
    if (response.status === 401) return { status: 'ready', signedIn: false, changes: [], addsListed: false, onDevice: false };
    if (body.demo) return { status: 'ready', signedIn: true, changes: soloMadeChanges(), addsListed: true, onDevice: true };
    if (!response.ok || !body.ok || !body.changes) return { status: 'unavailable' };
    return { status: 'ready', signedIn: true, changes: body.changes, addsListed: body.addsListed === true, onDevice: false };
  } catch {
    return { status: 'unavailable' };
  }
}

type Undone = { ok: boolean; error?: string; note?: string; /** The answer was lost, so it may have been undone. */ unsure?: boolean };

/** Undo through the same endpoints Ask's own Undo uses. Says what undo left alone, why it refused, or that no answer came. */
async function undoOnAccount(change: MadeChange): Promise<Undone> {
  const endpoint = change.kind === 'add_watchlist' ? '/api/watchlist' : change.kind === 'add_portfolio' ? '/api/portfolio' : '/api/trades';
  const body = change.kind === 'log_trade' ? { id: change.id } : { id: change.target, source: 'chat' };
  try {
    const response = await fetch(endpoint, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = (await response.json()) as { ok?: boolean; error?: string; unsure?: boolean; data?: { note?: unknown } };
    if (data.unsure || response.status >= 500) return { ok: false, unsure: true };
    if (!response.ok || !data.ok) return { ok: false, error: data.error || 'That change could not be undone, try again.' };
    return { ok: true, note: typeof data.data?.note === 'string' ? data.data.note : undefined };
  } catch {
    return { ok: false, unsure: true };
  }
}

/** What an undo came to. `unsure` is the change whose answer was lost. */
type Result = { done: boolean; lines: string[] } | { unsure: MadeChange };

/** What to say of an undo. One with no answer goes by its row as the list was last read, and never by a guess. */
function wordsFor(result: Result | null, loaded: Loaded): { done: boolean; lines: string[] } | null {
  if (!result || !('unsure' in result)) return result;
  const { kind, id } = result.unsure;
  const row = loaded?.status === 'ready' ? loaded.changes.find((change) => change.kind === kind && change.id === id) : undefined;
  if (row?.state === 'undone') return { done: true, lines: [undoneLine(row)] };
  // The row's own notice says why, and is read aloud too, so it is not said a second time.
  if (row?.state === 'gone') return null;
  return {
    done: false,
    lines: ['Lyra could not confirm this was undone.', ...(row ? ['The list was read again and it is not undone.', 'You can try again.'] : ['Check the list before you try again.'])],
  };
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

function dayLabel(at: string): string {
  const when = new Date(at);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(when, now)) return 'Today';
  if (sameDay(when, yesterday)) return 'Yesterday';
  return when.toLocaleDateString('en-AU', {
    weekday: 'short', day: 'numeric', month: 'short',
    ...(when.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

const timeOf = (at: string) => new Date(at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '');

/** What goes back, in the sheet: an add's own line, or the trade log's words for a trade. */
function sheetLines(change: MadeChange): string[] {
  const parts = undoParts(change);
  if (parts) return parts;
  return tradeUndoLines({ id: change.id, symbol: change.symbol, side: change.sold ? 'sell' : 'buy', quantity_delta: (change.sold ? -1 : 1) * (change.shares ?? 0) });
}

function groupByDay(changes: MadeChange[]): Array<[string, MadeChange[]]> {
  const groups = new Map<string, MadeChange[]>();
  for (const change of changes) {
    const label = dayLabel(change.at);
    groups.set(label, [...(groups.get(label) ?? []), change]);
  }
  return [...groups];
}

/** Where the change landed: the watchlist's star, or the case a holding and a trade share. A tile's colour is its group. */
const TILE = {
  add_watchlist: { icon: Star, group: 'discover' },
  add_portfolio: { icon: Briefcase, group: 'practice' },
  log_trade: { icon: Briefcase, group: 'practice' },
} as const;

/** The company alone: its group is on the stock page ("Adobe · Software" is listed as "Adobe"). */
const companyOf = (line: string | null | undefined) => line?.split(' · ')[0] || undefined;

/** What changed, every word of it, over the company and the time or the figures typed. */
function ChangeWords({ change, company }: { change: MadeChange; company?: string }) {
  return (
    <>
      <IconTile icon={TILE[change.kind].icon} group={TILE[change.kind].group} row />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-body font-semibold leading-[1.3] text-ink">{changeTitle(change)}</span>
        <span className="mt-0.5 block break-words text-xs text-ink-3">{[company, changeFigures(change) ?? timeOf(change.at)].filter(Boolean).join(' · ')}</span>
      </span>
    </>
  );
}

function ChangeRow({ change, company, onUndo, busy }: { change: MadeChange; company?: string; onUndo: () => void; busy: boolean }) {
  return (
    <li data-change={change.id} className="border-b border-line py-2 last:border-b-0">
      <div className="flex min-h-[36px] items-center gap-3">
        <ChangeWords change={change} company={company} />
        {change.state === 'done' && <TextAction label="Undo" ariaLabel={`Undo: ${changeTitle(change)}`} onClick={onUndo} disabled={busy} />}
        {change.state === 'undone' && <span className="shrink-0"><Tag kind="plain">Undone</Tag></span>}
      </div>
      {change.state === 'gone' && change.why ? (
        <div className="pb-1 pt-2">
          <Notice kind="caution" headline="This one cannot be undone now" lines={[change.why]} />
        </div>
      ) : null}
    </li>
  );
}

const GREY = 'rounded-cell bg-well';

/** While the list is read: grey shapes where the count and the rows will be, never a count that may be wrong. */
function ChangesLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the changes Lyra made" className="grid gap-3">
      <section className="terminal-panel grid gap-3 rounded-panel p-4">
        <div className={`h-[12px] w-1/2 ${GREY}`} />
        <div className={`h-[34px] w-1/5 ${GREY}`} />
        <div className={`h-[20px] w-full ${GREY}`} />
      </section>
      <section className="terminal-panel rounded-panel px-4">
        <ul>
          {[0, 1, 2].map((row) => (
            <li key={row} className="flex min-h-[52px] items-center gap-3 border-b border-line py-2 last:border-b-0">
              <div className={`h-[36px] w-[36px] shrink-0 ${GREY}`} />
              <span className="min-w-0 flex-1">
                <span className={`block h-[12px] w-3/5 ${GREY}`} />
                <span className={`mt-[6px] block h-[12px] w-2/5 ${GREY}`} />
              </span>
              <div className={`h-[20px] w-[64px] shrink-0 ${GREY}`} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * Changes Lyra made, as ai-changes-v3.html draws it: this month's count over a line with a dot on each
 * day something changed, then everything a reader confirmed on an Ask card, newest first, with Undo on
 * each one that can still be undone. Solo reads this browser; an account reads /api/account/changes.
 */
export function ChangesView({ names = {} }: { names?: Record<string, string> }) {
  const accounts = isSupabaseConfigured();
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [asking, setAsking] = useState<MadeChange | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const load = useCallback(async () => setLoaded(await read(accounts)), [accounts]);

  useEffect(() => {
    void load();
  }, [load]);

  const undo = async () => {
    if (!asking || busy) return;
    setBusy(true);
    const change = asking;
    const outcome: Undone = accounts ? await undoOnAccount(change) : undoSoloChange(change);
    // With no answer, the list says what happened, so it is read before a word is said.
    if (outcome.unsure) await load();
    setBusy(false);
    setAsking(null);
    if (outcome.unsure) {
      setResult({ unsure: change });
      return;
    }
    setResult(outcome.ok
      ? { done: true, lines: [undoneLine(change), ...(outcome.note ? [outcome.note] : [])] }
      : { done: false, lines: [outcome.error ?? 'That change could not be undone, try again.'] });
    await load();
  };

  const changes = loaded?.status === 'ready' ? loaded.changes : [];
  const month = monthOfChanges(changes);
  const onDevice = loaded?.status === 'ready' && loaded.onDevice;
  const empty = EMPTY[onDevice ? 'device' : loaded?.status === 'ready' && loaded.addsListed ? 'account' : 'trades'];
  // What an account's list leaves out, on a line of its own over the source line.
  const leftOut = onDevice ? null : <p data-left-out className="text-xs leading-relaxed text-ink-3">{LEVELS_NOT_LISTED}</p>;
  const companyFor = (change: MadeChange) => companyOf(change.company ?? names[change.symbol]);
  // An undo that went through is shown by the row's own mark. Words are for a refusal, or for what undo left alone.
  const outcome = wordsFor(result, loaded);
  const said = outcome && (!outcome.done || outcome.lines.length > 1) ? outcome : null;

  return (
    <div className="mx-auto max-w-xl space-y-3 xl:max-w-[1160px]">
      <PageHeader backHref="/account" title="Changes Lyra made" />

      {loaded === null && <ChangesLoading />}

      {loaded?.status === 'unavailable' && (
        <div className="space-y-2">
          <Notice kind="trouble" headline="The list could not be read" />
          <Action quiet wide onClick={() => void load()}>
            Try again
          </Action>
        </div>
      )}

      {said && <Notice kind={said.done ? 'info' : result && 'unsure' in result ? 'caution' : 'trouble'} headline={said.lines[0]!} lines={said.lines.slice(1)} />}
      {/* Said aloud, since the mark on the row is silent. */}
      <p role="status" className="sr-only">{outcome?.done && !said ? outcome.lines[0] : ''}</p>

      {loaded?.status === 'ready' && !loaded.signedIn && (
        <div className="space-y-2">
          <Notice headline="Sign in to see the changes Lyra made." />
          <Action quiet wide href="/auth/login">
            Sign in
          </Action>
        </div>
      )}

      {loaded?.status === 'ready' && loaded.signedIn && changes.length === 0 && (
        <>
          <section className="terminal-panel rounded-panel">
            <EmptyState
              icon={CircleCheck}
              group="discover"
              line={empty.line}
              second="It only acts when you confirm."
              action={<Action onClick={() => openLauncher('chat')}>Ask Lyra</Action>}
            />
          </section>
          <div className="px-1">
            {leftOut}
            <SourceLine words={empty.listed} />
          </div>
        </>
      )}

      {changes.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[2fr_3fr] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-4">
          {month.count > 0 && (
            <section aria-label="This month" className="terminal-panel rounded-panel px-4 pt-4 xl:col-start-1 xl:row-start-1">
              <HeadlineFigure label="This month" value={`${month.count} ${month.count === 1 ? 'change' : 'changes'}`} change="All confirmed by you first" />
              {/* The line brings its own 8px sides and the room for the day names under it. */}
              <DatesLine dots={month.dots.map((dot) => ({ ...dot, slot: 'own' as const }))} ticks={month.ticks} label={month.label} />
            </section>
          )}
          <section aria-label="Every change" className="terminal-panel rounded-panel px-4 xl:col-start-2 xl:row-span-2 xl:row-start-1">
            {groupByDay(changes).map(([day, rows]) => (
              <section aria-label={day} key={day}>
                <h2 className={`pb-[4px] pt-[12px] ${kitLabelClass}`}>{day}</h2>
                <ul>
                  {rows.map((change) => (
                    <ChangeRow
                      key={`${change.kind}:${change.id}`}
                      change={change}
                      company={companyFor(change)}
                      busy={busy}
                      onUndo={() => {
                        setResult(null);
                        setAsking(change);
                      }}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </section>
          <div className={`px-1 xl:col-start-1 ${month.count > 0 ? 'xl:row-start-2' : 'xl:row-start-1'}`}>
            {leftOut}
            <SourceLine words="Every change was confirmed by you first." />
          </div>
        </div>
      )}

      <Sheet open={asking !== null} title="Undo this?" onClose={() => (busy ? undefined : setAsking(null))}>
        {asking && (
          <>
            <div className="flex items-center gap-3 py-2">
              <ChangeWords change={asking} company={companyFor(asking)} />
            </div>
            <div className="mt-1 text-xs leading-[1.6] text-ink-3">
              {sheetLines(asking).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </>
        )}
        <div className="mt-4 grid grid-cols-2 items-start gap-2">
          <Action quiet wide onClick={() => setAsking(null)} disabled={busy}>
            Keep it
          </Action>
          <Action wide onClick={() => void undo()} disabled={busy}>
            Undo
          </Action>
        </div>
      </Sheet>
    </div>
  );
}
