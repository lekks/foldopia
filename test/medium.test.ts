import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solutionKey, worksheetKey } from '../src/core/print-key.ts';
import { verify } from '../src/core/verify.ts';
import { codeLimit, worksheetLimit } from '../src/web/profiles.ts';
import { generate } from './wasm-generator.ts';

for (const single of [true, false]) {
  const count = single ? 983 : 22064;
  test(`B covers ${count} distinct ${single ? 'single-sided' : 'duplex'} prints`, () => {
    const code = { profile: 'B' as const, seed: 1, decoyPercent: 0, doubleSided: !single };
    assert.equal(codeLimit(code), count);
    assert.equal(worksheetLimit(code), 50);
    const seeds = single || process.env['FULL_CATALOGUE']
      ? Array.from({ length: count }, (_, i) => i + 1)
      : [1, 4, 58, 199, 209, 389, 405, 983, 984, 13453, count];
    const answers = new Set<string>();
    const prints = new Set<string>();
    for (const n of seeds) {
      const p = generate(n, 'mid', 0, 0, 0, single);
      assert.ok(p && verify(p), `B-${n}`);
      const answer = solutionKey(p);
      assert.ok(!answers.has(answer), `repeated answer at ${p.seed}`);
      answers.add(answer);
      assert.equal(p.seed, n);
      assert.ok(p.folds.length === 4 || p.folds.length === 5);
      const key = worksheetKey(p);
      assert.ok(!prints.has(key), `repeated print B-${n}`);
      prints.add(key);
    }
    assert.equal(generate(count + 1, 'mid', 0, 0, 0, single), null);
  });
}
