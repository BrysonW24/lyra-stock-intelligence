'use client';

import { Chips } from '@/components/ScreenKitForms';
import { Notice, SourceLine } from '@/components/ScreenKit';
import { oneScale, percentFromStart } from '@/components/ScreenKitCharts';
import { Beside, useBeside } from '@/components/radar/Beside';
import { LineRoom, LinedList } from '@/components/radar/LinedList';
import { lastCloseFigure } from '@/components/radar/OpenedPrice';
import { useRowCloses, type RowPrice } from '@/components/radar/useRowCloses';
import { useScanLines } from '@/components/radar/useScanLines';
import { rowMove } from '@/components/radar/words';
import { FlaskConical } from 'lucide-react';
import { useBookSymbols } from '@/components/briefing/useDeviceSymbols';
import type { BriefingBook } from '@/lib/updates/book';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DEMO_FINDINGS, EXAMPLE_CLOSES } from '@/lib/findings/demo-findings';
import { FEED_SECTION_LABELS, type DrawerStackItem, type FeedSection, type Finding } from '@/lib/findings/types';
import { openInAddress, parseStack } from '@/lib/findings/stack';
import { priceText, type TickerPageMode } from '@/lib/ticker-screen';
import type { ScanLines } from '@/lib/watch-lines';
import type { SignalRow } from '@/types/scanner';
import { FindingCard } from './FindingCard';
import { InvestigationDrawerStack } from './InvestigationDrawerStack';
import { NewestFinding } from './NewestFinding';

/**
 * The /findings feed - what Lyra found, as explore-findings-v3.html draws it. Ranked findings in one list, in the order
 * of their groups, each a stock row with its price and a 30-day line that opens the nested investigation drawer (finding -> evidence -> source record ->
 * entity -> connected pattern). The whole drawer stack is persisted in the URL (?inv=) so an
 * investigation is shareable and survives reload. Phase 1 runs on demo findings to prove the model.
 * Distinct from /intelligence (the market-news feed) - this is the causal-chain investigation surface.
 */

const SECTION_ORDER: FeedSection[] = [
  'paper_bot_queue',
  'government_backed',
  'theme_acceleration',
  'accumulation',
  'supply_chain_bottleneck',
  'portfolio_impact',
  'watchlist_movement',
  'top_signal',
];

function sectionFor(f: Finding): FeedSection {
  if (f.state === 'Paper-bot research queue') return 'paper_bot_queue';
  if (f.type === 'government_contract' || f.evidence.some((e) => e.sourceType === 'government_contract')) return 'government_backed';
  if (f.type === 'theme_breakout') return 'theme_acceleration';
  if (f.type === 'investor_move') return 'accumulation';
  if (f.type === 'portfolio_risk') return 'portfolio_impact';
  return 'top_signal';
}

function deriveTitle(finding: Finding | null, item: DrawerStackItem): string {
  if (!finding) return item.id;
  if (item.type === 'genui') return 'Generated view';
  if (item.type === 'finding') return finding.symbol || finding.title;
  if (item.type === 'evidence' || item.type === 'source_record') {
    return finding.evidence.find((e) => e.id === item.id)?.sourceName ?? item.id;
  }
  const ent = finding.entities.find((e) => e.id === item.id);
  if (ent) return ent.name;
  return finding.risks.find((r) => r.id === item.id)?.label ?? item.id;
}

const NO_SIGNALS: SignalRow[] = [];

/** An example's price is its newest made-up close, with no day: it belongs to none. */
function examplePrice(symbol: string): RowPrice | undefined {
  const figure = EXAMPLE_CLOSES[symbol] ? lastCloseFigure(EXAMPLE_CLOSES[symbol]!) : null;
  if (!figure) return undefined;
  const move = figure.lines[0];
  return { value: figure.value, sub: move?.figure, tone: move?.tone === 'up' || move?.tone === 'down' ? move.tone : 'flat' };
}

export function FindingsFeed({ findings, book, statusesUnavailable = false, signals = NO_SIGNALS, mode = 'supabase', lines }: {
  findings?: Finding[];
  book?: BriefingBook;
  /** Saved statuses could not be read, so dismissed findings may be back. */
  statusesUnavailable?: boolean;
  /** Today's scan rows for the names in the findings: where a row's price and move come from. A name with none shows its last close. */
  signals?: SignalRow[];
  mode?: TickerPageMode;
  /** Each name's last 30 days of closes, still being read when the page is drawn. */
  lines?: Promise<ScanLines>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // Live findings projected from notification_events when present; demo fixtures otherwise.
  const isLive = Boolean(findings && findings.length);
  const all = useMemo(() => (isLive ? (findings as Finding[]) : DEMO_FINDINGS), [isLive, findings]);

  const stack = useMemo(() => parseStack(params.get('inv')), [params]);
  const activeFindingId = stack.find((s) => s.type === 'finding')?.id;
  const activeFinding = useMemo(
    () => (activeFindingId ? all.find((f) => f.id === activeFindingId) ?? null : null),
    [activeFindingId, all],
  );

  const setStack = useCallback((next: DrawerStackItem[]) => openInAddress(pathname, next), [pathname]);

  const openFinding = useCallback((id: string) => setStack([{ type: 'finding', id }]), [setStack]);
  const push = useCallback((item: DrawerStackItem) => setStack([...stack, item]), [setStack, stack]);
  const back = useCallback(() => setStack(stack.slice(0, -1)), [setStack, stack]);
  const close = useCallback(() => setStack([]), [setStack]);

  const symbols = useBookSymbols(book);
  const [selection, setSelection] = useState('all');
  const groups = useMemo(
    () =>
      SECTION_ORDER.map((sec) => ({ sec, findings: all.filter((f) => sectionFor(f) === sec) })).filter(
        (g) => g.findings.length > 0,
      ),
    [all],
  );

  const options = [
    {value:'all', label:'All'},
    ...(isLive && symbols.length ? [{value:'mine', label:'My names'}] : []),
    ...groups.map(({sec}) => ({value:sec, label:FEED_SECTION_LABELS[sec]})),
  ];
  const filter = options.some((option) => option.value === selection) ? selection : 'all';
  const visible = groups
    .filter(({sec}) => filter === 'all' || filter === 'mine' || sec === filter)
    .map(({sec, findings: rows}) => ({ sec, findings: filter === 'mine' ? rows.filter((f) => f.symbol && symbols.includes(f.symbol)) : rows }))
    .filter((section) => section.findings.length > 0);

  const shown = visible.flatMap(({ findings: rows }) => rows);
  const bySymbol = useMemo(() => new Map(signals.filter((signal) => !signal.sample).map((signal) => [signal.symbol, signal])), [signals]);
  const closes = useScanLines(lines);
  // An alert can be about a name today's scan does not hold: a holding, or one since taken off the list.
  const others = useRowCloses(isLive ? all.flatMap(({ symbol }) => (symbol && !bySymbol.has(symbol) ? [symbol] : [])) : []);
  // Percent changes on one scale for the rows on screen, as on Today's scan. An example's line is its made-up month.
  const drawn = new Map(
    shown.flatMap(({ symbol }) => {
      const prices = !symbol ? undefined : isLive ? (closes[symbol]?.closes ?? others.rows[symbol]?.line) : EXAMPLE_CLOSES[symbol]?.points.map((point) => point.value);
      return symbol && prices ? [[symbol, percentFromStart(prices)] as const] : [];
    }),
  );
  const range = oneScale([...drawn.values()]);
  const priceFor = (symbol: string | undefined): RowPrice | undefined => {
    if (!symbol) return undefined;
    if (!isLive) return examplePrice(symbol);
    const signal = bySymbol.get(symbol);
    if (!signal) return others.rows[symbol]?.price;
    const move = rowMove(signal, mode);
    return { value: priceText(signal, mode), sub: move?.text, tone: move?.tone ?? 'flat' };
  };
  const priced = isLive && shown.some(({ symbol }) => symbol && priceFor(symbol));

  const beside = useBeside();
  // Beside the list, closing a finding puts the cursor back on its row, wherever a filter has left it.
  const list = useRef<HTMLDivElement>(null);
  const lastOpened = useRef<string | null>(null);
  const shownIds = useRef<string[]>([]);
  shownIds.current = shown.map(({ id }) => id);
  const openId = activeFinding?.id;
  useEffect(() => {
    if (openId) {
      lastOpened.current = openId;
      return;
    }
    if (beside && lastOpened.current) list.current?.querySelectorAll<HTMLButtonElement>('li > button')[shownIds.current.indexOf(lastOpened.current)]?.focus({ preventScroll: true });
    lastOpened.current = null;
  }, [openId, beside]);
  const titledStack = useMemo(() => stack.map((item) => ({ ...item, title: deriveTitle(activeFinding, item) })), [stack, activeFinding]);

  const opened = (
    <InvestigationDrawerStack
      finding={activeFinding}
      stack={titledStack}
      onPush={push}
      onBack={back}
      onClose={close}
      enableLifecycle={isLive}
      example={!isLive}
      signal={activeFinding?.symbol ? bySymbol.get(activeFinding.symbol) : undefined}
      mode={mode}
      beside={beside}
      onLifecycleChange={() => {
        close();
        router.refresh();
      }}
    />
  );

  return (
    <div className="pb-28 xl:pb-6">
      {/* On a laptop the opened finding is a column beside the list; on a phone it is a sheet over it. */}
      <Beside opened={beside && activeFinding ? opened : null}>
        <div className="space-y-4">
          {/* Examples come first on the screen, so nothing here reads as found for this person. */}
          {!isLive && (
            <Notice
              kind="caution"
              icon={FlaskConical}
              headline="Example findings"
              lines={['Lyra has not written real findings for you yet.', 'These show the shape.']}
            />
          )}
          {isLive && statusesUnavailable && (
            <Notice
              kind="caution"
              headline="Your saved statuses could not be loaded"
              lines={['Findings you dismissed or set a status on may show here as new.', 'Reload in a minute.']}
            />
          )}
          {/* The reader's own findings lead with their count; it does not follow the chips. */}
          {isLive ? <NewestFinding findings={all} symbols={symbols} /> : null}
          <Chips label="Findings" value={filter} options={options} onChange={setSelection} />
          {!visible.length && <p role="status" className="text-sub text-ink-2">No findings for your names in this read.</p>}
          {/* One list, as the drawing has it, in the groups' order: a chip above picks one group. */}
          {shown.length ? (
            <div ref={list}>
              <LinedList title={`${shown.length} ${shown.length === 1 ? 'finding' : 'findings'}`} lines={shown.some(({ symbol }) => symbol)} drawn={drawn.size > 0} range={range}>
                {shown.map((f) => (
                  <FindingCard
                    key={f.id}
                    finding={f}
                    onOpen={openFinding}
                    sample={!isLive}
                    company={f.symbol ? bySymbol.get(f.symbol)?.companyName : undefined}
                    price={priceFor(f.symbol)}
                    picked={beside && f.id === activeFinding?.id}
                    spark={f.symbol ? <LineRoom values={drawn.get(f.symbol)} range={range} /> : undefined}
                  />
                ))}
              </LinedList>
            </div>
          ) : null}
          {/* The drawing's foot line. A reader's own findings come from their alerts and the prices from Yahoo Finance; the examples come from nowhere real. */}
          <SourceLine words={isLive ? (priced ? ['Built from your alerts.', 'Prices: Yahoo Finance.'].join(' ') : 'Built from your alerts') : 'Examples written by hand'} />
        </div>
      </Beside>
      {beside ? null : opened}
    </div>
  );
}
