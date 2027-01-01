'use client';

import { useState } from 'react';
import { BesideList, ChangePage, EntryRow, HISTORY_PAGE, HistoryWaits, historyKey, historyOf, useHistoryRead } from '@/components/portfolio/HoldingHistory';
import { useOpenedHolding } from '@/components/portfolio/HoldingPage';
import { useLaptop } from '@/components/onboarding/SetupScreen';
import { ListCard, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { byMonth, symbolOf } from '@/lib/holding-history';
import { howItWorks } from '@/lib/how-it-works-links';

/**
 * Every holding's entries, newest first, by month (holding-history-v3.html). It is the one place a holding that was
 * removed can still be looked up. An entry opens at the same address, so no ticker is ever in it.
 */
export function AllChangesView({ account }: { account: boolean }) {
  const { read, again } = useHistoryRead(account);
  const { openedKey, openHolding } = useOpenedHolding();
  const laptop = useLaptop();
  const [picked, setPicked] = useState<number | null>(null);
  const changes = read.state === 'ready' ? read.changes : [];
  const months = byMonth(changes);
  const find = (id: number | null | undefined) => changes.find((change) => change.id === id) ?? null;
  const opened = laptop ? null : find(historyOf(openedKey)?.change);
  const beside = laptop ? find(picked) ?? find(historyOf(openedKey)?.change) ?? months[0]?.changes[0] ?? null : null;
  return (
    <div className={HISTORY_PAGE} data-all-changes data-follows-text>
      {opened ? <ChangePage change={opened} onBack={() => window.history.back()} /> : null}
      {/* Kept in place under an opened entry, so Back finds the list as it was left. */}
      <div hidden={opened !== null} className={opened ? undefined : 'grid min-w-0 gap-[12px]'}>
        <PageHeader title="All changes" sub="Every holding, newest first" backHref="/portfolio" />
        {!months.length ? <HistoryWaits read={read} again={again} /> : (
          <BesideList change={beside} named>
            {months.map(({ month, changes: entries }) => (
              <ListCard key={month} title={month}>
                {entries.map((change) => {
                  const way = historyKey(symbolOf(change), change.id);
                  return <EntryRow key={change.id} named change={change} picked={beside?.id === change.id} way={way} onPress={() => (laptop ? setPicked(change.id) : openHolding(way))} />;
                })}
              </ListCard>
            ))}
            <SourceLine words="A holding you removed stays in this list until you delete your account." href={howItWorks('watchlistPortfolio')} />
          </BesideList>
        )}
      </div>
    </div>
  );
}
