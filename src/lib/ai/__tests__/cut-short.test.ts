/** A reply that reached its length limit loses its half line and says it stopped early. Every company is made up. */
import { describe, expect, it } from 'vitest';
import { CUT_SHORT, withoutCutLine } from '@/lib/ai/cut-short';
import { askInput, loadAskCases } from '@/lib/ai/eval/ask-cases';
import { CHAT_ANSWER } from '@/lib/ai/prompts/chat';

/** Twenty lines of records, as the live answer had them, ending part way through a date. */
const rows = Array.from({ length: 19 }, (_, at) => `- Record ${at + 1}: SEC annual accounts, period to 2026-09-30, sales US$215,938,000,000.`);
const CUT = ['HLDN fell 2.1% on Thu 31 Dec.', ...rows, '- SEC insider filings, read 20'].join('\n');

describe('a reply that ran out of room', () => {
  it('loses the line it stopped in, and says the answer stops early', () => {
    const out = withoutCutLine(CUT, false);
    expect(out.cut).toBe(true);
    expect(out.text).toBe(`${['HLDN fell 2.1% on Thu 31 Dec.', ...rows].join('\n')}\n\n${CUT_SHORT}`);
    expect(out.text).not.toContain('read 20');
  });

  it('loses a numbered row whole, and never leaves its bare number', () => {
    const numbered = Array.from({ length: 19 }, (_, at) => `${at + 1}. SEC annual accounts, period to 2026-09-30, sales US$215,938,000,000.`);
    const out = withoutCutLine(['HLDN fell 2.1% on Thu 31 Dec.', ...numbered, '20. SEC insider filings, read 20'].join('\n'), false);
    expect(out.text).toBe(`${['HLDN fell 2.1% on Thu 31 Dec.', ...numbered].join('\n')}\n\n${CUT_SHORT}`);
    // A finished sentence inside the cut row is kept, its number with it.
    const partly = withoutCutLine(['HLDN fell 2.1% on Thu 31 Dec.', ...numbered, '20. Sales rose 12% in the year. Profit fe'].join('\n'), false);
    expect(partly.text.endsWith(`\n20. Sales rose 12% in the year.\n\n${CUT_SHORT}`)).toBe(true);
  });

  it('goes back to the last finished sentence when it stopped inside a paragraph', () => {
    const prose = `${'HLDN fell 2.1% on Thu 31 Dec. '.repeat(40)}Its score of 61.5 is the lowest since the accounts for the per`;
    const out = withoutCutLine(prose, false);
    expect(out.text).toBe(`${'HLDN fell 2.1% on Thu 31 Dec. '.repeat(40).trimEnd()}\n\n${CUT_SHORT}`);
  });

  it('never ends a kept sentence inside a figure', () => {
    const prose = `${'HLDN fell 2.1% on Thu 31 Dec. '.repeat(40)}Its score is 61.5 and its price is US$134.8`;
    expect(withoutCutLine(prose, false).text.endsWith(`31 Dec.\n\n${CUT_SHORT}`)).toBe(true);
  });

  it('is left alone when its follow-up questions arrived: the answer above them was finished', () => {
    expect(withoutCutLine(CUT, true)).toEqual({ text: CUT, cut: false });
  });

  it('is left alone when it is short: a list row needs no full stop', () => {
    const short = 'They score:\n- HLDN 82\n- CNDL 78\n\nQBLX is weakening';
    expect(withoutCutLine(short, false)).toEqual({ text: short, cut: false });
  });

  it('is left alone when it is long and ends a sentence', () => {
    const whole = [...rows, 'That is every record Lyra holds on it.'].join('\n');
    expect(withoutCutLine(whole, false)).toEqual({ text: whole, cut: false });
    expect(withoutCutLine(`${whole.slice(0, -1)}."`, false).cut).toBe(false);
  });

  it('is put right in Ask, flagged, and its closing line reaches the reader', () => {
    const input = askInput(loadAskCases().find((c) => c.id === 'guard-inside')!);
    const rendered = CHAT_ANSWER.render(input);
    const reply = `${'HRWU is a watchlist setup on the scan.\n'.repeat(30)}Its score is the lowest since the acc`;
    const out = CHAT_ANSWER.check(reply, input, rendered);
    const shown = out.status === 'ok' ? out.value.text : '';
    expect(out).toMatchObject({ status: 'ok', flags: expect.arrayContaining(['cut_short']) });
    expect(shown).toContain(CUT_SHORT);
    expect(shown).not.toContain('since the acc');
    // The same reply with its follow-up questions was finished: nothing is added.
    const whole = CHAT_ANSWER.check(`${'HRWU is a watchlist setup on the scan.\n'.repeat(30)}FOLLOW_UPS: What is its score? || What changed?`, input, rendered);
    expect(whole.status).toBe('ok');
    expect(whole.status === 'ok' ? whole.value.text : CUT_SHORT).not.toContain(CUT_SHORT);
    expect(whole.status === 'ok' ? whole.flags : ['cut_short']).not.toContain('cut_short');
  });

  it('says only that it stopped when nothing finished came before', () => {
    expect(withoutCutLine('a'.repeat(1200), false)).toEqual({ text: CUT_SHORT, cut: true });
  });
});
