// @vitest-environment jsdom
/** The Model Lab opens on what it counts a run's companies by, and asks for the companies when Run is pressed. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelLab } from '../ModelLab';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';
import { demoDashboardData } from '@/lib/demo-data';
import type { EmergingWinnerQueue } from '@/lib/emerging-winner/types';
import { buildRun, countQuestion, domainOptions, EW_VERTICALS, getModel, RECOMMENDED_CONFIG, verticalOptions, type LabConfig, type RunData } from '@/lib/models/lab';
import { loadRuns } from '@/lib/models/lab-history';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/models' }));

const WHOLE: EmergingWinnerQueue = { ...DEMO_QUEUE, demo: false, generated_at: '2026-12-25T22:22:46Z', engine_version: 'ew-v1' };
/** The same run as the page is sent it: its companies are still on the server. */
const sentAs = ({ queue, ...run }: EmergingWinnerQueue): EmergingWinnerQueue => ({
  ...run,
  queue: [],
  waiting: { companies: queue.map(({ symbol, archetype, market_cap, risk }) => ({ symbol, archetype, market_cap, blocked: risk.blocked })) },
});
const SENT = sentAs(WHOLE);
const fetched = vi.fn<typeof fetch>();
let answer: (response: Response) => void;

beforeEach(() => {
  window.history.replaceState(null, '', window.location.href);
  window.localStorage.clear();
  fetched.mockReset().mockImplementation((_, options) => new Promise((resolve, reject) => {
    answer = resolve;
    options?.signal?.addEventListener('abort', () => reject(new DOMException('dropped', 'AbortError')));
  }));
  vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = () => render(<ModelLab data={demoDashboardData} ew={SENT} />);
const runButton = () => screen.getByRole('button', { name: /^Run Emerging Winner/ });
const theRun = () => screen.queryByRole('group', { name: 'The run' });
const reply = (body: unknown, status = 200) => act(async () => answer(new Response(JSON.stringify(body), { status })));

describe('before a run', () => {
  const card = () => screen.getByText(/^What this question leaves/).closest('section')!.textContent;
  const openTickers = () => {
    fireEvent.click(screen.getByRole('button', { name: /^Change the question/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Universe,/ }));
  };
  const ask = (ticker: string) => fireEvent.change(screen.getByLabelText('Ticker symbol (optional)'), { target: { value: ticker } });

  it('the first card counts a stored run while its companies are on the server, as it does with them here', () => {
    const cards = [WHOLE, SENT].map((ew) => {
      render(<ModelLab data={demoDashboardData} ew={ew} />);
      const opened = card();
      openTickers();
      ask(WHOLE.queue[0].symbol);
      const one = card();
      ask('ZZZZ');
      const none = card();
      cleanup();
      return { opened, one, none };
    });
    expect(cards[1]).toEqual(cards[0]);
    expect(cards[1].opened).toContain(`Companies considered${WHOLE.queue.length}`);
    expect(cards[1].opened).toContain('Run on 26 Dec');
    expect(cards[1].one).toContain('Companies considered1');
    expect(cards[1].none).toContain('No company fits this question.');
    expect(fetched).not.toHaveBeenCalled();
  });

  it('counts every question as the run itself does', () => {
    const queue = WHOLE.queue.flatMap((company, i) =>
      [50e6, 900e6, 5e9, 50e9, null].map((market_cap, j) => ({ ...company, symbol: `T${i}${j}`, market_cap, risk: { ...company.risk, blocked: (i + j) % 3 === 0 } })),
    );
    const over = (ew: EmergingWinnerQueue) => ({ signals: [], tickers: [], ew, watchlist: [{ symbol: 'T00' }, { symbol: 'T11' }], portfolio: [{ symbol: 'T22' }], generatedFrom: 'supabase' }) as unknown as RunData;
    const here = over({ ...WHOLE, queue });
    const waiting = over(sentAs({ ...WHOLE, queue }));
    const questions: Partial<LabConfig>[] = [
      {},
      { universeKey: 'tracked' },
      { universeKey: 'watchlist' },
      { universeKey: 'portfolio' },
      { universeKey: 'tracked', capBand: 'mid' },
      { universeKey: 'tracked', ticker: 't01, T12' },
      { universeKey: 'tracked', verticals: [EW_VERTICALS.find((v) => queue[0].archetype.toLowerCase().includes(v.match))!.label] },
      { market: 'au' },
      { modelKey: 'risk-gate' },
    ];
    for (const question of questions) {
      const config = { ...RECOMMENDED_CONFIG, ...question };
      const { reviewed, passed, surfaced, illustrative, source } = buildRun(config, here).summary;
      expect(countQuestion(config, waiting), JSON.stringify(question)).toMatchObject({ reviewed, passed, surfaced, illustrative, source });
    }
    const model = getModel('emerging');
    expect(verticalOptions(model, waiting)).toEqual(verticalOptions(model, here));
    expect(domainOptions(waiting)).toEqual(domainOptions(here));
  });

  it('says a run cannot be counted when a company in it has no risk gate answer, never that it passed', () => {
    const [first, ...rest] = SENT.waiting!.companies;
    render(<ModelLab data={demoDashboardData} ew={{ ...SENT, waiting: { companies: [{ ...first, blocked: null }, ...rest] } }} />);
    expect(card()).toContain('This could not be counted.');
  });

  it('drops a run on its way when the question changes, and runs the new question when asked', async () => {
    open();
    fireEvent.click(runButton());
    const late = answer;
    openTickers();
    ask(WHOLE.queue[0].symbol);
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    expect(fetched.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => late(new Response(JSON.stringify({ ok: true, ...WHOLE }))));
    expect(theRun()).toBeNull();
    expect(loadRuns()).toEqual([]);
    fireEvent.click(runButton());
    await reply({ ok: true, ...WHOLE });
    await waitFor(() => expect(theRun()).not.toBeNull());
    expect(theRun()!.textContent).toMatch(/Companies considered1(?!\d)/);
  });
});

describe('starting a run', () => {
  it('asks for nothing until Run is pressed, then runs over every company of the run', async () => {
    open();
    expect(screen.getByText(/It has scored real/)).toBeTruthy();
    expect(fetched).not.toHaveBeenCalled();
    fireEvent.click(runButton());
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched.mock.calls[0][0]).toBe('/api/emerging-winners');
    // Pressed again while it is on its way, it does not ask twice.
    const waiting = screen.getByRole('button', { name: 'Getting the latest run' }) as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);
    expect(theRun()).toBeNull();
    await reply({ ok: true, ...WHOLE });
    await waitFor(() => expect(theRun()).not.toBeNull());
    expect(theRun()!.textContent).toContain(String(WHOLE.queue.length));
  });

  it('says so when the run could not be loaded, runs nothing, and can be asked again', async () => {
    open();
    fireEvent.click(runButton());
    await reply({ ok: false, queue: [], unavailable: true }, 503);
    expect(screen.getByText(/The latest run could/)).toBeTruthy();
    expect(theRun()).toBeNull();
    fireEvent.click(runButton());
    await reply({ ok: true, ...WHOLE });
    await waitFor(() => expect(theRun()).not.toBeNull());
  });

  it('never opens a run over a page the reader has gone to since', async () => {
    const { unmount } = open();
    const entries = window.history.length;
    fireEvent.click(runButton());
    unmount();
    expect(fetched.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => undefined);
    expect(window.history.length).toBe(entries);
  });

  it('opens on Previous runs when that was pressed while the run was on its way', async () => {
    open();
    fireEvent.click(runButton());
    fireEvent.click(screen.getByRole('button', { name: 'Previous runs' }));
    expect(fetched.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => undefined);
    expect(screen.getByRole('heading', { level: 1, name: 'Previous runs' })).toBeTruthy();
    expect(theRun()).toBeNull();
  });
});
