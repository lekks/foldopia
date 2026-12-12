import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solutionStars } from '../src/core/difficulty.ts';
import { generate as reference, verify } from '../src/core/generate.ts';
import { applyFold, bbox, initState } from '../src/core/index.ts';
import { hasShortSolution, shortestStraightSolution } from '../src/core/short-solution.ts';
import { canonical } from './helpers.ts';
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
  assert.ok(hasShortSolution(easy.faces));
  assert.equal(shortestStraightSolution(easy.faces, 2), null);
  for (const seed of [7, 19, 45, 99]) {
    const p = generate(seed, 'mid', 0, 0, 0, true);
    assert.ok(p && verify(p));
    assert.ok(p.folds.length >= 4 && p.folds.length <= 5);
    assert.equal(shortestStraightSolution(p.faces, p.folds.length - 1), null);
    if (seed === 45) assert.equal(p.folds.length, 4);
  }
});

test('both generators replay shortened answers and update their ratings', () => {
  for (const [seed, level, single] of [[31, 'easy', true], [3, 'easy', false],
    [45, 'mid', true], [46, 'mid', false], [7, 'mid', true]] as const) {
    const p = generate(seed, level, 0, 0, 0, single);
    const q = reference(seed, level, 0, 0, 0, single);
    assert.ok(p && q && verify(p) && verify(q));
    assert.equal(canonical(p), canonical(q));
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
