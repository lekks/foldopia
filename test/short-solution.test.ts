import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solutionStars } from '../src/core/difficulty.ts';
import { hasRedundantSteps, verify } from '../src/core/verify.ts';
import { applyFold, bbox, initState } from '../src/core/index.ts';
import type { CellPaint, Move, Paint, Puzzle } from '../src/core/types.ts';
import { refineSolution, shortestOneDiagonal, shortestStraightSolution } from '../src/core/short-solution.ts';
import { generate } from './wasm-generator.ts';

test('A-31 retains the original print and folds in half twice', () => {
  const p = generate(31, 'easy', 0, 0, 0, true);
  assert.ok(p && verify(p));
  assert.deepEqual(p.faces.map(([front]) => front.n).join('').match(/.{8}/g), [
    'NNNNNNNN', 'NNNNNNNN', 'NNNNNNNN', 'NNNNNNNN',
    'BBBBWWWW', 'BBBBWWWW', 'BBBBWWWW', 'BBBBWWWW',
  ]);
  assert.equal(p.folds.length, 2);
  assert.deepEqual(p.states.map(s => [bbox(s).w, bbox(s).h]), [[8, 8], [8, 4], [4, 4]]);
});

test('A keeps genuine three-fold puzzles and B rejects two- and three-fold layouts', () => {
  const easy = generate(7, 'easy');
  assert.ok(easy && easy.folds.length === 3 && verify(easy));
  assert.ok(shortestStraightSolution(easy.faces, 3));
  assert.equal(shortestStraightSolution(easy.faces, 2), null);
  for (const seed of [7, 19, 45, 99]) {
    const p = generate(seed, 'mid', 0, 0, 0, true);
    assert.ok(p && verify(p));
    assert.ok(p.folds.length >= 4 && p.folds.length <= 5);
    assert.equal(shortestStraightSolution(p.faces, p.folds.length - 1), null);
    if (seed === 45) assert.equal(p.folds.length, 4);
  }
});

test('shortened answers replay correctly and have updated ratings', () => {
  for (const [seed, level, single] of [[31, 'easy', true], [3, 'easy', false],
    [45, 'mid', true], [46, 'mid', false], [7, 'mid', true]] as const) {
    const p = generate(seed, level, 0, 0, 0, single);
    assert.ok(p && verify(p));
    assert.equal(p.stars, solutionStars(p.folds, p.decoy));
    assert.equal(p.states.length, p.folds.length + 1);
    let state = initState();
    for (const [i, move] of p.folds.entries()) {
      state = applyFold(state, move);
      assert.equal(JSON.stringify([...p.states[i + 1]!]), JSON.stringify([...state]));
    }
  }
});

test('hard puzzles reject straight shortcuts longer than three steps too', () => {
  const hard = generate(7, 'hard');
  assert.ok(hard && verify(hard));
  assert.equal(shortestStraightSolution(hard.faces, hard.folds.length - 1), null);
});

test('a straight finish can start on an irregular surface after a diagonal', () => {
  const p = generate(1, 'mid', 0, 1, 0, true);
  assert.ok(p);
  const i = p.folds.findIndex(f => f.t === 'a' || f.t === 'd') + 1;
  const state = p.states[i]!;
  assert.ok(i > 0 && state.size < bbox(state).w * bbox(state).h * 4);
  const tail = shortestStraightSolution(p.faces, p.folds.length - i, state);
  assert.ok(tail);
  const folds = [...p.folds.slice(0, i), ...tail];
  assert.ok(verify({ ...p, folds, topColor: 'B' }) || verify({ ...p, folds, topColor: 'W' }));
});

test('single-sided answers cannot be shortened by exposing the white paper back', () => {
  for (const seed of [18, 39]) {
    const p = generate(seed, 'mid', 0, 0, 0, true);
    assert.ok(p && verify(p));
    const paper: CellPaint[] = p.faces.map(([front]) => [front, { n: 'W', e: 'W', s: 'W', w: 'W' }]);
    assert.equal(shortestStraightSolution(paper, p.folds.length - 1), null);
  }
});

test('the original D-11 print has a four-fold diagonal shortcut bypassing its flap', () => {
  const states = [initState()];
  const folds: Move[] = [];
  for (const [t, c, side, dir, partial] of [
    ['v', 5, -1, 'under', false], ['v', 7, 1, 'over', true], ['a', 6, -1, 'over', false],
    ['h', 4, 1, 'over', false], ['v', 6, -1, 'over', false],
  ] as const) {
    const state = states.at(-1)!;
    const line = { t, c, side, dir, box: bbox(state) };
    const flap = new Set(Array.from({ length: 32 }, (_, i) => Math.floor(i / 4) * 32 + 28 + i % 4));
    const move: Move = partial ? { ...line, kind: 'flap', partial, flap } : { ...line, kind: 'full' };
    states.push(applyFold(state, move));
    folds.push(move);
  }
  const faces: CellPaint[] = Array.from({ length: 64 }, () => [
    { n: 'N', e: 'N', s: 'N', w: 'N' }, { n: 'N', e: 'N', s: 'N', w: 'N' },
  ]);
  for (const { stack } of states.at(-1)!.values()) {
    const top = stack.at(-1)!, bottom = stack[0]!;
    faces[top.id]![0][top.q] = 'W';
    faces[bottom.id]![0][bottom.q] = 'B';
  }
  const original: Puzzle = { seed: 11, level: 'mid', diag: 1, tech: 1, decoy: 0, decoys: 0, singleSided: true,
    states, folds, faces, topColor: 'W', stars: solutionStars(folds, 0) };
  assert.ok(verify(original));
  assert.equal(refineSolution(original), null);
  const replacement = generate(11, 'mid', 0, 1, 1, true);
  assert.ok(replacement && verify(replacement));
  assert.notDeepEqual(replacement.faces, faces);
});

// Front quarters in N/E/S/W order from prints that slipped through the old
// prefix-only solver. Keep the actual prints independent of the current seeds.
for (const [seed, tech, rows] of [
  [23, 0, [
    'NNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNN',
    'BBBBBBBBBBBBBBBBWWWWWWWWWWWWWWWW',
    'BBBBBBBBBBBBBBBBWWWWWWWWWWWWWWWW',
    'BBBBBBBBBBBBBBBBWWWWWWWWNNNNNNNN',
    'BBBBBBBBBBBBBBBBWWWWWWWWNNNNNNNN',
    'WWWWWNNWNNNNNNNNNNNNNNNNWWNNWWWW',
    'WNNWNNNNNNNNNNNNNNNNNNNNNNNNWWNN',
    'NNNNNNNNNNNNNNNNNNNNNNNNNNNNNNNN',
  ]],
  [9, 1, [
    'BBNNBBBBBBBBBBBBNNNNNNNNWWWWWNNW',
    'NNNNBBNNBBBBBBBBNNNNNNNNWNNWNNNN',
    'NNNNNNNNBBNNBBBBNNWWNWWNNNWWNNNN',
    'NNNNNNNNNNNNBBNNWNNWNNNNNNNNNNNN',
    'NNNNNNNNNNNNNBBNNNWWNNNNNNNNNNNN',
    'NNNNNNNNNBBNBBBBWWWWWWWWWWWWNNWW',
    'NNNNNBBNBBBBBBBBWWWWWWWWWWWWWWWW',
    'NBBNBBBBBBBBBBBBWWWWWWWWWWWWWWWW',
  ]],
] as const) {
  test(`old ${tech ? 'D' : 'C'}-${seed} admits a different first fold before the diagonal`, () => {
    const back = tech ? 'W' : 'N';
    const faces: CellPaint[] = rows.join('').match(/.{4}/g)!.map(cell => {
      const [n, e, s, w] = cell.split('') as [Paint, Paint, Paint, Paint];
      return [{ n, e, s, w }, { n: back, e: back, s: back, w: back }];
    });
    const folds = shortestOneDiagonal(faces, 4);
    assert.ok(folds && folds.length === 4);
    assert.ok(['h', 'v'].includes(folds[0]!.t));
    const replacement = generate(seed, 'mid', 0, 1, tech, true);
    assert.ok(replacement && verify(replacement));
    assert.ok((['W', 'B'] as const).some(topColor =>
      verify({ ...replacement, singleSided: !tech, topColor, folds, faces })));
    const paper: CellPaint[] = replacement.faces.map(([f]) => [f, { n: 'W', e: 'W', s: 'W', w: 'W' }]);
    assert.equal(shortestOneDiagonal(paper, tech ? 5 : 4), null);
  });
}

test('D rejects an equally short all-full answer bypassing the required flap', () => {
  for (const seed of [1, 117]) {
    const p = generate(seed, 'mid', seed === 117 ? 0.15 : 0, 1, 1);
    assert.ok(p && verify(p));
    assert.equal(shortestOneDiagonal(p.faces, p.folds.length), null);
  }
});

test('a corner hidden inside the finished square is a redundant first fold', () => {
  const p = generate(31, 'easy', 0, 0, 0, true);
  assert.ok(p && !hasRedundantSteps(p));
  const states = [initState()];
  const corner: Move = { kind: 'full', t: 'd', c: 7, side: 1, dir: 'over', box: bbox(states[0]!) };
  const folds = [corner, ...p.folds];
  for (const f of folds) states.push(applyFold(states.at(-1)!, f));
  const padded = { ...p, folds, states };
  assert.ok(verify(padded));
  assert.ok(hasRedundantSteps(padded));
});

test('hard answers require each step and cannot replace a tuck with a simpler fold', () => {
  for (const [seed, diag, tech, single] of [
    [1, 2, 1, true], [2, 2, 2, false], [9, 3, 1, false], [5, 3, 2, true], [7, 3, 2, true],
  ] as const) {
    const p = generate(seed, 'hard', 0, diag, tech, single);
    assert.ok(p && verify(p));
    const faces: CellPaint[] = single ? p.faces.map(([f]) => [f, { n: 'W', e: 'W', s: 'W', w: 'W' }]) : p.faces;
    assert.equal(hasRedundantSteps(p, faces), false);
    for (const [i, f] of p.folds.entries()) {
      const alternatives: Move[][] = [p.folds.filter((_, j) => i !== j)];
      if (f.kind !== 'full') {
        for (const dir of ['over', 'under'] as const) alternatives.push(p.folds.with(i, { ...f, kind: 'full', dir }));
        if (f.kind === 'tuck' && f.partial) alternatives.push(p.folds.with(i, { ...f, kind: 'flap', partial: true }));
      }
      for (const folds of alternatives) for (const topColor of ['B', 'W'] as const) {
        assert.equal(verify({ ...p, singleSided: false, faces, topColor, folds }), false);
      }
    }
  }
});
