/**
 * Sending a scheduled read to the circle. Called by POST /api/circle/broadcast, which a GitHub
 * schedule triggers with a signed request (.github/workflows/circle-reads.yml).
 *
 * When: the schedule fires for both halves of Sydney's daylight saving, and a firing that comes
 * before the read's Sydney time (about 8:45am, about 7:15pm) does nothing - so members get it at the
 * same local time all year. The next firing, half an hour later, is the retry.
 *
 * Once per member: the read is composed first (board, headlines, the shared note, everyone's prices),
 * and only then is each member's copy claimed - right before it is sent to them. A temporary refusal
 * gives the claim back. A timeout keeps it because Telegram may have accepted the message.
 * A member who blocked the bot is paused. Once the read is marked done, later firings stop early.
 * A rehearsal goes only to the owners, is marked as one, and claims nothing;
 * `force` rebuilds the copy inside the same window and uses the same claims.
 *
 * Holdings are priced once for everyone (the union of every member's tickers) - each member's
 * "Your names" line is then cut from that one set of prices.
 *
 * The short reads (short-reads.ts, off unless SHORT_READS_ENABLED=1): when `io.short` is handed in,
 * each member's message is the short composer's, with their own names in it, and everything else
 * above stays as it is. A member whose short read cannot be made gets the older read. The chat that
 * already has today's Sydney read for the slot is left out, so nobody gets a morning twice.
 *
 * The claim on each copy is also a database row when `io.claims` is handed in (read-claims.ts), so a
 * cache that loses its claim keys between two firings cannot send a second copy.
 *
 * A linked account's stop (account-hold.ts): when `io.held` is handed in, a chat whose linked account
 * stopped, or is in its quiet hours, gets no copy. It is asked before the copy is claimed and again
 * right before the send, since writing a copy takes seconds. A rebuild and a rehearsal ask too.
 * A copy held with no answer at all is counted as `unanswered`, and the schedule's run fails on it.
 */
import { canRetryScheduledRead, telegramBlocked } from '@/lib/notifications/delivery-kind';
import type { AccountHold } from './account-hold';
import type { SydneySlot } from './send-edition';
import type { ReadClaims } from './read-claims';
import type { DestinationSlots } from './destination-slot';
import { planCues, type CueEvent } from './cues';
import { checkInDue, checkInOn } from '@/lib/preferences/check-in';
import { CHECK_IN_TEXT, checkInKeyboard } from './ui';
import type { DeliveryRecord } from '@/lib/notifications/types';
import type { SendTelegramOptions } from '@/lib/notifications/telegram';
import type { InstrumentMove, WorldSnapshot } from '@/lib/world/compute';
import type { Headline, IpoListing } from '@/lib/world/news';
import { readIdFor } from './commands';
import { composeRead, personalise, namesBlocks, pennyHtml, poolNoteWriter, hasOwnNote, noteInputs, ownNoteWriter, writeOwnNote, sydneyDate, type ComposedRead, type NoteWriter, type ScannedPrice } from './reads';
import { noticedNames } from './learning';
import { budgetedWriter } from './personal-budget';
import { EVERYONE, fromRecord, NEW_LOOK, nextRecord, sydneyDay, withFullRead, type ShortReadsIo } from './short-reads';
import type { CircleMember, CircleStore, ReadKind } from './store';
import { rateKeyboard } from './ui';

/** Where a read had got to, in fixed words, so a stopped read can say which step it stopped at. Never who or what. */
export type ReadStep =
  | 'start'
  | 'check_if_sent'
  | 'list_members'
  | 'list_owners'
  | 'read_markets'
  | 'write_read'
  | 'keep_read'
  | 'prepare_copies'
  | 'claim_copy'
  | 'send_copy'
  | 'record_copy'
  | 'mark_read_sent'
  | 'accounts'
  | 'goal';

export interface BroadcastIo {
  /** Told each step as it begins. */
  step?: (step: ReadStep) => void;
  /** Dated, sourced events for "take a look" cues, and their count. Absent = no cues. */
  cues?: { events: () => Promise<CueEvent[]>; count?: (metric: 'accepted' | 'failed') => Promise<unknown> | unknown };
  store: CircleStore;
  send: (chatId: string, text: string, key: string, options?: SendTelegramOptions) => Promise<DeliveryRecord>;
  snapshot: () => Promise<WorldSnapshot>;
  headlines: () => Promise<Headline[]>;
  ipos: () => Promise<IpoListing[]>;
  holdings: (symbols: string[]) => Promise<Array<InstrumentMove | null>>;
  /** The scanner's latest prices, for members who ticked penny stocks; null when they cannot be read. */
  scannedPrices?: () => Promise<ScannedPrice[] | null>;
  writer?: NoteWriter;
  /** Writes one member's own note; defaults to `writer`, then the free pool with a short deadline. */
  ownNoteWriter?: NoteWriter;
  /** Wall clock, so a test can run out of time on purpose. */
  clock?: () => number;
  /** The circle's off switch (an invite code is set) - see circleIsOn in handle.ts. */
  circleOn: boolean;
  /** A group chat that gets the read too (no one's names in it, no buttons), when set. */
  groupChatId: string | null;
  updatesUrl: string | null;
  /** Count one send in the messaging ledger - counts only, never who. */
  count?: (kind: ReadKind, metric: 'accepted' | 'failed' | 'switched_off') => Promise<unknown>;
  /** The short reads, when they are switched on. Absent = today's read for everyone. */
  short?: ShortReadsIo;
  /** Independent of the copy format. Absent only where there are no accounts. */
  sydneySlot?: (chatId: string, slot: ReadKind, date: string) => Promise<SydneySlot>;
  /** Where each copy's claim is kept. Absent = the cache alone (`store`). See read-claims.ts. */
  claims?: ReadClaims;
  destinationSlots?: DestinationSlots;
  /** Whether the account linked to a chat holds the read back right now. Absent = no accounts to ask. */
  held?: (chatId: string, nowMs: number) => Promise<AccountHold | null>;
}

export interface BroadcastResult {
  readId: string;
  /** `not_sent`: copies were due and none went, because no slot could be reserved. */
  /** `too_late`: the firing came hours after the read's time, so it was not sent. */
  status: 'sent' | 'not_sent' | 'too_late' | 'already_sent' | 'no_members' | 'board_unreadable' | 'circle_off' | 'too_early';
  rehearsal: boolean;
  recipients: number;
  delivered: number;
  failed: number;
  /** Members whose chat refused the read (they blocked the bot): now paused, not counted as failures. */
  blocked: number;
  /** Members who already had this read from an earlier firing. */
  skipped: number;
  /** Copies held back because the chat's linked account stopped, is in quiet hours, or could not be read. */
  held: number;
  /** Of those, the copies held with no answer at all (no database, nothing remembered): worth a red run. */
  unanswered: number;
  /** Same-slot delivery is unresolved. Never treat these copies as confirmed or send follow-ups. */
  sydneyUncertain?: number;
  sydneyUnreadable?: number;
  /** Copies skipped, not sent, because the slot reservation did not answer. Tried again by the next firing. */
  unreserved?: number;
  /** Whether the shared note was written (false = figures only). */
  note: boolean;
  /** How many copies carried a note written for that member. */
  ownNotes: number;
  /** How many copies were the short read (0 while it is switched off). */
  short: number;
  missing: number;
  /** Minutes past the read's Sydney send time: a failure on the retry firing (30+) is worth a page. */
  lateBy: number;
}

const ONCE_TTL = 3 * 86_400;
/** The route has 60 seconds; after this long, the members still to send get the shared note. */
const PERSONAL_NOTES_WITHIN_MS = 30_000;
/** A read with fewer instruments than this is not worth sending - the board was not answering. */
const MIN_BOARD = 15;
/** The read's Sydney time, in minutes after midnight: the schedule's earlier firing in each season comes before it. */
const SEND_AT: Record<ReadKind, number> = { morning: 8 * 60 + 40, evening: 19 * 60 + 10 };
const DAY_MS = 86_400_000;

function wants(member: CircleMember, kind: ReadKind): boolean {
  return !member.paused && member.reads[kind];
}

/** Minutes after midnight in Sydney. */
export function sydneyMinutes(nowMs: number): number {
  const parts = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

function delivered(result: DeliveryRecord): boolean {
  // `suppressed` is this instance's own record that the same copy already went out.
  return result.status === 'sent' || result.status === 'suppressed';
}

/** A read this many minutes past its time is old news: three hours, as for the account reads. */
const LATEST_BY = 180;

/** An evening firing that starts after midnight belongs to the day before. The morning read has no such case. */
const afterMidnight = (kind: ReadKind, nowMs: number) => kind === 'evening' && sydneyMinutes(nowMs) < SEND_AT.evening - 12 * 60;

export async function sendCircleRead(kind: ReadKind, nowMs: number, io: BroadcastIo, options: { rehearsal?: boolean; force?: boolean } = {}): Promise<BroadcastResult> {
  const rehearsal = options.rehearsal === true;
  const force = options.force === true;
  const scheduled = !rehearsal;
  const clock = io.clock ?? Date.now;
  const startedAt = clock();
  const freshNow = () => nowMs + Math.max(0, clock() - startedAt);
  const slotDay = sydneyDay(nowMs);
  const windowOpen = () => {
    const at = freshNow();
    const minutes = sydneyMinutes(at);
    return sydneyDay(at) === slotDay && minutes >= SEND_AT[kind] &&
      minutes <= SEND_AT[kind] + LATEST_BY && minutes < 22 * 60;
  };
  // Twelve hours back is the evening before, whether or not the clocks changed overnight.
  const overnight = scheduled && afterMidnight(kind, nowMs);
  const readId = readIdFor(kind, sydneyDate(overnight ? nowMs - DAY_MS / 2 : nowMs));
  const lateBy = sydneyMinutes(nowMs) - SEND_AT[kind] + (overnight ? 24 * 60 : 0);
  const empty = { readId, rehearsal, recipients: 0, delivered: 0, failed: 0, blocked: 0, skipped: 0, held: 0, unanswered: 0, note: false, ownNotes: 0, short: 0, missing: 0, lateBy };

  if (!io.circleOn) return { ...empty, status: 'circle_off' };
  if (scheduled && lateBy < 0) return { ...empty, status: 'too_early' };
  io.step?.('check_if_sent');
  if (scheduled && (await io.store.isClaimed(`read-done:${readId}`))) return { ...empty, status: 'already_sent' };

  io.step?.('list_members');
  const everyone = await io.store.members();
  io.step?.('list_owners');
  const owners = new Set(await io.store.ownerIds());
  const recipients = rehearsal ? everyone.filter((member) => owners.has(member.chatId)) : everyone.filter((member) => wants(member, kind));
  const toGroup = /^-[1-9]\d{0,19}$/.test(io.groupChatId ?? '') && !rehearsal;
  if (!recipients.length && !toGroup) return { ...empty, status: 'no_members' };
  if (scheduled && !windowOpen()) return { ...empty, status: 'too_late' };

  io.step?.('read_markets');
  const snapshot = await io.snapshot();
  if (snapshot.moves.length < MIN_BOARD) return { ...empty, status: 'board_unreadable', missing: snapshot.missing.length };

  // Everything slow happens before anything is claimed.
  io.step?.('write_read');
  const [headlines, ipos] = await Promise.all([io.headlines().catch(() => [] as Headline[]), kind === 'morning' ? io.ipos().catch(() => [] as IpoListing[]) : Promise.resolve([] as IpoListing[])]);
  // The shared read is written once per slot: a later firing of the same slot sends the words the
  // first one wrote. A rebuild and a rehearsal write afresh.
  const kept = scheduled && !force ? await io.store.lastRead<ComposedRead>().catch(() => null) : null;
  const read: ComposedRead = kept?.readId === readId ? kept : await composeRead({ kind, nowMs, snapshot, headlines, ipos, updatesUrl: io.updatesUrl }, io.writer ?? poolNoteWriter);
  io.step?.('keep_read');
  if (!rehearsal && read !== kept) await io.store.saveLastRead(read);
  io.step?.('prepare_copies');
  // The short reads, when switched on: read what every member shares, once. Any failure here means today's read for everyone.
  const short = io.short ? await io.short.prepare(kind, nowMs, { snapshot, headlines }).catch(() => null) : null;
  let sydneyUncertain = 0;
  let sydneyUnreadable = 0;
  let unreserved = 0;
  const shortRecord = async (chatId: string) => (short ? await io.store.shortRead(chatId).catch(() => null) : null);
  // Who has had a short read before. Unreadable = nobody is told the look is new, so the line is never said twice.
  const told = short ? await io.store.shortTold().catch(() => null) : null;
  const sayNew = (chatId: string) => told !== null && !told.has(chatId);
  const nowTold = async (chatId: string) => {
    if (!rehearsal && sayNew(chatId)) await io.store.markShortTold(chatId).catch(() => undefined);
  };
  let shortSent = 0;
  const symbols = [...new Set(recipients.flatMap((member) => [...member.holdings, ...noticedNames(member, nowMs)]))];
  const prices = symbols.length ? await io.holdings(symbols).catch(() => symbols.map(() => null)) : [];
  // Read once, and only when somebody asked for it.
  const wantsPenny = (member: CircleMember) => (member.capTiers ?? []).includes('penny');
  const scanned = io.scannedPrices && recipients.some(wantsPenny) ? await io.scannedPrices().catch(() => null) : null;
  const audUsd = snapshot.moves.find((move) => move.symbol === 'AUDUSD=X')?.last;
  const priceOf = new Map(symbols.map((symbol, index) => [symbol, prices[index] ?? null] as const));

  let sent = 0;
  let failed = 0;
  let blocked = 0;
  let skipped = 0;
  let ownNotes = 0;
  let held = 0;
  // Held with no answer at all: the database could not be read and nothing is remembered.
  let unanswered = 0;
  // Each copy's claim: the cache alone, or the cache and a database row when the route hands one in.
  const claims: ReadClaims = io.claims ?? io.store;
  // A copy held back for quiet hours, or because the account could not be read, is tried by the next firing.
  let tryLater = false;
  const holdFor = async (chatId: string): Promise<AccountHold | null> => {
    const hold = io.held ? await io.held(chatId, freshNow()).catch(() => 'unreadable' as const) : null;
    if (hold) held += 1;
    if (hold === 'unreadable') unanswered += 1;
    if (hold && hold !== 'stopped') tryLater = true;
    return hold;
  };
  // Claim one copy right before sending it. Give the claim back only for a safe retry. A send that
  // answers null was held back at the last moment: nothing went, so a scheduled claim is given back.
  const sendOnce = async (chatId: string, send: () => Promise<DeliveryRecord | null>): Promise<DeliveryRecord | null> => {
    const claim = `read:${readId}:${chatId.startsWith('-') ? 'group' : chatId}`;
    io.step?.('claim_copy');
    if (scheduled && !(await claims.claimOnce(claim, ONCE_TTL))) {
      skipped += 1;
      return null;
    }
    // One durable destination/slot gate is shared with personal editions and account reads.
    // A missing gate or unreadable reservation cannot authorize any scheduled copy.
    const gated = scheduled;
    let unavailable = gated && !io.destinationSlots;
    const noAnswer = () => { unavailable = true; };
    const token = gated && io.destinationSlots
      ? await io.destinationSlots.reserve(chatId, slotDay, kind, noAnswer).catch(() => { noAnswer(); return null; })
      : null;
    if (gated && !token) {
      skipped += 1;
      if (unavailable) {
        // Nothing was handed over, so the copy is given back and the read is not marked done.
        unreserved += 1;
        tryLater = true;
        await claims.releaseOnce(claim);
      }
      return null;
    }
    io.step?.('send_copy');
    const result = await send();
    // From here a copy may have gone.
    io.step?.('record_copy');
    if (!result) {
      if (scheduled) await claims.releaseOnce(claim);
      if (token) await io.destinationSlots!.release(token);
      return null;
    }
    if (!rehearsal && (result.status === 'sent' || result.status === 'failed')) await io.count?.(kind, result.status === 'sent' ? 'accepted' : 'failed');
    if (!rehearsal && telegramBlocked(result)) await io.count?.(kind, 'switched_off');
    if (delivered(result)) sent += 1;
    else if (telegramBlocked(result)) blocked += 1;
    else {
      failed += 1;
      // A copy that may have arrived keeps its claim: the next firing must not send it again.
      if (scheduled && canRetryScheduledRead(result) && result.providerMessageId == null && windowOpen()) {
        await claims.releaseOnce(claim);
        if (token) await io.destinationSlots!.release(token);
      }
    }
    return result;
  };

  // One member's own note, inside the day's allowance and inside the time the route has left.
  const own = budgetedWriter(io.ownNoteWriter ?? io.writer ?? ownNoteWriter, io.store, nowMs);
  const inputs = noteInputs(snapshot, headlines, ipos);
  const noteFor = async (member: CircleMember, held: readonly string[]): Promise<string | null> => {
    const holdings = held.flatMap((symbol) => {
      const move = priceOf.get(symbol);
      return move ? [{ symbol, move }] : [];
    });
    const reader = { topics: member.topics, holdings };
    if (!hasOwnNote(reader) || clock() - startedAt > PERSONAL_NOTES_WITHIN_MS) return null;
    const note = await writeOwnNote(kind, inputs, reader, own).catch(() => null);
    return note?.text ?? null;
  };

  // A rehearsal remains separate from the real read.
  const keySuffix = rehearsal ? `:${nowMs}` : '';
  const label = rehearsal ? '🧪 <b>Rehearsal</b> - only owners see this.\n\n' : '';
  const events = io.cues && !rehearsal ? await io.cues.events().catch(() => []) : [];
  for (let member of recipients) {
    // Their linked account stopped, or is in quiet hours: no copy, no claim, and nothing that follows a read.
    if (await holdFor(member.chatId)) continue;
    // Sydney's send window ends before this slot starts. Check even for a long fallback copy.
    const prior = !rehearsal && io.sydneySlot ? await io.sydneySlot(member.chatId, kind, sydneyDay(nowMs)).catch(() => 'unreadable' as const) : 'clear';
    if (prior !== 'sent' && prior !== 'clear') {
      held += 1;
      if (prior !== 'refused') {
        if (prior === 'uncertain') sydneyUncertain += 1;
        else sydneyUnreadable += 1;
        tryLater = true;
      }
      continue;
    }
    const already = prior === 'sent';
    const positions = member.holdings.filter((symbol) => !(member.muted ?? []).includes(symbol));
    const noticed = noticedNames(member, nowMs);
    const names = namesBlocks(positions, noticed, (symbol) => priceOf.get(symbol) ?? null);
    const penny = io.scannedPrices && wantsPenny(member) ? pennyHtml(scanned, audUsd) : '';
    const record = await shortRecord(member.chatId);
    const mine = short?.for({ holdings: positions, watched: noticed.filter((symbol) => !positions.includes(symbol)), mutedSymbols: member.muted ?? [], ...fromRecord(record, nowMs, readId) }) ?? null;
    // Written only once the copy is claimed, so a retry never pays for a read already sent.
    // STOP can pause or remove the member and disconnect the account while the claim
    // is pending. An absent account alone is not evidence the member still wants this.
    const mayHandOff = async () => {
      if (await holdFor(member.chatId)) return false;
      if (rehearsal) return true;
      const current = await io.store.getMember(member.chatId).catch(() => null);
      return current && current.chatId === member.chatId && current.joinedAt === member.joinedAt &&
        !current.removing && wants(current, kind) &&
        windowOpen();
    };
    const sendOptions: SendTelegramOptions = {
      parseMode: 'HTML', requireMessageId: true, beforeFallback: async () => Boolean(await mayHandOff()),
    };
    const copy = async () => {
      const key = `circle:${rehearsal ? 'rehearsal' : 'read'}:${readId}:${member.chatId}${keySuffix}`;
      if (short && mine) {
        // Said once to a member who has had the older read. Someone who joined today never saw it.
        const first = sayNew(member.chatId) && nowMs - Date.parse(member.joinedAt) > DAY_MS ? `${NEW_LOOK}\n\n` : '';
        // The names under US$5 stay for the members who ticked them.
        const html = `${label}${first}${mine.html}${penny ? `\n\n${penny}` : ''}`;
        if (!(await mayHandOff())) return null;
        return io.send(member.chatId, html, key, { ...sendOptions, replyMarkup: withFullRead(rateKeyboard(readId), short.fullReadUrl) });
      }
      const note = await noteFor(member, positions);
      if (note) ownNotes += 1;
      const html = label + personalise(note ? { ...read, note } : read, member, names, penny);
      // Asked again: writing their note can take seconds, and a stop pressed meanwhile counts.
      if (!(await mayHandOff())) return null;
      return io.send(member.chatId, html, key, { ...sendOptions, replyMarkup: rateKeyboard(readId, io.updatesUrl) });
    };
    const result = already ? null : await sendOnce(member.chatId, copy);
    if (already) skipped += 1;
    const got = already || Boolean(result && delivered(result));
    if (mine && result && delivered(result)) {
      shortSent += 1;
      // What it showed, so their next read does not show it again, and so /read can show this one. A rehearsal leaves no trace.
      if (!rehearsal) await io.store.saveShortRead(member.chatId, nextRecord(record, mine, nowMs, readId)).catch(() => undefined);
    }
    // The Sydney reads have this look, so that chat has seen it too.
    if ((mine && result && delivered(result)) || already) await nowTold(member.chatId);
    if (result && telegramBlocked(result) && !rehearsal) {
      // From their record as it is now: the copy above is minutes old, and a change made since must not be undone.
      const latest = await io.store.getMember(member.chatId).catch(() => null);
      if (latest && latest.joinedAt === member.joinedAt && !latest.removing && !latest.paused) {
        await io.store.saveMember({ ...latest, paused: true, pausedBy: 'blocked' });
      }
    }
    // A "take a look" cue follows the read, when something new touches a name they hold.
    const cue = got && !rehearsal && io.cues && io.updatesUrl ? planCues(member, events, sydneyDate(nowMs), io.updatesUrl.replace(/\/updates$/, '')) : null;
    if (cue && await mayHandOff()) {
      // Saved first: a send that half fails must not repeat the cue.
      const latest = await io.store.getMember(member.chatId).catch(() => null);
      if (!latest || latest.joinedAt !== member.joinedAt || latest.removing || !wants(latest, kind)) continue;
      member = { ...latest, cuesSent: cue.sent };
      await io.store.saveMember(member);
      if (!(await mayHandOff())) continue;
      const told = await io.send(member.chatId, cue.text, `circle:cue:${readId}:${member.chatId}`, { parseMode: 'HTML', replyMarkup: cue.keyboard });
      if (told.status === 'sent' || told.status === 'failed') await io.cues!.count?.(told.status === 'sent' ? 'accepted' : 'failed');
    }
    // After the first week, the check-in follows one read. Once, whether or not they answer.
    if (checkInOn() && got && !rehearsal && checkInDue({ asked: Boolean(member.checkIn), since: member.joinedAt }, nowMs)) {
      if (!(await mayHandOff())) continue;
      const latest = await io.store.getMember(member.chatId).catch(() => null);
      if (!latest || latest.joinedAt !== member.joinedAt || latest.removing || !wants(latest, kind) || latest.checkIn) continue;
      member = { ...latest, checkIn: { at: new Date(nowMs).toISOString(), ticks: [] } };
      await io.store.saveMember(member);
      if (!(await mayHandOff())) continue;
      await io.send(member.chatId, CHECK_IN_TEXT, `circle:checkin:${member.chatId}`, { replyMarkup: checkInKeyboard([]) });
    }
  }
  // The same read with nobody's names in it: the group's copy, and what /read shows someone with no read of their own yet.
  const everyoneRecord = await shortRecord(EVERYONE);
  const plain = short?.for({ holdings: [], watched: [], ...fromRecord(everyoneRecord, nowMs, readId) }) ?? null;
  if (plain && !rehearsal) await io.store.saveShortRead(EVERYONE, nextRecord(everyoneRecord, plain, nowMs, readId)).catch(() => undefined);
  if (toGroup && io.groupChatId) {
    const group = io.groupChatId;
    // No buttons in the group: one person's tap would rewrite them for everyone.
    const first = plain && sayNew(group) ? `${NEW_LOOK}\n\n` : '';
    const groupCopy = await sendOnce(group, async () => {
      if (!windowOpen()) return null;
      return io.send(group, plain ? first + plain.html : personalise(read, null), `circle:group:${readId}`, {
        parseMode: 'HTML', requireMessageId: true, beforeFallback: async () => windowOpen(),
      });
    });
    if (plain && groupCopy && delivered(groupCopy)) {
      shortSent += 1;
      await nowTold(group);
    }
  }
  io.step?.('mark_read_sent');
  if (!rehearsal && failed === 0 && !tryLater) await io.store.claimOnce(`read-done:${readId}`, ONCE_TTL);
  return {
    readId,
    status: unreserved && !sent ? 'not_sent' : 'sent',
    rehearsal,
    recipients: recipients.length + (toGroup ? 1 : 0),
    delivered: sent,
    failed,
    blocked,
    held,
    unanswered,
    ...(sydneyUncertain ? { sydneyUncertain } : {}),
    ...(sydneyUnreadable ? { sydneyUnreadable } : {}),
    ...(unreserved ? { unreserved } : {}),
    skipped,
    note: read.note !== null,
    ownNotes,
    short: shortSent,
    missing: snapshot.missing.length,
    lateBy,
  };
}
