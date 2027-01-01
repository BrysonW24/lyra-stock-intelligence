'use client';

import type { ReactNode } from 'react';
import { Database } from 'lucide-react';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { Action, EmptyState, ListCard, Notice, PlainRow, SourceLine, TickerRow } from '@/components/ScreenKit';
import { Chips, PageHeader } from '@/components/ScreenKitForms';
import { RowBar } from '@/components/ScreenKitPlan';
import { OPENED_COLUMN, useBeside } from '@/components/radar/Beside';
import { useRowCloses, type RowClosesRead } from '@/components/radar/useRowCloses';
import { onOrOff, useKeptChoice } from '@/components/use-kept-choice';
import { DEFAULT_DAY_ZONE, withWeekday } from '@/lib/local-day';
import type { IndexNames } from '@/lib/stored-subject';
import type { StoredTableData } from '@/lib/stored-tables';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { FreshTables } from './FreshTables';
import { StoredRowView } from './StoredRowView';
import { newestDay, storedCards, storedItems, type Names, type StoredItem } from './stored-items';
import { useOpenedRow } from './useOpenedRow';

const TITLE = 'Stored data';
const SUB = 'What Lyra keeps, and how fresh';

/** One stored row: a company leads with its price and move, a theme or an index with its name. The bar under it is the stored figure. */
function StoredRowLine({ item, largest, prices, picked, onOpen }: { item: StoredItem; largest: number; prices: RowClosesRead['rows']; picked: boolean; onOpen: () => void }) {
  const { bar, ticker } = item;
  const below = bar ? <RowBar share={largest > 0 ? bar.size / largest : 0} tone={bar.tone} /> : undefined;
  // A coming date is under one title with others, so each says its own day.
  const second = item.coming && item.day ? `${item.second} · ${withWeekday(item.day)}` : item.second;
  if (!ticker) return <PlainRow tall chevron name={item.name} second={second} below={below} picked={picked} onClick={onOpen} />;
  const price = prices[ticker]?.price;
  return (
    <TickerRow
      symbol={ticker}
      note={<span className="block text-xs text-ink-3">{second}</span>}
      value={price?.value}
      sub={price?.sub}
      subTone={price?.tone ?? 'flat'}
      below={below}
      picked={picked}
      onOpen={onOpen}
    />
  );
}

/**
 * What Lyra keeps, as explore-data-v3.html draws it: how fresh each of the four tables is on one line of days, then the
 * chosen table's newest day as rows that are their own bar chart. Show older adds the days before it. A row opens to the
 * name's price with its day marked, every stored column and the source: a view of its own on a phone, and beside the
 * list on a laptop. Prices are public closes asked for by ticker once the page is up. `after` follows it all.
 */
export function StoredDataView({ tables, readAt, zone = DEFAULT_DAY_ZONE, names = {}, indexes = {}, after }: {
  tables: StoredTableData[];
  /** When these tables were read (ISO). */
  readAt?: string;
  zone?: string | null;
  names?: Names;
  /** The indexes a market event can be about, by stored code, so a row reads "Taiex" and never "^TWII". */
  indexes?: IndexNames;
  after?: ReactNode;
}) {
  const kept = tables.map((table) => ({ ...table, items: storedItems(table, zone, names, indexes, readAt) }));
  const beside = useBeside();
  // Kept with the page's place in history, so Back from a company's page finds the table and its older days as they
  // were left. An opened row is an entry of its own: the choices are put on it on the next draw.
  const [picked, setPicked] = useKeptChoice<string | null>('data.table', null, (found) => (found === null ? null : tables.find(({ spec }) => spec.table === found)?.spec.table));
  const [older, setOlder] = useKeptChoice('data.older', false, onOrOff);
  // The rows on screen are known only once the open one is, so the hook is given them through this list.
  const shownIds: string[] = [];
  const { opened, open, close, list, view } = useOpenedRow(beside, shownIds);
  const openItem = opened ? kept.flatMap(({ items }) => items).find(({ id }) => id === opened) : undefined;
  // A row reached by its address opens its own table.
  const current = kept.find(({ spec }) => spec.table === (picked ?? openItem?.spec.table)) ?? kept[0];
  const items = current?.items ?? [];
  const prices = useRowCloses(items.flatMap(({ ticker }) => (ticker ? [ticker] : [])));

  const header = (sub: string) => <PageHeader title={TITLE} sub={sub} backHref="/" />;
  const frame = (body: ReactNode) => <div data-follows-text className="mx-auto max-w-3xl space-y-3 pb-28 xl:max-w-none xl:pb-6">{body}{after}</div>;
  if (!current) return frame(header(SUB));

  const chips = (
    <Chips oneRow label="Stored tables" value={current.spec.table}
      onChange={(value) => { setPicked(value); setOlder(false); }}
      options={tables.map(({ spec }) => ({ value: spec.table, label: spec.title }))} />
  );
  if (tables.every(({ unavailable }) => unavailable)) {
    return isSupabaseConfigured() ? frame(
      <>
        {header('Could not load')}
        <Notice kind="trouble" headline="This page did not load." lines={['Nothing is shown rather than something out of date.']} />
        <Action quiet wide onClick={() => window.location.reload()}>Try again</Action>
      </>,
    ) : frame(
      <>
        {header(SUB)}
        {chips}
        <section className="terminal-panel rounded-panel"><EmptyState icon={Database} group="research" line="Solo stores no data" /></section>
        <SourceLine words="These tables fill only on the full site" />
      </>,
    );
  }

  if (openItem && !beside) return <StoredRowView item={openItem} zone={zone} indexes={indexes} onBack={close} view={view} className="mx-auto max-w-3xl pb-28 xl:pb-6" />;

  const { days, newest, coming } = storedCards(items, current.spec.title);
  // Opened by its address, a row from an earlier day is on the list beside it.
  const all = older || (openItem !== undefined && !openItem.coming && openItem.spec.table === current.spec.table && !days.slice(0, newest).flat().some(({ items: rows }) => rows.some(({ id }) => id === openItem.id)));
  const cards = [...(all ? days : days.slice(0, newest)).flat(), ...(coming ? [coming] : [])];
  const shown = cards.flatMap((card) => card.items);
  shownIds.push(...shown.map(({ id }) => id));
  // Whose figures the rows are, named on the view and not only on a press: each row holds its own source.
  const own = current.spec.table === 'fundamental_snapshots' ? [...new Set(current.rows.map((row) => (typeof row.source_name === 'string' ? row.source_name.trim() : '')).filter(Boolean))].sort() : [];
  const priced = shown.some(({ ticker }) => prices.rows[ticker]);
  const words = [current.spec.source, own.length ? `From ${own.join(', ')}` : '', priced ? 'Prices: Yahoo Finance' : ''].filter(Boolean).join(' · ');

  return frame(
    <>
      {header(SUB)}
      {chips}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-[16px]">
        {openItem ? (
          <StoredRowView item={openItem} zone={zone} indexes={indexes} onBack={close} view={view} className={`${OPENED_COLUMN} xl:col-start-2 xl:row-span-2 xl:row-start-1`} />
        ) : (
          <div className="min-w-0 xl:col-start-2 xl:row-start-1">
            <FreshTables readAt={readAt} zone={zone} tables={kept.map(({ spec, unavailable, items: rows }) => ({ spec, unavailable, day: newestDay(rows) }))} />
          </div>
        )}
        <div ref={list} className="min-w-0 space-y-3 xl:col-start-1 xl:row-span-2 xl:row-start-1">
          {current.unavailable ? (
            <Notice kind="trouble" headline="This table cannot be read just now." lines={['Lyra shows nothing rather than guess.']} />
          ) : items.length === 0 ? (
            <Notice headline="Nothing stored here yet." lines={['The job that fills it has not written a row.']} />
          ) : (
            <>
              {cards.map((card) => (
                <ListCard key={card.title} title={card.title} sub={card.bars}>
                  {card.items.map((item, at) => (
                    <StoredRowLine key={`${item.id}-${at}`} item={item} largest={card.largest} prices={prices.rows} picked={item.id === openItem?.id} onOpen={() => open(item.id)} />
                  ))}
                </ListCard>
              ))}
              {prices.status === 'failed' ? <p role="status" className="text-xs text-ink-3">{items.some(({ ticker }) => ticker && prices.rows[ticker]) ? 'Some prices could not be read just now.' : 'Prices could not be read just now.'}</p> : null}
              <RetryPrices again={prices.again} />
              {!all && days.length > newest ? <Action quiet wide onClick={() => setOlder(true)}>Show older</Action> : null}
            </>
          )}
        </div>
        {openItem ? null : (
          <div className="min-w-0 xl:col-start-2 xl:row-start-2">
            <SourceLine words={words} />
          </div>
        )}
      </div>
    </>,
  );
}
