'use client';

import { useEffect } from 'react';
import AppErrorBoundary from '@/app/error';
import { Action, Notice, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { isChunkLoadError } from '@/lib/chunk-reload';
import { localDayIso, sevenDaysTo } from '@/lib/local-day';

/** New evidence when the page did not load. A page file that went away in a deploy keeps the app's own words and its one reload. */
export default function NewEvidenceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const gone = isChunkLoadError(error);
  useEffect(() => {
    // The app's own boundary logs the one it handles.
    if (!gone) console.error('[lyra] new evidence error boundary:', error.digest ?? '', error);
  }, [error, gone]);

  if (gone) return <AppErrorBoundary error={error} reset={reset} />;
  return (
    <main data-follows-text className="mx-auto max-w-xl space-y-[12px] px-[16px] py-[12px]">
      <PageHeader title="New evidence" sub={sevenDaysTo(localDayIso(new Date()))} backHref="/themes" />
      <Notice kind="trouble" headline="The sources did not load" lines={['The themes still show, with the last check of each.']} />
      <Action wide onClick={reset}>Try again</Action>
      <Action quiet wide href="/themes">Open the themes</Action>
      <SourceLine source="Company filings and releases" />
    </main>
  );
}
