'use client';

import type { Ref } from 'react';
import { Action, SourceLine } from '@/components/ScreenKit';
import { SheetHead } from '@/components/ScreenKitForms';
import { PriceCard, useCloses } from '@/components/radar/OpenedPrice';
import { companyLine } from '@/lib/group-names';
import { noYear } from '@/lib/local-day';
import type { LiveFiling } from '@/lib/sec/filings-live';
import { COUNTED_FROM, filedFigure } from './filed-figure';
import { kindOf } from './filing-kinds';
import { filingTitle } from './filings-words';

/**
 * What the price has done since a filing (explore-filings-v3.html, frame 1b): the move as the big figure, then the
 * daily closes with the day it was filed marked. Public closes, asked for by ticker alone once the filing is open.
 */
export function FiledPrice({ symbol, form, filed, covers }: Pick<LiveFiling, 'symbol' | 'form' | 'filed' | 'covers'>) {
  const closes = useCloses(symbol, true);
  return (
    <PriceCard
      symbol={symbol}
      figure={filedFigure({ filed, form }, closes)}
      closes={closes}
      day={{ date: filed, title: noYear(filed), detail: kindOf({ form, covers }).mark }}
    />
  );
}

/** A filing opened beside its list, as the laptop frame draws it. Its checked summary and what changed in it, where stored, are pages of their own. */
export function OpenedFiling({ filing, group, summary, changes, onBack, view, className = '' }: {
  filing: LiveFiling;
  group?: string;
  /** Where its summary is, when it has one. */
  summary?: string | null;
  /** Where it is set against the report a year before, when it has been. */
  changes?: string | null;
  onBack: () => void;
  view: Ref<HTMLDivElement>;
  className?: string;
}) {
  return (
    <div ref={view} tabIndex={-1} className={`min-w-0 space-y-3 outline-none ${className}`}>
      <SheetHead title={filingTitle(filing.form, filing.covers)} sub={[filing.symbol, companyLine(filing.name, group)].filter(Boolean).join(' · ')} onBack={onBack} />
      <FiledPrice symbol={filing.symbol} form={filing.form} filed={filing.filed} covers={filing.covers} />
      {summary ? <Action quiet wide href={summary}>Read the AI summary</Action> : null}
      {changes ? <Action quiet wide href={changes}>See what changed</Action> : null}
      <Action wide external href={filing.url}>Open on SEC EDGAR</Action>
      <SourceLine source={COUNTED_FROM} />
    </div>
  );
}
