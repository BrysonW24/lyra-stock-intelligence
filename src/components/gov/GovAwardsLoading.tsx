import { LoadingBar, LoadingPart } from '@/components/LoadingBars';
import { PageHeader } from '@/components/ScreenKitForms';
import { AWARDS_SUB } from '@/components/gov/awards-words';

const CARD = 'terminal-panel min-w-0 rounded-panel p-[16px]';
const CHIPS = ['w-[56px]', 'w-[92px]', 'w-[78px]', 'w-[110px]'] as const;
const ROWS = ['w-[170px]', 'w-[140px]', 'w-[186px]', 'w-[152px]'] as const;

/**
 * Government contracts while USAspending is read, as explore-awards-v3.html draws it: the real header, then the page's
 * own shape in grey. The money over its line of dates, this week and who is winning, then every contract.
 */
export function GovAwardsLoading({ title }: { title: string }) {
  return (
    <section className="mx-auto grid w-full min-w-0 max-w-3xl grid-cols-1 gap-[12px] xl:max-w-none">
      <PageHeader title={title} sub={AWARDS_SUB} backHref="/" />
      <LoadingPart words="Reading USAspending">
        <div aria-hidden className="grid min-w-0 grid-cols-1 gap-[12px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-[16px]">
          <div className={`${CARD} xl:col-start-1 xl:row-start-1`}>
            <LoadingBar className="h-[14px] w-3/5" />
            <LoadingBar className="mt-[10px] h-[38px] w-2/5" />
            <LoadingBar className="mt-[10px] h-[20px] w-1/2" />
            <LoadingBar className="mt-[16px] h-[36px] w-full" />
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-[12px] xl:col-start-2 xl:row-span-2 xl:row-start-1">
            <div className={CARD}>
              <LoadingBar className="h-[14px] w-[110px]" />
              <LoadingBar className="mt-[10px] h-3 w-[170px]" />
              <LoadingBar className="mt-[24px] h-[34px] w-full" />
            </div>
            <div className={`${CARD} grid gap-[12px]`}>
              <LoadingBar className="h-[20px] w-2/5" />
              {[0, 1, 2].map((row) => <LoadingBar key={row} className="h-[64px] w-full" />)}
            </div>
          </div>
          <div className={`${CARD} grid gap-[12px] xl:col-start-1 xl:row-start-2`}>
            <LoadingBar className="h-[20px] w-2/5" />
            <LoadingBar className="h-11 w-full" />
            <div className="flex gap-2 overflow-hidden">
              {CHIPS.map((width) => <LoadingBar key={width} className={`h-11 shrink-0 rounded-full ${width}`} />)}
            </div>
            {ROWS.map((width) => (
              <div key={width} className="flex min-h-[52px] items-center gap-[12px]">
                <LoadingBar className="h-9 w-9 shrink-0" />
                <span className="grid min-w-0 flex-1 gap-[7px]">
                  <LoadingBar className={`h-[14px] max-w-full ${width}`} />
                  <LoadingBar className="h-[10px] w-[120px]" />
                </span>
                <LoadingBar className="h-[14px] w-[56px] shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </LoadingPart>
    </section>
  );
}
