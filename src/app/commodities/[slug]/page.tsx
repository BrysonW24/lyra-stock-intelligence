import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ScreenKitForms';
import { AppShell } from '@/components/AppShell';
import { CommoditiesFailed, CommodityOpened, type ExposedRow } from '@/components/CommoditiesCard';
import { MaterialSides } from '@/components/commodities/MaterialRoles';
import { SentencesText } from '@/components/Sentences';
import { commodityBySlug, MONTHLY_SERIES } from '@/lib/commodities';
import { getDashboardData } from '@/lib/data';
import { formatListingPrice, formatSignedPercent } from '@/lib/format';
import { besideAName, DAY_NOT_KNOWN, moveDayWords, moveSession } from '@/lib/home-words';
import { dayLabel } from '@/lib/local-day';
import { sidesOf } from '@/lib/world/material-roles';
import { companiesExposedTo, scannedCompaniesExposedTo } from '@/lib/value-chain';
import { readCommodityLines } from '@/lib/world/commodity-lines';
import { readCommodityPrices } from '@/lib/world/commodity-prices';
import { readMonthlyPrices } from '@/lib/world/monthly-prices';
import type { SignalRow } from '@/types/scanner';

/** The tab is named for the material: "Copper · Lyra". */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return { title: commodityBySlug(decodeURIComponent(slug))?.name ?? 'Commodities' };
}

/**
 * "+2.0% today", or the day of the price alone where there is no move. A real price whose day is not known says so,
 * and keeps no colour: green or red would still show a move the row does not print.
 */
function moveLine(signal: SignalRow, movePct: number | null): Pick<ExposedRow, 'move' | 'tone'> {
  const session = moveSession(signal);
  if (!signal.sample && !session) return { move: DAY_NOT_KNOWN, tone: 'flat' };
  if (movePct === null) return { move: signal.sample || !session ? undefined : dayLabel(session.day), tone: 'flat' };
  return { move: besideAName(`${formatSignedPercent(movePct)} ${moveDayWords([signal])}`), tone: movePct === 0 ? 'flat' : movePct > 0 ? 'up' : 'down' };
}

/**
 * Each scanned company on a link that uses the material, leading with its price and the move, with the day the move
 * is for, and whose prices they are. A list of samples credits no one; in a list with both, each sample says so.
 */
function exposed(material: string, signals: readonly SignalRow[]): { companies: ExposedRow[]; pricedBy?: string } {
  const signalOf = new Map(signals.map((signal) => [signal.symbol, signal]));
  const listed = scannedCompaniesExposedTo(material, signals);
  const isSample = (symbol: string) => signalOf.get(symbol)?.sample === true;
  const samples = listed.filter((company) => isSample(company.symbol)).length;
  const mixed = samples > 0 && samples < listed.length;
  const companies: ExposedRow[] = listed.map((company) => ({
    symbol: company.symbol,
    company: `${company.name} · ${company.link}${mixed && isSample(company.symbol) ? ' · sample price' : ''}`,
    price: formatListingPrice(company.close, company.symbol),
    ...moveLine(signalOf.get(company.symbol)!, company.movePct),
  }));
  if (samples === listed.length) return { companies };
  return { companies, pricedBy: mixed ? 'Yahoo Finance, except where a row says sample price' : 'Yahoo Finance' };
}

export default async function CommodityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const commodity = commodityBySlug(decodeURIComponent(slug));
  if (!commodity) notFound();
  const [data, read, monthly, lines] = await Promise.all([getDashboardData(), readCommodityPrices(), readMonthlyPrices(), readCommodityLines()]);
  // A material priced by the month does not wait on the recorded closes.
  const failed = read.status === 'failed' && !(commodity.name in MONTHLY_SERIES);

  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] pb-28 xl:pb-6">
        {/* The line under the name is the material's commentary, one sentence to a line. */}
        <PageHeader title={commodity.name} sub={failed ? 'Could not load' : <SentencesText text={commodity.note} />} backHref="/commodities" />
        {/* Read from Lyra's own list, so it stands whether or not the prices loaded. */}
        <MaterialSides sides={sidesOf(commodity.name, companiesExposedTo(commodity.name))} />
        {failed ? (
          <CommoditiesFailed />
        ) : (
          <CommodityOpened
            commodity={commodity}
            price={read.status === 'ok' ? read.prices[commodity.name] : undefined}
            line={lines[commodity.name]}
            daily={read.status === 'ok' ? Object.keys(read.prices).length : 0}
            monthly={monthly}
            {...exposed(commodity.name, data.signals)}
            scanUnread={data.unavailable === true}
          />
        )}
      </div>
    </AppShell>
  );
}
