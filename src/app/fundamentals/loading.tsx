import { ExploreLoading, OutlineBlock, OutlineChips } from '@/components/explore/ExploreLoading';

/** Company figures while it loads, as explore-fundamentals-v3.html draws it: the four chips, then four rows with their logos. */
export default function CompanyFiguresLoading() {
  return (
    <ExploreLoading followsText title="Company figures" sub="Latest annual figures, as filed" narrow>
      <OutlineChips widths={['90px', '84px', '80px', '80px']} />
      <div aria-hidden data-outline="card" className="terminal-panel grid gap-[12px] rounded-panel p-[16px]">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="grid grid-cols-[36px_minmax(0,1fr)] gap-[8px]">
            <OutlineBlock height={36} />
            <OutlineBlock height={36} />
          </div>
        ))}
      </div>
    </ExploreLoading>
  );
}
