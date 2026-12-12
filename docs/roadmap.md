# Roadmap

Foldopia is a bilingual web tool for creating original puzzles to print and
solve on paper. The primary goal is a correct, enjoyable challenge at the
selected difficulty. When the evidence favours a better puzzle, keep it even
if the old code now produces a different sheet.

## How we choose between versions

1. **Correctness comes first.** Replay each solution, check the paper stays
   connected and confirm the two outer faces. Test difficult folds on paper.
   A faster implementation cannot compensate for an invalid solution.
2. **Match the requested challenge.** Prefer fewer moves for the same print.
   If a shortcut bypasses a required technique or drops below the selected
   range, generate another candidate.
3. **Improve variety and clarity.** Look for repeated prints, unnecessary
   moves and diagrams that a player cannot follow without guessing.
4. **Keep the tool responsive.** Compare generation times and failure rates
   for the same settings, including difficult profiles and worksheets.

Use [the comparison procedure](algorithm.md#11-evaluating-generator-changes)
to document gains, regressions and what remains unverified. Phase numbers
below identify work areas. Solver and paper tests can proceed alongside tooling.

---

## Phase 0: Prototype ✅ done

Single-page generator with full folds, diagonal folds, flap folds, tucks, a flat-fold
validity check and step-by-step solutions. Commits `2425a6f` → `dbd5c2a`.

---

## Phase 1: Foundation

**Goal** — make every generator change reproducible and explain its effect on players.

| # | Deliverable | Notes |
|---|-------------|-------|
| 1.1 | ✅ **Repository layout**: `src/core/` (pure generator, no DOM), `src/web/` (page), `scripts/` (build), `test/`, `docs/`; `cli/` comes with 1.6 | One C++/WebAssembly generator with independent TypeScript solution replay |
| 1.2 | ◐ **Language and tooling**: TypeScript in strict mode, ES modules, esbuild, `package.json` scripts. Formatter and linter still to add | Types pay off for `Move`, `State` and the puzzle format, which are easy to misuse |
| 1.3 | ◐ **Tests** (`node:test`): checker fixtures, property tests over a sample of settings (`verify`, colour counts, determinism) are in. Unit tests for geometry helpers still to add | Turned the ad-hoc node scripts from development into permanent tests |
| 1.4 | **Archive format for curated puzzles**, see below | Needed for stable editions and permanent links |
| 1.5 | ✅ **Golden snapshots**: Fixed inputs from `sampleCases()` → puzzle digests (`test/golden.json`), compared on every test run | Investigate changed digests and update the baseline for intentional improvements |
| 1.6 | **CLI**: `foldopia generate --seed 1..500 --level hard --out puzzles/` | Batch generation without a browser |
| 1.7 | ✅ **Bound search attempts** in `Search::attempt` | At most `3 × hi` proposals per walk, including rejected flaps |
| 1.8 | **CI**: tests + lint on every push | GitHub Actions, deployed to GitHub Pages |

**Exit criterion** — the web app, tests and future CLI share one generator.
Repeated runs of a build agree. The tests catch invalid folds, wrong profiles
and broken answer keys. Changes to reference outputs have a recorded explanation.

### 1.4 Reproducibility and permanent copies

A puzzle code identifies inputs to the current generator. A change to search,
painting or shortcut detection may change a sheet or its answer. Keep results
deterministic within a build. Record affected profiles in release notes when
a change can affect saved codes.

Today players can archive PDFs with their answer keys. For a future curated
edition, store the accepted sheet and solution together with their metadata.
The proposed JSON format below is a design sketch. Saving only a seed would
leave a printed answer key dependent on a later build.

1. Store the generator version, format version and original settings.
2. Keep the release decision separate from snapshot updates. Review changes,
   test manually and obtain explicit approval before a version bump, commit or push.
3. Store the full puzzle, for example

   ```json
   {
     "formatVersion": 1,
     "generatorVersion": "1.0.0",
     "id": "base-057",
     "params": { "seed": 57, "level": "hard", "diag": 1, "tech": 2, "decoy": 0.15 },
     "sheet": {
       "front": [["NNNN","BBBB","NNBB", "…8 cells"], "…8 rows"],
       "back":  ["…"]
     },
     "solution": [
       { "kind": "full", "line": "v", "c": 3, "side": -1, "dir": "over" },
       { "kind": "tuck", "line": "h", "c": 2, "side": 1, "dir": "over", "depth": 1, "layers": [12, 13, 14] }
     ],
     "metrics": { "folds": 6, "diagonal": 1, "flap": 0, "tuck": 1, "stars": 4 },
     "checksum": "sha256 of sheet + solution"
   }
   ```

4. The format pins the facet numbering (`f = cellId·4 + quarter`) and the coordinate
   convention, because `layers` in a solution refers to facet ids.
5. Any build of the code must be able to **verify** an old stored puzzle by replaying
   its solution. Generating it again is not required.

---

## Phase 2: Puzzle quality

**Goal** — players can trust the profile and follow the solution on paper.

| # | Current coverage | Next step |
|---|------------------|-----------|
| 2.1 | A and B have an exhaustive search over full grid-line folds. C and D check one full diagonal at any position. D rejects equally short full-fold answers. E–H check alternative finishes, omissions and simpler moves. | Extend search to additional prefixes, multiple diagonals, flaps and tucks. Distinguish a proven minimum from a search that ran out of time. |
| 2.2 | A shorter answer replaces the original when it fits. A shortcut that violates the profile triggers a retry. | Measure how many accepted puzzles still allow a simpler solution in independent checks. |
| 2.3 | Without decoys A has 33 single-sided and 103 duplex designs. B has 983 and 22,064. C–H generate on demand from numbers 1–999999. Worksheets exclude rotated and reflected prints and repeated answers. | Measure variety across multiple worksheets and related designs under colour inversion. |
| 2.4 | The model treats paper as having zero thickness. | Measure stack and flap thickness on real printouts before setting limits. |
| 2.5 | Star weights are estimates based on the displayed answer and decoy setting. | Calibrate using original Foldopia puzzles, solve times, hints and failures by profile. |
| 2.6 | Automated checks cover folded states. | As an initial trial, print about 20 sheets per tier. Record paper type, blocked moves, unclear steps and whether each player finished. |

**Exit criterion** — solutions replay correctly, independent checks find no
known shortcut that breaks a profile, and paper trials support the intended
difficulty order. Report the move families searched and any unresolved cases.

---

## Phase 3: Content pipeline

**Goal** — produce reliable worksheets and matching answer keys. Curated books are a later extension.

| # | Deliverable |
|---|-------------|
| 3.1 | Batch generation with filters (tier, techniques, maximum time) into a candidate pool |
| 3.2 | Curation tool: review candidates and accept or reject them, writing accepted JSON into `puzzles/` |
| 3.3 | Book assembly: pick N puzzles along a difficulty curve, assign final numbers |
| 3.4 | PDF export: duplex registration, bleed, sheet number placement, answer key pages. Single puzzles and single-sided worksheets with separate answer keys are available ([printing.md](printing.md)). Curated books remain |
| 3.5 | Print proof: one physical test print checking duplex alignment and colours |

**Exit criterion:** one command builds the PDF from `puzzles/`, and the printed proof
lines up front to back.

---

## Phase 4: Player experience

| # | Deliverable |
|---|-------------|
| 4.1 | Clearer instructions: crease-pattern (mountain/valley) view, diagrams of both faces, exact diagonal positions |
| 4.2 | Animated fold preview per step |
| 4.3 | Interactive "fold it yourself" mode on the same engine, with hints from the solver |

### First puzzle, feedback and sharing

| # | Deliverable |
|---|-------------|
| 4.4 | Both languages have illustrated rules linked to a live example. Add a permanent sample PDF with its own answer key. |
| 4.5 | ✅ Short feedback form in both languages for bug reports, printing or folding problems, and suggestions. Visitors can include a puzzle link and a reply email. The form shows whether the message was sent. |
| 4.6 | Add **Share this puzzle** to copy a link that opens the puzzle currently on the board. Follow the versioning in 1.4 for links to published puzzles. |
| 4.7 | Open Graph previews use an original puzzle sheet. Consider showing the folded square beside it. |
| 4.8 | Add Yandex Metrica goals for PDF download starts and successful share-link copies. Compare the share of visits with either action by traffic source. |
| 4.9 | Share the starter puzzle with paper-folding and puzzle communities. Link to Foldopia for more puzzles and ask whether the instructions were easy to follow. |

With the feedback form in place, the next release in this section includes the
sample PDF, its home-page button, and download tracking.

---

## Phase 5: Extensions

Reverse folds and squash folds, tucks with depth varying by position, multi-component
flaps, sheets with slits or non-square outlines, other grid sizes.

Ideas from *Foldology*, which uses nearly the same mechanic. We borrow ideas, never its
puzzles or artwork:
- **Picture reveal**: instead of solid black/white, the folded square shows a picture
  (one per side). The painting step (§7 of algorithm.md) maps any 4×4 image onto
  the visible quarters, so this is mostly a new painting mode plus an image source.
- **Tear-out booklet format** for printable sets, with difficulty growing page by page.

---

## Product and technical decisions

- The generator runs in a browser worker. C++ compiled to WebAssembly generates
  candidates. TypeScript handles the interface, shortcut search and verification.
- Russian and English pages are published via GitHub Pages at
  <https://foldopia.projlet.com>.
- Foldopia is independent and uses the PolyForm Noncommercial 1.0.0 license.
  Use original puzzles, illustrations and instructions. Trademark and patent
  checks remain open.
