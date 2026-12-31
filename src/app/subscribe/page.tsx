import type { Metadata } from 'next';
import { Action, Notice } from '@/components/ScreenKit';
import { FirstWeek } from '@/components/subscribe/FirstWeek';
import { SubscribeForm } from '@/components/subscribe/SubscribeForm';
import { SubscribeFrame } from '@/components/subscribe/SubscribeFrame';
import { BRIEFING_NOT_YET, BRIEFING_WHEN, subscriberBriefingIsOn } from '@/lib/briefing-schedule';
import { subscribeAvailability } from '@/lib/subscribe-server';

export const metadata: Metadata = {
  title: 'The evening AI briefing',
  description: 'What moved in AI for investors, checked against the original sources, on Telegram or by email.',
};

export const dynamic = 'force-dynamic';

interface SubscribePageProps {
  searchParams: Promise<{ confirmed?: string; unsubscribed?: string }>;
}

interface LinkResult {
  kind: 'info' | 'trouble';
  headline: string;
  line: string;
  /** Offers Subscribe again: the main button after a link that failed, a quiet one after leaving. */
  again?: 'main' | 'quiet';
  /** They are on the list, so the week ahead and how to leave are drawn. */
  joined?: true;
}

/**
 * What a link from an email lands on. Confirming a row that is already on lands on confirmed=1 too
 * (the confirm route treats "already" as done), so a second tap says the same "You are in".
 */
function linkResult(confirmed: string | undefined, unsubscribed: string | undefined, live: boolean): LinkResult | null {
  if (confirmed === '1') return { kind: 'info', headline: 'You are in', line: live ? `The first briefing arrives ${BRIEFING_WHEN}.` : BRIEFING_NOT_YET, joined: true };
  if (confirmed === '0') return { kind: 'trouble', headline: 'That link did not work', line: 'It may have expired or been used.', again: 'main' };
  if (unsubscribed === '1') return { kind: 'info', headline: 'Unsubscribed', line: 'Lyra will not email you again.', again: 'quiet' };
  if (unsubscribed === '0') return { kind: 'trouble', headline: 'That link did not work', line: 'Reply to any briefing email and we will take you off by hand.' };
  return null;
}

/**
 * The front door for people who do not want the app: one URL, three short questions, Telegram or email.
 * Public (middleware allows /subscribe). Drawn in the kit on the app's own theme, so it follows light and
 * dark like every other screen. The confirmation and unsubscribe links land back here with their result.
 */
export default async function SubscribePage({ searchParams }: SubscribePageProps) {
  const { confirmed, unsubscribed } = await searchParams;
  const availability = subscribeAvailability();
  const live = subscriberBriefingIsOn();
  const result = linkResult(confirmed, unsubscribed, live);

  return (
    <main className="min-h-[100dvh] bg-ground px-[16px] pb-[calc(24px+env(safe-area-inset-bottom))] pt-[calc(12px+env(safe-area-inset-top))] text-ink">
      {result ? (
        <SubscribeFrame>
          <h1 className="sr-only">The evening AI briefing</h1>
          <Notice kind={result.kind} headline={result.headline} lines={[result.line]} />
          {result.joined && live ? <FirstWeek /> : null}
          {result.again ? (
            <Action block quiet={result.again === 'quiet'} href="/subscribe">
              Subscribe again
            </Action>
          ) : null}
          <Action block quiet={!result.joined} href="/welcome">
            See the app
          </Action>
          {result.joined ? <p className="text-small leading-[1.6] text-ink-3">Every email carries an unsubscribe link.</p> : null}
        </SubscribeFrame>
      ) : (
        <SubscribeForm telegram={availability.telegram} email={availability.email} live={live} />
      )}
    </main>
  );
}
