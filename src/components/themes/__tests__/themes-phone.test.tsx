// @vitest-environment jsdom
/**
 * /themes and a theme dossier on a phone (row 512, V5-047): desktop cards shrunk to fit, with 9px
 * labels and names cut short between 640 and 768px. This reads the rendered screens: no text under
 * 12px, nothing cut short, every control a 44px target.
 */
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeDossier } from '@/components/themes/ThemeDossier';
import { ThemeRadar } from '@/components/themes/ThemeRadar';
import type { ThemesDay } from '@/components/themes/day';
import { demoDashboardData } from '@/lib/demo-data';
import { capitalEventSource, crowdingWord, getCapitalEvents, getInvestorsForTheme, getNodesForTheme, getThemeCompanies, getThemes, newsWord, scoreThemeCompanies, STATE_WORDS } from '@/lib/world-radar';
import { writtenDay } from '@/lib/local-day';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';
import { knownScores } from '@/lib/score-words';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/themes', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({
  default: ({ href, children, className, title }: { href: string; children: ReactNode; className?: string; title?: string }) => (
    <a href={href} className={className} title={title}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  // A fresh visit: what was open is kept with the page's place in the history.
  window.history.replaceState(null, '');
  installMemoryStorage();
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const momentum = knownScores(demoDashboardData.signals);

/** The stage word explore-themes.html writes for each stage the research gives a theme. */
const STAGE: Record<string, string> = { early: 'Early', emerging: 'Early', accelerating: 'Scaling', crowded: 'Mature', 'bubble-risk': 'Bubble risk', cooling: 'Cooling' };

const DAY: ThemesDay = { day: '2026-12-24', themes: Object.fromEntries(getThemes().map(({ slug }, at) => [slug, { move: at % 2 ? 1.9 : -1.2, line: [0, 1, at % 2 ? 4 : -4], counted: getThemeCompanies(slug).length }])) };
/** The themes list as the page builds it, with its prices in. */
async function radar() {
  const view = render(<div />);
  await act(async () => view.rerender(<ThemeRadar themes={getThemes()} day={Promise.resolve(DAY)} newest={getCapitalEvents().slice(0, 8)} />));
  return view;
}
/** One theme's dossier as its page builds it, with every closed row opened. */
function dossier(slug: string) {
  const theme = getThemes().find((t) => t.slug === slug);
  if (!theme) throw new Error(`no theme ${slug}`);
  const companies = scoreThemeCompanies(slug, momentum);
  const symbols = new Set(companies.map((c) => c.symbol));
  const investors = getInvestorsForTheme(slug).filter((investor) => investor.moves.some((move) => symbols.has(move.symbol)));
  const view = render(<ThemeDossier theme={theme} nodes={getNodesForTheme(slug)} companies={companies} events={getCapitalEvents(slug)} investors={investors} />);
  return view;
}
/** Open the first closed row of each kind, so what a tap shows is checked too. */
function openRows(root: Element) {
  const closed = [...root.querySelectorAll('button[aria-expanded="false"]')];
  if (closed[0]) fireEvent.click(closed[0]);
  const stillClosed = [...root.querySelectorAll('button[aria-expanded="false"]')];
  if (stillClosed.length > 0) fireEvent.click(stillClosed[stillClosed.length - 1]);
}

const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
/** Not drawn on a phone: `hidden`, with nothing that shows it again below 768px. */
function hiddenOnPhone(el: Element): boolean {
  for (let at: Element | null = el; at; at = at.parentElement) {
    const classes = classesOf(at);
    if (classes.includes('hidden') && !classes.some((cls) => /^sm:(block|flex|grid|inline|inline-flex|inline-block|table-cell)$/.test(cls))) return true;
  }
  return false;
}
/** Font size in px on a phone, from the size classes an element carries. The page font is 15px. */
const SIZES: Record<string, number> = { xs: 12, sm: 13.125, base: 15, lg: 16.875, xl: 18.75, '2xl': 22.5 };
function phoneSize(el: Element): number | null {
  const classes = classesOf(el);
  const phone = classes.map((cls) => cls.match(/^max-md:text-(xs|sm|base|lg|xl|2xl)$/)).find(Boolean);
  if (phone) return SIZES[phone[1]];
  for (const cls of classes) {
    const px = cls.match(/^text-\[(\d+(?:\.\d+)?)px\]$/);
    if (px) return Number(px[1]);
    const named = cls.match(/^text-(xs|sm|base|lg|xl|2xl)$/);
    if (named) return SIZES[named[1]];
  }
  return null;
}
/** Every piece of text under `root` that would paint under 12px on a phone, as "words (size)". */
function textUnder12(root: Element): string[] {
  const small: string[] = [];
  for (const el of root.querySelectorAll('*')) {
    const words = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent?.trim() ?? '').join(' ').trim();
    if (!words || hiddenOnPhone(el)) continue;
    let size: number | null = null;
    for (let at: Element | null = el; at && size === null; at = at.parentElement) size = phoneSize(at);
    if (size !== null && size < 12) small.push(`${words} (${size}px)`);
  }
  return small;
}
// 44px or more: the kit's 52px row is one too, as models-floor and models-taps-uplift count it.
const TARGET = ['max-md:min-h-11', 'max-md:h-11', 'min-h-11', 'min-h-[44px]', 'h-11', 'min-h-[52px]'];

const cutShort = (root: Element) =>
  [...root.querySelectorAll('*')]
    .filter((el) => !hiddenOnPhone(el) && classesOf(el).some((cls) => cls === 'truncate' || cls === 'sm:truncate' || /^line-clamp-\d$/.test(cls)))
    .map((el) => el.textContent);
const smallTargets = (root: Element) =>
  [...root.querySelectorAll('button, a[href], summary')]
    .filter((el) => !hiddenOnPhone(el) && !classesOf(el).some((cls) => TARGET.includes(cls)))
    .map((el) => el.textContent?.trim().slice(0, 40) || el.getAttribute('aria-label'));
const slugs = getThemes().map((t) => t.slug);

describe('/themes on a phone', () => {
  it('has no text under 12px, cuts nothing short, and every theme card is a 44px target', async () => {
    const { container } = await radar();
    expect(container.querySelectorAll('a[href^="/themes/"]').length).toBe(slugs.length);
    expect(textUnder12(container)).toEqual([]);
    expect(container.querySelectorAll('a[href^="/themes/"] .text-small').length).toBeGreaterThanOrEqual(slugs.length);
    expect(cutShort(container)).toEqual([]);
    expect(smallTargets(container)).toEqual([]);
  });
});

describe('a theme dossier on a phone', () => {
  it.each(slugs.slice(0, 3))('%s: no text under 12px, nothing cut short, 44px rows, closed or open', (slug) => {
    const { container } = dossier(slug);
    expect(container.querySelectorAll('button[aria-expanded]').length).toBeGreaterThan(1);
    expect(textUnder12(container)).toEqual([]);
    openRows(container);
    expect(container.querySelectorAll('button[aria-expanded="true"]').length).toBeGreaterThan(0);
    expect(textUnder12(container)).toEqual([]);
    expect(cutShort(container)).toEqual([]);
    expect(smallTargets(container)).toEqual([]);
  });
});

describe('labels and names that must fit on a phone', () => {
  it('shows one figure per tile, its move and never a score, and keeps all six readings on the opened theme', async () => {
    const { container } = await radar();
    const tiles = [...container.querySelectorAll('a[href^="/themes/"]')];
    expect(tiles).toHaveLength(slugs.length);
    for (const tile of tiles) {
      const figures = tile.querySelectorAll('.tabular-nums');
      expect(figures).toHaveLength(1);
      expect(figures[0]!.textContent).toMatch(/^[+-]\d+\.\d%$/);
      expect(tile.querySelector('.grid-cols-3')).toBeNull();
    }
    const opened = dossier('agi-infrastructure');
    for (const label of ['Price momentum', 'Capital going in', 'Policy support', 'Room for small companies', 'Crowding', 'News']) {
      expect(opened.container.textContent).toContain(label);
    }
    expect(opened.container.querySelector('a[href="/supply-chain?theme=agi-infrastructure"]')).toBeTruthy();
  });

  it('shows four readings one to a row, each over its own bar, and gives a company name its own line', () => {
    const view = dossier('agi-infrastructure');
    const { container } = view;
    // explore-themes.html "How it scores": the name and its reading on one line, the bar under them.
    const rows = within(view.getByRole('region', { name: 'How it scores' })).getAllByRole('listitem');
    expect(rows.map((row) => row.firstElementChild?.firstElementChild?.textContent)).toEqual(['Price momentum', 'Capital going in', 'Policy support', 'Room for small companies']);
    for (const row of rows) expect(row.querySelectorAll(':scope > [aria-hidden]')).toHaveLength(1);
    const names = [...container.querySelectorAll('button[aria-expanded] [data-company]')];
    expect(names.length).toBeGreaterThan(2);
    for (const name of names) {
      // Row 612: the name wraps at every width; it is never cut. It has the line under the ticker to itself.
      expect(classesOf(name).some((cls) => /truncate|line-clamp/.test(cls))).toBe(false);
      expect(classesOf(name)).toContain('block');
      expect(classesOf(name)).toContain('break-words');
    }
  });

  it('keeps the words for a screen reader out of the box that shows a reading, so the reading fits it', () => {
    // The browser check measures every box that has words of its own, hidden words inside it included
    // (tests/e2e/label-fit.ts). "90, 90 of 100" in the box of "90" measured 93px in 18px.
    const view = dossier('agi-infrastructure');
    const rows = within(view.getByRole('region', { name: 'How it scores' })).getAllByRole('listitem');
    const ownWords = (el: Element) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim());
    for (const row of rows) {
      const hidden = [...row.querySelectorAll('.sr-only')];
      expect(hidden.length).toBe(1);
      for (const el of hidden) expect(ownWords(el.parentElement as Element), row.textContent ?? '').toBe(false);
    }
    // The row still reads in order: the name, the reading, then the bar in words.
    expect(rows[0].textContent).toBe(`Price momentum${getThemes().find((t) => t.slug === 'agi-infrastructure')!.momentum}, ${getThemes().find((t) => t.slug === 'agi-infrastructure')!.momentum} of 100`);
  });

  it('says when the scores were written wherever they are shown (V4-061)', () => {
    // No score is on the list's tiles now: they are under How it scores, which dates them and says out of what.
    const view = dossier(slugs[0]);
    const card = view.getByRole('region', { name: 'How it scores' });
    expect(within(card).getByText(`Research scores, written ${RESEARCH_AS_OF}`)).toBeTruthy();
    for (const row of within(card).getAllByRole('listitem')) expect(row.textContent).toMatch(/, \d+ of 100$/);
  });

  it('the opened theme gives the same date and the scale, in its help, as the render draws no note', () => {
    const view = dossier(slugs[0]);
    fireEvent.click(view.getByRole('button', { name: 'What the theme scores mean' }));
    expect(document.body.textContent).toContain(`These research scores run from 0 to 100 and were written up to ${RESEARCH_AS_OF}.`);
  });

  it('says what every stage word on the page means in the same help, now that Home gives the leading theme only', () => {
    const view = dossier(slugs[0]);
    fireEvent.click(view.getByRole('button', { name: 'What the theme scores mean' }));
    // The help explains the words a reader sees under a theme's name: the render's three, and the two no theme carries today.
    for (const [term, what] of [
      ['Early', 'The theme is taking shape: the first signs of adoption or investment are visible, and evidence is still limited.'],
      ['Scaling', 'Evidence of adoption and investment is building.'],
      ['Mature', 'Many investors already favour the theme, leaving it more exposed if sentiment turns.'],
      ['Bubble risk', 'Expectations may have run ahead of the evidence.'],
      ['Cooling', 'Interest and investment are slowing.'],
    ]) {
      expect(document.body.textContent).toContain(what);
      expect(within(document.body).getAllByText(term).length).toBeGreaterThan(0);
    }
    // Every word a theme row can show is one of the words explained.
    for (const t of getThemes()) expect(['Early', 'Scaling', 'Mature', 'Bubble risk', 'Cooling']).toContain(STAGE[t.maturity]);
  });
});

it('lists every theme by the selected reading with no tap, so none is hidden in any order', () => {
  const themes = getThemes();
  const view = render(<ThemeRadar themes={themes} />);
  const paths = () => [...view.container.querySelectorAll('a[href^="/themes/"]')].map((a) => a.getAttribute('href'));
  for (const [button, compare] of [
    ['Highest score', (a, b) => b.confidence - a.confidence],
    ['Most capital', (a, b) => b.capitalFlow - a.capitalFlow],
    ['Least crowded', (a, b) => a.crowdingRisk - b.crowdingRisk],
  ] as [string, (a: typeof themes[number], b: typeof themes[number]) => number][]) {
    fireEvent.click(view.getByRole('button', { name: button }));
    expect(paths()).toEqual([...themes].sort(compare).map((t) => `/themes/${t.slug}`));
    // Cybersecurity is eighth by capital and tenth by crowding: it is on the first view all the same.
    expect(view.getByRole('link', { name: /^Cybersecurity/ }).getAttribute('href')).toBe('/themes/cybersecurity');
  }
  expect(view.queryByRole('button', { name: /^Show all/ })).toBeNull();
});

it('renders compact US amounts without a trailing decimal on whole millions', () => {
  const [event] = getCapitalEvents();
  const newest = [350, 350.5].map((amountUsdM) => ({ ...event, id: String(amountUsdM), amountUsdM }));
  const view = render(<ThemeRadar themes={getThemes()} newest={newest} />);
  expect(view.getByText('US$350M')).toBeTruthy();
  expect(view.getByText('US$350.5M')).toBeTruthy();
});

describe('/themes as explore-themes.html draws it', () => {
  it('writes a theme\'s count of companies in plain words under its line, and says its stage by a dot the key names, in the render\'s three stage words', async () => {
    const view = await radar();
    const { container } = view;
    const colour = (el: Element) => /bg-series-\d+/.exec(el.querySelector('.rounded-full')!.getAttribute('class') ?? '')?.[0];
    const keys = new Map(within(view.getByRole('list', { name: 'What a dot means' })).getAllByRole('listitem').map((key) => [key.textContent, colour(key)]));
    expect([...keys.keys()].sort()).toEqual([...new Set(getThemes().map((t) => STAGE[t.maturity]))].sort());
    const rows = [...container.querySelectorAll<HTMLAnchorElement>('a[href^="/themes/"]')];
    expect(rows).toHaveLength(getThemes().length);
    for (const row of rows) {
      const t = getThemes().find((x) => `/themes/${x.slug}` === row.getAttribute('href'))!;
      const count = getThemeCompanies(t.slug).length;
      expect(colour(row), t.slug).toBe(keys.get(STAGE[t.maturity]!));
      const line = within(row).getByText(`${count} ${count === 1 ? 'company' : 'companies'}`);
      // One line of words, with no tag inside it.
      expect(line.children).toHaveLength(0);
      expect(line.className).not.toMatch(/\bborder\b|\bbg-/);
    }
    // The research's own words for a stage are not on the list.
    expect(rows.map((row) => row.textContent).join(' ')).not.toMatch(/accelerating|crowded|emerging/i);
  });

  it('says which themes have a page checked since the research was written, a line for each day', () => {
    const themes = getThemes().slice(0, 3);
    const [a, b, c] = themes as [(typeof themes)[0], (typeof themes)[0], (typeof themes)[0]];
    const words = (name: string) => name.replace(/\s*&\s*/g, ' and ');
    const view = render(<ThemeRadar themes={themes} checked={{ [a.slug]: '2026-12-25', [b.slug]: '2026-12-25', [c.slug]: '2026-12-30' }} />);
    expect(view.getByText(`${words(a.name)} and ${words(b.name)} have newer pages, with sources checked 25 Dec 2026.`)).toBeTruthy();
    expect(view.getByText(`${words(c.name)} has a newer page, with sources checked 30 Dec 2026.`)).toBeTruthy();
    cleanup();
    expect(render(<ThemeRadar themes={themes} />).queryByText(/newer page/)).toBeNull();
  });

  it('opens on the count in words and the dated notice, with the score help one tap deeper, by How it scores', () => {
    const themes = getThemes();
    const three = render(<ThemeRadar themes={themes.slice(0, 3)} />);
    expect(three.getByRole('heading', { name: 'All three themes' })).toBeTruthy();
    expect(three.getByText(`Written research to ${RESEARCH_AS_OF}`)).toBeTruthy();
    expect(three.getByText('The themes are not a live feed.')).toBeTruthy();
    expect(three.getByText('Daily prices can change without a new review.')).toBeTruthy();
    expect(three.queryByRole('button', { name: 'What the theme scores mean' })).toBeNull();
    cleanup();
    expect(render(<ThemeRadar themes={themes.slice(0, 1)} />).getByRole('heading', { name: 'The one theme' })).toBeTruthy();
    cleanup();
    const opened = dossier(themes[0].slug);
    const help = opened.getByRole('button', { name: 'What the theme scores mean' });
    expect(help.parentElement?.textContent).toBe('How it scores');
  });

  it('writes "and" where the research writes "&" in a theme name', () => {
    const named = getThemes().filter((theme) => theme.name.includes('&'));
    expect(named.length).toBeGreaterThan(0);
    const view = render(<ThemeRadar themes={named} />);
    for (const theme of named) expect(view.getByText(theme.name.replace(' & ', ' and '))).toBeTruthy();
    expect(view.container.textContent).not.toContain('&');
  });

  it('writes a news row as what happened, then the theme and who put the money in, then the day; the story and its source open under it', () => {
    const [base] = getCapitalEvents();
    const newest = [
      { ...base, id: 'a', type: 'contract', actor: 'NASA', beneficiary: 'Redwire', amountUsdM: 45, theme: 'space-economy', date: '2026-04-15', summary: 'NASA ordered parts from Redwire.', sourceName: 'NASA release (2026-04-15)' },
      { ...base, id: 'b', type: 'expansion', actor: 'GE Vernova', beneficiary: 'GE Vernova', amountUsdM: undefined, theme: 'power-grid', date: '2025-11-03', summary: 'GE Vernova built more plant.', sourceName: 'Press release' },
    ];
    const view = render(<ThemeRadar themes={getThemes()} newest={newest} />);
    const [first, second] = [...view.container.querySelectorAll('summary')];
    expect(first.textContent).toContain('US$45M contract with Redwire');
    expect(first.textContent).toContain('Space Economy · NASA');
    expect(first.querySelector('time')?.textContent).toBe('15 Apr');
    expect(first.textContent).not.toContain('NASA release');
    expect(first.parentElement?.textContent).toContain('NASA ordered parts from Redwire.');
    expect(first.parentElement?.textContent).toContain('NASA release (15 Apr 2026)');
    // A company spending on itself is named once; a day outside the research's year keeps its year.
    expect(second.textContent).toContain('Expansion');
    expect(second.textContent?.split('GE Vernova')).toHaveLength(2);
    expect(second.querySelector('time')?.textContent).toBe('3 Nov 2025');
  });

  it('says a failed read in two lines, with no count it cannot know, and offers Try again', () => {
    const view = render(<ThemeRadar themes={[]} />);
    expect(view.getByRole('heading', { level: 1 }).textContent).toBe('Themes');
    expect(view.getByText('Data unavailable')).toBeTruthy();
    expect(view.getByText('Lyra could not read the themes.')).toBeTruthy();
    expect(view.getByText('Nothing is shown in its place.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/All \w+ themes/);
  });
});

describe('an opened theme as explore-themes.html draws it', () => {
  const theme = (slug: string) => getThemes().find((t) => t.slug === slug)!;

  it('heads with the stage and the count of companies in one line, and keeps confidence, the years and the research\'s own stage word one tap deeper', () => {
    const grid = theme('power-grid');
    const companies = scoreThemeCompanies('power-grid', momentum);
    const view = dossier('power-grid');
    // The render's sub: "Early · 16 companies". The research calls this theme accelerating, which the render writes as Scaling.
    expect(grid.maturity).toBe('accelerating');
    expect(view.getByText(`Scaling · ${companies.length} companies`)).toBeTruthy();
    expect(view.queryByText(new RegExp(`companies · ${grid.horizon}`))).toBeNull();
    const more = view.getByText('More about the idea').closest('details') as HTMLDetailsElement;
    expect(more.open).toBe(false);
    // The research's own word is kept, one tap down, and nowhere above it.
    expect(within(more).getByText('Stage in the research').parentElement?.textContent).toBe('Stage in the researchAccelerating');
    for (const el of view.queryAllByText(/^accelerating$/i)) expect(more.contains(el)).toBe(true);
    expect(within(more).getByText('Confidence')).toBeTruthy();
    expect(within(more).getByText(`${grid.confidence} of 100`)).toBeTruthy();
    expect(within(more).getByText(grid.horizon.replace('-', ' to '))).toBeTruthy();
    for (const el of view.queryAllByText(/Confidence/)) expect(more.contains(el)).toBe(true);
    expect(view.container.querySelector('[role="note"]')).toBeNull();
  });

  it('reads Crowding and News in words with no bar, and leaves what crowding means to the help', () => {
    const grid = theme('power-grid');
    const view = dossier('power-grid');
    const { container } = view;
    const card = within(view.getByRole('region', { name: 'How it scores' }));
    // Crowding runs the other way, so a full bar would read as a good score. It and News have none.
    const word = (label: string) => card.getByText(label).parentElement as HTMLElement;
    expect(word('Crowding').textContent).toBe(`Crowding${crowdingWord(grid.crowdingRisk)}`);
    expect(word('News').textContent).toBe(`News${newsWord(grid.newsVelocity)}`);
    for (const label of ['Crowding', 'News']) expect(word(label).querySelector('[aria-hidden]')).toBeNull();
    // A bar's row reads its name, then its reading, then the level in words for a screen reader.
    expect(card.getByText('Price momentum').closest('li')!.textContent).toBe(`Price momentum${grid.momentum}, ${grid.momentum} of 100`);
    expect(container.textContent).not.toContain('Higher crowding means');
  });

  it('lists the top five companies as the drawing has them, each opening to its breakdown, the rest behind Show all', () => {
    const companies = scoreThemeCompanies('power-grid', momentum);
    const nodes = getNodesForTheme('power-grid');
    const view = dossier('power-grid');
    const card = view.getByRole('region', { name: 'Top companies' });
    const rows = () => within(card).getAllByRole('button').filter((button) => button.hasAttribute('aria-expanded'));
    expect(rows()).toHaveLength(Math.min(5, companies.length));
    const [first] = companies;
    const row = rows()[0];
    const what = nodes.find((node) => node.id === first.nodes[0])?.name;
    expect(row.textContent).toContain(first.symbol);
    expect(within(row).getByText(first.name)).toBeTruthy();
    // What it does and its score are one tap down: the row is for its price.
    if (what) expect(row.textContent).not.toContain(what);
    expect(row.textContent).not.toContain('Why it matters');
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    const opened = row.nextElementSibling as HTMLElement;
    if (what) expect(within(opened).getByText('What it does').nextElementSibling?.textContent).toBe(what);
    expect(within(opened).getByText('Research score').nextElementSibling?.textContent).toBe(`${first.score.total} of 100`);
    expect(opened.textContent).toContain(STATE_WORDS[first.score.state]);
    expect(opened.textContent).toContain(first.whyItMatters);
    expect(first.sourceDate).toBeTruthy();
    const publication = within(opened).getByRole('link', { name: /Read original publication/ });
    expect(publication.getAttribute('href')).toBe(new URL(first.sourceUrl!).href);
    const day = new Intl.DateTimeFormat('en-AU', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
    }).format(new Date(first.sourceDate!));
    expect(publication.textContent).toContain(day);
    expect(publication.getAttribute('aria-label')).toContain(first.symbol);
    expect(publication.getAttribute('rel')).toContain('noopener');
    fireEvent.click(row);
    expect(within(card).queryByRole('link', { name: /Read original publication/ })).toBeNull();
    fireEvent.click(view.getByRole('button', { name: `Show all ${companies.length}` }));
    expect(rows()).toHaveLength(companies.length);
    expect(view.queryByRole('button', { name: /^Show all/ })).toBeNull();
  });

  it('keeps the rest of the dossier one tap deeper, a closed row each, after See the supply chain', () => {
    const view = dossier('agi-infrastructure');
    expect(view.getByText('Written in June 2026. The chart updates separately.')).toBeTruthy();
    const more = view.getByRole('region', { name: 'More about this theme' });
    expect([...more.querySelectorAll(':scope > ul > li > details > summary')].map((row) => row.textContent)).toEqual([
      'The case in June 2026', 'What would prove this wrong', 'Supply chain', 'Capital archive', 'Investors in this theme', 'Theme risks', 'Where to research this theme',
    ]);
    for (const row of more.querySelectorAll(':scope > ul > li > details')) expect((row as HTMLDetailsElement).open).toBe(false);
    const map = view.container.querySelector('a[href="/supply-chain?theme=agi-infrastructure"]') as HTMLElement;
    expect(map.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('writes capital news as the theme list does: the day in words, who put the money in once, the source with its day', () => {
    const view = dossier('power-grid');
    const news = view.getByText('Capital archive').closest('details') as HTMLElement;
    expect(news.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(news.textContent).not.toContain('->');
    for (const event of getCapitalEvents('power-grid')) {
      expect(news.textContent).toContain(`${event.actor} · ${writtenDay(event.date)}`);
      expect(news.textContent).toContain(capitalEventSource(event));
    }
  });
});
