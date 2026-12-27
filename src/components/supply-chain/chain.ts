import { tierWord } from '@/lib/chain-tier';
import { getNode, getNodesForTheme, getTheme, getThemeCompanies, type SupplyChainNode, type Theme, type ThemeCompany } from '@/lib/world-radar';

/**
 * A theme's supply chain as explore-supply-chain-v3.html draws it: every link from demand down to the
 * bottleneck, each with its place, its tier's words, and the tightest marked. Pure: the server page (titles, the
 * unknown link) and the screen both read it. The tightness is the written research's own number.
 */

/** One link of a chain. `place` counts from demand down, 1 first. `tied`: another link shares its top score. */
export type ChainLink = { node: SupplyChainNode; place: number; tier: string; tightest: boolean; tied: boolean };

/** Every link of a theme's chain, from demand down. A tier can hold several links, and each is listed. */
export function chainOf(slug: string): ChainLink[] {
  const nodes = getNodesForTheme(slug);
  const layers = [...new Set(nodes.map((node) => node.layer))].sort((a, b) => a - b);
  // Every link at the top score is the tightest: a tie marks each of them (Defence has two at 85).
  const top = Math.max(...nodes.map((node) => node.bottleneck));
  const tied = nodes.filter((node) => node.bottleneck === top).length > 1;
  return nodes.map((node, index) => {
    const tightest = node.bottleneck === top;
    return { node, place: index + 1, tier: tierWord(layers.indexOf(node.layer)), tightest, tied: tightest && tied };
  });
}

/**
 * The companies at a link, from every theme's research, as the ticker page's value chain matches them: a
 * company filed under another theme can sit at this link (TSMC at Foundries, NVIDIA at Chip designers). One
 * row per company, its record under the link's own theme preferred; this theme's companies come first, then
 * the rest, each in the research's order.
 */
export function companiesAt(id: string, themeSlug: string, every: ThemeCompany[] = getThemeCompanies()): ThemeCompany[] {
  const at = every.filter((company) => company.nodes.includes(id));
  const ordered = [...at.filter((company) => company.theme === themeSlug), ...at.filter((company) => company.theme !== themeSlug)];
  const seen = new Set<string>();
  return ordered.filter((company) => {
    if (seen.has(company.symbol)) return false;
    seen.add(company.symbol);
    return true;
  });
}

/** The companies at a chain's tightest link, or at each of them where they tie, once each. */
export function companiesAtTightest(chain: ChainLink[], themeSlug: string): ThemeCompany[] {
  const at = chain.filter((link) => link.tightest).flatMap((link) => companiesAt(link.node.id, themeSlug));
  return at.filter((company, index) => at.findIndex((other) => other.symbol === company.symbol) === index);
}

/** How tight the chain's links are on average, out of 100, to a whole number as each link is scored. */
export function averageOf(chain: ChainLink[]): number {
  return Math.round(chain.reduce((sum, link) => sum + link.node.bottleneck, 0) / chain.length);
}

/** An opened link: the link, its chain, its theme and the companies at it. Undefined for an id no chain has. */
export function linkPage(id: string): { link: ChainLink; chain: ChainLink[]; theme: Theme; companies: ThemeCompany[] } | undefined {
  const node = getNode(id);
  const theme = node ? getTheme(node.theme) : undefined;
  const chain = theme ? chainOf(theme.slug) : [];
  const link = chain.find((each) => each.node.id === id);
  if (!theme || !link) return undefined;
  return { link, chain, theme, companies: companiesAt(id, theme.slug) };
}

/** A theme's chain. A link opened from outside Lyra goes back here. */
export const chainHref = (slug: string) => `/supply-chain?theme=${slug}`;

/** One link's own screen. */
export const linkHref = (id: string) => `/supply-chain/${id}`;

/** How to read the chain, with this theme's thesis: the source line's How it works. */
export const readingHref = (slug: string) => `/supply-chain/how-to-read?theme=${slug}`;

/** A risk as a sentence: the research writes them without a full stop. */
export function asSentence(words: string): string {
  const said = words.trim();
  return /[.!?]$/.test(said) ? said : `${said}.`;
}
