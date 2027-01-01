import { ExploreLoading, OUTLINE_ROW, OutlineBlock, OutlineCard, OutlineWords } from '@/components/explore/ExploreLoading';

/** One filing on its way: what the price did since, then what the filing says. Without it, the list's own frame would show. */
export default function FilingLoading() {
  return (
    <ExploreLoading followsText title="Filing" sub={<OutlineWords />} backHref="/filings">
      <div className="mx-auto max-w-3xl space-y-[12px]">
        <OutlineCard lines={[[16, '60%'], [40, '30%'], [16, '70%'], [52, '100%'], [200, '100%']]} />
        <OutlineCard lines={[[20, '50%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
        <OutlineBlock height={44} />
      </div>
    </ExploreLoading>
  );
}
