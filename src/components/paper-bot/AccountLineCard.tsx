'use client';

import { useMemo, useState } from 'react';
import { Action, Notice } from '@/components/ScreenKit';
import { AgainstIndexChart, ChartKeys, ChartOutline, PinKeys, scaleFor, type PinKind } from '@/components/ScreenKitCharts';
import { SpanSwitch } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { SKELETON } from '@/components/phone/Figure';
import { footDays, nameList } from '@/lib/portfolio-first-card';
import { endOnWorth, inSpan, lineMarks, spansOf, type AccountLineReply, type AccountSpan } from '@/lib/trading/account-line';
import { dayWords } from '@/lib/track-record';
import type { Account } from './paper-bot-types';
import { cashText, scaleMoney, signedMoney } from './paper-money-words';
import type { LineRead } from './use-account-line';

const OVER: Record<AccountSpan, string> = { '1W': 'over the week', '1M': 'over the month', All: 'since you started' };

/** Why there is no chart, first in the drawing's words (frame 7). The positions under it are read apart from it, so they are safe. */
function whyNot(reply: Pick<AccountLineReply, 'why' | 'names'> | null, { positions }: Account): string {
  const unpriced = positions.filter(({ priceMissing }) => priceMissing).map(({ symbol }) => symbol);
  const names = reply?.names?.length ? nameList(reply.names) : null;
  if (names && reply?.why === 'splits') return `The share splits of ${names} could not be read just now.`;
  if (names && reply?.why === 'rates') return `Lyra has no exchange rate for ${names} just now.`;
  if (names) return `The daily prices of ${names} could not be read just now.`;
  return unpriced.length && unpriced.length < positions.length ? `The price of ${nameList(unpriced)} could not be read just now.` : 'Prices could not be read just now.';
}

/** The day the page's own prices are from, the newest where two exchanges differ. Null with no share held or shorted. */
function pricesDay({ positions, shorts, priceSessions }: Account): string | null {
  if (positions.length === 0 && !shorts?.length) return null;
  return (priceSessions ?? []).reduce<string | null>((newest, { day }) => (day && (newest === null || day > newest) ? day : newest), null);
}

function Line({ account, reply }: { account: Account; reply: AccountLineReply }) {
  const [span, setSpan] = useState<AccountSpan>('All');
  /** The mark whose words are open. It is one of the period's own, so another period opens with none. */
  const [pin, setPin] = useState<{ span: AccountSpan; place: number } | null>(null);
  const gain = account.equity - account.startingEquity;
  const day = pricesDay(account);
  const whole = useMemo(() => (reply.line ? endOnWorth(reply.line, gain, day) : null), [reply, gain, day]);
  if (!whole || whole.dates.length < 2) {
    return <p className="text-sub text-ink-3">{reply.why === 'many' ? 'This account has traded too many shares for a line.' : 'Your line starts once there are two days of prices.'}</p>;
  }
  const spans = spansOf(whole);
  const period = spans.includes(span) ? span : 'All';
  const shown = inSpan(whole, period);
  const { pins, crowded } = lineMarks(reply.fills, shown);
  const last = shown.change[shown.change.length - 1]!;
  const moved = period === 'All' ? last : last - shown.change[0]!;
  const onScale = scaleMoney(account.startingEquity, scaleFor(Math.min(...shown.change), Math.max(...shown.change)).marks, account.currency);
  return (
    <>
      {spans.length > 1 ? <SpanSwitch label="Period" value={period} onChange={setSpan} options={spans.map((value) => ({ value, label: value }))} /> : null}
      <div className="mt-[12px]">
        <AgainstIndexChart
          own={shown.change}
          // The money it started with, dashed: the space between is green over it and red under it.
          index={shown.dates.map(() => 0)}
          days={footDays(shown.dates)}
          format={onScale}
          label={`Your practice account ${OVER[period]}, ${dayWords(shown.dates[0]!)} to ${dayWords(shown.dates[shown.dates.length - 1]!)}: ${signedMoney(moved, 2, account.currency)}`}
          pins={pins}
          openPin={pin?.span === period ? pin.place : null}
          onPin={(place) => setPin(place === null ? null : { span: period, place })}
        />
      </div>
      <Keys account={account} kinds={pins.flatMap(({ kind }) => (kind ? [kind] : []))} moved={moved} />
      <SmallPrint account={account} crowded={crowded > 0} />
    </>
  );
}

/** The marks this period has, then the two lines with their figures. */
function Keys({ account, kinds, moved }: { account?: Account; kinds: PinKind[]; moved: number }) {
  return (
    <div className="flex flex-wrap gap-x-[12px]">
      <PinKeys label="Marks on the line" kinds={kinds} />
      <ChartKeys
        label="The lines in the chart"
        keys={[
          { name: 'Your account', value: signedMoney(moved, 2, account?.currency), slot: 'own' },
          { name: 'What you started with', value: cashText(account?.startingEquity ?? 0, account?.currency), slot: 'index' },
        ]}
      />
    </div>
  );
}

function SmallPrint({ account, crowded = false }: { account?: Account; crowded?: boolean }) {
  const facts = [
    // Only trades move the practice cash, so a share that pays dividends did better than this line shows.
    'Dividends are not counted.',
    account?.rates?.length ? "Every day is at today's exchange rate." : null,
    crowded ? 'Some trades have no mark, because another mark is too close.' : null,
  ].filter((fact): fact is string => fact !== null);
  return <p className="mt-[8px] text-xs text-ink-3"><Sentences plain headline="Daily closes: Yahoo Finance." lines={facts} /></p>;
}

/**
 * The practice account over time, as practice-paper-bot-b-v3.html leads with: one line of what it is worth, a mark on
 * each buy and sale, and a switch for the time it covers. It ends on the worth printed over it. A price, a split or a
 * rate that could not be read draws no chart and says so, with another try.
 */
export function AccountLineCard({ account, read, onAgain }: { account: Account; read: LineRead; onAgain: () => void }) {
  // The worth itself is then not known in full, and the line under it says why.
  if (read === 'off' || account.notCounted || account.positions.some(({ splitsUnread }) => splitsUnread)) return null;
  const reply = typeof read === 'string' ? null : read;
  if (reply?.why === 'none') return null;
  const unread = read === 'unread' || (reply !== null && reply.line === null && reply.why !== 'new' && reply.why !== 'many');
  if (unread || account.positions.some(({ priceMissing }) => priceMissing)) {
    return (
      <div className="space-y-3">
        <Notice kind="caution" headline={whyNot(unread ? reply : null, account)} lines={['So no chart is drawn.', 'Your practice positions are safe.']} />
        <Action wide quiet onClick={onAgain}>Try again</Action>
      </div>
    );
  }
  return (
    <section aria-label="Your practice account over time" aria-busy={reply ? undefined : true} className="terminal-panel rounded-panel p-4">
      {reply ? <Line account={account} reply={reply} /> : <LineOutline account={account} />}
    </section>
  );
}

/**
 * The room the switch, the chart, its keys and its small print take, while they are read. The keys and the small print
 * are laid out as they will be and not seen, so the grey is their own height at every width.
 */
export function LineOutline({ account }: { account?: Account }) {
  return (
    <>
      <span aria-hidden className={`mb-[12px] block h-[44px] w-[150px] ${SKELETON}`} />
      <ChartOutline tall={112} />
      <div aria-hidden data-keys-outline className={SKELETON}>
        <div className="invisible">
          <Keys account={account} kinds={account?.closedTrades ? ['buy', 'sell'] : ['buy']} moved={account ? account.equity - account.startingEquity : 0} />
          <SmallPrint account={account} />
        </div>
      </div>
      <span className="sr-only">Reading the daily prices</span>
    </>
  );
}
