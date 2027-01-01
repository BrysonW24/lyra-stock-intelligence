/** One durable copy per destination and Sydney day across Circle senders (migration 165). Server only. */
import { createHmac, randomUUID } from 'node:crypto';
import type { SupabaseLike } from '@/lib/subscribe-store';

export interface DestinationSlots {
  /**
   * The token of a slot kept for this caller, or null: send nothing. `onUnavailable` is called when that null means
   * nobody could say (no key, no function, an error or no answer), and never when another sender has the slot.
   */
  reserve(chatId: string, sydneyDate: string, slot: string, onUnavailable?: () => void): Promise<string | null>;
  release(token: string): Promise<void>;
}

type SlotClient = SupabaseLike & {
  rpc?: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SLOTS = new Set(['morning', 'noon', 'evening']);
const CHAT = /^-?[1-9][0-9]{0,19}$/;
const RPC_TIMEOUT_MS = 5_000;
const bounded = async <T>(call: () => PromiseLike<T>): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([Promise.resolve().then(call), new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), RPC_TIMEOUT_MS); })]); }
  catch { return null; }
  finally { if (timer) clearTimeout(timer); }
};
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** `later` keeps the server awake for work that outlives the reply (next/server's after). */
export function destinationSlots(client: SupabaseLike | null, later?: (work: Promise<unknown>) => void): DestinationSlots {
  const rpc = (client as SlotClient | null)?.rpc?.bind(client);
  const giveBack = async (token: string) => { if (rpc) await bounded(() => rpc('release_circle_destination_slot', { p_token: token })); };
  return {
    async reserve(chatId, sydneyDate, slot, onUnavailable) {
      const unavailable = () => { onUnavailable?.(); return null; };
      const key = process.env.CIRCLE_DESTINATION_SLOT_KEY;
      if (!rpc || !key || key.length < 32 || !CHAT.test(chatId.trim()) || !DAY.test(sydneyDate) || !SLOTS.has(slot)) return unavailable();
      const parsed = Date.parse(`${sydneyDate}T00:00:00Z`);
      if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== sydneyDate) return unavailable();
      const hash = createHmac('sha256', key).update(chatId.trim()).digest('hex');
      const token = randomUUID();
      const asked = (async (): Promise<{ data: unknown; error: unknown }> => {
        try {
          return await rpc('reserve_circle_destination_slot', { p_destination_hash: hash, p_day: sydneyDate, p_slot: slot, p_token: token });
        } catch { return { data: null, error: {} }; }
      })();
      const result = await bounded(() => asked);
      if (result && !result.error && result.data === token) return token;
      // No row, or the key already there: another sender has this slot. Anything else is not an answer.
      const taken = result && (result.error ? (result.error as { code?: string }).code === '23505' : result.data === null);
      if (taken) return null;
      // The database may have kept the slot and only its answer was lost. Nothing is sent without that answer, so the
      // slot is given back for the next try. Only this token is removed, never another sender's.
      if (!result) {
        // No answer yet: do not hold the send up, and give it back again if the answer still comes.
        const back = giveBack(token);
        const again = asked.then((late) => (late.data === token ? giveBack(token) : undefined));
        later?.(Promise.all([back, bounded(() => again)]));
      } else if (!(result.error as { code?: string } | null)?.code) {
        // An error with no database code is a lost connection. One with a code means that no row was kept.
        await giveBack(token);
      }
      return unavailable();
    },
    async release(token) {
      if (!rpc || !TOKEN.test(token)) return;
      await giveBack(token);
      // An unknown result is not proof of release; the database keeps or removes only this token.
    },
  };
}
