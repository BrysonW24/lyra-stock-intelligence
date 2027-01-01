import { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { ListCard, PlainRow, SourceLine } from '@/components/ScreenKit';
import { ThemeRadar } from '@/components/themes/ThemeRadar';
import type { ThemesDay } from '@/components/themes/day';
import { readThemesDay } from '@/components/themes/read-day';
import { getDashboardData } from '@/lib/data';
import { localDayIso } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';
import { readTurning } from '@/lib/market/turning-read';
import { evidenceWeek } from '@/lib/new-evidence';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
import { getThemeFacts, themesWithFacts } from '@/lib/theme-facts';
import { getCapitalEvents, getThemeCompanies, getThemes } from '@/lib/world-radar';

export const metadata = { title: 'Themes' };

const RESEARCH = `Lyra research, written ${RESEARCH_AS_OF}`;

/** Where the prices are from is said once there are some. */
async function Source({ day }: { day: Promise<ThemesDay | null> }) {
  return <SourceLine words={(await day) ? `${RESEARCH} · Prices: Yahoo Finance` : RESEARCH} />;
}

export default async function ThemesPage() {
  const themes = getThemes();
  // Not waited for: the themes show at once, and their figures arrive in the room kept for them.
  const day = readThemesDay(Object.fromEntries(themes.map(({ slug }) => [slug, getThemeCompanies(slug).map(({ symbol }) => symbol)])));
  const [data, turning, zone] = await Promise.all([getDashboardData(), readTurning(), savedZone()]);
  const came = evidenceWeek(localDayIso(new Date(), zone)).cameOut.length;
  return (
    <AppShell data={data}>
      <div data-follows-text className="grid min-w-0 grid-cols-1 gap-[12px] pb-28 xl:pb-6">
        <ThemeRadar
          themes={themes}
          day={day}
          newest={getCapitalEvents().slice(0, 8)}
          turning={turning}
          checked={Object.fromEntries(themesWithFacts().map((slug) => [slug, getThemeFacts(slug)!.checked]))}
          evidence={
            <ListCard label="New evidence">
              <PlainRow tall chevron name="New evidence" second={came ? `${came} ${came === 1 ? 'source' : 'sources'} came out this week` : 'Nothing new this week'} href="/themes/new-evidence" />
            </ListCard>
          }
          source={
            <Suspense fallback={<SourceLine words={RESEARCH} />}>
              <Source day={day} />
            </Suspense>
          }
        />
      </div>
    </AppShell>
  );
}
