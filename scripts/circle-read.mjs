#!/usr/bin/env node
/**
 * Trigger one of the circle's scheduled reads - what .github/workflows/circle-reads.yml runs.
 *
 *   node scripts/circle-read.mjs morning               send the morning read (once per Sydney day)
 *   node scripts/circle-read.mjs evening --rehearsal   send it to the owners only, marked as a rehearsal
 *   node scripts/circle-read.mjs evening --rehearsal --short   the same, showing the owners the short read while it is
 *                                                      still switched off for everyone else (SHORT_READS_ENABLED)
 *   node scripts/circle-read.mjs morning --force       send again even if today's was sent
 *   node scripts/circle-read.mjs morning --accounts    connected accounts whose message time is due
 *                                                      (account-reads.yml; the kind only counts in a rehearsal)
 *   node scripts/circle-read.mjs morning --goal        the one goal message a day (goal-message.yml; the kind does not count)
 *
 * The request is signed with UPDATES_PUBLISH_SECRET exactly as the free market read's writer signs
 * its publish (src/lib/updates/publish-auth.ts): `x-lyra-signature: t=<unix seconds>,v1=<hmac>` over
 * `<timestamp>.<body>`. LYRA_CIRCLE_URL is the deployment that holds the Telegram bot (default: the
 * production app). Prints the counts the app returns; never a member, a ticker or a secret.
 * Exits 1 when the app refuses, errors, some sends failed, or the world board could not be read on
 * the retry firing (30+ minutes after the read's Sydney time) - so the schedule's failure pager fires.
 * Copies whose send slot could not be reserved are reported as skipped, not sent, and exit 1.
 * A firing before the read's Sydney time (too_early), a read already sent, and a circle switched off
 * (no invite code) are quiet exits.
 * A shared store that does not answer (`store_unreachable`) leaves the read unfinished (some copies
 * may have gone); the app marks one firing per read to page (exit 1) and later attempts leave the pager quiet. Circle Reads marks them failed after the pager step.
 * A circle that is not switched on yet (no secret here, or the app answers `not_configured`) is a
 * visible ::warning:: on the run and exit 0: four pages a day for a feature nobody turned on would
 * teach the founder to ignore the pager.
 */
import { createHmac } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const kind = process.argv[2];
const flags = new Set(process.argv.slice(3));
if (kind !== 'morning' && kind !== 'evening') {
  console.error('usage: node scripts/circle-read.mjs <morning|evening> [--rehearsal] [--short] [--force] [--accounts | --goal]');
  process.exit(2);
}
const secret = process.env.UPDATES_PUBLISH_SECRET?.trim() ?? '';
if (secret.length < 32) {
  console.log('::warning::circle-read: UPDATES_PUBLISH_SECRET is not set (32+ characters) - the circle is not switched on, nothing sent.');
  process.exit(0);
}
const base = (process.env.LYRA_CIRCLE_URL?.trim() || 'https://lyra.vivacityai.com.au').replace(/\/$/, '');
const goal = flags.has('--goal');
const audience = goal ? 'goal' : flags.has('--accounts') ? 'accounts' : undefined;
const body = JSON.stringify({ kind, audience, rehearsal: flags.has('--rehearsal') || undefined, short: flags.has('--short') || undefined, force: flags.has('--force') || undefined });
const timestamp = Math.floor(Date.now() / 1000);
const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

const res = await fetch(`${base}/api/circle/broadcast`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-lyra-signature': `t=${timestamp},v1=${signature}` },
  body,
  signal: AbortSignal.timeout(90_000),
}).catch((error) => ({ ok: false, status: 0, json: async () => ({ reason: error instanceof Error ? error.name : 'network' }) }));

/** Whether anything tries again: the day's last firing, a rehearsal and a forced send have nothing after them. */
const TRIES_AGAIN = 'Only unclaimed copies can go at a later scheduled firing. Check uncertain delivery before taking action.';

const result = await res.json().catch(() => ({}));
const { readId, status, rehearsal, recipients, delivered, failed, blocked, skipped, held, unanswered, sydneyUncertain, sydneyUnreadable, unreserved, note, short, missing, lateBy, announced, waiting, ideas, ideasUnread, reason, step, page } = result ?? {};

// A completed goal firing used to say "sent" even if its only copy was skipped. The transport,
// history and company data are independent. Only public counts and fixed labels belong in Actions.
if (goal && res.status === 200) {
  const counts = ['recipients', 'delivered', 'failed', 'blocked', 'skipped', 'waiting', 'ideas', 'acceptedEarlier', 'claimHeld', 'uncertain', 'retryable', 'refused', 'unrecorded'];
  const sources = ['scans', 'prior', 'month', 'companies', 'insiders', 'sales', 'earnings', 'outcomes', 'labelledOn', 'priceSource', 'yardsticks'];
  const missingSources = sources.filter((name) => Array.isArray(result?.missingSources) && result.missingSources.includes(name));
  const known = ['off', 'rule_stands', 'too_early', 'too_late', 'nobody_due', 'ideas_unreadable', 'sent'];
  const validCount = (key) => Number.isSafeInteger(result?.[key]) && result[key] >= 0;
  if (!known.includes(status) || !['delivered', 'failed', 'skipped'].every(validCount)) {
    console.log('::error::circle-read: incomplete goal response. Delivery unknown. Check the saved history before any action.');
    process.exit(1);
  }
  const totals = Object.fromEntries(counts.filter(validCount).map((key) => [key, result[key]]));
  const { acceptedEarlier, claimHeld, uncertain, retryable, refused, unrecorded } = totals;
  const priorOnly = delivered === 0 && failed === 0 && !waiting && !blocked && skipped > 0 && skipped === acceptedEarlier;
  const day = typeof result.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(result.day) ? result.day : undefined;
  // A single known quota gap can still leave every recipient with a sourced idea and
  // counterpoint. Do not infer recovery from Telegram acceptance or a filtered label.
  const salesLimited = result.salesLimited === true && ideasUnread === true &&
    Array.isArray(result.missingSources) && result.missingSources.length === 1 && result.missingSources[0] === 'sales';
  const covered = salesLimited && status === 'sent' && delivered > 0 && ideas === delivered &&
    recipients === delivered && !failed && !waiting && !blocked && !claimHeld && !uncertain && !refused &&
    !retryable && !unrecorded && !rehearsal && !flags.has('--rehearsal') && page == null;
  const sourceDiagnosis = ideasUnread ? (missingSources.length ? 'named' : 'unknown') : 'none';
  const summary = { http: res.status, day, salesLimited, rehearsal: rehearsal === true, ...totals, ideasUnread: ideasUnread === true, missingSources, sourceDiagnosis, page: typeof page === 'boolean' ? page : undefined };
  let outcome = status;
  if (status === 'sent') {
    if (failed) outcome = delivered ? 'partial' : uncertain ? 'uncertain' : 'failed';
    else if (delivered) outcome = 'accepted';
    else if (priorOnly) outcome = 'accepted_earlier';
    else if (claimHeld) outcome = 'claim_held';
    else if (waiting) outcome = 'waiting';
    else if (blocked) outcome = 'blocked';
    else outcome = 'skipped';
  } else if (status === 'rule_stands' && result.why) {
    outcome = result.why === 'sent_today' ? 'accepted_earlier' : 'nobody_due';
  }
  console.log(JSON.stringify({ ...summary, status: outcome }));
  if (outcome === 'accepted_earlier') console.log('circle-read: earlier acceptance recorded for this Sydney day. No new copy sent.');
  if (claimHeld) console.log('::warning::circle-read: existing claim without confirmed acceptance. Check the earlier firing. No resend.');
  if (uncertain) console.log('::error::circle-read: Telegram outcome uncertain. Claim kept. Do not resend.');
  if (retryable) console.log('::error::circle-read: temporary refusal. Only a later scheduled firing can retry.');
  if (refused) console.log('::error::circle-read: final refusal. Check the Telegram connection before the next day.');
  if (unrecorded) console.log('::error::circle-read: Telegram accepted a copy but its history is incomplete. Check storage. Do not resend.');
  // A real data failure pages even if Telegram accepted the message. Do not page twice for an
  // already accepted copy, or call an unconfirmed claim a prior success on an older deployment.
  if (covered) {
    console.log('::warning title=Goal company data::Sales cache over limit. Every accepted message included a company and disclosed the missing sales data. Do not resend.');
  } else if (ideasUnread) {
    const deferred = status === 'ideas_unreadable';
    const detail = deferred ? 'Deferred to the next firing.' : delivered ? (ideas ? 'Company data incomplete. Check the counts before any action.' : 'Telegram accepted a message without a company.') : 'No new acceptance.';
    console.log(`::${deferred || priorOnly ? 'warning' : 'error'} title=Goal company data::Check ${missingSources.join(', ') || 'unknown source or eligibility (legacy response)'}. ${detail}`);
    if (!deferred && !priorOnly) process.exit(1);
  }
  if (unrecorded || failed) process.exit(1);
} else {
  console.log(JSON.stringify({ http: res.status, readId, status, rehearsal, recipients, delivered, failed, blocked, skipped, held, unanswered, sydneyUncertain, sydneyUnreadable, unreserved, note, short, missing, lateBy, announced, waiting, ideas, ideasUnread, reason, step, page }));
}
if (status === 'off') {
  if (goal) {
    console.log('circle-read: the daily goal message is switched off on the app (GOAL_MESSAGE_ENABLED) - nothing sent.');
    process.exit(0);
  }
  console.log('circle-read: reads for connected accounts are switched off on the app (ACCOUNT_READS_ENABLED) - nothing sent.');
  process.exit(0);
}
if (res.status === 503 && (reason === 'not_configured' || reason === 'no_bot')) {
  console.log(`::warning::circle-read: the app says the circle is not switched on (${reason}) - nothing sent.`);
  process.exit(0);
}
if (res.status === 503 && reason === 'account_store_unavailable') {
  console.log('::error::circle-read: account access is unavailable. Check the database URL and service credentials on the app. Nothing sent by this firing.');
  process.exit(1);
}
if (res.status === 503 && reason === 'store_unreachable') {
  // The read was not finished. The app says `page: true` on one firing per read, so one outage is one page per read.
  const progress = !audience && step === 'check_if_sent'
    ? 'This attempt stopped before loading recipients. No copies went out on this attempt.'
    : 'Some copies may have gone out. Check delivery records before taking action.';
  if (page === false) {
    if (!audience && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'repeated_outage=true\n');
    console.log(`::warning::circle-read: Shared storage is still unavailable. ${progress} No repeat alert.`);
    process.exit(0);
  }
  console.log(`::error::circle-read: Shared storage is unavailable. ${progress}`);
  process.exit(1);
}
if (reason === 'error') {
  console.log(`::error::circle-read: the app stopped at this step: ${step ?? 'not said'}. Some copies may have gone. ${TRIES_AGAIN}`);
  process.exit(1);
}
if (status === 'circle_off') {
  console.log('::warning::circle-read: the circle is switched off on the app (no CIRCLE_INVITE_CODE) - nothing sent.');
  process.exit(0);
}
if (!goal && status === 'too_late') {
  console.log(`::error::circle-read: skipped, not sent: this firing came ${lateBy} minutes after the read's Sydney time, too late to send it. Members not reached earlier get no copy.`);
  process.exit(1);
}
if (status === 'too_early') {
  console.log("circle-read: this firing is before the read's Sydney time - a later firing sends it.");
  process.exit(0);
}
// Somebody's goal message could not be made or sent. The app says `page: true` at the day's last firing only.
if (goal && res.status === 200 && typeof page === 'boolean') {
  console.log(`::${page ? 'error' : 'warning'}::circle-read: a goal message could not be made or sent. The app's own log says why.${page ? '' : ' A later firing tries again.'}`);
  if (page || status === 'rule_stands') process.exit(page ? 1 : 0);
  // Anything else that went wrong at this firing is still told below.
}
// `why` is about one person and this log is public, so it only tells the two cases apart and is never printed.
if (status === 'rule_stands' && result.why) {
  if (result.why === 'sent_today') process.exit(0);
  console.log("::warning::circle-read: no goal message was sent: nobody was due. The app's own log says why.");
  process.exit(0);
}
if (reason === 'claim_unanswered') {
  console.log("::error::circle-read: it could not be told whether today's goal message has gone, so none was sent.");
  process.exit(1);
}
if (status === 'rule_stands') {
  console.log('::warning::circle-read: the rule that no line speaks of a goal still stands (src/lib/preferences/goal-message.ts) - nothing sent, a rehearsal included.');
  process.exit(0);
}
if (status === 'too_late') {
  console.log('::warning::circle-read: this firing came after midday in Sydney - anyone not yet sent today gets no goal message.');
  process.exit(0);
}
if (status === 'board_unreadable') {
  // The first firing warns and leaves it to the retry; the retry failing too means no read today.
  if (typeof lateBy === 'number' && lateBy >= 25) {
    console.log('::error::circle-read: the world board could not be read on the retry - no read went out.');
    process.exit(1);
  }
  console.log('::warning::circle-read: the world board could not be read - no read sent; the retry firing tries again.');
}
// The slot reservation did not answer (its database function or its key is missing, or the database is away). Those
// copies were skipped, so this run must never look like a read that went out.
if (typeof unreserved === 'number' && unreserved > 0) {
  console.log(`::error::circle-read: skipped, not sent: ${unreserved} copies. Their send slot could not be reserved. Check migration 165 and CIRCLE_DESTINATION_SLOT_KEY on the app. A later scheduled firing tries them again.`);
  process.exit(1);
}
// A Sydney read may already have arrived. Do not encourage a manual replay.
if ((typeof sydneyUncertain === 'number' && sydneyUncertain > 0) || (typeof sydneyUnreadable === 'number' && sydneyUnreadable > 0)) {
  console.log('::error::circle-read: held overlapping copies. Check Sydney delivery history for unconfirmed sends or failed reads before any action.');
  process.exit(1);
}
// Copies held because nobody could say whether the chat's linked account had stopped: the database
// could not be read and no earlier answer is remembered. Red the same hour, whatever else is switched on.
if (typeof unanswered === 'number' && unanswered > 0) {
  console.log(`::error::circle-read: ${unanswered} copies were held back: the accounts database could not be read and no earlier answer is kept. ${TRIES_AGAIN}`);
  process.exit(1);
}
if (!res.ok || (typeof failed === 'number' && failed > 0)) process.exit(1);
