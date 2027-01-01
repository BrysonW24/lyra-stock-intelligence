import { AppShell } from '@/components/AppShell';
import { Notice } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { FirstNewestList, FirstNewestQuarter, FirstNewestUnread, NoFirstNewest } from '@/components/tickers/FirstNewest';
import { firstNewestHref } from '@/components/tickers/first-newest-href';
import { PAIRED_NAMES, quarterWords } from '@/components/tickers/first-newest-words';
import { readMoneyOnce } from '@/components/tickers/MoneyOnPage';
import { getDashboardData } from '@/lib/data';
import { givenIn, standingOf } from '@/lib/sec/first-newest';

interface FirstNewestPageProps {
  params: Promise<{ symbol: string }>;
  searchParams?: Promise<{ figure?: string | string[]; quarter?: string | string[] }>;
}

const nameOf = async ({ params }: FirstNewestPageProps) => decodeURIComponent((await params).symbol).toUpperCase();

export async function generateMetadata(props: FirstNewestPageProps) {
  return { title: `First and newest figures for ${await nameOf(props)}` };
}

/**
 * "First and newest" (mockups/figure-first-and-newest-v3.html), opened from "How it makes money": a company's last
 * quarters as first reported, beside the newest figure for each. On a phone an opened quarter is a page of its own, with
 * Back to the list; on a laptop it sits beside the list. The address names the figure and the quarter, never an amount.
 */
export default async function FirstNewestPage(props: FirstNewestPageProps) {
  const symbol = await nameOf(props);
  const [data, query] = await Promise.all([getDashboardData(), props.searchParams]);
  const signal = data.signals.find((row) => row.symbol.toUpperCase() === symbol);
  // Scanned, but its last price is too old for a row: its accounts are still here.
  const late = data.late?.find((name) => name.symbol === symbol);
  // As the stock page: a sample row is not a real company's read, and a name not on the scan has no card to open this from.
  const none =
    data.unavailable ? null
    : data.mode !== 'supabase' || signal?.sample ? 'They come from company accounts, and sample data has none.'
    : !signal && !late ? `Lyra does not scan ${symbol}, so it does not read its accounts.`
    : null;
  const read = data.unavailable || none !== null ? null : await readMoneyOnce(symbol);
  const quarters = read?.state === 'ok' ? read.money?.pairs : undefined;
  const failed = data.unavailable || read?.state === 'failed' || (read?.state === 'ok' && !quarters);
  const given = givenIn(quarters ?? []);
  const measure = given.find((name) => name === query?.figure) ?? given[0];
  const cik = read?.state === 'ok' ? read.cik : null;

  // Only a quarter with a figure opens. With none asked for, a laptop shows the newest one that differs or is not known.
  const opens = measure && quarters ? quarters.filter((quarter) => standingOf(quarter[measure]) !== 'none') : [];
  const asked = opens.find((quarter) => quarter.periodEnd === query?.quarter);
  const opened = asked ?? (measure ? opens.filter((quarter) => standingOf(quarter[measure]) !== 'same').at(-1) : undefined);

  const head = <PageHeader title="First and newest" sub={`${symbol} · as the SEC has them`} backHref={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />;
  return (
    <AppShell data={data}>
      <div className="grid gap-[12px] pb-28 xl:pb-6" data-follows-text data-testid="first-newest-screen">
        {asked && measure ? (
          <>
            <div className="xl:hidden">
              <PageHeader title={quarterWords(asked)} sub={`${symbol} · ${PAIRED_NAMES[measure].toLowerCase()}`} backHref={firstNewestHref(symbol, measure)} backPrefetch={false} />
            </div>
            <div className="max-xl:hidden">{head}</div>
          </>
        ) : head}
        {none !== null ? <Notice headline="There are no figures here." lines={[none]} />
          : failed ? <FirstNewestUnread />
          : !quarters || !measure ? <NoFirstNewest />
          : (
            <div className="grid min-w-0 gap-[12px] xl:grid-cols-2 xl:items-start xl:gap-[24px]">
              <div className={asked ? 'min-w-0 max-xl:hidden' : 'min-w-0'}>
                <FirstNewestList symbol={symbol} quarters={quarters} measure={measure} opened={opened?.periodEnd} />
              </div>
              {opened ? (
                <div className={`grid min-w-0 content-start gap-[12px] ${asked ? '' : 'max-xl:hidden'}`}>
                  <h2 className="text-title font-bold text-ink max-xl:hidden">{quarterWords(opened)}</h2>
                  <FirstNewestQuarter cik={cik} quarters={quarters} quarter={opened} measure={measure} />
                </div>
              ) : null}
            </div>
          )}
      </div>
    </AppShell>
  );
}
