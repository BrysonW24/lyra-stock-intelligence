'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Globe, Landmark, Newspaper, ScrollText, TrendingUp, type LucideIcon } from 'lucide-react';
import { OpeningRow } from '@/components/ScreenKitForms';
import { Action, ICON, IconTile, ListCard, PlainRow, type TileGroup } from '@/components/ScreenKit';
import { OPENED_COLUMN } from '@/components/radar/Beside';
import { ClosesPrice, lastCloseFigure, OpenedPrice, PriceCard } from '@/components/radar/OpenedPrice';
import { companyWords, findingDay, foundWords, markedDay, StateTag } from './FindingCard';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';
import { DataLabel } from '@/components/phone/DataLabel';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { containFocus, giveFocusBack, holdPageStill, isTopDialog, registerDialog } from '@/lib/focus-trap';
import { openLauncher } from '@/lib/launcher-events';
import { askOnRecord } from '@/components/chat/card-questions';
import { STATE_WORD, type DrawerStackItem, type EvidenceSourceType, type Finding, type FindingState } from '@/lib/findings/types';
import { loadAi } from '@/lib/account';
import { EXAMPLE_CLOSES } from '@/lib/findings/demo-findings';
import { UNVERIFIED } from '@/lib/findings/graph';
import { furthest, stageWords, supplyVerb } from '@/lib/findings/supply-stage';
import { writtenDay } from '@/lib/local-day';
import type { TickerPageMode } from '@/lib/ticker-screen';
import type { SignalRow } from '@/types/scanner';
import { buildAllowedMetrics, buildDefaultGenUIView, type GenUIView } from '@/lib/findings/default-view';

/**
 * The nested investigation drawer. Renders the TOP item of the stack as a right-side panel
 * (desktop) / full-screen sheet (mobile), with a breadcrumb of the whole stack and back/close.
 * Every evidence item, entity and source record is clickable and pushes the next layer:
 *   finding -> evidence -> source record -> entity -> (connected pattern)
 * Deterministic data only; the "what it does not prove" line is always shown - this is trusted
 * investigation, not hype.
 */

interface Props {
  finding: Finding | null;
  stack: DrawerStackItem[];
  onPush: (item: DrawerStackItem) => void;
  onBack: () => void;
  onClose: () => void;
  /** Live findings only: show the promote/dismiss lifecycle controls (writes to /api/findings/lifecycle). */
  enableLifecycle?: boolean;
  /** Called after a successful lifecycle write so the caller can refresh + close. */
  onLifecycleChange?: () => void;
  /** The opened finding links to the connections map; the map itself turns that off. */
  mapLink?: boolean;
  /**
   * A made-up example, not a finding for this reader. Every layer says so at its top, since a ?inv=
   * link opens a layer with no list (and no list notice) behind it.
   */
  example?: boolean;
  /** Today's scan row for the finding's name, for its price and move. Without one the newest close leads. */
  signal?: SignalRow;
  mode?: TickerPageMode;
  /** On a laptop the finding is a column beside the list, not a sheet over it: the list stays in use, so nothing is held or trapped. */
  beside?: boolean;
}

const confidenceTone: Record<string, string> = { high: 'text-positive', medium: 'text-accent', low: 'text-ink-3' };

export function InvestigationDrawerStack({ finding, stack, onPush, onBack, onClose, enableLifecycle, onLifecycleChange, mapLink = true, example = false, signal, mode = 'supabase', beside = false }: Props) {
  const isOpen = stack.length > 0 && Boolean(finding);
  const asideRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const depthRef = useRef(stack.length);
  depthRef.current = stack.length;

  // Dialog lifecycle: focus in on open + restore on close (aria-modal demands it),
  // register in the dialog stack, lock the page scroll behind. Keyed on [isOpen] only
  // so pushing deeper into the stack cannot re-capture the restore target.
  useEffect(() => {
    if (!isOpen || beside) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const panel = asideRef.current;
    const unregister = panel ? registerDialog(panel) : undefined;
    const letGo = holdPageStill();
    return () => {
      giveFocusBack(panel, previousFocus);
      unregister?.();
      letGo();
    };
  }, [isOpen, beside]);

  // Beside the list each finding, and each layer of one, starts at its top with the cursor on its way back. The list
  // takes the cursor again when the finding closes (FindingsFeed).
  const layer = stack.map((item) => `${item.type}:${item.id}`).join('~');
  useEffect(() => {
    if (!isOpen || !beside) return;
    if (asideRef.current) asideRef.current.scrollTop = 0;
    closeBtnRef.current?.focus({ preventScroll: true });
  }, [isOpen, beside, layer]);

  // Esc mirrors the on-screen Back affordance: pop one level while deep in an
  // investigation, close only from the top level. Tab stays contained.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      // Ask or Feedback can be open over this drawer: Escape is theirs then.
      // Beside the list it is no dialog, so Escape is any open one's first.
      if (e.key === 'Escape' && (beside ? !document.querySelector('[aria-modal="true"]') : !asideRef.current || isTopDialog(asideRef.current))) {
        if (depthRef.current > 1) onBack();
        else onClose();
      }
      if (!beside) containFocus(asideRef.current, e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, beside, onBack, onClose]);

  if (stack.length === 0 || !finding) return null;
  const top = stack[stack.length - 1];
  // An example's day is made up, so only a reader's own finding says when it was found.
  const about = companyWords(finding, signal?.companyName);
  const found = !example && finding.createdAt ? `Found ${findingDay(finding.createdAt)}` : null;

  const panel = (
    <aside
      ref={asideRef}
      role={beside ? 'region' : 'dialog'}
      data-follows-text={beside ? undefined : ''}
      aria-modal={beside ? undefined : true}
      aria-label="Investigation detail"
      className={beside ? OPENED_COLUMN : 'flex h-full w-full max-w-xl flex-col border-l border-line bg-ground shadow-2xl md:w-[34rem]'}
      style={beside ? undefined : { paddingBottom: 'env(safe-area-inset-bottom)', paddingRight: 'env(safe-area-inset-right)' }}
    >
      {/* An opened finding heads as explore-findings-v3.html draws it: back to the list, the name it is about and
          its status. One about no one company leads with what was found. A layer deeper keeps the breadcrumb, with
          Back one layer and Close. */}
      {stack.length === 1 && top.type === 'finding' ? (
        <div className="flex items-center gap-2 border-b border-line px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button ref={closeBtnRef} type="button" onClick={onClose} aria-label="Back" className="grid h-11 w-11 shrink-0 place-items-center text-ink-2 hover:text-ink">
            <ChevronLeft aria-hidden size={ICON.body} strokeWidth={ICON.stroke} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pr-1">
              <h2 className="min-w-0 break-words text-title font-bold leading-tight tracking-[-0.01em] text-ink">{finding.symbol ?? finding.title}</h2>
              <StateTag state={finding.state} />
            </div>
            {about || found ? (
              <p className="break-words text-sm text-ink-3">
                {about ? <span>{about}</span> : null}
                {about && found ? ' · ' : null}
                {found ? <span className="whitespace-nowrap">{found}</span> : null}
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 border-b border-line px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          {stack.length > 1 && (
            <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-0.5 rounded-cell px-2 text-xs text-ink-2 hover:text-ink">
              <ChevronLeft aria-hidden size={16} /> Back
            </button>
          )}
          <nav data-whole-line className="min-w-0 flex-1 truncate text-xs text-ink-3">
            {stack.map((item, i) => (
              <span key={`${item.type}:${item.id}:${i}`}>
                {i > 0 && <span className="px-1 text-line-hair">/</span>}
                <span className={i === stack.length - 1 ? 'text-ink-2' : ''}>{item.title || item.id}</span>
              </span>
            ))}
          </nav>
          <button ref={closeBtnRef} type="button" onClick={onClose} className="inline-flex min-h-11 items-center rounded-cell px-2 text-xs text-ink-2 hover:text-ink">
            Close
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {example && <DataLabel kind="example" phrase="A made-up example, not a finding for you." />}
        {top.type === 'finding' && (
          <FindingBody finding={finding} onPush={onPush} enableLifecycle={enableLifecycle} onLifecycleChange={onLifecycleChange} mapLink={mapLink} example={example} signal={signal} mode={mode} />
        )}
        {top.type === 'evidence' && <EvidenceBody finding={finding} evidenceId={top.id} onPush={onPush} />}
        {top.type === 'source_record' && <SourceRecordBody finding={finding} evidenceId={top.id} />}
        {(top.type === 'company' || top.type === 'theme' || top.type === 'supply_chain_node' || top.type === 'investor') && (
          <EntityBody finding={finding} entityId={top.id} onPush={onPush} />
        )}
        {top.type === 'risk' && <RiskBody finding={finding} riskId={top.id} />}
        {top.type === 'genui' && <GenUIBody finding={finding} example={example} onPush={onPush} />}
      </div>
    </aside>
  );
  if (beside) return panel;
  return (
    // !m-0: a spaced column around the drawer (space-y) would give it a top margin, and the page would show above its head.
    <div className="fixed inset-0 z-50 !m-0 flex">
      <div className="flex-1 bg-black/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
      {panel}
    </div>
  );
}

// ---- Finding ------------------------------------------------------------------------------

const DATE_NOT_KNOWN = 'Date not known';

/** "11 Dec" from an ISO date, or the text as given when it is not one. */
const shortDay = (iso: string): string => (iso ? findingDay(iso) : DATE_NOT_KNOWN);

/** The same credit follows the saved score into the generated view, even when opened by a direct link. */
const scoreCredit = (finding: Finding) => `${finding.type === 'scanner_signal' ? "Lyra's scan" : 'Lyra'}, ${finding.createdAt ? shortDay(finding.createdAt) : 'day not known'}`;

/** Each kind of evidence as a tile, as explore-findings.html draws them: a record in Research's colour, a reading of the market in Discover's. */
const EVIDENCE_TILE: Record<EvidenceSourceType, { icon: LucideIcon; group: TileGroup }> = {
  government_contract: { icon: ScrollText, group: 'research' },
  filing: { icon: ScrollText, group: 'research' },
  patent: { icon: ScrollText, group: 'research' },
  news: { icon: Newspaper, group: 'research' },
  scanner_signal: { icon: TrendingUp, group: 'discover' },
  theme_score: { icon: Globe, group: 'discover' },
  investor_holding: { icon: Landmark, group: 'discover' },
};

/**
 * An opened finding, top to bottom as explore-findings-v3.html draws it: its price over daily closes with a dot on the
 * day of the evidence, the evidence with the score as its last row (each piece opens its own layer), what could be
 * wrong (the finding's own risks, each opening its layer), the connections map and Open. The summary, why it surfaced, the six-part score, the timeline and the actions
 * wait one tap deeper, a closed row each.
 */
function FindingBody({
  finding,
  onPush,
  enableLifecycle,
  onLifecycleChange,
  mapLink = true,
  example = false,
  signal,
  mode,
}: {
  finding: Finding;
  onPush: (i: DrawerStackItem) => void;
  enableLifecycle?: boolean;
  onLifecycleChange?: () => void;
  mapLink?: boolean;
  example?: boolean;
  signal?: SignalRow;
  mode: TickerPageMode;
}) {
  const s = finding.scores;
  const day = markedDay(finding);
  const madeUp = example && finding.symbol ? EXAMPLE_CLOSES[finding.symbol] : undefined;

  return (
    <div className="space-y-[16px]">
      {madeUp ? (
        <PriceCard symbol={finding.symbol!} figure={{ ...lastCloseFigure(madeUp)!, label: 'Price' }} closes={{ kind: 'read', series: madeUp }} day={day} source="Made-up closes, for the example" />
      ) : example || !finding.symbol ? null : signal ? (
        <OpenedPrice signal={signal} mode={mode} example={false} day={day} />
      ) : (
        <ClosesPrice symbol={finding.symbol} day={day} />
      )}

      {(finding.evidence.length > 0 || s.total !== 0) && (
        // What was found, in full, since the page's own title is the name it is about.
        <ListCard title="Evidence" sub={finding.symbol ? foundWords(finding) : undefined}>
          {finding.evidence.map((ev) => {
            const tile = EVIDENCE_TILE[ev.sourceType] ?? EVIDENCE_TILE.filing;
            return (
              <li key={ev.id} className="border-b border-line last:border-b-0">
                <button
                  type="button"
                  onClick={() => onPush({ type: 'evidence', id: ev.id, title: ev.sourceName })}
                  className="flex min-h-[52px] w-full items-center gap-3 py-1.5 text-left"
                >
                  <IconTile icon={tile.icon} group={tile.group} row />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[16px] font-semibold leading-6 text-ink">{ev.summary}</span>
                    <span className="mt-0.5 block break-words text-xs text-ink-3">{ev.sourceName} · {ev.writtenDay && ev.eventDate ? `written ${shortDay(ev.eventDate)}` : shortDay(ev.eventDate)}</span>
                  </span>
                  <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
                </button>
              </li>
            );
          })}
          {/* A finding that was not rated has no score to show here; The scores, below, says NR. */}
          {s.total !== 0 ? (
            <PlainRow
              name="Score"
              second={example ? undefined : scoreCredit(finding)}
              value={String(s.total)}
            />
          ) : null}
        </ListCard>
      )}
      {/* A reader's own finding carries the scan's score; an example's is made up, of no name. */}
      {!example && s.total !== 0 && <ScoreLabel />}

      {finding.risks.length > 0 && (
        <ListCard title="What could be wrong">
          {finding.risks.map((r) => (
            <li key={r.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => onPush({ type: 'risk', id: r.id, title: r.label })}
                className="flex min-h-11 w-full items-center gap-3 py-1.5 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold text-ink">{r.label}</span>
                  <span className="mt-0.5 block break-words text-xs text-ink-3">{r.detail}</span>
                </span>
                <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
              </button>
            </li>
          ))}
        </ListCard>
      )}

      <div className="space-y-2">
        {mapLink && (
          <Action quiet wide href="/graph">
            Open the connections map
          </Action>
        )}
        {/* An example's ticker is made up, so there is no page to open. */}
        {finding.symbol && !example && (
          <Action wide href={`/tickers/${finding.symbol}`}>
            Open {finding.symbol}
          </Action>
        )}
      </div>

      {/* Not in the render: the rest of what Lyra holds about the finding, one tap deeper. */}
      <ListCard label="More about this finding">
        {finding.summary ? (
          <OpeningRow name="In short">
            <p className="text-sub leading-relaxed text-ink-2">{finding.summary}</p>
          </OpeningRow>
        ) : null}
        {finding.whySurfaced.length > 0 ? (
          <OpeningRow name="Why it surfaced">
            <ol className="space-y-1">
              {finding.whySurfaced.map((w, i) => (
                <li key={i} className="text-sub leading-relaxed text-ink-2">
                  <span className="text-blue-focus">{i + 1}.</span> {w}
                </li>
              ))}
            </ol>
          </OpeningRow>
        ) : null}
        <OpeningRow name="The scores">
          <div data-stack className="grid grid-cols-3 gap-1.5">
            {([['Total', s.total], ['Government', s.government], ['Technical', s.technical], ['Volume', s.volume], ['Theme fit', s.themeFit], ['Risk penalty', s.riskPenalty]] as [string, number | undefined][])
              .filter(([, v]) => typeof v === 'number')
              .map(([label, v]) => (
                <div key={label} className="rounded-cell bg-well p-1.5">
                  <p className="text-xs text-ink-3">{label}</p>
                  <p className="numeric font-mono text-sm font-semibold tabular-nums text-ink">{label === 'Total' && v === 0 ? 'NR' : v}</p>
                </div>
              ))}
          </div>
        </OpeningRow>
        {finding.timeline.length > 0 ? (
          <OpeningRow name="Timeline" second={`${finding.timeline.length} ${finding.timeline.length === 1 ? 'event' : 'events'}`}>
            <ol className="space-y-2 border-l border-line pl-3">
              {finding.timeline.map((t, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[15px] top-1 h-1.5 w-1.5 rounded-full bg-blue-focus" />
                  <p className="text-xs text-ink-3">{shortDay(t.date)}</p>
                  <p className={`text-sub ${t.stateChange ? 'text-positive' : 'text-ink-2'}`}>{t.label}</p>
                </li>
              ))}
            </ol>
          </OpeningRow>
        ) : null}
        <OpeningRow name="Actions" second={enableLifecycle ? 'Set its status, or research it further' : 'Research it further'}>
          <div className="space-y-3">
            {enableLifecycle && <LifecycleControls finding={finding} onChange={onLifecycleChange} />}
            <div>
              {finding.actions.some((a) => a.href) ? <p className="mb-1 text-xs text-ink-3">Research shortcuts</p> : null}
              <div className="flex flex-wrap gap-1.5">
                {/* Ask is asked about the finding's name. A made-up example, or a finding about no one name, has nothing to ask. */}
                {finding.actions.filter((a) => a.kind !== 'ask_lyra' || (!example && finding.symbol)).map((a) =>
                  a.kind === 'ask_lyra' ? (
                    <button
                      key={a.kind}
                      type="button"
                      onClick={() => finding.symbol && openLauncher('chat', askOnRecord('Findings', finding.symbol))}
                      className="inline-flex min-h-11 items-center rounded-cell border border-line px-2.5 text-sub text-ink-2 transition hover:border-line-strong"
                    >
                      {a.label}
                    </button>
                  ) : a.href ? (
                    <a key={a.kind} href={a.href} className="inline-flex min-h-11 items-center rounded-cell border border-line px-2.5 text-sub text-ink-2 transition hover:border-line-strong">
                      {a.label}
                    </a>
                  ) : (
                    <span key={a.kind} className="inline-flex min-h-11 items-center rounded-cell border border-line px-2.5 text-sub text-ink-2">
                      {a.label}
                    </span>
                  ),
                )}
              </div>
            </div>
            <div>
              <Action quiet wide onClick={() => onPush({ type: 'genui', id: finding.id, title: 'Generated view' })}>
                Generate a view
              </Action>
              <p className="mt-1 text-xs text-ink-3">AI composes, Lyra owns the numbers</p>
            </div>
          </div>
        </OpeningRow>
      </ListCard>
    </div>
  );
}

// ---- Evidence -------------------------------------------------------------------------------

function EvidenceBody({ finding, evidenceId, onPush }: { finding: Finding; evidenceId: string; onPush: (i: DrawerStackItem) => void }) {
  const ev = finding.evidence.find((e) => e.id === evidenceId);
  if (!ev) return <Missing />;
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink-title">{ev.sourceName}</h2>
      <Meta rows={[['Source', ev.sourceName], ['Type', ev.sourceType.replace(/_/g, ' ')], [ev.writtenDay && ev.eventDate ? 'Written' : 'Date', ev.eventDate || DATE_NOT_KNOWN], ['Freshness', ev.freshness], ['Confidence', ev.confidence]]} />
      <Section title="Why it matters">
        <p className="text-xs leading-relaxed text-ink-2">{ev.whyItMatters}</p>
      </Section>
      <Section title="What it does not prove">
        <p className="text-xs leading-relaxed text-accent">{ev.whatItDoesNotProve}</p>
      </Section>
      {ev.linkedEntityIds.length > 0 && (
        <Section title="Linked">
          <div className="flex flex-wrap gap-1.5">
            {ev.linkedEntityIds
              .map((id) => finding.entities.find((e) => e.id === id))
              .filter((e): e is NonNullable<typeof e> => Boolean(e))
              .map((e) => (
                <button key={e.id} type="button" onClick={() => onPush({ type: drawerTypeForEntity(e.type), id: e.id, title: e.name })} className="inline-flex min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 items-center rounded-cell bg-well px-2 py-0.5 text-xs text-blue-focus hover:underline">
                  {e.name}
                </button>
              ))}
          </div>
        </Section>
      )}
      {ev.rawPayload && (
        <button type="button" onClick={() => onPush({ type: 'source_record', id: ev.id, title: 'Source record' })} className="min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 w-full rounded-cell border border-line px-2.5 py-1.5 text-xs text-ink-2 transition hover:border-line-strong">
          Open source record -&gt;
        </button>
      )}
    </div>
  );
}

function SourceRecordBody({ finding, evidenceId }: { finding: Finding; evidenceId: string }) {
  const ev = finding.evidence.find((e) => e.id === evidenceId);
  if (!ev) return <Missing />;
  const payload = ev.rawPayload ?? {};
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink-title">Source record</h2>
      <Meta rows={[['Source', ev.sourceName], ['Type', ev.sourceType.replace(/_/g, ' ')], [ev.writtenDay && ev.eventDate ? 'Written' : 'Date', ev.eventDate || DATE_NOT_KNOWN]]} />
      <Section title="Raw record">
        <dl className="space-y-1">
          {Object.entries(payload).map(([k, v]) => (
            <div key={k} data-name-row="first" className="flex justify-between gap-3 border-b border-line/50 py-0.5">
              <dt className="text-xs uppercase tracking-[0.08em] text-ink-3">{k}</dt>
              <dd className="text-right font-mono text-xs tabular-nums text-ink-2">{String(v)}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section title="Lyra interpretation">
        <p className="text-xs leading-relaxed text-ink-2">{ev.whyItMatters}</p>
      </Section>
      <Section title="Limitations">
        <p className="text-xs leading-relaxed text-accent">{ev.whatItDoesNotProve}</p>
      </Section>
      {ev.sourceUrl && (
        <a href={ev.sourceUrl} target="_blank" rel="noreferrer" className="flex min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 w-full items-center justify-center rounded-cell border border-line px-2.5 py-1.5 text-center text-xs text-blue-focus transition hover:border-line-strong">
          View original source -&gt;
        </a>
      )}
    </div>
  );
}

// ---- Entity ---------------------------------------------------------------------------------

function EntityBody({ finding, entityId, onPush }: { finding: Finding; entityId: string; onPush: (i: DrawerStackItem) => void }) {
  const entity = finding.entities.find((e) => e.id === entityId);
  if (!entity) return <Missing />;
  // Same-name companies still need distinct destinations when read out of context.
  const connectionName = (item: Finding['entities'][number]) => {
    if (item.type !== 'company') return item.name;
    const peers = finding.entities.filter((e) => e.type === 'company' && e.name === item.name);
    if (peers.length < 2) return item.name;
    const codes = peers.map((e) => e.ref?.trim() || e.id);
    const code = new Set(codes).size === peers.length ? item.ref?.trim() || item.id : item.id;
    return `${item.name} (${code})`;
  };
  const focusName = connectionName(entity);
  // Connected entities via relationships (either direction).
  const connections = finding.relationships
    .filter((r) => r.fromEntityId === entityId || r.toEntityId === entityId)
    .map((r) => {
      const otherId = r.fromEntityId === entityId ? r.toEntityId : r.fromEntityId;
      const other = finding.entities.find((e) => e.id === otherId);
      if (!other) return null;
      // A connection may be announced without the drawer heading. Keep both ends in the sentence.
      const peerName = connectionName(other);
      const step = furthest(r.steps?.filter((each) => r.evidenceIds.includes(each.evidenceId) && finding.evidence.some((e) => e.id === each.evidenceId)));
      const supply = r.relationshipType === 'supplies'
        ? `${focusName} ${supplyVerb(r.fromEntityId === entityId ? 'supplies' : 'supplied-by', step?.stage)} ${peerName}`
        : undefined;
      // What stands behind a supply link: the newest record's day, never a claim that it still runs today.
      const records = finding.evidence.filter((e) => r.evidenceIds.includes(e.id));
      const newest = records.map((e) => e.eventDate).filter(Boolean).sort().at(-1);
      const dated = newest ? `Newest record ${writtenDay(newest)}` : 'Record has no date';
      const basis = !supply ? undefined : records.length === 0 ? UNVERIFIED : `${step ? stageWords(step) : 'Planned or delivered: not recorded'} · ${dated}`;
      return { other, rel: r.relationshipType, supply, basis, peerName };
    })
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  // Evidence that touches this entity - the proof attached to the node, walkable from the graph too.
  const linkedEvidence = finding.evidence.filter((e) => e.linkedEntityIds.includes(entityId));

  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink-title">{entity.name}</h2>
      <p className="text-xs uppercase tracking-[0.1em] text-ink-3">{entity.type.replace(/_/g, ' ')}{entity.ref ? ` - ${entity.ref}` : ''}</p>
      {entity.summary && <p className="text-xs leading-relaxed text-ink-2">{entity.summary}</p>}
      {entity.facts && entity.facts.length > 0 && (
        <Section title="Detail">
          <dl className="space-y-1">
            {entity.facts.map((f) => (
              <div key={f.label} data-name-row="first" className="flex justify-between gap-3 border-b border-line/50 py-0.5">
                <dt className="text-xs uppercase tracking-[0.08em] text-ink-3">{f.label}</dt>
                <dd className="text-right text-xs text-ink-2">{f.value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {linkedEvidence.length > 0 && (
        <Section title={`Evidence (${linkedEvidence.length})`}>
          <div className="space-y-1">
            {linkedEvidence.map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => onPush({ type: 'evidence', id: ev.id, title: ev.sourceName })}
                data-name-row="first"
                className="flex min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 w-full items-center justify-between rounded-cell border border-line px-2 py-1 text-left transition hover:border-line-strong"
              >
                <span data-whole-line className="min-w-0 truncate text-xs text-ink-title">{ev.sourceName}</span>
                <span className={`shrink-0 text-xs uppercase ${confidenceTone[ev.confidence]}`}>{ev.confidence} -&gt;</span>
              </button>
            ))}
          </div>
        </Section>
      )}
      {connections.length > 0 && (
        <Section title="Connected">
          <div className="space-y-1">
            {connections.map((c, i) => (
              <button
                key={i}
                type="button"
                aria-label={c.supply ? `Open ${c.peerName}. ${c.supply}. ${c.basis}` : undefined}
                onClick={() => onPush({ type: drawerTypeForEntity(c.other.type), id: c.other.id, title: c.other.name })}
                data-name-row="first"
                className="flex min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 w-full items-center justify-between gap-2 rounded-cell border border-line px-2 py-1 text-left transition hover:border-line-strong"
              >
                <span className="min-w-0 break-words text-xs text-ink-title">
                  {c.supply ?? c.other.name}
                  {c.basis ? <span className="block text-ink-3">{c.basis}</span> : null}
                </span>
                <span className="text-xs uppercase tracking-[0.08em] text-ink-3">{!c.supply && c.rel.replace(/_/g, ' ')} -&gt;</span>
              </button>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

function RiskBody({ finding, riskId }: { finding: Finding; riskId: string }) {
  const r = finding.risks.find((x) => x.id === riskId);
  if (!r) return <Missing />;
  return (
    <div className="space-y-2">
      <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink-title">{r.label}</h2>
      <p className="text-xs uppercase text-accent">{r.severity} risk</p>
      <p className="text-xs leading-relaxed text-ink-2">{r.detail}</p>
    </div>
  );
}

// ---- Lifecycle (promote / dismiss live findings) --------------------------------------------

/** Every status a reader can set, Watching (the starting status) included, so a status can be set back. */
const LIFECYCLE_STATES: FindingState[] = ['Monitor', 'Watchlist candidate', 'Deep research candidate', 'Paper-bot research queue', 'Review risk'];

function LifecycleControls({ finding, onChange }: { finding: Finding; onChange?: () => void }) {
  const [pending, setPending] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const post = async (body: { state?: string; dismiss?: boolean }, key: string) => {
    setErr(null);
    if (!isSupabaseConfigured()) {
      setErr('Solo has no account, so a status is not saved.');
      return;
    }
    setPending(key);
    try {
      const res = await fetch('/api/findings/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          findingKey: finding.id,
          type: finding.type,
          symbol: finding.symbol,
          theme: finding.themeId,
          score: finding.scores.total,
          ...body,
        }),
      });
      const d = (await res.json()) as { ok: boolean; error?: string };
      if (!d.ok) {
        setErr(d.error || 'Could not save.');
        setPending(null);
        return;
      }
      onChange?.();
    } catch {
      setErr('Could not save.');
      setPending(null);
    }
  };

  return (
    <div>
      <p className="mb-1 text-xs uppercase tracking-[0.14em] text-ink-3">Set status (research lifecycle)</p>
      <div className="flex flex-wrap gap-1.5">
        {LIFECYCLE_STATES.map((st) => (
          <button
            key={st}
            type="button"
            disabled={pending !== null}
            onClick={() => post({ state: st }, st)}
            className={`min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 rounded-cell border px-2 py-1 text-xs transition disabled:opacity-50 ${
              finding.state === st ? 'border-blue-focus text-ink' : 'border-line text-ink-2 hover:border-line-strong'
            }`}
          >
            {pending === st ? 'Saving...' : STATE_WORD[st]}
          </button>
        ))}
        <button
          type="button"
          disabled={pending !== null}
          onClick={() => post({ dismiss: true }, 'dismiss')}
          className="min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 rounded-cell border border-negative/40 px-2 py-1 text-xs text-negative transition hover:border-negative/70 disabled:opacity-50"
        >
          {pending === 'dismiss' ? 'Saving...' : 'Dismiss as noise'}
        </button>
      </div>
      {err && <p className="mt-1 text-xs text-negative">{err}</p>}
    </div>
  );
}

// ---- GenUI (AI-composed view, deterministic numbers) ----------------------------------------

function GenUIBody({ finding, example, onPush }: { finding: Finding; example: boolean; onPush: (i: DrawerStackItem) => void }) {
  const [view, setView] = useState<GenUIView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    fetch('/api/findings/genui', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ findingId: finding.id, ai: loadAi() }),
    })
      .then((r) => r.json())
      .then((d: { ok: boolean; view?: GenUIView }) => {
        if (cancelled) return;
        // The API always returns a view (deterministic fallback) when ok; degrade to the local
        // default if the request itself failed, so the view is never blank.
        setView(d.ok && d.view ? d.view : buildDefaultGenUIView(finding));
        setState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setView(buildDefaultGenUIView(finding));
        setState('ready');
      });
    return () => {
      cancelled = true;
    };
  }, [finding]);

  if (state === 'loading' || !view) {
    return <p className="text-xs text-ink-3">Generating a view...</p>;
  }

  const metricMap = new Map(buildAllowedMetrics(finding).map((m) => [m.key, m]));

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-ink-title">{view.title}</h2>
        {view.subtitle && <p className="mt-1 text-xs leading-relaxed text-ink-2">{view.subtitle}</p>}
      </div>

      {view.blocks.map((b, i) => {
        if (b.kind === 'metric_grid') {
          const cells = b.metrics.map((m) => metricMap.get(m.key)).filter((m): m is NonNullable<typeof m> => Boolean(m));
          if (!cells.length) return null;
          return (
            <Section key={i} title={b.title || 'Metrics'}>
              {!example ? <p className="mb-1 text-xs text-ink-3">{scoreCredit(finding)}</p> : null}
              <div data-stack className="grid grid-cols-3 gap-1.5">
                {cells.map((m) => (
                  <div key={m.key} className="rounded-cell bg-well p-1.5">
                    <p className="text-xs uppercase tracking-[0.1em] text-ink-3">{m.label}</p>
                    <p className="numeric font-mono text-sm font-semibold tabular-nums text-ink">{m.value}</p>
                  </div>
                ))}
              </div>
            </Section>
          );
        }
        if (b.kind === 'bullets') {
          return (
            <Section key={i} title={b.title || 'Notes'}>
              <ul className="space-y-1">
                {b.items.map((it, j) => (
                  <li key={j} className="text-xs leading-relaxed text-ink-2">- {it}</li>
                ))}
              </ul>
            </Section>
          );
        }
        if (b.kind === 'note') {
          return <p key={i} className="text-xs leading-relaxed text-ink-2">{b.text}</p>;
        }
        if (b.kind === 'evidence_list') {
          return (
            <Section key={i} title={b.title || 'Evidence'}>
              <div className="space-y-1">
                {finding.evidence.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onPush({ type: 'evidence', id: ev.id, title: ev.sourceName })}
                    data-name-row="first"
                    className="flex min-h-11 md:min-h-7 md:[@media(pointer:coarse)]:min-h-11 w-full items-center justify-between rounded-cell border border-line px-2 py-1 text-left transition hover:border-line-strong"
                  >
                    <span data-whole-line className="min-w-0 truncate text-xs text-ink-title">{ev.sourceName}</span>
                    <span className="shrink-0 text-xs uppercase text-ink-3">{ev.freshness} -&gt;</span>
                  </button>
                ))}
              </div>
            </Section>
          );
        }
        if (b.kind === 'risk_list') {
          return (
            <Section key={i} title={b.title || 'Risks'}>
              <div className="space-y-1">
                {finding.risks.map((r) => (
                  <div key={r.id} className="rounded-cell border border-line p-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink-title">{r.label}</span>
                      <span className={`text-xs uppercase ${r.severity === 'high' ? 'text-negative' : r.severity === 'medium' ? 'text-accent' : 'text-ink-3'}`}>{r.severity}</span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{r.detail}</p>
                  </div>
                ))}
              </div>
            </Section>
          );
        }
        if (b.kind === 'timeline') {
          return (
            <Section key={i} title={b.title || 'Timeline'}>
              <ol className="space-y-2 border-l border-line pl-3">
                {finding.timeline.map((t, j) => (
                  <li key={j} className="relative">
                    <span className="absolute -left-[15px] top-1 h-1.5 w-1.5 rounded-full bg-blue-focus" />
                    <p className="text-xs text-ink-3">{t.date}</p>
                    <p className={`text-xs ${t.stateChange ? 'text-positive' : 'text-ink-2'}`}>{t.label}</p>
                  </li>
                ))}
              </ol>
            </Section>
          );
        }
        return null;
      })}

      <p className="text-xs uppercase tracking-[0.12em] text-ink-3">
        {view.source === 'ai' ? 'AI-composed layout - every number from Lyra\'s engine' : 'Deterministic view - connect a model for an AI-composed layout'}
      </p>
    </div>
  );
}

// ---- shared ---------------------------------------------------------------------------------

function drawerTypeForEntity(type: Finding['entities'][number]['type']): DrawerStackItem['type'] {
  if (type === 'company') return 'company';
  if (type === 'theme') return 'theme';
  if (type === 'supply_chain_node') return 'supply_chain_node';
  if (type === 'investor') return 'investor';
  // contract / patent / filing / commodity / government_agency render in the generic company-style entity body
  return 'company';
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs text-ink-3">{title}</p>
      {children}
    </div>
  );
}

function Meta({ rows }: { rows: [string, string][] }) {
  return (
    <dl data-stack className="grid grid-cols-2 gap-1.5">
      {rows.map(([k, v]) => (
        <div key={k} className="rounded-cell bg-well p-1.5">
          <dt className="text-xs uppercase tracking-[0.1em] text-ink-3">{k}</dt>
          <dd className="text-xs text-ink-2">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Missing() {
  return <p className="text-xs text-ink-3">That detail is not in this finding.</p>;
}
