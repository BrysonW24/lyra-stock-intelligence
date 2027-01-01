/** A theme by its companies' own accounts, and the companies with no figures (theme-company-figures-v3.html). */
import { FileText } from 'lucide-react';
import { Action, EmptyState, ListCard, Notice, PlainRow, SourceLine } from '@/components/ScreenKit';
import { OutlineBlock, OutlineCard } from '@/components/explore/ExploreLoading';
import { AccountMeasures } from '@/components/themes/AccountMeasures';
import { AskAgain } from '@/components/themes/AskAgain';
import { noYear, writtenDay } from '@/lib/local-day';
import { readThemeAccounts, type NoFigures, type ThemeAccounts } from '@/lib/theme-accounts';

type Named = { symbol: string; name: string };

/** Each company is kept on its own day, so more than one day is given as its first and last. */
const readWords = ({ from, to }: { from: string; to: string }) => (from === to ? `read ${writtenDay(to)}` : `read ${noYear(from)} to ${writtenDay(to)}`);

function DidNotLoad() {
  return (
    <>
      <Notice kind="trouble" headline="These figures did not load" lines={['Prices and the theme itself are not affected.']} />
      <AskAgain />
    </>
  );
}

/** Both measures, from what is kept. `themeHref` is the page its companies are on. */
export async function AccountsRead({ slug, companies, themeHref }: { slug: string; companies: readonly Named[]; themeHref: string }) {
  const accounts = await readThemeAccounts(companies);
  if (!accounts) return <DidNotLoad />;
  const { rows, missing, total, read } = accounts;
  const noneHref = `/themes/${slug}/accounts/none`;
  if (!read) {
    const abroad = missing.every(({ kind }) => kind === 'elsewhere');
    return (
      <section className="terminal-panel rounded-panel">
        <EmptyState
          icon={FileText}
          group="research"
          line={abroad ? 'No company here files with SEC' : 'No yearly figures to show yet'}
          second="Lyra reads yearly figures from SEC only."
          action={<Action quiet href={abroad ? themeHref : noneHref}>{abroad ? 'See its companies' : 'See why'}</Action>}
        />
      </section>
    );
  }
  return (
    <>
      <AccountMeasures rows={rows} total={total} missing={missing.length} noneHref={noneHref} />
      <SourceLine lines={[{ text: `SEC company accounts, ${readWords(read)}` }, { text: 'Years end on different days' }]} />
    </>
  );
}

/** The figure card and six bars, on their way. */
export function AccountsLoading() {
  return (
    <div aria-busy="true" className="space-y-[12px]">
      <p role="status" className="sr-only">Loading the figures</p>
      <OutlineCard lines={[[16, '40%'], [38, '60%']]} />
      <section className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
        <h2 className="text-body font-[650] text-ink">Sales growth</h2>
        <OutlineBlock height={52} />
        {Array.from({ length: 6 }, (_, at) => <OutlineBlock key={at} height={40} />)}
      </section>
    </div>
  );
}

const GROUPS: readonly { kind: NoFigures['kind']; title: string }[] = [
  { kind: 'elsewhere', title: 'Reports somewhere else' },
  { kind: 'thin', title: 'Not enough to compare' },
  { kind: 'unread', title: 'Not read lately' },
];

/** The companies with no figures, each with its reason. `opens` holds the names with a stock page to open. Null is a failed read. */
export function NoFiguresList({ accounts, opens, accountsHref }: { accounts: ThemeAccounts | null; opens: ReadonlySet<string>; accountsHref: string }) {
  if (!accounts) return <DidNotLoad />;
  if (accounts.missing.length === 0) {
    return (
      <section className="terminal-panel rounded-panel">
        <EmptyState icon={FileText} group="research" line="Every company here has figures" action={<Action quiet href={accountsHref}>See the figures</Action>} />
      </section>
    );
  }
  return (
    <>
      {GROUPS.map(({ kind, title }) => {
        const group = accounts.missing.filter((company) => company.kind === kind);
        if (group.length === 0) return null;
        return (
          <ListCard key={kind} title={title}>
            {group.map(({ symbol, name, why }) => {
              const href = opens.has(symbol) ? `/tickers/${encodeURIComponent(symbol)}` : undefined;
              return <PlainRow key={symbol} tall chevron={Boolean(href)} name={name} second={why} href={href} />;
            })}
          </ListCard>
        );
      })}
      <SourceLine source="A company is left out, never guessed" />
    </>
  );
}
