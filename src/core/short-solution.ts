import { foldRange, solutionStars } from './difficulty.ts';
import { applyFold } from './fold.ts';
import { decode, isDiagonal, QI, T } from './geometry.ts';
import { bbox, initState, isSquare } from './state.ts';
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

function search(state: Surface, origin: Box, limit: number): FullMove[] | null {
  const { box, top, bottom } = state;
  const lower = Number(box.w > T) + Number(box.h > T);
  if (lower > limit || state.black < area || state.white < area) return null;
  if (!lower) {
    const first = ((box.y0 - origin.y0) * origin.w + box.x0 - origin.x0) * 4;
    for (let y = 0; y < T; y++) for (let x = 0; x < T * 4; x++) {
      const i = first + y * origin.w * 4 + x;
      if (top[i] !== top[first] || bottom[i] !== bottom[first]) return null;
    }
    return [];
  }

  let best: FullMove[] | null = null;
  for (const t of ['h', 'v'] as const) {
    const size = t === 'v' ? box.w : box.h;
    const start = t === 'v' ? box.x0 : box.y0;
    // Moving the longer side instead is equivalent to turning the result over.
    // Always fold the shorter side to keep every box within the original grid.
    for (let n = Math.min(size - T, Math.floor(size / 2)); n > 0; n--) {
      if (n < size - T && lower === limit) break;
      for (const side of [1, -1] as const) {
        if (side === -1 && n * 2 === size) continue;
        const c = start + (side === 1 ? size - n : n);
        for (const dir of ['over', 'under'] as const) {
          const move: FullMove = { kind: 'full', t, side, dir, c, box };
          const next = fold(state, origin, move, n);
          if (!next) continue;
          const tail = search(next, origin, limit - 1);
          if (!tail) continue;
          best = [move, ...tail];
          if (best.length === lower) return best;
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
  return search(surface(state, faces, box), box, limit);
}

export function hasShortSolution(faces: CellPaint[]): boolean {
  return shortestStraightSolution(faces, 3) !== null;
}

// Grid-line folds keep every printed cell intact, including flap folds and tucks.
// Each solid side would therefore need T*T whole cell faces of its colour.
export function requiresDiagonal(faces: CellPaint[]): boolean {
  let black = 0, white = 0;
  for (const cell of faces) for (const { n, e, s, w } of cell) {
    if (n !== e || n !== s || n !== w) continue;
    if (n === 'B') black++;
    if (n === 'W') white++;
  }
  return black < T * T || white < T * T;
}

// Check the flat sheet and each prefix ending in a special move. Straight
// moves between those points are already covered by the preceding search.
export function refineSolution(p: Puzzle): Puzzle | null {
  const [min] = foldRange(p.level, p.diag, p.tech, !!p.singleSided);
  let best = p;
  for (let i = 0; i + 1 < best.folds.length; i++) {
    const prev = p.folds[i - 1];
    if (!prev && p.diag > 0) continue; // Both generators enforce requiresDiagonal.
    if (prev?.kind === 'full' && !isDiagonal(prev.t)) continue;
    const tail = shortestStraightSolution(p.faces, best.folds.length - i - 1, p.states[i]!);
    if (!tail) continue;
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
  return best;
}
