import { foldRange, solutionStars } from './difficulty.ts';
import { applyFold, onSide } from './fold.ts';
import { ap, decode, isDiagonal, mirror, QI, QOFF, QS, S, T } from './geometry.ts';
import { bbox, candidates, initState, isSquare } from './state.ts';
import { hasRedundantSteps } from './verify.ts';
import { isValid } from './validity.ts';
import type { Box, CellPaint, FullMove, Move, Paint, Puzzle, State } from './types.ts';

// Full folds cannot expose inner layers. Only the two outer colours of each
// quarter matter, even when a previous diagonal left a non-rectangular shape.
type Plane = (Paint | undefined)[];
interface Surface {
  box: Box;
  top: Plane;
  bottom: Plane;
  black: number;
  white: number;
}

const area = T * T * 4;

function surface(state: State, faces: CellPaint[], origin: Box): Surface {
  const top: Plane = [], bottom: Plane = [];
  let black = 0, white = 0;
  for (const { X, Y, stack } of state.values()) {
    const { cx, cy, q } = decode(X, Y);
    const i = ((cy - origin.y0) * origin.w + cx - origin.x0) * 4 + QI[q];
    const a = stack.at(-1)!, b = stack[0]!;
    top[i] = faces[a.id]![a.up][a.q];
    bottom[i] = faces[b.id]![b.up === 0 ? 1 : 0][b.q];
    black += Number(top[i] === 'B') + Number(bottom[i] === 'B');
    white += Number(top[i] === 'W') + Number(bottom[i] === 'W');
  }
  return { box: origin, top, bottom, black, white };
}

const reflected = {
  h: [QI.s, QI.e, QI.n, QI.w],
  v: [QI.n, QI.w, QI.s, QI.e],
};

function fold(state: Surface, origin: Box, move: FullMove, n: number): Surface | null {
  const { box, c, t, side, dir } = move;
  const vertical = t === 'v';
  const mirror = vertical ? reflected.v : reflected.h;
  const next = { ...box };
  if (vertical) {
    if (side === 1) next.x1 = c - 1;
    else next.x0 = c;
    next.w -= n;
  } else {
    if (side === 1) next.y1 = c - 1;
    else next.y0 = c;
    next.h -= n;
  }

  const over = dir === 'over';
  const near = (over ? state.top : state.bottom).slice();
  const far = (over ? state.bottom : state.top).slice();
  let { black, white } = state;
  const stride = vertical ? 1 : origin.w;
  const start = ((vertical ? box.y0 : c) - origin.y0) * origin.w + (vertical ? c : box.x0) - origin.x0;
  for (let j = 0; j < (vertical ? box.h : box.w); j++) {
    const crease = start + j * (vertical ? origin.w : 1);
    for (let k = 0; k < n; k++) {
      const left = (crease - (k + 1) * stride) * 4;
      const right = (crease + k * stride) * 4;
      for (let q = 0; q < 4; q++) {
        const src = (side === 1 ? right : left) + q;
        const dst = (side === 1 ? left : right) + mirror[q]!;
        if (!near[src]) continue;
        if (near[dst]) {
          // The two near faces touch and disappear for good.
          black -= Number(near[src] === 'B') + Number(near[dst] === 'B');
          white -= Number(near[src] === 'W') + Number(near[dst] === 'W');
          if (black < area || white < area) return null;
        } else {
          far[dst] = near[src];
        }
        near[dst] = far[src];
      }
    }
  }
  return { box: next, top: over ? near : far, bottom: over ? far : near, black, white };
}

// A grid-only prefix always leaves a rectangle. Cache the geometric transfer
// of its visible quarters for each possible diagonal, independent of paint.
// A moving quarter swaps its top and bottom faces.
interface Transfer {
  t: 'a' | 'd';
  c: number;
  box: Box;
  stationary: number[];
  moving: number[];
}
const transfers = new Map<number, Transfer[]>();

function diagonalTransfers(w: number, h: number): Transfer[] {
  const key = w * 100 + h;
  const cached = transfers.get(key);
  if (cached) return cached;
  const plans: Transfer[] = [];
  for (const t of ['d', 'a'] as const) {
    for (let c = t === 'd' ? 1 - h : 1; c < (t === 'd' ? w : w + h); c++) {
      const crease = { t, c, side: 1 as const };
      const transform = mirror(t, c);
      const points = [];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const q of QS) {
        const X = x*S + QOFF[q][0], Y = y*S + QOFF[q][1];
        const flip = onSide(crease, X, Y);
        const dst = flip ? decode(...ap(transform, X, Y)) : { cx: x, cy: y, q };
        x0 = Math.min(x0, dst.cx); x1 = Math.max(x1, dst.cx);
        y0 = Math.min(y0, dst.cy); y1 = Math.max(y1, dst.cy);
        points.push({ src: (y*w+x)*4 + QI[q], dst, flip });
      }
      const box = { x0, y0, x1, y1, w: x1-x0+1, h: y1-y0+1 };
      const stationary: number[] = [], moving: number[] = [];
      for (const { src, dst, flip } of points) {
        const i = ((dst.cy-y0)*box.w + dst.cx-x0)*4 + QI[dst.q];
        (flip ? moving : stationary)[i] = src;
      }
      plans.push({ t, c, box, stationary, moving });
    }
  }
  transfers.set(key, plans);
  return plans;
}

// Try the one required diagonal here. After it only straight folds remain.
function turn(state: Surface, origin: Box, limit: number): FullMove[] | null {
  const { box } = state;
  const src: number[] = [];
  for (let y = box.y0; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) {
    const i = ((y-origin.y0)*origin.w + x-origin.x0)*4;
    src.push(i, i+1, i+2, i+3);
  }
  let best: FullMove[] | null = null;
  for (const plan of diagonalTransfers(box.w, box.h)) {
    const b = plan.box;
    if (Number(b.w > T) + Number(b.h > T) >= limit) continue;
    const dest = { ...b, x0: b.x0+box.x0, x1: b.x1+box.x0, y0: b.y0+box.y0, y1: b.y1+box.y0 };
    for (const dir of ['over', 'under'] as const) {
      const top: Plane = [], bottom: Plane = [];
      let black = 0, white = 0;
      for (let i = 0; i < b.w*b.h*4; i++) {
        const a = plan.stationary[i], m = plan.moving[i];
        if (a === undefined && m === undefined) continue;
        const upper = m !== undefined && (a === undefined || dir === 'over')
          ? state.bottom[src[m]!] : state.top[src[a!]!];
        const lower = m !== undefined && (a === undefined || dir === 'under')
          ? state.top[src[m]!] : state.bottom[src[a!]!];
        top[i] = upper; bottom[i] = lower;
        black += Number(upper === 'B') + Number(lower === 'B');
        white += Number(upper === 'W') + Number(lower === 'W');
      }
      const tail = search({ box: dest, top, bottom, black, white }, dest, limit-1);
      if (!tail) continue;
      const c = plan.c + box.x0 + (plan.t === 'd' ? -box.y0 : box.y0);
      best = [{ kind: 'full', t: plan.t, c, side: 1, dir, box }, ...tail];
      limit = tail.length;
    }
  }
  return best;
}

function search(state: Surface, origin: Box, limit: number, diagonal = false): FullMove[] | null {
  const { box, top, bottom } = state;
  const lower = Number(box.w > T) + Number(box.h > T);
  // Folding a rectangle diagonally leaves both extents at least its
  // shorter dimension and preserves their sum. Each oversize dimension
  // still needs a straight fold. A 4x4 rectangle cannot lose any paper.
  const minimum = lower + Number(diagonal);
  if (minimum > limit || state.black < area || state.white < area) return null;
  if (!lower) {
    if (diagonal) return null;
    const first = ((box.y0 - origin.y0) * origin.w + box.x0 - origin.x0) * 4;
    for (let y = 0; y < T; y++) for (let x = 0; x < T * 4; x++) {
      const i = first + y * origin.w * 4 + x;
      if (top[i] !== top[first] || bottom[i] !== bottom[first]) return null;
    }
    return [];
  }

  let best = diagonal ? turn(state, origin, limit) : null;
  if (best) {
    if (best.length === minimum) return best;
    limit = best.length - 1;
  }
  for (const t of ['h', 'v'] as const) {
    const size = t === 'v' ? box.w : box.h;
    const start = t === 'v' ? box.x0 : box.y0;
    // Moving the longer side instead is equivalent to turning the result over.
    // Always fold the shorter side to keep every box within the original grid.
    for (let n = Math.min(size - T, Math.floor(size / 2)); n > 0; n--) {
      if (n < size - T && minimum === limit) break;
      for (const side of [1, -1] as const) {
        if (side === -1 && n * 2 === size) continue;
        const c = start + (side === 1 ? size - n : n);
        for (const dir of ['over', 'under'] as const) {
          const move: FullMove = { kind: 'full', t, side, dir, c, box };
          const next = fold(state, origin, move, n);
          if (!next) continue;
          const tail = search(next, origin, limit - 1, diagonal);
          if (!tail) continue;
          best = [move, ...tail];
          if (best.length === minimum) return best;
          limit = best.length - 1;
        }
      }
    }
  }
  return best;
}

/** Shortest sequence of full grid-line folds up to and including the given limit. */
export function shortestStraightSolution(faces: CellPaint[], limit: number, state = initState()): FullMove[] | null {
  const box = bbox(state);
  if (box.w < T || box.h < T || state.size < area) return null;
  return search(surface(state, faces, box), box, limit);
}

/** All full grid-fold prefixes and suffixes around one diagonal, from a flat sheet. */
export function shortestOneDiagonal(faces: CellPaint[], limit: number): FullMove[] | null {
  const flat = initState(), box = bbox(flat);
  return search(surface(flat, faces, box), box, limit, true);
}

// A full diagonal can replace a different crease or bypass a flap entirely.
// Moving the opposite half amounts to turning the result over.
function diagonalFinish(faces: CellPaint[], limit: number, state: State): FullMove[] | null {
  const box = bbox(state);
  let best: FullMove[] | null = null;
  for (const t of ['d', 'a'] as const) for (const c of candidates(state, t)) {
    for (const dir of ['over', 'under'] as const) {
      const move: FullMove = { kind: 'full', t, side: 1, dir, c, box };
      const next = applyFold(state, move);
      const tail = shortestStraightSolution(faces, limit - 1, next);
      if (!tail) continue;
      best = [move, ...tail];
      if (!tail.length) return best;
      limit = tail.length;
    }
  }
  return best;
}

function requiresFlap(p: Puzzle): boolean {
  return p.level === 'mid' && p.diag === 1 && p.tech === 1;
}

function shortcut(p: Puzzle, faces: CellPaint[], length: number, whiteBack: boolean) {
  let best: { prefix: number; tail: FullMove[] } | null = null;
  for (let i = 0; i + 1 < length; i++) {
    const prev = p.folds[i - 1];
    const state = p.states[i]!;
    // A straight prefix is already covered by the preceding straight search.
    // The kernel's whole-cell test only rules out printed, front-only shortcuts.
    if (prev ? prev.kind !== 'full' || isDiagonal(prev.t) : !p.diag || whiteBack) {
      const tail = shortestStraightSolution(faces, length - i - 1, state);
      if (tail) {
        best = { prefix: i, tail };
        length = i + tail.length;
      }
    }
    // D gets a stronger all-full test after shortening, including ties.
    if (p.diag && i + 1 < length && (i > 0 || !requiresFlap(p))) {
      const tail = i === 0 ? shortestOneDiagonal(faces, Math.min(4, length - 1))
        : diagonalFinish(faces, Math.min(4, length - i - 1), state);
      if (tail) {
        best = { prefix: i, tail };
        length = i + tail.length;
      }
    }
  }
  return best;
}

export function refineSolution(p: Puzzle): Puzzle | null {
  const [min] = foldRange(p.level, p.diag, p.tech, !!p.singleSided);
  let best = p;
  const shorter = shortcut(p, p.faces, p.folds.length, false);
  if (shorter) {
    const { prefix: i, tail } = shorter;
    const folds: Move[] = [...p.folds.slice(0, i), ...tail];
    if (folds.length < min || folds.filter(f => isDiagonal(f.t)).length !== p.diag ||
        (p.tech >= 1 && folds.every(f => f.kind === 'full')) ||
        (p.tech === 2 && !folds.some(f => f.kind === 'tuck'))) return null;
    const states = p.states.slice(0, i + 1);
    for (const move of tail) {
      const next = applyFold(states.at(-1)!, move);
      if (!isValid(next)) return null;
      states.push(next);
    }
    const last = states.at(-1)!;
    if (!isSquare(last)) throw new Error('Invalid shortcut shape');
    const first = last.values().next().value!;
    const top = first.stack.at(-1)!;
    const topColor = p.faces[top.id]![top.up][top.q];
    if (topColor === 'N') throw new Error('Invalid shortcut surface');
    best = { ...p, folds, states, topColor, stars: solutionStars(folds, p.decoy) };
  }
  let physical = p.faces;
  if (p.singleSided && best.folds.length > 2) {
    // The official answer must work with any light ink. Reject prints that
    // become easier when blank white paper can supply the light colour.
    physical = p.faces.map(([front]) => [front, { n: 'W', e: 'W', s: 'W', w: 'W' }]);
    if (shortcut(best, physical, best.folds.length, true)) return null;
    // White paper can also bypass the required diagonal at equal length.
    if (p.diag === 1 && p.level === 'mid' && shortestStraightSolution(physical, best.folds.length)) return null;
  }
  // A full-fold solution of the same length would turn D into a C puzzle.
  if (requiresFlap(best) && shortestOneDiagonal(physical, best.folds.length)) return null;
  // Grid-only answers have already undergone an exhaustive search.
  if ((best.diag > 1 || best.tech > 0) && hasRedundantSteps(best, physical)) return null;
  return best;
}
