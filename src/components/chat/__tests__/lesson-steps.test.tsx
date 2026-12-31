// @vitest-environment jsdom
/** The steps under an answer about one name that a lesson explains (learn-nudges-v3.html, frame 4). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatWidget } from '@/components/chat/ChatWidget';

vi.mock('@/lib/supabase/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/supabase/client')>()), isSupabaseConfigured: () => true }));
vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const HREF = '/education/lesson/lyra-itself/rsi-in-plain-words';
const REPLY = {
  ok: true, text: 'CRWD has an RSI of 44.',
  suggestions: ['Compare CRWD and NVDA', 'What moved it?'],
  lessonStep: { label: 'Lesson: RSI in plain words', href: HREF },
  tryStep: { symbol: 'CRWD', label: 'Try CRWD with pretend money' },
  doStep: { type: 'add_watchlist', symbol: 'CRWD', label: 'Add CRWD to my watchlist' },
  goStep: { label: 'Open CRWD', href: '/tickers/CRWD' },
};
let reply: object = REPLY;

beforeEach(() => {
  reply = REPLY;
  Element.prototype.scrollTo = (() => {}) as typeof Element.prototype.scrollTo;
  Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/ai/status') return Response.json({ freeAvailable: true, authenticated: true });
    return Response.json(url === '/api/ai/chat' ? reply : { ok: false, reason: 'No price just now.' });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ask(question: string) {
  render(<ChatWidget open onClose={() => {}} />);
  await screen.findByPlaceholderText('Ask a question');
  const box = screen.getByLabelText('Message to Lyra');
  fireEvent.change(box, { target: { value: question } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await screen.findByText('CRWD has an RSI of 44.');
}
const steps = () => within(screen.getByRole('list', { name: 'Next steps' })).getAllByRole('listitem').map((step) => step.textContent);

it('are the lesson, the pretend trade and the question, in that order', async () => {
  await ask('What does the RSI of CRWD say?');
  expect(steps()).toEqual(['Lesson: RSI in plain words', 'Try CRWD with pretend money', 'Compare CRWD and NVDA']);
  expect(screen.getByRole('link', { name: 'Lesson: RSI in plain words' }).getAttribute('href')).toBe(HREF);
  fireEvent.click(screen.getByRole('button', { name: 'Try CRWD with pretend money' }));
  expect(await screen.findByRole('dialog', { name: 'Try it with pretend money' })).toBeTruthy();
});

it('offer the lesson once: the links to Learn under the answer leave it out', async () => {
  // Volume has a page of its own, so its link is what shows that the links have loaded.
  await ask('What do the RSI and the volume of CRWD say?');
  await waitFor(() => expect(document.querySelector('a[href*="volume"]')).toBeTruthy());
  expect([...document.querySelectorAll('a')].filter((link) => link.getAttribute('href') === HREF || link.getAttribute('href') === '/education/topics/rsi')).toHaveLength(1);
});

it('offer the watchlist where the pretend trade would be refused', async () => {
  reply = { ...REPLY, tryStep: undefined };
  await ask('What does the RSI of CRWD say?');
  expect(steps()).toEqual(['Lesson: RSI in plain words', 'Add CRWD to my watchlist', 'Compare CRWD and NVDA']);
});

it('stay as they were with no lesson, and never open an address outside Learn as one', async () => {
  reply = { ...REPLY, lessonStep: { label: 'Lesson: RSI in plain words', href: 'https://example.test/rsi' }, tryStep: undefined };
  await ask('What does the RSI of CRWD say?');
  expect(steps()).toEqual(['Compare CRWD and NVDA', 'Add CRWD to my watchlist', 'Open CRWD']);
});
