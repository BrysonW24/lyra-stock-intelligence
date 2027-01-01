/**
 * Proof that a second try goes to the very pairing the first one was for. The first try keeps a keyed mark of its
 * account, chat and the moment that chat was proven. STOP removes that proof and a fresh link makes a new one, so a
 * mark that still matches means nothing changed in between. Never holds a chat id. Server only.
 */
import { createHmac } from 'node:crypto';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { rows } from './read-sources';

export interface FirstPairing {
  user: string;
  chat: string;
  provenAt: string;
}

/** The mark, or null without the server's key: then nothing is kept, and a second try is held. */
export function pairingMark({ user, chat, provenAt }: FirstPairing): string | null {
  const key = process.env.CIRCLE_DESTINATION_SLOT_KEY;
  if (!key || key.length < 32) return null;
  return createHmac('sha256', key).update(JSON.stringify(['first-pairing', user, chat, provenAt])).digest('hex');
}

export function firstPairingCheck(client: SupabaseLike) {
  return async (eventId: string, user: string, chat: string): Promise<boolean> => {
    const [events, proofs] = await Promise.all([
      rows<{ user_id: string; payload: { pairingMark?: unknown } | null }>(client.from('notification_events').select('user_id,payload').eq('id', eventId).limit(2)),
      rows<{ proven_at: string }>(client.from('telegram_chat_proofs').select('proven_at').eq('user_id', user).eq('chat_id', chat).limit(2)),
    ]);
    const provenAt = proofs[0]?.proven_at;
    if (events.length !== 1 || events[0]?.user_id !== user || proofs.length !== 1 || !provenAt) return false;
    const mark = pairingMark({ user, chat, provenAt });
    return mark !== null && events[0].payload?.pairingMark === mark;
  };
}
