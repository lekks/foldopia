import { createGenerator } from '../src/core/wasm.ts';
import { verify } from '../src/core/verify.ts';

const cases = [
  ...Array.from({ length: 6 }, (_, i) => [101 + i, 'mid', 0.15, 1, 1, true]),
  [101, 'mid', 0.15, 1, 2, true],
  [101, 'mid', 0.15, 3, 2, true],
  [101, 'hard', 0.2, 2, 2, false],
];

export function benchmark(bytes, rounds) {
  const generate = createGenerator(new WebAssembly.Module(bytes));
  generate(7, 'easy', 0.15);
  const expected = [];
  const timings = [];
  for (let round = 0; round < rounds; round++) {
    timings.push(cases.map((args, index) => {
      const start = performance.now();
      const p = generate(...args);
      const ms = performance.now() - start;
      if (!p || !verify(p)) throw new Error('Invalid puzzle: ' + args.join(' '));
      const output = JSON.stringify(p, (_, v) => v instanceof Map || v instanceof Set ? [...v] : v);
      if (round === 0) expected.push(output);
      else if (output !== expected[index]) throw new Error('Output changed: ' + args.join(' '));
      return ms;
    }));
  }
  function median(measure) {
    const sorted = timings.map(measure).sort((a, b) => a - b);
    return Math.round((sorted[Math.floor((rounds - 1) / 2)] + sorted[Math.floor(rounds / 2)]) / 2);
  }
  return [
    ...cases.map(([seed, level, , diag, tech, single], i) => ({
      case: `${seed} ${level} d${diag}/t${tech} ${single ? 'single' : 'double'}`,
      medianMs: median(row => row[i]),
    })),
    { case: 'Six-puzzle batch', medianMs: median(row => row.slice(0, 6).reduce((sum, ms) => sum + ms, 0)) },
  ];
}
