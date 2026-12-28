import type { Metadata } from 'next';
import { ListCard } from '@/components/ScreenKit';
import { CardPage, CardSource, ChecksNotRun, MeasureRow, ScoredMeasures } from '@/components/transparency/CardRows';
import { checkedAt, measuresOf } from '@/components/transparency/cardWords';
import { readCard } from '@/components/transparency/readCard';

export const metadata: Metadata = {
  title: 'All six measures',
  description: "Lyra runs five checks when this page opens and reads the recovery score from the model’s training run.",
};

// Five checks run locally. Recovery is a stored measurement with a separate date.
export const dynamic = 'force-dynamic';

/**
 * The system card's six measures, as transparency-v3.html's "All six measures" draws them: the three that pass or fail
 * with a dot and a tag each, then the three that are a score, each a bar on its scale. A failing check says Failing; the
 * recovery signal has no pass line, so it shows its figure alone.
 */
export default function MeasuresPage() {
  const { card } = readCard();
  const measures = card ? measuresOf(card.evaluations) : [];
  return (
    <CardPage title="All six measures" sub={card ? `Five checks ran at ${checkedAt(new Date())} Sydney time.` : 'Checks unavailable'} backHref="/transparency/rules">
      {card ? <p className="text-sub text-ink-3">The recovery score was recorded when the model was trained.</p> : null}
      {card ? (
        <>
          <ListCard label="Checks that pass or fail">
            {measures.filter((measure) => !measure.score).map((measure) => (
              <MeasureRow key={measure.name} measure={measure} />
            ))}
          </ListCard>
          <ScoredMeasures measures={measures} />
        </>
      ) : (
        <ChecksNotRun />
      )}
      <CardSource href="/transparency" />
    </CardPage>
  );
}
