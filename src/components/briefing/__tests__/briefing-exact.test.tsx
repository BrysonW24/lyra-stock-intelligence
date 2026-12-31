// @vitest-environment jsdom
/**
 * /briefing as explore-briefing-v3.html draws it: the edition's age first when it is not tonight's, short section
 * chips, one card of rows with their price and move, the week's editions as dots, an item and an earlier evening each
 * in a view of their own, the source line, and the two states with no edition: none yet, and a read that failed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { briefingFromRow } from '@/lib/briefing';
import { BriefingView } from '../BriefingView';

vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }), usePathname: () => '/briefing', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/updates/use-company-sizes', () => ({ useCompanySizes: () => () => 'mega' }));

beforeEach(() => {
  // 1pm in Sydney on Sun 13 Dec 2026.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T02:00:00Z'));
  window.history.replaceState(null, '', '/briefing');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const item = (headline: string, extra: Record<string, unknown> = {}) => ({
  headline, theme: 'agi-infrastructure', desk: 'news', listed: true, lyra_symbols: ['NBIS'],
  what_happened: 'A 364-day loan for data centres and GPUs.', why_it_matters: 'Bridge money, due within a year.', risks: 'It must be refinanced.',
  not_disclosed: 'collateral, covenants, amount drawn.', sources: [{ label: 'Nebius release', url: 'https://nebius.example/loan' }], ...extra,
});
const LOAN = 'Nebius lines up a $3.5 billion Citi loan';
const edition = (date: string, items: unknown[], extra: Record<string, unknown> = {}) => briefingFromRow({ payload: { date, items, ...extra } })!;
const none = { mode: 'none' } as never;
/** Words as a reader sees them: a line's last words are kept together with a no-break space. */
const words = (el: Element) => (el.textContent ?? '').replace(/\u00a0/g, ' ');
const companies = { NBIS: { name: 'Nebius Group', industry: 'AI cloud' }, MSFT: { name: 'Microsoft', industry: 'Software' } };
/** Friday's close, read on the Sunday. */
const friday = (symbol: string) => ({ symbol, priceDay: '2026-12-11', priceFinal: true });
const prices = {
  NBIS: { value: 'US$82.40', move: { text: '+1.2%', side: 'up' as const, day: friday('NBIS') } },
  MSFT: { value: 'US$512.10', move: { text: '-0.4%', side: 'down' as const, day: friday('MSFT') } },
};
const card = (name: string) => screen.getByRole('region', { name });

describe('an edition', () => {
  it('says first how old an edition is when it is not tonight\'s, amber only once the briefing has stopped', () => {
    render(<BriefingView briefings={[edition('2026-10-24', [item(LOAN)])]} source="live" book={none} />);
    const notice = screen.getByRole('status');
    expect(words(notice)).toContain('The last briefing is 50 days old. Sat 24 Oct');
    expect(words(notice)).toContain('The evening AI briefing is paused');
    expect(screen.getByText('Sat 24 Oct · evening edition')).toBeTruthy();
    expect(card('1 item').textContent).toContain('Checked against its source');
    const stoppedLook = notice.className;
    cleanup();
    // Yesterday's is the usual gap until the evening.
    render(<BriefingView briefings={[edition('2026-12-12', [item(LOAN)])]} source="live" book={none} />);
    const usual = screen.getByRole('status');
    expect(words(usual)).toContain('The last briefing is from yesterday.');
    expect(words(usual)).not.toContain('paused');
    expect(usual.className).not.toBe(stoppedLook);
    cleanup();
    render(<BriefingView briefings={[edition('2026-12-13', [item(LOAN)])]} source="live" book={none} />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(card('1 item tonight')).toBeTruthy();
  });

  it('names each section with items by a short chip, and a picked one keeps only its rows', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [
      item(LOAN),
      item('A lab files to list', { theme: 'other', desk: 'ipo', lyra_symbols: [] }),
      item('A small cap wins a grid order', { theme: 'other', desk: 'small_cap', lyra_symbols: [] }),
    ])]} source="live" book={none} />);
    const chips = screen.getByRole('group', { name: 'Sections' });
    expect([...chips.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['All 3', 'AI labs', 'IPOs', 'Small caps']);
    expect(within(card('3 items tonight')).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(within(chips).getByRole('button', { name: 'IPOs' }));
    const [only, ...others] = within(card('1 of 3 items')).getAllByRole('listitem');
    expect(only!.textContent).toBe('A lab files to listIPOs');
    expect(others).toEqual([]);
  });

  it('leads a row with its price and that day\'s move, says the day once over them, and draws no arrow', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [
      item(LOAN), item('Microsoft plans a data centre', { lyra_symbols: ['MSFT'] }), item('A lab files to list', { theme: 'other', desk: 'ipo', lyra_symbols: [] }),
    ])]} source="live" companies={companies} prices={prices} book={none} />);
    const list = card('3 items tonight');
    expect(list.textContent).toContain('Each checked against its source · moves are from Friday');
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('button')!.textContent)).toEqual([
      `${LOAN}NBIS · AI labsUS$82.40+1.2%`, 'Microsoft plans a data centreMSFT · AI labsUS$512.10-0.4%', 'A lab files to listIPOs',
    ]);
    expect(within(rows[0]!).getByText('+1.2%').className).toContain('text-positive');
    expect(within(rows[1]!).getByText('-0.4%').className).toContain('text-negative');
    for (const row of rows) expect(row.querySelector('button')!.lastElementChild!.tagName).not.toBe('svg');
    expect(document.body.textContent).toContain('Prices: Yahoo Finance');
  });

  it('gives no figure, no day and no price source where no price was read', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [item(LOAN)])]} source="live" companies={companies} book={none} />);
    expect(card('1 item tonight').querySelector('[data-headline-value]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/moves? (?:are|is)|Prices:/);
  });

  it('opens the stock\'s page from the logo and the item from the rest of the row', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [item(LOAN)], { model: 'claude-opus-5-5', searches: 16, fetches: 6, removed: 2 })]}
      source="live" companies={companies} book={none} />);
    const logo = screen.getByRole('link', { name: 'NBIS page' });
    expect(logo.getAttribute('href')).toBe('/tickers/NBIS');
    expect(logo.closest('button')).toBeNull();
    expect(words(document.body)).toContain('Researched by Claude Opus 5.5 · 16 searches, 6 pages opened · 2 items removed by the checks · Research, not advice');
  });

  it('never prints a model id, even for a Claude model it has no name for', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [item(LOAN)], { model: 'claude-next-9', searches: 1, fetches: 1 })]} source="live" companies={companies} book={none} />);
    expect(document.body.textContent).toContain('Researched by Claude · 1 search, 1 page opened');
    expect(document.body.textContent).not.toContain('claude-next-9');
  });

  it('leads a researched item with its takeaway, whole, with its ticker and section under it', () => {
    // As the researched writer stores them: the headline is the company or subject, the lead is the sentence.
    render(<BriefingView briefings={[edition('2026-12-13', [
      item('TTM Technologies (Nasdaq: TTMI)', { lead: 'TTM adds a plant for AI server boards.', lyra_symbols: [], ticker: 'TTMI', exchange: 'Nasdaq' }),
      item('Flapping Airplanes', { lead: 'Flapping Airplanes raises money to train models on less data.', lyra_symbols: [], listed: false }),
      item('Finland data centre', { lead: 'Nebius triples its power there by 2027.' }),
    ], { model: 'claude-opus-5-5', searches: 16, fetches: 6 })]} source="live" companies={companies} book={none} />);
    const rows = within(card('3 items tonight')).getAllByRole('listitem').map((row) => row.querySelector('button')!);
    expect(rows.map((row) => row.textContent)).toEqual([
      'TTM adds a plant for AI server boards.TTMI · AI labs',
      'Flapping Airplanes raises money to train models on less data.AI labs',
      // The headline's own subject, when neither the ticker nor the takeaway says it.
      'Nebius triples its power there by 2027.NBIS · Finland data centre · AI labs',
    ]);
    // Every word shows: a cut takeaway would lose its figure.
    for (const row of rows) expect(row.innerHTML).not.toMatch(/line-clamp|truncate/);
  });

  it('puts the name in front of a takeaway that starts mid-sentence, and leaves a name that starts small alone', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [
      item('Micron', { lead: 'breaks ground on $100 billion AI megafab in upstate New York', lyra_symbols: [], ticker: 'MU' }),
      item('Constellation (Nasdaq: CEG)', { lead: 'signs a 20-year power deal with Google.', lyra_symbols: [], ticker: 'CEG' }),
      item('xAI', { lead: 'xAI\'s new data centre opens in Memphis.', lyra_symbols: [], listed: false }),
    ], { provider: 'groq', model: 'openai/gpt-oss-120b' })]} source="live" book={none} />);
    expect(screen.getByText('Micron breaks ground on $100 billion AI megafab in upstate New York')).toBeTruthy();
    expect(screen.getByText('Constellation signs a 20-year power deal with Google.')).toBeTruthy();
    expect(screen.getByText('xAI\'s new data centre opens in Memphis.')).toBeTruthy();
  });

  it('heads a free item with its takeaway, since its headline is only the company\'s name', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [
      item('Micron', { lead: 'Micron breaks ground on a $100 billion AI chip plant.', lyra_symbols: [], ticker: 'MU', theme: 'semiconductors' }),
    ], { provider: 'groq', model: 'openai/gpt-oss-120b', fetches: 6 })]} source="live" book={none} />);
    expect(screen.getByRole('button', { name: /Micron breaks ground/ }).textContent).toContain('MU · Semiconductors');
    expect(words(document.body)).toContain('Written by a free open-source model · 6 pages opened · Research, not advice');
    // The model's id means nothing to a reader (seen on /briefing, 21 Dec).
    expect(document.body.textContent).not.toMatch(/gpt-oss|groq/i);
  });

  it('keeps the fun fact, with its source, in a closed row, and draws none when the edition has none', () => {
    const fact = { fun_fact: { text: 'The first share was traded in 1602.', source: 'A museum', url: 'https://museum.example/fact' } };
    render(<BriefingView briefings={[edition('2026-12-13', [item(LOAN)], fact)]} source="live" book={none} />);
    const row = screen.getByText('Fun fact').closest('details')!;
    expect(row.open).toBe(false);
    expect(row.textContent).toContain('The first share was traded in 1602.');
    expect(row.querySelector('a')?.getAttribute('href')).toBe('https://museum.example/fact');
    cleanup();
    render(<BriefingView briefings={[edition('2026-12-13', [item(LOAN)])]} source="live" book={none} />);
    expect(screen.queryByText('Fun fact')).toBeNull();
  });
});

describe('an opened item', () => {
  const two = edition('2026-12-13', [
    item('Microsoft (Nasdaq: MSFT)', { lead: 'Microsoft signs a chip deal.', lyra_symbols: ['MSFT', 'NBIS'], what_happened: 'The first story. It has two parts.' }),
    item('Microsoft (Nasdaq: MSFT)', { lead: 'Microsoft opens a data centre.', lyra_symbols: ['MSFT'], what_happened: 'The second story.' }),
  ]);

  it('is a view of its own: what happened, why it matters, the risks, what was not disclosed, its theme and its source last', () => {
    render(<BriefingView briefings={[two]} source="live" companies={companies} prices={prices} book={none} />);
    fireEvent.click(screen.getByRole('button', { name: /^Microsoft signs a chip deal/ }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('AI Briefing');
    expect(screen.getByText('Sun 13 Dec · item 1 of 2')).toBeTruthy();
    const head = card('The item');
    expect(head.textContent).toContain('MSFT · Microsoft · Software');
    // The move says its own day here, where no line over it does.
    expect(head.querySelector('[data-headline-value]')!.textContent).toBe('US$512.10-0.4% on Friday');
    const said = within(card('What it says')).getAllByRole('listitem').map(words);
    expect(said).toEqual([
      'What happenedThe first story. It has two parts.', 'Why it mattersBridge money, due within a year.', 'RisksIt must be refinanced.',
      'Not disclosedcollateral, covenants, amount drawn.', 'ThemeAI labs and infrastructure', expect.stringMatching(/NBISNebius Group$/), expect.stringMatching(/^SourceNebius release/),
    ]);
    // One sentence to a line.
    expect(screen.getByText('It has two parts.')).toBeTruthy();
    expect(screen.queryByText('The second story.')).toBeNull();
    expect(screen.getByRole('link', { name: /^Theme/ }).getAttribute('href')).toBe('/themes/agi-infrastructure');
    expect(screen.getByRole('link', { name: /Nebius Group/ }).getAttribute('href')).toBe('/tickers/NBIS');
    const source = screen.getByRole('link', { name: /Nebius release/ });
    expect(source.getAttribute('href')).toBe('https://nebius.example/loan');
    expect(source.getAttribute('target')).toBe('_blank');
  });

  it('leaves out what was not stored', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [item('A lab files to list', { theme: 'other', desk: 'ipo', lyra_symbols: [], not_disclosed: '' })])]} source="live" book={none} />);
    fireEvent.click(screen.getByRole('button', { name: /^A lab files to list/ }));
    const said = card('What it says');
    expect(said.textContent).not.toContain('Not disclosed');
    expect(within(said).queryByRole('link', { name: /^Theme/ })).toBeNull();
    expect(document.querySelector('[data-headline-value]')).toBeNull();
  });

  it('has an address of its own, and Back returns to the row it was opened from', async () => {
    render(<BriefingView briefings={[two]} source="live" book={none} />);
    const row = screen.getByRole('button', { name: /^Microsoft opens a data centre/ });
    row.focus();
    fireEvent.click(row);
    expect(new URLSearchParams(window.location.search).get('story')).toMatch(/^2026-12-13\./);
    expect(screen.getByText('Sun 13 Dec · item 2 of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(card('2 items tonight')).toBeTruthy());
    expect(window.location.search).toBe('');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Microsoft opens a data centre/ }));
  });
});

describe('earlier editions', () => {
  // Sun 13, Sat 12, Fri 11, Wed 9, and one from before the week drawn.
  const five = ['2026-12-13', '2026-12-12', '2026-12-11', '2026-12-09', '2026-12-04'].map((date, i) => edition(date, Array.from({ length: i + 1 }, (_, n) => item(`Story ${date} ${n}`))));

  it('draws the week as dots: tonight, an evening with one, and a hollow one for none', () => {
    render(<BriefingView briefings={five} source="live" book={none} />);
    const earlier = card('Earlier editions');
    const line = within(earlier).getByRole('group', { name: 'The seven evenings to Sun 13 Dec: 4 with an edition, none on Mon 7 Dec, Tue 8 Dec and Thu 10 Dec' });
    expect([...line.querySelectorAll('[data-date-dot]')].map((dot) => [dot.getAttribute('data-date-dot'), dot.tagName])).toEqual([
      ['Mon 7 Dec', 'SPAN'], ['Tue 8 Dec', 'SPAN'], ['Wed 9 Dec', 'BUTTON'], ['Thu 10 Dec', 'SPAN'], ['Fri 11 Dec', 'BUTTON'], ['Sat 12 Dec', 'BUTTON'], ['Sun 13 Dec', 'SPAN'],
    ]);
    expect(within(within(earlier).getByRole('list', { name: 'What the dots mean' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Tonight', 'An edition', 'None']);
    for (const text of ['7 Dec', '10 Dec', '13 Dec']) expect(within(line).getByText(text)).toBeTruthy();
  });

  it('gives the one before as a row, with every older one under Show older', () => {
    render(<BriefingView briefings={five} source="live" book={none} />);
    const earlier = card('Earlier editions');
    expect(within(earlier).getByRole('button', { name: /^Sat 12 Dec ?2 items$/ })).toBeTruthy();
    const older = within(earlier).getByText('Show older').closest('details')!;
    expect(older.open).toBe(false);
    expect([...older.querySelectorAll('ul button')].map((row) => row.textContent)).toEqual(['Fri 11 Dec3 items', 'Wed 9 Dec4 items', 'Fri 4 Dec5 items']);
  });

  it('opens an evening from its dot in a view of its own, with no second week under it, and Back returns', async () => {
    render(<BriefingView briefings={five} source="live" book={none} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fri 11 Dec, 3 items' }));
    expect(screen.getByText('Fri 11 Dec · evening edition')).toBeTruthy();
    // Opened on purpose, so its age is not news.
    expect(screen.queryByRole('status')).toBeNull();
    expect(card('3 items')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Earlier editions' })).toBeNull();
    expect(window.location.search).toBe('?edition=2026-12-11');
    // An item of it opens too, and Back goes one step at a time.
    fireEvent.click(screen.getByRole('button', { name: /^Story 2026-12-11 1/ }));
    expect(screen.getByText('Fri 11 Dec · item 2 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(card('3 items')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(card('1 item tonight')).toBeTruthy());
  });

  it('leaves the line of nights out when a source did not answer, and keeps the rows', () => {
    render(<BriefingView briefings={five.slice(0, 2)} source="live" failed book={none} />);
    const earlier = card('Earlier editions');
    expect(earlier.querySelector('[data-date-dot]')).toBeNull();
    expect(within(earlier).queryByRole('list', { name: 'What the dots mean' })).toBeNull();
    expect(within(earlier).getByRole('button', { name: /^Sat 12 Dec ?2 items$/ })).toBeTruthy();
  });

  it('calls the newest one Newest when it is not tonight\'s, and draws no card with nothing earlier', () => {
    render(<BriefingView briefings={five.slice(1, 3)} source="live" book={none} />);
    expect(within(card('Earlier editions')).getByText('Newest')).toBeTruthy();
    cleanup();
    render(<BriefingView briefings={five.slice(0, 1)} source="live" book={none} />);
    expect(screen.queryByRole('region', { name: 'Earlier editions' })).toBeNull();
  });

  it('says so when the evening asked for is not held, and shows the newest', () => {
    window.history.replaceState(null, '', '/briefing?edition=2026-11-01');
    render(<BriefingView briefings={five} source="live" edition="2026-11-01" book={none} />);
    expect(words(screen.getByRole('status'))).toContain('That evening is not in these briefings.');
    expect(card('1 item tonight')).toBeTruthy();
  });
});

describe('an edition found while a source did not answer', () => {
  it('offers a route out of an unavailable or old archive but keeps a recent edition clear', () => {
    for (const date of [null, '2026-10-24', '2026-12-12']) {
      render(<BriefingView briefings={date ? [edition(date, [item(LOAN)])] : []} source={date ? 'live' : 'none'} failed book={none} />);
      const fallback = screen.queryByRole('link', { name: 'Read Updates instead' });
      if (date === '2026-12-12') expect(fallback).toBeNull();
      else expect(fallback?.getAttribute('href')).toBe('/updates');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
      cleanup();
    }
  });

  it('does not promise a complete archive when a deep link misses and the read failed', () => {
    window.history.replaceState(null, '', '/briefing?edition=2026-11-01');
    render(<BriefingView briefings={[edition('2026-12-13', [item(LOAN)])]} source="live" edition="2026-11-01" failed book={none} />);
    expect(words(screen.getByRole('status'))).toContain('Only the editions that loaded are shown.');
    expect(document.body.textContent).not.toContain('They are the newest ones Lyra holds.');
  });

  it('says when the research for an edition finished, and nothing when that was not kept', () => {
    render(<BriefingView briefings={[{ ...edition('2026-12-12', [item(LOAN)]), generatedAt: '2026-12-12T09:40:00Z' }]} source="live" book={none} />);
    expect(words(document.body)).toContain('Research finished Sat 12 Dec, 8:40pm Sydney');
    cleanup();
    render(<BriefingView briefings={[edition('2026-12-12', [item(LOAN)])]} source="live" book={none} />);
    expect(words(document.body)).not.toContain('Research finished');
  });

  it('labels an actual saved edition and its publication time without calling an old copy current', () => {
    const copy = { ...edition('2026-12-12', [item(LOAN)]), savedCopy: true as const, generatedAt: '2026-12-12T09:40:00Z' };
    render(<BriefingView briefings={[copy]} source="live" failed book={none} />);
    expect(words(document.body)).toContain('Saved edition · published Sat 12 Dec, 8:40pm Sydney');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText('1 item tonight')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Nebius lines up/ }));
    expect(words(document.body)).toContain('Saved edition · published Sat 12 Dec, 8:40pm Sydney');
  });

  it('says a newer one may be missing, with Try again, in place of its age', () => {
    render(<BriefingView briefings={[edition('2026-10-24', [item(LOAN)])]} source="live" failed book={none} />);
    const notice = words(screen.getByRole('status'));
    expect(notice).toContain('A newer briefing may be missing.');
    expect(notice).toContain('The newest one that did is Sat 24 Oct');
    expect(document.body.textContent).not.toMatch(/last briefing is|days old/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    // The edition it did find still shows.
    expect(screen.getByRole('button', { name: /Nebius lines up/ })).toBeTruthy();
  });

  it('says nothing is missing when tonight\'s was found', () => {
    render(<BriefingView briefings={[edition('2026-12-13', [item(LOAN)])]} source="live" failed book={none} />);
    expect(screen.queryByText(/may be missing/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});

describe('no edition', () => {
  it('says there is none yet and points to Updates', () => {
    render(<BriefingView briefings={[]} source="none" book={none} />);
    expect(screen.getByText('No edition yet')).toBeTruthy();
    expect(within(card('No briefing yet')).getByText('No briefing yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Read Updates instead' }).getAttribute('href')).toBe('/updates');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says the page did not load when a source did not answer, with Try again and nothing stale', () => {
    render(<BriefingView briefings={[]} source="none" failed book={none} />);
    expect(screen.getByText('Could not load')).toBeTruthy();
    expect(words(screen.getByRole('alert'))).toContain('This page did not load. Nothing is shown rather than something out of date.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText('No briefing yet')).toBeNull();
  });
});
