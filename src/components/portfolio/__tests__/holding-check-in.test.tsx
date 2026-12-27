// @vitest-environment jsdom
/**
 * How confident the reader is in one holding (holding-confidence-v3.html): what it asks, what it keeps, the evidence
 * both ways, the past answers on the price, and every state it can be in. The clock is Wed 23 Dec 2026, 2pm in Sydney.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkInKey, checkInOf, HoldingCheckInPage } from '@/components/portfolio/HoldingCheckIn';
import type { CheckIn } from '@/lib/check-ins';
import type { EvidenceFact, EvidenceRead } from '@/lib/holding-evidence';
import { requestEvidence } from '@/lib/request-evidence';
import { requestHoldingCloses } from '@/lib/request-holding-closes';

vi.mock('@/lib/request-evidence', () => ({ requestEvidence: vi.fn() }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: vi.fn() }));
vi.mock('@/components/practice/PretendTradeSheet', () => ({ PretendTradeSheet: ({ symbol, cameFrom }: { symbol: string; cameFrom?: string }) => <div role="dialog">{`${symbol} ${cameFrom}`}</div> }));

const TODAY = '2026-12-23';
const fact = (side: 'for' | 'against', subject: EvidenceFact['subject'], words: string): EvidenceFact => ({ id: words, side, subject, fact: words, source: 'Quarterly results, 19 Nov · company filing', href: 'https://www.sec.gov/a' });
const EVIDENCE: EvidenceRead = { facts: [fact('for', 'sales', 'Sales up 50%'), fact('against', 'sales', 'Sales growth slowed'), fact('against', 'debt', 'Debt is high')], subjects: ['sales', 'debt', 'cash', 'contracts'], notRead: [], usFilings: true, at: '2026-12-23T03:00:00Z' };
/** Weekdays to Tue 22 Dec, each close a dollar above the last. */
const DATES = Array.from({ length: 90 }, (_, back) => new Date(Date.parse('2026-12-22') - (89 - back) * 86_400_000)).filter((day) => ![0, 6].includes(day.getUTCDay())).map((day) => day.toISOString().slice(0, 10));
const LINE = { dates: DATES, closes: DATES.map((_, place) => 100 + place), lastDayFinished: true };
const past = (day: string, level: CheckIn['level'] = 4, reason = 'demand'): CheckIn => ({ symbol: 'NWR', day, level, reason });

let kept: CheckIn[];
let listReply: () => Response;
let saveReply: ((sent: { symbol: string; level: number; reason: string }) => Response) | null;
const sent: unknown[] = [];
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T03:00:00Z') });
  kept = [];
  sent.length = 0;
  listReply = () => reply({ ok: true, checkIns: kept });
  saveReply = null;
  vi.mocked(requestEvidence).mockResolvedValue(EVIDENCE);
  vi.mocked(requestHoldingCloses).mockResolvedValue({ NWR: LINE });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return listReply();
    const wanted = JSON.parse(String(init.body)) as { symbol: string; level: number; reason: string };
    sent.push(wanted);
    return saveReply ? saveReply(wanted) : reply({ ok: true, checkIn: { ...wanted, day: TODAY } });
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.localStorage.clear();
});

const onBack = vi.fn();
const onOpen = vi.fn();
const show = (over: Partial<ComponentProps<typeof HoldingCheckInPage>> = {}) =>
  render(<HoldingCheckInPage symbol="NWR" company="Northwind" group="Software" account view="ask" holdingKey="lot-nwr" backLabel="Back" onBack={onBack} onOpen={onOpen} {...over} />);
const laptop = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)', addEventListener: () => {}, removeEventListener: () => {} }));
const level = (value: number) => screen.getByRole('radio', { name: String(value) });
const reason = () => screen.getByRole('textbox', { name: 'Why, in a line' }) as HTMLInputElement;
const gradients = () => [...document.querySelectorAll('a, button')].filter((el) => el.className.includes('--lyra-brand-gradient')).map((el) => el.textContent);
const answer = async (value: number, why: string, button = 'Save and see the evidence') => {
  await screen.findByRole('button', { name: button });
  fireEvent.click(level(value));
  fireEvent.change(reason(), { target: { value: why } });
  fireEvent.click(screen.getByRole('button', { name: button }));
};

describe('the question', () => {
  it('needs a number, saves the answer for today and shows the evidence for and against', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Save and see the evidence' }));
    expect(screen.getByRole('alert').textContent).toBe('Pick a number from 1 to 5 first.');
    expect(sent).toEqual([]);
    expect(gradients()).toEqual(['Save and see the evidence']);

    await answer(4, 'demand keeps growing');
    expect(await screen.findByText('Saved for Wed 23 Dec: 4 of 5')).toBeTruthy();
    expect(sent).toEqual([{ symbol: 'NWR', level: 4, reason: 'demand keeps growing' }]);
    const evidence = await screen.findByRole('region', { name: 'Evidence on your reason' });
    expect(within(within(evidence).getByRole('list', { name: 'For NWR' })).getAllByRole('listitem').map((row) => row.querySelector('b')!.textContent)).toEqual(['Sales up 50%']);
    expect(within(within(evidence).getByRole('list', { name: 'Against NWR' })).getAllByRole('listitem').map((row) => row.querySelector('b')!.textContent)).toEqual(['Sales growth slowed']);
    expect(evidence.textContent).toContain('Not checked: news');
    // The lookup is told which company, and never the reason or the number.
    expect(vi.mocked(requestEvidence).mock.calls.every((given) => given.length === 1 && given[0] === 'NWR')).toBe(true);
    expect(document.body.textContent).not.toMatch(/you should (buy|sell)|time to (buy|sell)/i);
  });

  it('says what it looked at, and that it could not look up the rest of the reason', async () => {
    show();
    await answer(4, 'Pentagon contracts, and the CEO keeps buying');
    const evidence = await screen.findByRole('region', { name: 'Evidence on your reason' });
    expect(evidence.textContent).toContain("Looked up: the week's largest government contracts.");
    expect(evidence.textContent).toContain('Could not look up: insider trades.');
    expect(evidence.textContent).toContain('Defence contracts are published about 90 days late.');
    expect(evidence.textContent).not.toContain('Nothing on insider trades');
  });

  it("opens on today's answer once there is one, and lets it be changed or left", async () => {
    kept = [past(TODAY)];
    show();
    expect(await screen.findByText('Saved for Wed 23 Dec: 4 of 5')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Change today's answer" }));
    expect(level(4).getAttribute('aria-checked')).toBe('true');
    expect(reason().value).toBe('demand');
    fireEvent.click(screen.getByRole('button', { name: 'Keep it as it was' }));
    expect(screen.getByText('Saved for Wed 23 Dec: 4 of 5')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Change today's answer" }));
    await answer(2, 'demand');
    expect(await screen.findByText('Saved for Wed 23 Dec: 2 of 5')).toBeTruthy();
    expect(sent).toEqual([{ symbol: 'NWR', level: 2, reason: 'demand' }]);
  });

  it('keeps the answer on the page when it did not save', async () => {
    saveReply = () => reply({ ok: false }, 500);
    show();
    await answer(4, 'demand');
    expect((await screen.findByRole('alert')).textContent).toContain('That did not save');
    expect(level(4).getAttribute('aria-checked')).toBe('true');
    expect(reason().value).toBe('demand');
    expect(screen.queryByText(/Saved for/)).toBeNull();
    saveReply = null;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Saved for Wed 23 Dec: 4 of 5')).toBeTruthy();
  });

  it('never says "saved" while there is nowhere to keep one, and still shows the evidence', async () => {
    listReply = () => reply({ ok: false, unavailable: true });
    saveReply = () => reply({ ok: false, unavailable: true });
    show();
    expect(await screen.findByText('Check-ins cannot be saved yet')).toBeTruthy();
    await answer(4, 'demand', 'See the evidence');
    expect(await screen.findByText('Not saved: 4 of 5')).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Evidence on your reason' })).toBeTruthy();
    expect(screen.queryByText(/Saved for/)).toBeNull();
  });

  it('says the answer is kept when the evidence could not be read, and looks again', async () => {
    kept = [past(TODAY)];
    vi.mocked(requestEvidence).mockResolvedValueOnce(null);
    show();
    expect(await screen.findByText('Saved, but the evidence could not be read')).toBeTruthy();
    expect(screen.queryByRole('region', { name: /Evidence|What Lyra has/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Look it up again' }));
    expect(await screen.findByRole('region', { name: 'Evidence on your reason' })).toBeTruthy();
  });

  it('stays in this browser without an account', async () => {
    show({ account: false });
    await answer(3, 'demand');
    expect(await screen.findByText('Saved for Wed 23 Dec: 3 of 5')).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem('lyra.check-ins')!)).toEqual([past(TODAY, 3)]);
    expect(document.body.textContent).toContain('Your check-ins stay in this browser');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the past check-ins', () => {
  // Five of them: four with 20 trading days behind them, and one too new.
  const FIVE = [past('2026-12-16', 3), past('2026-11-12', 5), past('2026-11-05', 4, ''), past('2026-10-20', 2), past('2026-10-13', 4)];

  it('are one tap away on a phone, under the question', async () => {
    kept = FIVE;
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open your check-ins' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(checkInOf(onOpen.mock.calls[0]![0] as string)).toEqual({ holdingKey: 'lot-nwr', view: 'past' });
    expect(checkInOf(checkInKey('lot-nwr'))).toEqual({ holdingKey: 'lot-nwr', view: 'ask' });
    expect(checkInOf('lot-nwr')).toBeNull();
  });

  it('sit on the price, each with what it did next, and too few to say', async () => {
    kept = FIVE;
    const { container } = show({ view: 'past' });
    const card = await screen.findByRole('region', { name: 'Your check-ins on NWR' });
    await waitFor(() => expect(container.querySelectorAll('[data-pin]')).toHaveLength(5));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Your check-ins');
    expect(card.textContent).toContain('5 so far');
    expect(card.textContent).toContain('Too few to say');
    const rows = () => within(within(card).getByRole('list', { name: 'Each check-in on NWR' })).getAllByRole('listitem');
    expect(rows()).toHaveLength(3);
    expect(rows()[0]!.textContent).toContain('Not yet');
    expect(rows()[1]!.textContent).toMatch(/12 Nov · 5 of 5.*\+\d+\.\d%.*next 20 days/);
    expect(rows()[2]!.textContent).toContain('No reason given');
    fireEvent.click(within(card).getByRole('button', { name: 'Show all 5' }));
    expect(rows()).toHaveLength(5);
    expect(card.textContent).toContain('Past results do not predict the next one.');
    // The question is not on this view, so the pretend trade is its one main button.
    expect(gradients()).toEqual(['Test with pretend money']);
    fireEvent.click(screen.getByRole('button', { name: 'Test with pretend money' }));
    expect(screen.getByRole('dialog').textContent).toBe('NWR own_idea');
  });

  it('are still listed when the price could not be read, and it can be read again', async () => {
    kept = FIVE;
    vi.mocked(requestHoldingCloses).mockResolvedValueOnce(null);
    const { container } = show({ view: 'past' });
    expect(await screen.findByText('The price could not be read')).toBeTruthy();
    expect(container.querySelector('[data-pin]')).toBeNull();
    expect(screen.getByRole('region', { name: 'Your check-ins on NWR' }).textContent).toContain('price not read');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(container.querySelectorAll('[data-pin]')).toHaveLength(5));
  });

  it('that could not be read are never called none, and today can still be answered', async () => {
    kept = FIVE;
    listReply = () => reply({ ok: false }, 500);
    show();
    expect(await screen.findByText('Your past check-ins could not be read')).toBeTruthy();
    expect(screen.queryByText('No check-ins on NWR yet')).toBeNull();
    await answer(4, 'demand');
    expect(await screen.findByText('Saved for Wed 23 Dec: 4 of 5')).toBeTruthy();
    listReply = () => reply({ ok: true, checkIns: kept });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Open your check-ins' })).toBeTruthy();
  });

  it('says there are none before the first', async () => {
    show();
    expect(await screen.findByText('No check-ins on NWR yet')).toBeTruthy();
  });
});

describe('on a laptop', () => {
  it('puts the question beside the past check-ins, with one main button', async () => {
    laptop();
    kept = [past('2026-11-12', 5)];
    show();
    expect(await screen.findByRole('region', { name: 'Your check-ins on NWR' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save and see the evidence' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open your check-ins' })).toBeNull();
    expect(gradients()).toEqual(['Save and see the evidence']);
    await answer(4, 'demand');
    await screen.findByRole('region', { name: 'Evidence on your reason' });
    expect(gradients()).toEqual(['Test with pretend money']);
    // Today's answer joins the list beside it without a reload.
    expect(screen.getByRole('region', { name: 'Your check-ins on NWR' }).textContent).toContain('2 so far');
  });
});
