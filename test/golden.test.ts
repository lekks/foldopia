// A snapshot mismatch flags changed output for review. Compare puzzle quality
// before refreshing the baseline. See docs/algorithm.md §11.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { caseName, digest, sampleCases } from './helpers.ts';
import { generate } from './wasm-generator.ts';

const file = new URL('./golden.json', import.meta.url);
const update = process.env['UPDATE_GOLDEN'] === '1';
const golden: Record<string, string> = update ? {} : JSON.parse(readFileSync(file, 'utf8'));

for (const c of sampleCases()) {
  const name = caseName(c);
  test(`golden: ${name}`, () => {
    const p = generate(c.seed, c.level, c.decoy, c.diag, c.tech, c.singleSided);
    assert.ok(p);
    if (update) golden[name] = digest(p);
    else assert.equal(digest(p), golden[name], 'output changed for this input');
  });
}

if (update) {
  test('write golden.json', () => { writeFileSync(file, JSON.stringify(golden, null, 2) + '\n'); });
}
