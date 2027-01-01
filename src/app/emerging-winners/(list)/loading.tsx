import { ExploreLoading, OUTLINE_ROW, OutlineCard, OutlineChips } from '@/components/explore/ExploreLoading';

/** Rising names on its way (explore-emerging-winners-b-v3.html): the names scored as a bar, the themes, the chips, then the names. */
export default function RisingNamesLoading() {
  return (
    <ExploreLoading followsText title="Rising names" sub="Small companies that resemble past winners" narrow>
      <OutlineCard lines={[[14, '40%'], [38, '30%'], [8, '100%'], [14, '60%']]} />
      <OutlineCard lines={[[20, '30%'], [14, '50%']]} tiles={{ count: 4, height: 104 }} />
      <OutlineChips widths={['18%', '24%', '24%']} />
      <OutlineCard lines={[[20, '40%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
    </ExploreLoading>
  );
}
