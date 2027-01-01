import { PlaceMark, PlaceKey } from '@/components/places/PlaceMark';
import { HorizonSwitch, PlacesFailed } from '@/components/places/PlaceSwitch';
import type { PlacesRead } from '@/components/places/usePlaces';
import { PLACE_TITLE, missingText, notRead, placeHeading, placeText, readText } from '@/components/places/words';
import { seriesLook, type SeriesSlot } from '@/components/ScreenKitCharts';
import { TickerLogo } from '@/components/TickerLogo';
import { HORIZON } from '@/components/tickers/evidence-words';
import { panelClass } from '@/lib/ui';

const NOT_PLACED = 'Not placed yet';
type Name = { symbol: string; companyName: string; /** The colour of its line, where a chart is drawn. */ slot?: SeriesSlot };

/**
 * Each chosen name's place on all nine kinds of evidence, with what was read for it and what was not: one block a name, and
 * from 1280 one column a name. In the order the names are in, which a place never changes.
 */
export function ComparePlaces({ names, read }: { names: readonly Name[]; read: PlacesRead }) {
  const { state, places, view } = read;
  if (state === 'none') return null;
  if (state === 'failed') return <PlacesFailed kept="The scores are still here." />;
  const rows = names.map((name) => {
    const company = places?.companies[name.symbol];
    const reading = readText(company, view);
    return {
      ...name,
      company,
      place: !places ? null : placeText(places, name.symbol, view) ?? NOT_PLACED,
      // A sentence of its own here, so its first letter is a capital.
      reading: reading && reading.charAt(0).toUpperCase() + reading.slice(1),
    };
  });
  const cell = 'px-[8px] py-[12px] text-right align-top';
  const head = 'sticky left-0 bg-panel py-[12px] pr-[12px] text-left align-top font-normal text-ink-2';
  return (
    <section aria-label={PLACE_TITLE} aria-busy={state === 'waiting' || undefined} data-compare-places className={`${panelClass} min-w-0 p-[16px]`}>
      <h2 className="text-body font-[650] text-ink">{PLACE_TITLE}</h2>
      <div className="mt-[8px] grid gap-[8px] xl:max-w-[360px]"><HorizonSwitch read={read} /></div>
      <div className="mt-[8px] text-small text-ink-3">
        <p>{`Place ${HORIZON[view].under}.`}</p>
        <p>The same nine kinds, weighed three ways.</p>
      </div>

      <ul aria-label="Place of each name" className="mt-[8px] xl:hidden">
        {rows.map(({ symbol, companyName, slot, company, place, reading }) => (
          <li key={symbol} className="grid min-h-[108px] content-start gap-[6px] border-t border-line py-[12px]">
            <span className="flex items-center gap-[8px]">
              {slot !== undefined ? <span aria-hidden className={`h-[8px] w-[8px] shrink-0 rounded-full ${seriesLook(slot).bg}`} /> : null}
              <TickerLogo symbol={symbol} companyName={companyName} size={36} drawn />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold text-ink">{symbol}</span>
                <span className="block break-words text-xs text-ink-3">{companyName}</span>
              </span>
              {place ? <b className="shrink-0 text-right text-body font-[650] tabular-nums text-ink">{place}</b> : null}
            </span>
            {company ? (
              <>
                <span className="flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-small tabular-nums text-ink-2"><PlaceMark missing={company.missing} size="large" /> {reading}</span>
                <span className="block text-small text-ink-2">{missingText(company)}</span>
              </>
            ) : null}
          </li>
        ))}
      </ul>

      <div className="mt-[8px] hidden overflow-x-auto xl:block">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{`${names.map(({ symbol }) => symbol).join(', ')}: place ${HORIZON[view].under}`}</caption>
          <thead>
            <tr>
              <td className="sticky left-0 bg-panel" />
              {rows.map(({ symbol }) => <th key={symbol} scope="col" className="min-w-[112px] px-[8px] py-[8px] text-right text-base font-semibold text-ink">{symbol}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-line">
              <th scope="row" className={head}>{placeHeading(view)}</th>
              {rows.map(({ symbol, place }) => <td key={symbol} className={`${cell} font-semibold tabular-nums text-ink`}>{place ?? ''}</td>)}
            </tr>
            <tr className="border-t border-line">
              <th scope="row" className={head}>Evidence read</th>
              {rows.map(({ symbol, company, reading }) => (
                <td key={symbol} className={`${cell} tabular-nums text-ink-2`}>
                  {company ? <span className="inline-grid justify-items-end gap-[4px]"><PlaceMark missing={company.missing} /> {reading?.replace(/ read$/, '')}</span> : places ? '-' : null}
                </td>
              ))}
            </tr>
            <tr className="border-t border-line">
              <th scope="row" className={head}>Not read yet</th>
              {rows.map(({ symbol, company }) => <td key={symbol} className={`${cell} text-small text-ink-2`}>{company ? notRead(company) : places ? '-' : null}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-[8px] border-t border-line pt-[12px] xl:border-t-0 xl:pt-0"><PlaceKey /></div>
    </section>
  );
}
