#!/usr/bin/env node
// Replays the 100 labelled headline pairs through the rule that joins copies of one story, and prints the score.
//
//   node scripts/replay-story-pairs.mjs      Node 24 or later: it reads the rule's TypeScript file as it is
//
// It fails when a joined pair is too often two stories, because that hides a story from the reader, or when a row opens
// the wrong address. One wrong join while the target is still met is a warning that names the pair. A missed copy only
// shows a headline twice, so recall under its target is a warning and a line on the run's page, never a quiet pass.
import { appendFileSync, readFileSync } from 'node:fs';
import { groupReports } from '../src/lib/market-story/distinct-reports.ts';
import { TARGET, judge, report, score } from './lib/story-pairs.mjs';

const pairs = JSON.parse(readFileSync(new URL('../tests/story-pairs.json', import.meta.url), 'utf8'));
const result = score(pairs.map((pair) => judge(groupReports, pair)));
const page = report(result);
console.log(page);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, page);
if (result.recall < TARGET.recall) console.log(`::warning title=Story pairs::Recall is under its target: ${result.right} of ${result.same} copies were joined.`);
if (result.wrong.length > 0) console.log(`::warning title=Story pairs::Joined and should not be: pair ${result.wrong.map(({ id }) => id).join(', ')}.`);
if (result.precision < TARGET.precision || result.faulty.length > 0) {
  console.log('::error title=Story pairs::The rule joined two different stories too often, or showed a pair wrongly.');
  process.exit(1);
}
