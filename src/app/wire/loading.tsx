import { ExploreLoading, OutlineBlock, OutlineCard } from '@/components/explore/ExploreLoading';

/** Latest news on its way (explore-wire-v3.html): what is new today, the switch and the chips, then the first day. */
export default function WireLoading() {
  return (
    <ExploreLoading followsText title="Latest news" sub="Newest first">
      <OutlineCard lines={[[16, '55%'], [40, '20%'], [8, '100%'], [20, '70%']]} />
      <OutlineBlock height={52} />
      <OutlineBlock height={44} width="60%" />
      <OutlineCard lines={[[20, '30%'], [44, '100%'], [20, '80%'], [44, '100%'], [20, '70%'], [44, '100%'], [20, '75%']]} />
    </ExploreLoading>
  );
}
