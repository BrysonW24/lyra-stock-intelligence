import { LoadingFrame } from '@/components/explore/ExploreLoading';
import { LoadingWatchdog } from '@/components/LoadingWatchdog';
import { PageHeader } from '@/components/ScreenKitForms';
import { RecordOutline, TITLE, UNDER_TITLE } from '@/components/track-record/RecordOutline';

/** Track Record on its way: the page as it first draws itself, before its figures. It has no Back, as the page has none. */
export default function TrackRecordLoading() {
  return (
    <LoadingFrame>
      <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] xl:max-w-none">
        <PageHeader title={TITLE} sub={UNDER_TITLE} />
        <RecordOutline />
        <LoadingWatchdog />
      </div>
    </LoadingFrame>
  );
}
