import { AppShell } from '@/components/AppShell';
import { DataUnavailable } from '@/components/DataUnavailable';
import { Notice } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { IdeaMessage, NoMessagesYet, PastMessages, PlainMessage } from '@/components/goal/GoalMessage';
import { LoopTry } from '@/components/loop/LoopTry';
import { CircleStore } from '@/lib/circle/store';
import { communitySignupHref } from '@/lib/community';
import { getDashboardData } from '@/lib/data';
import { isDay } from '@/lib/goal';
import { getsGoalMessages } from '@/lib/goal-messages/owner';
import { closesReader, readKeptMessages, readPictures } from '@/lib/goal-messages/read';
import { becameOf } from '@/lib/goal-messages/since';
import { dayLabel } from '@/lib/local-day';
import { createSupabaseServerClient, createSupabaseServiceClient } from '@/lib/supabase/server';

export const metadata = { title: 'Goal message' };
export const dynamic = 'force-dynamic';

/**
 * The reader's own past goal messages and what became of each idea (goal-message-b-v3.html, frames 2 and 2b). It opens
 * the newest, or the one of `?day=`. Open only to the accounts the message goes to. It reads what is already kept:
 * nothing is saved, and nothing is sent.
 */
export default async function GoalMessagePage({ searchParams }: { searchParams?: Promise<{ day?: string }> }) {
  const solo = !(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const [data, params, client] = await Promise.all([getDashboardData(), searchParams, createSupabaseServerClient().catch(() => null)]);
  const user = client ? ((await client.auth.getUser().catch(() => null))?.data.user ?? null) : null;
  const mine = client !== null && user !== null && data.mode === 'supabase' && data.lookAround !== true;
  // Null when it could not be told whose messages these are, which opens nothing.
  const open = mine ? await getsGoalMessages({ client: createSupabaseServiceClient(), ownerIds: () => new CircleStore().ownerIds() }, user.id).catch(() => null) : false;
  const kept = mine && open ? await readKeptMessages(client, user.id).catch(() => null) : null;
  const asked = params?.day;
  const message = kept?.find(({ day }) => day === asked) ?? kept?.[0] ?? null;
  // With no message to show (signed out, say), the page still says which day its link asked for.
  const day = message?.day ?? (isDay(asked) ? asked : null);

  const closes = closesReader();
  const [pictures, past] = await Promise.all([
    client && message?.said.kind === 'idea' ? readPictures(client, message.said.idea, message.day, closes) : null,
    Promise.all(
      (kept ?? []).filter((other) => other !== message).map(async (other) => ({
        message: other,
        ...(other.said.kind === 'idea' ? { became: becameOf(await closes(other.said.idea.symbol), other.said.idea.closeOn) } : {}),
      })),
    ),
  ]);

  return (
    <AppShell data={data}>
      <div className="mx-auto max-w-3xl space-y-[16px] pb-28 text-ink lg:max-w-[1160px] xl:pb-6">
        <PageHeader title="Goal message" sub={day ? dayLabel(day) : undefined} backHref="/goal" />
        {solo ? (
          // Solo has no accounts, so a Sign in button there opens a page that says so.
          <Notice headline="Goal messages need a free Community account." lines={['Your goal works here without one.']} link={{ label: 'Create a free account', href: communitySignupHref('solo-goal-message') }} />
        ) : !mine ? (
          <Notice headline="Sign in to see your goal messages." link={{ label: 'Sign in', href: '/auth/login' }} />
        ) : open === false ? (
          <Notice headline="This page is not open to your account yet." lines={['Your goal and everything on its page work as before.']} link={{ label: 'Your goal', href: '/goal' }} />
        ) : !kept ? (
          <DataUnavailable what="your goal messages" />
        ) : !message ? (
          <NoMessagesYet />
        ) : (
          <>
            {message.said.kind === 'idea' && pictures ? (
              <IdeaMessage idea={message.said.idea} pictures={pictures} action={(symbol) => <LoopTry symbol={symbol} />} />
            ) : message.said.kind !== 'idea' ? (
              <PlainMessage kind={message.said.kind} lines={message.said.lines} />
            ) : null}
            <PastMessages rows={past} />
          </>
        )}
      </div>
    </AppShell>
  );
}
