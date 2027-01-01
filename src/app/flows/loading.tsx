import { ExploreLoading, OUTLINE_ROW, OutlineCard, OutlineChips } from '@/components/explore/ExploreLoading';

/** Insiders and expansion on its way (explore-flows-v3.html): the chips, the 30 days as a bar and a line of days, then the trades. */
export default function FlowsLoading() {
  return (
    <ExploreLoading followsText title="Insiders and expansion" sub="Who is buying, and who is building" narrow>
      <OutlineChips widths={['14%', '18%', '18%', '30%']} />
      <OutlineCard lines={[[20, '60%'], [14, '50%'], [8, '100%'], [14, '55%'], [28, '100%']]} />
      <OutlineCard lines={[[20, '40%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
    </ExploreLoading>
  );
}
