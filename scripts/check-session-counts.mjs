#!/usr/bin/env node
/**
 * Checks one real market day: do Radar and Updates count the same names the same way?
 *
 * It opens the two pages once each in Look around (the read-only tour: one cookie, no account, nothing pressed), and counts
 * Updates' names again from Radar's own dots. It prints the day and the counts, and no price or move. Nothing is saved.
 *
 * Usage: APP_BASE_URL=https://... node scripts/check-session-counts.mjs
 * Exit 0 = they agree. Exit 1 = they do not. Exit 2 = not comparable: a page did not answer or has no counts, or the two
 * are on different days, as they can be while New York is open.
 */
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';
import { matchSession, radarCounts, updatesCounts } from './lib/session-counts.mjs';

const BASE = (process.env.APP_BASE_URL || 'https://lyra.vivacityai.com.au').replace(/\/$/, '');

function stop(why) {
  process.stdout.write(`session-counts: NOT COMPARABLE. ${why}\n`);
  process.exit(2);
}

async function page(path) {
  const answer = await fetch(`${BASE}${path}`, { headers: { cookie: 'lyra_demo=1', 'user-agent': 'session-count-check/1.0' }, signal: AbortSignal.timeout(90_000) }).catch(() => null);
  if (!answer?.ok) stop(`${path} did not answer`);
  return answer.text();
}

// The app's own list of names, loaded the way its tests load it.
const src = fileURLToPath(new URL('../src', import.meta.url));
const { module: app } = await runnerImport(`${src}/lib/demo-data.ts`, { configFile: false, logLevel: 'error', resolve: { alias: { '@': src } } });
const listed = app.demoDashboardData.tickers.filter((ticker) => ticker.isActive !== false).map((ticker) => ticker.symbol);
const radar = radarCounts(await page('/radar')) ?? stop('Radar shows no counts for a closed day');
const updates = updatesCounts(await page('/updates')) ?? stop('Updates shows no read');
const result = matchSession(radar, updates, listed);
if (!result.comparable) stop(result.faults[0]);

process.stdout.write(`session-counts: ${radar.day}\n`);
process.stdout.write(`  Radar: ${radar.sides.size + radar.unread} names, ${radar.up} up, ${radar.down} down, ${radar.flat} flat, ${radar.unread} unread\n`);
process.stdout.write(`  Updates: ${updates.read} names, ${updates.up} up, ${updates.down} down, ${updates.flat} flat\n`);
if (result.notOnRadar.length) process.stdout.write(`  Listed, with no move on Radar: ${result.notOnRadar.join(', ')}\n`);
for (const fault of result.faults) process.stdout.write(`  FAULT: ${fault}\n`);
process.stdout.write(result.faults.length ? 'session-counts: THEY DO NOT AGREE\n' : `session-counts: THE SAME ${result.names} NAMES, THE SAME COUNTS\n`);
process.exit(result.faults.length ? 1 : 0);
