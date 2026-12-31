// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { WireRow } from '@/components/wire/WireRow';
import type { FeedItem } from '@/lib/feed';

afterEach(cleanup);
const item = (id: string, time: string, source: string, url: string): FeedItem => ({ id, kind: 'news', tone: 'neutral', text: id, time, source, url });
it('keeps an original bulletin and later correction separately dated and sourced on the Wire', () => {
  render(<ul>
    <WireRow item={item('Cedar original', '2026-12-23T20:40:00Z', 'Cedar Wire', 'https://cedar.example.test/original')} zone="Australia/Sydney" onOpen={() => {}} />
    <WireRow item={item('Cedar correction', '2026-12-24T02:40:00Z', 'Cedar Wire', 'https://cedar.example.test/correction')} zone="Australia/Sydney" onOpen={() => {}} />
  </ul>);
  const original = screen.getByRole('link', { name: /Cedar original/ });
  const correction = screen.getByRole('link', { name: /Cedar correction/ });
  expect(original.getAttribute('href')).toBe('https://cedar.example.test/original');
  expect(correction.getAttribute('href')).toBe('https://cedar.example.test/correction');
  expect(original.textContent).toContain('Cedar Wire');
  expect(correction.textContent).toContain('Cedar Wire');
  expect(original.textContent).not.toBe(correction.textContent);
});
