import type { SentMessage } from '@/lib/messaging/centre';

/** `signedOut` is a reader with no account open where accounts exist. Nothing was looked up, so the page never says there is nothing. */
export type SentRead = { status: 'ready'; signedOut?: true; messages: SentMessage[]; oldest?: string } | { status: 'unavailable' };

/** The reader's own sent messages, from the account. Never throws. */
export async function requestSent(accounts: boolean): Promise<SentRead> {
  if (!accounts) return { status: 'ready', messages: [] };
  try {
    const response = await fetch('/api/messages', { cache: 'no-store' });
    const body = (await response.json()) as { ok?: boolean; demo?: boolean; messages?: SentMessage[]; oldest?: string };
    if (response.status === 401) return { status: 'ready', signedOut: true, messages: [] };
    if (body.demo) return { status: 'ready', messages: [] };
    if (!response.ok || !body.ok || !body.messages) return { status: 'unavailable' };
    return { status: 'ready', messages: body.messages, oldest: body.oldest };
  } catch {
    return { status: 'unavailable' };
  }
}
