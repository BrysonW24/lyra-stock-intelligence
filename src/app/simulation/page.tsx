import { AppShell } from '@/components/AppShell';
import { DataUnavailable } from '@/components/DataUnavailable';
import { PageHeader } from '@/components/ScreenKitForms';
import { SimulationLab } from '@/components/simulation/SimulationLab';
import { getDashboardData } from '@/lib/data';
import { getUserConstraints } from '@/lib/ai/user-context';
import { readWhatIfStart } from '@/lib/trading/paper-bot-link';

export const metadata = { title: 'What-if tests' };

type SimulationPageProps = { searchParams?: Promise<{ [key: string]: string | string[] | undefined }> };

export default async function SimulationPage({ searchParams }: SimulationPageProps) {
  // A link from Ask names the company to open on (src/lib/trading/paper-bot-link.ts).
  const start = readWhatIfStart(await searchParams);
  const [data, constraints] = await Promise.all([getDashboardData(), getUserConstraints().catch(() => null)]);
  const soloMode = !(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  return (
    <AppShell data={data}>
      {/* The form draws its own header: "Example" sits beside the name until a figure is changed. */}
      {constraints?.unread ? (
        <div data-follows-text>
          <div className="mb-3"><PageHeader title="What-if tests" /></div>
          <DataUnavailable what="your cash and currency" />
        </div>
      ) : (
        <SimulationLab
          portfolio={data.portfolio}
          signals={data.signals}
          soloMode={soloMode}
          start={start ?? undefined}
          baseCurrency={constraints ? (constraints.baseCurrency ?? null) : undefined}
        />
      )}
    </AppShell>
  );
}
