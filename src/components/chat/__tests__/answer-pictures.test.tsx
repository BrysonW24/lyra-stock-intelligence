// @vitest-environment jsdom
/**
 * The parts of an answer that code draws, as ask-v3.html draws them: the pulse line and the sources with their list
 * (frames 4 and 6), what moved the reader's portfolio (frame 5) and a company's five checks (frame 5b).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { MouseEvent, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CardLevel } from '@/components/chat/CardPrice';
import { ChatWidget } from '@/components/chat/ChatWidget';
import { answerMade } from '@/lib/ai/answer-made';
import { forgetPortfolioFrame } from '@/lib/request-portfolio-frame';

vi.mock('@/lib/supabase/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase/client')>()),
  isSupabaseConfigured: () => true,
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className} onClick={(event: MouseEvent) => event.preventDefault()}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetPortfolioFrame();
});

const DATES = ['2026-11-24', '2026-12-10', '2026-12-24'];
const FRAME = { audPerUsd: 1.5, rateSession: null, indices: { USD: { dates: DATES, closes: [100, 101, 102] }, AUD: { dates: DATES, closes: [100, 100, 101] } } };

/** Asks one question and gives it this reply. Returns the answer on screen, and every request for closes. */
async function answer(reply: Record<string, unknown>, closes: Record<string, unknown> | null = {}, question = 'A question') {
  const asked: string[] = [];
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/ai/status') return Response.json({ freeAvailable: true, authenticated: true });
    if (url === '/api/portfolio/frame') return Response.json(FRAME);
    if (url === '/api/holdings/closes') {
      asked.push(String(init?.body));
      return closes ? Response.json({ closes }) : new Response(null, { status: 500 });
    }
    return Response.json({ ok: true, text: 'Here is the answer.', ...reply });
  }));
  render(<ChatWidget open onClose={() => {}} />);
  const box = await screen.findByPlaceholderText('Ask a question');
  fireEvent.change(box, { target: { value: question } });
  fireEvent.keyDown(box, { key: 'Enter' });
  return { card: (await screen.findByText('Here is the answer.')).closest('[data-answer]') as HTMLElement, asked };
}

const SOURCES = [
  { kind: 'scan', name: "Today's scan", said: "Today's scan, 9:41pm", detail: '62 names read · 9:41pm Sydney', href: '/radar' },
  { kind: 'prices', name: 'Yahoo Finance prices', detail: 'Prices and daily closes · Thu 24 Dec' },
  { kind: 'score', name: 'How the score works', detail: 'Price and volume only', href: '/account/how-it-works#score' },
];

describe('company evidence ahead of the scan', () => {
  const title = 'SEC annual accounts, year to 2026-06-30';
  const url = 'https://www.sec.gov/edgar/browse/?CIK=1234';
  const research = [{ symbol: 'HLDN', lines: [
    { title: 'Score changes', detail: 'HLDN +4 points.', comparison: { text: 'One scan score rose.', source: 'Lyra daily close 2026-12-18' } },
    { title, url, detail: 'Passes 4 of 5 checks.', business: {
      change: 'Sales rose 21% year on year.', context: 'Cash from operations fell short of spending on long-term assets.',
      source: 'SEC annual accounts, year to 30 Jun 2026, filed 20 Aug 2026',
    } },
    { title: 'Price against other scanned names', detail: 'The price is 28.0 times a year of its profit.',
      comparison: { text: 'The price was 28.0 times annual profit.', others: 'The middle of 80 other scanned companies was 22.0 times.',
        source: 'Finnhub, stored 18 Dec 2026.', othersSource: 'Others stored 17 Dec 2026' } },
    { title: 'Finnhub snapshot', detail: 'Revenue growth year on year 13%.', business: {
      change: 'Sales rose 13% year on year.', context: 'Earnings per share fell 8% year on year.', source: 'Finnhub, stored 18 Dec 2026',
    } },
  ] }];

  it('leads with the filed change and cash shortfall, with the calculation and original link one tap away', async () => {
    const { card } = await answer({ research, pulse: 'Pulse: the score is up' }, {}, 'What changed at HLDN?');
    const lead = card.querySelector('[data-business-read]')!;
    expect(lead.textContent).toContain('HLDN · Sales rose 21% year on year.');
    expect(lead.textContent).toContain('Cash from operations fell short');
    expect(lead.textContent).toContain('filed 20 Aug 2026');
    expect(lead.textContent).toContain('80 other scanned companies');
    const comparisonLines = [...lead.querySelectorAll('span.block')].map((line) => line.textContent);
    expect(comparisonLines).toEqual([
      'The price was 28.0 times annual profit.', 'The middle of 80 other scanned companies was 22.0 times.',
      'Finnhub, stored 18 Dec 2026.', 'Others stored 17 Dec 2026',
    ]);
    expect(lead.textContent).not.toMatch(/score|13%|8%/);
    expect(card.textContent!.indexOf('Sales rose')).toBeLessThan(card.textContent!.indexOf('Pulse:'));
    const summary = within(card).getByText('Behind the read on HLDN');
    expect(summary.closest('details')?.open).toBe(false);
    fireEvent.click(summary);
    expect(summary.closest('details')?.open).toBe(true);
    expect(within(card).getByRole('link', { name: 'Open source for ' + title }).getAttribute('href')).toBe(url);
  });

  it('opens the stock page question with the filing and the newer event, never the older annual change', async () => {
    const lines = [{ title: 'Since its last results', sinceResults: true, detail: 'Sales up 12% (Results to 30 Sep, filed 12 Nov).',
      more: ['US Army contract, US$48m so far (contract, 1 Dec).'] }, ...research[0]!.lines];
    const { card } = await answer({ research: [{ symbol: 'HLDN', lines }] }, {}, 'What changed since its last results?');
    const lead = card.querySelector('[data-business-read]')!;
    expect(lead.textContent).toContain('filed 12 Nov');
    expect(lead.textContent).toContain('US$48m so far');
    expect(lead.textContent).not.toMatch(/21%|13%|because/);
  });

  it.each(['Why did the HLDN price fall despite growing sales?', 'What changed in my portfolio?', 'What changed at HLDN this quarter?'])(
    'does not imply annual results answer “%s”', async (question) => {
      const { card } = await answer({ research }, {}, question);
      expect(card.querySelector('[data-business-read]')).toBeNull();
      expect(within(card).getByText('Behind the read on HLDN')).toBeTruthy();
    });

  it('does not cite a scan under an answer when only the guides were available', async () => {
    const made = answerMade({
      scanned: 0, scanAge: '3 hours ago', book: { where: null, given: [], unread: [], withheld: false },
      research: [], researchFailed: [], trades: 'none', alerts: 'none', recalled: false, limits: false, market: false,
      guides: true, funds: 'not-connected', listings: 'none', calendar: 'none', rows: 0,
    });
    const { card } = await answer({ made });
    expect(screen.getByText('The scan was unavailable for this answer')).toBeTruthy();
    expect(card.textContent).not.toMatch(/3 hours ago|scan of 0 names/);
    expect(card.textContent).toContain("Lyra's own guides");
  });
});

describe('the pulse line and the sources', () => {
  it("opens the answer with the pulse, before the AI's words, and ends it with where it came from", async () => {
    const { card } = await answer({ pulse: 'Pulse: all 3 names below rose today', sources: SOURCES });
    const words = card.textContent!;
    expect(words.indexOf('Pulse: all 3 names below rose today')).toBeLessThan(words.indexOf('Here is the answer.'));
    expect(words).toContain("Sources: Today's scan, 9:41pm · Yahoo Finance prices");
    // How the score works is how, not where from, so only the list has it.
    expect(words).not.toContain('How the score works');
  });

  it('opens the whole list one tap down, each with its time and the page it opens, and Escape closes it', async () => {
    const { card } = await answer({ sources: SOURCES });
    fireEvent.click(within(card).getByRole('button', { name: "Today's scan, 9:41pm" }));
    const list = await screen.findByRole('dialog', { name: 'Where this came from' });
    expect(within(list).getByText('62 names read · 9:41pm Sydney')).toBeTruthy();
    expect(within(list).getByRole('link', { name: /Today's scan/ }).getAttribute('href')).toBe('/radar');
    expect(within(list).getByRole('link', { name: /How the score works/ }).getAttribute('href')).toBe('/account/how-it-works#score');
    // A source with no page of its own is said, and is not a link that goes nowhere.
    expect(within(list).queryByRole('link', { name: /Yahoo Finance prices/ })).toBe(null);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Where this came from' })).toBe(null));
    expect(screen.getByRole('dialog', { name: 'Ask Lyra' })).toBeTruthy();
  });

  it('draws neither for an answer that came with none', async () => {
    const { card } = await answer({});
    expect(card.querySelector('[data-pulse]')).toBe(null);
    expect(card.querySelector('[data-sources]')).toBe(null);
  });
});

const BOOK = {
  bars: [{ name: 'NWRA', money: 410, text: '+A$410' }, { name: 'BHP.AX', money: -115, text: '-A$115' }],
  names: ['NWRA', 'BHP.AX'], pages: ['NWRA', 'BHP.AX'], notes: ['Rate of 24 Dec: European Central Bank'],
};

describe('what moved the portfolio', () => {
  it('draws a bar a holding, then the one that fell most over 30 days beside its own index', async () => {
    const { card, asked } = await answer(
      { pulse: 'Pulse: up 0.7% today', book: BOOK, goStep: { label: 'Open my Portfolio', href: '/portfolio' } },
      { NWRA: { dates: DATES, closes: [100, 101, 103] }, 'BHP.AX': { dates: DATES, closes: [100, 95, 92] } },
    );
    const bars = within(within(card).getByRole('list', { name: 'What each holding added or took, in money' })).getAllByRole('listitem');
    expect(bars.map((bar) => bar.textContent)).toEqual(['NWRA+A$410', 'BHP.AX-A$115']);
    expect(within(card).getByText('Rate of 24 Dec: European Central Bank')).toBeTruthy();
    const fall = (await within(card).findByText('BHP.AX is down 8% over 30 days')).closest('a')!;
    expect(fall.textContent).toContain('The ASX 200 rose 1%');
    expect(fall.getAttribute('href')).toBe('/tickers/BHP.AX');
    // Tickers alone leave the page: no share count, price or total.
    expect(asked).toEqual([JSON.stringify({ symbols: ['BHP.AX', 'NWRA'], range: '1y' })]);
    expect(screen.getByRole('link', { name: /Open my Portfolio/ }).getAttribute('href')).toBe('/portfolio');
  });

  it('says so when the 30 days could not be read, and opens no page from it', async () => {
    const { card } = await answer({ book: { ...BOOK, names: ['QRSA'], pages: ['QRSA'] } }, null);
    expect((await within(card).findByText('30 days of prices did not load')).closest('a')).toBe(null);
  });
});

describe("a company's five checks", () => {
  const ACCOUNTS = {
    symbol: 'ADBE',
    fails: [{ name: 'Can cover its long-term debt', why: 'Long-term debt is more than cash plus four years of free cash' }],
    passes: ['Made a profit', 'Grew its sales'], missing: ['Kept its share count steady'],
    debt: { owed: 6.2e9, line: 5.1e9, owedWords: 'US$6.2bn', lineWords: 'US$5.1bn' },
  };

  it('puts the check that fails first, with the debt drawn against the most that passes', async () => {
    const { card } = await answer({ pulse: 'Pulse: 2 of 4 checks pass, 1 fails, 1 not in the filing', accounts: ACCOUNTS });
    const words = card.textContent!;
    expect(words.indexOf('Fails: can cover its long-term debt')).toBeGreaterThan(-1);
    expect(words.indexOf('Fails: can cover its long-term debt')).toBeLessThan(words.indexOf('Passes: 2 checks'));
    expect(within(card).getByRole('img', { name: 'Long-term debt US$6.2bn, against US$5.1bn, the most that passes' })).toBeTruthy();
    // The figure leaves out short-term borrowing, so its name says so wherever it is shown.
    expect(card.querySelector('[data-debt]')!.textContent).toContain('Long-term debt');
    expect(within(card).getByText('Made a profit. Grew its sales.')).toBeTruthy();
    expect(within(card).getByText('Not in the filing: 1 check')).toBeTruthy();
    // A check that is not met differs by its shape, a ring, and is never red.
    expect(card.querySelector('[data-mark="fail"]')!.className).not.toContain('negative');
  });

  it('draws no debt bar when that check passes', async () => {
    const { card } = await answer({ accounts: { ...ACCOUNTS, fails: [], debt: undefined } });
    expect(card.querySelector('[data-debt]')).toBe(null);
    expect(card.textContent).not.toContain('Fails:');
  });
});

describe("the reader's level on a card", () => {
  it('is keyed 30 days when the prices go back that far, and says when the last one is not a close yet', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ closes: { QRSB: { dates: DATES, closes: [100, 101, 102], lastDayFinished: false } } })));
    render(<CardLevel symbol="QRSB" level={101} />);
    expect(await screen.findByText('30 days')).toBeTruthy();
    expect(screen.getByRole('img', { name: /^QRSB daily closes from Yahoo Finance, and the price so far on the last day, 24 Nov to 24 Dec/ })).toBeTruthy();
    // Said on the card too, not only to someone who hears the chart read out.
    expect(document.querySelector('[data-level-from]')?.textContent).toBe('Daily closes: Yahoo Finance');
  });
});
