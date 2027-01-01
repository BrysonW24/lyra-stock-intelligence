/** Chat and Updates list the same strong setups (row 560): a strong name that is not "prime" is still named. */
import { describe, expect, it } from 'vitest';
import { buildGrounding } from '../chat-context';
import { demoDashboardData } from '@/lib/demo-data';
import { strongSetups } from '@/lib/strong-setups';
import { guardStrongSetupClaims } from '../strong-setup-claims';
import type { SignalRow } from '@/types/scanner';
import { getSmallCapCompanies } from '@/lib/world-radar';
import { CHAT_ANSWER, type ChatInput } from '../prompts/chat';

const NOW = new Date('2026-12-11T00:30:00Z');
const row = (symbol: string, status: SignalRow['status'], score: number): SignalRow => ({ ...demoDashboardData.signals[0]!, symbol, status, score, rsi: 60, rsiDelta: -1, histDelta: -1, scoreDelta: 0 });

describe('the chat names every strong setup', () => {
  it('lists two strong setups even when only one is prime', () => {
    const signals = [row('MSFT', 'strong_setup', 80), row('SWKS', 'strong_setup', 58), row('AAPL', 'neutral' as SignalRow['status'], 40)];
    const text = buildGrounding({ ...demoDashboardData, signals, portfolio: [], watchlist: [] }, NOW);
    expect(text).toContain('STRONG SETUPS (2');
    expect(text).toMatch(/MSFT score 80, SWKS score 58/);
    expect(text).not.toMatch(/STRONG SETUPS[^\n]*AAPL/);
  });

  it('says none rather than staying silent when there are none, and the helper is the status alone', () => {
    const text = buildGrounding({ ...demoDashboardData, signals: [row('AAPL', 'neutral' as SignalRow['status'], 40)], portfolio: [], watchlist: [] }, NOW);
    expect(text).toContain('STRONG SETUPS: none on the scan right now.');
    expect(strongSetups([{ s: 'strong_setup' }, { s: 'watchlist_setup' }, { s: null }], (r) => r.s)).toEqual([{ s: 'strong_setup' }]);
  });

  it('repairs an exclusive provider claim against the exact MSFT/SWKS scan', () => {
    const signals = [row('MSFT', 'strong_setup', 80), row('SWKS', 'strong_setup', 58), row('AAPL', 'neutral' as SignalRow['status'], 40)];
    const dashboard = buildGrounding({ ...demoDashboardData, signals, portfolio: [], watchlist: [] }, NOW);
    const input: ChatInput = {
      conversation: [{ role: 'user', content: 'Which names are strong setups on the scan?' }],
      actionsEnabled: false, tone: '', limits: '', dashboard, card: '', deviceBook: '', history: '', docs: '',
    };
    const rendered = CHAT_ANSWER.render(input);
    const wrong = CHAT_ANSWER.check('Only MSFT is a strong setup on the scan.', input, rendered);
    expect(wrong.status).toBe('ok');
    expect(wrong.value?.text).toBe('The scan has 2 strong setups: MSFT, SWKS.');
    expect(wrong.flags).toContain('strong_setup_count');
    expect(CHAT_ANSWER.check('Only MSFT.', input, rendered).value?.text).toBe('The scan has 2 strong setups: MSFT, SWKS.');
    const count = CHAT_ANSWER.check('There is one strong setup on the scan: MSFT.', input, rendered);
    expect(count.value?.text).toBe('The scan has 2 strong setups: MSFT, SWKS.');
    const correct = CHAT_ANSWER.check('MSFT and SWKS are strong setups on the scan.', input, rendered);
    expect(correct.value?.text).toBe('MSFT and SWKS are strong setups on the scan.');
    const personal = CHAT_ANSWER.check('Only MSFT is a strong setup in your portfolio.', input, rendered);
    expect(personal.value?.text).toBe('Only MSFT is a strong setup in your portfolio.');
    const prime = CHAT_ANSWER.check('Only MSFT is a prime strong setup.', input, rendered);
    expect(prime.value?.text).toBe('Only MSFT is a prime strong setup.');
  });

  it('keeps every line of a list, and puts a wrong count right without losing the names under it', () => {
    const scan = 'STRONG SETUPS (2, every name with that status): MSFT score 80, SWKS score 58\nDONE.';
    const question = 'Which names are strong setups right now?';
    // Rows of a list carry no full stop. All but the last were dropped.
    for (const right of [
      'The strong setups on the scan are:\n- MSFT with a score of 80\n- SWKS with a score of 58',
      'Two names are strong setups.\n\nMSFT scores 80\nSWKS scores 58\n\nBoth are on the scan.',
      '- MSFT 80\n- SWKS 58\n',
    ]) expect(guardStrongSetupClaims(right, scan, question)).toEqual({ text: right, corrected: false });
    expect(guardStrongSetupClaims('There is one strong setup:\n- MSFT with a score of 80\n- SWKS with a score of 58', scan, question)).toEqual({
      text: 'The scan has 2 strong setups: MSFT, SWKS.\n- MSFT with a score of 80\n- SWKS with a score of 58', corrected: true,
    });
  });
});

describe('on Solo, the chat answers from the close Updates shows (row 560, 13 Dec walk)', () => {
  // Solo's chat signals are the few sample names repriced live: SWKS is not among them. Solo's Updates
  // counts every listed name at the last close and listed ADBE and SWKS.
  const sample = [row('ADBE', 'strong_setup', 72), row('MSFT', 'watchlist_setup' as SignalRow['status'], 61)];
  const closeSetups = { session: '2026-12-11', strong: [{ symbol: 'ADBE', score: 72 }, { symbol: 'SWKS', score: 66 }], covered: ['ADBE', 'MSFT', 'SWKS', 'TER'] };
  const solo = { ...demoDashboardData, signals: sample, portfolio: [], watchlist: [] };

  it('lists the close setups with the session they come from, and the names Updates covers as on the scan', () => {
    const text = buildGrounding(solo, NOW, undefined, { soloMode: true, closeSetups });
    expect(text).toContain('STRONG SETUPS (2, every name the engine called a strong setup at the close of the US session of Friday 11 December 2026 - the same list Updates shows): ADBE score 72, SWKS score 66');
    expect(text).toMatch(/SCANNED SYMBOLS \(4\): ADBE, MSFT, SWKS, TER\./);
    // Without the close (an account site, or a Solo read that is not ready), the list is the live signals, as before.
    expect(buildGrounding(solo, NOW, undefined, { soloMode: true })).toContain('STRONG SETUPS (1, every name the engine calls a strong setup - the same count Updates shows): ADBE score 72');
  });

  it('gives the count of watchlist setups at that close, and none when the kept read has no count', () => {
    const count = (closed: Record<string, unknown>) => buildGrounding(solo, NOW, undefined, { soloMode: true, closeSetups: { ...closeSetups, ...closed } }).match(/^WATCHLIST SETUPS: [^.]*\./m)?.[0];
    expect(count({ watchlist: 41 })).toBe('WATCHLIST SETUPS: 41 on the scan at the close of the US session of Friday 11 December 2026.');
    expect(count({})).toBeUndefined();
    // From the scan itself: a name with no new price is in no band on Updates, so it is not one of the count.
    const scanned = [row('MSFT', 'watchlist_setup', 61), row('SWKS', 'watchlist_setup', 58), { ...row('OLDP', 'watchlist_setup', 70), late: true as const }];
    expect(buildGrounding({ ...demoDashboardData, signals: scanned, portfolio: [], watchlist: [] }, NOW)).toContain('WATCHLIST SETUPS: 2 on the scan.');
  });

  it('repairs "ADBE is the only one" to the two names Updates lists', () => {
    const dashboard = buildGrounding(solo, NOW, undefined, { soloMode: true, closeSetups });
    const input: ChatInput = {
      conversation: [{ role: 'user', content: 'Which strong setups are there today?' }],
      actionsEnabled: false, tone: '', limits: '', dashboard, card: '', deviceBook: '', history: '', docs: '',
    };
    const reply = CHAT_ANSWER.check('ADBE is the only strong setup today.', input, CHAT_ANSWER.render(input));
    expect(reply.value?.text).toBe('The scan has 2 strong setups: ADBE, SWKS.');
  });

  it('says none at that close when Updates has none, in the words the guard reads', () => {
    const text = buildGrounding(solo, NOW, undefined, { soloMode: true, closeSetups: { ...closeSetups, strong: [] } });
    expect(text).toContain('STRONG SETUPS: none on the scan right now. (None at the close of the US session of Friday 11 December 2026, the same as Updates.)');
  });
});

describe('a company with no new price while the rest of the scan has one', () => {
  // Updates counts only names on the session most names share, so a late name is in neither list of strong setups.
  const late = (symbol: string, status: SignalRow['status'], score: number): SignalRow => ({ ...row(symbol, status, score), sample: false, late: true });
  const signals = [row('MSFT', 'strong_setup', 80), late('WOLF', 'strong_setup', 91), row('AAPL', 'neutral' as SignalRow['status'], 40)];
  const data = {
    ...demoDashboardData, signals, portfolio: [], watchlist: [],
    late: [{ symbol: 'WOLF', companyName: 'Wolfspeed', priceDay: '2026-12-04' }, { symbol: 'DELL', companyName: 'Dell', priceDay: null }],
    latestRun: { ...demoDashboardData.latestRun, late: { names: ['WOLF', 'DELL'], of: 180 } },
  };
  const text = buildGrounding(data, NOW);
  /** The rows under TOP SIGNALS, up to the first line that is not a row. */
  const rows = text.slice(text.indexOf('TOP SIGNALS:\n')).split('\n').slice(1);
  const top = rows.slice(0, rows.findIndex((line) => !line.startsWith('- '))).join('\n');

  it('leaves it out of the strong setups, as Updates does, and says why it is not there', () => {
    expect(text).toContain('STRONG SETUPS (1, every name the engine calls a strong setup - the same count Updates shows): MSFT score 80');
    expect(text).toContain('WOLF was a strong setup at that last price: asked why it is not in the list, say there is no new price to judge it by.');
    // The only strong setup is late: the list says none, in the words the guard reads.
    const only = buildGrounding({ ...data, signals: [late('WOLF', 'strong_setup', 91), row('AAPL', 'neutral' as SignalRow['status'], 40)] }, NOW);
    expect(only).toContain('STRONG SETUPS: none on the scan right now.');
  });

  it('leaves it out of the ranked top signals, though its score is the highest', () => {
    expect(top).toContain('- MSFT:');
    expect(top).toContain('- AAPL:');
    expect(top).not.toContain('WOLF');
  });

  it('names every late company with the day of its last price, and says Lyra still scans it', () => {
    expect(text).toContain('LATE PRICES (2 of the 180 US names the hourly scan covers have no new price while the rest do): WOLF (last price Friday 4 December 2026), DELL (day of its last price not known).');
    expect(text).toContain('Lyra still scans each late name: never say it does not.');
  });

  it('says so on the line of a late company the reader asks about', () => {
    const asked = buildGrounding(data, NOW, undefined, { asked: ['WOLF', 'MSFT'] });
    expect(asked).toMatch(/- WOLF: [^\n]*It has no new price while the rest of the scan does, so this score is from an older price/);
    expect(asked).not.toMatch(/- MSFT: [^\n]*no new price/);
  });

  it('lends its score to neither the small-company shortlist nor the convergence list', () => {
    // Every small company at a score of 95: fresh, that reorders the shortlist; late, it must change nothing.
    const small = getSmallCapCompanies().map(({ symbol }) => symbol);
    const lists = (rows: SignalRow[]) => {
      const given = buildGrounding({ ...demoDashboardData, signals: [row('MSFT', 'strong_setup', 80), ...rows], portfolio: [], watchlist: [] }, NOW);
      return given.slice(given.indexOf('SMALL-CAP EMERGENCE SHORTLIST'));
    };
    const none = lists([]);
    expect(none).toContain('SMALL-CAP EMERGENCE SHORTLIST');
    expect(lists(small.map((symbol) => late(symbol, 'neutral' as SignalRow['status'], 95)))).toBe(none);
    expect(lists(small.map((symbol) => ({ ...row(symbol, 'neutral' as SignalRow['status'], 95), sample: false })))).not.toBe(none);
  });

  it('says "has" of one late company', () => {
    const one = buildGrounding({ ...data, late: [data.late[0]!], latestRun: { ...data.latestRun, late: { names: ['WOLF'], of: 180 } } }, NOW);
    expect(one).toContain('LATE PRICES (1 of the 180 US names the hourly scan covers has no new price while the rest do): WOLF (last price Friday 4 December 2026).');
  });

  it('gives the count alone past twelve names, and no line at all when none is late', () => {
    const many = Array.from({ length: 14 }, (_, at) => ({ symbol: `L${at}`, companyName: `L${at} Inc`, priceDay: '2026-12-04' }));
    const long = buildGrounding({ ...data, signals: [row('MSFT', 'strong_setup', 80)], late: many, latestRun: { ...data.latestRun, late: { names: many.map((name) => name.symbol), of: 180 } } }, NOW);
    expect(long).toMatch(/LATE PRICES \(14 of the 180 [^\n]*L11 \(last price Friday 4 December 2026\), and 2 more\./);
    expect(long).not.toContain('at that last price');
    const none = buildGrounding({ ...demoDashboardData, signals: [row('MSFT', 'strong_setup', 80)], portfolio: [], watchlist: [] }, NOW);
    expect(none).not.toContain('LATE PRICES');
    expect(none).toContain('- MSFT:');
  });
});
