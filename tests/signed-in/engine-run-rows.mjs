/**
 * One finished run of the Emerging Winner engine, for the picture of Model Lab "when the engine is switched on"
 * (learn-model-lab-v3.html, frame 4). Its names are the app's own example set, read from src/lib/emerging-winner/demo.ts,
 * so nothing is made up twice. Only the reader named here has it: every other reader's engine has never run.
 */
import { readFileSync } from 'node:fs';

/** The sentence before the data, and the mark after it. The file is written by a program, always in this form. */
const [OPENS, ENDS] = ['export const DEMO_QUEUE: EmergingWinnerQueue = ', ';'];

function exampleNames() {
  const text = readFileSync(new URL('../../src/lib/emerging-winner/demo.ts', import.meta.url), 'utf8').trimEnd();
  const at = text.indexOf(OPENS);
  if (at < 0 || !text.endsWith(ENDS)) throw new Error('demo.ts is no longer in the form engine-run-rows.mjs reads');
  return JSON.parse(text.slice(at + OPENS.length, -ENDS.length)).queue;
}

export function engineRunRows(now, reader) {
  const names = exampleNames();
  const id = '00000000-0000-4000-8000-0000000e0001';
  const started_at = new Date(now - 20 * 3_600_000).toISOString();
  return {
    emerging_winner_runs: [{ only_for: reader, id, started_at, engine_version: names[0].engine_version, candidate_count: names.length }],
    emerging_winner_predictions: names.map((payload, i) => ({
      only_for: reader, id: `00000000-0000-4000-8000-0000000e01${String(i).padStart(2, '0')}`, run_id: id, symbol: payload.symbol, predicted_at: started_at,
      surfaced: payload.surfaced, priority_score: payload.priority_score, payload,
    })),
  };
}
