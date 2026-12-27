import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { TradeLogView } from '@/components/trades/TradeLogView';
import { readOwnNames } from '@/lib/added-names';
import { getDashboardData } from '@/lib/data';
import { companyLine, groupsBySymbol } from '@/lib/group-names';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const metadata = { title: 'Trade log' };

/** The names of companies this reader added themselves and has traded: one they have sold is on no other list. */
async function addedAndTraded(): Promise<{ symbol: string; companyName: string }[]> {
  const client = await createSupabaseServerClient().catch(() => null);
  const user = client ? (await client.auth.getUser().catch(() => null))?.data.user : null;
  if (!client || !user) return [];
  const { data } = await client.from('user_trade_logs').select('symbol').eq('user_id', user.id).limit(1000);
  return (await readOwnNames((data ?? []).map((row) => String(row.symbol)))).map((row) => ({ symbol: row.symbol, companyName: row.company_name ?? row.symbol }));
}

export default async function TradesPage() {
  const data = await getDashboardData();
  // A visitor on Look around has no account log: what they log is kept on their device, as on Solo, with
  // their holdings. Asking the account's log for them would only say "Sign in".
  const solo = data.lookAround === true || !(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
  const groups = groupsBySymbol(data.tickers ?? []);
  const names: Record<string, string> = {};
  for (const { symbol, companyName } of [...(data.signals ?? []), ...(data.tickers ?? []), ...(solo ? [] : await addedAndTraded())]) {
    const line = companyLine(companyName !== symbol ? companyName : null, groups[symbol]);
    if (line && !names[symbol]) names[symbol] = line;
  }

  return (
    <AppShell data={data}>
      <div className="mx-auto max-w-4xl space-y-3 pb-28 xl:pb-6">
        <PageHeader title="Trade log" />
        <TradeLogView solo={solo} names={names} />
      </div>
    </AppShell>
  );
}
