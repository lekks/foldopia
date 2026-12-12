// Offline only. JSON Lines on stdout, per-profile totals on stderr.
import { buildGeneratorWasm } from './build-wasm.mjs';
import { auditPuzzle } from './solve.ts';
import { createGenerator } from '../src/core/wasm.ts';
import { profiles, formatCode, parseCode, codeLimit } from '../src/web/profiles.ts';

const [selection = 'ABCDEFGH', countArg = '1', budgetArg = '200000'] = process.argv.slice(2);
const count = Number(countArg), budget = Number(budgetArg);
const codes = /^[A-H]+$/.test(selection)
  ? [...selection].map(profile => ({ profile, seed: 1, decoyPercent: 0 }))
  : selection.split(',').map(parseCode);
if (process.argv.length > 5 || !Number.isSafeInteger(count) || count < 1 ||
    !Number.isSafeInteger(budget) || budget < 1 ||
    codes.some(c => !c || c.seed + count - 1 > codeLimit(c))) {
  throw new Error('Usage: node scripts/audit.mjs [ABCDEFGH | H-1,%D-9-50,...] [count] [creaseBudget]');
}
const generate = createGenerator(new WebAssembly.Module(buildGeneratorWasm()));
for (const start of codes) {
  const { level, diag, tech } = profiles[start.profile];
  const totals = { found: 0, exhausted: 0, limit: 0, missing: 0 };
  for (let seed = start.seed; seed < start.seed + count; seed++) {
    const code = formatCode({ ...start, seed });
    const puzzle = generate(seed, level, start.decoyPercent / 100, diag, tech, !start.doubleSided);
    const result = puzzle ? auditPuzzle(puzzle, budget) : { status: 'missing' };
    totals[result.status]++;
    if (!puzzle) process.exitCode = 1;
    console.log(JSON.stringify({ code, original: puzzle?.folds.length, ...result }));
  }
  console.error(JSON.stringify({ first: formatCode(start), count, ...totals }));
}
