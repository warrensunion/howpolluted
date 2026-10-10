# HowPolluted — design

Date: 2026-10-10. Status: approved in conversation, awaiting review of this file.

## Intent

A portfolio piece for Warren's resume: an interactive pollution visualizer
with the graphics, layering and animation craft of
https://2019.makemepulse.com/ (the feel, never their brand), built on honest
data. It must be live on a public URL (Vercel) and hold up at 1440x900,
1920x1080 and 390x844.

Success: every screen and state shot by `scripts/shoot.mjs` at those sizes,
looked at against the makemepulse frames; every number on screen traceable
to a named source, or labelled Estimate with its inputs shown; a failing
source shown as failing, never filled in.

## Decisions taken

| Question | Decision |
|---|---|
| Location | `C:\Users\Warren\projects\HowPolluted`, its own git repo. BTTRURSLF-v2 is read-only reference. |
| Hosting | Vercel: static Vite build + serverless `/api` functions. |
| Architecture | Static app + thin `/api` layer (one function per concern). |
| LLM | Gemini (lite model), server-side only, plain `fetch` to the REST API (no SDK), off when `GEMINI_API_KEY` is unset. |
| Terrain | ESA WorldCover 2021 v200 via a hand-written Cloud-Optimized GeoTIFF reader (no `geotiff` dependency). |
| Light | Falchi et al. 2016 New World Atlas, downsampled into a bundled grid. Warren requests the file from GFZ; until it arrives the Light scene says its data is not available yet. |
| Dependencies | `three` (+ `gsap` only if the measured timings need it). Anything else is asked first. |

## Screens and flow

Single page, hash router. A screen is `(root, { go }) => { destroy() }`,
destroyed (not hidden) on leave, every WebGL context released with
`WEBGL_lose_context`. Screens never import each other.

1. **Loader** — makemepulse-style progress loader while the first assets
   load, then hands off to the intro.
2. **Globe** `#/` — intro builds the globe and the title in; drag to spin
   (with inertia), scroll / pinch to zoom, click to drop a pin; a panel with
   lat/long inputs and "Use my location". Picking flies the camera to the
   point and routes on.
3. **Detect** `#/at/<lat>,<lon>` — calls `/api/terrain`, shows the class and
   how sure ("Grassland — 87% of the 10 m pixels around this point"), or the
   error. Below it the picker: Land litter, Water, Air, Light, Sound.
4. **Scene** `#/at/<lat>,<lon>/<type>` — one full-screen layered animated
   scene:
   - **Land litter**: trash sprites fall across the detected plate (grass or
     snow) and pile up to the estimated coverage %.
   - **Water**: the same fall on the water plate, plus an oil/chemical slick
     spreading through the water.
   - **Air**: smog layers and particle density driven by PM2.5.
   - **Light**: night sky over the night-city plate; stars fade as the
     artificial/natural ratio rises.
   - **Sound**: an audio-reactive visual driven by a generated ambient sound
     shaped to the estimated level; sound off until the user turns it on
     (the visual runs from the same synthesis graph, silent, when off).
5. **Result card** (end of every scene) — number, grade, a tag
   (**Measured** / **Modelled** / **Estimate**), sources with links, the
   inputs that drove an estimate and how much each moved it, and an
   optional "Explain this" (Gemini).

Every WebGL scene has a static fallback built from the same art plates and
logs why it used it. Reduced motion (one `env.js`, the only `matchMedia`
caller) swaps motion for cuts / cross-fades and lands directly on the end
state. Every state is in the URL, so reload and bookmarks work.

A point classified other than grass/snow/water (built-up, cropland, bare,
forest, wetland...) maps to the nearest of the three plates by a fixed
table in `src/core/terrain.js` (e.g. cropland, shrubland, built-up → land
plate; mangrove/wetland → water plate), and the screen says both the real
class and the plate used.

## Data, numbers and honesty

| Type | Source | Tag | Number | Grade bands |
|---|---|---|---|---|
| Terrain | WorldCover 2021, 21x21 px window (~210 m) round the point | Measured | majority class + agreement % | — |
| Air | Open-Meteo Air Quality (CAMS): PM2.5, PM10, NO2, O3; mean of the last 24 h of PM2.5 | Modelled | PM2.5 µg/m³ (24 h) | WHO 2021 24-h: ≤15 Good, ≤25 Pretty good, ≤37.5 Moderate, ≤50 Mildly poor, >50 Poor |
| Light | Falchi 2016 atlas, bundled grid | Modelled (a simulation) | artificial / natural sky brightness | Falchi 2016 Table 1 (natural = 174 µcd/m²): ≤0.01 Good (pristine), ≤0.08 Pretty good (polluted astronomically from ~8%), ≤1.28 Moderate (winter Milky Way lost above), ≤5.12 Mildly poor (summer Milky Way lost above), above Poor |
| Land/water litter | population (GHSL, bundled grid), road density (Overpass), land cover, distance to coast (Overpass) | **Estimate** | coverage % (trash-to-land) | <1% Good, <3% Pretty good, <8% Moderate, <15% Mildly poor, ≥15% Poor |
| Sound | roads by class, rail, airports (Overpass), population | **Estimate** | ~dB(A) Lden | <45 Good, <53 Pretty good, <60 Moderate, <68 Mildly poor, ≥68 Poor (WHO 2018: 53 dB road) |

The Falchi thresholds are checked against the paper when the grid is built
and corrected here if the paper differs.

- **Estimates are open formulas**, all weights in `src/core/estimate.js`
  with each weight's reason in its header, Node-tested. The card lists each
  input, its value and its contribution ("Road density 4.2 km/km² → +31%").
  The litter coverage % is a relative index mapped to a coverage, and the
  card says it is not a count of real trash.
- **A source that fails** shows on the card by name, with no number.
- **A missing estimate input** is named; the estimate still runs with lower
  confidence, shown.
- **No Gemini key**: no Explain button. Explain receives only the result and
  its inputs, coordinates rounded to 2 decimals.
- Grades always use the same five words: Poor, Mildly poor, Moderate,
  Pretty good, Good.

### API (Vercel functions, also mounted in Vite dev as middleware)

- `GET /api/terrain?lat=&lon=` — computes the WorldCover tile name from the
  lower-left 3° corner, range-reads the COG header and the one or two
  internal tiles covering the window (DEFLATE via Node's `zlib`), returns
  `{ class, label, agreement, plate, source }`. Cached by rounded point.
- `GET /api/estimate?lat=&lon=&kind=litter|sound` — one Overpass query
  (radius per kind), the bundled population grid, the terrain class;
  returns `{ value, grade, inputs:[{name,value,effect}], missing:[], confidence, sources }`.
- `GET /api/light?lat=&lon=` — samples the bundled atlas grid; 503
  `not-available` until the grid exists.
- `POST /api/explain` — `{ type, value, grade, tag, inputs }` → 2–3
  plain-language sentences from Gemini; 404 when no key.
- Air is fetched by the browser straight from Open-Meteo (no key needed).

Each handler has one method, validates lat ∈ [-90, 90], lon ∈ [-180, 180],
times out upstream calls (8 s) and answers `{ error, source, message }` on
failure.

### Bundled grids

`scripts/build-grids.mjs` turns a source GeoTIFF into a compact
equirectangular grid (log-scaled 8- or 16-bit PNG + a JSON header with the
scale) under `data/`, read only by the server: GHSL population (CC BY 4.0)
and the Falchi atlas (CC BY-NC 4.0, attributed on the card and in the
footer). It reuses the same hand-written TIFF reader.

## Art and the reference

1. **Teardown** — makemepulse 2019 recorded in Warren's Chrome
   (claude-in-chrome): every section, frames every ~100 ms through each
   transition and a GIF, into `design-reference/makemepulse/`;
   `TEARDOWN.md` covers palette, type (closest OFL fonts), grid, layer
   stacking, cursor/hover, transition timings and easings measured from the
   frames, WebGL/DOM split, loader, sound. Their logos, names, copy and
   assets are never used.
2. **Art** — generated in ChatGPT in Warren's Chrome (signed in): terrain
   plates (grassland, water, snowfield), trash sprites (bottles, bags, cans,
   wrappers) on transparent backgrounds, chemical/oil-slick textures, a
   night-city plate, smog layers. Every prompt carries the TEARDOWN's art
   direction and is logged in `art-src/PROMPTS.md`; originals in `art-src/`.
   If ChatGPT stops (limit, sign-in), work stops and Warren is told — no
   other image source.
3. **Cleanup** — `art-src/tools/cutout.mjs`: trim, 1 px alpha erode, edge
   colour decontamination, WebP out to `public/`, via canvas in Playwright
   (no image library). Sprite and layer anchors are measured on the art,
   never eyeballed.

## Verification

- `node --test`: the TIFF reader against a real WorldCover window (fixture
  bytes checked in), tile naming at the sign boundaries, the grade bands,
  the estimate formulas, every API handler with its upstream stubbed
  (success, timeout, error, missing input).
- `scripts/shoot.mjs`: every screen and state — loader, intro, globe idle /
  dragged / pinned, detect (each class, error), each scene mid-animation
  and end, each card (incl. Estimate inputs, a failed source, Light
  unavailable, no Explain), reduced motion, no WebGL — at 1440x900,
  1920x1080, 390x844, into `design-reference/shots/<tag>/`. The shots are
  looked at against the makemepulse frames before anything is called done.
- web-design-guidelines audit of the UI before completion.

## Repo

`CLAUDE.md` (structure, data sources, run, re-shoot; kept current),
`docs/PLAN.md` (the implementation plan), this spec. Conventions carried
from BTTRURSLF-v2: file headers say why, a screen's CSS classes are
prefixed by the screen, shared code in `core/` / `ui/` / `styles/`, cursor
is the browser default, no placeholder features.

## Out of scope

Accounts, saving results, sharing, history over time, any per-coordinate
litter or noise "measurement".
