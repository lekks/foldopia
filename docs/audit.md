# Independent shortcut audit

Run the offline audit from the repository root with the usual WASM build
tools. It has no effect on puzzles served by the site.

```sh
node scripts/audit.mjs H-1
node scripts/audit.mjs E-5,G-3,%H-1 1 200000
node scripts/audit.mjs ABCDEFGH 10 > audit.jsonl
```

The first argument selects a string of profile letters starting at 1 or a
comma-separated list of starting codes. The next two arguments are the
number of consecutive codes per start and the maximum crease trials per
search. Defaults are all eight profiles, one code each and 200,000 trials.
The script rejects ranges outside the selected catalogue. Redirect stdout
to save one JSON record per code. Summaries go to stderr.

## Reading the results

- `found` includes the shorter sequence, starting boxes and final top
  colour in `printed.answer` or `white.answer`. The replay verifier checked
  both the original and the alternative using the full layer model.
- `exhausted` rules out a strictly shorter **full-fold** solution through
  the stated depth. Partial folds, tucks and equal-length bypasses are
  outside this audit.
- `limit` means the next crease would exceed the budget. Only depths up to
  `through` were completed. Increase the last argument to search further.
- `missing` means the generator failed to return a puzzle. Missing puzzles
  and replay failures cause a nonzero exit. Findings are normal output.

Each single-sided puzzle first uses the actual printed faces. If that
search finds nothing within its budget, a second search gets the same
budget with a white reverse. Blank front quarters remain neutral. A
printed solution remains valid on white paper, so exhaustion of the
second search covers both cases. A white-back finding only proves the
back is necessary when the printed search exhausted the same depth.

## Search model

`scripts/solve.ts` starts with 256 quarter centroids and the two colours at
each position. It implements reflections and collisions independently of
the generator. No original moves, intermediate states or production
shortcut routines guide the search. Full folds keep buried layers hidden,
so the two exposed colours suffice. Where two stacks meet, an over-fold
preserves the two bottom colours and an under-fold preserves the two top
colours. A stack can contribute to at most one final position per colour.

The search increases the depth from two to one less than the supplied
answer length. It tries grid lines and both diagonal directions in any
order. Moving the opposite half produces a reflected, turned-over result
with equivalent continuations. Each crease trial covers both over and
under. The budget counts trials across all depths of one search.

A solution needs 64 positions with both colours. Each fold can at most
halve the number of positions. Before the last fold the span parallel to
its crease must already equal that of the final square. These bounds
eliminate impossible branches. The final check requires all 64 positions
inside a 4×4 box and two opposite solid faces. The first result is shortest
within this move family for the tested paper model.

## Measurements on generator 4833b84

The sample contains codes 1–10 without decoys and 1–5 at 50% decoys in
each print mode. The last two commands repeat the duplex B sample and E-5-50
with a higher budget. These results replace the earlier records.

```sh
node scripts/audit.mjs ABCDEFGH 10
node scripts/audit.mjs %A-1,%B-1,%C-1,%D-1,%E-1,%F-1,%G-1,%H-1 10
node scripts/audit.mjs A-1-50,B-1-50,C-1-50,D-1-50,E-1-50,F-1-50,G-1-50,H-1-50 5
node scripts/audit.mjs %A-1-50,%B-1-50,%C-1-50,%D-1-50,%E-1-50,%F-1-50,%G-1-50,%H-1-50 5
node scripts/audit.mjs %B-1-50 5 3000000
node scripts/audit.mjs E-5-50 1 3000000
```

| Profile | Shorter | Exhausted | Limit | Codes with confirmed shortcuts |
|---|---:|---:|---:|---|
| A–D | 0 | 120 | 0 | |
| E | 3 | 8 | 19 | E-5, E-5-50, E-6 |
| F | 6 | 10 | 14 | F-3, F-4, F-4-50, F-6, F-10, %F-3 |
| G | 2 | 5 | 23 | G-3, G-3-50 |
| H | 3 | 3 | 24 | H-1, H-10, %H-1 |
| Total | 14 | 146 | 80 | |

No requests failed. Both E-5 variants used the white back. The other
12 findings use printed faces alone. G-3 takes five full folds instead
of seven moves with a flap. H-1 takes six full folds with two diagonals
instead of seven moves with a tuck. Fixed H-1 and E-5 prints in
`test/audit.test.ts` preserve those examples across generator changes.
These counts apply to the selected codes. Unresolved searches and related
decoy variants preclude estimating a general failure rate from this sample.

## Repeat after adding the E–H screen

Before the final WASM optimization, the same commands returned 240 verified answers and zero confirmed
shortcuts. All 120 A–D searches completed. For E, F, G and H respectively
9, 14, 5 and 5 completed. The remaining 87 searches reached their limits.
A deeper check on an intermediate G-3-50 replacement exposed a five-step
white-back solution after 251,766 trials. The separate one-diagonal
check now rejects that candidate. A repeat on the new replacement at
one million trials found no witness and reached the limit.

Generation takes longer. Three alternating local runs against 4833b84
gave these median milliseconds per request, including rejected candidates.
Other work ran concurrently. These specific codes include known failures
and give no estimate of typical latency.

| Code | Before | After |
|---|---:|---:|
| E-5 | 92 | 686 |
| F-3 | 61 | 376 |
| G-3 | 176 | 1913 |
| H-1 | 2068 | 3361 |
| %F-101-20 | 156 | 318 |
