import { isFounder } from '@/lib/auth/founder';
import { BRIEFINGS_ONLY } from '@/lib/notifications/briefing-mode';
import type { createSupabaseServiceClient } from '@/lib/supabase/server';

/**
 * What Stock alerts writes when it is turned back on. Ordinary alerts send the same for any value but briefs only.
 * 'daily' is the one setup reads as the reader's own choice, so running setup again never puts its defaults over it.
 */
export const STOCK_ALERTS = 'daily';

/** The signed-in reader, as Supabase answers. An address nobody confirmed proves nothing. */
interface Reader {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
}

/**
 * Whether this account may turn Stock alerts off, which is briefs only. Offered only where the sender can serve it
 * (src/lib/circle/send-edition.ts). Anything that cannot be read is a no, and turning Stock alerts on needs no yes.
 */
export async function mayChooseBriefs(reader: Reader, server: ReturnType<typeof createSupabaseServiceClient>): Promise<boolean> {
  if (!server || !isFounder(reader.email_confirmed_at ? reader.email : null)) return false;
  const { data, error } = await server.from('user_alert_preferences').select('user_id').eq('frequency', BRIEFINGS_ONLY).neq('user_id', reader.id).limit(1);
  return !error && data?.length === 0;
}
