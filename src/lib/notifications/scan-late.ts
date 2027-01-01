/**
 * Is the newest finished scan older than it should be? If so, the owner is told once, and once more when
 * scans are back.
 *
 * It is asked twice an hour while the US market is open (api/notifications/scan-watch), and at each start of the
 * briefings job (api/notifications/briefings), beside the briefing and never in its way: every step has a short limit, every failure is swallowed, and the briefing's answer does not
 * depend on it. Only the owner's ops chat is written to (owner-alert.ts). Without that chat set, nothing is
 * read, marked or sent.
 *
 * Late: a US trading day in New York, and no scan has finished for LATE_AFTER_MS. The scan runs round the
 * clock, so the hour does not change the limit. A weekend or a US market holiday never rings; a scan still
 * missing on the next trading day does. A run of any result counts, one the market-hours guard skipped
 * included: this asks whether scans are being started and finished, and a failed scan pages on its own.
 *
 * Late too, for the check that runs with the US market: an hourly bar has closed, and BAR_GRACE_MS later no scan has
 * finished since. A scan that stops just before a bar is due is then noted 35 minutes after it, not three hours.
 * Once such a note has gone, the daytime check goes by the bar as well: a scan two hours old is not "back". It makes a
 * sound only after SOUND_GRACE_MS, so one start GitHub skipped does not ring at 8am.
 *
 * Once per outage with a sound, and at most once before that without one. The night check is silent, so what it says is
 * kept in a row of its own: a scan still missing at the next daytime check is told again, with a sound.
 *
 * Three rows in `read_claims` (migration 127). The told row says whether the owner has been told with a sound,
 * and the noted row whether the silent note went, 'held' for yes. Each is written only after Telegram has accepted the message, so it is never ahead of
 * what was sent. The sending row stops two starts that overlap from both sending. It holds for SENDING_MS and
 * then lapses on its own, so a start that stopped half way, or a write that landed late, holds up no later
 * start: they are ten minutes apart. When it is not known whether a message or its record went through, the
 * next start sends again: a message too many, never an outage nobody heard about.
 */
import { createHash } from 'node:crypto';
import { sydneyTime } from '@/lib/ai/pool-tally';
import { isTradingDayOn, nyParts } from '@/lib/market-calendar';
import { expectedScanBar } from '@/lib/scan-health';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { within, type Answer } from '@/lib/updates/saved-read-shape';
import { ownerAlertReady, sendOwnerAlert } from './owner-alert';

/**
 * Two starts an hour are scheduled. Over the 36 days to 26 December 2026 (1,756 gaps, weekends included) the
 * longest time between two finished scans was 1.3 hours, so three hours is a stop and not a slow hour.
 */
export const LATE_AFTER_MS = 3 * 3_600_000;
/**
 * How long after a bar is due a scan has to finish. For the 196 bars due from 20 November to 31 December 2026 the longest
 * wait was 29 minutes, so none of them would have rung. Bars are due on the half hour and the check runs at :05 and :35
 * (vercel.json), so it speaks 35 minutes on. One start GitHub skips is noted too, then called back at the next check.
 */
export const BAR_GRACE_MS = 30 * 60_000;
/** The same for a message with a sound: longer than the 1.3 hours above, so one skipped start is never a sound. */
export const SOUND_GRACE_MS = 80 * 60_000;
const HOUR_MS = 3_600_000;
/** How long the database gets for each step. */
const STEP_LIMIT_MS = 1_500;

const TABLE = 'read_claims';
/** Three rows for good: a hash of each name, with no reader in it. */
export const rowOf = (name: string): string => createHash('sha256').update(name).digest('hex');
export const TOLD_ROW = rowOf('scan-late:owner-told');
/** The silent note at night. It never stands in for the told row. */
export const NOTED_ROW = rowOf('scan-late:owner-noted');
export const SENDING_ROW = rowOf('scan-late:sending');
/** Longer than one whole check can take (under 15 seconds), and shorter than the ten minutes between starts. */
export const SENDING_MS = 2 * 60_000;

export type ScanCheck = 'off' | 'unknown' | 'current' | 'closed_day' | 'already_told' | 'told_late' | 'told_back' | 'not_sent';

export const step = async (work: PromiseLike<unknown>): Promise<Answer> => (await within(STEP_LIMIT_MS, work)) as Answer;

/** When the newest finished run ended, or null when there is none. Throws when the database cannot say. */
async function newestFinish(client: SupabaseLike): Promise<number | null> {
  const { data, error } = await step(
    client
      .from('stock_scanner_runs')
      .select('finished_at')
      .eq('job_name', 'hourly_stock_scanner')
      .not('finished_at', 'is', null)
      .order('started_at', { ascending: false })
      .limit(1),
  );
  if (error || !Array.isArray(data)) throw new Error('unreadable');
  const at = Date.parse(String((data[0] as { finished_at?: string } | undefined)?.finished_at));
  return Number.isFinite(at) ? at : null;
}

/** Has a bar been due for longer than `grace` with no scan finished since? A bar is due an hour after it opens. */
function barWentUnread(finished: number, nowMs: number, grace: number): boolean {
  const bar = expectedScanBar(nowMs - grace);
  return bar !== null && bar + HOUR_MS > finished;
}

/** Whether that message has gone for an outage that has not been called over. Throws when the database cannot say. */
async function isHeld(client: SupabaseLike, row: string): Promise<boolean> {
  const { data, error } = await step(client.from(TABLE).select('state').eq('claim_hash', row).limit(1));
  if (error || !Array.isArray(data)) throw new Error('unreadable');
  return (data[0] as { state?: string } | undefined)?.state === 'held';
}

/** True for the one start that may send now. `row` is the message's own hold, so one kind never holds up another. */
export async function takeSending(client: SupabaseLike, nowMs: number, row: string = SENDING_ROW): Promise<boolean> {
  const claimed_at = new Date(nowMs).toISOString();
  const made = await step(client.from(TABLE).insert({ claim_hash: row, state: 'held', claimed_at }));
  if (!made.error) return true;
  if (made.error.code !== '23505') return false;
  const lapsed = new Date(nowMs - SENDING_MS).toISOString();
  const taken = await step(client.from(TABLE).update({ claimed_at }).eq('claim_hash', row).lt('claimed_at', lapsed).select('claim_hash'));
  return !taken.error && Array.isArray(taken.data) && taken.data.length > 0;
}

/** Sends, and only then records what the owner now knows. */
async function tell(client: SupabaseLike, nowMs: number, rows: string[], state: 'held' | 'released', text: string, silent: boolean): Promise<boolean> {
  if (!(await takeSending(client, nowMs)) || !(await sendOwnerAlert(text, silent))) return false;
  try {
    const claimed_at = new Date(nowMs).toISOString();
    for (const claim_hash of rows) await step(client.from(TABLE).upsert({ claim_hash, state, claimed_at }, { onConflict: 'claim_hash' }));
  } catch {
    // The message went. Without its record the next start sends it again.
  }
  return true;
}

/** What a check went by: when the newest scan finished, and an hour after the start of the newest bar it should have read by now. Null when there is none. */
export interface ScanSeen {
  finished: string | null;
  barDue: string | null;
}

/** Never throws. The job's reply does not carry the answer: `saw` and the answer are for the host's own log, and for tests. */
export async function checkScanIsCurrent(client: SupabaseLike, nowMs: number, { silent = false, saw }: { silent?: boolean; saw?: (seen: ScanSeen) => void } = {}): Promise<ScanCheck> {
  try {
    if (!ownerAlertReady()) return 'off';
    const [finished, told, noted] = await Promise.all([newestFinish(client), isHeld(client, TOLD_ROW), isHeld(client, NOTED_ROW)]);
    const bar = expectedScanBar(nowMs - BAR_GRACE_MS);
    saw?.({ finished: finished === null ? null : new Date(finished).toISOString(), barDue: bar === null ? null : new Date(bar + HOUR_MS).toISOString() });
    if (finished === null) return 'unknown';

    const stopped = nowMs - finished > LATE_AFTER_MS;
    const late = stopped || ((silent || noted) && barWentUnread(finished, nowMs, BAR_GRACE_MS));
    if (!late) {
      const said = [...(told ? [TOLD_ROW] : []), ...(noted ? [NOTED_ROW] : [])];
      if (!said.length) return 'current';
      const text = ['Lyra: scans are back.', `The newest one finished at ${sydneyTime(finished)}.`].join('\n');
      // An outage that never made a sound ends without one.
      return (await tell(client, nowMs, said, 'released', text, silent || !told)) ? 'told_back' : 'not_sent';
    }

    if (told || (silent && noted)) return 'already_told';
    // Noted, still unread, and too soon for a sound.
    if (!silent && !stopped && !barWentUnread(finished, nowMs, SOUND_GRACE_MS)) return 'already_told';
    if (!isTradingDayOn(nyParts(new Date(nowMs)).date, 'US')) return 'closed_day';
    const text = [
      `Lyra: no scan has finished since ${sydneyTime(finished)}.`,
      'One is expected every hour, so prices and scores in the app may be old.',
      'The scheduled jobs on GitHub are the place to look.',
      silent ? 'If scans are still missing at the next daytime check, this comes again with a sound.' : 'One more message comes when scans are back.',
    ].join('\n');
    return (await tell(client, nowMs, [silent ? NOTED_ROW : TOLD_ROW], 'held', text, silent)) ? 'told_late' : 'not_sent';
  } catch {
    return 'unknown';
  }
}
