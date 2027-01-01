/**
 * An economy figure as a tile: on Australian Economy, and leading its section in the Chart Pack. Both say it the same way.
 */
import type { SeriesTile } from '@/components/ScreenKitSeriesTiles';
import { dayMonth, keptWords } from '@/components/economy/economy-format';
import type { EconomyIndicator } from '@/lib/economy/types';
import { smallLine } from './economy-lines';
import { drawnAmount, drawnName, labelOf, readable, shortLabel, tileNote, when } from './figure-words';

/** A figure's own page, where it opens on a phone (explore-economy-v3.html frame 2). */
export const figureHref = (id: string) => `/economy/${id}`;

/** Why there is no figure, as explore-economy-v3.html frame 3 says it: "RBA table, tried 13 Dec". A failed fetch is never cached, so it was this visit. */
export function unavailableReason(i: EconomyIndicator, today?: string) {
  if (i.id === 'realWages') return 'No matching wages and prices';
  // The RBA publishes each series in a statistical table; the ABS answers figure by figure.
  return `${i.agency} ${i.agency === 'RBA' ? 'table' : 'figure'}${today ? `, tried ${dayMonth(today)}` : ' did not load'}`;
}

export const unstopped = (words: string) => words.replace(/\.$/, '');

/** The tile quotes the dollar to two places, as drawn ("US$0.68"); its detail keeps the RBA's four. */
const tileAmount = (i: EconomyIndicator) => (i.unit === 'usd' ? `US$${i.value.toFixed(2)}` : drawnAmount(i));

/**
 * One figure as a tile, as explore-economy-v3.html draws it: its name, the figure, a grey three-year line and its period.
 * What it moved by is one tap down, on the opened figure. A kept figure has no line, which would say it moved: it has
 * the day it was read, and a newer release that was due since. The whole of it is said to a screen reader.
 */
export function tileOf(i: EconomyIndicator, today: string | undefined, picked: boolean): SeriesTile {
  const tile = { href: figureHref(i.id), prefetch: false, picked };
  if (!readable(i)) {
    const reason = unavailableReason(i, today);
    return { ...tile, name: labelOf(i), figure: 'Not read', note: reason, said: `${labelOf(i)} Not read, ${reason}` };
  }
  const name = drawnName(i);
  const figure = tileAmount(i);
  const kept = keptWords(i);
  if (kept.length) {
    // The first of the kept words is said once, by the notice over the tiles: it could not be refreshed, or came through the RBA.
    const read = kept.filter((line) => /^(Last read|Read) /.test(line) || / figure is not here yet\.$| was due /.test(line));
    return { ...tile, name, figure, note: [tileNote(i, today), ...read.map(unstopped)], said: `${name} ${[figure, when(i), ...kept.map(unstopped)].join(', ')}` };
  }
  const line = smallLine(i);
  return {
    ...tile,
    name,
    figure,
    plain: true,
    values: line.length ? line.map((point) => point.value) : undefined,
    note: tileNote(i, today),
    said: `${name} ${[figure, when(i), line.length ? `line from ${shortLabel(line[0]!.period)}` : ''].filter(Boolean).join(', ')}`,
  };
}
