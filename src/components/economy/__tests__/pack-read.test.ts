/** What the Chart Pack's page asks for: nobody when all it needs is held, and the agencies when one is missing or was kept. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packRead } from '@/components/economy/pack-read';
import { JUNE_2026, indicator } from '@/lib/economy/__tests__/fixtures';
import { CHART_PACK } from '@/lib/economy/chart-pack-map';
import { readEconomy } from '@/lib/economy/read';
import { CONTEXT_SERIES } from '@/lib/economy/series';
import type { EconomyRead } from '@/lib/economy/types';

const { heldEconomyRead, economyReadWithin } = vi.hoisted(() => ({ heldEconomyRead: vi.fn(), economyReadWithin: vi.fn() }));
vi.mock('@/lib/economy/held', () => ({ heldEconomyRead, economyReadWithin }));

const inflation = CHART_PACK.find((s) => s.slug === 'australian-inflation')!;
/** The June figures, and a reading for each of the rates and the dollar the fixture leaves out. */
const figures = [...JUNE_2026, ...CONTEXT_SERIES.filter(({ id }) => !JUNE_2026.some((i) => i.id === id)).map(({ id }) => indicator(id, { value: 2, previous: 1.9, period: '2026-09' }))];
const all = readEconomy(figures);
const without = (id: string) => readEconomy(figures.map((i) => (i.id === id ? indicator(id, { provenance: 'unavailable', agency: i.agency }) : i)));
/** The answer the agencies give, and what is held before they do. */
function given(held: EconomyRead, answer: EconomyRead = all) {
  heldEconomyRead.mockResolvedValue(held);
  economyReadWithin.mockResolvedValue({ read: answer });
}

beforeEach(() => { heldEconomyRead.mockReset(); economyReadWithin.mockReset(); });

describe('packRead', () => {
  it('asks nobody when the section\'s figures are held', async () => {
    given(without('unemployment'));
    const { held, asked } = await packRead(inflation);
    expect(held.questions.length).toBeGreaterThan(0);
    expect(asked).toBeUndefined();
    expect(economyReadWithin).not.toHaveBeenCalled();
  });

  it('hands on the asking, without waiting for it, when one is missing', async () => {
    given(without('cpi'));
    const { held, asked } = await packRead(inflation);
    expect(held).not.toBe(all);
    expect(await asked).toBe(all);
  });

  it('asks again for a figure that is only the last one kept', async () => {
    given(readEconomy(figures.map((i) => (i.id === 'cpi' ? { ...i, provenance: 'kept' as const, kept: { readAt: '2026-12-23T01:00:00.000Z' } } : i))));
    expect((await packRead(inflation)).asked).toBeDefined();
  });

  it('for the list, needs only the figure each section is led by', async () => {
    given(without('cpiTrimmed'));
    expect((await packRead()).asked).toBeUndefined();
    // Labour opens on unemployment, not on wages.
    given(without('unemployment'));
    expect((await packRead()).asked).toBeDefined();
  });
});
