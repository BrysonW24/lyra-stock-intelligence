/**
 * The Lyra themes for the names a run holds, worked out on the server: the written research is far too long to send to
 * the browser. A name's theme is the one Lyra's research files it under, never a guess from the model's own type.
 */
import { themeChipLabel } from '@/lib/small-caps-view';
import { getTheme, getThemeCompanies, getThemes } from '@/lib/world-radar';
import type { EWTheme } from './types';

const themeOf = ({ slug, name }: { slug: string; name: string }): EWTheme => ({ slug, name: name.replace(/\s*&\s*/g, ' and '), label: themeChipLabel(slug, name) });

export interface ThemedNames {
  themes: EWTheme[];
  /** By ticker: the theme's slug, and the company's name as the research has it. */
  names: Record<string, { theme: string; company: string }>;
}

/** Every theme, and every company the research files under one. */
export function themedNames(): ThemedNames {
  return {
    themes: getThemes().map(themeOf),
    names: Object.fromEntries(getThemeCompanies().map(({ symbol, theme, name }) => [symbol, { theme, company: name }])),
  };
}

/** The theme one name is in, for a name opened on its own page. */
export function themeOfName(symbol: string): { theme: EWTheme; company: string } | undefined {
  const company = getThemeCompanies().find((each) => each.symbol === symbol);
  const theme = company && getTheme(company.theme);
  return company && theme ? { theme: themeOf(theme), company: company.name } : undefined;
}
