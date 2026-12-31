/**
 * Whether the request being answered is for the public Solo site, which has no database of its own and reads some
 * public data from main (calendar-public.ts, briefing-public.ts). Server only.
 */
import { headers } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import { isSoloHost } from '@/lib/calendar-public';

/** Is this request for the public Solo site? Read from the request's own host, so no setting is needed. */
export async function onSoloHost(): Promise<boolean> {
  try {
    const requested = await headers();
    return isSoloHost(requested.get('x-forwarded-host') ?? requested.get('host'));
  } catch (error) {
    // Next marks a page that reads the request as rendered per request by throwing; that must reach it.
    unstable_rethrow(error);
    // Outside a request (a script, a test): not the Solo site.
    return false;
  }
}
