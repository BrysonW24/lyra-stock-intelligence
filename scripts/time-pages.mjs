#!/usr/bin/env node
/**
 * Times the main pages of the live app as a visitor in Look around, and fails when one is slower than its target.
 *
 * What is timed is the page itself, as it arrives: the first of it, its main part, and the last of it. The main part is
 * up when the page's own frame is in place, which is known by the bottom bar: no loading screen sends one. A page may go
 * through two loading screens, so the first one going is not it. Drawing the page on a phone comes on top.
 *
 * Each page is asked for twice, the second round after the first has gone all the way round. One slow answer can be a
 * server starting or a busy moment, so a page is over only when both are. It asks for nothing else, has no account and no
 * secret, and so it cannot time a signed-in page. A runner far from the app adds its distance, which is printed.
 *
 *   APP_BASE_URL=https://... node scripts/time-pages.mjs
 */
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The founder's target for the main part of a page, 27 December 2026. */
export const TARGET_MS = 1_500;
export const PAGES = [
  ['Home', '/'],
  ['Updates', '/updates'],
  ['Portfolio', '/portfolio'],
  ['Watchlist', '/watchlist'],
  ['A stock page', '/tickers/NVDA'],
  ['Calendar', '/calendar'],
  ['Models', '/models'],
  ['Account', '/account'],
];
const PATIENCE_MS = 45_000;
const OWN_BAR = 'aria-label="Primary"';

/**
 * Where in the page's text its main part is in place, or -1 when it never is. React sends what had to wait at the end, in
 * hidden pieces, and a line of script moves each to its place: into a waiting outline (B) or into another piece (P). So
 * the frame is up once every piece around it has been moved. A frame that did not wait is there as it comes.
 */
export function mainPartAt(text) {
  let inside = text.indexOf(OWN_BAR);
  let up = inside;
  while (inside >= 0) {
    const piece = [...text.slice(0, inside).matchAll(/<div hidden id="(S:[0-9a-f]+)">/g)].at(-1)?.[1];
    if (!piece) return up;
    // $RC names the outline first and the piece second. $RS, piece into piece, is the other way round.
    const move = new RegExp(`\\$R[CR]\\("(B:[0-9a-f]+)","${piece}"|\\$RS\\("${piece}","(P:[0-9a-f]+)"`).exec(text);
    if (!move) return -1;
    // Its last letter: the line does nothing until all of it has come.
    up = Math.max(up, move.index + move[0].length - 1);
    const place = text.indexOf(`<template id="${move[1] ?? move[2]}"`);
    // A piece is never moved into itself or into a later one. Were that ever sent, this stops and does not go round.
    inside = place < inside ? place : -1;
  }
  return -1;
}

/** One reading: { ok, first, main, end } in milliseconds from asking and the page's size, or { ok: false, why }. */
export async function timePage(address) {
  const asked = performance.now();
  const since = () => Math.round(performance.now() - asked);
  try {
    const answer = await fetch(address, {
      redirect: 'manual',
      signal: AbortSignal.timeout(PATIENCE_MS),
      // Not packed, so each part is seen when it was sent.
      headers: { cookie: 'lyra_demo=1', accept: 'text/html', 'accept-encoding': 'identity', 'user-agent': 'lyra-time-pages' },
    });
    if (answer.status !== 200 || !answer.body) return { ok: false, why: `it answered ${answer.status}` };
    const words = new TextDecoder();
    const parts = [];
    let text = '';
    for await (const part of answer.body) {
      const came = since();
      text += words.decode(part, { stream: true });
      parts.push({ came, upTo: text.length });
    }
    if (!text) return { ok: false, why: 'it answered with an empty page' };
    const at = mainPartAt(text);
    // An error page answers 200 too, and quickly.
    if (at < 0) return { ok: false, why: 'the page itself never came' };
    return { ok: true, first: parts[0].came, main: parts.find(({ upTo }) => upTo > at).came, end: parts.at(-1).came, kb: Math.round(text.length / 1024) };
  } catch (error) {
    return { ok: false, why: error?.name === 'TimeoutError' ? `it had not finished after ${PATIENCE_MS / 1000} seconds` : 'it did not answer' };
  }
}

/** Over only when no reading met the target. A page that never answered has not met it. */
export function judge(readings, target = TARGET_MS) {
  if (readings.some((reading) => reading.ok && reading.main <= target)) return 'within';
  return readings.some((reading) => reading.ok) ? 'over' : 'not timed';
}

const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
const size = (readings) => { const read = readings.findLast((reading) => reading.ok); return read ? `${read.kb.toLocaleString('en-AU')} KB` : 'none'; };
const said = (reading, key) => (reading.ok ? seconds(reading[key]) : reading.why);
export function report(pages, distance) {
  const rows = pages.map(({ name, path, readings }) => {
    const verdict = judge(readings);
    return `| ${name} \`${path}\` | ${readings.map((reading) => said(reading, 'main')).join(' | ')} | ${readings.map((reading) => (reading.ok ? seconds(reading.end) : 'none')).join(', ')} | ${size(readings)} | ${verdict === 'within' ? 'yes' : `**${verdict}**`} |`;
  });
  return [
    `Target: the main part of a page within ${seconds(TARGET_MS)}. A page is over when both visits were.`,
    '',
    '| Page | Main part, first visit | Main part, second visit | Whole page | Size, unpacked | Within target |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    `Read as a visitor in Look around. The runner's own distance is in each figure: ${distance === null ? "the app's smallest answer never came" : `the app's smallest answer took ${seconds(distance)}`}. A signed-in page, and the time to draw it on a phone, are not timed here.`,
  ].join('\n');
}

/** How long the app's smallest answer takes, which is mostly the way there and back. Null when it did not answer. */
async function timeSmallest(base) {
  const asked = performance.now();
  try {
    await (await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(PATIENCE_MS) })).text();
    return Math.round(performance.now() - asked);
  } catch {
    return null;
  }
}

export async function timeAll(base, { pages = PAGES, pauseMs = 3_000 } = {}) {
  const pause = () => new Promise((done) => { setTimeout(done, pauseMs); });
  // Twice, as the first also opens the connection. No page's time holds that.
  await timeSmallest(base);
  const distance = await timeSmallest(base);
  const timed = pages.map(([name, path]) => ({ name, path, readings: [] }));
  for (let round = 0; round < 2; round += 1) {
    for (const page of timed) {
      await pause();
      page.readings.push(await timePage(`${base}${page.path}`));
    }
  }
  return { timed, distance };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const base = (process.env.APP_BASE_URL || 'https://lyra.vivacityai.com.au').replace(/\/+$/, '');
  const { timed, distance } = await timeAll(base);
  const text = report(timed, distance);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  const slow = timed.filter(({ readings }) => judge(readings) !== 'within');
  for (const { name, path, readings } of slow) console.log(`::error::${name} (${path}) missed its target: ${readings.map((reading) => said(reading, 'main')).join(', then ')}.`);
  process.exitCode = slow.length ? 1 : 0;
}
