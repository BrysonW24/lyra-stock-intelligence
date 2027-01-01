import { ExploreLoading, OUTLINE_ROW, OutlineCard, OutlineWords } from '@/components/explore/ExploreLoading';

/** Small companies on its way (explore-small-caps-v3.html): the day over the map of themes, then the names under their order. */
export default function SmallCompaniesLoading() {
  return (
    <ExploreLoading followsText title="Small companies" sub={<OutlineWords />}>
      <OutlineCard lines={[[14, '50%'], [38, '34%'], [20, '60%'], [160, '100%']]} />
      <OutlineCard lines={[[20, '40%'], [44, '100%'], OUTLINE_ROW, OUTLINE_ROW, OUTLINE_ROW]} />
    </ExploreLoading>
  );
}
