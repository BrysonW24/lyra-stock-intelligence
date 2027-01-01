#!/usr/bin/env node
// Replays the 100 labelled headline pairs through the rule that joins copies of one story, and prints the score.
//
//   node scripts/replay-story-pairs.mjs      Node 24 or later: it reads the rule's TypeScript file as it is
//
// Require the full labelled sample, both quality thresholds and intact destinations in both orders.
import { appendFileSync, readFileSync } from 'node:fs';
import { groupReports } from '../src/lib/market-story/distinct-reports.ts';
import { TARGET, judge, report, score } from './lib/story-pairs.mjs';

const pairs = JSON.parse(readFileSync(new URL('../tests/story-pairs.json', import.meta.url), 'utf8'));
const result = score(pairs.map((pair) => judge(groupReports, pair)));
const page = report(result);
console.log(page);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, page);
if (result.recall < TARGET.recall) console.log(`::error title=Story pairs::Recall is under its target: ${result.right} of ${result.same} copies were joined.`);
if (result.wrong.length > 0) console.log(`::warning title=Story pairs::Joined and should not be: pair ${result.wrong.map(({ id }) => id).join(', ')}.`);
if (pairs.length !== 100 || new Set(pairs.map(pair => pair.id)).size !== 100 || result.recall < TARGET.recall || result.precision < TARGET.precision || result.faulty.length > 0) {
  console.log('::error title=Story pairs::Check pair count, precision, recall and source links above.');
  process.exit(1);
}
