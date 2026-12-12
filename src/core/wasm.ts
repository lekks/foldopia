import { easySingle, easyDuplex } from './easy.ts';
import { printKeys, solutionKey } from './print-key.ts';
import { refineSolution } from './short-solution.ts';
// WASM generates a candidate. Search for shortcuts on the finished print.
import { NB, QS } from './geometry.ts';
import type { Affine, CellPaint, Level, Move, Paint, Puzzle, Side, Solid, State, Tech } from './types.ts';

import { foldRange } from './difficulty.ts';
export const maxSeed = 999999;
// Counts are checked when the kernel builds its index and in catalogue tests.
export const mediumSingle = 983, mediumDuplex = 22064;

// Each half of a block excludes rotations and reflections. Exact repeats
// are excluded across both halves, including when a code is opened directly.
const blockSize = 100;
class PrintBlock {
  readonly id: string;
  readonly retries = new Map<number, number>();
  private readonly exact = new Set<string>();
  private readonly groups = Array.from({ length: 2 }, () => ({
    designs: new Set<string>(), solutions: new Set<string>(),
  }));

  constructor(id: string) { this.id = id; }

  candidate(seed: number, faces: CellPaint[], retry: number) {
    const group = this.groups[Math.floor((seed - 1) % blockSize / 50)]!;
    const keys = printKeys({ faces });
    if (this.exact.has(keys.exact) || group.designs.has(keys.reflection)) return null;
    return (p: Puzzle) => {
      const solution = solutionKey(p);
      if (group.solutions.has(solution)) return false;
      group.solutions.add(solution);
      this.retries.set(seed, retry);
      this.exact.add(keys.exact);
      group.designs.add(keys.reflection);
      return true;
    };
  }
}

const LINES = ['v', 'h', 'd', 'a'] as const;
const PAINT = ['N', 'B', 'W'] as const satisfies readonly Paint[];

interface Kernel {
  memory: WebAssembly.Memory;
  set_neighbor(facet: number, edge: number, neighbor: number, x: number, y: number): void;
  has_shortcut(length: number, single: number): number;
  generate_puzzle(seed: number, lo: number, hi: number, decoy: number, diag: number, tech: number, single: number): number;
}

export function createGenerator(module: WebAssembly.Module) {
  if (NB.length !== 256) throw new Error('The WASM generator requires 256 facets');
  const kernel = new WebAssembly.Instance(module).exports as unknown as Kernel;
  NB.forEach((neighbors, facet) => {
    for (let edge = 0; edge < 3; edge++) {
      const [neighbor, x, y] = neighbors[edge] ?? [-1, 0, 0];
      kernel.set_neighbor(facet, edge, neighbor, x, y);
    }
  });
  function generate(seed: number, level: Level, decoy: number, diag: number, tech: Tech,
                    singleSided: boolean, block?: PrintBlock): Puzzle | null {
    if (!Number.isInteger(seed) || seed < 1 || seed > maxSeed ||
        !Number.isInteger(diag) || diag < 0 || diag > 3 ||
        !Number.isInteger(tech) || tech < 0 || tech > 2 ||
        !Number.isFinite(decoy) || decoy < 0 || decoy > 0.5) return null;
    const [lo, hi] = foldRange(level, diag, tech, singleSided);
    const assigned = block?.retries.get(seed);
    // D and single-sided tucks often admit a simpler move on the same crease.
    const extraAttempts = block || (level === 'mid' && diag === 1 && tech === 1) || (singleSided && tech === 2);
    const attempts = extraAttempts ? 128 : 32;
    const end = assigned === undefined ? attempts : assigned + 1;
    for (let retry = assigned ?? 0; retry < end; retry++) {
      // Each retry gets a disjoint range, outside the public puzzle numbers.
      const ptr = kernel.generate_puzzle(seed + retry * (maxSeed + 1), lo, hi, decoy, diag, tech, +singleSided);
      if (!ptr) {
        if (block || level === 'hard' || diag > 0) continue;
        return null;
      }
      const data = new Int32Array(kernel.memory.buffer, ptr);
      let offset = 0;
      const take = () => data[offset++]!;
      const foldCount = take(), topColor = PAINT[take()] as Solid, decoys = take(), stars = take();
      // A positive decoy setting must add variety beyond the finite A/B catalogues.
      if (block && !decoys) continue;
      const faces: CellPaint[] = [];
      const face = () => ({ n: PAINT[take()]!, e: PAINT[take()]!, s: PAINT[take()]!, w: PAINT[take()]! });
      for (let i = 0; i < NB.length / 4; i++) faces.push([face(), face()]);
      const reserve = assigned === undefined ? block?.candidate(seed, faces, retry) : undefined;
      if (reserve === null) continue;
      const folds: Move[] = [];
      for (let i = 0; i < foldCount; i++) {
        const kind = take(), t = LINES[take()]!, c = take(), side = take() as Side;
        const dir = take() ? 'over' as const : 'under' as const;
        const partial = !!take(), depth = take();
        const x0 = take(), y0 = take(), x1 = take(), y1 = take();
        const move = { t, c, side, dir, box: { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
        const size = take();
        if (kind === 0) {
          folds.push({ ...move, kind: 'full' });
        } else {
          const flap = new Set<number>();
          for (let f = 0; f < size; f++) flap.add(take());
          folds.push(kind === 1 ? { ...move, kind: 'flap', flap, partial: true }
            : { ...move, kind: 'tuck', flap, partial, depth });
        }
      }
      const states: State[] = [];
      for (let i = 0; i <= foldCount; i++) {
        const n = take(), state: State = new Map();
        for (let j = 0; j < n; j++) {
          const X = take(), Y = take(), size = take();
          const stack = [];
          for (let h = 0; h < size; h++) {
            const f = take(), up = take() as 0 | 1;
            const t: Affine = [take(), take(), take(), take(), take(), take()];
            stack.push({ f, id: f >>> 2, q: QS[f % 4]!, up, t });
          }
          state.set(`${X},${Y}`, { X, Y, stack });
        }
        states.push(state);
      }
      const accepted = refineSolution({
        seed, level, decoy, diag, tech, ...(singleSided ? { singleSided } : {}), folds, states, faces, topColor, decoys, stars,
      });
      if (accepted) {
        // The kernel still holds this candidate's paint. Refinement may have
        // shortened its answer, so use the accepted length as the upper bound.
        if (level === 'hard' && diag >= 2 && tech &&
            kernel.has_shortcut(accepted.folds.length, +singleSided)) continue;
        if (reserve && !reserve(accepted)) continue;
        return accepted;
      }
    }
    return null;
  }

  // Allocate A/B decoy codes in a fixed order even when opened by a direct link.
  // Cache only the current block's print keys and retry indices.
  let block: PrintBlock | undefined;
  return (seed: number, level: Level = 'mid', decoy = 0, diag = 0, tech: Tech = 0, singleSided = false): Puzzle | null => {
    if (level === 'hard' || diag !== 0 || tech !== 0 || !Number.isInteger(seed) || seed < 1 || seed > maxSeed) {
      return generate(seed, level, decoy, diag, tech, singleSided);
    }
    if (decoy === 0) {
      const limit = level === 'easy' ? (singleSided ? easySingle : easyDuplex)
        : (singleSided ? mediumSingle : mediumDuplex);
      return seed <= limit ? generate(seed, level, decoy, diag, tech, singleSided) : null;
    }
    const start = Math.floor((seed - 1) / blockSize) * blockSize + 1;
    const id = [start, level, decoy, singleSided].join('/');
    if (block?.id !== id) block = new PrintBlock(id);
    for (let n = start; n < seed; n++) {
      if (!block.retries.has(n)) generate(n, level, decoy, diag, tech, singleSided, block);
    }
    return generate(seed, level, decoy, diag, tech, singleSided, block);
  };
}
