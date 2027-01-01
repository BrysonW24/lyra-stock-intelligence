// @vitest-environment jsdom
/** Ask as the tutor (learn-ai-v3.html): what it draws, what it asks the server for, and that no AI is asked. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatWidget } from '@/components/chat/ChatWidget';
import type { TutorBook } from '@/lib/ai/tutor-question';
import { markLessonDone } from '@/lib/learn-progress';
import { LESSON_COUNT } from '@/lib/lessons';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const nav = vi.hoisted(() => ({ path: '/education' }));
vi.mock('@/lib/supabase/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/supabase/client')>()), isSupabaseConfigured: () => true }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.path }));
vi.mock('@/lib/timezone', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/timezone')>()), deviceTimezone: () => 'Australia/Sydney' }));
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) => (
    <a href={href} {...rest} onClick={(event: MouseEvent) => event.preventDefault()}>
      {children}
    </a>
  ),
}));

const book: TutorBook = {
  parts: [{ symbol: 'QZXW', share: 41.2, value: 35_424.4 }, { symbol: 'JVKQ', share: 30, value: 25_800 }, { symbol: 'WQPZ', share: 28.8, value: 24_775 }],
  held: 3, currency: 'AUD', notes: ['Prices at the last close, Wed 23 Dec, Yahoo Finance.'], past: '41', rsi: 2, newSignal: true, readAt: '2026-12-24T10:41:00.000Z',
};
const trial = { symbol: 'JVKQ', company: 'Javlok Quarries', shares: 10, price: 'US$388.00', total: 'US$3,880', from: 'Yahoo Finance, Wed 23 Dec' };

let authenticated = true;
let tutor: (body: { ask: string; name?: string }) => unknown;
let sent: { url: string; body: unknown }[] = [];

beforeEach(() => {
  installMemoryStorage();
  nav.path = '/education';
  authenticated = true;
  tutor = ({ ask }) => (ask === 'book' ? { ok: true, book } : { ok: true, trial, why: [] });
  sent = [];
  Element.prototype.scrollTo = (() => {}) as typeof Element.prototype.scrollTo;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/ai/status') return Response.json({ freeAvailable: true, authenticated });
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (init?.method === 'POST') sent.push({ url, body });
    return Response.json(url === '/api/ai/tutor' ? tutor(body) : { ok: true, text: 'An answer from Ask.' });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open() {
  render(<ChatWidget open onClose={() => {}} />);
  await screen.findByPlaceholderText('Ask a question');
}
const ask = (question: string) => {
  const box = screen.getByLabelText('Message to Lyra');
  fireEvent.change(box, { target: { value: question } });
  fireEvent.keyDown(box, { key: 'Enter' });
};
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const steps = () => within(screen.getByRole('list', { name: 'Next steps' })).getAllByRole('listitem').map((step) => step.textContent);
const card = (kind: string) => waitFor(() => {
  const cards = document.querySelectorAll<HTMLElement>(`[data-tutor="${kind}"]`);
  expect(cards.length).toBeGreaterThan(0);
  return cards[cards.length - 1]!;
});

describe('opened from Learn', () => {
  it('offers the four things the tutor does', async () => {
    await open();
    for (const name of ['Explain a lesson with my holdings', 'Quiz me on what I have learned', 'What should I learn next?', 'Trial an idea with pretend money']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByText('Learn with what you hold')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'What moved the market today?' })).toBeNull();
  });

  it('offers no lesson on holdings to someone who is not signed in', async () => {
    authenticated = false;
    await open();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Explain a lesson with my holdings' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Quiz me on what I have learned' })).toBeTruthy();
    expect(screen.queryByText('Learn with what you hold')).toBeNull();
  });

  it('is as it was from every other page', async () => {
    nav.path = '/';
    await open();
    expect(screen.queryByRole('button', { name: 'What should I learn next?' })).toBeNull();
  });
});

describe('a lesson on the biggest holding', () => {
  it('draws the holding and the fall from one figure, with its sources and what to do next', async () => {
    await open();
    tap('Explain a lesson with my holdings');
    const drawn = await card('explain');
    expect(within(drawn).getByText('A$35,424')).toBeTruthy();
    expect(within(drawn).getByText('-A$1,771')).toBeTruthy();
    expect(within(drawn).getByText('QZXW, your biggest holding')).toBeTruthy();
    const fills = [...drawn.querySelectorAll<HTMLElement>('[data-range-fill]')];
    expect(fills.map((fill) => fill.style.width)).toEqual(['100%', '5%']);
    expect([...drawn.querySelectorAll<HTMLElement>('[data-part]')].map((part) => part.getAttribute('data-part'))).toEqual(['QZXW', 'JVKQ', 'WQPZ']);
    expect(within(drawn).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Your portfolio, 9:41pm', '/portfolio'],
      ['Lesson: Risk comes first', '/education/lesson/lyra-itself/risk-comes-first'],
    ]);
    expect(within(drawn).getByText('Prices at the last close, Wed 23 Dec, Yahoo Finance.')).toBeTruthy();
    expect(steps()).toEqual(['Quiz me on this', 'Try a size with pretend money']);
    expect(document.body.textContent).toContain('A sum from your holdings, not a forecast');
    expect(sent).toEqual([{ url: '/api/ai/tutor', body: { ask: 'book' } }]);
  });

  it('leads to a pretend trade in that holding', async () => {
    await open();
    tap('Explain a lesson with my holdings');
    await card('explain');
    tap('Try a size with pretend money');
    await card('trial');
    expect(sent.at(-1)).toEqual({ url: '/api/ai/tutor', body: { ask: 'trial', name: 'QZXW' } });
  });

  it('leaves another lesson to Ask', async () => {
    await open();
    ask('Explain RSI with my holdings');
    await screen.findByText('An answer from Ask.');
    expect(sent.map(({ url }) => url)).toEqual(['/api/ai/chat']);
  });

  it('says it could not answer, and keeps the question, when the holdings were not read', async () => {
    tutor = () => ({ ok: false, reason: 'unavailable' });
    await open();
    tap('Explain a lesson with my holdings');
    expect(await screen.findByText('Lyra could not answer just now.')).toBeTruthy();
    expect(screen.getByText('Your question is kept.')).toBeTruthy();
    tutor = () => ({ ok: true, book });
    tap('Try again');
    await card('explain');
  });
});

describe('a quiz', () => {
  it('asks one question at a time, marks it at once, and sends nothing', async () => {
    markLessonDone('lyra-itself', 1);
    markLessonDone('lyra-itself', 2);
    await open();
    ask('Quiz me on risk comes first');
    const first = await card('quiz');
    expect(screen.getByText('Based on lessons on this device')).toBeTruthy();
    expect(within(first).getByText('Quiz: Risk comes first')).toBeTruthy();
    expect(within(first).getByText('1 of 3')).toBeTruthy();
    expect(within(first).queryByText('5% of $2,000 is $100.')).toBeNull();
    fireEvent.click(within(first).getByRole('radio', { name: '$2,000' }));
    expect(within(await card('quiz')).getByText('5% of $2,000 is $100.')).toBeTruthy();
    expect(steps()).toEqual(['Next question', 'Open the lesson']);

    tap('Next question');
    await waitFor(() => expect(document.querySelectorAll('[data-tutor="quiz"]')).toHaveLength(2));
    expect(within(await card('quiz')).getByText('2 of 3')).toBeTruthy();
    // The one before keeps its answer.
    expect(screen.getByRole<HTMLInputElement>('radio', { name: '$2,000' }).checked).toBe(true);
    expect(sent).toEqual([]);
  });

  it('sends someone who has finished none to the first lesson', async () => {
    await open();
    tap('Quiz me on what I have learned');
    expect(await screen.findByText(/You have not finished a lesson on this device yet\./)).toBeTruthy();
    expect(screen.getByText('Based on lessons on this device')).toBeTruthy();
    expect(screen.queryByText(/Lyra's last scan/)).toBeNull();
    expect(screen.getByRole('link', { name: /Start What a share is/ }).getAttribute('href')).toBe('/education/lesson/lyra-itself/what-a-share-is');
  });
});

describe('what to learn next', () => {
  it('credits lessons alone for a guest, without asking for the book or the scan', async () => {
    authenticated = false;
    nav.path = '/ask';
    await open();
    ask('What should I learn next?');
    await card('next');
    expect(screen.getByText('Based on lessons on this device')).toBeTruthy();
    expect(screen.queryByText(/Lyra's last scan/)).toBeNull();
    expect(sent).toEqual([]);
  });

  it('numbers three lessons with a reason each, and counts what is done', async () => {
    markLessonDone('lyra-itself', 1);
    await open();
    tap('What should I learn next?');
    const drawn = await card('next');
    expect(screen.getByText('Three lessons fit what you hold and watch.')).toBeTruthy();
    expect(screen.getByText('Based on lessons on this device and your book')).toBeTruthy();
    const rows = [...drawn.closest('[data-answer]')!.querySelectorAll('li a')].map((row) => row.getAttribute('href'));
    expect(rows).toEqual(['/education/lesson/lyra-itself/risk-comes-first', '/education/lesson/lyra-itself/rsi-in-plain-words', '/education/lesson/how-markets-fit-together/the-track-record']);
    expect(screen.getByText('One share is 41% of your portfolio')).toBeTruthy();
    expect(within(drawn).getByText(`1 of ${LESSON_COUNT} done`)).toBeTruthy();
    expect(steps()).toEqual(['Start Risk comes first']);
    // Which lessons are done never leaves the device.
    expect(sent).toEqual([{ url: '/api/ai/tutor', body: { ask: 'book' } }]);
  });

  it('still gives three when the holdings could not be read, and says so', async () => {
    tutor = () => ({ ok: false, reason: 'unavailable' });
    await open();
    tap('What should I learn next?');
    expect(await screen.findByText('Three lessons to take next.')).toBeTruthy();
    expect(screen.getByText('Based on lessons on this device')).toBeTruthy();
    expect(screen.getByText('Lyra could not read your portfolio just now, so these are in order.')).toBeTruthy();
  });
});

describe('a pretend trade', () => {
  it('is filled in on the practice account and on a what-if test, and is not placed', async () => {
    await open();
    ask('Trial JVKQ with pretend money');
    const drawn = await card('trial');
    expect(within(drawn).getByText('10 shares at about US$388.00: US$3,880 of pretend money')).toBeTruthy();
    expect(within(drawn).getAllByRole('link').map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['Open in the practice account', '/paper-bot?symbol=JVKQ&quantity=10&from=ask'],
      ['Open a what-if test', '/simulation?symbol=JVKQ&from=ask'],
    ]);
    expect(drawn.textContent).toContain('Nothing is bought and no order is placed.');
    // One gradient on the screen: the card's button has it, so Send gives it up until the next question.
    expect(screen.getByRole('button', { name: 'Send' }).className).not.toContain('gradient');
    expect(within(drawn).getAllByRole('link').map((link) => /gradient/.test(link.className))).toEqual([true, false]);
    expect(sent).toEqual([{ url: '/api/ai/tutor', body: { ask: 'trial', name: 'JVKQ' } }]);
  });

  it('says why there is none', async () => {
    tutor = () => ({ ok: true, trial: null, why: ['No new idea at the weekend.', 'Lyra looks again on Monday.'] });
    await open();
    tap('Trial an idea with pretend money');
    expect(await screen.findByText(/No new idea at the weekend\./)).toBeTruthy();
    expect(document.querySelector('[data-tutor="trial"]')).toBeNull();
  });
});
