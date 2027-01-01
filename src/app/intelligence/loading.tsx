import { ExploreLoading, OutlineBlock, OutlineCard } from '@/components/explore/ExploreLoading';

/** News that matters on its way (explore-intelligence-v3.html): the chips, the three names over their bars, then the stories. */
export default function IntelligenceLoading() {
  return (
    <ExploreLoading followsText title="News that matters" sub="On the names Lyra scans" narrow>
      <div className="space-y-[12px] xl:grid xl:grid-cols-2 xl:items-start xl:gap-[16px] xl:space-y-0">
        <div className="min-w-0 space-y-[12px]">
          <OutlineBlock height={44} width="90%" />
          <OutlineCard lines={[[20, '45%'], [44, '100%'], [8, '100%'], [44, '100%'], [8, '100%'], [44, '100%'], [8, '100%']]} />
        </div>
        <OutlineCard lines={[[20, '30%'], [44, '100%'], [8, '100%']]} />
      </div>
    </ExploreLoading>
  );
}
