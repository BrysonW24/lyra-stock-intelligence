import { ExploreLoading, OUTLINE_ROW, OutlineCard, OutlineChips } from '@/components/explore/ExploreLoading';

/** What Lyra found on its way (explore-findings-v3.html): the chips, then the setups. */
export default function FindingsLoading() {
  return (
    <ExploreLoading followsText title="What Lyra found" sub="Setups written up, with their evidence">
      <OutlineChips widths={['18%', '28%', '36%']} />
      <OutlineCard lines={[[20, '40%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
    </ExploreLoading>
  );
}
