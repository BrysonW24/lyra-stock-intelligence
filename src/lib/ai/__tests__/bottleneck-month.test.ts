/** A bottleneck score was set by hand in June 2026: the model is told so, and an answer that quotes one says so. */
import { describe, expect, it } from 'vitest';
import { BOTTLENECK_MONTH, handScored, withBottleneckMonth } from '@/lib/ai/bottleneck-month';
import { buildGrounding } from '@/lib/ai/chat-context';
import { searchEvidence, readThemes } from '@/lib/ai/tools';
import { demoDashboardData } from '@/lib/demo-data';
import { buildSignalIntelligence } from '@/lib/signal-intelligence';
import { SUPPLY_CHAIN_NODES, THEMES, THEME_COMPANIES, getNodesForTheme } from '@/lib/world-radar';

const GIVEN = `Key bottleneck - Laser glass (${handScored(82)}): few makers.`;

describe('what the model is given', () => {
  it("says the month beside a holding's bottleneck score", () => {
    const company = THEME_COMPANIES.find(({ theme }) => getNodesForTheme(theme).some((node) => node.bottleneck >= 55))!;
    const top = Math.max(...getNodesForTheme(company.theme).map((node) => node.bottleneck));
    const portfolio = [{ ...demoDashboardData.portfolio[0]!, symbol: company.symbol }];
    const text = buildGrounding({ ...demoDashboardData, mode: 'supabase', portfolio }, new Date('2026-12-31T01:00:00Z'));
    expect(text).toContain(`${top}/100, scored by hand in June 2026`);
    expect(text).toContain('THEMATIC CONTEXT (editorial, written in June 2026');
  });

  it('says it in the evidence, the themes and the converging signals an agent reads', () => {
    const node = SUPPLY_CHAIN_NODES[0]!;
    expect(searchEvidence(node.name, 500).find((item) => item.id === `node:${node.id}`)?.text).toContain(`bottleneck ${node.bottleneck}/100, scored by hand in June 2026`);
    const theme = THEMES[0]!;
    expect(searchEvidence(theme.name, 500).find((item) => item.id === `theme:${theme.slug}`)?.text).toContain('/100, written in June 2026)');
    expect(readThemes().every((theme) => theme.writtenIn === 'June 2026')).toBe(true);
    const points = buildSignalIntelligence().feed.filter((point) => point.kind === 'bottleneck');
    expect(points.length).toBeGreaterThan(0);
    for (const point of points) expect(point.source).toBe('supply-chain map, scored by hand in June 2026');
  });

  it.each([
    ['how is RSI scored', ['fact:fact-008', 'fact:fact-096']],
    ['earnings 2026', ['fact:fact-003', 'fact:fact-004']],
  ])('never lets the month decide what a search finds: %s', (question, facts) => {
    expect(searchEvidence(question).map(({ id }) => id)).toEqual(expect.arrayContaining(facts));
  });
});

describe('an answer that quotes a bottleneck score', () => {
  it.each([
    ['The bottleneck is laser glass, at 82/100. Few make it.', `The bottleneck is laser glass, at 82/100. ${BOTTLENECK_MONTH} Few make it.`],
    ['A fund bought in the quarter ended 30 June 2026.\nThe bottleneck is at 82/100.', `A fund bought in the quarter ended 30 June 2026.\nThe bottleneck is at 82/100. ${BOTTLENECK_MONTH}`],
    ['The bottleneck is at 82/100. A fund bought in the quarter ended 30 June 2026.', `The bottleneck is at 82/100. ${BOTTLENECK_MONTH} A fund bought in the quarter ended 30 June 2026.`],
    ['It scores 71 today.\nIts tightest link is laser glass (82).', `It scores 71 today.\nIts tightest link is laser glass (82). ${BOTTLENECK_MONTH}`],
  ])('has the month put back: %s', (text, shown) => {
    expect(withBottleneckMonth(text, GIVEN)).toEqual({ text: shown, added: true });
  });

  it.each([
    'The bottleneck is laser glass, at 82/100, scored in June 2026.',
    'Back in June the bottleneck was laser glass, at 82/100.',
    'The bottleneck is laser glass, at 82/100. Lyra scored it back in June.',
    'The bottleneck is laser glass, at 82/100.\nThose notes are from June 2026.',
    'The bottleneck is laser glass.',
    'It scores 82 today.',
    'The bottleneck eased and it rose 82%.',
    'The bottleneck pushed the price to $82.',
  ])('is left alone when the month is said or no such score is: %s', (text) => {
    expect(withBottleneckMonth(text, GIVEN)).toEqual({ text, added: false });
  });

  it('says it once, and never without a score the model was given', () => {
    const twice = withBottleneckMonth('The bottleneck is at 82. The bottleneck is still at 82.', GIVEN).text;
    expect(twice.split(BOTTLENECK_MONTH)).toHaveLength(2);
    expect(withBottleneckMonth('The bottleneck is at 82/100.', 'No research here.').added).toBe(false);
  });
});
