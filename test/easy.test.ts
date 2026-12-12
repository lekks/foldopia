import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyFold, bbox, initState, isSquare, N, T } from '../src/core/index.ts';
import type { State } from '../src/core/types.ts';
import { candidates } from '../src/core/state.ts';
import { solutionKey } from '../src/core/print-key.ts';
import { verify } from '../src/core/verify.ts';
import { codeLimit, worksheetLimit } from '../src/web/profiles.ts';
import { generate } from './wasm-generator.ts';

// Independent of the worker's quarter-based signature. A uses whole cells only.
function canonical(cells: string[]): string {
  const variants = [];
  for (let i = 0; i < 8; i++) {
    if (i === 4) cells = cells.map((_, j) => cells[j ^ (N - 1)]!);
    variants.push(cells.join(''));
    cells = cells.map((_, j) => cells[(N - 1 - j % N) * N + Math.floor(j / N)]!);
  }
  return variants.sort()[0]!;
}

test('the A catalogues cover every full grid-fold print once up to rotation and reflection', () => {
  const duplex = new Set<string>(), single = new Set<string>();
  function visit(m: State, depth: number) {
    const box = bbox(m);
    if (isSquare(m, box)) {
      for (const top of ['B', 'W']) {
        const paint = Array<string>(2 * N * N).fill('N');
        for (const { stack } of m.values()) {
          const a = stack.at(-1)!, b = stack[0]!;
          paint[2 * a.id + a.up] = top;
          paint[2 * b.id + 1 - b.up] = top === 'W' ? 'B' : 'W';
        }
        const key = canonical(paint.join('').match(/../g)!);
        duplex.add(key);
        if (paint.every((color, i) => i % 2 === 0 || color === 'N')) single.add(key);
      }
      return;
    }
    for (const t of ['h', 'v'] as const) {
      const [size, start, other] = t === 'h' ? [box.h, box.y0, box.w] : [box.w, box.x0, box.h];
      for (const c of candidates(m, t)) {
        const remaining = Math.max(c - start, size - (c - start));
        if (remaining < T || depth + 1 + Number(remaining > T) + Number(other > T) > 3) continue;
        for (const side of [1, -1] as const) for (const dir of ['over', 'under'] as const) {
          visit(applyFold(m, { kind: 'full', t, side, dir, c, box }), depth + 1);
        }
      }
    }
  }
  visit(initState(), 0);
  assert.deepEqual([single.size, duplex.size], [33, 103]);
  for (const singleSided of [true, false]) {
    const expected = singleSided ? single : duplex;
    const code = { profile: 'A' as const, seed: 1, decoyPercent: 0, doubleSided: !singleSided };
    assert.equal(codeLimit(code), expected.size);
    assert.equal(worksheetLimit(code), 33);
    assert.equal(worksheetLimit({ ...code, decoyPercent: 5 }), 50);
    const answers = new Set<string>();
    const actual = new Set<string>();
    for (let seed = 1; seed <= expected.size; seed++) {
      const p = generate(seed, 'easy', 0, 0, 0, singleSided);
      assert.ok(p && verify(p));
      const answer = solutionKey(p);
      assert.ok(!answers.has(answer), `repeated answer at ${p.seed}`);
      answers.add(answer);
      assert.equal(p.seed, seed);
      actual.add(canonical(p.faces.map(([a, b]) => a.n + b.n)));
    }
    assert.deepEqual(actual, expected);
    assert.equal(generate(expected.size + 1, 'easy', 0, 0, 0, singleSided), null);
  }
});
