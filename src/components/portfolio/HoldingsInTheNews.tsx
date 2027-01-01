import { HeadlineRow, kitLabelClass, ListCard } from '@/components/ScreenKit';
import { OpeningRow } from '@/components/ScreenKitForms';
import type { HoldingNews, HoldingsNews } from '@/components/portfolio/read-holdings-news';
import { coverageHref } from '@/components/tickers/coverage-href';
import { dayWords, storiesWords, usualWords } from '@/lib/news/words';

/** The holdings listed before the rest are one row. */
const SHOWN = 5;
type Why = HoldingsNews['uncounted'][number]['why'];
const WHY: Record<Why, string> = {
  asx: 'No free source counts stories about ASX names yet',
  'not-us': 'The source covers US companies only',
  'not-read': 'Not counted that day',
};

/** One holding as drawn, with its tile; several left out for one reason share a row, so a long ASX list is not a long card. */
function LeftOut({ why, symbols }: { why: Why; symbols: string[] }) {
  const [first, second] = symbols;
  const title = symbols.length <= 2 ? symbols.join(' and ') : `${first}, ${second} and ${symbols.length - 2} more`;
  return <HeadlineRow symbol={symbols.length === 1 ? first : undefined} title={title} meta={WHY[why]} metaWraps />;
}

const Row = ({ symbol, stories, usual, top }: HoldingNews) => (
  <HeadlineRow symbol={symbol} title={symbol} meta={top ?? undefined} metaWraps value={storiesWords(stories)} valueNote={usualWords(stories, usual)} href={coverageHref(symbol)} />
);

/**
 * "Your holdings in the news today" on Portfolio (mockups/news-coverage-v3.html, frame 5): each holding's stories on the
 * last day counted, beside what it usually gets, with that day's newest headline. A holding that is not counted is
 * listed as that, so a missing count never reads as a quiet day.
 */
export function HoldingsInTheNews({ news }: { news: HoldingsNews | null }) {
  if (!news || news.rows.length === 0) return null;
  const { day, fresh, rows, uncounted } = news;
  const rest = rows.slice(SHOWN);
  return (
    <div data-testid="holdings-in-the-news">
      <ListCard title={fresh ? 'Your holdings in the news today' : 'Your holdings in the news'} sub={`Stories on ${dayWords(day)}, and what each usually gets`} foot={['Stories: Finnhub.', 'A count, not good or bad news.']}>
        {rows.slice(0, SHOWN).map((row) => <Row key={row.symbol} {...row} />)}
        {rest.length > 0 ? <OpeningRow name={`${rest.length} more ${rest.length === 1 ? 'holding' : 'holdings'}`}><ul>{rest.map((row) => <Row key={row.symbol} {...row} />)}</ul></OpeningRow> : null}
        {uncounted.length > 0 ? (
          <li className="pt-[12px]">
            <p className={kitLabelClass}>Not counted</p>
            <ul>
              {(Object.keys(WHY) as Why[]).map((why) => {
                const symbols = uncounted.filter((one) => one.why === why).map(({ symbol }) => symbol);
                return symbols.length > 0 ? <LeftOut key={why} why={why} symbols={symbols} /> : null;
              })}
            </ul>
          </li>
        ) : null}
      </ListCard>
    </div>
  );
}
