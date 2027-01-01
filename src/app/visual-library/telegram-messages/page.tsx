import { TelegramChat } from '@/app/telegram/TelegramPreview';
import { AppShell } from '@/components/AppShell';
import { SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { exampleMessages } from '@/lib/circle/example';
import { getDashboardData } from '@/lib/data';

export const metadata = { title: 'Visual library: Telegram messages' };

/**
 * The messages Lyra sends on Telegram, so a browser can picture them: the morning, midday and evening reads and an
 * alert that gives a score. Each is written by the code that writes the real one, from made-up companies and figures,
 * so the picture changes when the message does. Nothing here is sent, and nothing links here from a reader's screen.
 */
export default async function VisualLibraryTelegramMessagesPage() {
  return (
    <AppShell data={await getDashboardData()}>
      <div className="mx-auto max-w-3xl space-y-[16px] pb-28 text-ink xl:pb-6">
        <PageHeader title="Telegram messages" sub="Made-up companies and figures, for measuring" backHref="/visual-library" />
        {exampleMessages().map(({ id, name, messages }) => (
          <section key={id} aria-label={name} data-telegram-message={id} className="space-y-[8px]">
            <h2 className="text-body font-[650] text-ink">{name}</h2>
            <TelegramChat messages={messages} />
          </section>
        ))}
        <SourceLine source="Buttons under a message are not drawn here · Made-up figures" />
      </div>
    </AppShell>
  );
}
