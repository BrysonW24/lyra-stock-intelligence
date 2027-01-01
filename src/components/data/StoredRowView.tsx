'use client';

import type { Ref } from 'react';
import { LogoTile } from '@/components/LogoTile';
import { Action, ListCard, PlainRow, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { ClosesPrice } from '@/components/radar/OpenedPrice';
import { withWeekday } from '@/lib/local-day';
import { COMPANY_NOT_CHECKED, type IndexNames } from '@/lib/stored-subject';
import { storedFacts, type StoredItem } from './stored-items';

/**
 * One stored row opened, as explore-data-v3.html frame 3 draws it: what it says and its day, the name's price with that
 * day marked on the line, then every stored column with its source, and the company's own page. A theme or an index has
 * no price of its own here, so it opens on its rows.
 */
export function StoredRowView({ item, zone, indexes, onBack, view, className = '' }: { item: StoredItem; zone?: string | null; indexes: IndexNames; onBack: () => void; view: Ref<HTMLDivElement>; className?: string }) {
  const { row, spec, ticker, day } = item;
  const source = typeof row.source_name === 'string' && row.source_name ? row.source_name : null;
  const href = typeof row.source_url === 'string' && row.source_url ? row.source_url : undefined;
  const foot = [row.company_check === 'unread' ? COMPANY_NOT_CHECKED : '', typeof row.market_cap_note === 'string' ? row.market_cap_note : ''].filter(Boolean);
  return (
    <div ref={view} tabIndex={-1} data-follows-text className={`min-w-0 space-y-3 outline-none ${className}`}>
      <PageHeader
        title={item.headline}
        sub={[item.company, day && withWeekday(day)].filter(Boolean).join(' · ') || undefined}
        mark={ticker ? <LogoTile symbol={ticker} name={item.company} /> : undefined}
        onBack={onBack}
      />
      {ticker ? <ClosesPrice symbol={ticker} day={item.mark && day ? { date: day, title: item.mark, detail: withWeekday(day) } : undefined} /> : null}
      <ListCard label="What is stored" foot={foot}>
        {storedFacts(item, zone, indexes).map(({ name, second }) => <PlainRow key={name} tall name={name} second={second} />)}
        {spec.rowProvenance ? (
          <PlainRow tall external name={spec.sourceLabel ?? 'Source'} second={`${source ?? 'Source unspecified'}${href ? '' : ', no link stored'}`} href={href} />
        ) : null}
      </ListCard>
      {ticker ? <Action wide href={`/tickers/${encodeURIComponent(ticker)}`}>{`Open ${ticker}`}</Action> : null}
      <SourceLine words={spec.source} />
    </div>
  );
}
