'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Mail, Send } from 'lucide-react';
import { Action, NOTICE_LINK, Notice, Tag, TextAction, kitLabelClass } from '@/components/ScreenKit';
import { ChoiceList, TextField } from '@/components/ScreenKitForms';
import { Sentences } from '@/components/Sentences';
import { FirstWeek } from '@/components/subscribe/FirstWeek';
import { SampleRead } from '@/components/subscribe/SampleRead';
import { SubscribeFrame, SubscribeMark } from '@/components/subscribe/SubscribeFrame';
import { TypedNames, useTypedNames } from '@/components/subscribe/TypedNames';
import { BRIEFING_NOT_YET, BRIEFING_WHEN } from '@/lib/briefing-schedule';
import { MAX_HOLDINGS, SUBSCRIBE_TOPICS, normaliseHoldings, type SubscribeChannel, type SubscribeTopic } from '@/lib/subscribe';

interface SubscribeFormProps {
  telegram: boolean;
  email: boolean;
  /** Whether the briefing is being sent now; false promises no time. */
  live?: boolean;
}

/** Where the reader is: the opening, or one of the three questions. */
type Screen = 'opening' | 'holdings' | 'topics' | 'channel';

type Stage =
  | { kind: 'form' }
  | { kind: 'telegram'; token: string; url: string; status: 'pending' | 'active' | 'unsubscribed' }
  | { kind: 'email' };

interface SubscribeResponse {
  ok: boolean;
  error?: string;
  channel?: SubscribeChannel;
  status?: string;
  token?: string;
  telegramUrl?: string;
}

const POLL_MS = 3_000;
const POLL_LIMIT_MS = 15 * 60_000;
/** Themes shown before "more": the six the briefing leads with. */
const THEMES_FIRST = 6;
const HOLDINGS_ONLY_ERROR = '"Just my holdings" needs at least one holding - add a ticker or pick a topic.';

/** The three promises on the opening. Their sentences sit behind How it works. */
const PROMISES: { name: string; why: string[] }[] = [
  { name: 'Source-checked', why: ['Every figure must appear on the page it was taken from, or the item is dropped before anyone sees it.'] },
  { name: 'Your holdings first', why: ['Items that touch what you hold lead, then the topics you chose, then the rest.'] },
  { name: 'Easy to leave', why: ['Reply STOP in Telegram, or tap the unsubscribe link in any email.', 'Nothing to delete.'] },
];

const CHIP = 'inline-flex min-h-11 items-center rounded-full border px-[16px] text-sub';
const CHIP_ON = `${CHIP} border-transparent bg-blue-tint font-semibold text-blue-info`;
const CHIP_OFF = `${CHIP} border-line-strong bg-panel text-ink-2`;
/** A small line under a button, 12px as drawn: `text-xs` grows to 14 in a paragraph on a phone. */
const SMALL = 'text-small leading-[1.6] text-ink-3';

/** Which of the three questions this is, as circle-subscribe-v3.html draws it: a strip for each, and the way back or on. */
function Steps({ step, onBack, onSkip }: { step: 1 | 2 | 3; onBack: () => void; onSkip?: () => void }) {
  const words = `${step} of 3`;
  return (
    <div className="flex items-center gap-[8px]">
      <div role="progressbar" aria-label="Sign-up" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step} aria-valuetext={words} className="flex min-w-0 flex-1 items-center gap-[8px]">
        <span aria-hidden className="shrink-0 text-small text-ink-3">{words}</span>
        {[1, 2, 3].map((strip) => (
          <span key={strip} className={`h-[4px] flex-1 rounded-full ${strip <= step ? 'bg-blue' : 'bg-track'}`} />
        ))}
      </div>
      <TextAction label="Back" onClick={onBack} />
      {onSkip ? <TextAction label="Skip" onClick={onSkip} /> : null}
    </div>
  );
}

/**
 * The opening and three short questions, one POST at the end. No account, no password: the API answers
 * with either a Telegram deep link (the bot learns the chat itself when they tap Start) or "check your
 * inbox". The same three questions in the same order as the one long form it replaced, and the same body.
 */
export function SubscribeForm({ telegram, email, live = false }: SubscribeFormProps) {
  const [screen, setScreen] = useState<Screen>('opening');
  /** Before the briefing starts, the opening asks for an email and nothing else. */
  const launchEmail = !live && email && screen === 'opening';
  const [channel, setChannel] = useState<SubscribeChannel>(telegram ? 'telegram' : 'email');
  const delivery = launchEmail ? 'email' : channel;
  const [holdingsText, setHoldingsText] = useState('');
  const [topics, setTopics] = useState<SubscribeTopic[]>([]);
  const [moreThemes, setMoreThemes] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: 'form' });
  /** Telegram was opened from here, so the page waits for Start. */
  const [opened, setOpened] = useState(false);
  const pollStartedAt = useRef<number>(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  const holdings = normaliseHoldings(holdingsText);
  const available = telegram || email;
  const typed = useTypedNames(holdings, screen === 'holdings');

  // A new screen takes focus at its question, so a screen reader hears where it is; not on first load.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [screen, stage.kind, opened]);

  function go(next: Screen) {
    moved.current = true;
    setError(null);
    setScreen(next);
  }

  function toggleTopic(id: SubscribeTopic) {
    setError(null);
    setTopics((current) => {
      if (current.includes(id)) return current.filter((topic) => topic !== id);
      // "Just my holdings" is a mode of its own: it stands alone, and picking a topic leaves it.
      if (id === 'holdings') return ['holdings'];
      return [...current.filter((topic) => topic !== 'holdings'), id];
    });
  }

  function topicsDone() {
    if (topics.includes('holdings') && holdings.length === 0) {
      setError(HOLDINGS_ONLY_ERROR);
      return;
    }
    go('channel');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!available) return;
    setError(null);
    if (!launchEmail && topics.includes('holdings') && holdings.length === 0) {
      setError(HOLDINGS_ONLY_ERROR);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel: delivery, email: address.trim(), topics: launchEmail ? [] : topics, holdings: launchEmail ? [] : holdings, source: 'subscribe-page' }),
      });
      const data = (await response.json()) as SubscribeResponse;
      if (!response.ok || !data.ok) {
        setError(data.error || 'Could not subscribe just now - try again shortly.');
        return;
      }
      moved.current = true;
      if (data.channel === 'telegram' && data.token && data.telegramUrl) {
        pollStartedAt.current = Date.now();
        setStage({ kind: 'telegram', token: data.token, url: data.telegramUrl, status: 'pending' });
      } else {
        setStage({ kind: 'email' });
      }
    } catch {
      setError('Could not reach Lyra - check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  // After the Telegram button: ask every few seconds whether the bot has heard /start from them.
  useEffect(() => {
    if (stage.kind !== 'telegram' || stage.status !== 'pending') return;
    const token = stage.token;
    const timer = setInterval(async () => {
      if (Date.now() - pollStartedAt.current > POLL_LIMIT_MS) {
        clearInterval(timer);
        // It no longer listens, so it asks for the tap again.
        setOpened(false);
        return;
      }
      try {
        const response = await fetch(`/api/subscribe?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
        const data = (await response.json()) as { ok: boolean; status?: Stage extends { status: infer S } ? S : never };
        if (data.ok && data.status === 'active') {
          setStage((current) => (current.kind === 'telegram' ? { ...current, status: 'active' } : current));
        }
      } catch {
        // A missed poll is not an error - the next one asks again.
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [stage, opened]);

  function openedTelegram() {
    pollStartedAt.current = Date.now();
    moved.current = true;
    setOpened(true);
  }

  const seeTheApp = (
    <Action quiet block href="/welcome">
      See the app
    </Action>
  );
  /** A screen whose first words are a notice still has the page's heading, for a screen reader. */
  const hiddenHeading = (
    <h1 ref={heading} tabIndex={-1} className="sr-only">
      The evening AI briefing
    </h1>
  );
  const question = (words: string, under: string[] = [], id?: string) => (
    <div>
      <h1 ref={heading} tabIndex={-1} id={id} className="text-title font-bold leading-[1.15] tracking-[-0.01em] text-ink outline-none">
        {words}
      </h1>
      {under.length ? <p className="text-sub text-ink-3"><Sentences plain headline={under[0]} lines={under.slice(1)} /></p> : null}
    </div>
  );

  if (stage.kind === 'telegram' && stage.status === 'active') {
    return (
      <SubscribeFrame>
        {hiddenHeading}
        <Notice headline="You are in" lines={[live ? `The first briefing arrives in Telegram ${BRIEFING_WHEN}.` : BRIEFING_NOT_YET]} />
        {live ? <FirstWeek /> : null}
        <Action block href="/welcome">
          See the app
        </Action>
        <p className={SMALL}>Reply STOP to the bot any time to end it.</p>
      </SubscribeFrame>
    );
  }

  if (stage.kind === 'telegram') {
    // One screen for before and after the tap, so the link that was tapped stays in the page while Telegram opens.
    return (
      <SubscribeFrame>
        {hiddenHeading}
        <Notice headline={opened ? 'Waiting for Telegram' : 'One tap left'} lines={[opened ? 'This page moves on when you press Start.' : 'Open Telegram and press Start.']} />
        {opened ? (
          <div aria-hidden data-outlines className="terminal-panel grid gap-[12px] rounded-card p-[16px]">
            <span className="block h-[16px] w-1/2 rounded-control bg-well" />
            <span className="block h-[20px] rounded-control bg-well" />
            <span className="block h-[52px] rounded-control bg-well" />
          </div>
        ) : null}
        <div onClick={openedTelegram}>
          <Action quiet={opened} block external href={stage.url}>
            {opened ? 'Open Telegram again' : 'Open Telegram'}
          </Action>
        </div>
        {seeTheApp}
      </SubscribeFrame>
    );
  }

  if (stage.kind === 'email') {
    return (
      <SubscribeFrame>
        {hiddenHeading}
        <Notice headline="Check your email" lines={['Tap the link to confirm.']} facts={[`Sent to ${address.trim()}`]} />
        {seeTheApp}
      </SubscribeFrame>
    );
  }

  const errorNote = error ? <Notice kind="trouble" headline={error} /> : null;
  /** What the reader agrees to, how to leave, and what is kept, under the button that sends the form. The first line is a legal one and stays. */
  const note = (
    <p id="subscribe-note" className={SMALL}>
      <span className="block">Research, not advice - Lyra never recommends.</span>
      {delivery === 'telegram' ? 'Reply STOP to leave' : 'Every email has an unsubscribe link'} ·{' '}
      <Link href="/privacy" className={NOTICE_LINK}>
        Privacy
      </Link>
    </p>
  );
  const offWhy = !available ? (
    <p id="subscribe-off-why" className="text-xs text-negative-soft">
      Subscriptions are not switched on in this environment yet.
    </p>
  ) : null;
  const submitButton = (words: string) => (
    <Action block type="submit" disabled={busy} waits={!available ? 'subscribe-off-why' : undefined}>
      {busy ? 'One moment...' : words}
    </Action>
  );
  const emailField = <TextField label="Email" type="email" inputMode="email" value={address} onChange={setAddress} placeholder="you@example.com" input={{ autoComplete: 'email', required: true }} />;
  const howLink = (
    <button type="button" aria-expanded={howOpen} aria-controls="subscribe-how" onClick={() => setHowOpen(!howOpen)} className={NOTICE_LINK}>
      How it works
    </button>
  );
  const how: ReactNode = (
    <div id="subscribe-how" hidden={!howOpen} className="space-y-2 text-sub text-ink-2">
      {PROMISES.map((promise) => (
        <p key={promise.name}>
          <Sentences headline={promise.name} headlineClassName="text-ink" lines={promise.why} />
        </p>
      ))}
      <p>
        <Sentences headline="Topics" headlineClassName="text-ink" lines={['None picked means every theme and every desk.', 'Your themes lead; a chosen desk is the only desk you get.']} />
      </p>
    </div>
  );

  if (screen === 'opening' && !live && email) {
    return (
      <SubscribeFrame>
        {hiddenHeading}
        <Notice kind="caution" headline="The briefing has not started yet" lines={['Leave your email and you will get it when it does.']} />
        <form onSubmit={submit} className="flex flex-col gap-[12px]" aria-describedby="subscribe-note">
          {emailField}
          {errorNote}
          {submitButton('Tell me when it starts')}
          {seeTheApp}
          {note}
        </form>
        <div className="flex flex-wrap items-center justify-between gap-x-[16px]">
          <TextAction label="Choose topics and delivery" onClick={() => go('holdings')} />
          <TextAction label="How it works" expanded={howOpen} onClick={() => setHowOpen(!howOpen)} />
        </div>
        {how}
      </SubscribeFrame>
    );
  }

  if (screen === 'opening') {
    return (
      <SubscribeFrame mark={false} wide>
        {/* On a phone one column: the words, the sample, the button. On a laptop the sample has the wider column on the right. */}
        <div className="grid gap-[12px] xl:grid-cols-[2fr_3fr] xl:grid-rows-[auto_1fr] xl:gap-x-[16px]">
          <div className="grid min-w-0 gap-[12px]">
            <SubscribeMark />
            {question('The evening AI briefing', ['What moved in AI, for investors'])}
          </div>
          <div className="min-w-0 xl:col-start-2 xl:row-span-2 xl:row-start-1">
            <SampleRead />
          </div>
          <div className="flex min-w-0 flex-col gap-[12px]">
            <ul aria-label="What to expect" className="flex flex-wrap gap-[8px]">
              {PROMISES.map((promise) => (
                <li key={promise.name}>
                  <Tag kind="plain">{promise.name}</Tag>
                </li>
              ))}
            </ul>
            {!live && available ? <Notice kind="caution" headline="The briefing has not started yet" lines={['Sign up and you will get it when it does.']} /> : null}
            <Action block onClick={() => go('holdings')} waits={!available ? 'subscribe-off-why' : undefined}>
              Get the briefing
            </Action>
            {offWhy}
            <p className={SMALL}>
              {live ? <span className="block">{`Sent ${BRIEFING_WHEN}.`}</span> : null} No account needed · {howLink}
            </p>
            {how}
          </div>
        </div>
      </SubscribeFrame>
    );
  }

  if (screen === 'holdings') {
    return (
      <SubscribeFrame mark={false}>
        <Steps
          step={1}
          onBack={() => go('opening')}
          onSkip={() => {
            setHoldingsText('');
            go('topics');
          }}
        />
        {question('What do you hold?', ['Optional.', 'News on these comes first.'])}
        <TextField
          label="Tickers"
          value={holdingsText}
          onChange={setHoldingsText}
          placeholder="NVDA, QQQ, CRWD"
          hint={holdings.length >= MAX_HOLDINGS ? `Lyra keeps the first ${MAX_HOLDINGS}.` : undefined}
          input={{ autoComplete: 'off', autoCapitalize: 'characters' }}
        />
        <TypedNames symbols={holdings} read={typed} />
        <Action block onClick={() => go('topics')}>
          Continue
        </Action>
      </SubscribeFrame>
    );
  }

  if (screen === 'topics') {
    const themes = SUBSCRIBE_TOPICS.filter((topic) => topic.group === 'theme');
    // A chosen theme is never hidden behind "more".
    const showAll = moreThemes || themes.slice(THEMES_FIRST).some((topic) => topics.includes(topic.id));
    const chip = (topic: (typeof SUBSCRIBE_TOPICS)[number]) => {
      const on = topics.includes(topic.id);
      return (
        <button key={topic.id} type="button" aria-pressed={on} onClick={() => toggleTopic(topic.id)} className={on ? CHIP_ON : CHIP_OFF} title={topic.blurb}>
          {topic.label}
        </button>
      );
    };
    return (
      <SubscribeFrame mark={false}>
        <Steps step={2} onBack={() => go('holdings')} />
        {question('What do you want to hear about?', ['None picked means everything'])}
        {/* The briefing's own spine: its themes (each a page in the app) and its four standing desks. */}
        <div className="grid gap-[12px]" role="group" aria-label="Topics">
          <p className={kitLabelClass}>Themes</p>
          <div className="flex flex-wrap gap-[8px]">
            {(showAll ? themes : themes.slice(0, THEMES_FIRST)).map(chip)}
            {!showAll && (
              <button type="button" onClick={() => setMoreThemes(true)} className={CHIP_OFF}>
                {themes.length - THEMES_FIRST} more
              </button>
            )}
          </div>
          <p className={kitLabelClass}>Desks</p>
          <div className="flex flex-wrap gap-[8px]">{SUBSCRIBE_TOPICS.filter((topic) => topic.group === 'desk').map(chip)}</div>
          <div className="flex flex-wrap gap-[8px]">{SUBSCRIBE_TOPICS.filter((topic) => topic.group === 'holdings').map(chip)}</div>
        </div>
        {errorNote}
        <Action block onClick={topicsDone}>
          Continue
        </Action>
      </SubscribeFrame>
    );
  }

  const channels = [
    ...(telegram ? [{ value: 'telegram' as const, label: 'Telegram', second: "One tap to open Lyra's bot", icon: Send }] : []),
    ...(email ? [{ value: 'email' as const, label: 'Email', second: 'Confirm by a link we send', icon: Mail }] : []),
  ];
  return (
    <SubscribeFrame mark={false}>
      <form onSubmit={submit} className="flex flex-col gap-[12px]" aria-describedby="subscribe-note">
        <Steps step={3} onBack={() => go('topics')} />
        {question('Where should it go?', undefined, 'subscribe-where')}
        {channels.length > 0 && (
          <div className="terminal-panel overflow-hidden rounded-card">
            <ChoiceList label="Where should it go?" labelledBy="subscribe-where" mark="pick" choices={channels} value={channel} onChange={setChannel} />
          </div>
        )}
        {delivery === 'email' && email ? emailField : null}
        {errorNote}
        {submitButton(delivery === 'telegram' ? 'Continue to Telegram' : 'Send me the briefing')}
        {offWhy}
        {note}
      </form>
    </SubscribeFrame>
  );
}
