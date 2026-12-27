// @vitest-environment jsdom
/**
 * Ask's states as ask-v3.html draws them: the names under an answer led by price (frame 4), the answer's own shape
 * in grey while Lyra reads (frame 3), and the meter on the day's shared allowance (frame 10).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { MouseEvent, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatWidget } from '@/components/chat/ChatWidget';

vi.mock('@/lib/supabase/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase/client')>()),
  isSupabaseConfigured: () => true,
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
// The reader's clock is Sydney's in every case here, so no case depends on the machine's zone.
vi.mock('@/lib/timezone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/timezone')>()),
  deviceTimezone: () => 'Australia/Sydney',
}));
vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className} onClick={(event: MouseEvent) => event.preventDefault()}>
      {children}
    </a>
  ),
}));

/** The daily closes the rows are given, by ticker. None unless a case sets them. */
let closes: Record<string, { dates: string[]; closes: number[] }> = {};
/** An answer waits on this when a case sets it, so the wait can be seen. */
let hold: Promise<void> | null = null;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  closes = {};
  hold = null;
});

/** Answers each question with the next reply in the list. Returns the body of every request for closes. */
function boot(replies: Array<Record<string, unknown>>) {
  const asked: string[] = [];
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/ai/status') return Response.json({ freeAvailable: true, authenticated: true });
    if (url === '/api/watchlist') return Response.json({ ok: true, data: { id: 'w1' } });
    // The rows' own read of the last 30 days: public closes, by ticker alone.
    if (url === '/api/holdings/closes') {
      asked.push(String(init?.body));
      return Response.json({ closes });
    }
    if (hold) await hold;
    return Response.json(replies.shift() ?? { ok: true, text: 'Noted.' });
  }));
  return asked;
}

async function ask(question: string) {
  render(<ChatWidget open onClose={() => {}} />);
  const box = await screen.findByPlaceholderText('Ask a question');
  fireEvent.change(box, { target: { value: question } });
  fireEvent.keyDown(box, { key: 'Enter' });
}

/** Ten days to 23 Dec, at the closes given. */
const tenDays = (values: number[]) => ({ dates: values.map((_, place) => `2026-12-${14 + place}`), closes: values });
const RISING = [160, 161, 163, 162, 166, 168, 171, 174, 176, 179];
const FALLING = [...RISING].reverse();

/** The name rows of the answer that holds these words, without the line that says what the small lines are. */
async function rowsUnder(words: string) {
  const answer = (await screen.findByText(words)).closest('[data-answer]') as HTMLElement;
  return { answer, rows: [...answer.querySelectorAll('li')].filter((li) => li.querySelector('[data-reasons]')) as HTMLElement[] };
}

describe('the names under an answer', () => {
  it("leads each with its price and the day's move, with its score and the scan's facts as tags under it", async () => {
    closes = { NWRA: tenDays(RISING), SWLA: tenDays(FALLING) };
    const asked = boot([{
      ok: true,
      text: 'Two names stand out:',
      rows: [
        { symbol: 'NWRA', company: 'Northwind · Software', score: 81, scoredDay: '2026-12-23', price: { price: 'US$182.40', move: { text: '+1.8% today', tone: 'up' } }, reasons: [{ short: 'Volume 2x usual', long: 'Volume 2 times its 20-day average' }] },
        { symbol: 'SWLA', company: 'Southwell · Chips', score: 72, scoredDay: '2026-12-23', price: { price: 'US$48.60', move: { text: '-0.9% today', tone: 'down' } } },
      ],
    }]);
    await ask('Which names stand out?');
    const { answer, rows } = await rowsUnder('Two names stand out:');
    expect(rows).toHaveLength(2);
    const [first, second] = rows as [HTMLElement, HTMLElement];
    expect(within(first).getByText('NWRA')).toBeTruthy();
    expect(within(first).getByText('US$182.40')).toBeTruthy();
    expect(within(first).getByText('+1.8% today')).toBeTruthy();
    // The score is a tag under the name, never a chip beside it.
    expect(within(first).getByText('Score 81')).toBeTruthy();
    expect(within(first).queryByText('81')).toBeNull();
    // A fact is short on screen and said in full to a screen reader.
    expect(within(first).getByText('Volume 2x usual')).toBeTruthy();
    expect(within(first).getByText('Volume 2 times its 20-day average')).toBeTruthy();
    expect(within(second).getByText('US$48.60')).toBeTruthy();
    expect(within(second).getByText('-0.9% today')).toBeTruthy();
    expect(within(second).getByText('Score 72')).toBeTruthy();
    // One request for both names, by ticker alone, and then a small line beside each.
    await waitFor(() => expect(first.querySelector('[data-line]')?.getAttribute('data-line')).toBe('up'));
    expect(second.querySelector('[data-line]')?.getAttribute('data-line')).toBe('down');
    expect(asked).toEqual(['{"symbols":["NWRA","SWLA"],"range":"1y"}']);
    // Both on one scale, with its two ends said once: 160 to 179 is up 11.9%, and 179 to 160 is down 10.6%.
    expect(answer.querySelector('[data-lines-caption]')?.textContent).toBe('Lines show 30 days, -20% to +20%');
  });

  it('draws a name that moved ten times as far ten times as tall', async () => {
    closes = { NWRE: tenDays([100, 101, 102, 104, 106, 108, 112, 115, 118, 120]), SWLE: tenDays([100, 100, 100.5, 100.5, 101, 101, 101.5, 101.5, 102, 102]) };
    boot([{
      ok: true,
      text: 'One went much further:',
      rows: [
        { symbol: 'NWRE', company: 'Northwind · Software', score: 81, scoredDay: '2026-12-23', price: { price: 'US$120.00', move: { text: '+1.7% today', tone: 'up' } } },
        { symbol: 'SWLE', company: 'Southwell · Chips', score: 72, scoredDay: '2026-12-23', price: { price: 'US$102.00', move: { text: '0.0% today', tone: 'flat' } } },
      ],
    }]);
    await ask('Which names stand out?');
    const { answer, rows } = await rowsUnder('One went much further:');
    await waitFor(() => expect(answer.querySelectorAll('[data-line]')).toHaveLength(2));
    // How far a line rises over its own start, from its drawn path.
    const rise = (row: HTMLElement) => {
      const ends = row.querySelector('[data-line]')!.getAttribute('d')!.split(' ').map(Number);
      return Number(row.querySelector('[data-start]')!.getAttribute('y1')) - ends.at(-1)!;
    };
    expect(rise(rows[0]!) / rise(rows[1]!)).toBeCloseTo(10, 0);
    expect(answer.querySelector('[data-lines-range]')?.textContent).toBe(', 0% to +20%');
  });

  it('drops the words about the lines where the lines are dropped', async () => {
    closes = { NWRF: tenDays(RISING) };
    boot([{
      ok: true,
      text: 'On a small phone:',
      rows: [{ symbol: 'NWRF', company: 'Northwind · Software', score: 81, scoredDay: '2026-12-23', price: { price: 'US$182.40', move: { text: '+1.8% today', tone: 'up' } } }],
    }]);
    await ask('Which names stand out?');
    const { answer } = await rowsUnder('On a small phone:');
    await waitFor(() => expect(answer.querySelector('[data-line]')).toBeTruthy());
    const under360 = 'max-[359px]:hidden';
    expect(answer.querySelector('[data-line]')!.closest('svg')!.classList.contains(under360)).toBe(true);
    expect(answer.querySelector('[data-lines-caption]')!.classList.contains(under360)).toBe(true);
    // One line has nothing to be compared with, so no scale is named.
    expect(answer.querySelector('[data-lines-caption]')?.textContent).toBe('Lines show 30 days');
  });

  it('draws no line and says nothing about lines when the closes cannot be read', async () => {
    boot([{
      ok: true,
      text: 'One name stands out:',
      rows: [{ symbol: 'NWRB', company: 'Northwind · Software', score: 81, scoredDay: '2026-12-23', price: { price: 'US$182.40', move: { text: '+1.8% today', tone: 'up' } } }],
    }]);
    await ask('Which names stand out?');
    const { answer, rows } = await rowsUnder('One name stands out:');
    await waitFor(() => expect(answer.querySelector('[data-outline]')).toBeNull());
    expect(answer.querySelector('[data-line]')).toBeNull();
    // Its room is kept, so nothing under the rows moves.
    expect(answer.querySelector('[data-lines-caption]')?.textContent).toBe('');
    expect(within(rows[0]!).getByText('US$182.40')).toBeTruthy();
  });

  it("says each score's day in its tag when the rows are from different closes", async () => {
    boot([{
      ok: true,
      text: 'Two names, two days:',
      rows: [
        { symbol: 'NWRC', company: 'Northwind · Software', score: 81, scoredDay: '2026-12-23', price: { price: 'US$182.40', move: { text: '+1.8% today', tone: 'up' } } },
        { symbol: 'SWLC', company: 'Southwell · Chips', score: 72, scoredDay: '2026-12-22', price: { price: 'US$48.60', move: { text: '-0.9% today', tone: 'down' } } },
      ],
    }]);
    await ask('Which names stand out?');
    const { rows } = await rowsUnder('Two names, two days:');
    expect(within(rows[0]!).getByText('Score 81, Wed 23 Dec')).toBeTruthy();
    expect(within(rows[1]!).getByText('Score 72, Tue 22 Dec')).toBeTruthy();
  });

  it('keeps a row that was given no price as it was, and reads no closes for it', async () => {
    const asked = boot([{ ok: true, text: 'The highest today:', rows: [{ symbol: 'NWRD', company: 'Northwind · Software', score: 91 }] }]);
    await ask('Which names are strongest today?');
    const answer = (await screen.findByText('The highest today:')).closest('[data-answer]') as HTMLElement;
    expect(within(answer).getByText('Northwind · Software')).toBeTruthy();
    expect(within(answer).getByText('91')).toBeTruthy();
    expect(answer.querySelector('[data-lines-caption]')).toBeNull();
    expect(answer.querySelector('[data-reasons]')).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe('while Lyra reads', () => {
  it("draws the answer's own shape in grey and says what is being read", async () => {
    let release = () => {};
    hold = new Promise<void>((done) => { release = done; });
    boot([{ ok: true, text: 'Here it is.' }]);
    await ask('What is new on the radar today?');
    const wait = await waitFor(() => {
      const found = document.querySelector('[data-answering]');
      expect(found).toBeTruthy();
      return found as HTMLElement;
    });
    // Said once, in words. The shape is a picture, so a screen reader is not given it.
    expect(wait.getAttribute('role')).toBe('status');
    expect(wait.textContent).toBe("Reading Lyra's last scan");
    const outline = wait.querySelector('[data-answer-outline]') as HTMLElement;
    expect(outline.getAttribute('aria-hidden')).toBe('true');
    expect(outline.querySelectorAll('[data-outline-row]')).toHaveLength(3);
    release();
    expect(await screen.findByText('Here it is.')).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[data-answering]')).toBeNull());
  });
});

describe('when the shared daily allowance is spent', () => {
  it('draws the allowance as a full meter, with when it comes back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T05:00:00Z'));
    boot([{ ok: false, reason: 'budget' }]);
    await ask('Which names are strongest today?');
    expect(await screen.findByText('Free answers are used up for today')).toBeTruthy();
    const card = document.querySelector('[data-allowance]') as HTMLElement;
    expect(within(card).getByRole('img', { name: "Today's shared allowance, all used" })).toBeTruthy();
    expect((card.querySelector('[data-progress-fill]') as HTMLElement).style.width).toBe('100%');
    expect(within(card).getByText("Today's shared allowance")).toBeTruthy();
    expect(within(card).getByText('Back at 11am')).toBeTruthy();
    // What was there stays: the key and the screens that need no AI.
    expect(screen.getByText('Use my own AI key').closest('a')?.getAttribute('href')).toBe('/account/ai');
    expect(screen.getByText("Today's scan").closest('a')?.getAttribute('href')).toBe('/radar');
  });
});
