import type { PackChart, PackSection } from './chart-pack-map';
import type { EconomyIndicator, EconomyRead } from './types';

export const isDrawn = (chart: PackChart) => chart.drawn.length > 0;

/** A figure Lyra draws in a section, and the RBA chart it stands for. */
export type PackFigure = { id: string; chart: PackChart };

/** Every figure Lyra draws in a section, the one it opens on first, then in the RBA's order. */
export function drawnFigures(section: PackSection): PackFigure[] {
  const figures = section.charts.flatMap((chart) => chart.drawn.map((id) => ({ id, chart })));
  return [...figures.filter(({ id }) => id === section.lead), ...figures.filter(({ id }) => id !== section.lead)];
}

/** Every figure in a read, wherever the Economy page puts it. */
export function figuresOf(read: EconomyRead): EconomyIndicator[] {
  return [...read.questions.flatMap((q) => q.indicators), ...read.context];
}

/** The figures one section's charts are drawn from, undefined where the read has none. */
export function sectionFigures(section: PackSection, read: EconomyRead): (EconomyIndicator | undefined)[] {
  const all = figuresOf(read);
  return section.charts.flatMap((chart) => chart.drawn.map((id) => all.find((i) => i.id === id)));
}
