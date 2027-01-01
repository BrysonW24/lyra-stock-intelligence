import { ExploreLoading, OutlineBlock, OutlineCard } from '@/components/explore/ExploreLoading';

/** New listings on its way (explore-ipos-v3.html): the switch, the listings on a line of dates, then a small chart each. */
export default function NewListingsLoading() {
  return (
    <ExploreLoading followsText title="New listings" sub="Recent and coming listings">
      <OutlineBlock height={52} />
      <OutlineCard lines={[[14, '60%'], [38, '20%'], [20, '100%'], [14, '50%']]} />
      <OutlineCard lines={[[20, '30%']]} tiles={{ count: 4, height: 108 }} />
    </ExploreLoading>
  );
}
