import { ap, N, NB, QOFF, QS, S } from './geometry.ts';
import type { Affine, State } from './types.ts';

interface EdgeData {
  /** Creases per position index: [lower height, upper height]. */
  cre: Map<number, [number, number][]>;
  /** Layers crossing the edge: [position a, height in a, position b, height in b], a < b. */
  thr: [number, number, number, number][];
}

/**
 * Is this a real flat fold? On every edge of the folded pattern: creases on one side must nest, no layer that
 * carries on across the edge may sit inside a crease, and layers that cross the edge keep their order.
 * See docs/algorithm.md §5.
 */
export function isValid(m: State): boolean {
  const where = new Int32Array(N * N * 4 * 2);
  const transforms: Affine[] = [];
  let count = 0;
  let ki = 0;
  for (const [key, p] of m) {
    if (key !== `${p.X},${p.Y}` || !p.stack.length) return false;
    for (const [h, e] of p.stack.entries()) {
      if (!Number.isInteger(e.f) || e.f < 0 || e.f >= NB.length || transforms[e.f]) return false;
      if (e.id !== Math.floor(e.f / 4) || e.q !== QS[e.f % 4]) return false;
      // Each reflection reverses orientation and flips the exposed face.
      const [a, b, c, d, tx, ty] = e.t;
      if (Math.abs(a) + Math.abs(b) !== 1 || Math.abs(c) + Math.abs(d) !== 1 ||
          a*d - b*c !== 1 - 2*e.up || (e.up !== 0 && e.up !== 1) ||
          tx % S !== 0 || ty % S !== 0) return false;
      const [dx, dy] = QOFF[e.q];
      const [x, y] = ap(e.t, e.id % N * S + dx, Math.floor(e.id / N) * S + dy);
      if (x !== p.X || y !== p.Y) return false;
      transforms[e.f] = e.t;
      where[e.f * 2] = ki;
      where[e.f * 2 + 1] = h;
      count++;
    }
    ki++;
  }
  if (count !== NB.length) return false;
  const edges = new Map<string, EdgeData>();
  ki = 0;
  for (const p of m.values()) {
    for (let h = 0; h < p.stack.length; h++) {
      const e = p.stack[h]!;
      for (const [g, mx, my] of NB[e.f]!) {
        if (g < e.f) continue;
        const gk = where[g * 2]!, gh = where[g * 2 + 1]!;
        const [X, Y] = ap(e.t, mx, my);
        const neighbor = transforms[g]!;
        const [gx, gy] = ap(neighbor, mx, my);
        if (gx !== X || gy !== Y) return false;
        // A shared midpoint and one endpoint determine the whole edge.
        const offset = mx % S && my % S ? S / 2 : 0;
        const ex = Math.floor(mx / S) * S + offset, ey = Math.floor(my / S) * S + offset;
        const [ax, ay] = ap(e.t, ex, ey), [bx, by] = ap(neighbor, ex, ey);
        if (ax !== bx || ay !== by) return false;
        const mk = X + ',' + Y;
        let E = edges.get(mk);
        if (!E) { E = { cre: new Map(), thr: [] }; edges.set(mk, E); }
        if (gk === ki) {
          let list = E.cre.get(ki);
          if (!list) E.cre.set(ki, list = []);
          list.push(h < gh ? [h, gh] : [gh, h]);
        } else E.thr.push(ki < gk ? [ki, h, gk, gh] : [gk, gh, ki, h]);
      }
    }
    ki++;
  }
  for (const E of edges.values()) {
    const thr = E.thr;
    if (thr.length > 1) {
      thr.sort((a, b) => a[1] - b[1]);
      for (let i = 1; i < thr.length; i++) if (thr[i]![3] < thr[i - 1]![3]) return false;
    }
    for (const [k, cr] of E.cre) {
      for (let i = 0; i < cr.length; i++) {
        const [a, b] = cr[i]!;
        for (let j = i + 1; j < cr.length; j++) {
          const [c, d] = cr[j]!;
          if ((a < c && c < b && b < d) || (c < a && a < d && d < b)) return false;
        }
        for (const t of thr) {
          const h = t[0] === k ? t[1] : t[3];
          if (a < h && h < b) return false;
        }
      }
    }
  }
  return true;
}
