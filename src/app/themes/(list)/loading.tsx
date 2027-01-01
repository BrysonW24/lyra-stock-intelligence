import { ExploreLoading, OutlineCard, OutlineChips } from '@/components/explore/ExploreLoading';

/** Themes on its way (explore-themes-v3.html): the day, the chips, then the tiles, two across. */
export default function ThemesLoading() {
  return (
    <ExploreLoading followsText title="Themes" sub={undefined}>
      <OutlineCard lines={[[14, '40%'], [38, '50%'], [8, '100%']]} />
      <OutlineChips widths={['34%', '30%', '30%']} />
      <OutlineCard lines={[[20, '45%']]} tiles={{ count: 6, height: 152 }} />
    </ExploreLoading>
  );
}
