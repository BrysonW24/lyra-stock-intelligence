import { AppShell } from '@/components/AppShell';
import { Notice } from '@/components/ScreenKit';
import { EvidenceUnread } from '@/components/tickers/EvidenceCard';
import { EvidenceHead } from '@/components/tickers/EvidenceHead';
import { readEvidenceOnce } from '@/components/tickers/EvidenceOnPage';
import { EvidenceScreen } from '@/components/tickers/EvidenceScreen';
import { PAGE_TITLE } from '@/components/tickers/evidence-words';
import { getDashboardData } from '@/lib/data';

interface EvidencePageProps {
  params: Promise<{ symbol: string }>;
}

const nameOf = async ({ params }: EvidencePageProps) => decodeURIComponent((await params).symbol).toUpperCase();

export async function generateMetadata(props: EvidencePageProps) {
  return { title: `${PAGE_TITLE}: ${await nameOf(props)}` };
}

/** "What Lyra has read", one tap from its card on the stock page: the nine kinds of evidence, each with its source and day or why it is missing. */
export default async function EvidencePage(props: EvidencePageProps) {
  const symbol = await nameOf(props);
  const data = await getDashboardData();
  const signal = data.signals.find((row) => row.symbol.toUpperCase() === symbol);
  // Scanned, but its last price is too old for a row: what Lyra has read of it is still here.
  const late = data.late?.find((name) => name.symbol === symbol);
  // A failed read has no rows either, and is not the same as a name that is not scanned.
  const none =
    data.unavailable ? null
    : data.mode === 'demo' || signal?.sample ? 'Sample data has no evidence behind it.'
    : data.mode !== 'supabase' ? 'This copy of Lyra keeps no evidence.'
    : !signal && !late ? `Lyra does not scan ${symbol}.`
    : null;
  const evidence = data.unavailable ? 'unread' : none === null ? await readEvidenceOnce(symbol) : null;
  return (
    <AppShell data={data}>
      <div className="grid gap-[12px] pb-28 xl:pb-6" data-follows-text data-testid="evidence-screen">
        <EvidenceHead symbol={symbol} companyName={signal?.companyName ?? late?.companyName} />
        {none ? <Notice headline="There is nothing to show here." lines={[none]} /> : evidence === 'unread' ? <EvidenceUnread /> : <EvidenceScreen evidence={evidence} />}
      </div>
    </AppShell>
  );
}
