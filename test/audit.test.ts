import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditPuzzle, searchPrint } from '../scripts/solve.ts';
import { verify } from '../src/core/verify.ts';
import type { CellPaint, Paint } from '../src/core/types.ts';
import { generate } from './wasm-generator.ts';

// Fixed prints from 4833b84, in north/east/south/west order.
function sheet(rows: string[], back: Paint = 'N'): CellPaint[] {
  return rows.join('').match(/.{4}/g)!.map(cell => {
    const [n, e, s, w] = cell.split('') as [Paint, Paint, Paint, Paint];
    return [{ n, e, s, w }, { n: back, e: back, s: back, w: back }];
  });
}

test('the old seven-step H-1 has a six-step full-fold solution with two diagonals', () => {
  const faces = sheet([
    'NNWWNNNNNNNNNNNNNNNNNNNNNNNNNNNN',
    'NNNNNNWWNNNNNNNNNNNNNNNNNNNNNNNN',
    'NNNNWWWWNNNNNNNNNNNNNNNNNNNNNNNN',
    'NNNNWWWWNNWWNNNNNNNNNNNNNNNNNNNN',
    'NNNNBBBBBBBBBBBBBBBBWWWWWWWWNNWW',
    'NNNNBBBBBBBBBBBBBBBBWWWWWWWWWWWW',
    'NNNNBBBBBBBBBBBBBBBBWWWWWWWWWWWW',
    'WWWWBBBBBBBBBBBBBBBBWWWWWWWWWWWW',
  ]);
  const result = searchPrint(faces, 6, 200000);
  assert.ok(result.status === 'found');
  assert.equal(result.answer.folds.length, 6);
  assert.equal(result.answer.folds.filter(f => f.t === 'a' || f.t === 'd').length, 2);
  assert.ok(verify({ ...generate(31, 'easy', 0, 0, 0, true)!, faces, ...result.answer }));
  assert.equal(searchPrint(faces, 5, 200000).status, 'exhausted');
  assert.deepEqual(searchPrint(faces, 6, 1), { status: 'limit', through: 1, tried: 1 });
});

test('the old E-5 shortcut needs the white paper back', () => {
  const rows = [
    'WWWWNNNNNNNNNNNNNNNNNNNNNNNNWWWW',
    'WWWWNNNNNNNNNNNNNNNNNNNNNNNNWWWW',
    'NNNNNNNNWWWWWWWWBBBBBBBBBBBBBBBB',
    'NNNNNNNNWWWWWWWWBBBBBBBBBBBBBBBB',
    'NNNNNNNNWWNNWWWWBBBBBBBBBBBBBBBB',
    'WWNNNNWWNNNNWWWWBBBBBBBBBBBBBBBB',
    'NNNNNNNNWNNWNNNNNNNNWWNNWWWWWWWW',
    'NNNNNNNNNNNNNNNNNNNNNNNNWWNNWWWW',
  ];
  assert.equal(searchPrint(sheet(rows), 5, 200000).status, 'exhausted');
  const faces = sheet(rows, 'W');
  const result = searchPrint(faces, 5, 200000);
  assert.ok(result.status === 'found' && result.answer.folds.length === 5);
  assert.ok(verify({ ...generate(1, 'easy')!, faces, ...result.answer }));
});

test('independent search recovers and replays all A designs at their stated length', () => {
  for (const single of [true, false]) for (let i = 1; i <= (single ? 33 : 103); i++) {
    const p = generate(i, 'easy', 0, 0, 0, single)!;
    const result = searchPrint(p.faces, p.folds.length, 200000);
    assert.ok(result.status === 'found', `A-${i}, single=${single}`);
    assert.equal(result.answer.folds.length, p.folds.length);
    assert.ok(verify({ ...p, ...result.answer }));
    assert.equal(auditPuzzle(p, 200000).status, 'exhausted');
  }
});

test('E–H reject previously confirmed full-fold shortcuts before returning a puzzle', () => {
  for (const [seed, diag, tech, decoy, single] of [
    [5, 2, 1, 0, true], [3, 2, 2, 0, false], [3, 3, 1, 0.5, true], [1, 3, 2, 0, true],
  ] as const) {
    const p = generate(seed, 'hard', decoy, diag, tech, single);
    assert.ok(p && verify(p));
    assert.notEqual(auditPuzzle(p, decoy ? 300000 : 200000).status, 'found');
  }
});
