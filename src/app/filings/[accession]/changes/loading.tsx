import { ExploreLoading, OUTLINE_ROW, OutlineCard, OutlineWords } from '@/components/explore/ExploreLoading';

/** Two reports on their way: the count, then a row for each part. */
export default function ChangesLoading() {
  return (
    <ExploreLoading followsText title="What changed" sub={<OutlineWords />} backHref="/filings">
      <div className="mx-auto max-w-3xl">
        <OutlineCard lines={[[16, '40%'], [40, '60%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
      </div>
    </ExploreLoading>
  );
}
