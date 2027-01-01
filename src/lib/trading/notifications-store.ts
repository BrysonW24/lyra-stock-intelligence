/**
 * Paper-bot notifications / flags. The bot raises a flag when something the user should know about
 * happens: a candidate is awaiting approval, a paper fill landed, or an open position moved past a
 * threshold. Flags are shown in-app (the feed + the `flags` CLI command) and, when a channel is
 * configured, delivered to Telegram / WhatsApp via deliverFlag().
 *
 * OWNER-SCOPED (security). The store was a single process-global array: on a multi-user deploy every
 * operator's proposals/fills landed in ONE feed, so any signed-in user read (and could mark-read)
 * another user's trading activity. Flags are now bucketed by owner (the user id when signed in, else
 * DEMO_OWNER), so listFlags/markAllRead/unreadCount only ever touch the caller's own flags. A signed-in
 * reader's are in memory per server process, beside the durable per-user path (dispatchNotificationEvent).
 * DEMO_OWNER's are never kept here: they are in the book the reader's browser sent (device-book.ts).
 */
import { deviceBook } from './device-book';
import { deliverFlag } from './notify-delivery';

/** The bucket on a site with no accounts. Where there are accounts, a visitor has no feed (alertOwner). */
export const DEMO_OWNER = 'demo';

export type FlagKind = 'approval_pending' | 'fill' | 'position_move' | 'risk_blocked' | 'info';
export type FlagSeverity = 'action' | 'good' | 'warn' | 'info';

export interface Flag {
  id: string;
  kind: FlagKind;
  severity: FlagSeverity;
  message: string;
  symbol?: string;
  createdAt: string;
  read: boolean;
}

const MAX_FLAGS = 50;
const MAX_OWNERS = 5_000; // crude memory guard for the per-owner map on a shared process
let seq = 0;

// Per-owner flag feed. Each owner sees only their own flags.
const flagsByOwner = new Map<string, Flag[]>();
// Per-owner, per-symbol last-flagged P/L bucket so a drifting position does not spam the feed.
const lastMoveBucket = new Map<string, number>();

const SEVERITY_OF: Record<FlagKind, FlagSeverity> = {
  approval_pending: 'action',
  fill: 'good',
  position_move: 'warn',
  risk_blocked: 'warn',
  info: 'info',
};

/** The caller's flags, to read. */
const flagsOf = (owner: string): Flag[] => (owner === DEMO_OWNER ? deviceBook()?.flags : flagsByOwner.get(owner)) ?? [];

function feedFor(owner: string): Flag[] {
  if (owner === DEMO_OWNER) return flagsOf(owner);
  let feed = flagsByOwner.get(owner);
  if (!feed) {
    if (flagsByOwner.size > MAX_OWNERS) flagsByOwner.clear(); // bounded on a long-lived process
    feed = [];
    flagsByOwner.set(owner, feed);
  }
  return feed;
}

/** Raise a flag for one owner: store it (capped), then fan out to any configured channel. No owner, no flag. */
export function recordFlag(
  owner: string | null,
  input: { kind: FlagKind; message: string; symbol?: string; severity?: FlagSeverity },
): Flag | null {
  if (owner === null) return null;
  seq += 1;
  const flag: Flag = {
    // A device's flags come from more than one server, so the count alone is not one of a kind.
    id: `flag-${Date.now()}-${seq}`,
    kind: input.kind,
    severity: input.severity ?? SEVERITY_OF[input.kind],
    message: input.message,
    symbol: input.symbol,
    createdAt: new Date().toISOString(),
    read: false,
  };
  const feed = feedFor(owner);
  feed.unshift(flag);
  if (feed.length > MAX_FLAGS) feed.length = MAX_FLAGS;
  // Best-effort channel delivery; never block or throw into the caller.
  void deliverFlag(flag).catch(() => {});
  return flag;
}

/**
 * Raise a position_move flag only when the position crosses a fresh ±5% bucket, so a position that
 * keeps drifting in the same band does not re-flag on every account poll. Keyed by owner+symbol.
 */
export function maybeFlagPositionMove(owner: string, symbol: string, unrealisedPnlPct: number): void {
  const key = `${owner}:${symbol}`;
  const moves = owner === DEMO_OWNER ? deviceBook()?.moves : undefined;
  if (owner === DEMO_OWNER && !moves) return;
  const last = moves ? moves[symbol] : lastMoveBucket.get(key);
  const bucket = Math.trunc(unrealisedPnlPct / 5) || 0; // ..., -1 (=-5..-10), 0 (=-5..5), 1 (=5..10)
  if (last === bucket) return;
  if (moves) moves[symbol] = bucket;
  else lastMoveBucket.set(key, bucket);
  if (bucket === 0) return;
  const dir = unrealisedPnlPct >= 0 ? 'up' : 'down';
  recordFlag(owner, { kind: 'position_move', symbol, message: `${symbol} paper position ${dir} ${unrealisedPnlPct.toFixed(1)}%` });
}

export function listFlags(owner: string, limit = 20): Flag[] {
  return flagsOf(owner).slice(0, limit);
}

export function unreadCount(owner: string): number {
  return flagsOf(owner).filter((f) => !f.read).length;
}

export function markAllRead(owner: string): void {
  for (const f of flagsOf(owner)) f.read = true;
}
