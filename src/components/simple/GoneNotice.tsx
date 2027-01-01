'use client';

import { useEffect, useState } from 'react';
import { Notice, TextAction } from '@/components/ScreenKit';
import { goneKey, type GoneCompany } from '@/lib/gone-told';
import { keepPutAway, putAwayForGood } from '@/lib/next-away';

/** Says once, at the top of Home, that a company this reader holds or watches has left the market. */
export function GoneNotice({ gone, reader }: { gone: GoneCompany[]; reader: string }) {
  const [away, setAway] = useState(false);
  // Safari drops the cookie after seven days unless a visit writes it again.
  useEffect(keepPutAway, []);
  if (away || gone.length === 0) return null;

  function gotIt() {
    for (const { listing } of gone) putAwayForGood(reader, goneKey(listing));
    setAway(true);
  }

  return (
    <section aria-label="Companies that left the market" className="grid gap-[8px]">
      {gone.map(({ listing, held }) => (
        <Notice
          key={listing.symbol}
          kind="caution"
          headline={`${listing.symbol}: ${listing.short}.`}
          lines={[listing.sentence, held ? 'Your holding is kept as you saved it.' : 'It stays on your watchlist until you remove it.']}
          link={{ label: `Source: ${listing.source.name}`, href: listing.source.url, external: true }}
        />
      ))}
      <div className="flex justify-end"><TextAction label="Got it" onClick={gotIt} /></div>
    </section>
  );
}
