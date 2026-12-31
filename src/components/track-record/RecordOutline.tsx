import { ChartOutline } from '@/components/ScreenKitCharts';

/** The page's one name, here, in the menu and on every link to it (ruled 26 Dec 2026). What it holds goes under it. */
export const TITLE = 'Track Record';
export const UNDER_TITLE = 'How past signals did';

/** The shape the verdict card will take, so the page does not jump when it arrives. The page's own loading screen draws it too. */
export function RecordOutline() {
  return (
    <div className="xl:grid xl:grid-cols-[2fr_3fr] xl:gap-[16px]">
      <section aria-busy="true" aria-label="Does the score beat simply holding?" className="terminal-panel rounded-panel px-4 pt-4">
        <p role="status" className="pb-[12px] text-sub text-ink-3">
          Measuring the record...
        </p>
        <ChartOutline />
      </section>
    </div>
  );
}
