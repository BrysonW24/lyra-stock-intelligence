// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { exampleMessages } from '@/lib/circle/example';
import { NOTE_CHARS } from '@/lib/circle/morning-note';
import { visibleText } from '@/lib/notifications/telegram-templates';
import { SCORE_FROM_HOURLY } from '@/lib/score-words';

vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({}) }));
const { default: Page } = await import('../page');

afterEach(cleanup);

const text = (id: string) => exampleMessages().find((one) => one.id === id)!.messages.map((html) => visibleText(html));
const times = (words: string, said: string) => words.split(said).length - 1;

describe('the Telegram messages in the visual library', () => {
  it('draws each message in a bubble of its own, word for word as it is sent', async () => {
    render(await Page());
    for (const { name, messages } of exampleMessages()) {
      const bubbles = within(screen.getByRole('region', { name })).getAllByRole('listitem');
      expect(bubbles.map((bubble) => bubble.textContent)).toEqual(messages.map((html) => visibleText(html)));
    }
  });

  it('has a sample for every part of the three reads, so a part that changes shows in the picture', () => {
    const morning = text('morning').join('\n\n');
    for (const part of ['Tech pulse', 'Themes over five sessions', 'United States', 'Small companies on the move', 'Large companies on the move', 'Europe', 'Asia', 'Australia', 'Macro', 'Worth knowing', 'Your names', 'Names you watch', 'Setups turning up', 'Needs you', 'Coming up', 'IPOs', 'Government contracts', 'In the news']) expect(morning, part).toContain(part);
    const midday = text('midday').join('\n\n');
    for (const part of ['Asia now', 'Australia now', 'US futures now', 'Macro now', 'Your names', 'Names you watch', 'Near their lows', 'Since this morning', 'Coming up']) expect(midday, part).toContain(part);
    const evening = text('evening').join('\n\n');
    for (const part of ['Asia', 'Australia', 'Europe', 'US tonight', 'US futures now', 'Macro now', 'Your names', 'Names you watch', 'Worth knowing', 'Since midday', 'Coming up']) expect(evening, part).toContain(part);
  });

  it('says once, in every message that prints a score, which prices it is from', () => {
    const all = exampleMessages().flatMap(({ messages }) => messages.map((html) => visibleText(html)));
    const scored = all.filter((words) => /score \d/i.test(words));
    // The morning read and the alert: the midday and evening reads print no score.
    expect(scored.length).toBeGreaterThanOrEqual(2);
    for (const words of scored) expect(times(words, SCORE_FROM_HOURLY), words.slice(0, 40)).toBe(1);
  });

  it('is never longer than Telegram takes, and has no hole where a figure should be', () => {
    for (const words of exampleMessages().flatMap(({ messages }) => messages.map((html) => visibleText(html)))) {
      expect(words.length).toBeLessThanOrEqual(NOTE_CHARS);
      expect(words).not.toMatch(/undefined|null|NaN|Infinity/);
    }
  });
});
