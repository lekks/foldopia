import type { Move, TuckMove } from '../src/core/types.ts';
import { movesAt } from '../src/core/fold.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyFold, initState } from '../src/core/index.ts';
import { printKeys, Worksheet } from '../src/core/print-key.ts';
import { verify } from '../src/core/verify.ts';
import { canonical, caseName, sampleCases } from './helpers.ts';
import { generate } from './wasm-generator.ts';

for (const c of sampleCases()) {
  test(`solvable and well-formed: ${caseName(c)}`, () => {
    const p = generate(c.seed, c.level, c.decoy, c.diag, c.tech, c.singleSided);
    assert.ok(p, 'generator gave up');
    assert.equal(verify(p), true);
    // JSON normalizes JS's signed zero to the integer zero stored by WASM.
    let state = initState();
    assert.equal(JSON.stringify([...p.states[0]!]), JSON.stringify([...state]));
    for (const [i, move] of p.folds.entries()) {
      state = applyFold(state, move);
      assert.equal(JSON.stringify([...p.states[i + 1]!]), JSON.stringify([...state]), `state after fold ${i + 1}`);
    }
    assert.equal(p.folds.filter(f => f.t === 'd' || f.t === 'a').length, c.diag);
    if (c.diag > 0) {
      const whole = (color: string) => p.faces.flat().filter(face => Object.values(face).every(q => q === color)).length;
      assert.ok(Math.min(whole('B'), whole('W')) < 16, 'straight folds cannot cover both sides');
    }
    if (c.tech >= 1) assert.ok(p.folds.some(f => f.kind !== 'full'), 'expected a flap or a tuck');
    if (c.tech >= 2) assert.ok(p.folds.some(f => f.kind === 'tuck'), 'expected a tuck');

    // The square's two faces take exactly 4×4 cells, i.e. 64 quarters, of each colour; decoys add whole or half faces on top.
    const quarters = (col: 'B' | 'W') => p.faces.reduce((a, f) => a + f.reduce((t, face) => t + Object.values(face).filter(v => v === col).length, 0), 0);
    assert.ok(quarters('B') >= 64 && quarters('W') >= 64);
  });
}

test('the same input gives the same puzzle', () => {
  const a = generate(42, 'mid', 0.2, 1, 1), b = generate(42, 'mid', 0.2, 1, 1);
  assert.ok(a && b);
  assert.equal(canonical(a), canonical(b));
});

test('decoys change the print but not the solution', () => {
  const a = generate(42, 'mid', 0, 1, 1), b = generate(42, 'mid', 0.4, 1, 1);
  assert.ok(a && b);
  assert.deepEqual(a.folds.map(f => [f.t, f.c, f.side, f.dir, f.kind]), b.folds.map(f => [f.t, f.c, f.side, f.dir, f.kind]));
  assert.ok(b.decoys > a.decoys);
});

test('single-sided puzzles use the front for both colors and all decoys', () => {
  const clean = generate(101, 'mid', 0, 1, 0, true);
  const p = generate(101, 'mid', 0.5, 1, 0, true);
  assert.ok(clean && p?.singleSided);
  assert.equal(verify(p), true);
  assert.deepEqual(p.folds, clean.folds);
  assert.ok(p.decoys > 0);
  assert.ok(p.faces.every(([, back]) => Object.values(back).every(color => color === 'N')));
  p.faces[0]![1].n = 'B';
  assert.equal(verify(p), false);
});

test('hard single-sided puzzle 122 keeps the advertised fold range', () => {
  const p = generate(122, 'hard', 0, 1, 1, true);
  assert.ok(p && verify(p));
  assert.ok(p.folds.length >= 6 && p.folds.length <= 8);
});

test('easy and medium produce distinct sheets for the single-sided diagonal puzzle', () => {
  for (const seed of [121, 122, 123]) {
    const easy = generate(seed, 'easy', 0, 1, 1, true);
    const mid = generate(seed, 'mid', 0, 1, 1, true);
    assert.ok(easy && mid);
    assert.ok(easy.folds.length < mid.folds.length);
    assert.notDeepEqual(easy.faces, mid.faces);
  }
});

test('retry seeds do not reuse other public puzzle codes', () => {
  for (const seed of [7, 19]) {
    const a = generate(seed, 'mid', 0.05, 0, 0, true);
    const b = generate(seed + 104729, 'mid', 0.05, 0, 0, true);
    assert.ok(a && b && verify(a) && verify(b));
    assert.notDeepEqual(a.faces, b.faces);
  }
});

test('former H stream collisions produce different folds and prints', () => {
  for (const [seed, decoy] of [[14, 0.5], [28, 0]] as const) {
    const a = generate(seed, 'hard', decoy, 3, 2, true);
    const b = generate(seed + 7, 'hard', decoy, 3, 2, true);
    assert.ok(a && b && verify(a) && verify(b));
    assert.notDeepEqual(a.folds, b.folds);
    assert.notDeepEqual(a.faces, b.faces);
    if (decoy) assert.ok(a.decoys && b.decoys);
  }
});

test('single-sided D retains a varied opening worksheet without decoys', () => {
  const sheet = new Worksheet();
  let accepted = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const p = generate(seed, 'mid', 0, 1, 1, true);
    assert.ok(p && verify(p));
    if (sheet.accept(p)) accepted++;
  }
  // Sample regression guard only. Different public codes may still coincide.
  assert.ok(accepted >= 15, `only ${accepted} distinct D puzzles among the first 20`);
});

test('reject invalid inputs before WASM can coerce them', () => {
  for (const seed of [0, 1.25, 1000000, NaN]) assert.equal(generate(seed), null);
  for (const decoy of [NaN, -0.1, 0.51]) assert.equal(generate(1, 'easy', decoy), null);
  assert.equal(generate(1, 'easy', 0, 0.1), null);
  assert.equal(generate(1, 'easy', 0, 0, 1.3 as 1), null);
});

test('verification rejects an extra fold outside the sheet', () => {
  const p = generate(31, 'easy', 0, 0, 0, true);
  assert.ok(p && verify(p));
  const noop = { ...p.folds[0]!, c: 99, side: 1 as const };
  assert.equal(verify({ ...p, folds: [noop, ...p.folds] }), false);
  for (const bad of [{ side: 0 }, { t: 'x' }, { dir: 'sideways' }, { kind: 'flap' }]) {
    const move = { ...p.folds[0], ...bad } as Move;
    assert.equal(verify({ ...p, folds: [move, ...p.folds] }), false);
  }
});

test('decoy blocks have distinct designs and answers even with out-of-order requests', () => {
  for (const level of ['easy', 'mid'] as const) {
    const decoy = 0.05;
    const direct = generate(88, level, decoy, 0, 0, true);
    assert.ok(direct);
    const prints = new Set<string>();
    let worksheet = new Worksheet();
    const paths = new Set<string>();
    for (let seed = 1; seed <= 100; seed++) {
      const p = generate(seed, level, decoy, 0, 0, true);
      assert.ok(p && verify(p));
      assert.equal(p.seed, seed);
      prints.add(JSON.stringify(p.faces));
      assert.ok(p.decoys > 0);
      assert.ok(worksheet.accept(p));
      paths.add(JSON.stringify(p.folds.map(f => [f.t, f.c, f.dir, f.side])));
      if (seed % 50 === 0) {
        assert.equal(paths.size, 50);
        paths.clear();
        worksheet = new Worksheet();
      }
    }
    assert.equal(prints.size, 100);
    assert.ok(generate(101, level, decoy, 0, 0, true));
    assert.deepEqual(generate(88, level, decoy, 0, 0, true), direct);
  }
});

test('a full fold cannot masquerade as a flap or a tuck without a pocket', () => {
  const p = generate(31, 'easy', 0, 0, 0, true);
  assert.ok(p && verify(p));
  const [first, ...rest] = p.folds;
  assert.ok(first?.kind === 'full');
  const flap = new Set<number>();
  for (const pos of initState().values()) if (movesAt(first, pos)) flap.add(pos.stack[0]!.f);
  assert.equal(verify({ ...p, folds: [{ ...first, kind: 'flap', flap, partial: true }, ...rest] }), false);
  for (const depth of [0, 0.5, 1, 100]) {
    const fake: TuckMove = { ...first, kind: 'tuck', partial: false, flap, depth };
    assert.equal(verify({ ...p, folds: [fake, ...rest] }), false);
  }
});

test('print keys rotate and reflect quarter colours on both sides', () => {
  const p = generate(1, 'mid', 0.15, 1, 0);
  assert.ok(p);
  const original = printKeys(p);
  const rotated = structuredClone(p);
  const reflected = structuredClone(p);
  for (const [i, cell] of p.faces.entries()) {
    const x = i % 8, y = Math.floor(i / 8);
    for (const side of [0, 1] as const) {
      const { n, e, s, w } = cell[side];
      rotated.faces[x * 8 + 7 - y]![side] = { n: w, e: n, s: e, w: s };
      reflected.faces[y * 8 + 7 - x]![side] = { n, e: w, s, w: e };
    }
  }
  assert.notEqual(printKeys(rotated).exact, original.exact);
  assert.equal(printKeys(rotated).rotation, original.rotation);
  assert.notEqual(printKeys(reflected).rotation, original.rotation);
  assert.equal(printKeys(reflected).reflection, original.reflection);
  const back = reflected.faces[0]![1];
  back.n = back.n === 'B' ? 'W' : 'B';
  assert.notEqual(printKeys(reflected).reflection, original.reflection);
});

test('worksheets reject reused answers and reserve keys only for accepted puzzles', () => {
  const a = generate(1, 'easy', 0, 0, 0, true);
  const b = generate(2, 'easy', 0, 0, 0, true);
  assert.ok(a && b);
  const worksheet = new Worksheet();
  assert.ok(worksheet.accept(a));
  assert.equal(worksheet.accept({ ...a, faces: b.faces }), false);
  assert.equal(worksheet.accept({ ...b, faces: a.faces }), false);
  assert.ok(worksheet.accept(b));
});
