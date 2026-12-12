import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { benchmark } from './benchmark.mjs';
import { buildGeneratorWasm } from './build-wasm.mjs';

const rounds = Number(process.argv[2] ?? 3);
if (!Number.isInteger(rounds) || rounds < 1) throw new Error('Expected a positive number of rounds');
const bytes = buildGeneratorWasm();
const html = process.env.FOLDOPIA_BENCH_HTML;
if (html) {
  const bundle = await build({
    bundle: true, platform: 'browser', format: 'iife', write: false,
    stdin: { resolveDir: fileURLToPath(new URL('.', import.meta.url)), contents: `
      import { benchmark } from './benchmark.mjs';
      const bytes = Uint8Array.from(atob('${bytes.toString('base64')}'), c => c.charCodeAt(0));
      document.getElementById('result').textContent = JSON.stringify({
        browser: navigator.userAgent, rounds: ${rounds}, results: benchmark(bytes, ${rounds}),
      }, null, 2);
    ` },
  });
  writeFileSync(html, '<!doctype html><meta charset="utf-8"><title>Foldopia WASM benchmark</title>'
    + '<pre id="result">Running benchmark…</pre><script>'
    + bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
  console.log(`Open ${html} in a browser to run the benchmark`);
} else {
  console.log(`Median milliseconds across ${rounds} rounds (${process.version}, ${process.arch})`);
  console.table(benchmark(bytes, rounds));
}
