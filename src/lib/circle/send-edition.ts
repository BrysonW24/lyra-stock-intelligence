import type { DestinationSlots } from './destination-slot';
import { randomUUID } from 'node:crypto';
import { BRIEFINGS_ONLY, SYDNEY } from '@/lib/notifications/briefing-mode';
import { recoveryOn, taggedKind, tagReason } from '@/lib/notifications/delivery-kind';
import { isWithinQuietHours } from '@/lib/notifications/router';
import type { sendTelegramMessage } from '@/lib/notifications/telegram';
import { visibleText } from '@/lib/notifications/telegram-templates';
import type { EconomyIndicator } from '@/lib/economy/types';
import type { SupabaseLike } from '@/lib/subscribe-store';
import type { InstrumentMove } from '@/lib/world/compute';
import { currentEdition } from './briefing-edition';
import { visibleLength } from './daily-read';
import { composeDay } from './day-note';
import { composeMorning, NOTE_CHARS } from './morning-note';
import { claimRow } from './read-claims';
import { morningFunds } from './fund-source';
import { closingScan, companyInputs, marketInputs, ownNames, rows, type LiveSources } from './read-sources';

/** Room for Telegram's own words on both tries, and no more. */
const ERROR_CHARS = 500;

/** The longest wait for Telegram's answer: a slow yes or no beats a fast "nobody knows". */
const READ_WAIT_MS = 20_000;
/** The job is stopped at 60 seconds (maxDuration, api/notifications/briefings). The last 5 are for the record. */
const SENT_BY_MS = 55_000;

/**
 * How long this read may wait, given how long it has taken so far. There is one chat, and at most two
 * sends to it (formatted, then plain if Telegram refuses the markup), so each may have half of what is
 * left. A slow source or claim must not borrow the time reserved for recording the result.
 */
export function readWait(elapsedMs: number): number {
  return Math.max(0, Math.min(READ_WAIT_MS, Math.floor((SENT_BY_MS - elapsedMs) / 2)));
}

/** Too little time to ask Telegram and hear back. */
const TOO_LATE_MS = 2_000;
/** The same for a read's later messages, which share what the first one left. They have no least wait. */
const laterWait = (elapsedMs: number, toGo: number) => Math.min(READ_WAIT_MS, Math.floor((SENT_BY_MS - elapsedMs) / (2 * toGo)));

interface IO extends LiveSources {
  client: SupabaseLike;
  destinationSlots: DestinationSlots;
  now: () => number;
  send: typeof sendTelegramMessage;
  /** Independent confirmation of the first attempt's owner, chat and uninterrupted pairing.
   * Current recipient discovery alone cannot provide it. Absent proof holds the retry. */
  matchesFirstPairing?: (eventId: string, user: string, chat: string) => Promise<boolean>;
  /** The keyed mark of a first attempt's pairing, kept on the event for the check above. */
  pairingMark?: (pairing: Pairing) => string | null;
  app: string;
  /** Daily closes for the reader's own names, one by one. Without it a name shows the scan's close. */
  prices?: (symbols: string[]) => Promise<Array<InstrumentMove | null>>;
  /** The Australian figures, for the morning. Without it the read has no economy section. */
  economy?: () => Promise<readonly EconomyIndicator[]>;
}
/** How long a read waits for the prices of the reader's names, and for the economy, before it goes without. */
const EXTRAS_MS = 12_000;
const within = <T>(work: Promise<T>, otherwise: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(otherwise), EXTRAS_MS);
  });
  return Promise.race([work.catch(() => otherwise), late]).finally(() => clearTimeout(timer));
};

/** Each read lists every holding. This many fill about four messages. */
const HOLDINGS_LISTED = 200;

/** One read as it goes out: its messages in order, and what each of them shows. */
interface Edition {
  label: string;
  messages: string[];
  keys: string[][];
}
interface Reader {
  user_id: string;
  telegram_enabled: boolean;
  alert_mode: string;
  mute_all: boolean;
  muted_until: string | null;
  quiet_hours_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
  muted_symbols: string[] | null;
  muted_themes: string[] | null;
}
/** Why a read that was due was not sent. The nightly watch knows the first five (HELD_ON_PURPOSE, schedule_watch.py). */
export type NotSent = 'off' | 'muted' | 'telegram_off' | 'quiet_hours' | 'no_chat' | 'proof_unread' | 'changed' | 'not_ready';

/**
 * Keep why a due read was not sent, so a read held on purpose is told from one that was missed: a missed one leaves no
 * mark at all. It is a row in `read_claims`, a hash only the service can read, because "muted" is the reader's own
 * business. Its key is not the read's own claim, so a later firing in the same slot can still send. It never throws
 * and changes no reply.
 */
async function noteNotSent(client: SupabaseLike, window: { date: string; slot: string }, why: NotSent): Promise<void> {
  await claimRow(client, `sydney-read/${window.date}/${window.slot}/not-sent/${why}`);
}

interface OptedIn {
  pref: Reader;
  chat: string;
  provenAt: string;
}

/** The one reader of these reads, or null when nobody is owed one now. */
async function optedIn(client: SupabaseLike, ms: number): Promise<OptedIn | null> {
  const found = await readerNow(client, ms);
  return typeof found === 'string' ? null : found;
}

/** The one reader of these reads, or why nobody is owed one now. */
async function readerNow(client: SupabaseLike, ms: number): Promise<OptedIn | NotSent> {
  const prefs = await rows<Reader>(
    client
      .from('user_alert_preferences')
      .select(
        'user_id,telegram_enabled,alert_mode,mute_all,muted_until,quiet_hours_enabled,quiet_start,quiet_end,muted_symbols,muted_themes',
      )
      .eq('frequency', BRIEFINGS_ONLY)
      .eq('timezone', SYDNEY)
      .limit(2),
  );
  // Single-account rollout. Never expand the audience through an ambiguous match.
  if (prefs.length > 1) throw new Error('ambiguous');
  const pref = prefs[0];
  if (!pref) return 'off';
  if (pref.mute_all !== false || pref.alert_mode === 'muted' || (pref.muted_until && !(Date.parse(pref.muted_until) <= ms))) return 'muted';
  if (pref.telegram_enabled !== true) return 'telegram_off';
  if (pref.quiet_hours_enabled && isWithinQuietHours(new Date(ms), pref.quiet_start.slice(0, 5), pref.quiet_end.slice(0, 5), SYDNEY)) return 'quiet_hours';
  const channels = await rows<{ channel_type: string; destination: string }>(
    client
      .from('notification_channels')
      .select('channel_type,destination')
      .eq('user_id', pref.user_id)
      .eq('channel_type', 'telegram')
      .eq('is_verified', true)
      .eq('is_active', true),
  );
  // Keep the original service-side proof timestamp in memory for this invocation.
  // STOP and a fresh link can leave the same account and chat between parts.
  const proofs = await rows<{ chat_id: string; proven_at: string }>(
    client.from('telegram_chat_proofs').select('chat_id,proven_at').eq('user_id', pref.user_id),
  ).catch(() => null);
  // A read that failed is a fault, not a reader without a chat, so the nightly watch has to report it.
  if (!proofs) return 'proof_unread';
  const proven = channels.filter((c) => c.channel_type === 'telegram' && proofs.some((p) => p.chat_id === c.destination));
  const chat = proven[0]?.destination;
  if (proven.length !== 1 || !chat || !/^[1-9]\d+$/.test(chat)) return 'no_chat';
  const matching = proofs.filter((p) => p.chat_id === chat);
  const provenAt = matching[0]?.proven_at;
  if (matching.length !== 1 || typeof provenAt !== 'string' || !Number.isFinite(Date.parse(provenAt))) return 'no_chat';
  return { pref, chat, provenAt };
}

type Pairing = { user: string; chat: string; provenAt: string };

const DELIVERY_FIELDS = 'event_id,user_id,channel,status,error_message,idempotency_key,attempt,provider_message_id,delivered_at';
interface Delivery {
  event_id: string;
  user_id: string;
  channel: string;
  status: string;
  error_message: string | null;
  idempotency_key: string | null;
  attempt: number | null;
  provider_message_id: string | null;
  delivered_at: string | null;
}

const firstDeliveryKey = (eventId: string) => `sydney-read/${eventId}:telegram`;

// A later part can only have been attempted after the first was accepted. If its receipt
// is all that remains, a refusal of that part cannot reopen the whole edition.
function editionRefusal(eventId: string, deliveries: Delivery[], user?: string) {
  if (!deliveries.length || deliveries.length > 2 || deliveries.some((row) =>
    row.event_id !== eventId || (user !== undefined && row.user_id !== user) || row.channel !== 'telegram' ||
    row.status !== 'failed' || row.provider_message_id != null || row.delivered_at != null
  )) return null;
  const key = firstDeliveryKey(eventId);
  const first = deliveries.find((row) => row.idempotency_key === key);
  if (!first || (first.attempt != null && first.attempt !== 1)) return null;
  const firstKind = taggedKind(first.error_message);
  if (deliveries.length === 1) return firstKind === 'unknown' ? null : firstKind;
  const retry = deliveries.find((row) => row.idempotency_key === key + ':retry1');
  if (firstKind !== 'refused_retry' || retry?.attempt !== 2 || retry.user_id !== first.user_id) return null;
  const retryKind = taggedKind(retry.error_message);
  return retryKind === 'unknown' ? null : retryKind;
}

/**
 * Avoid repeating content the reader may have received. A timed-out first part, an unfinished
 * retry or a missing receipt gives no proof either way. Only clear refusals of every attempt
 * let the next edition show that content again. This is not a count of confirmed deliveries.
 */
export async function possiblyShown<T extends { id: string; dedupe_key?: string }>(client: SupabaseLike, reads: T[]): Promise<T[]> {
  if (!reads.length) return reads;
  try {
    const attempts = await rows<Delivery>(
      client
        .from('notification_deliveries')
        .select(DELIVERY_FIELDS)
        .in('event_id', reads.map((r) => r.id))
        .eq('channel', 'telegram'),
    );
    return reads.filter(({ id, dedupe_key }) => {
      const forRead = attempts.filter((row) => row.event_id === id);
      if (!dedupe_key || dedupe_key.startsWith('sydney-read/')) return !editionRefusal(id, forRead);
      return !forRead.length || forRead.some((row) => {
        const kind = row.status === 'failed' ? taggedKind(row.error_message) : null;
        return kind !== 'refused_retry' && kind !== 'refused_final';
      });
    });
  } catch {
    return reads;
  }
}

export interface PastRead {
  id: string;
  dedupe_key: string;
  created_at?: string | null;
  payload?: { editionKeys?: string[] } | null;
}

/** One reader's reads of the last seven days, newest first. */
export const recentReads = (client: SupabaseLike, user: string, ms: number) =>
  rows<PastRead>(
    client
      .from('notification_events')
      .select('id,dedupe_key,payload,created_at')
      .eq('user_id', user)
      .eq('type', 'market_read')
      .gte('created_at', new Date(ms - 7 * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(30),
  );

/**
 * The company the reader's goal message showed today, as a list of none or one, so that the reads after it leave it
 * out. A failed lookup is none: the read still goes.
 */
export async function goalCompanyToday(client: SupabaseLike, user: string, ms: number): Promise<string[]> {
  try {
    const day = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone: SYDNEY });
    const sent = await rows<{ symbol: string | null; created_at: string }>(
      client.from('notification_events').select('symbol,created_at').eq('user_id', user).eq('type', 'goal_message').gte('created_at', new Date(ms - 86_400_000).toISOString()).limit(5),
    );
    return sent.flatMap((r) => (r.symbol && day(Date.parse(r.created_at)) === day(ms) ? [r.symbol] : []));
  } catch {
    return [];
  }
}

export type SydneySlot = 'clear' | 'sent' | 'uncertain' | 'unreadable' | 'refused';

/**
 * The friends read must not duplicate a Sydney edition. Check the chat's proof, not today's preferences:
 * a change of mode or quiet hours does not erase an earlier delivery. A claim without an answer may be
 * in flight, or the write recording Telegram's acceptance may have been lost. Never infer refusal from
 * a failed status or a raw HTTP code. Only proven temporary refusals leave room for the later copy.
 */
export async function sydneyReadForChat(client: SupabaseLike, chatId: string, slot: 'morning' | 'evening', date: string): Promise<SydneySlot> {
  try {
    const owners = await rows<{ user_id: string }>(client.from('telegram_chat_proofs').select('user_id').eq('chat_id', chatId).limit(2));
    if (!owners.length) return 'clear';
    const user = owners[0]?.user_id;
    if (!user || owners.length !== 1) return 'unreadable';
    const events = await rows<{ id: string }>(client.from('notification_events').select('id').eq('user_id', user).eq('dedupe_key', `sydney-read/${date}/${slot}`).limit(2));
    if (!events.length) return 'clear';
    const event = events[0]?.id;
    if (!event || events.length !== 1) return 'unreadable';
    const attempts = await rows<Delivery>(
      client.from('notification_deliveries').select(DELIVERY_FIELDS).eq('event_id', event).eq('channel', 'telegram').limit(3),
    );
    if (attempts.some((row) => row.status === 'sent')) return 'sent';
    const refusal = editionRefusal(event, attempts, user);
    if (!refusal) return 'uncertain';
    return refusal === 'refused_final' ? 'refused' : 'clear';
  } catch {
    return 'unreadable';
  }
}

/**
 * Whether a claimed slot may be tried once more: its one and only delivery row is a refusal that is
 * safe to retry. An unknown outcome, a second row of any kind, or a failed lookup all mean no.
 */
async function refusedOnce(client: SupabaseLike, eventId: string, user: string): Promise<boolean> {
  try {
    const tries = await rows<Delivery>(
      client.from('notification_deliveries').select(DELIVERY_FIELDS).eq('event_id', eventId).limit(2),
    );
    return tries.length === 1 && tries[0]?.attempt === 1 && editionRefusal(eventId, tries, user) === 'refused_retry';
  } catch {
    return false;
  }
}

/** What the event keeps: what the read showed, and the mark of who its first attempt was for. */
function kept(io: IO, pairing: Pairing, editionKeys: string[]) {
  const mark = io.pairingMark?.(pairing);
  return { editionKeys, ...(mark ? { pairingMark: mark } : {}) };
}

type Attempt = Pick<Awaited<ReturnType<IO['send']>>, 'status' | 'failureKind' | 'errorMessage' | 'providerMessageId'>;

/** A missing answer cannot authorize a retry. Keep a reason even if the sender throws or returns blank text. */
async function attempt(send: IO['send'], ...args: Parameters<IO['send']>): Promise<Attempt> {
  try {
    return await send(...args);
  } catch {
    return { status: 'failed', failureKind: 'unknown', errorMessage: 'Telegram acceptance unknown after an interrupted send.' };
  }
}

/** Telegram's own number for a message it accepted, kept whether or not second tries are on. */
const numberOf = (sent: Attempt) => (sent.providerMessageId ? { provider_message_id: sent.providerMessageId } : {});

function failureReason(sent: Attempt): string | null {
  if (sent.status === 'sent') return null;
  const reason = sent.errorMessage?.trim();
  if (reason) return reason.slice(0, ERROR_CHARS);
  if (sent.failureKind === 'refused_retry') return 'Temporary Telegram refusal or connection unavailable.';
  if (sent.failureKind === 'refused_final') return 'Delivery refused.\nCheck the message and channel settings.';
  return 'Telegram acceptance unknown.\nCheck delivery before any further action.';
}

async function retryBound(io: IO, eventId: string, user: string, chat: string): Promise<boolean> {
  try {
    return (await io.matchesFirstPairing?.(eventId, user, chat)) === true;
  } catch {
    return false;
  }
}

export async function sendEdition(io: IO) {
  const ms = io.now();
  const window = currentEdition(ms);
  if (!window) return 'outside_window';
  const { client } = io;
  const reader = await readerNow(client, ms);
  if (typeof reader === 'string') {
    await noteNotSent(client, window, reader);
    return 'paused';
  }
  const user = reader.pref.user_id;
  const key = `sydney-read/${window.date}/${window.slot}`;
  const recent = await recentReads(client, user, ms);
  const claimed = recent.find((r) => r.dedupe_key === key);
  const recovery = recoveryOn();
  // The slot claim is never given back. The ten-past firing may adopt it once, only after a refusal.
  if (claimed && (!recovery || !(await refusedOnce(client, claimed.id, user)) ||
    !(await retryBound(io, claimed.id, user, reader.chat)))) return 'already_claimed';
  const previous = new Set((await possiblyShown(client, recent)).flatMap((r) => r.payload?.editionKeys ?? []));
  // Only the morning has room for company moves and contracts, and they are its slowest read.
  const [market, scan, company, own, goalCompany, funds] = await Promise.all([
    marketInputs(window.slot === 'morning' ? io : { ...io, pulse: undefined }, ms),
    closingScan(client, ms).catch(() => ({ scans: [], prior: [] })),
    companyInputs(client, ms),
    ownNames(client, user, HOLDINGS_LISTED),
    goalCompanyToday(client, user, ms),
    morningFunds(client, window.slot),
  ]);
  const data = { ...market, ...scan, ...company, ...own, funds };
  const morning = window.slot === 'morning';
  const symbols = [...new Set([...own.holdings, ...own.watched.map((w) => w.symbol)])];
  const [priced, economy] = await Promise.all([
    symbols.length && io.prices ? within(io.prices(symbols), []) : [],
    morning && io.economy ? within(io.economy(), []) : [],
  ]);
  const prices = new Map(priced.flatMap((move, i) => (move && symbols[i] ? [[symbols[i], move] as const] : [])));
  const confirmed = await readerNow(client, io.now());
  const ready = currentEdition(io.now());
  if (
    typeof confirmed === 'string' ||
    confirmed.pref.user_id !== user ||
    confirmed.chat !== reader.chat ||
    confirmed.provenAt !== reader.provenAt ||
    ready?.slot !== window.slot ||
    ready.date !== window.date
  ) {
    await noteNotSent(client, window, typeof confirmed === 'string' ? confirmed : 'changed');
    return 'paused';
  }
  // Shown to them once today already. A name they have since bought or started to watch is theirs, and stays.
  const shownToday = goalCompany.filter((symbol) => !symbols.includes(symbol));
  const personal = { ...data, previous, mutedSymbols: [...(confirmed.pref.muted_symbols ?? []), ...shownToday], mutedThemes: confirmed.pref.muted_themes ?? [] };
  const edition: Edition | null =
    window.slot === 'morning' ? composeMorning(window.date, ms, { ...personal, prices, economy }, io.app) : composeDay(window.slot, window.date, ms, { ...personal, prices }, io.app);
  if (readWait(io.now() - ms) < TOO_LATE_MS || !edition || edition.messages.some((html) => visibleLength(html) > NOTE_CHARS)) {
    await noteNotSent(client, window, 'not_ready');
    return 'unavailable';
  }

  // The unique (user_id, dedupe_key) index is the cross-instance claim. Never
  // release it on a timeout: Telegram may already have delivered the message.
  const body = edition.messages.map((html) => visibleText(html)).join('\n\n');
  const replyMarkup = {
    inline_keyboard: [
      [
        { text: 'Full read', url: `${io.app}/updates/read` },
        { text: 'Explore themes', url: `${io.app}/themes` },
      ],
    ],
  };
  const pairing = { user, chat: reader.chat, provenAt: reader.provenAt };
  if (claimed) return retryEdition(io, ms, claimed.id, pairing, edition, body, replyMarkup);
  const { data: event, error } = await client
    .from('notification_events')
    .insert({
      user_id: user,
      type: 'market_read',
      severity: 'low',
      title: edition.label,
      body,
      trigger_reason: 'Sydney briefing schedule',
      payload: kept(io, pairing, edition.keys[0] ?? []),
      dedupe_key: key,
      idempotency_key: randomUUID(),
      created_at: new Date(ms).toISOString(),
    })
    .select('id')
    .single();
  if (error?.code === '23505') return 'already_claimed';
  if (error || !event?.id) throw new Error('claim_failed');
  const attemptedAt = new Date(io.now()).toISOString();
  const sent = await sendFirst(io, ms, event.id, pairing, edition, replyMarkup);
  // Why it failed: the sender has already taken the bot token out of its reason.
  const failure = failureReason(sent);
  const { error: logError } = await client.from('notification_deliveries').insert({
    event_id: event.id,
    user_id: user,
    channel: 'telegram',
    status: failure === null ? 'sent' : 'failed',
    // The later friends read needs proof of refusal even when Sydney retries are off.
    error_message: failure === null ? null : tagReason(sent.failureKind ?? 'unknown', failure),
    idempotency_key: firstDeliveryKey(event.id),
    delivered_at: failure === null ? new Date(io.now()).toISOString() : null,
    // The message number is the only proof of delivery Lyra can hold.
    ...(recovery ? { provider_message_id: sent.providerMessageId ?? null, attempt: 1, attempted_at: attemptedAt } : numberOf(sent)),
  });
  if (logError || failure !== null) throw new Error('check_delivery');
  return sendRest(io, ms, event.id, pairing, edition, replyMarkup);
}

/** The buttons go under the read's last message. */
const buttonsOn = (edition: Edition, part: number, replyMarkup: unknown) => (part === edition.messages.length - 1 ? { replyMarkup } : {});

// A claim write or Telegram's answer can outlast a slot, or the reader can stop in between.
async function stillDue(io: IO, startedAt: number, pairing: Pairing, retryEvent?: string) {
  const { user, chat, provenAt } = pairing;
  if (retryEvent !== undefined && !(await retryBound(io, retryEvent, user, chat))) return false;
  const reader = await optedIn(io.client, io.now());
  const original = currentEdition(startedAt);
  const current = currentEdition(io.now());
  return reader?.pref.user_id === user && reader.chat === chat && reader.provenAt === provenAt && original && current?.date === original.date && current.slot === original.slot;
}

async function sendFirst(io: IO, startedAt: number, eventId: string, pairing: Pairing, edition: Edition, replyMarkup: unknown, retry = false): Promise<Attempt> {
  const { user, chat } = pairing;
  if (!(await stillDue(io, startedAt, pairing, retry ? eventId : undefined))) {
    return { status: 'failed', failureKind: 'refused_final', errorMessage: 'not sent: the reader or schedule changed' };
  }
  const window = currentEdition(startedAt);
  if (!window) return { status: 'failed', failureKind: 'refused_final', errorMessage: 'Read window closed.' };
  // A different linked user or another briefing sender can hold this same destination.
  // Keep the slot across all parts, crashes, and uncertain Telegram outcomes.
  let unavailable = false;
  const noAnswer = () => { unavailable = true; };
  const slots = io.destinationSlots;
  // Only a second try needs to know why there is no slot, so it is asked only when second tries are on.
  const token = recoveryOn()
    ? await slots.reserve(chat, window.date, window.slot, noAnswer).catch(() => { noAnswer(); return null; })
    : await slots.reserve(chat, window.date, window.slot).catch(() => null);
  // Nobody could say whether the slot is free, and nothing was handed to Telegram: safe to try again.
  if (!token && unavailable) return { status: 'failed', failureKind: 'refused_retry', errorMessage: 'not sent: the send slot could not be reserved' };
  if (!token) return { status: 'failed', failureKind: 'unknown', errorMessage: 'Destination slot unavailable.' };
  const due = () => stillDue(io, startedAt, pairing, retry ? eventId : undefined);
  if (!(await due())) {
    return { status: 'failed', failureKind: 'refused_final', errorMessage: 'Reader or schedule changed.' };
  }
  const timeoutMs = readWait(io.now() - startedAt);
  if (timeoutMs < TOO_LATE_MS) {
    await io.destinationSlots.release(token);
    return { status: 'failed', failureKind: 'refused_retry', errorMessage: 'not sent: the read ran out of time' };
  }
  const sent = await attempt(io.send, chat, edition.messages[0]!, eventId + (retry ? ':telegram:retry1' : ':telegram'), {
    userId: user, eventId, parseMode: 'HTML', requireMessageId: true, beforeFallback: async () => Boolean(await due()), ...buttonsOn(edition, 0, replyMarkup), ...(retry ? { attempt: 2 } : {}), timeoutMs,
  });
  if (sent.status === 'failed' && sent.failureKind === 'refused_retry' && sent.providerMessageId == null && await due()) {
    await io.destinationSlots.release(token);
  }
  return sent;
}

/**
 * The messages after the first, each with a delivery row of its own. One that timed out may have arrived,
 * so the ones after it still go. It stops at one that Telegram refused: the next would be refused too.
 *
 * The read's record of what it showed starts with the first message and grows as each later one goes out.
 * One that timed out counts as shown. One that Telegram refused, or that was never sent, does not, and the
 * next read may still show what it held.
 */
async function sendRest(io: IO, startedAt: number, eventId: string, pairing: Pairing, edition: Edition, replyMarkup: unknown, retry = false): Promise<'sent' | 'paused'> {
  const { user, chat } = pairing;
  const recovery = recoveryOn();
  let missed = false;
  for (let part = 1; part < edition.messages.length; part += 1) {
    // STOP or a new pairing can land while Telegram answers the previous part. Never
    // continue this private read to a different reader or chat, including after a retry.
    if (!(await stillDue(io, startedAt, pairing, retry ? eventId : undefined))) {
      if (missed) throw new Error('check_delivery');
      return 'paused';
    }
    const attemptedAt = new Date(io.now()).toISOString();
    const key = `telegram:part${part + 1}`;
    // The job is stopped at 60 seconds. A message with no time left is recorded as not sent, never half sent.
    const timeoutMs = laterWait(io.now() - startedAt, edition.messages.length - part);
    const sent: Attempt =
      timeoutMs < TOO_LATE_MS
        ? { status: 'failed', failureKind: 'refused_retry', errorMessage: 'not sent: the read ran out of time' }
        : await attempt(io.send, chat, edition.messages[part]!, `${eventId}:${key}`, { userId: user, eventId, parseMode: 'HTML', requireMessageId: true, beforeFallback: async () => Boolean(await stillDue(io, startedAt, pairing, retry ? eventId : undefined)), ...buttonsOn(edition, part, replyMarkup), timeoutMs });
    const failure = failureReason(sent);
    const kind = sent.failureKind ?? 'unknown';
    if (failure === null || kind === 'unknown') {
      await io.client.from('notification_events').update({ payload: kept(io, pairing, edition.keys.slice(0, part + 1).flat()) }).eq('id', eventId);
    }
    const { error } = await io.client.from('notification_deliveries').insert({
      event_id: eventId,
      user_id: user,
      channel: 'telegram',
      status: failure === null ? 'sent' : 'failed',
      error_message: failure === null || !recovery ? failure : tagReason(kind, failure),
      idempotency_key: `sydney-read/${eventId}:${key}`,
      delivered_at: failure === null ? new Date(io.now()).toISOString() : null,
      ...(recovery ? { provider_message_id: sent.providerMessageId ?? null, attempt: 1, attempted_at: attemptedAt } : numberOf(sent)),
    });
    if (error || (failure !== null && kind !== 'unknown')) throw new Error('check_delivery');
    missed ||= failure !== null;
  }
  if (missed) throw new Error('check_delivery');
  return 'sent';
}

/**
 * The one second try of a slot whose first try Telegram refused. The retry row is written before the
 * send and its key is unique per slot, so of two firings exactly one sends. It starts as "unknown":
 * a row left unfinished never reads as delivered, and never as safe to try a third time.
 */
async function retryEdition(
  io: IO,
  startedAt: number,
  eventId: string,
  pairing: Pairing,
  edition: Edition,
  body: string,
  replyMarkup: unknown,
) {
  const { client } = io;
  const { user } = pairing;
  if (!(await stillDue(io, startedAt, pairing, eventId))) return 'paused';
  const retryKey = firstDeliveryKey(eventId) + ':retry1';
  const { error: claimError } = await client.from('notification_deliveries').insert({
    event_id: eventId,
    user_id: user,
    channel: 'telegram',
    status: 'retrying',
    error_message: tagReason('unknown', 'second try started, outcome not recorded'),
    idempotency_key: retryKey,
    attempt: 2,
    attempted_at: new Date(io.now()).toISOString(),
  });
  if (claimError?.code === '23505') return 'already_claimed';
  if (claimError) throw new Error('claim_failed');
  // What this try shows, so the next read does not repeat it. Losing this write loses nothing sent.
  await client.from('notification_events').update({ title: edition.label, body, payload: kept(io, pairing, edition.keys[0] ?? []) }).eq('id', eventId);
  const sent = await sendFirst(io, startedAt, eventId, pairing, edition, replyMarkup, true);
  const failure = failureReason(sent);
  const { error: logError } = await client
    .from('notification_deliveries')
    .update({
      status: failure === null ? 'sent' : 'failed',
      error_message: failure === null ? null : tagReason(sent.failureKind ?? 'unknown', failure),
      provider_message_id: sent.providerMessageId ?? null,
      delivered_at: failure === null ? new Date(io.now()).toISOString() : null,
    })
    .eq('idempotency_key', retryKey);
  if (logError || failure !== null) throw new Error('check_delivery');
  return sendRest(io, startedAt, eventId, pairing, edition, replyMarkup, true);
}
