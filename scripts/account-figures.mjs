/**
 * One company's SEC accounts in, the figures the pages show out. Reads SEC's company facts file on standard input and
 * prints JSON. It asks nobody anything and writes nothing.
 *
 *   node scripts/account-figures.mjs 2026-12-29T22:20:00Z < facts.json
 *
 * workers/company_value/accounts.py runs it for each company, so the sums are the app's own (src/lib/sec) and there is
 * no second copy of them in Python. The app's files import each other without an ending, which Node does not follow by
 * itself; the hook below adds it. Needs Node 22.18 or later, which reads TypeScript as it is.
 */
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    const bare = /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && context.parentURL?.endsWith('.ts');
    return next(bare ? `${specifier}.ts` : specifier, context);
  },
});

const nowMs = Date.parse(process.argv[2] ?? '');
if (!Number.isFinite(nowMs)) throw new Error('give the time SEC was read, as an ISO date');
const { accountFigures } = await import('../src/lib/sec/account-figures.ts');
process.stdout.write(JSON.stringify(accountFigures(JSON.parse(readFileSync(0, 'utf8')), nowMs)));
