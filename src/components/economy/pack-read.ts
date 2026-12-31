/**
 * The Chart Pack's figures, for its page: what is held already, at once, and the asking itself where one the page needs
 * is missing or was kept. The page draws the first and hands on the second, so every name and link stands before the ABS
 * or the RBA has answered.
 */
import { after } from 'next/server';
import { readable } from '@/components/economy/figure-words';
import { drawnFigures, figuresOf, sectionFigures } from '@/lib/economy/chart-pack-figures';
import { CHART_PACK, type PackSection } from '@/lib/economy/chart-pack-map';
import { economyReadWithin, heldEconomyRead } from '@/lib/economy/held';
import type { EconomyIndicator, EconomyRead } from '@/lib/economy/types';

/** The figure each section is led by, for the list's tiles. */
function leads(read: EconomyRead): (EconomyIndicator | undefined)[] {
  const all = figuresOf(read);
  return CHART_PACK.flatMap((section) => drawnFigures(section).slice(0, 1)).map(({ id }) => all.find((i) => i.id === id));
}

/** What the ABS and the RBA answer in a short time, with the last good figure where they do not. */
async function ask(): Promise<EconomyRead> {
  const { read, rest } = await economyReadWithin();
  if (rest) {
    try {
      after(() => rest);
    } catch {
      // Outside a request (a render in a test) there is no "after": the next view reads the rest.
    }
  }
  return read;
}

/** For one section's charts, or for the list with no section. `asked` is absent when all it needs is held and up to date. */
export async function packRead(section?: PackSection): Promise<{ held: EconomyRead; asked?: Promise<EconomyRead> }> {
  const held = await heldEconomyRead();
  const needed = section ? sectionFigures(section, held) : leads(held);
  return needed.every((figure) => readable(figure) && !figure.kept) ? { held } : { held, asked: ask() };
}
