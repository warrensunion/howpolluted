# HowPolluted

Pick any point on Earth on a spinning globe, see what the ground there is
(real land cover), choose a pollution type - land litter, water, air, light,
sound - and watch a layered, animated scene end on a result card: the
number, a grade, and where the data came from. A portfolio piece: the craft
target is https://2019.makemepulse.com/ (its feel, never its brand; see
`design-reference/makemepulse/TEARDOWN.md`), the honesty rules below are
non-negotiable.

Design: `docs/superpowers/specs/2026-10-10-howpolluted-design.md`.
Plan: `docs/PLAN.md`.

## Run

```bash
npm install
npm run dev      # http://localhost:5173 (honours $PORT); /api runs as Vite middleware
npm test         # node --test scripts/test-*.mjs (65 tests)
npm run build    # dist/; deploy = Vercel (vercel.json: static dist + api/*.js functions)
```

`?intro=0` skips the loader. `?motion=reduce` / `?gl=0` force reduced motion
/ no WebGL. Dev builds only: `?pm=<µg/m³>` forces the Air scene's haze and
`?ratio=<x>` previews the Light scene (its card says "DEV PREVIEW, not data").

Env (`.env`, see `.env.example`): `GEMINI_API_KEY` (server only, never
`VITE_`; without it "Explain this" is not shown), `EXPLAIN_MODEL` (default
`gemini-3.5-flash-lite`).

## Honesty rules

- Every number is tagged **Measured** (terrain), **Modelled** (air, light) or
  **Estimate** (litter, water, sound). Litter and noise have no global
  per-point dataset: they are open formulas (`src/core/estimate.js`, every
  weight named with its reason) and the card lists each input, its value and
  its share of the result.
- A source that fails is named on the card with no number. An estimate with
  fewer than two inputs read is a 503, not a baseline number.
- The litter scene's pile covers exactly the estimate's share of the visible
  ground (`litter-sim.js`, tested); the water spill is drawn to the same
  estimate and the card says no dataset measures spills.
- Grades are exactly: Good, Pretty good, Moderate, Mildly poor, Poor
  (`src/core/grades.js`; air WHO 2021 24-h, light Falchi 2016 Table 1, sound
  WHO 2018, litter our own steps, said so on the card).

## Data sources

| What | Source | Licence | How |
|---|---|---|---|
| Terrain | ESA WorldCover 2021 v200, 10 m | CC BY 4.0 | `server/lib/worldcover.js`: hand-written COG reader (`server/lib/tiff.js`) range-reads a 21x21 px window from the public S3 tiles; no tile = open ocean |
| Air | Open-Meteo Air Quality (CAMS model) | CC BY 4.0 | browser, `src/core/air.js`; PM2.5 mean of the last 24 h |
| Light | Falchi et al. 2016 World Atlas (GFZ) | CC BY-NC 4.0 | bundled grid `data/atlas.*` - **not built yet**: Warren requests the file from https://doi.org/10.5880/GFZ.1.4.2016.001, then `node scripts/build-grids.mjs atlas <tif>`; until then `/api/light` is 503 not-available |
| Population | GHS-POP R2023A 2020, 30 arcsec (JRC) | CC BY 4.0 | bundled grid `data/pop.*` (0.1°, 1.8 MB), `scripts/build-grids.mjs pop <tif>` (~14 min); see `data/SOURCES.md` |
| Roads, rail, coast, airports | OpenStreetMap via Overpass | ODbL | `server/lib/overpass.js`, three mirrors in turn |
| Globe map | Natural Earth 50m | public domain | `scripts/build-globe.mjs` (needs `data-src/ne/*.geojson`) |
| Explanation | Gemini (server only) | - | `server/handlers/explain.js`; coordinates rounded to 2 dp |

`data-src/` (git-ignored) holds the big downloads the grids and globe are
built from.

## Art

Generated with Warren's ChatGPT Plus (via the codex CLI image tool, signed
in with his ChatGPT account; Claude in Chrome never connected during the
build). Every prompt, verbatim with the TEARDOWN's art direction, is in
`art-src/PROMPTS.md`; the prompt list is `art-src/prompts.json`.

```bash
node art-src/tools/generate.mjs [id ...]   # missing (or named) assets -> art-src/gen/*.png
node art-src/tools/cutout.mjs --check      # -> public/art/ + manifest.json; art-src/check/cutouts.png
```

Layers and sprites are generated on flat magenta and keyed out (alpha soft
edge, magenta un-mixed from edge pixels, 1 px erode). The cutout **measures**
what the scenes use: each plate's horizon (where the ground's own colour
starts) and each sprite's opaque fraction and ground anchor. The first,
fake-transparent attempts are kept in `art-src/gen/v1/`.

## Re-shoot and check

```bash
node scripts/shoot.mjs [tag] [sizes=1440x900,1920x1080,390x844] [only=<substring>]
```

Starts its own Vite on 5190, stubs every API with fixtures (the shots are
not data - README in each folder), shoots 29 states per size into
`design-reference/shots/<tag>/`, writes a contact sheet per size and
`problems.txt`, and exits 1 on any console error, page error, sideways
scroll or state that never arrives. `node scripts/peek.mjs <url> <out.png>`
is the one-off look. The reference: `node scripts/record-reference.mjs`
(re-records makemepulse; frames git-ignored) and
`node scripts/measure-reference.mjs`.

## Structure

```
index.html, src/main.js     boot: loader over one hash router
src/core/                   router, coords (one parser for URL + input), env (the only
                            matchMedia / WebGL probe), boot, terrain (WorldCover classes,
                            plates), types, grades, estimate (the two formulas), air
                            (Open-Meteo), sky-math (NELM)
src/ui/                     loader, hint (the trailing word-disc), cover (screen hand-off
                            flood), parallax, ui.css (hp-btn, hp-hint, hp-tag)
src/screens/globe/          home: three.js ink-map globe (globe.js) + flat fallback
src/screens/detect/         what the ground is + the five kinds
src/screens/scene/          shell (index.js), data.js (one Result per kind), card.js,
                            litter.js + litter-sim.js, air.js (WebGL dust), light.js,
                            sound.js + sound-synth.js
server/                     http.js (handler contract, Node/Vercel adapter), vite.js (dev
                            middleware), handlers/{terrain,estimate,light,explain}.js,
                            lib/{tiff,worldcover,overpass,grid}.js
api/*.js                    Vercel entries, one line each onto server/handlers
data/                       bundled grids (+ SOURCES.md)
art-src/                    prompts, generated originals, tools (generate, cutout)
public/art, public/globe, public/fonts   generated assets; OFL fonts (Archivo
                            Expanded, Montserrat) with their licences
design-reference/           makemepulse teardown, sheets, GIFs, stills; shots/
scripts/                    tests (test-*.mjs), shoot, peek, build-grids, build-globe,
                            record/measure-reference, lib/
```

## Conventions

- Vite + vanilla ES modules + three.js. No framework, no TypeScript, no
  CSS-in-JS. Adding a dependency is a question for Warren first.
- A screen is `(root, { go, params }) => { destroy() }` (lazy-loaded in
  `src/main.js`), destroyed on leave; every WebGL context is released
  (`forceContextLoss`). Screens never import each other; shared code is in
  `core/` and `ui/`.
- A scene module is `{ mount(host, result, { still, hint, failed }) -> { play(), rest?(), destroy() } }`;
  endless motion stops when the shell calls `rest()` after the card is up.
- Every WebGL piece has a static fallback and logs why it used it (globe:
  flat map; air dust: CSS stipple). Reduced motion goes through `env.js`
  (`html.hp-still` for CSS).
- An `/api/<name>` route is a pure handler in `server/handlers/<name>.js`
  (`({ method, query, body }, env, deps) -> { status, body }`), tested in
  Node with stubbed upstreams, mounted by `server/vite.js` and `api/<name>.js`.
- A screen's CSS classes start with its prefix (gl-, dt-, sc-, lt-, ar-,
  li-, so-; shared hp-). The system cursor is never replaced.
- File headers explain why, not what.
- The Claude Code preview pane reads BTTRURSLF-v2's launch.json; run this
  project's dev server yourself on another port and use peek/shoot.
