/**
 * The pictures of a pretend short (practice-account-orders-v3-b.html): what it gains or loses at each share price, where
 * the price is between the sale and the price it closes at, and a loss against the money it was meant to stay inside.
 */
import { ColumnsChart } from '@/components/ScreenKitColumns';
import { axisMoney } from '@/components/ScreenKitPair';
import { RangeBar } from '@/components/ScreenKitPlan';
import { priceWords } from '@/components/tickers/candles';
import { moneyNamed, wholeMoneyNamed } from '@/lib/money-named';
import { buyBackAt, lostAt, type ShortSale } from '@/lib/trading/short-rules';
import { belowPictureWords } from '@/lib/trading/start-again-words';

const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
/** The round step nearest half the price, so six of them reach about three times it: 100 goes up in 50s. */
export function priceStep(price: number): number {
  const half = price / 2;
  const size = 10 ** Math.floor(Math.log10(half));
  return STEPS.reduce((best, step) => (Math.abs(step * size - half) < Math.abs(best * size - half) ? step : best)) * size;
}

/** What each share costs at which the ticket works its gains and losses out, in the share's own money. */
export function lossColumns(sale: ShortSale, price: number, perUnit: number): Array<{ price: number; made: number }> {
  const step = priceStep(price);
  return Array.from({ length: 7 }, (_, place) => {
    const at = Number((place * step).toFixed(4));
    return { price: at, made: -lostAt(sale, buyBackAt(at)) * perUnit };
  });
}

/** No comma: seven of these share the foot, and "2,100" is too wide for its own column at 320px. */
const footPrice = (price: number) => (price >= 10_000 ? `${Number((price / 1000).toFixed(1))}k` : price.toLocaleString('en-AU', { useGrouping: false }));

/** Gains stand on nought and losses hang from it. The last one is not the end of it, and the words there say so. */
export function LossColumns({ sale, price, perUnit, account, currency }: { sale: ShortSale; price: number; perUnit: number; account: string; currency: string }) {
  const columns = lossColumns(sale, price, perUnit);
  const [first, last] = [columns[0]!, columns[columns.length - 1]!];
  const whole = (amount: number) => wholeMoneyNamed(amount, account);
  const dear = priceWords(last.price, currency).replace(/\.00$/, '');
  return (
    <>
      <ColumnsChart
        label={[
          'What this pretend short gains or loses at each share price, with both fees.',
          `At nought it gains ${whole(first.made)}, the most it can.`,
          `At ${dear} a share it has lost ${whole(-last.made)}, and the loss keeps growing with no limit.`,
        ].join(' ')}
        columns={columns.map(({ price: at, made }, place) => ({ name: footPrice(at), value: made, tone: made < 0 ? 'negative' : 'positive', ...(place === columns.length - 1 ? { tip: 'No limit to the loss \u2193' } : {}) }))}
        format={(value) => axisMoney(value, account)}
      />
      <p className="text-sub font-semibold text-ink">{whole(-last.made)} lost at {dear}</p>
    </>
  );
}

/** Room kept before the sale and past the price it closes at, as shares of the stretch between them. The right end stays open. */
const [BEFORE, PAST] = [0.17, 0.46];

/** Kept for "No limit" at the right end, so a price past the one it closes at is never printed over it. */
const NO_LIMIT_ROOM = 64;

/** The price now, on a line from the sale to the price it closes at. Past that the line is dashed and has no end. */
export function ShortTrack({ soldAt, now, closesAt, currency }: { soldAt: number; now: number; closesAt: number; currency: string }) {
  const share = (price: number) => priceWords(price, currency);
  const least = Math.min(soldAt, now);
  const span = closesAt - least;
  const at = (price: number) => Math.min(94, Math.max(0, ((price - least + BEFORE * span) / ((1 + BEFORE + PAST) * span)) * 100));
  const [sold, here, closes] = [at(soldAt), at(now), at(closesAt)];
  const percent = (place: number) => `${place.toFixed(2)}%`;
  /** Words start over their mark on the left of the line and end at it further along, so they stay clear of the words at the right. */
  const beside = (place: number, clear = 0) => (place <= 35 ? { left: `max(0px, calc(${percent(place)} - 14px))` } : { right: `max(${clear}px, calc(${percent(100 - place)} - ${place === sold ? 2 : 14}px))` });
  const words = 'absolute whitespace-nowrap text-small';
  return (
    <div role="img" data-short-track aria-label={`Sold at ${share(soldAt)}, now ${share(now)}. It closes itself at ${share(closesAt)}, when the money set aside is used up. A jump can take the loss past that, with no limit.`}
      className="relative h-[82px]">
      <span className={`${words} top-[8px] font-semibold text-ink`} style={beside(here, NO_LIMIT_ROOM)}>Now {share(now)}</span>
      <span className={`${words} right-0 top-[8px] font-semibold text-negative-soft`}>No limit</span>
      <span className="absolute left-0 top-[41px] h-[10px] rounded-l-full bg-track" style={{ width: percent(closes) }} />
      <span data-short-fill={now > soldAt ? 'loss' : 'gain'} className={`absolute top-[41px] h-[10px] rounded-full ${now > soldAt ? 'bg-negative' : 'bg-positive'}`} style={{ left: percent(Math.min(sold, here)), width: percent(Math.abs(here - sold)) }} />
      <span className="absolute right-[7px] top-[44.5px] border-t-[3px] border-dashed border-negative" style={{ left: percent(closes) }} />
      <svg aria-hidden width="8" height="10" viewBox="0 0 8 10" className="absolute right-0 top-[41px] fill-negative"><path d="M8 5 0 0V10Z" /></svg>
      <span className="absolute top-[34px] h-[24px] w-[2.5px] -translate-x-1/2 rounded-full bg-ink" style={{ left: percent(sold) }} />
      <span className="absolute top-[34px] h-[24px] w-[2.5px] -translate-x-1/2 rounded-full bg-ink" style={{ left: percent(closes) }} />
      <span className="absolute top-[38px] h-[16px] w-[16px] -translate-x-1/2 rounded-full border-2 border-panel bg-ink" style={{ left: percent(here) }} />
      <span className={`${words} bottom-0 text-ink-2`} style={beside(sold)}>Sold</span>
      <span className={`${words} bottom-0 -translate-x-[40%] font-semibold text-ink`} style={{ left: percent(closes) }}>Closes {share(closesAt)}</span>
    </div>
  );
}

/** A loss under the money it was measured against: what was set aside, or all the practice cash there was. The line on the loss is where that money ran out. */
export function LossPast({ name, had, lost, currency }: { /** "Set aside", "You had". */ name: string; had: number; lost: number; currency: string }) {
  const money = (amount: number) => moneyNamed(amount, currency);
  const at = lost > 0 ? Math.max(0, had / lost) : 0;
  return (
    <div className="space-y-3" data-loss-past>
      <RangeBar bare head={{ name, figure: money(had) }} fills={[{ name, share: at, tone: 'own' }]} label={`${name} ${money(had)}.`} />
      <RangeBar bare head={{ name: 'Lost', figure: money(lost) }} fills={[{ name: 'Lost', share: 1, tone: 'negative' }]} mark={{ at }} label={[`Lost ${money(lost)}.`, `The loss is ${money(lost - had)} more.`].join(' ')} />
    </div>
  );
}

/** Practice cash that has gone below nought, against what the account started with. Shares sold since can have brought it back over. */
export function BelowNought({ cash, started, currency }: { cash: number; started: number; currency: string }) {
  const under = -cash;
  const at = under / (under + started);
  const head = { name: `Now ${moneyNamed(cash, currency)}`, figure: `Started ${wholeMoneyNamed(started, currency)}` };
  const label = belowPictureWords(started, cash, currency);
  if (cash >= 0) return <RangeBar head={head} fills={[{ name: 'Practice cash', share: cash / Math.max(started, cash, 1), tone: 'own' }]} label={label} />;
  return (
    <RangeBar
      head={head}
      fills={[{ name: 'Below nought', share: at, tone: 'negative' }]}
      mark={{ at, name: 'Nought' }}
      label={label}
    />
  );
}
