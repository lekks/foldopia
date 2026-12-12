// Offline search. Only the printed quarters and the move limit are inputs.
// The production shortcut search, generated path and intermediate states are unused.
import { verify } from '../src/core/verify.ts';
import type { Puzzle, Box, CellPaint, FullMove, LineType, Paint, Solid } from '../src/core/types.ts';

type Spot = { x: number; y: number; top: Paint; bottom: Paint };
type Answer = { folds: FullMove[]; topColor: Solid };
export type SearchResult =
  | { status: 'found'; tried: number; answer: Answer }
  | { status: 'exhausted' | 'limit'; tried: number; through: number };

// Use six units per cell. Quarter centroids have offsets (3, 1), (5, 3),
// (3, 5), (1, 3). No centroid lies on any integer crease.
function flat(faces: CellPaint[]): Spot[] {
  return faces.flatMap(([front, back], i) =>
    ([['n', 3, 1], ['e', 5, 3], ['s', 3, 5], ['w', 1, 3]] as const).map(([q, x, y]) => ({
      x: (i % 8) * 6 + x, y: Math.floor(i / 8) * 6 + y, top: front[q], bottom: back[q],
    })));
}

const axes: LineType[] = ['v', 'h', 'd', 'a'];
function project(t: LineType, x: number, y: number) {
  return t === 'v' ? x : t === 'h' ? y : t === 'd' ? x - y : x + y;
}

function bounds(points: Spot[], t: LineType) {
  let min = Infinity, max = -Infinity;
  for (const { x, y } of points) {
    const n = project(t, x, y);
    min = Math.min(min, n);
    max = Math.max(max, n);
  }
  return { min, max };
}

// The point cloud is connected and has at most 256 quarters. Its span is
// bounded by the flat sheet's diameter because reflections across a crease
// never increase the distance between two points.
function key(x: number, y: number) { return x * 256 + y; }

function reflect(p: Spot, t: LineType, k: number): Spot {
  const { x, y } = p;
  return {
    x: t === 'v' ? 2 * k - x : t === 'h' ? x : t === 'd' ? y + k : k - y,
    y: t === 'v' ? y : t === 'h' ? 2 * k - y : t === 'd' ? x - k : k - x,
    top: p.bottom, bottom: p.top,
  };
}

export function searchPrint(faces: CellPaint[], limit: number, budget: number): SearchResult {
  if (faces.length !== 64 || !Number.isInteger(limit) || limit < 0 || limit > 8 ||
      !Number.isSafeInteger(budget) || budget < 1) throw new RangeError('Invalid search parameters');
  const start = flat(faces);
  let tried = 0;
  let stopped = false;
  const path: FullMove[] = [];
  function visit(points: Spot[], left: number): Answer | null {
    // A single crease can merge at most two stacks per position.
    if (points.length < 64 || points.length > 64 * 2 ** left) return null;
    const X = bounds(points, 'v'), Y = bounds(points, 'h');
    const x0 = Math.floor(X.min / 6), x1 = Math.floor(X.max / 6);
    const y0 = Math.floor(Y.min / 6), y1 = Math.floor(Y.max / 6);
    const box: Box = { x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    if (!left) {
      const color = points[0]!.top;
      if (box.w === 4 && box.h === 4 && color !== 'N' &&
          points.every(p => p.top === color && p.bottom === (color === 'B' ? 'W' : 'B'))) {
        return { folds: path.slice(), topColor: color };
      }
      return null;
    }
    const available = { B: 0, W: 0, N: 0 };
    const index = new Map<number, number>();
    for (const [i, p] of points.entries()) {
      // Two identical faces on one stack can supply at most one final position.
      available[p.top]++;
      if (p.top !== p.bottom) available[p.bottom]++;
      index.set(key(p.x, p.y), i);
    }
    if (available.B < 64 || available.W < 64) return null;
    const ranges = { v: X, h: Y, d: bounds(points, 'd'), a: bounds(points, 'a') };
    for (const t of axes) {
      // A fold preserves the projection along its crease. A 4x4 square
      // spans 22 units along an axis and 40 along a diagonal.
      const parallel = ranges[t === 'v' ? 'h' : t === 'h' ? 'v' : t === 'd' ? 'a' : 'd'];
      if (left === 1 && parallel.max - parallel.min !== (t === 'v' || t === 'h' ? 22 : 40)) continue;
      const { min, max } = ranges[t];
      for (let k = Math.ceil(min / 6) * 6; k < max; k += 6) {
        if (tried >= budget) { stopped = true; return null; }
        tried++;
        // Folding the other half with the same direction turns the result
        // over. Subsequent grid/diagonal creases remain in the same family.
        const side = k - min <= max - k ? -1 : 1;
        const next = points.slice();
        const moving: number[] = [];
        const targets: number[] = [];
        let size = points.length;
        let overBlack = available.B, overWhite = available.W;
        let underBlack = overBlack, underWhite = overWhite;
        for (let i = 0; i < points.length; i++) {
          const p = points[i]!;
          if ((project(t, p.x, p.y) - k) * side < 0) continue;
          const q = reflect(p, t, k);
          const target = index.get(key(q.x, q.y));
          if (target === undefined) {
            next[i] = q;
            continue;
          }
          size--;
          const r = points[target]!;
          // The contacting faces disappear. Reject both directions early
          // when neither leaves enough stacks capable of showing each colour.
          const black = Number(p.top === 'B' || p.bottom === 'B') + Number(r.top === 'B' || r.bottom === 'B');
          const white = Number(p.top === 'W' || p.bottom === 'W') + Number(r.top === 'W' || r.bottom === 'W');
          overBlack -= black - Number(p.bottom === 'B' || r.bottom === 'B');
          overWhite -= white - Number(p.bottom === 'W' || r.bottom === 'W');
          underBlack -= black - Number(p.top === 'B' || r.top === 'B');
          underWhite -= white - Number(p.top === 'W' || r.top === 'W');
          if ((overBlack < 64 || overWhite < 64) && (underBlack < 64 || underWhite < 64)) break;
          moving.push(i);
          targets.push(target);
        }
        if (size < 64 || size > 64 * 2 ** (left - 1)) continue;
        for (const dir of ['over', 'under'] as const) {
          const over = dir === 'over';
          if (over ? overBlack < 64 || overWhite < 64 : underBlack < 64 || underWhite < 64) continue;
          for (let i = 0; i < moving.length; i++) {
            const p = points[moving[i]!]!;
            const target = targets[i]!;
            const r = points[target]!;
            next[target] = over ? { ...r, top: p.bottom } : { ...r, bottom: p.top };
          }
          // A collision leaves only the target. Remove sources in descending
          // order so swapping in the last element never changes a pending index.
          const merged = next.slice();
          for (let i = moving.length - 1; i >= 0; i--) {
            const last = merged.pop()!;
            if (moving[i]! < merged.length) merged[moving[i]!] = last;
          }
          path.push({ kind: 'full', t, side, dir, c: k / 6, box });
          const answer = visit(merged, left - 1);
          path.pop();
          if (answer || stopped) return answer;
        }
      }
    }
    return null;
  }

  for (let depth = 2; depth <= limit; depth++) {
    const answer = visit(start, depth);
    if (answer) return { status: 'found', answer, tried };
    if (stopped) return { status: 'limit', through: depth - 1, tried };
  }
  return { status: 'exhausted', through: limit, tried };
}

export function auditPuzzle(puzzle: Puzzle, budget: number) {
  if (!verify(puzzle)) throw new Error('Invalid original solution');
  const limit = puzzle.folds.length - 1;
  const printed = searchPrint(puzzle.faces, limit, budget);
  if (printed.status === 'found') {
    if (!verify({ ...puzzle, ...printed.answer })) throw new Error('Invalid printed witness');
    return { status: printed.status, paper: 'printed', printed };
  }
  if (!puzzle.singleSided) return { status: printed.status, printed };
  const faces: CellPaint[] = puzzle.faces.map(([front]) => [front, { n: 'W', e: 'W', s: 'W', w: 'W' }]);
  const white = searchPrint(faces, limit, budget);
  if (white.status === 'found') {
    if (!verify({ ...puzzle, ...white.answer, faces, singleSided: false })) throw new Error('Invalid white-back witness');
    return { status: white.status, paper: 'white-back', printed, white };
  }
  // Every printed solution also works with a white back.
  return { status: white.status, printed, white };
}
