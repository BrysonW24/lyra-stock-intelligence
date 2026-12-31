// @vitest-environment jsdom
/** A reader is told once, on Home, that a company they hold or watch has left the market. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GoneNotice } from '@/components/simple/GoneNotice';
import { goneToTell } from '@/lib/gone-told';
import { marksIn, NEXT_AWAY_COOKIE } from '@/lib/next-away';

const own = { portfolio: [{ symbol: 'QRVO' }, { symbol: 'QRVO' }, { symbol: 'NVDA' }], watchlist: [{ symbol: 'QRVO' }, { symbol: 'PSTG' }] };
const names = (reader = 'one') => goneToTell(own, reader, kept()).map(({ listing, held }) => [listing.symbol, held]);
const kept = () => marksIn(document.cookie.split('; ').find((part) => part.startsWith(`${NEXT_AWAY_COOKIE}=`))?.split('=')[1]);

afterEach(() => {
  cleanup();
  document.cookie = `${NEXT_AWAY_COOKIE}=; path=/; max-age=0`;
});

describe('a company that left the market', () => {
  it('is told about once, and one still trading never is', () => {
    expect(names()).toEqual([['QRVO', true], ['PSTG', false]]);
  });

  it('says what happened, with its source, and goes when the reader has read it', () => {
    const { container } = render(<GoneNotice gone={goneToTell(own, 'one', [])} reader="one" />);
    expect(container.textContent).toContain('QRVO: Bought by Skyworks, 5 Oct 2026.');
    expect(container.textContent).toContain('Your holding is kept as you saved it.');
    expect(container.textContent).toContain('It stays on your watchlist until you remove it.');
    expect(screen.getAllByRole('link')[0].getAttribute('href')).toMatch(/^https:/);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(container.textContent).toBe('');
    // The next time Home is drawn, the server leaves it out.
    expect(names()).toEqual([]);
    // Another account on this browser is still told, and the cookie names no company.
    expect(names('two')).toHaveLength(2);
    expect(document.cookie).not.toContain('QRVO');
  });

  it('draws nothing when there is nothing to tell', () => {
    expect(render(<GoneNotice gone={[]} reader="one" />).container.innerHTML).toBe('');
  });
});
