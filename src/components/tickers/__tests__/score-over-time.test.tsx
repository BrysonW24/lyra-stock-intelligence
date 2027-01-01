// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EDGES, NO_CLOSE, READ, TOO_NEW } from '@/app/visual-library/score-over-time/made-up';
import { scoreOverTime } from '@/components/tickers/score-over-time';

const { read } = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/live-signals', () => ({ buildScoreLine: read }));

import { ScoreOverTime, ScoreOverTimeShown } from '@/components/tickers/ScoreOverTime';

afterEach(cleanup);

const show = (over: Partial<Parameters<typeof ScoreOverTimeShown>[0]> = {}) => render(<ScoreOverTimeShown read={READ} symbol="NWR" today={68} edges={EDGES} {...over} />);
const slider = () => screen.getByRole('slider', { name: 'Day to read' });
const cells = (row: HTMLElement) => [...row.children].map((cell) => cell.textContent);
/** Moves to a day, counted back from the last close. */
const pressBack = (days: number) => fireEvent.change(slider(), { target: { value: String(Number(slider().getAttribute('max')) - days) } });

describe('the score over time', () => {
  it('opens on three months, with where it started and both bands on the gridlines', () => {
    show();
    const card = screen.getByTestId('score-over-time');
    for (const words of ['Three months', '68 of 100', 'Up 16, from 52 on 30 Sep', 'Strong setup', 'Worth watching']) expect(within(card).getByText(words)).toBeTruthy();
    expect(within(card).getByRole('img').getAttribute('aria-label')).toBe('NWR score at each close, from 52 on 30 Sep to 68 on 30 Dec, out of 100');
    expect(card.textContent).toContain("Worked out again today from past closes, with today's rules.");
    expect(card.textContent).toContain('Not what Lyra showed on those days.');
    expect(screen.queryByTestId('score-day')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '1M' }));
    expect(within(card).getByText('One month')).toBeTruthy();
  });

  it('says why its last score can differ from the one above it, only when it does', () => {
    show();
    expect(screen.getByTestId('score-over-time').textContent).not.toContain('can differ');
    cleanup();
    show({ today: 71 });
    expect(screen.getByTestId('score-over-time').textContent).toContain('It ends at the close on Wed 30 Dec, so it can differ from the score above.');
  });

  it('opens a pressed day with two trading days either side', () => {
    show();
    // 30, 29, 28, 24, 23, 22, 21, 18, 17, 16, 15, 14 and then 11 December: Christmas Day is no trading day.
    expect(screen.getByTestId('score-said').textContent).toBe('Press a day to read its score.');
    pressBack(12);
    expect(screen.getByTestId('score-said').textContent).toBe('Fri 11 Dec: 77, up 11');
    const day = screen.getByTestId('score-day');
    expect(within(day).getByRole('heading').textContent).toBe('Fri 11 Dec: 77, up 11');
    expect(slider().getAttribute('aria-valuetext')).toBe('Fri 11 Dec: 77, up 11');
    const rows = within(day).getAllByRole('row').slice(1);
    expect(rows.map((row) => cells(row).slice(0, 3))).toEqual([['Wed 9 Dec', '66', expect.any(String)], ['Thu 10 Dec', '66', '0'], ['Fri 11 Dec', '77', '+11'], ['Mon 14 Dec', '74', '-3'], ['Tue 15 Dec', '71', '-3']]);
    expect(rows.map((row) => row.hasAttribute('data-picked'))).toEqual([false, false, true, false, false]);
    expect(within(day).getByRole('columnheader', { name: 'US$' })).toBeTruthy();
    expect(day.textContent).toContain('It cannot tell you what comes next.');
  });

  it('keeps a day with no close in the table, and gives the day after it no change', () => {
    const { rows } = scoreOverTime(READ, 'NWR', EDGES)!;
    const at = rows.findIndex(({ day }) => day === NO_CLOSE);
    expect(rows[at]).toMatchObject({ name: 'Mon 9 Nov', score: null, change: null, close: null });
    expect(rows[at + 1]!.change).toBeNull();
    expect(rows[at + 2]!.change).not.toBeNull();
    // Thanksgiving and Christmas Day are not missing closes.
    expect(rows.filter(({ score }) => score === null)).toHaveLength(1);
  });

  it('calls no close missing on an exchange whose holidays it does not know', () => {
    expect(scoreOverTime(READ, 'NWR.L', EDGES)!.rows.some(({ score }) => score === null)).toBe(false);
  });

  it('names a short history by the day it starts', () => {
    const spans = scoreOverTime({ ...READ, days: READ.days.slice(-8) }, 'NWR', EDGES)!.spans;
    expect(spans.map(({ label }) => label)).toEqual(['Since 18 Dec', 'Since 18 Dec']);
  });

  it('says when there are too few closes, and when the read failed, as different things', () => {
    show({ read: TOO_NEW });
    expect(screen.getByTestId('score-over-time-none').textContent).toContain('Too few closes for a line. The first close at the source is Mon 21 Dec.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    cleanup();
    show({ read: null });
    expect(screen.getByTestId('score-over-time-none').textContent).toContain("Past scores did not load. Today's score is not affected.");
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('draws a card for a name with no score only when it is too new for one', () => {
    show({ read: TOO_NEW, today: null });
    expect(screen.getByTestId('score-over-time-none').textContent).toContain('Too few closes for a line.');
    for (const over of [{ read: null }, { read: READ }]) {
      cleanup();
      expect(show({ ...over, today: null }).container.innerHTML).toBe('');
    }
  });

  it('keeps the page standing when the read throws', async () => {
    read.mockRejectedValueOnce(new Error('no answer'));
    render(await ScoreOverTime({ symbol: 'NWR', today: 68, edges: EDGES }));
    expect(screen.getByTestId('score-over-time-none').textContent).toContain('Past scores did not load.');
  });
});
