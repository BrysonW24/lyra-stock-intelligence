import { ExploreLoading, OUTLINE_ROW, OutlineBlock, OutlineCard } from '@/components/explore/ExploreLoading';

/** Well-known investors on their way (explore-investors-v3.html): the notice, the view switch, then the managers. */
export default function InvestorsLoading() {
  return (
    <ExploreLoading followsText title="Well-known investors" sub="What managers last disclosed">
      <OutlineCard lines={[[20, '60%'], [14, '80%']]} />
      <OutlineBlock height={52} />
      <OutlineCard lines={[[20, '40%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
    </ExploreLoading>
  );
}
