/**
 * What kind of failure a send was (lyra-architecture/2026-12-24-delivery-recovery.md).
 *
 *   refused_retry  Telegram answered "not now", or was never reached. Nothing was delivered, and one
 *                  more try is safe.
 *   refused_final  Telegram answered no and will again (blocked, chat gone, too long). No retry.
 *   unknown        The request may have left and no clear answer came back. Telegram gives a bot no
 *                  way to look up what it sent, so this is never sent again.
 *
 * The rule of thumb: anything that cannot be proven never to have left is unknown.
 *
 * DELIVERY_RECOVERY gates the extra recovery attempts. Scheduled reads must always keep an
 * uncertain claim, even when recovery is disabled.
 */
export type FailureKind = 'refused_retry' | 'refused_final' | 'unknown';

export const FAILURE_KINDS: readonly FailureKind[] = ['refused_retry', 'refused_final', 'unknown'];

export function recoveryOn(): boolean {
  return process.env.DELIVERY_RECOVERY?.trim().toLowerCase() === 'on';
}

/** How long Telegram gets to answer, unless the caller has the time to wait longer (send-edition.ts). */
export const SEND_TIMEOUT_MS = 8_000;

/** A sweep retry of an alert is news for this long; after it the alert stays "not delivered". */
export const ALERT_RETRY_WINDOW_MS = 60 * 60 * 1000;

export interface ReplyFacts {
  status: number;
  /** Telegram's own JSON was read and said ok: false. A proxy page or a cut-off body is not that. */
  saidNo: boolean;
}

/**
 * A later scheduled firing may take a copy only after a proven temporary refusal or a connection
 * that never opened. A timeout, a missing classification or a permanent refusal keeps the claim.
 */
export function canRetryScheduledRead(result: { status: string; failureKind?: FailureKind }): boolean {
  return result.status === 'failed' && result.failureKind === 'refused_retry';
}

/**
 * Only a confirmed Telegram rejection can turn off a chat. A proxy's own 403 page can look
 * identical in the log but gives no evidence the person blocked the bot.
 */
export function telegramBlocked(result: { status: string; failureKind?: FailureKind; errorMessage?: string }): boolean {
  return result.status === 'failed' && result.failureKind === 'refused_final' && /^telegram sendMessage 403\b/.test(result.errorMessage ?? '');
}

/** A refusal is only Telegram's own JSON saying no with a 4xx. Everything else may have been delivered. */
export function kindOfReply(reply: ReplyFacts): FailureKind {
  if (!reply.saidNo || reply.status < 400 || reply.status >= 500) return 'unknown';
  return reply.status === 429 ? 'refused_retry' : 'refused_final';
}

// The connection was never opened, so no request left this machine.
const NEVER_LEFT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT']);

/** A thrown send. Only a failure to connect proves nothing left; a timeout or a reset does not. */
export function kindOfError(error: unknown): FailureKind {
  for (let at: unknown = error, depth = 0; at && depth < 4; depth += 1) {
    const code = (at as { code?: unknown }).code;
    if (typeof code === 'string' && NEVER_LEFT.has(code)) return 'refused_retry';
    at = (at as { cause?: unknown }).cause;
  }
  return 'unknown';
}

const TAG = /^\[(refused_retry|refused_final|unknown)\] /;

/** The stored reason: the kind first, then the sender's own words. */
export function tagReason(kind: FailureKind, reason: string | null | undefined): string {
  const text = (reason ?? '').replace(TAG, '').trim();
  return `[${kind}] ${text || 'no reason given'}`;
}

/**
 * The kind a stored failure carries. A row written before the switch has no tag: it is read from
 * the sender's words where they are plain, and is unknown otherwise - never "safe to retry" by guess.
 */
export function kindFromStored(reason: string | null | undefined): FailureKind {
  const text = reason ?? '';
  const tagged = TAG.exec(text)?.[1] as FailureKind | undefined;
  if (tagged) return tagged;
  if (/\bnot sent\b|are required$/.test(text)) return 'refused_final';
  const status = /sendMessage (\d{3})\b/.exec(text)?.[1];
  if (status === '429') return 'refused_retry';
  if (status && status.startsWith('4')) return 'refused_final';
  return 'unknown';
}

/** The kind a row was written with, or null for a row from before the switch. A retry needs this, never a guess. */
export function taggedKind(reason: string | null | undefined): FailureKind | null {
  return (TAG.exec(reason ?? '')?.[1] as FailureKind | undefined) ?? null;
}

/** The reason without its tag, for a screen. */
export function reasonText(reason: string | null | undefined): string {
  return (reason ?? '').replace(TAG, '');
}
