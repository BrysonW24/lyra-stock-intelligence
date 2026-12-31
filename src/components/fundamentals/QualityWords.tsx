import { Sentences } from '@/components/Sentences';
import { QUALITY_MAX } from '@/lib/fundamentals';

/** How the quality score is worked out: under the list, and one tap down from a company's own score. */
export function QualityWords() {
  return (
    <p className="text-sub leading-relaxed text-ink-2">
      <Sentences
        plain
        headline={`Quality is Lyra's blend, from 0 to ${QUALITY_MAX}.`}
        lines={[
          'Revenue growth is 40% of it, counted up to 50%.',
          'Gross margin is 30%.',
          'Free cash flow margin is 30%.',
          'Filings carry no share price, so no market value or price ratios are shown.',
        ]}
      />
    </p>
  );
}
