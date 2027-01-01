'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDown, CircleDashed, Factory, Lock, Minus, Pickaxe, type LucideIcon } from 'lucide-react';
import { LogoTile } from '@/components/LogoTile';
import { Action, HeadlineFigure, ICON, IconTile, ListCard, PlainRow, SourceLine } from '@/components/ScreenKit';
import { Sheet } from '@/components/ScreenKitForms';
import { ProgressTrack } from '@/components/ScreenKitTracks';
import { commoditySlug } from '@/lib/commodities';
import { writtenDay } from '@/lib/local-day';
import type { DealStep, MaterialRole, MaterialSidesRead } from '@/lib/world/material-roles';
import { opensBeside, useBeside } from '@/lib/open-beside';
import { tickerLogoSources } from '@/lib/ticker-logos';

/**
 * Who makes, buys or hedges each material, as explore-material-roles-v3.html draws it: one board for all ten, one
 * material with its makers over its buyers, and one company with the page that says so. The padlock is only for a page
 * that fixes or floors the price of this very material. A side with no page checked says so and is never left blank.
 */

const SIDES = [
  { key: 'makes', word: 'Makes', icon: Pickaxe, tone: 'text-teal' },
  { key: 'buys', word: 'Buys', icon: Factory, tone: 'text-blue-info' },
  { key: 'hedges', word: 'Hedges', icon: Lock, tone: 'text-pending' },
] as const;
/** Filings listed before "All 8 filings". */
const FIRST = 3;
const DEAL_WORD: Record<DealStep, string> = { planned: 'Planned', signed: 'Signed', delivered: 'Delivered' };
const DEAL_SHARE: Record<DealStep, number> = { planned: 0, signed: 0.5, delivered: 1 };
const hrefOf = (material: string) => `/commodities/${commoditySlug(material)}`;

/** The company's logo, or its whole ticker in a box where Lyra holds no logo: two letters would not name it. */
function CompanyMark({ symbol }: { symbol: string }) {
  if (tickerLogoSources(symbol).length > 0) return <LogoTile symbol={symbol} />;
  return (
    <span aria-hidden data-ticker-mark data-keeps-size className="grid h-[36px] min-w-[36px] shrink-0 place-items-center rounded-control border border-line-strong bg-well px-[2px] text-xs font-semibold text-ink-2">
      {symbol}
    </span>
  );
}

function NotRead({ size = 20 }: { size?: number }) {
  return <CircleDashed aria-hidden size={size} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />;
}

/** One side of one material on the board: its first company and how many more (every one of them on a laptop, which has the room), a dash where the reports read show none, or the dashed ring. */
function Cell({ side, rows, none = false }: { side: string; rows: MaterialRole[]; none?: boolean }) {
  const first = rows[0];
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-[4px] text-xs font-semibold text-ink-2">
      <span className="sr-only">{`, ${side}: ${first ? rows.map((row) => row.name).join(', ') : none ? 'none in the reports read' : 'not checked yet'}`}</span>
      {first ? <CompanyMark symbol={first.symbol} /> : none ? <Minus aria-hidden data-none size={20} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" /> : <NotRead />}
      {rows.length > 1 ? (
        <>
          <span aria-hidden className="xl:hidden">{`+${rows.length - 1}`}</span>
          <span aria-hidden data-rest className="hidden xl:contents">{rows.slice(1).map((row) => <CompanyMark key={row.symbol} symbol={row.symbol} />)}</span>
        </>
      ) : null}
    </span>
  );
}

const GRID = 'grid grid-cols-[72px_repeat(3,minmax(0,1fr))] items-center gap-[8px] sm:grid-cols-[112px_repeat(3,minmax(0,1fr))]';

function Key({ icon: Icon, tone, children }: { icon: LucideIcon; tone: string; children: string }) {
  return (
    <span className="inline-flex min-h-[24px] items-center gap-[6px]">
      <Icon aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className={`shrink-0 ${tone}`} />
      {children}
    </span>
  );
}

/** Every material on one board, maker to buyer. On a laptop the material pressed opens beside it. */
export function MaterialBoard({ sides }: { sides: MaterialSidesRead[] }) {
  const [opened, setOpened] = useState<string | null>(null);
  const onScreen = useBeside();
  const read = sides.filter((side) => side.makes.length + side.buys.length > 0);
  const beside = sides.find((side) => side.material === opened) ?? read[0];
  // Worked out from the rows, so the line goes by itself once the first buyer or hedge shows.
  const waiting = [sides.some((side) => side.buys.length > 0) ? null : 'buyers', sides.some((side) => side.hedges.length > 0 || side.noHedge) ? null : 'hedges'].filter((word) => word !== null).join(' and ');
  const open = (event: MouseEvent, material: string) => {
    if (!opensBeside(event)) return;
    event.preventDefault();
    setOpened(material);
  };
  return (
    <section aria-label="Who uses what" className={`grid min-w-0 gap-[12px] ${beside ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-[16px]' : ''}`}>
      <div className="grid min-w-0 gap-[12px]">
        <div className="terminal-panel rounded-panel p-[16px]">
          <h2 className="mb-[8px] text-body font-[650] text-ink">Who makes, buys and hedges each</h2>
          <HeadlineFigure label="Materials with a source" value={`${read.length} of ${sides.length}`} />
          <div className="mt-[8px] grid gap-[4px] text-sub text-ink-2">
            {waiting ? <p>{`${waiting[0]!.toUpperCase()}${waiting.slice(1)} are not shown yet.`}</p> : null}
            <p>A company shows once its page has been checked twice.</p>
          </div>
        </div>
        <div className="terminal-panel overflow-hidden rounded-panel">
          <div aria-hidden data-sides data-tight-words className={`${GRID} min-h-11 px-[12px] text-xs font-semibold text-ink`}>
            <span />
            {SIDES.map(({ key, word, icon: Icon, tone }) => (
              <span key={key} className="flex min-w-0 flex-wrap items-center gap-[4px]">
                {/* At 320 there is room for the word alone. */}
                <Icon size={ICON.small} strokeWidth={ICON.stroke} className={`max-[359px]:hidden ${tone}`} />
                {word}
              </span>
            ))}
          </div>
          <ul aria-label="Materials, maker to buyer">
            {sides.map((side) => (
              <li key={side.material} className="border-t border-line">
                <Link
                  href={hrefOf(side.material)}
                  onClick={(event) => open(event, side.material)}
                  aria-current={(onScreen && side === beside) || undefined}
                  data-sides
                  className={`${GRID} min-h-[58px] px-[12px] py-[6px] transition hover:bg-well ${onScreen && side === beside ? 'bg-blue-tint' : ''}`}
                >
                  <span className="min-w-0 break-words text-sub font-semibold text-ink">{side.material}</span>
                  {SIDES.map(({ key, word }) => <Cell key={key} side={word.toLowerCase()} rows={side[key]} none={key === 'hedges' && side.noHedge} />)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <p className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-xs text-ink-2">
          <Key icon={CircleDashed} tone="text-ink-3">Not checked yet</Key>
          {sides.some((side) => side.noHedge) ? <Key icon={Minus} tone="text-ink-3">None in the reports read</Key> : null}
          <Key icon={Lock} tone="text-pending">Hedges: a price fixed ahead, or a lowest price</Key>
        </p>
      </div>
      {beside ? (
        // Only from 1280: on a phone the row opens the material's own page, which draws these sides.
        <div className="hidden min-w-0 gap-[12px] xl:grid" data-material-beside={beside.material}>
          <MaterialSides key={beside.material} sides={beside} brief />
          <Action quiet wide href={hrefOf(beside.material)}>{`Open ${beside.material.toLowerCase()}`}</Action>
        </div>
      ) : null}
    </section>
  );
}

function Lane({ title, icon: Icon, tone, rows, hedged, onOpen }: { title: string; icon: LucideIcon; tone: string; rows: MaterialRole[]; /** The tickers that earn the padlock. */ hedged: ReadonlySet<string>; onOpen: (row: MaterialRole) => void }) {
  const words = 'text-xs leading-tight text-ink-2';
  return (
    <section aria-label={title} className="terminal-panel rounded-panel px-[12px] pb-[12px] pt-[12px]">
      <h2 className="flex items-center gap-[8px] text-body font-semibold text-ink">
        <Icon aria-hidden size={ICON.body} strokeWidth={ICON.stroke} className={tone} />
        {title}
      </h2>
      <ul data-lane-tiles className="mt-[8px] grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-x-[4px] gap-y-[12px]">
        {rows.map((row) => (
          <li key={row.symbol} className="min-w-0">
            <button type="button" aria-haspopup="dialog" onClick={() => onOpen(row)} className="grid min-h-[64px] w-full content-start justify-items-center gap-[4px] rounded-control py-[4px] text-center transition hover:bg-well">
              <span className="relative grid min-h-[44px] place-items-center">
                <CompanyMark symbol={row.symbol} />
                {hedged.has(row.symbol) ? (
                  <span aria-hidden data-padlock className="absolute -bottom-[1px] -right-[9px] grid h-[22px] w-[22px] place-items-center rounded-full border-2 border-panel bg-pending text-panel">
                    <Lock size={12} strokeWidth={ICON.stroke} />
                  </span>
                ) : null}
              </span>
              <span className={`max-w-full break-words ${words}`}>{row.name}</span>
              {row.hedge === 'floor' ? <span className={`font-semibold ${words}`}>Price floor</span> : row.hedge === 'ahead' ? <span className="sr-only">, hedges</span> : null}
            </button>
          </li>
        ))}
        {rows.length === 0 ? (
          <li className={`grid min-h-[64px] min-w-0 content-start justify-items-center gap-[4px] py-[4px] text-center ${words}`}>
            <span className="grid min-h-[44px] place-items-center"><NotRead size={36} /></span>
            <span>Not checked yet</span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

const Down = () => <ArrowDown aria-hidden size={ICON.large} strokeWidth={ICON.stroke} className="mx-auto text-ink-3" />;

/** One material: its makers over it, its buyers under it, how far each deal has got, and the page behind each. */
export function MaterialSides({ sides, brief = false }: { sides: MaterialSidesRead; /** Beside the board: the two sides alone. */ brief?: boolean }) {
  const [opened, setOpened] = useState<MaterialRole | null>(null);
  const [all, setAll] = useState(false);
  const { material, makes, buys, unread } = sides;
  const hedged = new Set(sides.hedges.map((row) => row.symbol));
  // A company on both sides has one page, so it is listed once.
  const makers = new Set(makes.map((row) => row.symbol));
  const pages = [...makes, ...buys.filter((row) => !makers.has(row.symbol))];
  const deals = buys.flatMap((row) => (row.deal ? [{ ...row.deal, row }] : []));
  const shown = all ? pages : pages.slice(0, FIRST);
  return (
    <section aria-label={`Who is on each side of ${material.toLowerCase()}`} className="grid min-w-0 gap-[8px]">
      <Lane title="Makes it" icon={Pickaxe} tone="text-teal" rows={makes} hedged={hedged} onOpen={setOpened} />
      <Down />
      <p aria-hidden className="grid min-h-[52px] place-items-center rounded-panel border border-line-strong bg-well px-[12px] text-center text-title font-bold text-ink">{material}</p>
      <Down />
      <Lane title="Buys it" icon={Factory} tone="text-blue-info" rows={buys} hedged={hedged} onOpen={setOpened} />
      {unread > 0 ? (
        // Which side each is on is not known either, so they are counted apart from both.
        <p data-unread className="flex items-center gap-[8px] text-sub text-ink-2"><NotRead />{`${unread} linked ${unread === 1 ? 'company' : 'companies'} not checked twice yet`}</p>
      ) : null}
      {sides.hedges.some((row) => row.hedge === 'ahead') ? (
        <p className="text-xs text-ink-2"><Key icon={Lock} tone="text-pending">Hedges: a price jump hurts less, for a while</Key></p>
      ) : null}
      {brief ? null : (
        <>
          {deals.length > 0 ? (
            <section aria-label="How far each deal has got" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
              <h2 className="text-body font-[650] text-ink">How far each deal has got</h2>
              {deals.map(({ step, when, row }) => (
                <div key={row.symbol} className="grid gap-[6px]">
                  <p className="text-sub text-ink-2"><b className="font-semibold text-ink">{row.name}</b>{` · ${DEAL_WORD[step]}, ${when}`}</p>
                  <ProgressTrack share={DEAL_SHARE[step]} label={`${row.name}: ${DEAL_WORD[step].toLowerCase()}, ${when}`} />
                  <p aria-hidden data-tight-words className="flex justify-between text-xs text-ink-3">{Object.values(DEAL_WORD).map((word) => <span key={word}>{word}</span>)}</p>
                </div>
              ))}
            </section>
          ) : null}
          {pages.length > 0 ? (
            <ListCard title="The page behind each" sub="What each company filed or published">
              {shown.map((row) => (
                <PlainRow key={row.symbol} tall name={row.name} second={`${pageWords(row)}, ${writtenDay(row.source.day)}`} onClick={() => setOpened(row)} chevron />
              ))}
            </ListCard>
          ) : (
            <ListCard title={`No page checked for ${material.toLowerCase()} yet`} sub="A company shows once its page has been checked twice">
              <PlainRow tall name="Back to all materials" href="/commodities" chevron />
            </ListCard>
          )}
          {pages.length > FIRST && !all ? <Action quiet wide onClick={() => setAll(true)}>{`All ${pages.length} pages`}</Action> : null}
          <SourceLine source="Company filings and releases" />
        </>
      )}
      {opened ? <CompanySheet row={opened} onClose={() => setOpened(null)} /> : null}
    </section>
  );
}

const pageWords = ({ source, filedBy }: MaterialRole) => `${filedBy ? `${filedBy} ` : ''}${source.kind === 'yearly-report' ? (filedBy ? 'yearly report' : 'Yearly report') : filedBy ? 'release' : 'Release'}`;

/** One side a company is on, with what its page says of it. */
function SideTile({ icon, group, word, note }: { icon: LucideIcon; group: 'learn' | 'desk' | 'research'; word: string; note: string }) {
  return (
    <li className="grid flex-1 content-start justify-items-center gap-[4px] text-center text-xs text-ink-2">
      <IconTile icon={icon} group={group} row />
      <b className="text-sub font-semibold text-ink">{word}</b>
      {note}
    </li>
  );
}

const HEDGE_NOTE = { ahead: 'On the page', floor: 'A lowest price is set', market: 'Back to the market price', unclear: 'Not clear yet' } as const;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-t border-line py-[8px]">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="text-sub font-semibold text-ink">{children}</dd>
    </div>
  );
}

function CompanySheet({ row, onClose }: { row: MaterialRole; onClose: () => void }) {
  const { material, name, source, hedge } = row;
  const filed = source.kind === 'yearly-report';
  return (
    <Sheet open title={`${name} and ${material.toLowerCase()}`} onClose={onClose}>
      <div className="grid gap-[16px]">
        <div className="flex items-center gap-[12px]">
          <CompanyMark symbol={row.symbol} />
          <p className="min-w-0 text-body font-semibold text-ink">{row.says}</p>
        </div>
        <ul data-segments aria-label="Sides" className="flex gap-[8px]">
          {row.makes ? <SideTile icon={Pickaxe} group="learn" word="Makes it" note="On the page" /> : null}
          {row.buys ? <SideTile icon={Factory} group="desk" word="Buys it" note="On the page" /> : null}
          {hedge ? <SideTile icon={Lock} group="research" word={hedge === 'floor' ? 'Price floor' : 'Hedges'} note={HEDGE_NOTE[hedge]} /> : null}
        </ul>
        {hedge === 'unclear' ? <p className="text-xs text-ink-2">{`No padlock until a filing names ${material.toLowerCase()}.`}</p> : null}
        <dl>
          <Fact label={filed ? 'Filed with the SEC' : 'Published by the company'}>{`${writtenDay(source.day)}, ${pageWords(row)}`}</Fact>
          {source.covers ? <Fact label="Covers">{source.covers}</Fact> : null}
        </dl>
        <Action wide external href={source.url}>{filed ? 'Open the filing' : 'Open the page'}</Action>
      </div>
    </Sheet>
  );
}
