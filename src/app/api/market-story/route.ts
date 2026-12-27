import { NextResponse } from 'next/server';
import { loadStoryPayload } from '@/lib/market-story/server-load';

export const dynamic = 'force-dynamic';

/** The full story page asks for its pictures with this header. Home's card and Updates do not, and wait for none. */
const PICTURES_HEADER = 'x-story-pictures';

/** The browser still composes the default, model-free story in its own time zone. */
export async function GET(request?: Request) {
  const pictures = request?.headers.get(PICTURES_HEADER) === '1';
  return NextResponse.json(await loadStoryPayload({ pictures }), { headers: { 'Cache-Control': 'no-store' } });
}
