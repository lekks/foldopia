import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verify } from '../src/core/verify.ts';
import { codeLimit, formatCode, parseCode, profiles, puzzleCode, worksheetLimit } from '../src/web/profiles.ts';
import { generate } from './wasm-generator.ts';

test('puzzle codes preserve print mode and decoy percentage', () => {
  for (const value of ['D-122', 'D-122-15', '%D-122', '%D-122-15']) {
    const code = parseCode(value);
    assert.ok(code);
    assert.equal(formatCode(code), value);
    const { level, diag, tech } = profiles[code.profile];
    const p = generate(code.seed, level, code.decoyPercent / 100, diag, tech, !code.doubleSided);
    assert.ok(p);
    assert.equal(!!p.singleSided, !code.doubleSided);
    assert.equal(puzzleCode(p), value);
  }
});

test('earlier duplex codes normalize to the percent prefix', () => {
  const code = parseCode('D-122-15-2S');
  assert.ok(code);
  assert.equal(formatCode(code), '%D-122-15');
});

test('C–H use the full public seed range without precomputed catalogues', () => {
  for (const profile of ['C', 'D', 'E', 'F', 'G', 'H'] as const) {
    for (const doubleSided of [true, false]) {
      const code = { profile, seed: 999999, doubleSided, decoyPercent: 0 };
      assert.equal(codeLimit(code), 999999);
      assert.equal(worksheetLimit(code), 50);
      const { level, diag, tech } = profiles[profile];
      const p = generate(code.seed, level, 0, diag, tech, !doubleSided);
      assert.ok(p && verify(p), formatCode(code));
      assert.equal(puzzleCode(p), formatCode(code));
      assert.equal(generate(1000000, level, 0, diag, tech, !doubleSided), null);
    }
  }
});
