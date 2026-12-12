# Foldopia

Foldopia is an independent level generator for printable paper-folding puzzles,
inspired by Manifold. Fold an 8×8 printed sheet along grid lines and cell
diagonals into a 4×4 square with one solid dark side and one solid light side.
Every puzzle is solvable by construction and comes with a step-by-step solution.
Download puzzles and solutions as printable PDFs.

[Open Foldopia](https://foldopia.projlet.com/)

## What makes a good puzzle

A player should be able to follow the diagrams on paper, reach two solid faces
and get the challenge they selected. We prefer a verified improvement even when
the same puzzle code produces a different sheet in a later release.

- **A and B** use full folds along grid lines. The generator finds the shortest
  solution within that move set. A takes 2–3 folds and B takes 4–5.
- **C through H** include diagonals and may require flaps or tucks. The generator
  checks for shorter answers, unnecessary steps and simpler folds. A shorter solution using different special moves
  may still exist. The star rating is an estimate.
- **Saving a puzzle.** A code reproduces a puzzle within the same generator
  version and settings. For a permanent copy, save the PDF with its solution.
  For worksheets, save the separate answers PDF too.

Without decoys, A has 33 single-sided and 103 duplex designs. B has 983 and
22,064 respectively. These catalogues exclude rotated and reflected prints.
C–H generate on demand from numbers 1–999999. Different numbers can yield
the same puzzle. Each worksheet skips repeated designs and answers across
all profiles. See [how worksheets wrap](docs/printing.md).

See the [quality goals](docs/roadmap.md) and [comparison procedure](docs/algorithm.md#11-evaluating-generator-changes).

## Getting started

Building and testing require Node.js 22.18 or newer, Clang++ and the LLVM
WebAssembly linker. On Debian or Ubuntu, install the `clang` and `lld` packages.
Set `CLANGXX` or `WASM_LD` to use a compiler or linker outside your PATH.

```sh
npm install
make build           # → dist/index.html, one self-contained page
```

Open `dist/index.html` in a browser to generate sheets. Leave «Двустороннее задание»
unchecked to print on one side of white paper. The folded square still has a
solid dark side and a solid light side. The shades and neutral-cell pattern can be
adjusted before printing. The «Печать» block downloads a PDF (cell
size 12–22 mm) with an optional answer page. In duplex mode it also offers a
calibration sheet for measuring the printer's offset. See [docs/printing.md](docs/printing.md).
The standalone page embeds the WASM generator and runs it in a Web Worker.

If you have Make installed, use `make build`, `make test`, or `make check` to run
the corresponding npm scripts. Run `FULL_CATALOGUE=1 make check` to replay
the full A and B catalogues. Run `make dev` and open <http://127.0.0.1:8080/>
for local development. The server rebuilds the page as sources change. Refresh
the browser to see the updated page. To use another port, run `make dev PORT=8081`.

The footer shows the version from `package.json` and the short commit hash on
GitHub Pages builds. Version changes, commits and pushes require review,
manual testing and explicit approval.

To include an analytics snippet in the hosted page, set the optional `ANALYTICS_HTML`
environment variable at build time. GitHub Pages builds read it from the repository
variable of the same name. Without it, no analytics snippet is added; the artifact
fragment never includes it. The snippet is published as part of the page, so do not
put secrets in it and only accept code from trusted sources.

GitHub Pages uses the public Formspree form ID `maeozdrd` for feedback. To use a
different form, set the GitHub repository variable `FEEDBACK_FORM_ID` to the ID
from its endpoint (`https://formspree.io/f/<id>`). Configure the recipient address
and allowed domain in Formspree. To preview the layout with a placeholder ID, run
`SITE_DOMAIN=foldopia.projlet.com FEEDBACK_FORM_ID=example make dev`.

GitHub Pages sets `SITE_DOMAIN=foldopia.projlet.com` at build time. This produces
the generator at `/` and `/ru/`, illustrated rules at `/rules/` and `/ru/rules/`,
and discovery files at `/robots.txt` and `/sitemap.xml`. The tutorial uses the
same WASM generator and solution diagrams as the app. Each public page links
to its translation. The previous English URL `/en/` redirects to `/`.
To preview that build, run
`SITE_DOMAIN=foldopia.projlet.com make dev`.

| command | what it does |
|---------|--------------|
| `make dev` | rebuild `dist/` on every change in `src/` |
| `make test` | run the tests (Node runs the TypeScript directly) |
| `npm run typecheck` | type-check everything with `tsc` |
| `make check` | typecheck + test + build |
| `npm run test:update-golden` | refresh snapshots after reviewing output changes (§11 of the algorithm guide) |

The app, tests and benchmark use one C++ generator compiled to WebAssembly.
TypeScript checks for shortcuts and independently replays solutions in tests.
Run `node scripts/bench-generation.mjs [rounds]` to measure median generation
times in Node (three rounds by default). Each puzzle is verified and subsequent
rounds must reproduce the same output. Set
`FOLDOPIA_BENCH_HTML=/tmp/foldopia-bench.html` to build a standalone browser
benchmark instead.

## Adding a language

Foldopia supports Russian and English. On the hosted site, the URL sets the language.
In standalone builds, the selector in the header overrides the browser preference
and remembers the choice locally. English is the standalone fallback.

1. Add the language code in `src/core/language.ts` and the option in
   `src/web/body.html`. Use the language's own name for the option. Register the
   route and search metadata in `scripts/build.mjs` and include the new page in
   the hosted build and language navigation.
2. Use `src/web/static-en.ts` as a template for the page dictionary. Register it
   in `pageTranslations` in `src/web/i18n.ts` and add the language to
   `messages` there for dynamic text and PDF labels.
3. Translate the fold instructions in `src/core/describe.ts`.
4. Run `make check` and check the interface and PDF layouts in both the new
   language and Russian.

## Layout

```
src/core/   the generator: geometry, folding, validity check, search. No DOM
src/web/    the page: markup, styles, SVG rendering, UI, Web Worker, PDF export
scripts/    build script (esbuild; inlines everything into one HTML file)
test/       checker fixtures, property tests, golden snapshots
docs/       algorithm description, printing, roadmap
```

- [How the generator works](docs/algorithm.md)
- [Printing: duplex registration and calibration](docs/printing.md)
- [Roadmap](docs/roadmap.md)

## License

Foldopia is distributed under the [PolyForm Noncommercial License 1.0.0](LICENSE)
starting with version 0.2.1. For commercial use outside that license, contact
[lekks](https://github.com/lekks) for separate permission. See [NOTICE](NOTICE).

Published versions through 0.2.0 remain available under Apache License 2.0.

Foldopia is an independent project. It is not affiliated with or endorsed by the
publishers of Manifold, «Квадригами» or Foldology; those names belong to their
respective owners.
