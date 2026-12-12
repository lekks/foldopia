import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGeneratorWasm } from '../scripts/build-wasm.mjs';
import { describe } from '../src/core/describe.ts';
import { languages } from '../src/core/language.ts';
import { createGenerator } from '../src/core/wasm.ts';
import { buildExample } from '../src/web/guide.ts';
import { parseCode } from '../src/web/profiles.ts';

test('both static guides illustrate the puzzle opened by their localized links', () => {
  const wasm = new WebAssembly.Module(buildGeneratorWasm());
  const example = buildExample(wasm);
  const generate = createGenerator(wasm);
  assert.match(example.sheet, /^<svg /);
  for (const language of languages) {
    const home = language === 'ru' ? '/ru/' : '/';
    const rules = home + 'rules/';
    const { preview, guide } = example.localized(language, home, rules);
    assert.ok(preview.includes(`href="${rules}"`));
    const code = guide.match(/href="([^"]+)#([^"]+)"/);
    assert.equal(code?.[1], home);
    const parsed = parseCode(code![2]!);
    assert.ok(parsed);
    assert.equal(parsed.profile, 'A');
    assert.ok(!parsed.doubleSided);
    const puzzle = generate(parsed.seed, 'easy', parsed.decoyPercent / 100, 0, 0, true);
    assert.ok(puzzle);
    assert.equal(puzzle.folds.length, 2);
    assert.deepEqual(new Set(puzzle.folds.map(fold => fold.dir)), new Set(['over', 'under']));
    const instructions = Array.from(guide.matchAll(/<p>([^<]+)<\/p><\/li>/g), match => match[1]);
    assert.deepEqual(instructions, puzzle.folds.map(fold => describe(fold, language)));
    assert.equal(guide.match(/<svg /g)?.length, puzzle.folds.length + 2);
  }
});
