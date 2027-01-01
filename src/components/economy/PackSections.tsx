'use client';

import { Action, Notice } from '@/components/ScreenKit';
import { SeriesTiles, type SeriesTile } from '@/components/ScreenKitSeriesTiles';
import { TryAgain } from '@/components/TryAgain';
import { drawnFigures, figuresOf } from '@/lib/economy/chart-pack-figures';
import { CHART_PACK, CHART_PACK_PDF, type PackSection } from '@/lib/economy/chart-pack-map';
import type { EconomyIndicator, EconomyRead } from '@/lib/economy/types';
import { CARD, TitledCard } from './TitledCard';
import { linesSaid } from './economy-lines';
import { tileOf } from './figure-tile';
import { figureName, readable } from './figure-words';
import { drawnIn, sectionHref, shortTitle } from './pack-words';

/** How many tiles stand under "Sections", as economy-chart-pack-v3.html draws them. The rest are under "More sections". */
const FIRST = 4;

/** The figure a section is led by: its first one that was read, or the first with nothing to show, which then says why. While they are being asked for it is the first. */
function leadOf(section: PackSection, indicators: EconomyIndicator[], reading: boolean): EconomyIndicator | undefined {
  const figures = drawnFigures(section).map(({ id }) => indicators.find((i) => i.id === id));
  return (reading ? undefined : figures.find(readable)) ?? figures[0];
}

/**
 * A section as a tile: its name, its lead figure over a three-year line, then which figure that is and how many of the
 * section's charts Lyra draws ("GDP growth · 2 of 4"). The drawing leaves the figure's period out; it is the line under
 * that, since every figure keeps its day.
 */
function sectionTile(section: PackSection, lead: EconomyIndicator | undefined, reading: boolean, today?: string): SeriesTile {
  const counted = `${drawnIn(section)} of ${section.charts.length}`;
  const tile = { name: shortTitle(section), href: sectionHref(section), prefetch: false };
  const first = `${figureName(drawnFigures(section)[0]!.id)} · ${counted}`;
  // Named by its own words until its figure is here. The blank line keeps the room of the period, so the tile does not grow.
  if (reading && !readable(lead)) return { ...tile, reading, note: [first, '\u00a0'] };
  if (!lead) return { ...tile, figure: 'Not read', note: first };
  const { name, figure, values, plain, note = [], said } = tileOf(lead, today, false);
  return { ...tile, figure, values, plain, note: [`${name} · ${counted}`, ...(typeof note === 'string' ? [note] : note)], said: `${section.title}: ${said}, ${counted} charts drawn by Lyra` };
}

/** None of the figures could be read, as economy-chart-pack-v3.html frame 5 draws it. */
function NoneRead() {
  return (
    <div className={`${CARD} grid gap-[12px]`}>
      <Notice kind="trouble" headline="The Chart Pack could not be read just now." lines={["The RBA's own copy still opens."]} />
      <div data-stack className="grid grid-cols-2 gap-[8px]">
        <TryAgain />
        <Action wide quiet external href={CHART_PACK_PDF}>RBA PDF</Action>
      </div>
    </div>
  );
}

/**
 * The sections Lyra draws, each with its lead figure and line, as economy-chart-pack-v3.html frames 1 and 1b draw them.
 * `reading` while the ABS and the RBA are asked: every tile is there and opens its section, with grey shapes where a
 * figure that is not held yet will stand.
 */
export function PackSections({ read, reading = false, today }: { read?: EconomyRead; reading?: boolean; today?: string }) {
  const indicators = read ? figuresOf(read) : [];
  const sections = CHART_PACK.filter((section) => drawnIn(section) > 0).map((section) => ({ section, lead: leadOf(section, indicators, reading) }));
  const leads = sections.map(({ lead }) => lead);
  if (!reading && !leads.some(readable)) return <NoneRead />;
  const kept = !reading && leads.some((lead) => readable(lead) && lead.kept);
  return (
    <>
      {kept ? <Notice headline="Lyra could not refresh every figure." lines={['Each of those shows the day it was read.']} /> : null}
      {[{ title: 'Sections', shown: sections.slice(0, FIRST) }, { title: 'More sections', shown: sections.slice(FIRST) }].map(({ title, shown }, place) => {
        const lines = linesSaid(shown.map(({ lead }) => lead).filter((i) => i !== undefined));
        return (
          <TitledCard
            key={title}
            title={title}
            more={reading && place === 0 ? <span role="status">Reading the latest ABS and RBA figures</span> : lines ? `Lines show ${lines} · charts drawn, of all` : 'Charts drawn, of all'}
          >
            <SeriesTiles label={title} tiles={shown.map(({ section, lead }) => sectionTile(section, lead, reading, today))} />
          </TitledCard>
        );
      })}
      {!reading && !leads.every(readable) ? <TryAgain /> : null}
    </>
  );
}
