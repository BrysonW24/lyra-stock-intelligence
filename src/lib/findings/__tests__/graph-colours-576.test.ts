/**
 * /graph's colours, as explore-graph-v3.html draws them: a kind's dot seen on the card, and a name read on its own tag.
 * A colour is worked out from the token a kind is given and the stylesheet that gives the token its value, in both themes.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NODE_COLOR, nodeTag } from '@/lib/findings/graph';
import type { EntityType } from '@/lib/findings/types';

const css = readFileSync(path.resolve(__dirname, '../../../styles/lyra-tokens.css'), 'utf8');
const lightAt = css.indexOf(":root[data-theme='light'] {");
const block = { dark: css.slice(0, lightAt), light: css.slice(lightAt) };
type Theme = keyof typeof block;

/** The hex a theme paints for `var(--lyra-…)`. */
const painted = (color: string, theme: Theme): string => {
  const token = /^var\((--lyra-[\w-]+)\)$/.exec(color)?.[1];
  const value = token && new RegExp(`${token}: (#[0-9a-f]{6});`).exec(block[theme])?.[1];
  if (!value) throw new Error(`${color} has no ${theme} value`);
  return value;
};

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const kinds = Object.keys(NODE_COLOR) as EntityType[];

describe.each<[Theme, number]>([['dark', 3], ['light', 4.5]])('graph node colours in the %s theme', (theme, least) => {
  it("draw a company blue, a theme violet, a bottleneck teal and an agency plain, in the kit's own values", () => {
    const drawn = [NODE_COLOR.company, NODE_COLOR.theme, NODE_COLOR.supply_chain_node, NODE_COLOR.government_agency];
    const kit = ['blue', 'pending', 'teal', 'line-strong'].map((name) => `var(--lyra-${name})`);
    expect(drawn.map((color) => painted(color, theme))).toEqual(kit.map((color) => painted(color, theme)));
  });

  // Amber is a caution and green is good, everywhere in the app: no kind of name is either.
  it('are seven, no two alike, none the amber or the green that mean something else', () => {
    const dots = new Set(kinds.map((kind) => painted(NODE_COLOR[kind], theme)));
    expect(dots.size).toBe(7);
    for (const taken of ['accent', 'positive', 'negative']) expect(dots.has(painted(`var(--lyra-${taken})`, theme)), taken).toBe(false);
  });

  it('are seen on the card: a dot by its colour, and the plain ring, which is as quiet as the lines, by the word beside it', () => {
    const card = painted('var(--lyra-panel)', theme);
    for (const kind of kinds) if (kind !== 'government_agency') expect(contrast(painted(NODE_COLOR[kind], theme), card), kind).toBeGreaterThanOrEqual(least);
  });

  it('leave every name readable on its own tag', () => {
    for (const kind of kinds) {
      const tag = nodeTag(kind);
      expect(contrast(painted(tag.words, theme), painted(tag.ground, theme)), kind).toBeGreaterThanOrEqual(4.5);
    }
  });
});
