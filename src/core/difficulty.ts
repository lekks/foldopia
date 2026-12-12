import { isDiagonal } from './geometry.ts';
import type { Level, Move, MoveKind, Tech } from './types.ts';

export function foldRange(level: Level, diag: number, tech: Tech, single: boolean): [number, number] {
  const min = Math.max(diag + 2, tech === 2 ? 4 : 2);
  const easyMax = Math.max(3, min, single && diag > 0 ? 4 : 0);
  const midMax = Math.max(5, easyMax + 1);
  if (level === 'easy') return [min, easyMax];
  if (level === 'mid') return [easyMax + 1, midMax];
  return [midMax + 1, 8];
}

export function solutionStars(folds: Move[], decoy: number): number {
  const count = (k: MoveKind) => folds.filter(f => f.kind === k).length;
  let switches = 0;
  for (let i = 1; i < folds.length; i++) if (folds[i]!.t !== folds[i - 1]!.t) switches++;
  const score = folds.length + folds.filter(f => f.dir === 'under').length * 0.6 + switches * 0.4
    + folds.filter(f => isDiagonal(f.t)).length * 1.2 + count('flap') * 1 + count('tuck') * 1.8 + decoy * 6;
  return Math.max(1, Math.min(5, Math.round((score - 1.5) / 2)));
}
