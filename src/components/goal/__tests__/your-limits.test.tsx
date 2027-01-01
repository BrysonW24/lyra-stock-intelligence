/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { YourLimits } from '@/components/goal/YourLimits';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import type { PortfolioHolding } from '@/types/scanner';

const refresh = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ refresh: () => refresh() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/request-portfolio-frame', () => ({ requestPortfolioFrame: vi.fn(async () => null) }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: vi.fn() }));

const LAST = Date.parse('2026-12-24');
const DATES = Array.from({ length: 60 }, (_, at) => new Date(LAST - (59 - at) * 86_400_000).toISOString().slice(0, 10));
/** 100, then 94 for its last twenty days: a fall of 6%. */
const line = { dates: DATES, closes: DATES.map((_, at) => (at < 40 ? 100 : 94)), lastDayFinished: true };
const holding = { symbol: 'CBA.AX', quantity: 10, averagePrice: 100, currentPrice: 94, marketValue: 940, currency: 'AUD', purchaseDate: DATES[0] } as unknown as PortfolioHolding;

let sent: Array<{ url: string; method: string; body: unknown }> = [];
let answer: (url: string, method: string) => Response | Promise<Response>;
beforeEach(() => {
  sent = [];
  answer = (_url, method) => Response.json(method === 'GET' ? { ok: true, limitPct: 20 } : { ok: true, limitPct: 30 });
  vi.mocked(requestHoldingCloses).mockResolvedValue({ 'CBA.AX': line });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push({ url, method, body: JSON.parse(String(init?.body)) });
    return answer(url, method);
  });
});
afterEach(() => {
  cleanup();
  refresh.mockReset();
  vi.unstubAllGlobals();
});

const open = (over: Partial<Parameters<typeof YourLimits>[0]> = {}) =>
  render(<YourLimits share={{ pct: 15, own: true }} biggest={{ symbol: 'CBA.AX', pct: 38 }} none="You hold no shares yet." holdings={[holding]} currency="AUD" since={null} {...over} />);
const share = () => screen.getByRole('region', { name: 'Most in one share' });
const fall = () => screen.getByRole('region', { name: 'Deepest fall you would sit through' });
const chosen = (card: HTMLElement) => within(card).queryAllByRole('radio').filter((one) => one.getAttribute('aria-checked') === 'true').map((one) => one.textContent);

describe('Your limits', () => {
  it('shows each limit, where the reader is today, and which choice is saved', async () => {
    open();
    expect(share().textContent).toContain('15%');
    expect(share().textContent).toContain('38%');
    expect(chosen(share())).toEqual(['15%']);
    await waitFor(() => expect(within(fall()).getByRole('img').getAttribute('aria-label')).toMatch(/^Deepest fall since .+: 6%, against your limit of 20%\.$/));
    expect(chosen(fall())).toEqual(['20%']);
  });

  it('counts the deepest fall from the day the goal started', async () => {
    // The fall is over before the goal began: nothing since then is below the high of those days.
    vi.mocked(requestHoldingCloses).mockResolvedValue({ 'CBA.AX': { ...line, closes: DATES.map((_, at) => (at === 10 ? 90 : 100)) } });
    open({ since: DATES[30] });
    await waitFor(() => expect(fall().textContent).toContain('No fall'));
  });

  it('saves the share limit on its own, and lets pages already opened read it again', async () => {
    open();
    fireEvent.click(within(share()).getByRole('radio', { name: '10%' }));
    expect(chosen(share())).toEqual(['10%']);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent).toEqual([{ url: '/api/onboarding', method: 'POST', body: { capital: { maxPositionSizePct: 10 } } }]);
    expect(chosen(share())).toEqual(['10%']);
  });

  it('saves the fall limit in its own place', async () => {
    open();
    await waitFor(() => expect(chosen(fall())).toEqual(['20%']));
    fireEvent.click(within(fall()).getByRole('radio', { name: '30%' }));
    await waitFor(() => expect(sent).toEqual([{ url: '/api/account/fall-limit', method: 'PUT', body: { limitPct: 30 } }]));
    await waitFor(() => expect(chosen(fall())).toEqual(['30%']));
  });

  it('takes no choice of fall before the saved one is read', async () => {
    let read = (_answer: Response) => {};
    answer = (_url, method) => (method === 'GET' ? new Promise<Response>((done) => { read = done; }) : Response.json({ ok: true, limitPct: 30 }));
    open();
    expect(within(fall()).queryAllByRole('radio')).toEqual([]);
    read(Response.json({ ok: true, limitPct: 20 }));
    await waitFor(() => expect(chosen(fall())).toEqual(['20%']));
  });

  it('goes back to what is saved when a press did not save, and says so', async () => {
    answer = (_url, method) => (method === 'GET' ? Response.json({ ok: true, limitPct: 20 }) : Response.json({ ok: false }, { status: 500 }));
    open();
    fireEvent.click(within(share()).getByRole('radio', { name: '20%' }));
    await waitFor(() => expect(share().textContent).toContain('That did not save.'));
    expect(chosen(share())).toEqual(['15%']);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('keeps the last of two quick presses', async () => {
    open();
    fireEvent.click(within(share()).getByRole('radio', { name: '5%' }));
    fireEvent.click(within(share()).getByRole('radio', { name: '20%' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map(({ body }) => body)).toEqual([{ capital: { maxPositionSizePct: 5 } }, { capital: { maxPositionSizePct: 20 } }]);
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    expect(chosen(share())).toEqual(['20%']);
  });

  it("presses nothing for a limit they never chose, and says it is Lyra's", () => {
    open({ share: { pct: 20, own: false } });
    expect(chosen(share())).toEqual([]);
    expect(share().textContent).toContain("Lyra's own, until you choose yours");
  });

  it('never gives a limit it could not read as a figure', async () => {
    answer = () => Response.json({ ok: false }, { status: 500 });
    open({ shareUnread: true });
    expect(share().textContent).toContain('Your limit could not be read just now.');
    await waitFor(() => expect(fall().textContent).toContain('Your limit could not be read just now.'));
    expect(within(share()).queryAllByRole('radio')).toEqual([]);
    expect(within(fall()).queryAllByRole('radio')).toEqual([]);
  });

  it('says past prices were not read and reads them again when asked', async () => {
    vi.mocked(requestHoldingCloses).mockResolvedValueOnce(null);
    open();
    fireEvent.click(await within(fall()).findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(within(fall()).getByRole('img')).toBeTruthy());
  });

  it('asks for a limit with nothing held, and draws no bar', async () => {
    open({ biggest: null, holdings: [] });
    expect(share().textContent).toContain('You hold no shares yet.');
    await waitFor(() => expect(within(fall()).getAllByRole('radio')).toHaveLength(3));
    expect(screen.queryByRole('img')).toBeNull();
  });
});
