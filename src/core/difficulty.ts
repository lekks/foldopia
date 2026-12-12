import { isDiagonal } from './geometry.ts';
import type { Level, Move, MoveKind, Tech } from './types.ts';

export const profiles = {
  A: { level: 'easy', diag: 0, tech: 0 },
  B: { level: 'mid', diag: 0, tech: 0 },
  C: { level: 'mid', diag: 1, tech: 0 },
  D: { level: 'mid', diag: 1, tech: 1 },
  E: { level: 'hard', diag: 2, tech: 1 },
  F: { level: 'hard', diag: 2, tech: 2 },
  G: { level: 'hard', diag: 3, tech: 1 },
  H: { level: 'hard', diag: 3, tech: 2 },
} as const satisfies Record<string, { level: Level; diag: number; tech: Tech }>;

export type Profile = keyof typeof profiles;
export const profileIds = Object.keys(profiles) as Profile[];

export function profileFor(level: Level, diag: number, tech: Tech): Profile | undefined {
  return profileIds.find(id => {
    const p = profiles[id];
    return p.level === level && p.diag === diag && p.tech === tech;
  });
}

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
