import { OutlineBlock } from '@/components/explore/ExploreLoading';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { PageHeader } from '@/components/ScreenKitForms';

const CARD = 'terminal-panel rounded-panel px-[16px] pb-[16px] pt-[12px]';

/** Appearance while its two saved choices are read: its cards with grey outlines where the pictures go. The frame round it is Account's own. */
export default function AppearanceLoading() {
  return (
    <div aria-busy="true" className="mx-auto max-w-xl space-y-[12px] xl:max-w-[1160px]">
      <PageHeader backHref="/account" title="Appearance" />
      <p role="status" className="sr-only">Loading Appearance</p>
      <div aria-hidden className="grid grid-cols-[minmax(0,1fr)] gap-[12px] xl:grid-cols-3 xl:items-start xl:gap-[16px]">
        {['Theme', 'View'].map((name) => (
          <div key={name} className={CARD}>
            <p className="mb-[8px] text-body font-[650] text-ink">{name}</p>
            <div className="grid grid-cols-2 gap-[12px]">
              <OutlineBlock height={139} />
              <OutlineBlock height={139} />
            </div>
          </div>
        ))}
        <div className={CARD}>
          <OutlineBlock height={96} />
        </div>
      </div>
      <LoadingWatchdog />
    </div>
  );
}
