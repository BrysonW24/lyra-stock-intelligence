// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, push: () => {} }),
  usePathname: () => '/small-caps',
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/lib/data', () => ({ getDashboardData: vi.fn() }));
// No price can be read here, so the list is in the research's own order. With prices: small-caps-v3-pictures.test.tsx.
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: async () => null }));
// The names retired by hand, which the ticker page asks about too.
const retiredByHand: string[] = [];
vi.mock('@/lib/retired-symbols', () => ({ isRetired: async (symbol: string) => retiredByHand.includes(symbol.toUpperCase()) }));
// The stored insider purchases and contracts, by symbol: the page's one read of them.
const stored: Record<string, NewReason[]> = {};
vi.mock('@/components/tickers/read-new', async (original) => ({ ...(await original<typeof import('@/components/tickers/read-new')>()), readNew: async (symbol: string) => stored[symbol] ?? [] }));
// The company's saved SEC filings have a test of their own: company-filings.test.tsx.
vi.mock('@/lib/sec/company-filings', () => ({ readCompanyFilings: async () => ({ status: 'unavailable' }) }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));

import SmallCapsPage from '@/app/small-caps/(list)/page';
import SmallCapNamePage from '@/app/small-caps/[symbol]/page';
import { SmallCapName } from '@/components/smallcaps/SmallCapName';
import { SmallCapsList } from '@/components/smallcaps/SmallCapsList';
import type { NewReason } from '@/components/tickers/what-is-new';
import { SupplyChainGraph } from '@/components/supply-chain/SupplyChainGraph';
import { getDashboardData } from '@/lib/data';
import { demoDashboardData } from '@/lib/demo-data';
import { buildSignalIntelligence, topConvergence } from '@/lib/signal-intelligence';
import { REAL_BACKING_ONLY, buildLifecycleCandidates } from '@/lib/small-cap-lifecycle';
import { buildSmallCapDetail, buildSmallCapsView, plainThemeName, type SmallCapRow } from '@/lib/small-caps-view';
import { THEME_COMPANIES, getCapitalEvents, getTheme, getThemes, isAgreed, scoreThemeCompanies } from '@/lib/world-radar';
import type { SignalRow } from '@/types/scanner';

afterEach(() => {
  cleanup();
  refresh.mockReset();
});

const scan = (symbol: string, score: number, sample: boolean): SignalRow => ({ ...demoDashboardData.signals[0], symbol, score, sample });

const ROWS: SmallCapRow[] = [
  { symbol: 'AAA', name: 'Alpha Launch', theme: 'space-economy', score: 82, sub: 'Launch', several: true },
  { symbol: 'BBB', name: 'Beta Reactors', theme: 'nuclear-uranium', score: 76, sub: 'Small reactors', several: false },
  { symbol: 'CCC', name: 'Gamma Orbit', theme: 'space-economy', score: 71, sub: 'Satellites', several: false },
  { symbol: 'DDD', name: 'Delta Grid', theme: 'power-grid', score: 66, sub: 'Transformers', several: true },
  { symbol: 'EEE', name: 'Epsilon Fuel', theme: 'nuclear-uranium', score: 59, sub: 'Fuel', several: false },
  { symbol: 'FFF', name: 'Zeta Wires', theme: 'power-grid', score: 52, sub: 'Cables', several: false },
  { symbol: 'GGG', name: 'Eta Probes', theme: 'space-economy', score: 41, sub: 'Space economy', several: false },
];
const THEMES = [
  { slug: 'space-economy', label: 'Space' },
  { slug: 'power-grid', label: 'Power grid' },
  { slug: 'nuclear-uranium', label: 'Nuclear' },
  { slug: 'fusion-energy', label: 'Fusion' },
];

/** Draws a page and waits for its one read of prices, which fails in this file. */
const draw = async (page: ReactNode) => {
  const drawn = render(<>{page}</>);
  await act(async () => {});
  return drawn;
};
const rowSymbols = () => Array.from(document.querySelectorAll('li a[href^="/small-caps/"]')).map((a) => a.getAttribute('href'));
const chip = (name: string) => within(screen.getByRole('group', { name: 'Theme' })).getByText(name);
const chipNames = () => within(screen.getByRole('group', { name: 'Theme' })).getAllByRole('button').map((b) => b.textContent);

describe('the small company research, picked out for the screens', () => {
  it('lists the small and micro companies only, best research score first, with every theme as a chip', () => {
    const view = buildSmallCapsView([]);
    const small = scoreThemeCompanies(undefined, {}).filter((c) => c.sizeBucket === 'small' || c.sizeBucket === 'micro');
    expect(view.rows.map((row) => row.symbol)).toEqual(small.map((c) => c.symbol));
    expect(view.rows.map((row) => row.score)).toEqual([...view.rows.map((row) => row.score)].sort((a, b) => b - a));
    expect(view.rows.some((row) => row.symbol === 'NVDA')).toBe(false);
    expect(view.themes.map((theme) => theme.slug)).toEqual(getThemes().map((theme) => theme.slug));
    expect(view.themes.find((theme) => theme.slug === 'nuclear-uranium')?.label).toBe('Nuclear');
    // The chip marks the names the engine finds two or more real kinds of signal on.
    const several = new Set(topConvergence(buildSignalIntelligence({}, undefined, [], REAL_BACKING_ONLY), Number.POSITIVE_INFINITY).map((entry) => entry.entity));
    expect(view.rows.filter((row) => row.several).map((row) => row.symbol)).toEqual(view.rows.filter((row) => several.has(row.symbol)).map((row) => row.symbol));
  });

  it('marks several signals from real signals only: a removed or unchecked row is never one of the two', () => {
    const marked = buildSmallCapsView([]).rows.filter((row) => row.several).map((row) => row.symbol);
    // The checked rows count again; Powell has no disclosed backer and one kind of signal.
    expect(marked).toEqual(expect.arrayContaining(['LUNR', 'BKSY', 'RGTI', 'ONDS', 'NB']));
    expect(marked).not.toContain('POWL');
  });

  it.each([true, false])('counts a scan score as price momentum only when the scan row is real (sample=%s)', (sample) => {
    const unscanned = buildSmallCapDetail('POWL', [])!;
    const detail = buildSmallCapDetail('POWL', [scan('POWL', 97, sample)])!;
    const momentum = detail.parts.find((part) => part.name === 'Price momentum');
    if (sample) {
      expect(momentum).toMatchObject({ reading: 'Not scanned yet', share: null });
      expect(detail.score).toBe(unscanned.score);
      expect(buildSmallCapsView([scan('POWL', 97, true)]).rows.find((row) => row.symbol === 'POWL')?.score).toBe(unscanned.score);
    } else {
      expect(momentum).toMatchObject({ reading: 'High, scan date unavailable', share: 0.97 });
      expect(detail.score).not.toBe(unscanned.score);
    }
  });

  it('identifies an undated once-a-day read beside the measured part of an opened score', () => {
    const detail = buildSmallCapDetail('POWL', [{ ...scan('POWL', 97, false), onceADay: true }])!;
    render(<SmallCapName detail={detail} tickerPage="scanned" />);
    const part = screen.getByText('Price momentum').closest('li')!;
    expect(part.textContent).toContain('High, once-a-day read date unavailable');
    expect(part.textContent).toContain('97 of 100');
  });

  it('gives price momentum the day of its own scan, since the rest of the score is June research', () => {
    const detail = buildSmallCapDetail('POWL', [{ ...scan('POWL', 97, false), scoredDay: '2026-12-11' }])!;
    expect(detail.parts.find((part) => part.name === 'Price momentum')).toMatchObject({ reading: 'High, scan of Fri 11 Dec', share: 0.97 });
    expect(detail.parts.filter((part) => part.reading.includes('scan of'))).toHaveLength(1);
  });

  it('says which scan the price part of the scores is from, and only when a score has one', async () => {
    const scanned = (symbol: string, scoredDay?: string) => ({ ...scan(symbol, 80, false), scoredDay });
    const notice = async (signals: SignalRow[]) => {
      cleanup();
      const view = buildSmallCapsView(signals);
      return (await draw(<SmallCapsList rows={view.rows} themes={view.themes} scan={view.scan} />)).container.textContent;
    };
    const none = "Scores are research scores, not today's scan.";
    expect(await notice([])).toContain(none);
    expect(await notice([scan('POWL', 97, true)])).toContain(none);
    // A larger company is not on this list, so its scan says nothing about these scores.
    expect(await notice([scanned('NVDA', '2026-12-11')])).toContain(none);
    const one = await notice([scanned('POWL', '2026-12-11'), scanned('NVDA', '2026-12-10')]);
    expect(one).toContain('Only the price part of a score is from the Fri 11 Dec scan.');
    expect(one).not.toContain(none);
    expect(await notice([scanned('POWL', '2026-12-11'), scanned('LUNR', '2026-12-10')])).toContain('from scans to Fri 11 Dec.');
    expect(await notice([scanned('POWL', '2026-12-11'), scanned('LUNR')])).toContain('from scans to Fri 11 Dec, some with no day recorded.');
    expect(await notice([scanned('POWL')])).toContain('from scans with no day recorded.');
  });

  it("gives the month to the written research alone when an opened name's score has a price part", () => {
    const head = (signals: SignalRow[]) => {
      cleanup();
      return render(<SmallCapName detail={buildSmallCapDetail('POWL', signals)!} tickerPage="scanned" />).container.textContent;
    };
    expect(head([scan('POWL', 97, false)])).toContain('Research to June 2026, price from the scan');
    expect(head([])).toContain('Research score · June 2026');
  });

  it('says a failed read of the scan, rather than Not scanned yet', () => {
    expect(buildSmallCapDetail('POWL', [], true)!.parts.find((part) => part.name === 'Price momentum')).toMatchObject({ reading: 'Data unavailable', share: null });
  });

  it('says in the place of its button that the scan read it with too little data, and on which day', () => {
    const run = { ...demoDashboardData.latestRun, finishedAt: '2026-12-23T20:05:00Z', unscored: { tooLittleData: ['POWL'], other: [] } };
    render(<SmallCapName detail={buildSmallCapDetail('POWL', [], false, [], 'read', run)!} tickerPage="not-scanned" />);
    const page = document.body.textContent!.replace(/\u00a0/g, ' ');
    expect(page).toContain('Not enough data yet');
    expect(page).toContain('Lyra scanned POWL on Thu 24 Dec, but there was not enough data for a score.');
    expect(page).not.toMatch(/Not scanned yet|does not scan/);
  });

  it('reads every part of every name in words, with the figure behind it as its bar', () => {
    for (const { symbol } of buildSmallCapsView([]).rows) {
      const company = scoreThemeCompanies(undefined, {}).find((entry) => entry.symbol === symbol)!;
      const { parts } = buildSmallCapDetail(symbol, [])!;
      expect(parts.map((part) => part.share)).toEqual([company.score.themeFit, company.score.bottleneck, company.score.evidence, null, company.score.financialQuality, company.score.liquidity].map((score) => (score === null ? null : score / 100)));
      for (const part of parts) expect(part.reading, `${symbol} ${part.name}`).toMatch(/[a-z]{2}/);
    }
  });

  it('opens only a small company that is in the research', () => {
    expect(buildSmallCapDetail('NVDA', [])).toBeNull();
    expect(buildSmallCapDetail('NOPE', [])).toBeNull();
    expect(buildSmallCapDetail('powl', [])?.symbol).toBe('POWL');
  });

  it('gives each row the same words after its company as its opened name', () => {
    const view = buildSmallCapsView([]);
    expect(view.rows.length).toBeGreaterThan(0);
    for (const row of view.rows) {
      expect(row.sub.trim().length).toBeGreaterThan(0);
      expect(buildSmallCapDetail(row.symbol, [])?.sub).toBe(`${row.name} · ${row.sub}`);
    }
  });

  it('places the names the 20 Dec walk found misplaced, and gives a plain theme name where no step fits', () => {
    const sub = (symbol: string) => buildSmallCapsView([]).rows.find((row) => row.symbol === symbol)?.sub;
    expect(sub('APLD')).toBe('Data centre REITs and operators');
    expect(sub('LAC')).toBe('Exploration and pre-production development');
    expect(sub('NB')).toBe('Exploration and pre-production development');
    expect(sub('RDW')).toBe('Satellite manufacturers');
    // No value-chain step describes a sidewalk delivery robot or a space station: the research's own words say it.
    expect(sub('SERV')).toBe('Sidewalk delivery robots for Uber Eats');
    expect(sub('VOYG')).toBe('Commercial space station (Starlab) and defence technology');
  });

  it('writes theme names in plain words', () => {
    expect(plainThemeName('Nuclear & Uranium')).toBe('Nuclear and uranium');
    expect(plainThemeName('AGI Infrastructure')).toBe('AGI infrastructure');
  });
});

describe('/small-caps', () => {
  it('with no price to read, says so and shows the top five names in research order, with no figure beside them', async () => {
    await draw(<SmallCapsList rows={ROWS} themes={THEMES} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Small companies');
    expect(screen.getByText('7 names in 3 themes')).toBeTruthy();
    expect(screen.getByText('Prices could not be read just now')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Research rank' })).toBeTruthy();
    expect(screen.getByText('Written research to June 2026.')).toBeTruthy();
    expect(screen.getByText("Scores are research scores, not today's scan.")).toBeTruthy();
    expect(screen.getAllByText('Price not read')).toHaveLength(5);
    // No map, no switch and no source for prices that are not there.
    expect(screen.queryByRole('list', { name: 'Themes' })).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Yahoo|US\$|easy to push/);
    expect(within(screen.getByRole('group', { name: 'Theme' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['All themes', 'Space', 'Power grid', 'Nuclear', 'Fusion', 'Several signals']);
    expect(rowSymbols()).toEqual(['/small-caps/AAA', '/small-caps/BBB', '/small-caps/CCC', '/small-caps/DDD', '/small-caps/EEE']);
    expect(screen.getByText(/Lyra research, written June 2026/)).toBeTruthy();
    // The render's words and How it works, with no disclaimer in the line: the footer carries it.
    expect(screen.getByRole('link', { name: 'How it works' }).closest('p')?.textContent).toBe('Lyra research, written June 2026 · How it works');
    // Company, then its theme, as the drawing's rows read. What it does is under its opened name's heading.
    expect(screen.getByText('Alpha Launch · Space')).toBeTruthy();
    // No primary button on the list: the one gradient is on the opened name.
    expect(document.querySelectorAll('[class*="lyra-brand-gradient"]')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(rowSymbols()).toHaveLength(7);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  });

  it('filters by theme, shows a theme with no names, and goes back to all themes', async () => {
    await draw(<SmallCapsList rows={ROWS} themes={THEMES} />);
    fireEvent.click(chip('Space'));
    expect(rowSymbols()).toEqual(['/small-caps/AAA', '/small-caps/CCC', '/small-caps/GGG']);
    expect(screen.getByText('Space · 3 names')).toBeTruthy();
    // The heading says the theme, so a row does not.
    expect(screen.getByRole('heading', { name: 'Names in Space' })).toBeTruthy();
    expect(screen.getByText('Alpha Launch')).toBeTruthy();

    fireEvent.click(chip('Fusion'));
    expect(screen.getByText('No names in Fusion yet')).toBeTruthy();
    expect(screen.getByText('Fusion · no names')).toBeTruthy();
    // The chosen theme leads the row, as the render's "A theme with no names" draws it; the rest keep their order.
    expect(chipNames()).toEqual(['Fusion', 'All themes', 'Space', 'Power grid', 'Nuclear', 'Several signals']);
    expect(chip('Fusion').getAttribute('aria-pressed')).toBe('true');
    expect(rowSymbols()).toEqual([]);
    expect(screen.queryByText(/Lyra research, written/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show all themes' }));
    expect(chip('All themes').getAttribute('aria-pressed')).toBe('true');
    expect(chipNames()).toEqual(['All themes', 'Space', 'Power grid', 'Nuclear', 'Fusion', 'Several signals']);
    // The button that was pressed is gone, so the cursor is on what is chosen now.
    expect(document.activeElement).toBe(chip('All themes'));
    expect(rowSymbols()).toHaveLength(5);
  });

  it('lists the names with several signals on their own chip, each with its theme', async () => {
    await draw(<SmallCapsList rows={ROWS} themes={THEMES} />);
    fireEvent.click(chip('Several signals'));
    expect(screen.getByText('Delta Grid · Power grid')).toBeTruthy();
    expect(rowSymbols()).toEqual(['/small-caps/AAA', '/small-caps/DDD']);
  });

  it('says a failed read under its heading and offers Try again', () => {
    render(<SmallCapsList rows={[]} themes={[]} failed />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Small companies');
    expect(screen.getByText('Data unavailable')).toBeTruthy();
    expect(screen.getByText('Lyra could not read the small company research.')).toBeTruthy();
    expect(rowSymbols()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps showing the research when the scan cannot be read', async () => {
    vi.mocked(getDashboardData).mockResolvedValue({ ...demoDashboardData, mode: 'supabase', signals: [], unavailable: true });
    await draw(await SmallCapsPage());
    expect(screen.queryByText('Data unavailable')).toBeNull();
    expect(rowSymbols()).toHaveLength(5);
  });
});

describe('/small-caps/<symbol>', () => {
  it('names the theme destination when the chain has no step for SERV', () => {
    const detail = buildSmallCapDetail('SERV', [])!;
    expect(detail.place).toBeUndefined();
    render(<SmallCapName detail={detail} tickerPage="not-scanned" />);
    expect(screen.getByRole('link', { name: 'The theme’s supply chain' }).getAttribute('href')).toBe('/supply-chain?theme=robotics-automation');
    expect(screen.queryByRole('link', { name: 'Its value chain' })).toBeNull();
  });

  it('keeps the rest of a longer explanation available in a collapsed row', () => {
    const why = 'First sentence. Second sentence. Last detail.';
    render(<SmallCapName detail={{ ...buildSmallCapDetail('POWL', [])!, why }} tickerPage="scanned" />);
    const section = within(screen.getByRole('region', { name: 'Why it matters' }));
    const deeper = section.getByText('Read the research').closest('details')!;
    expect(deeper.open).toBe(false);
    expect(`${section.getByText('First sentence.').textContent} ${deeper.lastElementChild!.textContent}`).toBe(why);
  });

  it('shows the score, its six parts, why it matters and the evidence, with one gradient on Open', () => {
    const detail = buildSmallCapDetail('POWL', [])!;
    // Open is drawn only for a name the scan carries, so the page is told Powell is one.
    render(<SmallCapName detail={detail} tickerPage="scanned" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('POWL');
    expect(screen.getByText(detail.sub)).toBeTruthy();
    expect(detail.sub.startsWith('Powell Industries · ')).toBe(true);
    expect(screen.getByText('Research score · June 2026')).toBeTruthy();
    // Whose research it is, at the foot as on the list.
    expect(screen.getByText('Lyra research, written June 2026', { exact: false })).toBeTruthy();
    expect(screen.getByText(String(detail.score))).toBeTruthy();
    const scored = within(screen.getByRole('region', { name: 'Research score' }));
    expect(['Fits the theme', 'Sits at a bottleneck', 'Evidence', 'Price momentum', 'Quality', 'Easy to trade'].map((name) => scored.getByText(name).textContent)).toHaveLength(6);
    expect(scored.getByText('Not scanned yet')).toBeTruthy();
    // The score, then its line; each part is a word with a bar, and its figure is said to a screen reader.
    expect(screen.getByText(String(detail.score)).nextElementSibling?.textContent).toBe('Research score · June 2026');
    const evidencePart = detail.parts.find((part) => part.name === 'Evidence')!;
    expect(scored.getByText('Evidence').closest('li')!.textContent).toBe(`Evidence${evidencePart.reading}, ${Math.round(evidencePart.share! * 100)} of 100`);
    expect(scored.getByText(plainThemeName(getTheme('agi-infrastructure')!.name))).toBeTruthy();
    expect(screen.getByText('Why it matters')).toBeTruthy();
    // The sourced, single-sentence role stays visible without inventing lead times.
    const why = within(screen.getByRole('region', { name: 'Why it matters' }));
    expect(why.getByText('Powell supplies electrical equipment for large sites, including data centres.')).toBeTruthy();
    expect(why.queryByText('Read the research')).toBeNull();
    expect(why.getByText(/^Powell supplies/).textContent).toBe(detail.why);
    const evidence = within(screen.getByRole('region', { name: 'Evidence' }));
    // No backer was found for Powell, and the page says when it was looked for.
    expect(evidence.getByText('Disclosed backing').closest('li')!.textContent).toBe('Disclosed backingNo disclosed backer found, checked 21 Dec 2026');
    expect(evidence.queryByText(/Hyperscaler/)).toBeNull();
    expect(evidence.getByText('Stage')).toBeTruthy();
    const sits = within(screen.getByRole('region', { name: 'Where it sits' }));
    expect(sits.getByText(`AGI infrastructure · ${detail.place!.step}`)).toBeTruthy();
    expect(sits.getByRole('progressbar').getAttribute('aria-valuetext')).toBe(`Step ${detail.place!.at} of ${detail.place!.of}`);
    expect(screen.queryByRole('region', { name: /^Backing/ })).toBeNull();

    expect(screen.getByRole('link', { name: 'Its value chain' }).getAttribute('href')).toBe('/supply-chain?theme=agi-infrastructure');
    const open = screen.getByRole('link', { name: 'Open POWL' });
    expect(open.getAttribute('href')).toBe('/tickers/POWL');
    const gradients = document.querySelectorAll('[class*="lyra-brand-gradient"]');
    expect(gradients).toHaveLength(1);
    expect(gradients[0]).toBe(open);
  });

  it('says who backs every small company, or when nobody was found', () => {
    for (const candidate of buildLifecycleCandidates({})) {
      const detail = buildSmallCapDetail(candidate.symbol, [])!;
      const backing = detail.evidence.find((line) => line.name === 'Disclosed backing')!.second!;
      for (const source of candidate.backing.sources) expect(backing, `${candidate.symbol}: ${source.name}`).toContain(source.name);
      if (!candidate.backing.sources.length) expect(backing, candidate.symbol).toBe('No disclosed backer found, checked 21 Dec 2026');
    }
  });

  it('opens the source of a checked row, and of a relationship that is not counted', () => {
    for (const [symbol, host] of [['RGTI', 'www.sec.gov'], ['APLD', 'ir.applieddigital.com']] as const) {
      render(<SmallCapName detail={buildSmallCapDetail(symbol, [])!} tickerPage="not-scanned" />);
      const link = screen.getAllByRole('link', { name: /^Source: / }).find((a) => a.getAttribute('href')?.includes(host));
      // Outside pages open in a new tab, so the reader never leaves the app.
      expect(link?.getAttribute('target'), symbol).toBe('_blank');
      cleanup();
    }
  });

  it('opens the source of every deal not agreed yet, and never says a day it was checked', () => {
    const open = getCapitalEvents().filter((deal) => !isAgreed(deal) && buildSmallCapDetail(deal.symbol ?? '', []));
    for (const symbol of ['UUUU', 'NVX']) expect(open.map((deal) => deal.symbol)).toContain(symbol);
    for (const deal of open) {
      render(<SmallCapName detail={buildSmallCapDetail(deal.symbol!, [])!} tickerPage="not-scanned" />);
      const links = screen.getAllByRole('link', { name: /^Source: / }).filter((a) => a.getAttribute('href') === deal.sourceUrl);
      expect(links, deal.id).toHaveLength(1);
      expect(links[0]!.textContent, deal.id).not.toMatch(/checked|\d{4}-\d{2}/);
      cleanup();
    }
  });

  const NOT_SCANNED = 'Lyra does not scan POWL yet, so it has no score to open.';
  const UNREAD = 'Data unavailable: Lyra could not read its scan, so it cannot say whether it scans POWL.';
  const openPowl = async (data: Partial<Awaited<ReturnType<typeof getDashboardData>>>) => {
    vi.mocked(getDashboardData).mockResolvedValue({ ...demoDashboardData, mode: 'solo', ...data });
    render(await SmallCapNamePage({ params: Promise.resolve({ symbol: 'POWL' }) }));
  };

  it('offers the ticker page only for a company the scan carries', async () => {
    await openPowl({ signals: [scan('POWL', 61, false)] });
    expect(screen.getByRole('link', { name: 'Open POWL' }).getAttribute('href')).toBe('/tickers/POWL');
    expect(document.body.textContent).not.toMatch(/does not scan|cannot say/);
    cleanup();
    // Another name is in the scan; Powell is not.
    await openPowl({ signals: [scan('NVDA', 61, false)] });
    expect(screen.queryByRole('link', { name: 'Open POWL' })).toBeNull();
    expect(document.body.querySelector('a[href^="/tickers/"]')).toBeNull();
    expect(screen.getByText(NOT_SCANNED)).toBeTruthy();
    // With no Open, no button on the page is the gradient one.
    expect(document.querySelectorAll('[class*="lyra-brand-gradient"]')).toHaveLength(0);
  });

  it('offers no ticker page for a retired ticker, by the scan read or by hand', async () => {
    await openPowl({ signals: [scan('POWL', 61, false)], retiredSymbols: ['POWL'] });
    expect(screen.queryByRole('link', { name: 'Open POWL' })).toBeNull();
    expect(screen.getByText(NOT_SCANNED)).toBeTruthy();
    cleanup();
    retiredByHand.push('POWL');
    try {
      await openPowl({ signals: [scan('POWL', 61, false)] });
      expect(screen.queryByRole('link', { name: 'Open POWL' })).toBeNull();
      expect(screen.getByText(NOT_SCANNED)).toBeTruthy();
    } finally {
      retiredByHand.length = 0;
    }
  });

  it('claims neither when the scan could not be read', async () => {
    await openPowl({ signals: [], unavailable: true });
    expect(screen.queryByRole('link', { name: 'Open POWL' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/does not scan/);
    expect(screen.getByText(UNREAD)).toBeTruthy();
  });

  it('shows what is new for a company the scan does not carry, with its risk straight after', async () => {
    stored.POWL = [
      { kind: 'gov_award', symbol: 'POWL', agency: 'US Navy', purpose: 'Switchgear for a shipyard', amountUsd: 4_800_000, date: '2026-12-10', sourceUrl: 'https://www.usaspending.gov/award/CONT_AWD_1', readAt: '2026-12-20T13:00:00Z' },
      { kind: 'insider_buy', symbol: 'POWL', role: 'director', valueUsd: 330_000, date: '2026-12-15', dateIs: 'traded', sourceUrl: 'https://www.sec.gov/Archives/edgar/data/1/1.txt', readAt: '2026-12-20T13:00:00Z' },
    ];
    try {
      await openPowl({ signals: [scan('NVDA', 61, false)] });
    } finally {
      delete stored.POWL;
    }
    expect(screen.getByText(NOT_SCANNED)).toBeTruthy();
    const card = screen.getByRole('region', { name: 'What is new' });
    // Newest first, each opening its record on its source's own site.
    expect(within(card).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['https://www.sec.gov/Archives/edgar/data/1/1.txt', 'https://www.usaspending.gov/award/CONT_AWD_1']);
    expect(card.textContent).toContain('A director bought shares');
    expect(card.textContent).toContain('Switchgear for a shipyard');
    expect(within(card).getByText('Defense contracts are published about 90 days late.')).toBeTruthy();
    const evidence = screen.getByRole('region', { name: 'Evidence' });
    expect(within(evidence).getByText('Risk taken off')).toBeTruthy();
    expect(card.compareDocumentPosition(evidence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.body.textContent).toContain('Filings: SEC · Contracts: USAspending');
  });

  it('says nothing about late contracts when no contract is listed', async () => {
    stored.POWL = [{ kind: 'insider_buy', symbol: 'POWL', role: 'director', valueUsd: 330_000, date: '2026-12-15', dateIs: 'traded', sourceUrl: 'https://www.sec.gov/Archives/edgar/data/1/1.txt', readAt: '2026-12-20T13:00:00Z' }];
    try {
      await openPowl({ signals: [scan('NVDA', 61, false)] });
    } finally {
      delete stored.POWL;
    }
    expect(screen.getByRole('region', { name: 'What is new' }).textContent).not.toMatch(/Defense/);
  });

  it('has no "What is new" card, and names no source for one, when nothing is stored', async () => {
    await openPowl({ signals: [scan('POWL', 61, false)] });
    expect(screen.queryByText('What is new')).toBeNull();
    expect(document.body.textContent).not.toMatch(/USAspending|Filings: SEC/);
  });

  it('is a page only for a small company in the research', async () => {
    vi.mocked(getDashboardData).mockResolvedValue({ ...demoDashboardData, mode: 'solo' });
    await expect(SmallCapNamePage({ params: Promise.resolve({ symbol: 'NVDA' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    render(await SmallCapNamePage({ params: Promise.resolve({ symbol: 'powl' }) }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('POWL');
  });
});

describe('/supply-chain?theme=', () => {
  it('opens on the theme a link names, and on the first theme otherwise', () => {
    // The head names the theme under "Supply chains"; its thesis is behind How it works.
    const sub = () => screen.getByRole('heading', { level: 1 }).nextElementSibling?.textContent;
    render(<SupplyChainGraph initialSlug="power-grid" />);
    expect(sub()).toBe(plainThemeName(getTheme('power-grid')!.name));
    cleanup();
    render(<SupplyChainGraph initialSlug="no-such-theme" />);
    expect(sub()).toBe(plainThemeName(getThemes()[0].name));
  });
});

describe('what a company does comes from its own research words', () => {
  it('keeps VOYG on the defence payloads step, and says what it does in its own words rather than its first node', () => {
    const voyg = THEME_COMPANIES.find((company) => company.symbol === 'VOYG')!;
    expect(voyg.nodes).toEqual(['space-defence-payloads']);
    expect(voyg.whatItDoes).toBe('Commercial space station (Starlab) and defence technology');
    expect(voyg.whyItMatters).toBe('Building a space station takes years of design and testing on Earth first.');
    expect(voyg.evidenceSummary).toBe('Voyager said the planned Starlab station had passed 39 milestones by the end of September 2026. The release gives no launch date.');
    const row = buildSmallCapsView([]).rows.find((entry) => entry.symbol === 'VOYG');
    expect(row?.sub).toBe(voyg.whatItDoes);
  });

  it('falls back to the value-chain step where a company has no words of its own', () => {
    const rklb = THEME_COMPANIES.find((company) => company.symbol === 'RKLB')!;
    expect(rklb.whatItDoes).toBeUndefined();
  });
});
