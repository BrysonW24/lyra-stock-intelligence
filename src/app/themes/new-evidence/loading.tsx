import { ExploreLoading, OutlineBlock, OutlineCard, OutlineWords } from '@/components/explore/ExploreLoading';

/** New evidence on its way (explore-new-evidence-v3.html): the three counts, the week, then what came out. */
export default function NewEvidenceLoading() {
  return (
    <ExploreLoading followsText title="New evidence" sub={<OutlineWords />} backHref="/themes">
      <div aria-hidden className="grid grid-cols-3 gap-[8px]">
        {[0, 1, 2].map((tile) => <div key={tile} className="terminal-panel rounded-card p-[12px]"><OutlineBlock height={40} /></div>)}
      </div>
      <OutlineCard lines={[[14, '55%'], [72, '100%']]} />
      <OutlineCard lines={[[36, '100%'], [36, '100%'], [36, '100%'], [36, '100%']]} />
    </ExploreLoading>
  );
}
