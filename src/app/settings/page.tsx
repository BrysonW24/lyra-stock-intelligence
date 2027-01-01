import { Database, Palette } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PlainRow } from "@/components/ScreenKit";
import { PageHeader } from "@/components/ScreenKitForms";
import { SettingsPanel } from "@/components/SettingsPanel";
import { ScanSettings } from "@/components/settings/ScanSettings";
import { getDashboardData } from "@/lib/data";
import { readScanLines } from "@/lib/watch-lines";

// Headed as the menu, search and Advanced name it. learn-settings-v3.html says Settings; Lyra-comms chose this name, 27 Dec 2026.
export const metadata = { title: "Scan list" };

/**
 * With an account, the names Lyra scans with their prices, then the other settings (learn-settings-v3.html).
 * On Solo, the names it has daily prices for and where your data lives (account-scan-list-v3.html).
 */
export default async function SettingsPage() {
  const data = await getDashboardData();

  if (data.mode === "supabase") {
    return (
      <AppShell data={data}>
        <div data-follows-text className="space-y-[12px] pb-28 xl:pb-6">
          <PageHeader backHref="/account/advanced" title="Scan list" sub="What Lyra scans" />
          {/* Not waited for: the list is drawn at once and the lines join it. */}
          <ScanSettings data={data} lines={readScanLines(data)} readAt={new Date().toISOString()} />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell data={data}>
      <div data-follows-text className="space-y-[12px] pb-28 xl:pb-6">
        <PageHeader backHref="/account/advanced" title="Scan list" />
        <SettingsPanel
          data={data}
          navigation={
            <>
              <PlainRow name="Appearance" href="/account/appearance" icon={Palette} chevron />
              {/* Off the Explore menu, so it is reached from here. */}
              <PlainRow name="Stored data" href="/data" icon={Database} chevron />
            </>
          }
        />
      </div>
    </AppShell>
  );
}
