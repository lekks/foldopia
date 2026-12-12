import { N, QS } from './geometry.ts';
import type { Puzzle } from './types.ts';

type Print = Pick<Puzzle, 'faces'>;

// Rotations and reflections must transform triangular quarters as well as cells.
// Both sides are stored in the coordinates of the front of the sheet.
function key({ faces }: Print, turns: number, mirror: boolean): string {
  let result = '';
  for (let i = 0; i < faces.length; i++) {
    let x = i % N, y = Math.floor(i / N);
    if (mirror) x = N - 1 - x;
    for (let r = 0; r < turns; r++) [x, y] = [N - 1 - y, x];
    for (const face of faces[y * N + x]!) {
      for (let q = 0; q < 4; q++) result += face[QS[(turns + (mirror ? -q : q)) & 3]!];
    }
  }
  return result;
}

export function printKeys(p: Print) {
  const exact = key(p, 0, false);
  let rotation = exact;
  for (let i = 1; i < 4; i++) {
    const variant = key(p, i, false);
    if (variant < rotation) rotation = variant;
  }
  let reflection = rotation;
  for (let i = 0; i < 4; i++) {
    const variant = key(p, i, true);
    if (variant < reflection) reflection = variant;
  }
  return { exact, rotation, reflection };
}

export function worksheetKey(p: Print): string {
  return printKeys(p).reflection;
}

// Which original facets form the two solid faces? Swapping the colours,
// changing decoys or turning the finished square over cannot change this key.
export function solutionKey({ states }: Pick<Puzzle, 'states'>): string {
  const upper: number[] = [], lower: number[] = [];
  for (const { stack } of states.at(-1)!.values()) {
    const a = stack.at(-1)!, b = stack[0]!;
    upper.push(2*a.f + a.up);
    lower.push(2*b.f + (1-b.up));
  }
  const encode = (side: number[]) => String.fromCharCode(...side.sort((a, b) => a-b));
  return [encode(upper), encode(lower)].sort().join('');
}

/** Reserve both keys together so a rejected candidate cannot consume either. */
export class Worksheet {
  private readonly designs = new Set<string>();
  private readonly solutions = new Set<string>();

  accept(p: Puzzle): boolean {
    const design = worksheetKey(p);
    if (this.designs.has(design)) return false;
    const solution = solutionKey(p);
    if (this.solutions.has(solution)) return false;
    this.solutions.add(solution);
    this.designs.add(design);
    return true;
  }
}
