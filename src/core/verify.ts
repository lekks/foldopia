import { applyFold, movesAt } from './fold.ts';
import { QS } from './geometry.ts';
import { candidates, initState, isSquare } from './state.ts';
import type { Puzzle, State } from './types.ts';
import { isValid } from './validity.ts';

/** The outer faces of the folded square all come from the front of the flat sheet. */
function usesOnlyFront(m: State): boolean {
  for (const { stack } of m.values()) {
    if (stack[stack.length - 1]!.up !== 0 || stack[0]!.up !== 1) return false;
  }
  return true;
}

/** Replays the moves, confirms every state is a real flat fold and both outer faces of the square are solid. */
export function verify(p: Puzzle): boolean {
  let m = initState();
  for (const f of p.folds) {
    if (!candidates(m, f.t).includes(f.c)) return false;
    if (f.kind !== 'full') {
      const moved = new Set<number>();
      for (const pos of m.values()) if (movesAt(f, pos)) {
        for (const layer of pos.stack) if (f.flap.has(layer.f)) moved.add(layer.f);
      }
      if (!moved.size || moved.size !== f.flap.size) return false;
    }
    m = applyFold(m, f);
    if (!isValid(m)) return false;
  }
  if (!isSquare(m)) return false;
  if (p.singleSided && (!usesOnlyFront(m) || p.faces.some(cell => QS.some(q => cell[1][q] !== 'N')))) return false;
  const bot = p.topColor === 'B' ? 'W' : 'B';
  for (const s of m.values()) {
    const t = s.stack[s.stack.length - 1]!, b = s.stack[0]!;
    if (p.faces[t.id]![t.up][t.q] !== p.topColor || p.faces[b.id]![b.up === 0 ? 1 : 0][b.q] !== bot) return false;
  }
  return true;
}
