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

## Next generator work, in order

The [independent audit](audit.md) found 14 shorter answers in 240 codes on
`4833b84`. After adding the E–H checks, 153 searches completed without a
shortcut and 87 hit their limits. That run preceded the final WASM
optimization. The 87 cases still need investigation.

| Order | Work | Decision the result should support |
|---|---|---|
| 1 | Repeat the audit on the current build (§2.2). | Which prints changed, which shortcuts remain and which searches need more work? |
| 2 | Profile generation and reduce repeated work (§2.7). | Can we cut waiting time without losing a rejection or changing a valid answer? |
| 3 | Explore unresolved cases and equal-length bypasses (§2.1, §2.8). | Which additional checks belong in the browser? |
| 4 | Measure related designs and worksheet completion (§2.3). | Which profiles need changes to the distribution of folds? |
| 5 | Run paper trials and calibrate difficulty (§2.4–2.6). | Which mathematically valid moves confuse players or fail on paper? |

Keep C–H available on demand for numbers 1–999999. No precomputed list
of selected codes is needed. Reset duplicate history for each worksheet.
Different codes on separate sheets may coincide. Any proposal to change
that guarantee or narrow the range needs a separate decision.

## Phase 0 — Prototype complete

The original prototype introduced full and diagonal folds, flaps, tucks,
flat-fold checks and step-by-step answers (`2425a6f` → `dbd5c2a`).
Keep one small example of each move in the replay tests. Check that the
last diagram agrees with the exposed faces calculated by the verifier.

## Phase 1: Foundation

**Goal** — make every generator change reproducible and explain its effect on players.

| # | Status and deliverable | Implementation idea | How to check |
|---|---|---|---|
| 1.1 | Done · Repository layout | Keep the sole generator in `src/core/wasm/`. Share its TypeScript adapter between the worker and command-line tools. Keep the offline solver outside the site bundle. | Generate the same codes in Node and the browser and compare print and answer digests. |
| 1.2 | Partial · Strict TypeScript, ES modules and esbuild | Add ESLint with TypeScript support and Prettier in check mode. Start with changed files and isolate any bulk formatting. | Run checks on a clean checkout and confirm a deliberate unused import fails lint. |
| 1.3 | Partial · Automated tests | Extend `node:test` with geometry properties. Mirror each quarter twice, compare composed transforms with consecutive applications and test negative coordinates. | Cover all four crease directions and both paper faces. Run `make check`. |
| 1.4 | Planned · Stable editions | Extract a versioned archive codec from the existing JSON export. Rebuild states by replaying the stored moves. See the format below. | Round-trip a duplex puzzle and a partial tuck. Reject a changed mask or checksum. |
| 1.5 | Done · Golden snapshots | Keep fixed inputs in `sampleCases()` and digests in `test/golden.json`. Store a separate fixed print for each confirmed shortcut. | For each changed digest compare the old and new solution, rating and PDF before refreshing the baseline. |
| 1.6 | Planned · Batch CLI | Add `cli/` with profile, first code, count, decoys, print mode and output path. Reuse `parseCode`, `codeLimit`, `createGenerator` and the archive codec. | Compare CLI results with direct links. Reject out-of-range batches and report missing codes with a nonzero exit. |
| 1.7 | Done · Bounded proposals | Retain the `3 × hi` proposal cap in `Search::attempt`. Count rejected flaps separately from accepted moves and adapter retries in diagnostic builds. | Force repeated rejection and assert the walk stops at its cap without relaxing the profile. |
| 1.8 | Partial · Continuous integration | GitHub Actions already checks and deploys `develop`. Add verification for pull requests and other pushes, then lint after §1.2. Run `FULL_CATALOGUE=1 make check` periodically. | A failing test blocks deployment. A feature branch runs verification without publishing a site. |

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
Use the current JSON export as a starting point. Saving only a seed would
leave a printed answer key dependent on a later build.

1. Record the format version, generator version, immutable edition ID,
   profile, number, print mode and decoy rate. Keep a stable edition URL
   distinct from a link to current generator settings.
2. Encode both 8×8 faces in row-major order. Each cell has four paint
   values in north, east, south, west order. Pin the coordinate system
   and facet numbering from [the geometry model](algorithm.md#3-geometry-model).
3. Store the top colour and ordered moves with crease type, coordinate,
   side and direction. Include sorted facet IDs for selections, the
   partial flag and insertion depth where applicable. Derive boxes and
   intermediate states during replay. Preserve the published rating.
4. Calculate SHA-256 over a canonical encoding of the sheet and answer.
   On import, validate the schema and checksum, replay all moves and
   check both final faces. Report unknown versions explicitly. Test an
   older archive after changing the generator.
5. Review and test manually before release. Version changes, commits and
   pushes each require explicit approval.

For example, the archive could represent a partial tuck with this JSON
fragment. The selected facet IDs are illustrative. Store move data
independently of the translated description produced by the web export.

```json
{
  "kind": "tuck", "line": "h", "c": 2, "moves": 1, "dir": "over",
  "depth": 1, "partial": true, "layers": [96, 97, 98, 99]
}
```

---

## Phase 2: Puzzle quality

**Goal** — players can trust the profile and follow the solution on paper.

### 2.1 Extend the independent search

A and B have exhaustive grid-fold checks. C and D check one full diagonal
at any position. D also tests equal-length full-fold solutions. E–H have
a bounded multi-diagonal check and a separate five-move check for one
diagonal. See [the search model](algorithm.md#72-final-eh-check).

- Start offline with paths containing one flap and otherwise full folds.
  Enumerate connected components on the moving half-plane and reject
  selections blocked by another layer. Next try one tuck at each legal
  pocket depth. Keep the full stacks until the last partial move.
- Search by increasing length. Record the move family, last completed
  depth and trials consumed. A budget cutoff must return `limit`.
- Check tiny cases against direct enumeration. Replay every witness with
  `verify` and preserve its original print before changing the generator.

### 2.2 Recheck the 240 codes and investigate limits

- Repeat the [audit commands](audit.md#measurements-on-generator-4833b84)
  on the current build. Save JSON Lines with build ID, code, print digest,
  answer length, paper mode, budget and outcome. Merge repeats by code
  and digest so increasing the budget does not inflate sample size.
- Recheck the 14 original failures, including E-5 on white paper and H-1
  with two diagonals. Compare the same codes across builds and rerun the
  fixed prints separately. A replacement must pass replay and its profile.
- Group unresolved cases by depth, print mode and decoy rate. Increase
  the offline budget from 200,000 to one million, then three million
  trials for remaining cases. Try diagonal-first ordering as a second
  route to witnesses. Keep the browser budget unchanged during the study.
- Publish counts of `found`, `exhausted`, `limit` and `missing` per profile.
  Account for every request. Keep a failing fixture for each new bypass.

### 2.3 Variety within worksheets

- Keep the exhaustive clean catalogues at 33 single-sided and 103 duplex
  designs for A, and 983 and 22,064 for B. Test every entry with
  `FULL_CATALOGUE=1 make check`. Use the live worksheet filter for C–H.
- Extend [the variety measurements](variety.md) across multiple starting
  points, including D-1, D-501, D-900001 and the upper range boundary.
  Measure skips, completion time, first crease, flap position and the
  largest family of related designs with 0% and 50% decoys.
- Use `Worksheet.accept` for actual admission. Reserve design and answer
  keys together only after both pass. Track colour-inverted and transformed
  answer families separately as a diagnostic. Check that a rejected
  candidate consumes neither key and that a fresh worksheet starts empty.
- Compare complete sheets before changing fold selection. Require zero
  repeated prints under rotation or reflection and zero repeated answers
  within each sheet. Report underfilled sheets and generation failures.

### 2.4 Physical thickness

- Record the maximum stack height, moving layers along each crease and
  available pocket depth from replay states. Select examples across the
  observed range for the paper trial in §2.6.
- Compare predicted difficulty with physically blocked steps by paper
  weight. Test any proposed threshold on a second set of printouts and
  measure its effect on generation failures before applying it.

### 2.5 Difficulty calibration

- Keep current stars as a baseline. Collect solve time, hints, abandoned
  attempts and first failed step by profile using original Foldopia prints.
  Separate unclear diagrams from folds that players find difficult.
- Fit a simple rating from fold count, direction changes, diagonals,
  partial moves and decoys. Keep related designs in the same data split.
  Compare predicted ordering with completion rates and median solve times
  on unseen families before changing the public weights.

### 2.6 Paper trials

- Start with about 20 sheets per tier, mixing easy controls, dense stacks,
  white-back cases and previously reported shortcuts. Archive the exact
  print and answer, paper type and printer settings.
- Let players try first without hints, then follow the diagrams. Record
  the first ambiguous or blocked step and any shorter solution. Reproduce
  reported shortcuts in the verifier and retest revised diagrams with a
  different player. Report results separately for each paper type.

### 2.7 Generation speed

- Instrument candidate search, replay, shortcut checks on both paper
  models and retries separately. Record the rejected candidates as well
  as successful ones. Alternate builds on the same machine after warm-up.
- Extend `scripts/bench-generation.mjs` with E-5, F-3, G-3, G-3-50, H-1,
  %F-101-20 and complete worksheets. Report median and 95th percentile
  over repeated runs, plus the number of failed requests.
- Measure the conditional five-fold pass first. Then try caching geometric
  transfers shared by several candidates. For full-fold searches, test
  pruning repeated states keyed by occupied coordinates, both exposed
  colours, remaining depth and search mode. Cache only completed failures.
- Compare print and answer digests, replay and the §2.2 outcomes before
  adopting an optimization. If traversal order changes which candidates
  fit the budget, review it as a generator change under §11 of the algorithm.

### 2.8 Equal-length bypasses

- Search to the displayed length with the required technique disabled.
  Start with full folds for E and G. For F and H also allow flaps while
  excluding tucks once §2.1 supports them. Count ties separately from
  strictly shorter answers. Test both print modes and white backs.
- Replay each tie, compare the difficulty and measure how many replacement
  attempts a stricter rule would cost. Decide which techniques must be
  unavoidable before adding rejection rules to the live generator.

**Exit criterion** — solutions replay correctly, independent checks find no
known shortcut that breaks a profile, and paper trials support the intended
difficulty order. Report the move families searched and any unresolved cases.

---

## Phase 3: Content pipeline

**Goal** — produce reliable worksheets and matching answer keys. Curated books are a later extension.

| # | Deliverable | Implementation idea | How to check |
|---|---|---|---|
| 3.1 | Candidate batches | Build on §1.6. Filter by profile and technique, run replay and record elapsed time and rejection reasons. Save a resumable manifest for curated editions only. | Interrupt and resume a batch. Verify accepted IDs remain unique and timeouts are visible. |
| 3.2 | Curation tool | Display both faces, answer diagrams, audit status and related designs. Track `pending → accepted` or `pending → rejected` with a reason. Reopen for review after edits. | Only verified, accepted records enter `puzzles/`. A rejected item stays out after reload. |
| 3.3 | Book assembly | Choose accepted IDs along a difficulty curve, check repeated designs and answers, and freeze the mapping from page numbers to archive IDs. | Rebuild from the manifest and compare order and answer references. Report shortages before export. |
| 3.4 | PDF export | Single puzzles and worksheets already use [the print pipeline](printing.md). Reuse its registration, bleed and numbering for book pages. Generate answers from the same manifest. | Test A4 and Letter, both flip edges, page counts, margins and matching answer numbers. |
| 3.5 | Print proof | Print calibration marks, then a short duplex proof with corner marks, a colour sample and an answer page. Measure offsets after trimming. | Record printer, paper, flip edge and corrections. Check both faces line up and the code remains legible. |

**Exit criterion** — one command builds a book and its matching answer
key from accepted archives. A physical proof confirms registration.

---

## Phase 4 — Player experience

| # | Deliverable | Implementation idea | How to check |
|---|---|---|---|
| 4.1 | Clearer fold diagrams | Derive crease endpoints from the current box and line equation. Show mountain and valley styles, grid offsets and a reverse view for under-folds. | Check both diagonal directions, negative offsets and hidden layers in both languages and printed diagrams. |
| 4.2 | Animated step preview | Rotate selected layers around the crease in 3D between replay states. Start with full folds. Provide pause, reverse and reduced-motion controls. | Compare both endpoints with static diagrams and check moving layers stay attached to the crease. |
| 4.3 | Interactive folding | Track current state, selected crease, moving layers and history. Validate before committing a move. Offer a hint from a verified continuation or return to the last known state. | Undo restores layer order. Reject illegal selections and accept an alternative valid finish. |
| 4.4 | Starter PDF | Freeze the illustrated A-31 print and two-step answer using §1.4. Generate English and Russian PDFs and link them beside the guide. | Confirm each download matches the example and still replays after generator changes. |
| 4.5 | Done · Bilingual feedback | Keep puzzle link and reply address optional. Exercise idle, sending, success and retry states with a mock endpoint. | Simulate offline submission and double clicks. Keep the draft after failure and send once on retry. |
| 4.6 | Share a puzzle | Add a link action beside JSON copy. Encode the displayed puzzle with `puzzleCode` and the locale path. Use edition URLs for archived prints. Provide a selectable URL on clipboard failure. | Reopen single-sided, duplex and decoy links in a clean browser. Disable sharing while a new code is unresolved. |
| 4.7 | Open Graph preview | Render an original sheet and its folded square from the same archived example. Compare square and landscape crops. | Check image URLs on both locales and ensure the crease pattern survives thumbnail cropping. |
| 4.8 | Download and sharing metrics | Send a Yandex Metrica goal on PDF download initiation and after successful link copy. Keep tracking optional and exclude form content. | Stub the analytics hook. Check one event per action, none on failed copies, and normal operation without analytics. Compare visits by source. |
| 4.9 | Community trial | Prepare a bilingual post linking to the starter PDF and ask which step was unclear. Review before sharing externally. | Group replies by step and language. Retest the most frequently misunderstood instruction. |

The next player-facing milestone combines the starter PDF, its home-page
button and download tracking. Sharing and community outreach can follow.

---

## Phase 5 — Optional extensions

Keep experiments isolated from the default profiles. Use original artwork,
puzzles and instructions throughout.

| # | Experiment | Implementation idea | How to check |
|---|---|---|---|
| 5.1 | Reverse folds | Define the pocket, crease pair and layer inversion as an explicit move. Start with a hand-folded example. | Compare the layer order after each substep with a physical model. |
| 5.2 | Squash folds | Model opening a pocket and flattening it along two creases. Extend the geometry only where existing facets cannot represent the split. | Replay a symmetric example and reject a pocket with a blocked opening. |
| 5.3 | Variable tuck depth | Store insertion depth per target position and enforce continuity along adjacent edges. | Reproduce constant-depth tucks and reject intersecting layers. |
| 5.4 | Multiple flaps | Enumerate small unions of connected components on the moving side. Check layer access across the entire selection. | Verify single-component behaviour is unchanged and inaccessible unions fail. |
| 5.5 | Slits and non-square sheets | Describe present facets and cut edges in a sheet template. Derive adjacency, print contours and legal creases from it. | Test missing cells and cut seams. Prevent the verifier from joining separated edges. |
| 5.6 | Other grid sizes | Parameterize sheet and target sizes, mask capacity and coordinate bounds in a separate build. | Reproduce the 8×8 to 4×4 controls before testing a smaller grid. |
| 5.7 | Picture reveal | Map an original image on each final face back through facet transforms. Preserve orientation and extend the verifier to compare image tiles. | Use an asymmetric picture to expose swapped sides and mirrored tiles. |
| 5.8 | Tear-out booklet | Add binding margins, trim guides and sequential difficulty to the §3.3 manifest. | Print, detach and fold a sample. Confirm the answer number survives trimming. |

---

## Product and technical decisions

- The generator runs in a browser worker. C++ compiled to WebAssembly generates
  candidates and checks bounded full-fold alternatives. TypeScript handles
  the interface, additional shortcut checks, independent auditing and replay.
- Russian and English pages are published via GitHub Pages at
  <https://foldopia.projlet.com>.
- Foldopia is independent and uses the PolyForm Noncommercial 1.0.0 license.
  Use original puzzles, illustrations and instructions. Trademark and patent
  checks remain open.
