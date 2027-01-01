'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { File as FileIcon } from 'lucide-react';
import { buildInvestigationGraph, supplyLinks, UNVERIFIED, type GraphEdge, type GraphNode } from '@/lib/findings/graph';
import { notYetSupplied, stageWords, supplyVerb } from '@/lib/findings/supply-stage';
import { byLinks, linkedTo, nameOnMap } from '@/lib/findings/map-layout';
import { EXAMPLE_CLOSES } from '@/lib/findings/demo-findings';
import type { DrawerStackItem, DrawerType, Entity, Finding } from '@/lib/findings/types';
import { openInAddress, parseStack } from '@/lib/findings/stack';
import { RetryPrices } from '@/components/radar/RetryPrices';
import { Action, EmptyState, ListCard, PlainRow, SourceLine, TickerRow } from '@/components/ScreenKit';
import { Chips, OpeningRow, PageHeader } from '@/components/ScreenKitForms';
import { LogoTile } from '@/components/LogoTile';
import { ClosesPrice, lastCloseFigure, PriceCard } from '@/components/radar/OpenedPrice';
import { useRowCloses } from '@/components/radar/useRowCloses';
import { pricesNotRead } from '@/components/supply-chain/TightestCompanies';
import { useKeptChoice } from '@/components/use-kept-choice';
import { examplePrice } from './example-price';
import { InvestigationDrawerStack } from './InvestigationDrawerStack';
import { KIND, KIND_ORDER, KindDot, NameMap } from './NameMap';

/**
 * The connections map as explore-graph-v3.html draws it: one map of every name across the findings, so a reader
 * sees which names share a bottleneck, a theme or a buyer. A tap on the map puts that name under it, or beside it on
 * a laptop, with its price where it is a company; its row opens the name on its own screen, with its price line and a
 * row for each link. A link opens the investigation drawer, where its evidence is. What is open is in the address
 * (?inv=), so it can be shared and survives a reload.
 */

/** How many other companies are listed by the map. Every name is in the list under them. */
const ALSO = 5;

function drawerTypeForEntity(type: Entity['type']): DrawerType {
  if (type === 'company') return 'company';
  if (type === 'theme') return 'theme';
  if (type === 'supply_chain_node') return 'supply_chain_node';
  if (type === 'investor') return 'investor';
  return 'company';
}

/** Joins a list as a sentence does: "a theme, a bottleneck and an agency". */
const listed = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0] ?? '');

/** What a name links to, by kind: "a theme, a bottleneck and an agency", "3 companies and a theme". */
function kindsOf(links: GraphNode[]): string {
  return listed(
    KIND_ORDER.flatMap((type) => {
      const count = links.filter((node) => node.type === type).length;
      const one = KIND[type].one.toLowerCase();
      if (!count) return [];
      return [count > 1 ? `${count} ${KIND[type].many.toLowerCase()}` : `${/^[aeiou]/.test(one) ? 'an' : 'a'} ${one}`];
    }),
  );
}

/**
 * A name's links in words, which way each supply runs: "Linked to AI. Supplies Foundries. Supplied by Example Co (no
 * source, unverified)." A name linked for another reason as well is said once, by its supply.
 */
function linksInWords(id: string, nodes: GraphNode[], edges: GraphEdge[]): string {
  const near = linkedTo(id, nodes, edges);
  if (near.length === 0) return 'No links yet.';
  const supply = supplyLinks(id, edges);
  // A supply still to come has its own lead, so a deal is never listed with a delivery.
  const named = (way: 'supplies' | 'supplied-by', toCome = false) =>
    near.flatMap((node) => {
      const link = supply.find((each) => each.id === node.id && each.way === way && notYetSupplied(each.step?.stage) === toCome);
      if (!link) return [];
      const note = !link.sourced ? UNVERIFIED : link.step ? stageWords(link.step) : null;
      return [note ? `${node.name} (${lowerFirst(note)})` : node.name];
    });
  const others = near.filter((node) => !supply.some((each) => each.id === node.id)).map((node) => node.name);
  return ([['Linked to', others], ['Supplies', named('supplies')], ['Supplied by', named('supplied-by')], ['To supply', named('supplies', true)], ['To be supplied by', named('supplied-by', true)]] as const)
    .filter(([, names]) => names.length > 0)
    .map(([lead, names]) => `${lead} ${listed([...names])}.`)
    .join(' ');
}

/** "7 names", "1 name". */
const counted = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

const lowerFirst = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

const upperFirst = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** A company's ticker. Any other kind's `ref` is an id, which a reader never sees. */
const tickerOf = (node: GraphNode) => (node.type === 'company' ? node.ref : undefined);

/** "12 Dec", the Sydney day of the newest finding the map counts; null when none carries a time. */
export function newestFindingDay(findings: Finding[]): string | null {
  const newest = findings.map((finding) => Date.parse(finding.createdAt)).filter((at) => Number.isFinite(at)).sort((a, b) => a - b).pop();
  return newest === undefined ? null : new Date(newest).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Sydney' });
}

export function InvestigationGraph({ findings, industries = {} }: {
  findings?: Finding[];
  /** Industry by ticker, from the scan list, for a company's second line. */
  industries?: Record<string, string>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // With no findings yet it is the example map, which says so on every screen.
  const isLive = Boolean(findings?.length);
  const graph = useMemo(() => {
    const result = buildInvestigationGraph(isLive ? findings : undefined);
    // Resolve names on the whole map before filtering. An entity ID is a label here, never a price symbol.
    const counts = new Map<string, number>();
    for (const node of result.nodes) {
      if (node.type === 'company' && !node.ref) counts.set(node.name, (counts.get(node.name) ?? 0) + 1);
    }
    const nodes = result.nodes.map((node) =>
      node.type === 'company' && !node.ref && (counts.get(node.name) ?? 0) > 1
        ? { ...node, name: `${node.name} (${node.id})` }
        : node,
    );
    // The drawer resolves entities from the merged finding, not graph.nodes. Carry the same
    // display names through by ID so its breadcrumb and inner heading identify the opened name.
    const names = new Map(nodes.map((node) => [node.id, node.name]));
    const merged = {
      ...result.merged,
      entities: result.merged.entities.map((entity) => ({ ...entity, name: names.get(entity.id) ?? entity.name })),
    };
    return { ...result, nodes, merged };
  }, [findings, isLive]);
  // Kept with the page's place in history, so Back from a company's page finds the kind chosen and the name tapped as
  // they were left. An opened name is an entry of its own: the choices are put on it on the next draw. A kept kind or
  // name counts only while it is on the map.
  const [kind, setKind] = useKeptChoice<string>('graph.kind', 'all', (kept) => (kept === 'all' ? 'all' : graph.nodes.find((node) => node.type === kept)?.type));
  const [picked, setPicked] = useKeptChoice<string | null>('graph.picked', null, (kept) => (kept === null ? null : graph.nodes.find((node) => node.id === kept)?.id));

  const inv = params.get('inv');
  const stack = useMemo(() => parseStack(inv), [inv]);
  const opened = stack.length ? graph.nodes.find((node) => node.id === stack[0].id) : undefined;
  // The opened name is the page; anything past it is a layer of the drawer.
  const layers = opened ? stack.slice(1) : stack;

  const toTop = useRef(false);
  const go = useCallback(
    (next: DrawerStackItem[], scroll = false) => {
      toTop.current = scroll;
      openInAddress(pathname, next);
    },
    [pathname],
  );
  // Once the address has changed and the new screen is drawn, never on a redraw before it: the old one must not jump.
  useLayoutEffect(() => {
    if (!toTop.current) return;
    toTop.current = false;
    // At once: the page's own smooth scrolling would slide the new screen up from where the reader was.
    document.documentElement.scrollTo?.({ top: 0, behavior: 'instant' });
  }, [inv]);
  const push = useCallback((item: DrawerStackItem) => go([...stack, item]), [go, stack]);
  const back = useCallback(() => go(stack.slice(0, -1)), [go, stack]);
  const close = useCallback(() => go(opened ? stack.slice(0, 1) : []), [go, opened, stack]);
  const itemFor = (node: GraphNode): DrawerStackItem => ({ type: drawerTypeForEntity(node.type), id: node.id, title: node.name });
  const open = (node: GraphNode) => {
    setPicked(node.id);
    go([itemFor(node)], true);
  };

  // The drawer's breadcrumb reads names, not ids.
  const titled = useMemo(
    () =>
      layers.map((item) => {
        const entity = graph.merged.entities.find((e) => e.id === item.id);
        const evidence = graph.merged.evidence.find((e) => e.id === item.id);
        return { ...item, title: entity?.name ?? evidence?.sourceName ?? item.id };
      }),
    [layers, graph.merged],
  );

  // One read for every company on the map, so a tap never waits for one. An opened name reads its own.
  const tickers = useMemo(() => (isLive ? graph.nodes.flatMap((node) => tickerOf(node) ?? []) : []), [graph, isLive]);
  const closes = useRowCloses(opened ? [] : tickers);
  const priceOf = (ticker: string) => (isLive ? closes.rows[ticker]?.price : examplePrice(ticker));

  // An opened name takes the page's place, so focus goes to its top, where the row that opened it is gone.
  // Not when a shared link opens the drawer over it as well: the drawer keeps the focus.
  const screen = useRef<HTMLDivElement>(null);
  const openedId = opened?.id;
  useEffect(() => {
    if (openedId && !screen.current?.querySelector('[role="dialog"]')) screen.current?.focus({ preventScroll: true });
  }, [openedId]);

  const newestDay = isLive ? newestFindingDay(findings ?? []) : null;
  const example = isLive ? undefined : 'Example';
  const drawer = <InvestigationDrawerStack finding={graph.merged} stack={titled} onPush={push} onBack={back} onClose={close} mapLink={false} example={!isLive} />;
  /** Where the page is from, said once at its foot. The example's prices are made up, so they are nobody's. */
  const drawnFrom = (priced: boolean) =>
    isLive ? ['Drawn from your findings', newestDay ? `Newest finding ${newestDay}` : '', priced ? 'Prices: Yahoo Finance' : ''].filter(Boolean).join(' · ') : 'Drawn from example findings, with made-up prices';
  /** A name's industry, or its kind where Lyra holds none. */
  const about = (node: GraphNode) => industries[tickerOf(node) ?? ''] ?? KIND[node.type].one;

  if (opened) {
    // In the order the map's card says them: "A theme, a bottleneck and an agency".
    const links = linkedTo(opened.id, graph.nodes, graph.edges).sort((a, b) => KIND_ORDER.indexOf(a.type) - KIND_ORDER.indexOf(b.type));
    const evidence = graph.merged.evidence.filter((item) => item.linkedEntityIds.includes(opened.id));
    const ticker = tickerOf(opened);
    const madeUp = !isLive && ticker ? EXAMPLE_CLOSES[ticker] : undefined;
    const supply = supplyLinks(opened.id, graph.edges);
    /** Which way a supply runs, read after the row's own name, and whether a record stands behind it. */
    const supplyWords = (node: GraphNode) =>
      supply.filter((link) => link.id === node.id).flatMap(({ way, sourced, step }) => {
        // The row is the other name, so its way is the opposite of the opened name's.
        const verb = supplyVerb(way === 'supplies' ? 'supplied-by' : 'supplies', step?.stage).replace(/^is supplied by$/, 'supplied by');
        return [`${verb} ${opened.name}`, !sourced ? lowerFirst(UNVERIFIED) : step ? lowerFirst(stageWords(step)) : ''];
      });
    /** "Bottleneck · shared with Example Imaging Co": the other companies on the same link. */
    const linkWords = (node: GraphNode) => {
      if (node.type === 'company') return [tickerOf(node), about(node), ...supplyWords(node)].filter((word) => word && word !== node.name).join(' · ');
      const others = linkedTo(node.id, graph.nodes, graph.edges).filter((other) => other.type === 'company' && other.id !== opened.id).map((other) => other.name);
      const named = others.length > 3 ? [...others.slice(0, 2), `${others.length - 2} more`] : others;
      return [KIND[node.type].one, named.length ? `shared with ${listed(named)}` : '', ...supplyWords(node)].filter(Boolean).join(' · ');
    };
    return (
      <div ref={screen} tabIndex={-1} className="mx-auto max-w-3xl space-y-[12px] outline-none">
        <PageHeader
          title={opened.name}
          sub={[ticker !== opened.name ? ticker : '', about(opened)].filter(Boolean).join(' · ')}
          mark={ticker ? <LogoTile symbol={ticker} name={opened.name} /> : undefined}
          tag={example}
          onBack={() => go([], true)}
        />
        {madeUp ? (
          <PriceCard symbol={ticker!} figure={{ ...lastCloseFigure(madeUp)!, label: 'Price' }} closes={{ kind: 'read', series: madeUp }} source="Made-up closes, for the example" />
        ) : isLive && ticker ? (
          <ClosesPrice key={ticker} symbol={ticker} />
        ) : null}
        <ListCard
          label={`What ${opened.name} links to`}
          title={links.length ? counted(links.length, 'link') : 'No links yet'}
          sub={links.length ? 'Each comes from a finding; open one for its evidence' : undefined}
        >
          {links.map((node) => (
            <PlainRow key={node.id} tall lead={<KindDot type={node.type} />} name={node.name} second={linkWords(node)} onClick={() => push(itemFor(node))} chevron />
          ))}
        </ListCard>
        {/* An example's ticker is made up, so there is no page to open. */}
        {isLive && ticker ? (
          // A tap, not a link: a link would send the name in a web address before the reader chose it.
          <Action wide onClick={() => router.push(`/tickers/${ticker}`)}>{`Open ${ticker}`}</Action>
        ) : null}
        {/* Not in the drawing: what Lyra holds on the name itself, one tap deeper. */}
        {opened.summary || opened.facts?.length || evidence.length ? (
          <ListCard label={`More about ${opened.name}`}>
            {opened.summary || opened.facts?.length ? (
              <OpeningRow name="In short">
                {opened.summary ? <p>{opened.summary}</p> : null}
                {opened.facts?.map((fact) => (
                  <p key={fact.label} className="mt-1">
                    <span className="font-semibold text-ink">{fact.label}: </span>
                    {fact.value}
                  </p>
                ))}
              </OpeningRow>
            ) : null}
            {evidence.length ? (
              <OpeningRow name="Evidence" second={counted(evidence.length, 'record')}>
                <ul>
                  {evidence.map((item) => (
                    <PlainRow key={item.id} name={item.sourceName} second={`${upperFirst(item.confidence)} confidence`} onClick={() => push({ type: 'evidence', id: item.id, title: item.sourceName })} chevron />
                  ))}
                </ul>
              </OpeningRow>
            ) : null}
          </ListCard>
        ) : null}
        <SourceLine source={drawnFrom(Boolean(isLive && ticker))} />
        {drawer}
      </div>
    );
  }

  // Two names can be linked twice, for two reasons: that is one link between them, as a name's own count has it.
  const pairs = new Set(graph.edges.filter(({ from, to }) => from !== to).map(({ from, to }) => [from, to].sort().join(' '))).size;
  if (pairs === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-[12px]">
        <PageHeader title="Connections map" sub="How the names connect" backFallback="/" />
        <div className="terminal-panel rounded-panel">
          <EmptyState icon={FileIcon} group="research" line="No links found yet" action={<Action quiet href="/findings">Open Findings</Action>} />
        </div>
        {drawer}
      </div>
    );
  }

  const ranked = [...graph.nodes].sort(byLinks);
  const kinds = KIND_ORDER.filter((type) => ranked.some((node) => node.type === type));
  const inKind = ranked.filter((node) => kind === 'all' || node.type === kind);
  // Until a name is tapped it is the most linked one, as drawn.
  const selected = inKind.find((node) => node.id === picked) ?? inKind[0] ?? ranked[0];
  const links = linkedTo(selected.id, graph.nodes, graph.edges);
  const others = ranked.filter((node) => tickerOf(node) && node.id !== selected.id);
  /** A company's row: its price and that day's move, where they are read. */
  const companyRow = (node: GraphNode, ticker: string) => {
    const price = priceOf(ticker);
    return (
      <TickerRow key={node.id} symbol={ticker} company={node.name !== ticker ? node.name : about(node)} value={price?.value} sub={price?.sub} subTone={price?.tone ?? 'flat'} onOpen={() => open(node)} />
    );
  };
  const symbol = tickerOf(selected);

  return (
    <div className="space-y-[12px]">
      <PageHeader title="Connections map" sub="How the names connect" tag={example} backFallback="/" />
      {/* The chips stay above the map: a large map is drawn again at a new height when a chip is picked, and chips under
          it would move from under the finger. */}
      <Chips
        label="Show names by kind"
        value={kind}
        onChange={(next) => {
          setKind(next);
          setPicked(null);
        }}
        options={[{ value: 'all', label: `All ${ranked.length}` }, ...kinds.map((type) => ({ value: type as string, label: KIND[type].many }))]}
      />
      <div className="grid gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]">
        <section aria-label="The map" className="terminal-panel min-w-0 rounded-panel px-[16px] pb-[12px] pt-[12px]" data-graph-card>
          <h2 className="text-body font-[650] text-ink">{`${counted(ranked.length, 'name')}, ${counted(pairs, 'link')}`}</h2>
          <p className="pb-[12px] text-xs text-ink-3">Tap a name to see what it touches</p>
          <NameMap
            graph={graph}
            kind={kind}
            selected={selected}
            onSelect={(node) => {
              // A faded name can still be tapped: the chips go back to All so it is not hidden by its own choice.
              if (kind !== 'all' && node.type !== kind) setKind('all');
              setPicked(node.id);
            }}
          />
        </section>
        <div className="min-w-0 space-y-[12px]">
          <ListCard label="Selected name" title={links.length ? `${nameOnMap(selected)} touches ${links.length}` : `${nameOnMap(selected)} has no links yet`} sub={links.length ? upperFirst(kindsOf(links)) : undefined}>
            {symbol ? companyRow(selected, symbol) : <PlainRow icon={KIND[selected.type].icon} group="research" name={selected.name} second={KIND[selected.type].one} onClick={() => open(selected)} chevron />}
          </ListCard>
          {others.length > 0 ? (
            <ListCard title="Also on this map" sub={others.length > ALSO ? `${ALSO} of ${others.length} companies, the most linked first` : undefined}>
              {others.slice(0, ALSO).map((node) => companyRow(node, tickerOf(node)!))}
            </ListCard>
          ) : null}
          {/* Not in the drawing: every name in words, one tap deeper, for a map too large to show whole. */}
          <ListCard label="Every name">
            <OpeningRow name="Every name" second={inKind.length === 1 ? '1 name' : `${inKind.length} names, the most linked first`}>
              <ul aria-label="Every name on the map">
                {inKind.map((node) => {
                  const ref = tickerOf(node);
                  return (
                    <PlainRow
                      key={node.id}
                      name={ref && ref !== node.name ? `${node.name} (${ref})` : node.name}
                      second={`${KIND[node.type].one}. ${linksInWords(node.id, graph.nodes, graph.edges)}`}
                      onClick={() => open(node)}
                      chevron
                    />
                  );
                })}
              </ul>
            </OpeningRow>
          </ListCard>
          {isLive && closes.status === 'failed' ? <p role="status" className="text-xs text-ink-3">{pricesNotRead(tickers.some((ticker) => closes.rows[ticker]))}</p> : null}
          {isLive ? <RetryPrices again={closes.again} /> : null}
          <SourceLine source={drawnFrom(tickers.some((ticker) => closes.rows[ticker]))} />
        </div>
      </div>
      {drawer}
    </div>
  );
}
