import { ExploreLoading, OUTLINE_ROW, OutlineCard, OutlineChips } from '@/components/explore/ExploreLoading';

/** Smart Money on its way (explore-smart-money-v3.html): the events on a line of dates, the chips, then the companies. */
export default function SmartMoneyLoading() {
  return (
    <ExploreLoading followsText title="Smart Money" sub="Government and big-tech money into small companies">
      <OutlineCard lines={[[14, '60%'], [38, '20%'], [20, '100%'], [14, '50%']]} />
      <OutlineChips widths={['18%', '30%', '24%']} />
      <OutlineCard lines={[[20, '40%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
    </ExploreLoading>
  );
}
