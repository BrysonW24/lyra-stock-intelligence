// @vitest-environment jsdom
/** The research record a signed-in reader sees: what is new, what they sorted, what crossed, and what was not read. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SavedViews } from '@/components/research/SavedViews';
import { QuestionsOnHome, QuestionsOnStock } from '@/components/research/QuestionWaysIn';
import { SaveQuestionSheet } from '@/components/research/QuestionSheets';
import { SaveAnswerQuestion } from '@/components/research/SaveQuestion';
import type { CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { forgetOwner } from '@/lib/device-owner';
import type { EvidenceRead } from '@/lib/research-evidence-types';
import { readQuestions, type ResearchQuestion } from '@/lib/research-questions';
import { forgetScoreHistory } from '@/components/wire/score-history';
import { forgetCloses } from '@/lib/request-holding-closes';
import { forgetLooks } from '@/lib/use-research-questions';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a>,
}));
const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/saved', useSearchParams: () => new URLSearchParams() }));

const KEY = 'lyra.researchQuestions.v1';
const FILING = { id: 'f', title: 'Filed about a major agreement', source: 'SEC filing', day: '2026-12-24', href: 'https://www.sec.gov/f' };
const HEADLINE = { id: 'h', title: 'A rival cuts its prices', source: 'Headline, Reuters', day: '2026-12-30' };
const question = (more: Partial<ResearchQuestion> = {}): ResearchQuestion => ({
  id: 'q1', symbol: 'AMD', company: 'Advanced Micro Devices', question: 'Will data centre sales keep growing?', savedAt: '2026-12-05T02:00:00Z',
  atSave: { price: 200, priceDay: '2026-12-04', score: 61, scoreDay: '2026-12-04' }, limits: [{ kind: 'price', under: 190 }, { kind: 'own', words: 'A big customer leaves' }],
  evidence: [], seen: [], checkedAt: '2026-12-29T02:00:00Z', checked: ['filings'], ...more,
});
const keep = (...items: ResearchQuestion[]) => window.localStorage.setItem(KEY, JSON.stringify(items));
const NOW = { score: 68, scoreDelta: 0, close: 220, priceDay: '2026-12-30', priceFinal: true, scoreDay: '2026-12-30', companyName: 'Advanced Micro Devices', status: 'watching' } as CurrentSnapshot;
/** What the scan read, as Home and the company's page get it. */
const SCAN = [{ symbol: 'AMD', score: 68, scoredDay: '2026-12-30' }];
const show = (props: Partial<Parameters<typeof SavedViews>[0]> = {}) =>
  render(<SavedViews show="questions" current={{ AMD: NOW, P: NOW }} watchlist={[]} mode="supabase" unavailable={false} {...props} />);

/** The server's answers: the evidence, a year of closes and the split history. */
let evidence: EvidenceRead | null;
let closes: number[] | null;
/** The score at each finished close, as the company's score line reads it. Null is a read that failed. */
let scoreDays: { day: string; score: number }[] | null;
let scoresAsked: string[];
let splits: { date: string; factor: number }[];
const asked: string[] = [];
beforeEach(() => {
  // Only the date stands still: how long ago a question was last checked changes what is said.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T03:00:00Z') });
  installMemoryStorage();
  forgetOwner();
  forgetLooks();
  forgetCloses();
  forgetScoreHistory();
  scoreDays = [{ day: '2026-10-01', score: 72 }, { day: '2026-12-29', score: 71 }, { day: '2026-12-30', score: 68 }];
  scoresAsked = [];
  asked.length = 0;
  evidence = { items: [], read: ['filings', 'headlines'], failed: [] };
  closes = [200, 210, 220];
  splits = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const { symbols = [] } = JSON.parse(String(init?.body ?? '{}')) as { symbols?: string[] };
    if (url.includes('/evidence')) asked.push(...symbols);
    if (url.includes('/signals/history')) {
      scoresAsked.push(...symbols);
      return new Response(JSON.stringify(scoreDays ? { days: scoreDays } : { error: 'Too many lookups' }), { status: scoreDays ? 200 : 429 });
    }
    const of = (value: unknown) => Object.fromEntries(symbols.map((symbol) => [symbol, value]));
    return new Response(JSON.stringify(
      url.includes('/evidence') ? { stored: true, evidence: of(evidence) }
        : url.includes('/closes') ? { closes: of(closes && { dates: ['2026-12-04', '2026-12-29', '2026-12-30'], closes, lastDayFinished: true }) }
          : { actions: of({ splits, dividends: [] }) },
    ));
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetOwner();
});

describe('the questions list', () => {
  it('counts what is new and opens the question', async () => {
    keep(question());
    evidence!.items = [FILING, HEADLINE];
    show();
    expect(await screen.findByText('2 new')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Will data centre sales keep growing/ }).getAttribute('href')).toBe('/saved?question=q1');
  });

  it('says it is not known when the look failed, and never "Nothing new"', async () => {
    keep(question());
    evidence = null;
    show();
    expect(await screen.findByText('Not known if anything is new')).toBeTruthy();
    expect(screen.getByText('New evidence did not load.')).toBeTruthy();
    expect(screen.queryByText('Nothing new')).toBeNull();
    evidence = { items: [], read: ['filings'], failed: [] };
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Nothing new')).toBeTruthy();
  });

  it('does not call a list it cannot read empty', () => {
    window.localStorage.setItem(KEY, '{broken');
    show();
    expect(screen.getByText('Your questions did not load.')).toBeTruthy();
    expect(screen.queryByText('No questions saved yet')).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBe('{broken');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    cleanup();
    show({ question: 'q1' });
    expect(screen.getByText('Your questions did not load.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('speaks only for the days still kept after a long time away', async () => {
    keep(question({ checkedAt: '2026-01-05T02:00:00Z' }));
    show();
    expect(await screen.findByText(/^Nothing new since /)).toBeTruthy();
    expect(screen.queryByText('Nothing new')).toBeNull();
    cleanup();
    show({ question: 'q1' });
    expect(await screen.findByText(/^Headlines from before .* may be missing\.$/)).toBeTruthy();
    expect(screen.queryByText('Nothing new since you saved it')).toBeNull();
  });

  it('shows an example and one button before anything is saved, and asks the server nothing', () => {
    show();
    expect(screen.getByText('No questions saved yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save a question' })).toBeTruthy();
    expect(asked).toEqual([]);
  });
});

describe('a limit crossed while its question was closed', () => {
  const crossedOnce = async () => waitFor(() => expect(readQuestions().items[0]!.limits[0]).toMatchObject({ hit: { day: '2026-12-29', at: 188.4 } }));

  it('is said in the list with no new evidence, and still after the price comes back', async () => {
    keep(question());
    closes = [200, 188.4, 220];
    show();
    expect(await screen.findByText('Went under your limit')).toBeTruthy();
    expect(screen.queryByText('Nothing new')).toBeNull();
    await crossedOnce();
    cleanup();
    forgetCloses();
    closes = [200, 210, 220];
    show();
    expect(await screen.findByText('Went under your limit')).toBeTruthy();
  });

  it('is a row on Home until the question is opened', async () => {
    keep(question());
    closes = [200, 188.4, 220];
    render(<QuestionsOnHome signals={SCAN} />);
    expect(await screen.findByText('AMD went under your limit')).toBeTruthy();
    expect(screen.getByText('Closed at US$188.40 on Tue 29 Dec')).toBeTruthy();
    await crossedOnce();
    expect(screen.getByText('AMD went under your limit')).toBeTruthy();
    cleanup();
    show({ question: 'q1' });
    expect(await screen.findByText('One thing that would weaken it has happened.')).toBeTruthy();
    cleanup();
    const { container } = render(<QuestionsOnHome signals={SCAN} />);
    await waitFor(() => expect(container.textContent).toBe(''));
    // Opening it changes only that: the crossing and its day are kept.
    await crossedOnce();
  });

  it('is said on the company\'s own page', async () => {
    keep(question({ limits: [{ kind: 'score', under: 70 }] }));
    render(<QuestionsOnStock symbol="AMD" score={68} scoreDay="2026-12-30" />);
    expect(await screen.findByText('Went under your limit')).toBeTruthy();
  });

  it('counts a score on Home too', async () => {
    keep(question({ limits: [{ kind: 'score', under: 70 }] }));
    render(<QuestionsOnHome signals={SCAN} />);
    expect(await screen.findByText('Scored 68 at the close of Wed 30 Dec')).toBeTruthy();
  });

  it('is said even when this device will not store it', async () => {
    keep(question());
    closes = [200, 188.4, 220];
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    render(<QuestionsOnHome signals={SCAN} />);
    expect(await screen.findByText('AMD went under your limit')).toBeTruthy();
  });

  it('says the limit was not checked when prices did not load, and checks it on Try again', async () => {
    keep(question());
    closes = null;
    show();
    expect(await screen.findByText('No new evidence · Limit not checked')).toBeTruthy();
    expect(screen.getByText('The limits on one question were not checked.')).toBeTruthy();
    expect(screen.queryByText('Nothing new')).toBeNull();
    closes = [200, 188.4, 220];
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Went under your limit')).toBeTruthy();
    expect(screen.queryByText(/not checked/)).toBeNull();
  });

  describe('by a score that came back before the reader did', () => {
    const DIPPED = [{ day: '2026-12-22', score: 61 }, { day: '2026-12-23', score: 47 }, { day: '2026-12-24', score: 44 }, { day: '2026-12-30', score: 68 }];
    const under50 = () => keep(question({ limits: [{ kind: 'score', under: 50 }] }));

    it('is said in the list and on Home, with the first close that crossed it', async () => {
      under50();
      scoreDays = DIPPED;
      show();
      expect(await screen.findByText('Went under your limit')).toBeTruthy();
      cleanup();
      render(<QuestionsOnHome signals={SCAN} />);
      expect(await screen.findByText('Scored 47 at the close of Wed 23 Dec')).toBeTruthy();
    });

    it('keeps the first close under the limit, not the newest, when the score is still under it', async () => {
      const STILL = [{ day: '2026-12-09', score: 61 }, { day: '2026-12-10', score: 47 }, { day: '2026-12-30', score: 44 }];
      const now = { AMD: { ...NOW, score: 44 } };
      const kept = () => readQuestions().items[0]!.limits[0];
      under50();
      scoreDays = STILL;
      show({ current: now });
      expect(await screen.findByText('Went under your limit')).toBeTruthy();
      await waitFor(() => expect(kept()).toMatchObject({ hit: { day: '2026-12-10', at: 47 } }));
      cleanup();
      forgetScoreHistory();
      under50();
      show({ question: 'q1', current: now });
      expect(await screen.findByText('Happened 10 Dec')).toBeTruthy();
      expect(kept()).toMatchObject({ hit: { day: '2026-12-10', at: 47 } });
    });

    it('keeps no day while the closes behind it are not read, and says the score is under now', async () => {
      under50();
      scoreDays = null;
      show({ question: 'q1', current: { AMD: { ...NOW, score: 44 } } });
      await waitFor(() => expect(scoresAsked).toEqual(['AMD']));
      expect(await screen.findByText('Under it now')).toBeTruthy();
      cleanup();
      show({ current: { AMD: { ...NOW, score: 44 } } });
      expect(await screen.findByText('No new evidence · Limit not checked')).toBeTruthy();
      expect(readQuestions().items[0]!.limits[0]).not.toHaveProperty('hit');
    });

    it('is not called checked when the days between were not read, and is found on Try again', async () => {
      under50();
      scoreDays = null;
      show();
      expect(await screen.findByText('No new evidence · Limit not checked')).toBeTruthy();
      scoreDays = DIPPED;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Went under your limit')).toBeTruthy();
    });

    it('says on the question how far back the scores were read', async () => {
      under50();
      show({ question: 'q1' });
      expect(await screen.findByText('Not happened')).toBeTruthy();
      cleanup();
      forgetScoreHistory();
      scoreDays = [{ day: '2026-12-24', score: 60 }, { day: '2026-12-30', score: 68 }];
      show({ question: 'q1' });
      expect(await screen.findByText('Not in the last three months')).toBeTruthy();
      cleanup();
      forgetScoreHistory();
      scoreDays = null;
      show({ question: 'q1' });
      expect(await screen.findByText('Not at the last close')).toBeTruthy();
    });

    it('asks for no score days where the newest close is the one the limit was set at', async () => {
      keep(question({ limits: [{ kind: 'score', under: 50, since: '2026-12-30' }] }));
      show();
      expect(await screen.findByText('Nothing new')).toBeTruthy();
      expect(scoresAsked).toEqual([]);
    });

    it('asks for every company when there are more than it asks at once', async () => {
      const names = ['AMD', 'NVDA', 'MSFT', 'AAPL', 'KO', 'PEP'];
      keep(...names.map((symbol) => question({ id: symbol, symbol, limits: [{ kind: 'score', under: 50 }] })));
      show({ current: Object.fromEntries(names.map((symbol) => [symbol, NOW])) });
      await waitFor(() => expect(screen.getAllByText('Nothing new')).toHaveLength(6));
      expect([...scoresAsked].sort()).toEqual([...names].sort());
    });
  });

  it('says there is no score to check, and not that nothing is new, for a company with no score', async () => {
    keep(question({ symbol: 'ZZZZ', limits: [{ kind: 'score', under: 50 }] }));
    show();
    expect(await screen.findByText('No new evidence · No score to check')).toBeTruthy();
    expect(screen.queryByText('Nothing new')).toBeNull();
    cleanup();
    render(<QuestionsOnStock symbol="ZZZZ" score={null} />);
    expect(await screen.findByText('Your question · no score to check')).toBeTruthy();
  });

  it('does not call a score checked when the scan was not read', async () => {
    keep(question({ limits: [{ kind: 'score', under: 50 }] }));
    show({ unavailable: true });
    expect(await screen.findByText('No new evidence · Limit not checked')).toBeTruthy();
  });
});

describe('one question', () => {
  it('is sorted by the reader, one press each', async () => {
    keep(question());
    evidence!.items = [FILING, HEADLINE];
    show({ question: 'q1' });
    const sort = await screen.findByRole('radiogroup', { name: 'Sort: A rival cuts its prices' });
    fireEvent.click(within(sort).getByRole('radio', { name: 'Weakens it' }));
    expect(screen.queryByRole('radiogroup', { name: 'Sort: A rival cuts its prices' })).toBeNull();
    expect(screen.getByText('So far, 0 back it and 1 weakens it.')).toBeTruthy();
    expect(screen.getByRole('img', { name: /0 back it, 1 weakens it, 1 not sorted/ })).toBeTruthy();
    expect(readQuestions().items[0]!.evidence.find(({ id }) => id === 'h')?.side).toBe('weakens');
  });

  it('says a sort was not stored and leaves the piece to sort', async () => {
    keep(question());
    evidence!.items = [FILING];
    show({ question: 'q1' });
    const sort = await screen.findByRole('radiogroup', { name: `Sort: ${FILING.title}` });
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    fireEvent.click(within(sort).getByRole('radio', { name: 'Backs it' }));
    expect(screen.getByText('This was not saved, so try again.')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: `Sort: ${FILING.title}` })).toBeTruthy();
  });

  it('says the day a limit was crossed, and still says it after the price comes back', async () => {
    keep(question());
    closes = [200, 188.4, 220];
    show({ question: 'q1' });
    expect(await screen.findByText('One thing that would weaken it has happened.')).toBeTruthy();
    expect(screen.getByText('Happened 29 Dec')).toBeTruthy();
    await waitFor(() => expect(readQuestions().items[0]!.limits[0]).toMatchObject({ hit: { day: '2026-12-29', at: 188.4 } }));
    expect(screen.getByText('You check this one.')).toBeTruthy();
  });

  it('puts the day it was saved beside now', async () => {
    keep(question());
    show({ question: 'q1' });
    expect(await screen.findByText('The price is up 10.0%.')).toBeTruthy();
    expect(screen.getByText('Nothing new since you saved it')).toBeTruthy();
    expect(screen.getByText('Not happened')).toBeTruthy();
  });

  it('moves with a changed ticker', async () => {
    keep(question({ symbol: 'PSTG', company: 'Pure Storage' }));
    show({ question: 'q1' });
    expect(await screen.findByText('PSTG is now P.')).toBeTruthy();
    await waitFor(() => expect(asked).toEqual(['P']));
  });

  it('is archived with the reader\'s own outcome and then changes no more', async () => {
    keep(question({ evidence: [{ ...FILING, side: 'backs' }] }));
    show({ question: 'q1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    const sheet = screen.getByRole('dialog');
    // No outcome is chosen for them.
    expect((within(sheet).getByRole('button', { name: 'Archive' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByRole('radio', { name: 'It did not' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Archive' }));
    expect(await screen.findByRole('button', { name: 'Bring back' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Sort again/ })).toBeNull();
    expect(readQuestions().items[0]!.closed).toMatchObject({ outcome: 'not', now: { price: 220, score: 68 } });
  });
});

describe('Saved, with no names and a question', () => {
  it('says the question is there and opens it, where it used to say nothing was saved', async () => {
    keep(question());
    show({ show: 'names' });
    expect(await screen.findByText('No names saved yet.')).toBeTruthy();
    expect(screen.getByText('You have 1 saved question.')).toBeTruthy();
    expect(screen.queryByText('Nothing saved yet.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See your question' }));
    expect(screen.getByText('Will data centre sales keep growing?')).toBeTruthy();
  });

  it('says nothing is saved only when nothing is, and counts no archived question as open', async () => {
    show({ show: 'names' });
    expect(await screen.findByText('Nothing saved yet.')).toBeTruthy();
    cleanup();
    keep(question({ closed: { at: '2026-12-20T02:00:00Z', outcome: 'stopped', now: {} } }));
    expect(readQuestions()).toMatchObject({ state: 'read', items: [{ id: 'q1' }] });
    show({ show: 'names' });
    expect(await screen.findByText('No names saved yet.')).toBeTruthy();
    expect(screen.queryByText(/You have \d/)).toBeNull();
    cleanup();
    // A list that cannot be read may hold a question, so it is not called empty.
    window.localStorage.setItem(KEY, '{broken');
    show({ show: 'names' });
    expect(await screen.findByText('No names saved yet.')).toBeTruthy();
  });
});

describe('a limit typed on a new question', () => {
  const sheet = (figures: Parameters<typeof SaveQuestionSheet>[0]['figures']) =>
    render(<SaveQuestionSheet open symbol="NVDA" company="NVIDIA" figures={figures} onClose={() => {}} onSaved={() => {}} />);
  const type = (words: string) => fireEvent.change(screen.getByRole('textbox', { name: /What would weaken it/ }), { target: { value: words } });

  it('says before the save when the price or score is already under it', () => {
    sheet({ price: 136.67, priceDay: '2026-12-30', score: 41, scoreDay: '2026-12-30' });
    type('Closes under US$150\nScore under 50');
    expect(screen.getByText('Already under it: US$136.67 on 30 Dec.')).toBeTruthy();
    expect(screen.getByText('Already under it: 41 on 30 Dec.')).toBeTruthy();
    type('Closes under US$136.67\nScore under 41\nA big customer leaves');
    expect(screen.queryByText(/Already under it/)).toBeNull();
  });

  it('gives an example near the company\'s own price, and a score when no price is known', () => {
    sheet({ price: 136.67, priceDay: '2026-12-30' });
    expect(screen.getByPlaceholderText('Closes under US$120')).toBeTruthy();
    cleanup();
    sheet(undefined);
    expect(screen.getByPlaceholderText('Score under 50')).toBeTruthy();
    // With no figure to set it against, nothing is claimed.
    type('Closes under US$150');
    expect(screen.queryByText(/Already under it/)).toBeNull();
  });
});

describe('what the page can and cannot back', () => {
  it('says a price older than the closes it read was only checked for a year', async () => {
    keep(question({ savedAt: '2025-06-02T02:00:00Z', atSave: { price: 200, priceDay: '2025-05-30' } }));
    show({ question: 'q1' });
    expect(await screen.findByText('Not in the last year')).toBeTruthy();
    expect(screen.queryByText('Not happened')).toBeNull();
    // No score was kept with it, which is not the same as having none.
    expect(screen.getByText('Not kept')).toBeTruthy();
  });

  it('stops watching for a company that was bought', () => {
    keep(question({ symbol: 'ANSS', company: 'Ansys', limits: [{ kind: 'price', under: 190 }, { kind: 'score', under: 50 }] }));
    show({ question: 'q1' });
    expect(screen.getAllByText('No longer watched')).toHaveLength(2);
    expect(screen.queryByText('Not happened')).toBeNull();
    expect(asked).toEqual([]);
  });

  it('names a limit in today\'s shares after a split, beside what was typed', async () => {
    splits = [{ date: '2026-12-21', factor: 2 }];
    closes = [200, 100, 110];
    keep(question());
    show({ question: 'q1', current: { AMD: { ...NOW, close: 110 } } });
    expect(await screen.findByText('Closes under US$95')).toBeTruthy();
    expect(screen.getByText('You typed US$190, before a share split.')).toBeTruthy();
    expect(screen.getByText('Not happened')).toBeTruthy();
  });

  it('has no score to check for a company outside the scan', async () => {
    keep(question({ limits: [{ kind: 'score', under: 50 }] }));
    show({ question: 'q1', current: {} });
    expect(await screen.findByText('No score to check')).toBeTruthy();
  });

  it('gives the scores their own day when it is not the price\'s', () => {
    keep(question({ atSave: { price: 200, priceDay: '2026-12-04', score: 61, scoreDay: '2026-12-03' } }));
    show({ question: 'q1' });
    expect(screen.getByText('Prices of Fri 4 Dec and Wed 30 Dec.')).toBeTruthy();
    expect(screen.getByText('Scores of Thu 3 Dec and Wed 30 Dec.')).toBeTruthy();
  });
});

describe('an archived question', () => {
  it('counts a share split before the archive, and gives no change when splits were not read', () => {
    const closed = { at: '2026-12-20T02:00:00Z', outcome: 'held' as const, now: { price: 110, priceDay: '2026-12-18' } };
    keep(question({ closed: { ...closed, factor: 2 } }));
    show({ question: 'q1' });
    // US$200 then is US$100 in the shares of the archive.
    expect(screen.getByText('The price is up 10.0%.')).toBeTruthy();
    cleanup();
    keep(question({ closed }));
    show({ question: 'q1' });
    expect(screen.queryByText(/The price is/)).toBeNull();
    expect(screen.getByText('The change is not shown, because share splits could not be checked.')).toBeTruthy();
  });

  it('still says a limit was under when the question was under it on the day it was saved', async () => {
    closes = [200, 210, 180];
    keep(question({ savedAt: '2026-12-31T01:00:00Z', atSave: { price: 180, priceDay: '2026-12-30', score: 68, scoreDay: '2026-12-30' } }));
    show({ question: 'q1', current: { AMD: { ...NOW, close: 180 } } });
    expect(await screen.findByText('Under it now')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const sheet = screen.getByRole('dialog');
    fireEvent.click(within(sheet).getByRole('radio', { name: 'It did not' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText('Under it then')).toBeTruthy();
    expect(screen.queryByText('Not seen')).toBeNull();
  });

  it.each([
    ['a score under its limit', { kind: 'score' as const, under: 50 }, { score: 44 }, 1, 'Under it then'],
    ['a price at its limit, which is not under it', { kind: 'price' as const, under: 190 }, { price: 190 }, 1, 'Not seen'],
    ['a limit from before a split, above the line in the new shares', { kind: 'price' as const, under: 190 }, { price: 110 }, 2, 'Not seen'],
    ['a limit from before a split, under the line in the new shares', { kind: 'price' as const, under: 190 }, { price: 90 }, 2, 'Under it then'],
    ['a price under its limit when splits were not read', { kind: 'price' as const, under: 190 }, { price: 110 }, undefined, 'Not checked'],
    ['a price above its limit when splits were not read', { kind: 'price' as const, under: 190 }, { price: 220 }, undefined, 'Not checked'],
    ['a limit typed after the save, when shares split at some point', { kind: 'price' as const, under: 100, since: '2026-12-15' }, { price: 90 }, 2, 'Not checked'],
    ['a limit typed after the save, with no split', { kind: 'price' as const, under: 100, since: '2026-12-15' }, { price: 90 }, 1, 'Under it then'],
    ['a crossing with its own day', { kind: 'price' as const, under: 190, hit: { day: '2026-12-10', at: 180 } }, { price: 170 }, 1, 'Happened 10 Dec'],
  ])('says how %s stood', (_case, limit, now, factor, said) => {
    keep(question({ limits: [limit], closed: { at: '2026-12-20T02:00:00Z', outcome: 'not', now, ...(factor ? { factor } : {}) } }));
    show({ question: 'q1' });
    expect(screen.getByText(said)).toBeTruthy();
  });
});

describe('the line under the page that says where things are from', () => {
  const STORED = 'SEC filings, headlines and scores Lyra stored.';
  const SOLO = 'Scores worked out from daily prices.';
  it.each([['solo' as const, SOLO, STORED], ['supabase' as const, STORED, SOLO]])('names only what the copy keeps: %s', async (mode, said, unsaid) => {
    // With no question, with one in the list, and on the question's own page.
    show({ mode });
    expect(screen.getByText(new RegExp(said))).toBeTruthy();
    expect(screen.queryByText(new RegExp(unsaid))).toBeNull();
    for (const props of [{}, { question: 'q1' }]) {
      cleanup();
      keep(question());
      show({ mode, ...props });
      expect(await screen.findByText(new RegExp(said))).toBeTruthy();
      expect(screen.queryByText(new RegExp(unsaid))).toBeNull();
    }
  });
});

describe('a question archived with no price', () => {
  it('says neither figure was kept, and does not blame share splits', () => {
    keep(question({ closed: { at: '2026-12-20T02:00:00Z', outcome: 'stopped', now: {} } }));
    show({ question: 'q1' });
    expect(screen.getAllByText('Not kept')).toHaveLength(2);
    expect(screen.queryByText(/share splits could not be checked/)).toBeNull();
    expect(screen.queryByText(/The price is/)).toBeNull();
  });
});

describe('the ways in', () => {
  it('says on Home what is new, and draws nothing when nothing is', async () => {
    keep(question());
    const { container } = render(<QuestionsOnHome signals={SCAN} />);
    await waitFor(() => expect(asked).toEqual(['AMD']));
    expect(container.textContent).toBe('');
    cleanup();
    forgetLooks();
    evidence!.items = [FILING, HEADLINE];
    render(<QuestionsOnHome signals={SCAN} />);
    expect(await screen.findByText('2 new for your AMD question')).toBeTruthy();
    expect(screen.getByText('A filing and a headline')).toBeTruthy();
  });

  it('draws a question on its own company\'s page and on no other', async () => {
    keep(question());
    const { container } = render(<QuestionsOnStock symbol="MSFT" />);
    expect(container.textContent).toBe('');
    cleanup();
    render(<QuestionsOnStock symbol="AMD" />);
    expect(await screen.findByText('Your question')).toBeTruthy();
  });

  it('keeps an answer\'s question with what it was read from, and the words when it was not stored', async () => {
    render(<SaveAnswerQuestion symbol="AMD" asked="Is AMD growing?" figures={{ price: 220, score: 68 }} sources={[{ name: 'SEC filings' }]} />);
    fireEvent.click(screen.getByRole('button', { name: /Save this question/ }));
    const full = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Not saved.')).toBeTruthy();
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe('Is AMD growing?');
    full.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Question saved')).toBeTruthy();
    expect(readQuestions().items[0]).toMatchObject({ symbol: 'AMD', question: 'Is AMD growing?', atSave: { price: 220, score: 68 }, sources: [{ name: 'SEC filings' }] });
  });
});
