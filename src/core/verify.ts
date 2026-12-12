import { applyFold, onSide } from './fold.ts';
import { ap, LINE, mirror, NB, QS } from './geometry.ts';
import { candidates, initState, isSquare } from './state.ts';
import type { CellPaint, FlapMove, Move, Puzzle, Solid, State, TuckMove } from './types.ts';
import { isValid } from './validity.ts';

/** The outer faces of the folded square all come from the front of the flat sheet. */
function usesOnlyFront(m: State): boolean {
  for (const { stack } of m.values()) {
    if (stack[stack.length - 1]!.up !== 0 || stack[0]!.up !== 1) return false;
  }
  return true;
}

function validSelection(m: State, move: FlapMove | TuckMove): boolean {
  const { flap, partial, dir } = move;
  if (!(flap instanceof Set) || !flap.size || typeof partial !== 'boolean' || (move.kind === 'flap' && !partial)) return false;
  const side = new Set<number>();
  const reflection = mirror(move.t, move.c);
  let pocket = 0;
  for (const { X, Y, stack } of m.values()) {
    if (!onSide(move, X, Y)) continue;
    let selected = false;
    for (let i = 0; i < stack.length; i++) {
      const { f } = stack[dir === 'over' ? i : stack.length - 1 - i]!;
      side.add(f);
      if (flap.has(f)) selected = true;
      else if (selected) return false; // A layer blocks access from the chosen face.
    }
    if (selected && move.kind === 'tuck') {
      const [x, y] = ap(reflection, X, Y);
      pocket = Math.max(pocket, m.get(`${x},${y}`)?.stack.length ?? 0);
    }
  }
  if (move.kind === 'tuck' && (!Number.isInteger(move.depth) || move.depth < 1 || move.depth >= pocket)) return false;
  for (const f of flap) if (!side.has(f)) return false;
  if (!partial) return flap.size === side.size;
  if (flap.size === side.size) return false;

  // A flap is one entire connected component of the moving half-plane.
  const component = new Set([flap.values().next().value!]);
  for (const f of component) for (const [neighbor] of NB[f]!) {
    if (side.has(neighbor)) {
      if (!flap.has(neighbor)) return false;
      component.add(neighbor);
    }
  }
  return component.size === flap.size;
}

function legalMove(m: State, f: Move): boolean {
  if (!Object.hasOwn(LINE, f.t) || (f.side !== 1 && f.side !== -1) ||
      (f.dir !== 'over' && f.dir !== 'under') || !candidates(m, f.t).includes(f.c)) return false;
  return f.kind === 'full' || ((f.kind === 'flap' || f.kind === 'tuck') && validSelection(m, f));
}

function solved(m: State, faces: CellPaint[], topColor: Solid): boolean {
  const bot = topColor === 'B' ? 'W' : 'B';
  for (const { stack } of m.values()) {
    const t = stack.at(-1)!, b = stack[0]!;
    if (faces[t.id]![t.up][t.q] !== topColor || faces[b.id]![b.up === 0 ? 1 : 0][b.q] !== bot) return false;
  }
  return true;
}

/** Try deleting any subset of steps or simplifying a single special move.
 * Keep crease coordinates fixed and recheck masks and pockets after changes. */
export function hasRedundantSteps(p: Puzzle, faces = p.faces): boolean {
  function visit(m: State, start: number, allowSkips: boolean): boolean {
    if ((allowSkips || start === p.folds.length) && isSquare(m) &&
        (solved(m, faces, 'B') || solved(m, faces, 'W'))) return true;
    const end = allowSkips ? p.folds.length : Math.min(start + 1, p.folds.length);
    for (let i = start; i < end; i++) {
      const f = p.folds[i]!;
      if (!legalMove(m, f)) continue;
      const next = applyFold(m, f);
      // A full fold preserves validity. Partial selections and insertions may not.
      if ((f.kind === 'full' || isValid(next)) && visit(next, i + 1, allowSkips)) return true;
    }
    return false;
  }
  // Choose the first changed move and reuse the verified prefix.
  return p.folds.some((f, i) => {
    const m = p.states[i]!;
    if (visit(m, i + 1, true)) return true;
    if (f.kind === 'full') return false;
    for (const dir of ['over', 'under'] as const) {
      if (visit(applyFold(m, { ...f, kind: 'full', dir }), i + 1, false)) return true;
    }
    if (f.kind !== 'tuck' || !f.partial) return false;
    const flap = applyFold(m, { ...f, kind: 'flap', partial: true });
    return isValid(flap) && visit(flap, i + 1, false);
  });
}

/** Replay every move, check the layer order and both faces of the final square. */
export function verify(p: Puzzle): boolean {
  let m = initState();
  for (const f of p.folds) {
    if (!legalMove(m, f)) return false;
    m = applyFold(m, f);
    if (!isValid(m)) return false;
  }
  if (!isSquare(m)) return false;
  if (p.singleSided && (!usesOnlyFront(m) || p.faces.some(cell => QS.some(q => cell[1][q] !== 'N')))) return false;
  return solved(m, p.faces, p.topColor);
}
