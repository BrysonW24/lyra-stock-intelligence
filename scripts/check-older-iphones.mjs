#!/usr/bin/env node
/**
 * Nothing a browser loads may hold a look-behind, `(?<=` or `(?<!`. Run AFTER `next build`; reads the script files it made.
 *
 * Why it exists: an iPhone before iOS 16.4 can't read one, and it stops the whole script file, not only its own line.
 * The build leaves them as they were written. On 27 Dec 2026 four of the live site's script files had fifteen, and no
 * test, type check or build said so. This reads the files themselves, so a package's own code counts too.
 *
 * Usage:  node scripts/check-older-iphones.mjs      (honours NEXT_DIST_DIR, default .next)
 * Exit:   0 = none, 1 = at least one, 2 = no build to read.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const distDir = process.env.NEXT_DIST_DIR || '.next';
const folder = join(process.cwd(), distDir, 'static');
const files = existsSync(folder) ? readdirSync(folder, { recursive: true }).map(String).filter((file) => /\.m?js$/.test(file)) : [];
if (!files.length) {
  console.error(`[older-iphones] no script files to read in ${distDir}/static - run \`npm run build\` first.`);
  process.exit(2);
}

const found = files.flatMap((file) => {
  const code = readFileSync(join(folder, file), 'utf8');
  return [...code.matchAll(/\(\?<[=!]/g)].map(({ index }) => `  ${file}: ${code.slice(Math.max(0, index - 40), index + 60).replace(/\s+/g, ' ')}`);
});
if (found.length) {
  console.error(`[older-iphones] FAIL - ${found.length} look-behind(s) in what a browser loads. An iPhone before iOS 16.4 can't read the file one is in:`);
  console.error(found.join('\n'));
  console.error('  Take in the character before and put it back, as src/lib/feedback/issue.ts does, or keep that code on the server.');
  process.exit(1);
}
console.log(`[older-iphones] ok - ${files.length} script files read, no look-behind.`);
