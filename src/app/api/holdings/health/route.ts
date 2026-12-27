import { after, type NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/api/ai-guard';
import { readTickerList } from '@/lib/api/ticker-list';
import { holdingHealth } from '@/lib/sec/holding-health';
import { rateLimitShared } from '@/lib/ratelimit';
import { isRetired } from '@/lib/retired-symbols';
import { keptCompanies, refreshCompanies } from '@/lib/sec/read';
import { nextSaveDay, savedAccountsOn, willBeSaved } from '@/lib/sec/saved-accounts';

/** The read after the answer may meet four slow companies in a row. */
export const maxDuration = 60;

/**
 * The yearly health checks by ticker: `POST { symbols: ["NVDA", "CBA.AX"] }`. Public company accounts only. Symbols
 * travel in the body, not the address, and nothing else is read from the request. It answers from what Lyra has kept,
 * then reads a few of the missing ones for the next view. A retired symbol may now be another company, so it is left out.
 * While the accounts are the ones saved each morning (lib/sec/saved-accounts.ts) it asks the SEC for nothing, and says of
 * a company with none yet which day they are due.
 */
export async function POST(request: NextRequest) {
  const rl = await rateLimitShared(`ip:${clientIp(request)}`, { scope: 'holding-health', capacity: 20, windowMs: 60_000 });
  if (!rl.allowed) return NextResponse.json({ error: 'Too many lookups - wait a moment.' }, { status: 429 });

  const { tooLarge, symbols } = await readTickerList(request);
  if (tooLarge) return NextResponse.json({ error: 'That is too many names to look up at once.' }, { status: 413 });

  const retired = await Promise.all(symbols.map(isRetired));
  const asked = symbols.filter((_, index) => !retired[index]);
  const saved = savedAccountsOn();
  const kept = await keptCompanies(asked).catch(() => null);
  if (!kept) return NextResponse.json({ error: 'The accounts did not load. Try again in a minute.' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  // Without this list the card still says that none are saved, and promises no day.
  const coming = saved ? await willBeSaved(asked.filter((symbol) => kept[symbol] === undefined)).catch(() => new Set<string>()) : new Set<string>();
  const due = nextSaveDay(new Date());
  if (!saved) after(() => refreshCompanies(asked).catch(() => undefined));
  return NextResponse.json({ health: Object.fromEntries(asked.map((symbol) => [symbol, holdingHealth(symbol, kept[symbol], saved, coming.has(symbol) ? due : undefined)])) }, { headers: { 'cache-control': 'private, no-store' } });
}
