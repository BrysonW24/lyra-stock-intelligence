/**
 * The pictures of "In the news" that need a saved count for every day (mockups/holding-bad-press-v4-pictures.html, 6, 7
 * and 10): the company beside others of its group, what its price did after earlier rises, and what those moves would be
 * on the reader's own share. Until enough days are saved the first two say so and draw nothing.
 */
import { scaleFor } from '@/components/ScreenKitCharts';
import { LABEL, NewsCard, Small, Strong } from '@/components/tickers/InTheNewsCards';
import { formatSignedPercent } from '@/lib/format';
import { dayWords, shortDayWords, usualWords } from '@/lib/news/against-usual';
import { besideWords, FOLLOWED_DAYS, moveOf, usualFigure, type Beside, type Followed, type NameWeek } from '@/lib/news/usual-days';

const percent = (value: number) => formatSignedPercent(value, 1);
const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const numberWords = (count: number) => NUMBERS[count] ?? String(count);
const times = (count: number) => (count === 1 ? 'Once' : count === 2 ? 'Twice' : `${numberWords(count)} times`);

/** A picture that cannot be drawn yet, and why. */
export function NotYet({ title, headline = 'Not enough history yet', lines }: { title: string; headline?: string; lines: readonly string[] }) {
  return <NewsCard title={title} answer={<Strong>{headline}</Strong>}><Small>{lines.map((line) => <span key={line} className="block">{line}</span>)}</Small></NewsCard>;
}

/** One name's small bars on the scale all of them share, with a grey band where a day was not read. */
function Bars({ name, bars, top, own }: { name: string; bars: ReadonlyArray<number | null>; top: number; own: boolean }) {
  return (
    <span aria-hidden data-bars={name} className={`flex items-end border-b border-line-strong ${own ? 'h-[56px]' : 'h-[32px]'}`}>
      {bars.map((count, at) => (
        <span key={at} className={`flex h-full min-w-0 flex-1 items-end justify-center ${count === null ? 'bg-track' : ''}`}>
          {count ? <span className={`block min-h-[2px] w-[80%] ${own ? 'bg-series-1' : 'bg-ink-3'}`} style={{ height: `${(count / top) * 100}%` }} /> : null}
        </span>
      ))}
    </span>
  );
}

/** 6. This company, or everyone? Its bars in its colour, others of its group in grey, all on one scale. */
export function CompanyOrEveryone({ beside, groupName, days, to }: { beside: Beside; groupName: string; days: readonly string[]; to: string }) {
  const { own, peers, middle } = beside;
  const [answer, rest] = besideWords(beside);
  const all = [own, ...peers, ...(middle ? [middle] : [])];
  const top = Math.max(1, ...all.flatMap(({ bars }) => bars.map((count) => count ?? 0)));
  const week = ({ week: count, usual }: NameWeek) => `${count === 0 ? 0 : usualFigure(count)}, ${usualWords(count, usual)}`;
  const foot = [
    `Bars: a day each, ${shortDayWords(days[0]!)} to ${shortDayWords(days.at(-1)!)}.`,
    `Counts: the 7 days to ${dayWords(to)}.`,
    `${peers.length === 1 ? 'The peer is the one' : `The ${peers.length} peers are those`} in ${groupName} with the most stories in a usual week.`,
    ...(middle ? [`${groupName}: the middle of ${middle.names} other names.`] : []),
  ];
  const tile = (one: NameWeek, says: string, wide = false) => (
    <li key={one.name} className={`grid min-w-0 content-start gap-[6px] rounded-control border border-line p-[8px] ${wide ? 'col-span-2' : ''}`}>
      <span className="text-sub font-semibold text-ink [overflow-wrap:anywhere]">{says}</span>
      <Bars name={one.name} bars={one.bars} top={top} own={wide} />
      <span className="text-sub tabular-nums text-ink-2">{week(one)}</span>
    </li>
  );
  return (
    <NewsCard title="This company, or everyone?" answer={<><Strong>{answer}</Strong>{` ${rest}`}</>}>
      <ul aria-label="Stories this week" data-lines className="grid grid-cols-2 gap-[8px]">
        {tile(own, own.name, true)}
        {peers.map((peer) => tile(peer, peer.name))}
        {middle ? tile(middle, groupName) : null}
      </ul>
      <Small>{foot.map((line) => <span key={line} className="block">{line}</span>)}</Small>
    </NewsCard>
  );
}

/** "two fell, one rose", from the moves as printed. */
function fellRose(moves: readonly number[]): string {
  const as = moves.map((move) => Math.sign(Math.round(move * 10)));
  if (moves.length === 1) return `its price ${as[0]! < 0 ? 'fell' : as[0]! > 0 ? 'rose' : 'did not move'}`;
  const parts = ([[-1, 'fell'], [1, 'rose'], [0, 'did not move']] as const).flatMap(([side, says]) => {
    const count = as.filter((one) => one === side).length;
    return count === 0 ? [] : [`${count === moves.length ? (count === 2 ? 'both' : `all ${numberWords(count).toLowerCase()}`) : numberWords(count).toLowerCase()} ${says}`];
  });
  return parts.join(', ');
}

/** The month a rise began in, or its day where two began in one month. */
export function riseNames(rises: readonly Followed[]): string[] {
  const month = (day: string) => shortDayWords(day).split(' ')[1]!;
  const months = rises.map(({ first }) => month(first));
  return rises.map(({ first }, at) => (months.filter((one) => one === months[at]).length > 1 ? shortDayWords(first) : months[at]!));
}

const TALL = 150;
const WORDS_TALL = 18;

/** Places for words down the right edge, at least `WORDS_TALL` apart and inside the plot, in the order given. */
function placed(wanted: readonly number[], tall: number): number[] {
  const order = wanted.map((_, at) => at).sort((a, b) => wanted[a]! - wanted[b]!);
  const found = [...wanted];
  order.forEach((at, rank) => { if (rank > 0) found[at] = Math.max(found[at]!, found[order[rank - 1]!]! + WORDS_TALL); });
  let floor = tall;
  for (const at of [...order].reverse()) { found[at] = Math.min(found[at]!, floor); floor = found[at]! - WORDS_TALL; }
  return found;
}

/** The price after each rise, day by day from the close before it: earlier ones in grey, this one in the company's colour. */
function AfterLines({ symbol, past, names, now }: { symbol: string; past: readonly Followed[]; names: readonly string[]; now: Followed | null }) {
  const every = [...past, ...(now ? [now] : [])].flatMap(({ line }) => line);
  const { top, bottom } = scaleFor(Math.min(...every), Math.max(...every));
  const tall = Math.max(TALL, past.length * WORDS_TALL);
  const x = (place: number) => (place / FOLLOWED_DAYS) * 100;
  const y = (move: number) => ((top - move) / (top - bottom || 1)) * 100;
  const path = (line: readonly number[]) => `M${line.map((move, place) => `${x(place).toFixed(1)} ${y(move).toFixed(1)}`).join(' L')}`;
  const spots = placed(past.map((one) => (y(moveOf(one)) / 100) * tall), tall);
  const day = now ? now.line.length - 1 : 0;
  const nowName = day < FOLLOWED_DAYS ? 'Now' : 'This time';
  const heard = [...past.map((one, at) => `${names[at]} ${percent(moveOf(one))}`), ...(now ? [`${nowName.toLowerCase()} ${percent(moveOf(now))} at day ${day}`] : [])].join(', ');
  const end = now ? { left: x(day), top: y(moveOf(now)) } : null;
  return (
    <div className="pb-[24px] pr-[84px] pt-[8px]">
      <div className="relative" style={{ height: tall }}>
        <svg role="img" aria-label={`${symbol} over the ${FOLLOWED_DAYS} trading days after each rise in its stories, from the close before: ${heard}.`} viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <line x1="0" x2="100" y1={y(0)} y2={y(0)} className="stroke-ink-3" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
          {past.map((one) => <path key={one.first} data-after={one.first} d={path(one.line)} fill="none" className="stroke-ink-3" opacity={0.6} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          {now ? <path data-after="now" d={path(now.line)} fill="none" className="stroke-series-1" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {past.map((one, at) => (
          <span key={one.first} aria-hidden className="absolute left-full -translate-y-1/2 whitespace-nowrap pl-[8px] text-small tabular-nums text-ink-2" style={{ top: spots[at] }}>{`${names[at]} ${percent(moveOf(one))}`}</span>
        ))}
        {now && end ? (
          <>
            <span aria-hidden className="absolute h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-series-1" style={{ left: `${end.left}%`, top: `${end.top}%` }} />
            {/* Leaning by its own share keeps the words inside the plot; over the line where there is no room under it. */}
            <span aria-hidden className="absolute grid whitespace-nowrap rounded-control bg-ink px-[8px] py-[4px] text-small leading-[1.3] text-panel" style={{ left: `${end.left}%`, top: `calc(${end.top}% ${end.top < 65 ? '+ 12px' : '- 12px'})`, transform: `translate(-${end.left}%, ${end.top < 65 ? '0' : '-100%'})` }}>
              <b className="font-semibold tabular-nums">{`${nowName} ${percent(moveOf(now))}`}</b>
              {`day ${day}`}
            </span>
          </>
        ) : null}
        {[['Day before', 0], ['Day 10', 10], [`Day ${FOLLOWED_DAYS}`, FOLLOWED_DAYS]].map(([says, place]) => (
          <span key={says} aria-hidden className="absolute top-full mt-[6px] whitespace-nowrap text-small text-ink-3" style={{ left: `${x(Number(place))}%`, transform: `translateX(-${x(Number(place))}%)` }}>{says}</span>
        ))}
      </div>
    </div>
  );
}

/** 7. Has this happened before? Every earlier rise in the past year, up or down. `left` is how many have no price for all 20 days. */
export function HappenedBefore({ symbol, past, left, now, since }: { symbol: string; past: readonly Followed[]; left: number; now: Followed | null; since: { day: string; wholeYear: boolean } }) {
  const title = 'Has this happened before?';
  const when = since.wholeYear ? 'in the past year' : `since ${shortDayWords(since.day)} ${since.day.slice(0, 4)}, when counting began`;
  const missing = left > 0 ? `${numberWords(left)} more ${left === 1 ? 'has' : 'have'} no price for all ${FOLLOWED_DAYS} days, so ${left === 1 ? 'it is' : 'they are'} left out.` : null;
  if (past.length === 0) return <NotYet title={title} headline={left > 0 ? 'Yes, but it cannot be drawn' : 'No'} lines={[left > 0 ? missing! : `No earlier day had 3 times its usual ${when}.`]} />;
  return (
    <NewsCard title={title} answer={<><Strong>{`${times(past.length)} ${when}:`}</Strong>{` ${fellRose(past.map(moveOf))}`}</>}>
      <AfterLines symbol={symbol} past={past} names={riseNames(past)} now={now} />
      <Small>
        <span className="block">{`Its price over ${FOLLOWED_DAYS} trading days, from the close before the stories rose.`}</span>
        {missing ? <span className="block">{missing}</span> : null}
        <span className="block">{`${numberWords(past.length)} ${past.length === 1 ? 'is' : 'are'} too few to say what comes next.`}</span>
      </Small>
    </NewsCard>
  );
}

/** 10. The reader's share times each earlier move. Arithmetic in the company's colour, never green or red, and never a forecast. */
export function IfItRepeats({ share, past, whole }: { share: number; past: readonly Followed[]; whole: string }) {
  const names = riseNames(past);
  const rows = past.map((one, at) => ({ name: `${names[at]}, ${percent(moveOf(one))}`, value: (share * moveOf(one)) / 100 }));
  const rise = Math.max(0, ...rows.map(({ value }) => value));
  const fall = Math.max(0, ...rows.map(({ value }) => -value));
  const span = rise + fall || 1;
  const nought = (fall / span) * 100;
  return (
    <>
      <p className={LABEL}>{`${whole.charAt(0).toUpperCase()}${whole.slice(1)}, if it repeats`}</p>
      <ul className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-[8px] text-sub">
        {rows.map(({ name, value }) => (
          <li key={name} data-pair-row className="col-span-full grid min-h-[28px] grid-cols-subgrid items-center">
            <span className="tabular-nums text-ink-2">{name}</span>
            <span aria-hidden className="relative block h-[12px]">
              <span className="absolute inset-y-[-6px] w-px bg-line-strong" style={{ left: `${nought}%` }} />
              <span className={`absolute inset-y-0 min-w-[2px] bg-series-1 ${value < 0 ? 'rounded-l-[4px]' : 'rounded-r-[4px]'}`} style={value < 0 ? { right: `${100 - nought}%`, width: `${(-value / span) * 100}%` } : { left: `${nought}%`, width: `${(value / span) * 100}%` }} />
            </span>
            <span className="text-right font-semibold tabular-nums text-ink">{percent(value)}</span>
          </li>
        ))}
      </ul>
      <Small><span className="block">Your share times each earlier move.</span><span className="block">It is not a forecast.</span></Small>
    </>
  );
}
