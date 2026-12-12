# Puzzle variety

## Results after changing the random streams and D search

Single-sided D now targets only the final fold. Each row covers 100
consecutive codes without decoys. The baseline is `18e6a86`.

| Codes | Previous designs | Current designs | Current answers | Accepted | Codes needed for 50 |
|---|---:|---:|---:|---:|---:|
| 1–100 | 42 | 68 | 94 | 68 | 58 |
| 501–600 | 42 | 77 | 90 | 76 | 60 |
| 900001–900100 | 44 | 65 | 88 | 64 | 70 |

Changing the RNG alone gave 41, 54 and 49 designs with the old finish.
Reserving the fourth step for a flap in 75% of attempts gave 57, 64 and
67. Leaving that step open produced the best total across the three ranges.
The rejection rules and worksheet filter stayed in place.

A local Node run alternated the two kernels after warming them on D-101.
The first worksheet of 50 took 17.7 s for 125 codes before and 15.2 s for
58 codes after. Average cost per code increased from 142 to 262 ms. Other
work ran concurrently, so timing estimates depend on machine load.
Chromium independently reached 50 at D-58.

Among the first 100 single-sided H codes, exact prints increased from
97 to 99 without decoys and from 96 to 100 at 50%. Both pairs below now
have distinct prints and folds. Worksheet filtering remains necessary.

### Current sample across all profiles

All 3,933 requests returned puzzles that passed replay and profile checks.
Each cell gives the number of designs after rotations and reflections,
followed by distinct answers. The main sample uses codes 1–100, clipped
to 33 for single-sided A without decoys. The two additional D ranges
account for 800 requests. See the baseline tables below for comparison.

| Profile | Single 0% | Single 50% | Duplex 0% | Duplex 50% |
|---|---:|---:|---:|---:|
| A | 33 / 33 | 100 / 78 | 100 / 100 | 100 / 88 |
| B | 100 / 100 | 100 / 97 | 100 / 100 | 100 / 100 |
| C | 99 / 100 | 100 / 100 | 99 / 100 | 100 / 100 |
| D | 68 / 94 | 100 / 94 | 96 / 100 | 100 / 100 |
| E | 93 / 97 | 100 / 97 | 100 / 100 | 100 / 100 |
| F | 98 / 100 | 100 / 99 | 100 / 100 | 100 / 100 |
| G | 100 / 99 | 100 / 99 | 100 / 100 | 100 / 100 |
| H | 98 / 99 | 100 / 99 | 100 / 100 | 100 / 100 |

## Baseline at 18e6a86

Single-sided D is the first target for improving variety. In the first
100 clean puzzles the generator produced 97 different move sequences but
only 42 distinct prints after accounting for rotations and reflections.
The worksheet accepted 41. It reached 50 at D-125 in a browser check.

## Where the repetitions occur

| D numbers | Single-sided designs | Duplex designs | Single-sided answers | Single-sided families | Flap only at step 3 |
|---|---:|---:|---:|---:|---:|
| 1–100 | 42 | 96 | 75 | 36 | 67 |
| 501–600 | 42 | 97 | 77 | 36 | 66 |
| 900001–900100 | 44 | 94 | 71 | 38 | 63 |

These are separate samples with no decoys. The final column counts
single-sided puzzles. D-9, 24, 46, 71, 82, 85, 88 and 90 all have
the same design under symmetry. Comparing exact prints alone would
count 81 designs in the first sample. Rotations reduce this to 57,
and reflections to 42.

With 50% decoys, all three single-sided samples have 100 distinct
prints each. The corresponding answer counts are still 75, 77 and 71.
The same is true of the family counts. More ink can disguise a pattern
without adding a new folding challenge.

### Search diagnostics

A temporary trace of D-1 through D-100 recorded every candidate returned
by the kernel before `refineSolution`. The first candidates alone represented
76 designs and 34 passed refinement. Across all retries the kernel
returned 312 candidates representing 177 designs.

| First outcome in the adapter | Candidates |
|---|---:|
| Accepted | 100 |
| Shorter printed solution violates the profile | 73 |
| Shorter solution with a white back | 51 |
| Grid-only solution with a white back in at most five folds | 11 |
| Full folds with one diagonal bypass the flap | 76 |
| Omission or simpler substitution | 1 |

The order of checks matters. A candidate may have more than one problem.
These counts exclude failed proposals inside the kernel. Of the 100
accepted paths, 54 start with a full diagonal, then a straight fold, a
flap and two full straight folds. In total 83 end in two full straight
folds. The generator can deliberately aim at this ending after completing
the required techniques in `Search::attempt`.

### Controlled comparison

I disabled only the call to `Search::finish` for single-sided D in a
temporary copy of the kernel. All shortcut filters stayed active. I
compared seeds 1–100 with zero decoys, using the same trace in both runs.

| Measurement | 18e6a86 | Without targeted finish |
|---|---:|---:|
| Candidates reaching refinement | 312 | 434 |
| Accepted codes | 100 | 100 |
| Distinct accepted designs | 42 | 74 |
| Last two moves both full grid folds | 83 | 33 |
| Only flap at step 3 | 67 | 28 |
| Only flap at step 4 | 12 | 51 |

The targeted finish contributes to the concentration. Removing it also
changes which random draws are consumed. These counts describe the whole
search policy, not the fate of a single candidate.

I timed uninstrumented calls separately, warming both variants on seed
101 and alternating which ran first on seeds 1–12. The median for a
single puzzle rose from 136 ms to about 833 ms. All 24 timed answers
passed independent replay. Other measurements ran on the same machine,
so these timings are indicative. The broader comparison checked all
production answers, with independent replay of only the timed subset
for the experimental variant.

## Exact repeats from overlapping random streams

Two single-sided H pairs reproduced the same folds and paint within each
pair, even with 14 actual decoys in H-14-50 and H-21-50. I logged the
successful zero-based retry in the adapter and the kernel RNG state just
before the top colour draw in an isolated build.

| Code | Retry | Kernel seed | Draws before painting | RNG state |
|---|---:|---:|---:|---:|
| H-14-50 | 6 | 6000014 | 5,202 | 1840280930 |
| H-21-50 | 21 | 21000021 | 57,165 | 1840280930 |
| H-28 | 3 | 3000028 | 5,990 | 4018044760 |
| H-35 | 18 | 18000035 | 57,953 | 4018044760 |

The kernel seeds are different. In each pair the difference is
15,000,007. The generator multiplies that by 7919 to initialise the state
and adds 0x6d2b79f5 per draw. In 32-bit modular arithmetic the following
identity holds.

```text
(15000007 × 7919 + 51963 × 0x6d2b79f5) mod 2³² = 0
```

Consequently the second stream reaches the first starting state after
51,963 draws. Both measured pairs hit exactly this offset. The outputs
were compared independently of the puzzle number. This mechanism explains
the observed pairs. It does not explain all similar designs.

[Section 6.4 of the algorithm](algorithm.md#64-randomness-and-determinism)
describes the replacement streams.

## How to reproduce the measurements

Run from the repository root with the usual WASM toolchain. The original
run used Node 24.22.3 on x64. The arguments select profiles, the number
of requested codes and the first code. Each line is a separate JSON record.
These commands measure the current checkout. To reproduce the baseline,
copy the script into a checkout of `18e6a86` and run the same commands.

```sh
node scripts/variety.mjs ABCDEFGH 100 1
node scripts/variety.mjs D 100 501
node scripts/variety.mjs D 100 900001
```

The script generates each code independently of worksheet acceptance and
replays every returned answer with `verify`. It also checks the fold range,
diagonal count and required technique. The additional traces above required
temporary instrumentation. Running the script does not change generator
settings or save a catalogue.

- **N** counts requested codes, clipped to the available range.
- **Exact**, **Rotations** and **Designs** count distinct painted sheets
  with progressively more symmetry allowed, ending with all eight square
  symmetries. All quarters of both faces are included.
- **Answers** counts distinct pairs of exposed facet sets in original
  coordinates, ignoring colour order. **Families** additionally ignores
  rotations and reflections of those sets. This broader diagnostic groups
  related puzzles that may legitimately appear together on a worksheet.
- **Paths** counts complete move sequences including selection masks,
  crease coordinates, direction and tuck depth.
- **Opening** gives a most frequent first move. G means a grid fold and D
  a diagonal. The number gives moving area in cell units. ↑ means over
  and ↓ under. **Technique** gives a most frequent sequence of full
  folds (`-`), flaps (`F`) and tucks (`T`). Both include the frequency.
  Ties use the first observed value.
- **Accepted** counts the whole sample using a fresh worksheet filter.
  **Filled at** gives the first code reaching 50 accepted puzzles, or 33
  for clean A. A dash means the sample ended first. The filter continues
  after reaching the target to measure repeats throughout the sample.
  The website prints only single-sided worksheets.

## Baseline results by profile

All 3,133 main requests and 800 additional D requests returned puzzles
that passed replay and profile checks. These fixed ranges measure local
behaviour. They do not estimate the number of possible puzzles.

### Single-sided

| Profile | Decoys | N | Exact | Rotations | Designs | Answers | Families | Paths | Opening | Technique | Accepted | Filled at |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---:|---:|
| A | 0% | 33 | 33 | 33 | 33 | 33 | 20 | 33 | G32↓ ×19 | `---` ×32 | 33 | 33 |
| A | 50% | 100 | 100 | 100 | 100 | 76 | 20 | 96 | G32↓ ×55 | `---` ×92 | 76 | 50 |
| B | 0% | 100 | 100 | 100 | 100 | 100 | 94 | 100 | G8↓ ×44 | `-----` ×58 | 100 | 50 |
| B | 50% | 100 | 100 | 100 | 100 | 98 | 73 | 100 | G56↓ ×24 | `----` ×85 | 98 | 50 |
| C | 0% | 100 | 100 | 98 | 97 | 100 | 97 | 100 | G40↓ ×17 | `-----` ×100 | 97 | 50 |
| C | 50% | 100 | 100 | 100 | 100 | 100 | 97 | 100 | G40↓ ×17 | `-----` ×100 | 100 | 50 |
| D | 0% | 100 | 81 | 57 | 42 | 75 | 36 | 97 | D18↓ ×11 | `--F--` ×67 | 41 | — |
| D | 50% | 100 | 100 | 100 | 100 | 75 | 36 | 97 | D18↓ ×11 | `--F--` ×67 | 75 | 56 |
| E | 0% | 100 | 99 | 98 | 94 | 99 | 93 | 100 | G48↓ ×10 | `---F--` ×33 | 94 | 53 |
| E | 50% | 100 | 100 | 100 | 100 | 99 | 94 | 100 | G48↓ ×10 | `---F--` ×32 | 99 | 50 |
| F | 0% | 100 | 99 | 99 | 99 | 98 | 94 | 100 | G40↓ ×18 | `---T--` ×44 | 98 | 50 |
| F | 50% | 100 | 100 | 100 | 100 | 98 | 94 | 100 | G40↓ ×20 | `---T--` ×44 | 98 | 50 |
| G | 0% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | G8↓ ×13 | `----F--` ×40 | 100 | 50 |
| G | 50% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | G24↓ ×11 | `----F--` ×41 | 100 | 50 |
| H | 0% | 100 | 97 | 96 | 96 | 97 | 96 | 97 | G40↓ ×17 | `----T--` ×36 | 96 | 51 |
| H | 50% | 100 | 96 | 96 | 96 | 96 | 95 | 96 | G40↓ ×15 | `----T--` ×36 | 96 | 52 |

### Double-sided

| Profile | Decoys | N | Exact | Rotations | Designs | Answers | Families | Paths | Opening | Technique |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| A | 0% | 100 | 100 | 100 | 100 | 100 | 64 | 100 | G32↑ ×17 | `---` ×98 |
| A | 50% | 100 | 100 | 100 | 100 | 89 | 51 | 99 | G32↑ ×23 | `---` ×87 |
| B | 0% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | G8↑ ×33 | `-----` ×88 |
| B | 50% | 100 | 100 | 100 | 100 | 100 | 99 | 100 | G56↑ ×11 | `----` ×59 |
| C | 0% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | D56↑ ×7 | `----` ×52 |
| C | 50% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | D56↑ ×7 | `----` ×52 |
| D | 0% | 100 | 100 | 98 | 96 | 99 | 92 | 100 | G24↑ ×7 | `---F-` ×24 |
| D | 50% | 100 | 100 | 100 | 100 | 99 | 92 | 100 | G24↑ ×7 | `---F-` ×24 |
| E | 0% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | D63.5↑ ×9 | `----F-` ×19 |
| E | 50% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | D63.5↑ ×9 | `----F-` ×19 |
| F | 0% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | G16↑ ×8 | `-T----` ×15 |
| F | 50% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | G8↓ ×9 | `-T----` ×16 |
| G | 0% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | D56↑ ×6 | `---F---` ×16 |
| G | 50% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | D56↑ ×6 | `---F---` ×15 |
| H | 0% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | D59.5↑ ×7 | `--T----` ×17 |
| H | 50% | 100 | 100 | 100 | 100 | 100 | 100 | 100 | D56↑ ×6 | `--T----` ×19 |
