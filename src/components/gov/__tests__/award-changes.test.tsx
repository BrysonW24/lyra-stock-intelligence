// @vitest-environment jsdom
/** How a contract reached its amount, as award-changes-v3.html draws it: the row, the page, one change, and each way it can fall short. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GovAwardsView } from '@/components/gov/GovAwardsView';
import { changeName, readChanges, type AwardChange, type AwardChanges } from '@/lib/award-changes';
import type { GovAward } from '@/lib/gov-awards';

const asked = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: () => Promise.resolve(null) }));
vi.mock('@/lib/request-portfolio-json', () => ({
  requestPortfolioJson: (url: string) => (url.startsWith('/api/gov-awards/changes') ? asked(url) : new Promise(() => undefined)),
}));

const LINK = 'https://www.usaspending.gov/award/CONT_AWD_MADEUP1';
const AWARD: GovAward = {
  id: 'usa-1', region: 'US', kind: 'contract', agency: 'Department of Defense', recipient: 'AMERICAN SUPERCONDUCTOR CORP', tickers: ['AMSC'], theme: 'power-grid',
  amount: '$5.0M', amountUsd: 5_000_000, date: '2025-09-24', endDate: '2027-09-30', summary: 'Superconductor motor. More of it.', why: '',
  source: { name: 'USAspending', domain: 'usaspending.gov', url: LINK },
};
const change = (day: string, number: string, usd: number | null, code: string | null = null, kind: string | null = null, words = ''): AwardChange => ({ day, number, usd, code, kind, words });
/** The drawing's own five, oldest first. */
const FIVE = [
  change('2025-09-24', '0', 2_000_000),
  change('2025-12-12', 'P00001', 1_200_000, 'G', 'EXERCISE AN OPTION'),
  change('2026-03-03', 'P00002', 0, 'M', 'OTHER ADMINISTRATIVE ACTION'),
  change('2026-06-18', 'P00003', -300_000, 'C', 'FUNDING ONLY ACTION', 'DEOBLIGATE EXCESS FUNDS'),
  change('2026-10-09', 'P00004', 2_100_000, 'A', 'ADDITIONAL WORK (NEW AGREEMENT, FAR PART 6 APPLIES)'),
];
const list = (changes = FIVE, committedUsd = 5_000_000): { changes: AwardChanges } => ({ changes: { changes, committedUsd, readAt: '2026-12-31T06:34:00Z' } });
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

async function openContract(answer: unknown = list()) {
  asked.mockResolvedValue(answer);
  const { container } = render(<GovAwardsView awards={[AWARD]} readStatus="complete" fetchedAt="2026-12-31T06:34:00Z" />);
  fireEvent.click(container.querySelector('[data-award]')!);
  await settle();
}
const way = () => screen.getByRole('button', { name: /How it got here/ });
async function openChanges(answer?: unknown) {
  await openContract(answer);
  fireEvent.click(way());
}
const rows = () => within(screen.getByRole('region', { name: 'Every change, newest first' })).getAllByRole('listitem').map((row) => row.textContent);
/** As the device's own Back does: the entry before this one names what was on screen. */
const backTo = (id: string) => act(() => {
  window.history.replaceState({ lyraAward: id }, '');
  window.dispatchEvent(new PopStateEvent('popstate', { state: { lyraAward: id } }));
});

beforeEach(() => asked.mockReset());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '');
});

describe('the row on an opened contract', () => {
  it('says what it was signed at and how many changes came since, and is read once', async () => {
    asked.mockReturnValue(new Promise(() => undefined));
    const { container } = render(<GovAwardsView awards={[AWARD]} readStatus="complete" />);
    fireEvent.click(container.querySelector('[data-award]')!);
    expect(way().textContent).toContain('Reading its changes');
    cleanup();
    window.history.replaceState(null, '');
    asked.mockClear();
    await openContract();
    expect(way().textContent).toContain('Signed at US$2.0M, 4 changes since');
    fireEvent.click(way());
    expect(asked.mock.calls).toEqual([[`/api/gov-awards/changes?record=${encodeURIComponent(LINK)}`]]);
  });

  it("is left out where the link is not to one contract's record", () => {
    const { container } = render(<GovAwardsView awards={[{ ...AWARD, source: { ...AWARD.source, url: 'https://www.usaspending.gov/' } }]} readStatus="complete" />);
    fireEvent.click(container.querySelector('[data-award]')!);
    expect(screen.queryByText('How it got here')).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('how it got here', () => {
  it('gives the amount, the line with a mark for each change, and every change newest first', async () => {
    await openChanges();
    expect(screen.getByRole('heading', { name: 'How it got here' })).toBeTruthy();
    const text = document.body.textContent!;
    expect(text).toContain('Committed after 4 changes');
    expect(text).toContain('Signed at US$2.0M on 24 Sep 2025');
    expect(screen.getByRole('img', { name: 'Money committed: US$2.0M on 24 Sep 2025, US$3.2M on 12 Dec 2025, no change on 3 Mar 2026, US$2.9M on 18 Jun 2026, US$5.0M on 9 Oct 2026' })).toBeTruthy();
    expect([...document.querySelectorAll('[data-pin]')].map((pin) => pin.getAttribute('data-pin'))).toEqual(['results', 'buy', 'insider', 'sell', 'buy']);
    expect(within(screen.getByRole('list', { name: 'Marks on the line' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Signed', 'Money added', 'Taken back', 'No money moved']);
    expect(rows()).toEqual([
      'Work added+US$2.1M9 Oct 2026', 'Funding changed-US$300K18 Jun 2026', 'Paperwork onlyNo money3 Mar 2026', 'Option taken up+US$1.2M12 Dec 2025', 'Contract signedUS$2.0M24 Sep 2025',
    ]);
  });

  it('opens one change with what was committed on either side, and Back returns to its row', async () => {
    await openChanges();
    const list = window.history.state.lyraAward as string;
    fireEvent.click(screen.getByRole('button', { name: /Funding changed/ }));
    expect(screen.getByRole('heading', { name: 'Funding changed' })).toBeTruthy();
    const said = (name: string) => screen.getByText(name).nextElementSibling!.textContent;
    expect([said('Before'), said('After')]).toEqual(['US$3.2M', 'US$2.9M']);
    expect([said('Money moved'), said('Kind of change'), said('Change number'), said('Described as')]).toEqual(['US$300K taken back', 'Funding only action', 'P00003', 'Deobligate excess funds']);
    expect(document.body.textContent).toContain('The record gives no reason');
    expect(screen.getByRole('link', { name: /Open on USAspending/ }).getAttribute('href')).toBe(LINK);
    backTo(list);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Funding changed/ }));
  });

  it('opens the signing with nothing before it', async () => {
    await openChanges();
    fireEvent.click(screen.getByRole('button', { name: /Contract signed/ }));
    expect(screen.getByText('US$2.0M committed')).toBeTruthy();
    expect(screen.queryByText('Before')).toBeNull();
  });

  it('shows a change beside the list on a laptop, the newest first, and adds nothing to the history', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    await openChanges();
    const entry = window.history.state.lyraAward;
    expect(screen.getByRole('region', { name: 'Work added, 9 Oct 2026' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Funding changed/ }));
    const beside = screen.getByRole('region', { name: 'Funding changed, 18 Jun 2026' });
    expect(within(beside).getByText('US$300K taken back')).toBeTruthy();
    expect(rows()).toHaveLength(5);
    expect(window.history.state.lyraAward).toBe(entry);
  });

  it('says so where nothing has changed since it was signed', async () => {
    await openChanges(list(FIVE.slice(0, 1), 2_000_000));
    expect(screen.getByText('No changes on record')).toBeTruthy();
    expect(document.body.textContent).toContain('Signed on 24 Sep 2025');
    expect(screen.queryByRole('img', { name: /Money committed/ })).toBeNull();
  });

  it('draws no line, and gives no before or after, where the changes do not come to the amount', async () => {
    await openChanges(list(FIVE, 5_200_000));
    expect(screen.getByText('The contract totals differ')).toBeTruthy();
    expect(document.body.textContent).toMatch(/The changes come to US\$5\.0M\.\s*The contract says US\$5\.2M\./);
    expect(screen.queryByRole('img', { name: /Money committed/ })).toBeNull();
    expect(rows()).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: /Funding changed/ }));
    expect(screen.queryByText('Before')).toBeNull();
    expect(screen.getByText('US$300K taken back')).toBeTruthy();
  });

  it('does not draw a reconciled history when one obligation is missing', async () => {
    await openChanges(list([...FIVE, change('2026-10-10', 'P00005', null)]));
    expect(screen.getByText('A change has no amount')).toBeTruthy();
    expect(screen.queryByRole('img', { name: /Money committed/ })).toBeNull();
  });

  it('shows a one-cent discrepancy even when the rounded dollars agree', async () => {
    await openChanges(list(FIVE, 5_000_000.01));
    expect(document.body.textContent).toContain('The contract says US$5,000,000.01');
    expect(screen.queryByRole('img', { name: /Money committed/ })).toBeNull();
  });

  it('gives both amounts to the dollar where they would print alike', async () => {
    await openChanges(list(FIVE, 5_004_000));
    expect(document.body.textContent).toMatch(/The changes come to US\$5,000,000\.\s*The contract says US\$5,004,000\./);
  });

  it('keeps the amount when the changes do not load, and tries again', async () => {
    await openChanges(null);
    expect(screen.getByText('Its changes did not load')).toBeTruthy();
    expect(document.body.textContent).toContain('US$5.0M');
    asked.mockResolvedValue(list());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(rows()).toHaveLength(5);
  });

  it('shows twenty of a long list until asked for the rest', async () => {
    const many = [FIVE[0]!, ...Array.from({ length: 30 }, (_, at) => change('2026-01-05', `P${String(at + 1).padStart(5, '0')}`, 0, 'M'))];
    await openChanges(list(many, 2_000_000));
    expect(rows()).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 31' }));
    expect(rows()).toHaveLength(31);
  });
});

describe('the names and the sums', () => {
  it('never calls a change paperwork only when money moved, and names no kind it does not know', () => {
    expect(changeName(change('2026-01-01', 'P00001', 0, 'M'))).toBe('Paperwork only');
    expect(changeName(change('2026-01-01', 'P00001', 50_000, 'M'))).toBe('Other change');
    expect(changeName(change('2026-01-01', 'P00001', null, 'M'))).toBe('Other change');
    expect(changeName(change('2026-01-01', 'P00001', 0, 'Z'))).toBe('Other change');
    expect(changeName(change('2026-01-01', 'P00001', 0))).toBe('Other change');
  });

  it('has no signing where the list starts later, and counts every row as a change', () => {
    const read = readChanges({ changes: FIVE.slice(1), committedUsd: 3_000_000 });
    expect([read.signed, read.since, read.addsUp]).toEqual([null, 4, true]);
  });

  it('adds up to the dollar, past the cents', () => {
    expect(readChanges({ changes: [change('2026-01-01', '0', 0.1), change('2026-01-02', 'P00001', 0.2)], committedUsd: 0.3 }).addsUp).toBe(true);
    expect(readChanges({ changes: FIVE, committedUsd: 5_000_002 }).addsUp).toBe(false);
  });
});
