# Foldopia: generator algorithm

Foldopia constructs an 8×8 paper puzzle by folding a blank sheet, colouring
the exposed faces and mapping the colours back onto the flat sheet. It then
looks for shortcuts on the actual print. The goal is a solvable puzzle with
a clear answer and a difficulty that matches the selected profile.

See [candidate search](#6-candidate-search), [shortcut detection](#71-checking-the-printed-puzzle-for-shortcuts),
[scoring](#8-difficulty-score), the [independent shortcut audit](audit.md) and [how to compare versions](#11-evaluating-generator-changes).

### Code map

| file | contents | sections |
|------|----------|----------|
| `src/core/types.ts` | `Layer`, `Position`, `State`, `Move` (`FullMove` / `FlapMove` / `TuckMove`), `Puzzle` | §3.5, §4 |
| `src/core/geometry.ts` | `N`, `T`, `S`, quarters, `decode`, `NB`, `LINE`, `mirror`, `ap`, `compose` | §3 |
| `src/core/state.ts` | `initState`, `bbox`, `isSquare`, `candidates` | §3.5, §4.2 |
| `src/core/fold.ts` | `applyFold`, `onSide`, `movesAt` | §4 |
| `src/core/validity.ts` | `isValid` | §5 |
| `src/core/wasm/generator.cpp` | C++ generator, random number generator, validity, search and painting | §4–8 |
| `src/core/easy.ts`, `src/core/wasm/catalogue.h` | A and B without decoys | §6.4 |
| `src/core/print-key.ts` | Print symmetries and answer comparison | §6.4 |
| `src/core/wasm.ts` | WASM adapter, parameter checks and retries | §6 |
| `src/core/short-solution.ts` | Shortcut search | §7.1 |
| `src/core/verify.ts` | Independent solution replay | §5, §9 |
| `src/core/describe.ts` | Russian move instructions | §9 |
| `src/web/render.ts` | `sheetScene`, `stepScene` → `toSvg` | §9 |
| `src/web/print.ts`, `pdf.ts`, `labels.ts` | two-sided PDF and calibration sheet | [printing.md](printing.md) |
| `src/web/app.ts`, `worker.ts` | page logic, generation in a Web Worker | §6.5 |
| `test/` | checker fixtures, property tests, golden snapshots | §5, §10 |

---

## 1. The puzzle

- A sheet is a square grid of **8×8 cells**. Printing can be single-sided or double-sided.
- Each printed cell (or a triangular part of it) is **black**, **white**, or **neutral**
  (the sheet colour and optional pattern). Black and white are logical paint values
  rendered using the selected dark and light shades.
- The player may fold only along **grid lines** and along **cell diagonals**.
- Goal: fold the sheet into a **4×4 square** whose top face is entirely one colour and
  whose bottom face is entirely the other (black on one side, white on the other).

The model requires two solid outer faces. Single-sided puzzles must expose
only the printed front on both sides of the folded square. The stored back stays neutral. A second shortcut check treats the unprinted back
as white paper. This prevents a shorter answer with default white ink while
keeping the supplied solution usable with a custom light shade.

## 2. Core idea: generate forward, paint afterwards

1. **Construct.** The C++ generator tries folds on a blank sheet until it
   reaches 4×4 with the required techniques. It replays the candidate to
   check each folded state before returning it to the WASM adapter.
2. **Paint.** Assign opposite colours to the outer faces. Each visible
   triangle retains its original cell, quarter and paper side. Write the colour
   there on the flat sheet and add optional decoys to hidden faces.
3. **Check for shortcuts.** The recorded path already solves the sheet in
   the model. The adapter searches for a shorter answer on the finished print,
   including any decoys. See §7.1 for the search limits.
4. **Return a result.** Accept the original answer, replace it with a shorter
   one that fits the profile, or retry. If the search budget runs out, return
   `null`. Tests and benchmarks independently replay the returned moves with
   `verify()`. Physical folding still needs paper trials.

## 3. Geometry model

### 3.1 Facets: quarter-triangles

Each cell is cut by both diagonals into four triangles called **quarters**, named by the
side of the cell they touch: `n`, `e`, `s`, `w` (index `QI`: n=0, e=1, s=2, w=3).

```
 +-------+
 |\  n  /|
 | \   / |
 |w  X  e|
 | /   \ |
 |/  s  \|
 +-------+
```

A quarter is the smallest piece of paper the model knows. The sheet has
8·8·4 = **256 facets**. A facet id is

```
f = cellId * 4 + QI[q],   cellId = y * 8 + x   (x to the right, y downwards)
```

**Why quarters:** any fold line the puzzle allows (a grid line, or a 45° line through
lattice points) is a union of quarter edges. A reflection across such a line maps every
quarter of the plane onto another quarter of the plane. So the positions of folded paper
are always whole quarters, and no facet is ever cut by a fold.

### 3.2 Coordinates

All coordinates live on an integer lattice with `S = 12` units per cell. A quarter
position is identified by its **centroid**:

| quarter | centroid offset inside the cell |
|---------|---------------------------------|
| n       | (6, 2)                          |
| e       | (10, 6)                         |
| s       | (6, 10)                         |
| w       | (2, 6)                          |

`decode(X, Y)` turns a centroid back into `(cell x, cell y, quarter)`. Centroids never
lie on a fold line (checked arithmetically), so every facet is strictly on one side of
any line.

Edge midpoints are also integers on this lattice. For example, n's outer edge has its
midpoint at (6, 0), and the inner edge between n and e is at (9, 3). `S = 12` was
chosen so that these midpoints are integers.

### 3.3 Adjacency of the flat sheet: `NB`

`NB[f]` is a precomputed list of `[g, mx, my]`: the facet `g` that shares an edge with
`f` in the **flat** sheet, and the midpoint of that edge in sheet coordinates. Every
quarter has 2 inner neighbours (in the same cell) and up to 1 outer neighbour (in the
adjacent cell). The sheet border has no neighbour, so it is a free edge.

`NB` is the only description of how the paper is connected. Connectivity never changes,
because paper is not cut.

### 3.4 Fold lines

| type `t` | line        | shape | mirror matrix `[a,b,c,d,tx,ty]`, `k = c·S` |
|----------|-------------|-------|--------------------------------------------|
| `v`      | x = c       | │     | `[-1,0, 0,1, 2k,0]`                        |
| `h`      | y = c       | ─     | `[1,0, 0,-1, 0,2k]`                        |
| `d`      | x − y = c   | ╲     | `[0,1, 1,0, k,-k]`                         |
| `a`      | x + y = c   | ╱     | `[0,-1, -1,0, k,k]`                        |

`LINE[t](X, Y)` gives the signed quantity that is compared with `c·S`. A move has a
`side` of `+1` or `−1`, which names the half-plane that **moves**: `onSide(f, X, Y)`.

`candidates(m, t)` lists every integer `c` whose line strictly cuts the current shape,
so both sides are non-empty.

### 3.5 State

```
state m : Map< "X,Y" → { X, Y, stack } >
stack   : array of layers, bottom → top
layer   : { f, id, q, up, t }
          f  facet id
          id cell id (f >> 2)          q  original quarter name
          up 0 = front face looks up, 1 = back face looks up
          t  affine map [a,b,c,d,tx,ty]: sheet coordinates → current coordinates
```

- Positions are never renormalised, so coordinates can become negative after folds.
  `bbox(m)` gives the current extent in cells.
- `t` is composed with each mirror the layer undergoes (`compose(r, t)`). It is needed to
  find where a facet's *edges* are now (§5), not only its centroid.
- `up` flips on every reflection.
- Initial state (`initState`): 256 positions, each with one layer, `up = 0`, `t` = identity.

## 4. Moves

Every move reflects some layers across a line. The moving layers **flip** (`up` toggles)
and their **order reverses**, because a pile turned over lands upside down. A move
record looks like:

```
{ t, c, side, dir: 'over' | 'under', kind: 'full' | 'flap' | 'tuck',
  box,            // bbox before the move (for instructions)
  flap?: Set<f>,  // flap / tuck: which facets move
  partial?: bool, // the flap is not everything on the moving side
  depth?: int }   // tuck only
```

`applyFold(m, f)` implements all three kinds.

### 4.1 Full fold ("целый сгиб")

All layers on the moving side move. At each destination position:

- `over`: `stack = stationary ++ reverse(flipped moving)`
- `under`: `stack = reverse(flipped moving) ++ stationary`

Reflecting a flat-folded pile across a line, with everything on one side, is always
physically possible (a *simple fold*). It is not checked.

### 4.2 Flap fold ("сгиб части слоёв")

Only one **flap** moves:

1. `components(m, onMovingSide)` splits the paper on the moving side into connected
   pieces. Connectivity uses `NB` restricted to the moving side, so paper connected
   only through the stationary side forms separate pieces.
2. A piece qualifies if it is a **top segment** for `over` (or a bottom segment for
   `under`) at every position: no other layer lies above it (`is_segment`). This makes
   it possible to lift it off.
3. A move counts as a flap only if there were at least two pieces. Otherwise it is
   just a full fold.
4. The flap lands on top of the destination stacks (`over`) or underneath them (`under`).
5. The resulting state must pass `isValid` (§5). Otherwise the step is retried.

The flap's attachment to the rest of the paper runs only along the fold line, because
it is a connected component of one side. So the motion is a rotation about that line.

### 4.3 Tuck ("задвигание внутрь")

Instead of landing on top or underneath, the moving part is inserted **between** layers:

- `over`: at each destination with `n` layers, insert at index `max(0, n − depth)`,
  i.e. under the top `depth` layers.
- `under`: insert at index `min(n, depth)`, i.e. above the bottom `depth` layers.

The moving part is either a qualifying flap (as in §4.2) or everything on the moving
side.

`find_tuck(R, m, types)` searches **lazily**:

```
for (t, c, side, dir) in shuffle(all lines of the allowed types × sides × dirs):
    for flap in shuffle(qualifying flaps ∪ {whole moving side}):
        maxDepth = max stack height at the flap's landing positions
        for depth in shuffle(1 .. maxDepth−1):
            if isValid(applyFold(m, move)): return move
return null
```

Physical model of a tuck: the final state must be a valid flat fold (§5). The motion
itself is assumed possible because paper flexes enough to slide the flap into the
pocket from the hinge side. The motion is **not** simulated (see §10).

## 5. Flat-fold validity check

Both `valid` in C++ and `isValid` in TypeScript require every facet exactly
once at its transformed centroid. A grid isometry must preserve length and
its orientation must agree with the exposed paper side. Neighbouring facets must agree on the
midpoint and one endpoint of the shared edge, so the entire edge coincides.

This check is what makes flaps and tucks safe. It decides whether a given layer order
can exist without paper passing through paper. It uses the classical local conditions
from flat-folding theory (Justin; Demaine & O'Rourke), applied to every edge of the
folded arrangement.

**Collecting.** For every pair of flat-sheet neighbours `(f, g)`, compute the current
position of their shared edge: `ap(f.t, mx, my)`. That midpoint identifies an edge of
the folded arrangement, which borders two positions `P` and `Q`.

- If `f` and `g` lie at the **same** position, the paper is folded at this edge. This
  is a **crease** on that position's side: interval `[min(h_f,h_g), max(h_f,h_g)]` in
  that stack.
- Otherwise they lie at the two positions on either side of the edge, and the paper
  continues straight through. This is a **through pair** `(P, h_P, Q, h_Q)`.

**Conditions** (any violation means invalid):

1. **Taco-taco.** On one side of one edge, crease intervals must be nested or disjoint,
   never interleaved (`a < c < b < d`). Two creases bending the same way at the same
   line cannot cross.
2. **Taco-tortilla.** No through layer may lie strictly inside a crease interval on the
   same side. A layer running past the edge would cut the fold.
3. **Tortilla-tortilla.** Through pairs keep their relative order. Sorted by `h_P`, the
   `h_Q` values must also increase, because layers cannot swap places where they cross
   an edge.

Creases on opposite sides of the same edge do not constrain each other. Each position
is a total order, so stacking within a position is consistent by construction.

Cost: about 384 neighbour pairs plus a quadratic pass per edge over a few creases.
That is well under a millisecond per call.

Tests used during development, which are not yet in the repo:
- All 1000 states produced by full folds pass.
- Randomly shuffling one 4-layer stack is rejected in 291 of 300 cases (the rest are
  most likely the identity shuffle).
- An impossible tuck is rejected: tucking a folded half between its own two layers.

## 6. Candidate search

### 6.1 Parameters

| UI control                 | parameter | values                                               |
|----------------------------|-----------|------------------------------------------------------|
| Номер задания              | `seed`    | 1 … 999999, except A and B without decoys (§6.4)           |
| Сложность                  | `level`   | `easy` [2,3], `mid` [4,5], `hard` [6,8] by default (`foldRange`)    |
| Диагонали                  | `diag`    | exact number of diagonal folds, 0–3                  |
| Приёмы                     | `tech`    | 0 full only; 1 + flaps (≥1 required); 2 + tucks (≥1 tuck required) |
| Ложные клетки              | `decoy`   | probability 0–0.5                                    |

The interface and generator share profile parameters in `src/core/difficulty.ts`.
`foldRange` in `src/core/difficulty.ts` sets the allowed length of the
displayed solution. Each diagonal counts as one fold.

| Profile | Single-sided folds | Double-sided folds | Diagonals | Required technique |
|---|---:|---:|---:|---|
| A | 2–3 | 2–3 | 0 | Full folds only |
| B | 4–5 | 4–5 | 0 | Full folds only |
| C | 5 | 4–5 | 1 | Full folds only |
| D | 5 | 4–5 | 1 | Flap |
| E | 6–8 | 6–8 | 2 | Flap |
| F | 6–8 | 6–8 | 2 | Tuck |
| G | 7–8 | 7–8 | 3 | Flap |
| H | 7–8 | 7–8 | 3 | Tuck |

### 6.2 One attempt: `Search::attempt(R, lo, hi, diag, tech)`

```
m = initState()
repeat until hi steps accepted or 3 × hi moves proposed:
    wantDiag = diagonals still owed AND (no room left for them OR R() < 0.45)
    t = random of (wantDiag ? {d, a} : {v, h})
    roll = R()
    kind = tuck if tech ≥ 2 and no tuck yet and step > 0 and roll < 0.35
           flap if tech ≥ 1 and roll < 0.6
           full otherwise
    move = find_tuck(...) | propose(R, m, t, kind); fallback: a full move on t
    full fold: c uniform among candidates, side ±1 at 50/50, dir over at 0.62
    flap move that fails isValid → retry this step
    apply move
    prune: fewer than 64 positions, or bbox narrower than 4 in either direction → fail
    if shape is exactly the 4×4 square:
        succeed if count ≥ lo, diagonal count = diag, and technique quotas are met
        else fail
fail
```

The size cutoffs are search heuristics. A partial fold can separate layers
that previously occupied the same position.

### 6.3 Outer loop

```
for attempt in 1..18000:
    res = Search::attempt(R, lo, hi, diag, tech)
    if res passes the print and validity checks: stop
```

For a single-sided puzzle with a required flap or tuck, try a targeted
finish once all required moves are present and the minimum length is at
most two steps away. For single-sided D, wait until just one step remains.
This leaves step four open for a flap or another full fold. Shuffle the full grid folds that reduce each oversized
dimension to four cells. Accept only a filled square of the allowed length
with both faces from the printed front. Fall back to regular proposals on
failure. For minimum lengths of six or more, aim to complete the diagonals
two moves before that minimum, wait two folds before trying a tuck and
sample at most eight shuffled crease combinations per tuck proposal.

The adapter normally tries up to 32 deterministic seeds after shortcut
rejections. D, single-sided puzzles with tucks and A/B decoy blocks get 128.
If the kernel returns no candidate, only hard puzzles, profiles with
diagonals and decoy blocks retry. The fold range stays fixed. A and B without
decoys use the index below instead of the random search.

### 6.4 Randomness and determinism

The kernel uses [Philox2x32-10](https://github.com/DEShawResearch/random123/blob/main/include/Random123/philox.h)
with two compile-time checks against [Random123 test vectors](https://github.com/DEShawResearch/random123/blob/main/tests/kat_vectors).
The counter is a pair of 32-bit words. The first counts blocks from zero.
The second is `seed + retry × 1000000`, with public numbers 1–999999.
Each block yields two draws, high word first. The next draw consumes the
saved low word before another block is generated. The counter cannot wrap.

The key encodes the minimum and maximum fold counts, diagonal quota,
technique and print mode. Painting has a separate key and starts at block
zero for each candidate. Catalogue orientation and shuffling use dedicated
keys. Changing decoy density can still expose a shortcut and force a retry.
Within a build, identical inputs yield the same puzzle. Separate counters
prevent the old stream overlap but different choices can produce the same print.

#### Print allocation and worksheets

A and B without decoys share a finite index in `catalogue.h`. Enumerating
all two- and three-step full grid folds from 8×8 to 4×4, retaining front-only
prints and trying both colour assignments yields 248 exact prints, 62 up to
rotation and 33 up to rotation and reflection. Duplex printing permits 103
classes under rotation and reflection. The public codes are A-1 through A-33
and %A-1 through %A-103. Older numbers above these limits are retired.

The kernel saves two- and three-fold paths directly during enumeration.
There is no list of source seeds to recalculate after RNG changes.
A-31 retains the illustrated print and two half-folds.
`test/easy.test.ts` independently enumerates the folds and verifies both sets.

B without decoys has 983 single-sided designs (282 four-fold and 701
five-fold) and 22,064 duplex designs (2,628 and 19,436). On first use the
kernel enumerates paths of length two through five in increasing order.
It tracks only the cell and paper side exposed at each position. The first
occurrence of each print under all eight square symmetries is shortest.
Recording A first excludes its designs from B. For single-sided B,
also exclude a shorter path that exposes precisely the dark cells and a
subset of the light cells with the white back supplying the remainder.
When both colour assignments give distinct prints, use different orientations
so they have different exposed cells. Shuffle all four indexes deterministically.
Replay the selected path with the full layer model. Run
`FULL_CATALOGUE=1 make check` to verify every entry including duplex B.

C–H use the requested number directly, with or without decoys. Their full
range is 1–999999. No list of source seeds or previous requests is involved.
Distinct numbers can yield the same print. Enforce uniqueness within each
worksheet by filtering the actual generated puzzles as described below.

With decoys, A and B assign codes in blocks of 100 for each profile, print
mode and decoy setting. Require at least one actual decoy. Exclude exact
repeats across the block. Each half of 50 also excludes rotations,
reflections and reused answers. Direct links reconstruct preceding
allocations. The worker caches retry indices and keys for one block.

Every worksheet filters repeats independently across block boundaries. The
key contains every quarter of both faces, transforming cell positions and
quarter directions together. Take the smallest key over all rotations and
reflections. Numbers, instructions, ink choices and background do not affect it.
A second key compares the two sets of original quarter faces exposed in the
final square, ignoring their order, colour and decoys. This key uses fixed
sheet coordinates. Colour inversion combined with a rotation can still give
a related puzzle. Both keys are reserved together on acceptance. Separate
worksheets can overlap.

Worksheets are single-sided. Without decoys, A wraps at 33 and B at 983.
Start at 1 for a duplex number beyond the corresponding single-sided limit.
A without decoys allows up to 33 puzzles. Other worksheets allow up to 50.
Outside the catalogues the search stops at 999999. A resumed worksheet
rebuilds both sets from accepted puzzles. Acceptance and skipping both
advance the code. A worksheet becomes ready only at the requested size.
Exhausting the range or reaching four skips per requested puzzle in total
stops the search with an error.

### 6.5 Performance

Generation runs in a Web Worker (`src/web/worker.ts`). A newer request
terminates the running worker. Direct links near the end of an A/B decoy block
may rebuild up to 99 preceding allocations. Complex puzzles can take
seconds. See §11.4 for measurements on a fixed sample.

## 7. Painting the sheet

```
faces[cellId][side][quarter] ∈ {'B','W','N'}      side 0 = front, 1 = back
for each position p of the final 4×4:
    top = p.stack.last;  faces[top.id][top.up][top.q]     = topColor
    bot = p.stack.first; faces[bot.id][1 − bot.up][bot.q] = other colour
```

The search draws `topColor` randomly. The B index supplies it explicitly. Exactly 64 quarter faces get each colour, i.e. 16 cells' worth on
each side.

**Decoys ("ложные клетки").** For every face that is entirely neutral, with probability
`decoy`: paint it fully black or white. When diagonals are on, 35 % of these become
a triangular half instead. Decoys only go on faces that end up hidden inside the
square, so they cannot break the solution.

### 7.1 Checking the printed puzzle for shortcuts

The WASM adapter passes the painted candidate, including decoys, through
`refineSolution` in `src/core/short-solution.ts`. For A and B the search considers
all shorter solutions using full horizontal and vertical folds. A state consists
of the bounding box and the two visible colours at each quarter. Folding over
hides the two top faces where paper overlaps. Folding under hides the two
bottom faces. Those faces can never reappear during full folds. The search
prunes a branch as soon as either colour has fewer than 64 visible quarters.
It also needs at least one move per dimension still larger than four cells.
Folding the longer side produces the same stack turned over, so one choice of
moving side per crease suffices.

For C, try a full diagonal anywhere among the grid folds in a shorter
answer. Cache geometric transfers for each rectangle size and diagonal,
then apply them to the visible colours. For D also check paths of equal
length to catch a flap that can be bypassed entirely. The kernel prevents
diagonal profiles from having 16 fully printed cells of each colour, which
would be necessary for a grid-only answer.

For E–H, check one full diagonal anywhere in a path of up to four moves.
For answers of six or more moves, the final WASM check also covers
five moves with one diagonal, using a white back for single-sided paper.
After each recorded prefix try a different full diagonal followed by up to
three grid folds. Also search for a full grid finish after each diagonal,
flap or tuck. Repeat shortcut checks on single-sided prints with a white
back. For C and D include grid-only ties on white paper.

For answers with multiple diagonals or special techniques, test every proper
subsequence, keeping crease coordinates unchanged. Recheck layer access,
connected components and pocket depths after omissions. Separately try
replacing each flap or tuck with a full fold in either direction and each
partial tuck with a flap. Reject a candidate if one of these simplifications
works. The public profiles have at most eight moves.

A candidate has three possible outcomes.

- Keep it if the search finds no shorter path.
- Keep the print and replay a shorter path if it still fits the profile.
  Rebuild the intermediate states, final colours and star rating.
- Retry deterministically if the shortcut violates the minimum length or
  bypasses a required technique. This can change the print for an existing code.

### 7.2 Final E–H check

After refinement the adapter calls `has_shortcut` on the candidate still
in WASM output memory. The bound is the refined answer length minus one.
`src/core/wasm/shortcut.h` starts flat and tries full folds in increasing
path length with any number of diagonals. It tracks collisions between
exposed quarter faces, stopping a branch as soon as neither direction
can retain 64 stacks of each colour. It tries up to 200,000 creases on
the actual print and another 200,000 with a white back for single-sided
paper. If the last pass reaches its limit before completing depth five
and the answer is longer, run a separate five-fold search with exactly
one diagonal. It starts with grid folds on a rectangle, switches to grid
folds only after the diagonal, and skips paths whose remaining moves
cannot reduce both dimensions to four. A witness triggers the next
deterministic retry. The general search can still leave longer or
multi-diagonal shortcuts unresolved.

The [offline audit](audit.md) implements the geometry separately and
replays witnesses with the layer engine. Both searches use similar
branch ordering, so increasing the audit budget can expose extra cases.

## 8. Difficulty score

```
score = folds + 0.6·under + 0.4·(changes of line type between consecutive moves)
      + 1.2·diagonal + 1.0·flap + 1.8·tuck + 6·decoy
stars = clamp(round((score − 1.5) / 2), 1, 5)
```

The weights are hand-picked and not calibrated (§10).

## 9. Output and presentation

- **Front** is printed as is. **Back** is shown as seen after turning the sheet like a
  page: column `x` becomes `7 − x`, and quarters `e` and `w` swap (`MIRQ`). This
  matches duplex printing flipped on the long edge.
- The sheet number is printed on a fully neutral front cell, as on the real sheets.
- Drawings are built once as scenes of polygons and lines (`sheetScene`, `stepScene`
  in `src/web/render.ts`) and written out either as SVG for the page (`toSvg`) or as
  PDF for printing ([printing.md](printing.md)).
- Step diagrams (`stepScene`) show the top face of the stack before each move, with
  the moving part faded. The fold line is drawn as a valley line (`6 4` dashes) for
  `over` or a mountain line (`8 3 2 3`) for `under`.
- Instructions (`describe`) count rows and columns relative to the current bbox and
  use Russian plural forms (`plural`).
- JSON export: per cell, four letters in n, e, s, w order for each side, plus the move
  list (`kind`, `line`, `c`, `moves`, `dir`, `depth`, `layers`, `text`).
- The C++ generator replays the moves and checks each intermediate state before
  returning a puzzle. The independent TypeScript verifier also checks the painted
  outer faces in tests.

## 10. Limitations and known problems

### Correctness and physics
1. **Tuck motion is not simulated.** Only the state after the move is validated. A
   tuck that is valid as a final state may still be awkward or impossible to perform
   with real paper, for example a pocket closed on three sides.
2. **No proof that the local checks are sufficient** for our discretisation. They are
   the standard necessary conditions and caught every counter-example tried, but
   there is no exhaustive test.
3. **Paper thickness is ignored.** Stacks can get deep (16+ layers at one position).
   Real 8×8 paper with many layers will not fold flat, and tucks into thick stacks are
   hard. There is no limit on layer count.

### Puzzle quality
5. **Partial shortcut coverage.** The checks in §7.1 do not enumerate arbitrary
   combinations of multiple diagonals, flaps and tucks. Global minimality and
   uniqueness remain open for complex profiles.
6. **Related designs.** Beyond the finite catalogues, repeated prints and
   answers can occur across worksheets. Different answers can use related
   crease patterns.

7. **Uncalibrated difficulty.** The score weights are guesses that have not been
   compared with the 100 levels of the original game or with player data.
8. **Visual hints.** Painted regions often show the fold structure directly, for
   example a solid 4×4 block in one corner. Real level design hides this better.
9. **Instructions are approximate.** "Правая нижняя часть по диагонали" does not say
   exactly where the line is. Diagrams show only the top face, so `under` flaps and
   tucks are visible only from the text.

### Engineering
10. **Coverage.** `sampleCases()` in `test/helpers.ts` selects fixed inputs
    for replay and snapshot tests. The sample covers only part of the input space.
11. **Reproducibility.** The same build and settings must reproduce a puzzle.
    Search changes can affect existing codes. Save the actual print and answer
    together when a specific edition must stay available.
12. **Search is rejection sampling.** Time varies a lot (ms to seconds) and depends on
    luck.
13. **Restricted move families.** A flap is a single connected component, never a
    union. A tuck has one uniform depth across all positions. There is at most one tuck
    per puzzle. There are no reverse folds, squash folds or slits.
14. **Browser coverage.** The WebAssembly worker path has a headless Chrome smoke
    check outside CI. A worker or WASM startup failure is reported in the interface.

## 11. Evaluating generator changes

Prefer the version with a demonstrated benefit to players. A changed digest
flags a case for investigation. It cannot say which solution is better.

### 11.1 Compare the same inputs

Record both revisions, the seed range, profiles, print modes, decoy settings
and runtime. Include the reported failure and neighbouring seeds. For a broad
comparison, sample A–H with both print modes and decoy rates of 0% and 50%.
Keep the cases fixed across runs and report results separately per profile.
Count failed requests as well as successful outputs.

| Question | Method | Report |
|---|---|---|
| Does the answer work? | Replay with `verify()`, compare intermediate states, check final colours, fold range and technique counts. | Invalid answers and failed requests with their input codes. |
| Is the answer needlessly long? | For A/B independently enumerate shorter full horizontal and vertical paths using the fold engine. For C–H record which alternatives were explored. | Shortcuts found, folds saved and searches left incomplete. |
| Is the set varied? | Compare printed faces for a fixed worksheet. Ignore puzzle numbers and answer metadata. | Exact duplicates and, if checked, rotated or mirrored duplicates separately. |
| Can players follow the answer? | Print the sheet and answer together. Try each step, especially tucks, and inspect both faces. | Paper, cell size, time, hints and the first blocked or unclear step. |
| Is performance acceptable? | Run `node scripts/bench-generation.mjs 3` on each revision under the same conditions. | Median milliseconds by case and for the six-puzzle batch. |

The benchmark measures a fixed sample and checks replay and repeatability.
The wider comparison, independent enumeration and paper trial are separate
review methods. A successful test run alone cannot establish those results.

### 11.2 Decide what to keep

- Reject an invalid solution. Preserve the failing case as a regression test.
- For the same valid print, prefer a shorter answer within the profile.
  For example, A-31 can be folded in half twice. Keep the print and show
  two steps. A B puzzle that folds in three steps needs a different print.
- When a change reshuffles many codes, measure the defect it addresses over
  the sample. Explain any cost in speed, variety or failed requests.
- Distinguish a proven minimum within a stated move set from the shortest
  answer found so far. Several valid answers can exist.

### 11.3 Review golden snapshots

1. Run `make check` before updating the baseline. Identify which cases changed.
   The digest covers printed faces, moves, top colour, decoy count and stars.
   Intermediate states are checked separately in `test/generate.test.ts`.
2. Compare the old and new results. Explain the cause, add a test for the
   desired behaviour and check any affected diagrams or PDFs.
3. Once the changes are intentional and justified, run
   `npm run test:update-golden`. Inspect `git diff -- test/golden.json` and
   rerun `make check`. Use `SITE_DOMAIN=foldopia.projlet.com make check` to
   include the hosted pages.
4. Record limitations and any impact on saved puzzle codes. Updating snapshots
   does not itself require a version bump. Release actions still require
   review, manual testing and explicit approval.

### 11.4 Shortcut and variety review against 6b9880b

Eight of 27 baseline cases changed. Replay with the
original decoy settings confirmed the following alternatives. The counts
compare two answers on the old sheet.

| Old samples | Folds | Reason |
|---|---|---|
| Easy 27, 127, 227 with two diagonals | 4 → 3 | One alternative diagonal sufficed. |
| Duplex mid 27 with two diagonals | 5 → 4 | Two straight folds before a different diagonal. |
| Duplex mid 117 with a flap | 5 → 5 | Full folds bypassed the flap. |
| Single-sided mid 101 with one diagonal and a flap | 5 → 4 | White paper allowed a straight solution. |
| Single-sided mid 101 with three diagonals and a tuck | 6 → 5 | An alternative diagonal bypassed the tuck. |
| Duplex hard 101 with two diagonals and a tuck | 6 → 5 | An alternative diagonal bypassed the tuck. |

On a single-sided sample without decoys, H-28 and H-35 had identical
prints. E-13 and E-16 were related by symmetry. A worksheet accepts only
the first occurrence and continues to the next number. All these codes
remain independently accessible.

The first replacement for single-sided mid 101 with three diagonals also
allowed a full under-fold instead of the tuck at step three. The new
substitution check rejects it. All replacements pass replay and profile
checks. Existing codes can change and out-of-range A/B catalogue links now
show an error. On Node 24.22.3 the three-round benchmark median for six
puzzles fell from 2733 to 826 ms. The duplex hard case rose from 165 to
263 ms. These timings describe this sample only.

### 11.5 Stream and variety review against 18e6a86

The old random streams overlapped for H-14-50 and H-21-50, and for
H-28 and H-35. The new pairs differ in both folds and paint. A targeted
finish on the last fold alone also raises the number of distinct clean
single-sided D designs from 42 to 68 in the first 100 codes.
See [measurements and limitations](variety.md) for two further ranges.
The three-round benchmark on Node 24.22.3 measured 1249 ms for the
six-puzzle batch, up from 826 ms in §11.4. The duplex hard case took
164 ms, down from 263 ms. The two runs had different background loads.

All 27 snapshot digests changed. Comparing the same inputs with the old
kernel showed changes in fold count for 9 cases, rating for 5 and decoy
count for 26. The new answers replayed successfully. Each PDF had the
expected page count including the solution. A-31 retains the original
tutorial. B-45 now takes five folds and B-7 covers the four-fold test.
Existing links may produce different puzzles, including reordered A/B
catalogues. Keep a PDF when the exact print and solution matter.

## 12. References

- *Manifold* / «Квадригами», Jérôme Morin-Drouin: the original puzzle.
- S. Nanovski, M. Dhume, R. Bidarra, *Difficulty-Based Generation of Paperfolding
  Puzzles*, FDG 2026, doi:10.1145/3815598.3815696. Code:
  <https://github.com/stelitop/OrigamiPuzzleGenerator> (a different target: fold a slitted
  sheet into 2×2 so that one pattern shows; uses MiniZinc).
- E. Demaine, J. O'Rourke, *Geometric Folding Algorithms*, Cambridge UP, 2007:
  flat-foldability and the local layer-ordering conditions.
- M. Bern, B. Hayes, *The Complexity of Flat Origami*, SODA 1996: deciding
  flat-foldability in general is NP-hard, while checking a *given* layer order, as we
  do, is easy.
