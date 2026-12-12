import { easySingle, easyDuplex } from '../core/easy.ts';
import { maxSeed, mediumSingle, mediumDuplex } from '../core/wasm.ts';
import type { Language } from '../core/language.ts';
import { messages } from './i18n.ts';
import { foldRange, profileFor, profiles, type Profile } from '../core/difficulty.ts';
import type { Puzzle } from '../core/types.ts';

export { profiles, profileIds, type Profile } from '../core/difficulty.ts';
export const defaultProfile: Profile = 'A';
export { maxSeed };

export interface PuzzleCode {
  profile: Profile;
  seed: number;
  decoyPercent: number;
  doubleSided?: boolean;
}

export function codeLimit({ profile, decoyPercent, doubleSided }: PuzzleCode): number {
  if (decoyPercent) return maxSeed;
  if (profile === 'A') return doubleSided ? easyDuplex.length : easySingle.length;
  if (profile === 'B') return doubleSided ? mediumDuplex : mediumSingle;
  return maxSeed;
}

// Worksheets are always single-sided, even when viewing a duplex puzzle.
export function worksheetLimit(code: PuzzleCode): number {
  return Math.min(50, codeLimit({ ...code, doubleSided: false }));
}

export function formatCode({ profile, seed, decoyPercent, doubleSided }: PuzzleCode): string {
  return `${doubleSided ? '%' : ''}${profile}-${seed}${decoyPercent ? `-${decoyPercent}` : ''}`;
}

export function parseCode(value: string): PuzzleCode | null {
  const match = /^(%)?([A-H])\s*-\s*(\d{1,6})(?:\s*-\s*(\d{1,2}))?(?:\s*-\s*(2S))?$/i.exec(value.trim());
  if (!match || Number(match[3]) === 0) return null;
  const decoyPercent = Number(match[4] ?? 0);
  if (decoyPercent > 50 || decoyPercent % 5 !== 0) return null;
  return { profile: match[2]!.toUpperCase() as Profile, seed: Number(match[3]), decoyPercent, ...((match[1] || match[5]) ? { doubleSided: true } : {}) };
}

export function puzzleCode(p: Puzzle): string {
  const profile = profileFor(p.level, p.diag, p.tech);
  const percent = p.decoy * 100;
  const decoyPercent = Math.round(percent);
  return profile && Math.abs(percent - decoyPercent) < 1e-8 && decoyPercent >= 0 && decoyPercent <= 50 && decoyPercent % 5 === 0
    ? formatCode({ profile, seed: p.seed, decoyPercent, doubleSided: !p.singleSided }) : String(p.seed);
}

export function profileLabel(id: Profile, language: Language = 'ru', singleSided = true): string {
  const { level, diag, tech } = profiles[id];
  const [lo, hi] = foldRange(level, diag, tech, singleSided);
  const count = lo === hi ? String(lo) : `${lo}–${hi}`;
  const text = messages[language];
  return `${id} · ${text.foldCount(count, hi)} · ${text.diagonals[diag]} · ${text.techniques[tech]}`;
}
