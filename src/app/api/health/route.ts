import { NextResponse } from 'next/server';
import { readScannerHealth } from './scanner';
import { APP_VERSION, APP_VERSION_DATE } from '@/lib/version';
import { env } from '@/lib/env';
import { cacheBackendStatus } from '@/lib/cache';
import { readStoreUse } from '@/lib/store-use';

export const dynamic = 'force-dynamic';

/**
 * Liveness + build-identity probe for hosting platforms (Coolify healthcheck, uptime
 * monitors) and for verifying a deploy actually shipped the version you think it did.
 * Public and unauthenticated by design; exposes no secrets - `mode` only says whether
 * the Supabase env vars were present at build time (live) or absent (demo).
 */
export async function GET() {
  const live = Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const [cache, cacheUse, scan] = await Promise.all([cacheBackendStatus(), readStoreUse(), readScannerHealth()]);
  return NextResponse.json({
    ok: true,
    version: APP_VERSION,
    versionDate: APP_VERSION_DATE,
    mode: live ? 'live' : 'demo',
    // Verified liveness (best-effort PING, ~800ms bound), not just env-derived selection -
    // this is the only surface where a dead Redis can appear; cache errors are swallowed.
    cache,
    // About how many of the month's requests are used, so a release or a nightly check can warn before they run out.
    cacheUse,
    // When the scanner last finished a run that was not skipped, as before: null in demo or when
    // the run itself could not be read. Whether that run can be trusted is `scan.status`.
    lastScanAt: scan.completedAt,
    scan,
  });
}
