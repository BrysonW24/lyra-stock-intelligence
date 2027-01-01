// @vitest-environment jsdom
/** A pretend sale at an old price says the day that price is from, before the sale and after it (sell-old-price). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('@/lib/account', () => ({ loadAi: () => ({ provider: 'fixture' }) }));
vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: () => [] }));
vi.mock('@/components/Insight', () => ({ Insight: () => null }));
vi.mock('@/components/paper-bot/PaperAccountCharts', () => ({ PaperAccountCharts: () => null }));

import { soldAtOldPriceWords } from '@/lib/mark-price';
import { PaperAccountPanel } from '../PaperAccountPanel';
import { PaperBotView } from '../PaperBotView';
import type { Account, AccountPosition } from '../paper-bot-types';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Made-up: 7 shares bought at US$78.20, last priced at US$84.10.
const nwr: AccountPosition = { symbol: 'NWR', quantity: 7, avgEntryPrice: 78.2, currentPrice: 84.1, marketValue: 588.7, unrealisedPnl: 40.3, unrealisedPnlPct: 7.5, currency: 'USD' };
const account: Account = {
  positions: [nwr], totalInvested: 547.4, marketValue: 588.7, unrealisedPnl: 40.3, unrealisedPnlPct: 7.5, openPositions: 1, fillCount: 1,
  startingEquity: 10000, equity: 10040.3, equityCurve: [10000, 10040.3], realisedPnl: 0, closedTrades: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0,
  dataSource: 'persisted', currency: 'USD',
};
const withPosition = (position: AccountPosition): Account => ({ ...account, positions: [position] });
const old: AccountPosition = { ...nwr, oldPriceDay: '2026-10-26' };

/** The one open position, opened from its tile (or from its row, with no price) as a reader opens it. It stays open until it is closed. */
const row = () => {
  if (!screen.queryByRole('dialog')) fireEvent.click(screen.getByRole('button', { name: /^NWR/ }));
  return within(screen.getByRole('dialog'));
};

describe('closing a practice position whose price is old', () => {
  it('says the day the price is from, what it was, and that it may have moved', () => {
    render(<PaperAccountPanel account={withPosition(old)} closing={null} onClosePosition={() => {}} />);
    expect(row().getByText(/^Last price US\$84\.10/)).toBeTruthy();
    expect(row().queryByRole('status')).toBeNull();

    fireEvent.click(row().getByRole('button', { name: 'Close practice trade in NWR' }));
    const words = row().getByRole('status').textContent ?? '';
    expect(words).toContain('The latest price Lyra has is from 26 Oct.');
    expect(words).toContain('It was US$84.10.');
    expect(words).toContain('The price now may be very different.');
    // The notice says the price and its day, in place of the last price and the question.
    expect(row().queryByText(/^Last price/)).toBeNull();
    expect(row().queryByText(/Close the entire/)).toBeNull();
  });

  it('names the day on the button that sells, and sells on one press', () => {
    const onClose = vi.fn();
    render(<PaperAccountPanel account={withPosition(old)} closing={null} onClosePosition={onClose} />);
    fireEvent.click(row().getByRole('button', { name: 'Close practice trade in NWR' }));
    expect(row().queryByRole('button', { name: 'Confirm practice close' })).toBeNull();
    fireEvent.click(row().getByRole('button', { name: 'Close 7 shares at the 26 Oct price' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith('NWR');
    // The question is put away once it is answered.
    expect(row().queryByRole('status')).toBeNull();
    expect(row().getByText(/^Last price US\$84\.10/)).toBeTruthy();
  });

  it('sells nothing on Cancel, and shows the last price again', () => {
    const onClose = vi.fn();
    render(<PaperAccountPanel account={withPosition(old)} closing={null} onClosePosition={onClose} />);
    fireEvent.click(row().getByRole('button', { name: 'Close practice trade in NWR' }));
    fireEvent.click(row().getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(row().queryByRole('status')).toBeNull();
    expect(row().getByText(/^Last price US\$84\.10/)).toBeTruthy();
  });

  it('leaves a sale at a price from the last session as it was', () => {
    const onClose = vi.fn();
    render(<PaperAccountPanel account={withPosition(nwr)} closing={null} onClosePosition={onClose} />);
    fireEvent.click(row().getByRole('button', { name: 'Close practice trade in NWR' }));
    expect(row().getByText('Close the entire NWR practice position?')).toBeTruthy();
    expect(row().getByText(/^Last price US\$84\.10/)).toBeTruthy();
    expect(row().queryByRole('status')).toBeNull();
    fireEvent.click(row().getByRole('button', { name: 'Confirm practice close' }));
    expect(onClose).toHaveBeenCalledWith('NWR');
  });
});

describe('a practice position with no price at all', () => {
  it('says it cannot be sold yet, and offers no button that would fail', () => {
    render(<PaperAccountPanel account={withPosition({ ...nwr, priceMissing: true })} closing={null} onClosePosition={() => {}} />);
    const words = row().getByRole('status').textContent ?? '';
    expect(words).toContain('Lyra has no price for this share right now.');
    expect(words).toContain("It can't be sold yet.");
    expect(words).toContain('Your holding is unchanged.');
    expect(row().queryByRole('button', { name: 'Close practice trade in NWR' })).toBeNull();
    expect(row().queryByText(/^Last price/)).toBeNull();
  });

  it('says what happened to a company that was bought, and never that a price is still coming', () => {
    render(<PaperAccountPanel account={withPosition({ ...nwr, symbol: 'QRVO', priceMissing: true })} closing={null} onClosePosition={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /^QRVO/ }));
    const opened = within(screen.getByRole('dialog'));
    const words = opened.getByRole('status').textContent ?? '';
    expect(words).toContain('Bought by Skyworks, 5 Oct 2026.');
    expect(words).toContain('Practice has no price to close it at, so it stays as it is.');
    expect(opened.queryByText(/yet/)).toBeNull();
    expect(opened.queryByRole('button', { name: 'Close practice trade in QRVO' })).toBeNull();
  });

  it('gives no day for a price it does not have', () => {
    render(<PaperAccountPanel account={withPosition({ ...old, priceMissing: true })} closing={null} onClosePosition={() => {}} />);
    expect(row().getByRole('status').textContent).not.toContain('26 Oct');
  });

  it('still lets a share be sold when it has a price and only its splits could not be read', () => {
    render(<PaperAccountPanel account={withPosition({ ...nwr, priceMissing: true, splitsUnread: true })} closing={null} onClosePosition={() => {}} />);
    expect(row().getByRole('button', { name: 'Close practice trade in NWR' })).toBeTruthy();
    expect(row().queryByRole('status')).toBeNull();
  });
});

describe('after a sale at an old price', () => {
  it('puts what was sold and the day in one line', () => {
    expect(soldAtOldPriceWords({ symbol: 'NWR', quantity: 7, oldPriceDay: '2026-10-26' })).toBe('7 NWR sold with pretend money, at the 26 Oct price');
    expect(soldAtOldPriceWords({ symbol: 'HLG.AX', quantity: 1600, oldPriceDay: '2026-01-02' })).toBe('1,600 HLG.AX sold with pretend money, at the 2 Jan price');
  });

  const page = (reply: object, after = withPosition(old)) => {
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/trading/paper-account') return Response.json(sent.length ? after : withPosition(old));
      if (url === '/api/trading/notifications') return Response.json({ flags: [], channels: [] });
      if (url === '/api/trading/paper-bot/command') {
        sent.push(String(init?.body ?? ''));
        return Response.json(reply);
      }
      return new Response(null, { status: 404 });
    }));
    render(<PaperBotView />);
    return sent;
  };

  it('says so on the page, with the day the sale was made at', async () => {
    const sent = page({ ok: true, kind: 'closed', lines: ['Closed 7 NWR'], sold: { symbol: 'NWR', quantity: 7, oldPriceDay: '2026-10-26' } });
    await screen.findByText('US$10,040.30');
    fireEvent.click(row().getByRole('button', { name: 'Close practice trade in NWR' }));
    fireEvent.click(row().getByRole('button', { name: 'Close 7 shares at the 26 Oct price' }));
    const line = await screen.findByText('7 NWR sold with pretend money, at the 26 Oct price');
    expect(line.closest('[role="status"]')).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0]!).line).toBe('close NWR');
  });

  /** `first` comes before `then` on the page. */
  const before = (first: Element, then: Element) => Boolean(first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING);
  const sell = async () => {
    await screen.findByText('US$10,040.30');
    fireEvent.click(row().getByRole('button', { name: 'Close practice trade in NWR' }));
    fireEvent.click(row().getByRole('button', { name: 'Close 7 shares at the 26 Oct price' }));
  };

  it('says a sale that failed right over the positions, where it was pressed', async () => {
    page({ ok: false, kind: 'error', lines: ['No'] });
    await sell();
    const said = await screen.findByText(/^Could not close that practice position/);
    expect(before(screen.getByRole('button', { name: 'Propose a practice trade' }), said)).toBe(true);
    expect(before(said, screen.getByRole('region', { name: 'Open positions' }))).toBe(true);
  });

  it('still says what was sold when no position is left', async () => {
    page({ ok: true, kind: 'closed', lines: ['Closed 7 NWR'], sold: { symbol: 'NWR', quantity: 7, oldPriceDay: '2026-10-26' } }, { ...withPosition(old), positions: [], openPositions: 0, closedTrades: 1, marketValue: 0 });
    await sell();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Open positions' })).toBeNull());
    expect(screen.getByText('7 NWR sold with pretend money, at the 26 Oct price')).toBeTruthy();
  });

  it('says nothing of a day when the sale was at a newer price', async () => {
    const sent = page({ ok: true, kind: 'closed', lines: ['Closed 7 NWR'] });
    await screen.findByText('US$10,040.30');
    fireEvent.click(row().getByRole('button', { name: 'Close practice trade in NWR' }));
    fireEvent.click(row().getByRole('button', { name: 'Close 7 shares at the 26 Oct price' }));
    // The button is held while the sale is sent, and let go once the answer is in.
    await waitFor(() => expect((row().getByRole('button', { name: 'Close practice trade in NWR' }) as HTMLButtonElement).disabled).toBe(false));
    expect(sent).toHaveLength(1);
    expect(screen.queryByText(/sold with pretend money/)).toBeNull();
    expect(screen.queryByText(/Could not close/)).toBeNull();
  });
});
