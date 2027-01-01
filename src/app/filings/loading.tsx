import { ExploreLoading, OutlineCard, OutlineChips } from '@/components/explore/ExploreLoading';

/** Company filings on its way (explore-filings-v3.html, frame 3): the count over its bar, the chips, then the first day. */
export default function FilingsLoading() {
  return (
    <ExploreLoading followsText title="Company filings" sub="Checking SEC filings" narrow>
      <OutlineCard lines={[[16, '60%'], [40, '20%'], [8, '100%'], [20, '80%']]} />
      <OutlineChips widths={['85%']} />
      <OutlineCard lines={[[20, '30%'], [44, '100%'], [20, '70%'], [44, '100%'], [20, '60%'], [44, '100%'], [20, '75%']]} />
    </ExploreLoading>
  );
}
