import { ExploreLoading, OUTLINE_ROW, OutlineCard, OutlineChips, OutlineWords } from '@/components/explore/ExploreLoading';

/** Today's scan on its way (explore-radar-v3.html): the scan as a bar, the chips, then the names. */
export default function RadarLoading() {
  return (
    <ExploreLoading followsText title="Today's scan" sub={<OutlineWords />} narrow>
      <OutlineCard lines={[[14, '40%'], [38, '50%'], [8, '100%'], [14, '70%']]} />
      <OutlineChips widths={['18%', '24%', '26%']} />
      <OutlineCard lines={[[20, '40%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
    </ExploreLoading>
  );
}
