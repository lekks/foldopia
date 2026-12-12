// One JSON record per profile, print mode and decoy rate. See docs/variety.md.
import { buildGeneratorWasm } from './build-wasm.mjs';
import { createGenerator, maxSeed } from '../src/core/wasm.ts';
import { printKeys, solutionKey, Worksheet } from '../src/core/print-key.ts';
import { verify } from '../src/core/verify.ts';
import { foldRange, profileIds, profiles } from '../src/core/difficulty.ts';
import { isDiagonal } from '../src/core/geometry.ts';
import { movesAt } from '../src/core/fold.ts';
import { codeLimit, worksheetLimit } from '../src/web/profiles.ts';

const [ids = profileIds.join(''), size = '100', start = '1'] = process.argv.slice(2);
const count = Number(size), from = Number(start);
if (!/^[A-H]+$/.test(ids) || !Number.isInteger(count) || count < 1 ||
    !Number.isInteger(from) || from < 1 || from + count - 1 > maxSeed) {
  throw new Error('Usage: node scripts/variety.mjs [profiles] [count] [firstSeed]');
}
const generate = createGenerator(new WebAssembly.Module(buildGeneratorWasm()));

function pathKey(p) {
  return JSON.stringify(p.folds.map(f => [f.kind, f.t, f.c, f.side, f.dir, f.depth,
    f.flap && [...f.flap].sort((a, b) => a - b)]));
}

// Repaint only exposed quarters. Ignore decoys, orientation and colour order
// to measure related shapes more broadly than the worksheet filter does.
function familyKey(p) {
  const blank = () => ({ n: 'N', e: 'N', s: 'N', w: 'N' });
  const faces = p.faces.map(() => [blank(), blank()]);
  const key = (top, bottom) => {
    for (const { stack } of p.states.at(-1).values()) {
      const a = stack.at(-1), b = stack[0];
      faces[a.id][a.up][a.q] = top;
      faces[b.id][1 - b.up][b.q] = bottom;
    }
    return printKeys({ faces }).reflection;
  };
  return [key('B', 'W'), key('W', 'B')].sort()[0];
}

function firstFold(p) {
  const first = p.folds[0];
  const moving = [...p.states[0].values()].filter(pos => movesAt(first, pos)).length;
  return [isDiagonal(first.t) ? 'diagonal' : 'grid', moving / 4, first.dir].join('/');
}

function sample(profile, single, decoyPercent) {
  const { level, diag, tech } = profiles[profile];
  const code = { profile, seed: from, doubleSided: !single, decoyPercent };
  const last = Math.min(from + count - 1, codeLimit(code));
  if (last < from) return;
  const [lo, hi] = foldRange(level, diag, tech, single);
  const groups = new Map(), missing = [], invalid = [];
  const worksheet = new Worksheet(), target = worksheetLimit(code);
  let accepted = 0, filledAt = null;
  const add = (name, value, seed) => {
    if (!groups.has(name)) groups.set(name, new Map());
    const g = groups.get(name);
    if (!g.has(value)) g.set(value, []);
    g.get(value).push(seed);
  };
  for (let seed = from; seed <= last; seed++) {
    const p = generate(seed, level, decoyPercent / 100, diag, tech, single);
    if (!p) { missing.push(seed); continue; }
    const folds = p.folds;
    if (!verify(p) || folds.length < lo || folds.length > hi ||
        folds.filter(f => isDiagonal(f.t)).length !== diag ||
        (tech && !folds.some(f => f.kind === (tech === 2 ? 'tuck' : 'flap')))) {
      invalid.push(seed);
      continue;
    }
    const { exact, rotation, reflection } = printKeys(p);
    for (const [name, value] of Object.entries({
      exact, rotation, reflection, answers: solutionKey(p), families: familyKey(p),
      paths: pathKey(p), first: firstFold(p), lengths: folds.length,
      techniques: folds.map(f => f.kind === 'full' ? '-' : f.kind === 'flap' ? 'F' : 'T').join(''),
    })) add(name, value, seed);
    if (single && worksheet.accept(p) && ++accepted === target) filledAt = seed;
  }
  const metrics = {};
  for (const [name, group] of groups) {
    const sorted = [...group.entries()].sort((a, b) => b[1].length - a[1].length);
    metrics[name] = { distinct: group.size, largest: sorted[0]?.[1] ?? [] };
    if (['first', 'techniques', 'lengths'].includes(name)) {
      metrics[name].frequency = Object.fromEntries(sorted.map(([k, seeds]) => [k, seeds.length]));
    }
  }
  console.log(JSON.stringify({ profile, single, decoyPercent, from, last, missing, invalid,
    worksheet: single ? { accepted, target, filledAt } : undefined, metrics }));
  if (missing.length || invalid.length) process.exitCode = 1;
}

for (const id of ids) for (const single of [true, false]) {
  for (const rate of [0, 50]) sample(id, single, rate);
}
