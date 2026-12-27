import { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { SourceLine } from '@/components/ScreenKit';
import { ThemeRadar } from '@/components/themes/ThemeRadar';
import type { ThemesDay } from '@/components/themes/day';
import { readThemesDay } from '@/components/themes/read-day';
import { getDashboardData } from '@/lib/data';
import { readTurning } from '@/lib/market/turning-read';
import { RESEARCH_AS_OF } from '@/lib/research-as-of';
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
  const [data, turning] = await Promise.all([getDashboardData(), readTurning()]);
  return (
    <AppShell data={data}>
      <div className="grid min-w-0 grid-cols-1 gap-[12px] pb-28 xl:pb-6">
        <ThemeRadar
          themes={themes}
          day={day}
          newest={getCapitalEvents().slice(0, 8)}
          turning={turning}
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
