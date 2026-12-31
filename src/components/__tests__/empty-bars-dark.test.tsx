// @vitest-environment jsdom
/**
 * Rows 79 and 100 of the drawings check (26 Dec 2026): in dark, the empty part of these bars was all but the card's own
 * colour, so a bar looked as if it ended at its fill and Your feedback's steps not reached yet could not be seen. Each
 * bar is drawn here and its colours worked out from the class it carries and the token sheet: the empty part has to show
 * on the card in dark, and every fill and mark has to show on the empty part in both themes. The second half matters
 * because in dark the empty part is the same colour as a strong line: a grey fill in that colour would be gone.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render } from '@testing-library/react';
import type { ComponentProps, ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExampleBar } from '@/components/HowLyraWorksPictures';
import { RsiReading } from '@/components/education/RsiReading';
import { PostSteps } from '@/components/feedback/PostSteps';
import { RsiHandles } from '@/components/strategy/RsiHandles';
import { CompanyMoneyCard } from '@/components/tickers/CompanyMoney';
import { StrongerFlagsCard } from '@/components/track-record/StrongerFlags';
import { LevelBar } from '@/components/visual/SharedVisuals';
import { RoutePage } from '@/components/world-links/RouteViews';
import { flagCalibration, type FlagRow } from '@/lib/flag-calibration';
import { count, route } from '@/lib/world-links/__tests__/fixtures';
import { routesOf } from '@/lib/world-links/routes';

afterEach(cleanup);

type Theme = 'dark' | 'light';
type Rgb = number[];
const sheet = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../styles/lyra-tokens.css'), 'utf8');
const lightAt = sheet.indexOf(":root[data-theme='light'] {");
/** A theme's own value, or the shared one in :root where light does not name it. */
const token = (name: string, theme: Theme): Rgb => {
  const line = new RegExp(`--lyra-${name}-rgb: (\\d+) (\\d+) (\\d+)`);
  const found = (theme === 'light' ? sheet.slice(lightAt).match(line) : null) ?? sheet.slice(0, lightAt).match(line);
  if (!found) throw new Error(`no token for ${name}`);
  return found.slice(1).map(Number);
};
const light = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/);
const groundOf = (el: Element) => classesOf(el).find((c) => c !== 'bg-transparent' && /^bg-[a-z]+(-[a-z0-9]+)*$/.test(c))?.slice('bg-'.length);
/** How far a mark stands out on its bar: by its fill, let through by its own opacity, or by the ring round it. */
const standsOut = (mark: Element, on: Rgb, theme: Theme) => {
  const through = Number(classesOf(mark).find((c) => /^opacity-\d+$/.test(c))?.slice('opacity-'.length) ?? 100) / 100;
  const ring = classesOf(mark).find((c) => /^border-[a-z]+(-[a-z0-9]+)*$/.test(c))?.slice('border-'.length);
  return Math.max(...[groundOf(mark)!, ...(ring ? [ring] : [])].map((name) => contrast(token(name, theme).map((v, i) => v * through + on[i]! * (1 - through)), on)));
};
/** Every bar drawn: round-ended, 4 to 8px tall and filled with a colour of its own, not a part lying on another bar. */
const barsIn = (box: Element) => {
  const all = [...box.querySelectorAll('.rounded-full')].filter((el) => groundOf(el) && classesOf(el).some((c) => /^h-\[[468]px\]$/.test(c)));
  return all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
};

const flags = (score: number, beat: number, of: number): FlagRow[] =>
  Array.from({ length: of }, (_, i) => ({
    symbol: `S${score}N${i}`, signal_status: 'strong_setup', signal_score: score,
    signal_candle_time: new Date(Date.UTC(2026, 5, 15 + (i % 5) * 28 + (i % 20), 14, 30)).toISOString(),
    return_1d: null, return_5d: null, return_20d: i < beat ? 6 : -3, return_60d: null, scan_return_20d: 1, index_return_20d: 1, entry_price: null,
  }));
const filing = { form: '10-Q', filed: '2026-11-01', accession: '0000000011-26-000003' };
/** A made-up company whose loss a year ago became a profit, so nought sits inside its bar. */
const money: ComponentProps<typeof CompanyMoneyCard>['read'] = {
  state: 'ok', symbol: 'KSTL', cik: 11, readAt: '2026-12-25T00:00:00Z',
  figures: { periodEnd: '2025-12-31', filed: '2026-02-10', form: '10-K', revenue: 115e6, revenueGrowth: 37, grossMargin: 40, operatingMargin: -10, netIncome: -60e6, freeCashFlow: 5e6, cash: 90e6, longTermDebt: null, sharesGrowth: 9 },
  money: {
    quarter: { periodEnd: '2026-09-30', beforeEnd: '2025-09-30', sales: { now: 412e6, before: 338e6 }, profit: { now: 30e6, before: -10e6 }, filings: [filing], nineMonths: [] },
    perShare: null, years: [{ periodEnd: '2024-12-31', sales: 84e6, filing }, { periodEnd: '2025-12-31', sales: 168e6, filing }],
  },
};
const oil = routesOf([route('oil_up', [['FX02', 'down', count(20, 41, 50, 'no_better')], ['AU06', 'up', count(33, 41, 54, 'more')]])]).routes[0]!;

/** Each part, and how many bars it draws at least, so a bar that is not found cannot pass. */
const PARTS: [string, ReactElement, number][] = [
  ['Your feedback\'s steps', <PostSteps key="steps" steps={['Sent', 'Read', 'Answered']} done={1} />, 3],
  ['a lesson\'s RSI line', <RsiReading key="rsi" reading={28} name="RSI" />, 1],
  ['How Lyra works\' example', <ExampleBar key="example" fill={0.6} marks={[0.75]} label="A score of 60" />, 1],
  ['Strategy\'s RSI range', <RsiHandles key="handles" low={30} high={60} onLow={() => {}} onHigh={() => {}} />, 1],
  ['the Watchlist\'s level', <LevelBar key="level" current={102} level={100} currency="USD" asOf="24 Dec" short />, 1],
  ['how a company makes money', <CompanyMoneyCard key="money" read={money} />, 3],
  ['Did stronger flags pay?', <StrongerFlagsCard key="flags" calibration={flagCalibration([...flags(92, 46, 96), ...flags(77, 126, 254)], new Date('2026-12-24T12:00:00Z'))!} passed={false} />, 2],
  ['If this, then what', <RoutePage key="route" route={oil} start="week" />, 2],
];

describe('the empty part of a bar', () => {
  it.each(PARTS)('shows on the card in dark, with its fill and marks on it in both themes: %s', (_, part, atLeast) => {
    const { container } = render(part);
    const bars = barsIn(container);
    expect(bars.length).toBeGreaterThanOrEqual(atLeast);
    for (const bar of bars) {
      expect(contrast(token(groundOf(bar)!, 'dark'), token('panel', 'dark')), `${bar.className} on the card in dark`).toBeGreaterThanOrEqual(1.4);
      for (const theme of ['dark', 'light'] as const) {
        const empty = token(groundOf(bar)!, theme);
        for (const mark of [...bar.querySelectorAll('*')].filter(groundOf)) {
          expect(standsOut(mark, empty, theme), `${mark.className} on its bar in ${theme}`).toBeGreaterThanOrEqual(1.3);
        }
      }
    }
  });
});
