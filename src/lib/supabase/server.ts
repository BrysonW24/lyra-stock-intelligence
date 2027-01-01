import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { fetchWithReadLimit } from './read-limit';

/**
 * Catch the silent split where the worker fills the DB (unprefixed SUPABASE_URL set) but the
 * app serves demo because the browser-readable NEXT_PUBLIC_SUPABASE_URL is missing. The browser
 * client can ONLY read NEXT_PUBLIC_* - so this must be set in the deploy env regardless. We warn
 * once at module load rather than fail silently.
 */
if (process.env.SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_URL) {
  console.warn(
    '[supabase] SUPABASE_URL is set but NEXT_PUBLIC_SUPABASE_URL is NOT - the browser will run in DEMO mode. ' +
      'Set NEXT_PUBLIC_SUPABASE_URL (+ NEXT_PUBLIC_SUPABASE_ANON_KEY) in the deploy env to serve live data.',
  );
}

/**
 * Server Supabase client (anon key + the request's auth cookies). RLS applies, so
 * queries automatically return only the signed-in user's private rows. Returns null
 * when Supabase isn't configured (demo mode). Falls back to the unprefixed SUPABASE_URL
 * for the URL (the service client already does this) so server routes still work if only
 * the public URL var is missing; the anon key remains required.
 *
 * It never empties the saved sign-in. The sign-in library would, when a renewal is turned away for too many requests,
 * and a page or route must not sign someone out for that. A sign-in the service clearly refuses is emptied by the
 * middleware, which runs before every page and route, and signing out empties it itself (lib/auth/sign-out.ts).
 */
export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;

  // Asked for before anything a page shares: Next refuses it inside a read kept for everyone, and must go on doing so.
  const cookieStore = await cookies();

  const client = readersClient(url, key, cookieStore);
  const page = onePage();
  return page === onePage() ? askingOnce(client, page) : client;
}

type ReadersClient = ReturnType<typeof readersClient>;

/**
 * What one page shares while it is drawn. React gives a page the same object each time, and gives a route, an action or
 * a script a new one each time: those may sign someone in or out part way, so there nothing is shared.
 */
const onePage = cache((): PageShare => ({}));

interface PageShare {
  whoIsSignedIn?: ReturnType<ReadersClient['auth']['getUser']>;
}

/**
 * A page asks who is signed in about ten times over. The answer cannot change while it is drawn, so it is asked once.
 * Only the answer is shared: each part still reads with a client of its own.
 */
function askingOnce(client: ReadersClient, page: PageShare): ReadersClient {
  const ask = client.auth.getUser.bind(client.auth);
  client.auth.getUser = (jwt?: string) => {
    if (jwt) return ask(jwt);
    if (page.whoIsSignedIn) return page.whoIsSignedIn;
    const asked = ask();
    page.whoIsSignedIn = asked;
    // One that failed is not the page's answer: the next part to ask asks again, as each part always did.
    const forget = () => {
      if (page.whoIsSignedIn === asked) page.whoIsSignedIn = undefined;
    };
    asked.then(({ error }) => {
      if (error) forget();
    }, forget);
    return asked;
  };
  return client;
}

function readersClient(url: string, key: string, cookieStore: Awaited<ReturnType<typeof cookies>>) {
  return createServerClient(url, key, {
    global: { fetch: fetchWithReadLimit },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        if (cookiesToSet.every(({ value }) => value === '')) return;
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component where cookies are read-only - middleware
          // refreshes the session instead, so this is safe to ignore.
        }
      },
    },
  });
}

/**
 * The anon key and no sign-in, for reading public rows after a reply has gone. The client above could renew the
 * reader's sign-in then, with no reply left to carry the new one back.
 */
export function createSupabasePublicClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { global: { fetch: fetchWithReadLimit }, auth: { persistSession: false, autoRefreshToken: false } });
}

/** Convenience: the current authenticated user (or null). */
export async function getSessionUser() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

/**
 * Server-only service client for backend-owned global writes such as adding a newly quoted ticker
 * to stock_tickers before inserting a user-owned portfolio row. Never return this to the browser.
 */
export function createSupabaseServiceClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
