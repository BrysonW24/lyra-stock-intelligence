// @vitest-environment jsdom
/** The chain shown must belong to the theme picked, and each link opens to its companies and what would break it. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({}) }));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

import { SupplyChainGraph, SupplyChainLink } from '@/components/supply-chain/SupplyChainGraph';
import { SupplyChainReading } from '@/components/supply-chain/SupplyChainReading';
import { TightestCompanies } from '@/components/supply-chain/TightestCompanies';
import { asSentence, averageOf, chainOf, companiesAt, companiesAtTightest } from '@/components/supply-chain/chain';
import { tierWord } from '@/lib/chain-tier';
import { plainThemeName, themeChipLabel } from '@/lib/small-caps-view';
import { getNodesForTheme, getTheme, getThemeCompanies, getThemes, themeTie, type ThemeCompany } from '@/lib/world-radar';

beforeEach(() => {
  closesRead.mockReset();
  closesRead.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const [first, second] = getThemes();
const sub = () => screen.getByRole('heading', { level: 1 }).nextElementSibling?.textContent;
/** The page's words: a line's last words are kept together with a no-break space. */
const words = (node: Element | null) => (node?.textContent ?? '').replace(/\u00a0/g, ' ');
/** A company's row, found by the stock it opens: the whole row is one link, so its name is all of its words. */
const companyRow = (list: HTMLElement, symbol: string) => within(list).getAllByRole('link').find((link) => link.getAttribute('href') === `/tickers/${symbol}`)!;
/** The bars drawn in ink, which mark the tightest link. */
const inkBars = (box: ParentNode) => [...box.querySelectorAll('[data-range-fill].bg-ink-2')];
/** Five days of closes, each a percent of 100. */
const closesOf = (...closes: number[]) => ({ dates: ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23'].slice(-closes.length), closes, lastDayFinished: true });

describe('a theme\'s chain, as explore-supply-chain-v3.html draws it', () => {
  it('heads the screen with the theme, names the tightest link in the first card, and says when it was written', () => {
    render(<SupplyChainGraph />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Supply chains');
    expect(sub()).toBe(plainThemeName(first.name));
    const tightest = chainOf(first.slug).find((link) => link.tightest)!;
    const chain = screen.getByRole('region', { name: 'Links in this chain' });
    expect(within(chain).getByRole('heading', { level: 2 }).textContent).toBe(`Tightest: ${tightest.node.name}`);
    expect(within(chain).getByText('Scored by hand in June 2026')).toBeTruthy();
    expect(words(document.body)).toContain('Written research, June 2026, not a live feed · Research, not advice');
  });

  it('offers the themes, then the chain, then who sits at its tightest link', () => {
    const { container } = render(<SupplyChainGraph />);
    const after = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const themes = container.querySelector('[aria-label="Choose a theme"]')!;
    const chain = screen.getByRole('region', { name: 'Links in this chain' });
    expect(after(themes, chain)).toBe(true);
    expect(after(chain, screen.getByRole('region', { name: 'Who sits at that link' }))).toBe(true);
  });

  it('draws a bar per link from demand down, each as long as its score, the tightest in ink, each opening its link', () => {
    render(<SupplyChainGraph initialSlug={first.slug} />);
    const nodes = getNodesForTheme(first.slug);
    const chain = screen.getByRole('region', { name: 'Links in this chain' });
    const rows = within(chain).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('href'))).toEqual(nodes.map((node) => `/supply-chain/${node.id}`));
    expect(rows.map((row) => words(row))).toEqual(nodes.map((node) => `${node.name} ${node.bottleneck}`));
    expect(rows.map((row) => parseFloat(row.querySelector<HTMLElement>('[data-range-fill]')!.style.width))).toEqual(nodes.map((node) => node.bottleneck));
    const hot = chainOf(first.slug).find((link) => link.tightest)!;
    expect(inkBars(chain).map((bar) => bar.closest('a')!.getAttribute('href'))).toEqual([`/supply-chain/${hot.node.id}`]);
    // The colour is said as well as shown, and it is not the amber that means caution.
    expect(within(chain).getByText('The tightest link')).toBeTruthy();
    expect(within(chain).getByRole('img', { name: 'Out of 100, the tightest' }).closest('a')!.getAttribute('href')).toBe(`/supply-chain/${hot.node.id}`);
    expect(document.querySelector('.bg-accent')).toBeNull();
  });

  it('keeps every theme as a chip, and a chip swaps the whole chain and moves the address with it', () => {
    render(<SupplyChainGraph initialSlug={first.slug} />);
    const chips = within(screen.getByRole('group', { name: 'Choose a theme' })).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual(getThemes().map((t) => themeChipLabel(t.slug, t.name)));
    fireEvent.click(screen.getByRole('button', { name: themeChipLabel(second.slug, second.name) }));
    expect(sub()).toBe(plainThemeName(second.name));
    const rows = within(screen.getByRole('region', { name: 'Links in this chain' })).getAllByRole('link');
    expect(rows).toHaveLength(getNodesForTheme(second.slug).length);
    expect(window.location.search).toBe(`?theme=${second.slug}`);
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe(`/supply-chain/how-to-read?theme=${second.slug}`);
  });

  it('lists every link of a tier that holds several, under the same tier words', () => {
    const crowded = getThemes().find((t) => {
      const layers = getNodesForTheme(t.slug).map((node) => node.layer);
      return new Set(layers).size < layers.length;
    });
    expect(crowded).toBeTruthy();
    const chain = chainOf(crowded!.slug);
    expect(chain).toHaveLength(getNodesForTheme(crowded!.slug).length);
    const words = chain.map((link) => link.tier);
    expect(new Set(words).size).toBeLessThan(words.length);
  });

  it('counts every tier from the end nearest demand, Tier 1 first, and calls none of them Demand', () => {
    // Most chains' first layer is not demand itself: Foundries, Rare earth producers, Launch providers.
    expect([0, 1, 5].map(tierWord)).toEqual(['Tier 1', 'Tier 2', 'Tier 6']);
  });

  it('marks every link tied at the top: each bar in ink, both named on the card, and each opened link says it is tied', () => {
    const tied = chainOf('defence-drones').filter((link) => link.tightest);
    expect(tied.map((link) => link.node.name).sort()).toEqual(['Defence critical materials', 'Munitions and solid rocket motors']);
    expect(tied.every((link) => link.tied && link.node.bottleneck === 85)).toBe(true);
    const chain = render(<SupplyChainGraph initialSlug="defence-drones" />);
    expect(inkBars(chain.container)).toHaveLength(2);
    expect(screen.getByText('The tightest links')).toBeTruthy();
    expect(screen.getByText(`Tied tightest: ${tied[0].node.name}, ${tied[1].node.name}`)).toBeTruthy();
    // Who sits at either of them, once each.
    const both = companiesAtTightest(chainOf('defence-drones'), 'defence-drones').map((c) => c.symbol);
    expect(new Set(both)).toEqual(new Set(tied.flatMap((link) => companiesAt(link.node.id, 'defence-drones').map((c) => c.symbol))));
    expect(new Set(both).size).toBe(both.length);
    expect(screen.getByRole('region', { name: 'Who sits at those links' })).toBeTruthy();
    chain.unmount();
    for (const link of tied) {
      const opened = render(<SupplyChainLink id={link.node.id} />);
      expect(screen.getByText('Tied tightest in this chain')).toBeTruthy();
      opened.unmount();
    }
    // A chain with one tightest link still names it alone.
    expect(chainOf('agi-infrastructure').filter((link) => link.tightest).map((link) => link.tied)).toEqual([false]);
  });
});

describe('who sits at the tightest link', () => {
  const card = () => screen.getByRole('region', { name: 'Who sits at that link' });
  const at = companiesAtTightest(chainOf(first.slug), first.slug).map((c) => c.symbol);

  it('gives each a small chart with its price, the day\'s move and how far it moved over the line, asked for by ticker alone', async () => {
    closesRead.mockResolvedValue(Object.fromEntries(at.map((symbol, place) => [symbol, place === 0 ? closesOf(100, 104, 108, 110, 112.2) : closesOf(100, 99, 98, 97, 95.06)])));
    render(<SupplyChainGraph initialSlug={first.slug} />);
    expect(card().getAttribute('aria-busy')).toBe('true');
    expect(closesRead.mock.calls.map(([asked]) => asked)).toEqual([[...at].sort().join(',')]);
    await waitFor(() => expect(within(card()).getAllByRole('link')).toHaveLength(at.length));
    const tiles = within(card()).getAllByRole('link');
    expect(tiles.map((tile) => tile.getAttribute('href'))).toEqual(at.map((symbol) => `/tickers/${symbol}`));
    expect(words(tiles[0])).toContain(`${at[0]}+12.2%`);
    expect(words(tiles[0])).toMatch(/\$112\.20\+2\.0% /);
    expect(words(tiles[1])).toContain(`${at[1]}-4.9%`);
    expect(card().querySelectorAll('svg path, svg polyline').length).toBeGreaterThan(0);
    expect(within(card()).getByText('Lines show 30 days')).toBeTruthy();
    expect(words(document.body)).toContain('not a live feed · Prices: Yahoo Finance · Research, not advice');
  });

  it('keeps a company with no closes as a row without a price', async () => {
    closesRead.mockResolvedValue({ [at[0]]: closesOf(100, 101) });
    render(<SupplyChainGraph initialSlug={first.slug} />);
    await waitFor(() => expect(within(card()).getAllByRole('link')).toHaveLength(at.length));
    expect(within(card()).getAllByRole('link').map((row) => row.getAttribute('href'))).toEqual(at.map((symbol) => `/tickers/${symbol}`));
    expect(words(card())).not.toContain('could not be read');
  });

  it('still names every company when the prices cannot be read, says so, and names nobody\'s prices', async () => {
    render(<SupplyChainGraph initialSlug={first.slug} />);
    expect(await within(card()).findByText('Prices could not be read just now.')).toBeTruthy();
    expect(within(card()).getAllByRole('link').map((row) => row.getAttribute('href'))).toEqual(at.map((symbol) => `/tickers/${symbol}`));
    expect(words(document.body)).not.toContain('Yahoo Finance');
    expect(words(card())).not.toContain('Lines show');
  });

  it('says only some prices could not be read when others are on the card', () => {
    const companies = companiesAtTightest(chainOf(first.slug), first.slug);
    const row = { price: { value: 'US$101.00', tone: 'up' as const }, line: [100, 101], to: '2026-12-23' };
    render(<TightestCompanies title="Example" companies={companies} closes={{ status: 'failed', rows: { [companies[0]!.symbol]: row }, again: () => {} }} />);
    expect(screen.getByRole('status').textContent).toBe('Some prices could not be read just now.');
    expect(screen.getByRole('button', { name: 'Try again to read the prices' })).toBeTruthy();
  });

  it('says so where the research names no company at the tightest link, and asks for no price', () => {
    expect(companiesAtTightest(chainOf('cybersecurity'), 'cybersecurity')).toEqual([]);
    render(<SupplyChainGraph initialSlug="cybersecurity" />);
    expect(within(card()).getByText('The research names no company here.')).toBeTruthy();
    expect(card().getAttribute('aria-busy')).toBeNull();
    expect(closesRead).not.toHaveBeenCalled();
  });
});

describe('a link opened as its own screen', () => {
  const id = 'agi-transformers-switchgear';
  const link = chainOf('agi-infrastructure').find((each) => each.node.id === id)!;
  const theme = getTheme('agi-infrastructure')!;

  it('keeps the Bluefors partnership separate from the FORM and BRKR ticker rows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-30T01:00:00Z'));
    try {
      const { container } = render(<SupplyChainLink id="q-enablers" />);
      const rows = within(screen.getByRole('region', { name: 'Companies at this link' }));
      const hrefs = rows.getAllByRole('link').map((a) => a.getAttribute('href'));
      expect(hrefs).toEqual(expect.arrayContaining(['/tickers/FORM', '/tickers/BRKR']));
      for (const href of hrefs) expect(href).toMatch(/^\/tickers\//);
      const report = container.querySelector('details')!;
      expect(report.textContent).toContain('Delft Circuits and Bluefors');
      expect(report.textContent).toContain('sales to customers unconfirmed');
      expect(report.textContent).not.toMatch(/FormFactor|SK hynix|Bruker|\b(FORM|BRKR)\b/);
      expect(new URL(report.querySelector('a')!.href).hostname).toBe('bluefors.com');
      await screen.findByText('Prices could not be read just now.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('names the link, its theme and its place, and draws how tight it is beside the chain\'s average', () => {
    render(<SupplyChainLink id={id} />);
    const chain = chainOf(theme.slug);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(link.node.name);
    expect(link.place).toBe(chain.findIndex((each) => each.node.id === id) + 1);
    expect(sub()).toBe(`${plainThemeName(theme.name)} · link ${link.place} of ${chain.length} · ${link.tier}`);
    const card = screen.getByRole('region', { name: 'How tight this link is' });
    expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe(`${link.node.bottleneck} out of 100`);
    expect(within(card).getByText('The tightest link in this chain')).toBeTruthy();
    const scores = chain.map((each) => each.node.bottleneck);
    const average = Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
    expect(averageOf(chain)).toBe(average);
    expect([...card.querySelectorAll('[data-range-head]')].map(words)).toEqual([`This link ${link.node.bottleneck}`, `The chain on average ${average}`]);
    expect([...card.querySelectorAll<HTMLElement>('[data-range-fill]')].map((bar) => parseFloat(bar.style.width))).toEqual([link.node.bottleneck, average]);
  });

  it('says which link is the tightest when it is not this one', () => {
    render(<SupplyChainLink id="agi-frontier-labs" />);
    expect(screen.getByText(`The tightest here: ${link.node.name}, ${link.node.bottleneck}`)).toBeTruthy();
  });

  it('gives each company its last close and that day\'s move, and none when they cannot be read', async () => {
    const [company] = companiesAt(id, theme.slug);
    closesRead.mockResolvedValue({ [company.symbol]: closesOf(100, 99) });
    const opened = render(<SupplyChainLink id={id} />);
    expect(await screen.findByText('US$99.00')).toBeTruthy();
    expect(screen.getByText(/^-1\.0% /)).toBeTruthy();
    expect(screen.getByText("Last close, and that day's move")).toBeTruthy();
    expect(words(document.body)).toContain('Prices: Yahoo Finance');
    opened.unmount();
    closesRead.mockResolvedValue(null);
    render(<SupplyChainLink id={id} />);
    expect(await screen.findByText('Prices could not be read just now.')).toBeTruthy();
    expect(words(document.body)).not.toContain('Yahoo Finance');
  });

  it('lists the companies at the link with how each is exposed, each opening its stock', () => {
    render(<SupplyChainLink id={id} />);
    const companies = companiesAt(id, theme.slug);
    expect(companies.length).toBeGreaterThan(0);
    const list = screen.getByRole('region', { name: 'Companies at this link' });
    expect(within(list).getAllByRole('link').map((row) => row.getAttribute('href'))).toEqual(companies.map((c) => `/tickers/${c.symbol}`));
    expect(within(list).getByText(/does not establish a contract/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'How tight this link is' })).getByText(/Scored by hand in June 2026/)).toBeTruthy();
    for (const company of companies) {
      const row = companyRow(list, company.symbol);
      expect(words(row), company.symbol).toContain(themeTie(company, plainThemeName(getTheme(company.theme)!.name)));
    }
    expect(words(list)).not.toMatch(/second-order/i);
  });

  it('lists every company the research puts at a link, from any theme, each once', () => {
    let gained = 0;
    for (const node of getThemes().flatMap((t) => getNodesForTheme(t.slug))) {
      const listed = companiesAt(node.id, node.theme).map((c) => c.symbol);
      expect(new Set(listed).size).toBe(listed.length);
      expect(new Set(listed)).toEqual(new Set(getThemeCompanies().filter((c) => c.nodes.includes(node.id)).map((c) => c.symbol)));
      const own = getThemeCompanies(node.theme).filter((c) => c.nodes.includes(node.id));
      if (own.length === 0 && listed.length > 0) gained += 1;
    }
    // Links whose own theme files no company there, and that now show the companies other themes file there.
    expect(gained).toBeGreaterThan(0);
  });

  it('shows TSMC at Foundries and NVIDIA at Chip designers, each marked for the theme its record is under', () => {
    expect(companiesAt('semi-foundries', 'semiconductors').map((c) => c.symbol)).toContain('TSM');
    expect(companiesAt('semi-designers', 'semiconductors').map((c) => c.symbol)).toContain('NVDA');
    render(<SupplyChainLink id="semi-foundries" />);
    const tsmc = getThemeCompanies().find((c) => c.symbol === 'TSM')!;
    const home = getTheme(tsmc.theme)!;
    expect(home.slug).not.toBe('semiconductors');
    const list = screen.getByRole('region', { name: 'Companies at this link' });
    expect(within(list).getByText(`${tsmc.name} · ${themeTie(tsmc, plainThemeName(home.name))}`)).toBeTruthy();
  });

  it('gives the research\'s own note on a company in place of the general words, with the theme it is about when that is another', () => {
    let own = 0;
    let other = 0;
    for (const node of getThemes().flatMap((t) => getNodesForTheme(t.slug))) {
      const noted = companiesAt(node.id, node.theme).filter((c) => c.themeTieNote);
      if (noted.length === 0) continue;
      render(<SupplyChainLink id={node.id} />);
      const list = screen.getByRole('region', { name: 'Companies at this link' });
      for (const company of noted) {
        const away = company.theme !== node.theme;
        const row = companyRow(list, company.symbol);
        expect(words(row), `${company.symbol} at ${node.id}`).toContain(away ? `${plainThemeName(getTheme(company.theme)!.name)}: ${company.themeTieNote}` : company.themeTieNote);
        if (away) other += 1; else own += 1;
      }
      cleanup();
    }
    expect(own).toBeGreaterThan(0);
    expect(other).toBeGreaterThan(0);
  });

  it('keeps one row per company, its record under the link\'s own theme first', () => {
    const base = getThemeCompanies()[0];
    const record = (symbol: string, theme: string, exposure: ThemeCompany['exposure']): ThemeCompany => ({ ...base, symbol, name: symbol, theme, nodes: ['x'], exposure });
    const at = companiesAt('x', 'b', [record('AAA', 'a', 'direct'), record('BBB', 'b', 'supplier'), record('AAA', 'b', 'second-order'), record('CCC', 'a', 'direct')]);
    expect(at.map((c) => [c.symbol, c.theme, c.exposure])).toEqual([
      ['BBB', 'b', 'supplier'],
      ['AAA', 'b', 'second-order'],
      ['CCC', 'a', 'direct'],
    ]);
  });

  it('says what would break it: the chain\'s falsifier first, then the link\'s own risks as sentences', () => {
    render(<SupplyChainLink id={id} />);
    expect(screen.getByRole('heading', { name: 'What would break this' })).toBeTruthy();
    expect(screen.getByText(theme.falsifier)).toBeTruthy();
    for (const risk of link.node.risks) expect(screen.getByText(asSentence(risk))).toBeTruthy();
    expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe(`/supply-chain/how-to-read?theme=${theme.slug}`);
  });

  it('draws nothing for a link no chain has', () => {
    const { container } = render(<SupplyChainLink id="no-such-link" />);
    expect(container.textContent).toBe('');
  });

  it('gives the tab the link\'s name, and a page no chain has is not found', async () => {
    const page = await import('@/app/supply-chain/[link]/page');
    expect(await page.generateMetadata({ params: Promise.resolve({ link: id }) })).toEqual({ title: link.node.name });
    expect(await page.generateMetadata({ params: Promise.resolve({ link: 'no-such-link' }) })).toEqual({ title: 'Supply chain link' });
    expect(page.generateStaticParams()).toContainEqual({ link: id });
    await expect(page.default({ params: Promise.resolve({ link: 'no-such-link' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    render(<>{await page.default({ params: Promise.resolve({ link: id }) })}</>);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([link.node.name]);
  });
});

describe('How it works for the chain', () => {
  it('says what the words mean and gives the theme\'s thesis, with the theme one tap away', () => {
    render(<SupplyChainReading theme={first} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('How to read the chain');
    expect(screen.getByText('Each chain runs from demand down to the bottleneck.')).toBeTruthy();
    for (const exposure of ['direct', 'supplier', 'second-order'] as const) expect(words(document.body)).toContain(`${themeTie({ exposure })}: `);
    expect(words(document.body)).not.toMatch(/second-order/i);
    // The order is a view of the industry, never a claim that one company here sells to the next.
    expect(words(document.body)).toContain('It does not show that one company sells to another.');
    expect(words(document.body)).not.toContain('feeds the one above');
    expect(screen.getByText(first.thesis)).toBeTruthy();
    expect(screen.getByRole('link', { name: `Open ${plainThemeName(first.name)}` }).getAttribute('href')).toBe(`/themes/${first.slug}`);
  });

  it('opens on the theme the chain was on, and its one heading is the tab\'s title', async () => {
    const page = await import('@/app/supply-chain/how-to-read/page');
    render(<>{await page.default({ searchParams: Promise.resolve({ theme: second.slug }) })}</>);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([page.metadata.title]);
    expect(screen.getByText(second.thesis)).toBeTruthy();
  });
});

it('draws valid HTML: no list item inside a list item, and React reports no nesting problem', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { container } = render(
    <>
      <SupplyChainGraph initialSlug={first.slug} />
      <SupplyChainLink id="agi-transformers-switchgear" />
    </>,
  );
  expect(container.querySelectorAll('li li')).toHaveLength(0);
  expect(container.querySelectorAll('p div, p ul, p section, p h2')).toHaveLength(0);
  const nesting = errors.mock.calls.filter((call) => /cannot be a descendant|cannot contain|validateDOMNesting|hydrat/i.test(String(call[0])));
  errors.mockRestore();
  expect(nesting).toEqual([]);
});
