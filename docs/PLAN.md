# HowPolluted Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An interactive pollution visualizer: pick a point on a 3D globe, detect its terrain from real land cover, choose a pollution type, watch a layered animated scene end on an honest result card.

**Architecture:** Static Vite app (vanilla ES modules, three.js) with a thin set of Vercel serverless functions under `api/` that wrap pure handlers in `server/handlers/` (also mounted as Vite dev middleware). Data that needs a server (WorldCover COG windows, bundled grids, Overpass, Gemini) goes through `/api`; Open-Meteo is called by the browser.

**Tech Stack:** Node 24, Vite, three, (gsap only if the measured timings need it), Playwright (dev only, for art cleanup and shots), `node --test`.

**Spec:** `docs/superpowers/specs/2026-10-10-howpolluted-design.md`

## Global Constraints

- Runtime dependencies: `three` (+ `gsap` only if needed). Any other dependency is asked of Warren first. Dev dependencies: `vite`, `playwright`.
- No framework, no TypeScript, no CSS-in-JS.
- `GEMINI_API_KEY` is server-only, never `VITE_`-prefixed, never in client code.
- A screen is `(root, { go }) => { destroy() }`; destroyed on leave; every WebGL context released (`WEBGL_lose_context`); screens never import each other.
- Every WebGL scene has a static fallback (and logs why); reduced motion goes through `src/core/env.js` (the only `matchMedia` caller).
- Grades: exactly `Poor`, `Mildly poor`, `Moderate`, `Pretty good`, `Good`.
- Tags: exactly `Measured`, `Modelled`, `Estimate`. Litter and Sound are always `Estimate`.
- A failed source shows by name with no number. Never a filler value.
- Sizes: 1440x900, 1920x1080, 390x844.
- Art only from ChatGPT in Warren's Chrome; every prompt in `art-src/PROMPTS.md`; no makemepulse logos, names, copy or assets.
- Cursor is the browser default. A screen's CSS classes start with its prefix.
- File headers explain why, not what.
- BTTRURSLF-v2 is read-only reference.

## Review Focus

1. **Open ocean** — WorldCover has no tile for a 3° cell with no land (S3 404). Expect: plate `water`, label "Open ocean", agreement shown as "outside WorldCover's land tiles", tag still honest. Test in Task 2.
2. **Antimeridian / poles / tile edges** — lon 180 / -180, lat ±89.9, a 21x21 window crossing a 1024-px internal tile or a 3° tile edge. Expect: no crash, window clipped to the tile, agreement over the pixels actually read. Tests in Task 2.
3. **Overpass busy (429/504) or slow** — Expect: estimate runs without the OSM inputs, names them as missing, confidence drops; never a 500. Test in Task 4.
4. **Bad coordinates in the URL** (`#/at/abc,999`) — Expect: globe screen with a one-line error, no API call. Test in Task 8 (`parseAt`).
5. **No WebGL / reduced motion on a phone** — Expect: static fallback with the same result card reachable, no horizontal scroll at 390 px. Covered by Task 15's shoot states.

---

### Task 0: Scaffold, router, dev API wiring

**Files:**
- Create: `package.json`, `vite.config.js`, `vercel.json`, `index.html`, `.env.example`, `src/main.js`, `src/core/router.js`, `src/core/env.js`, `src/styles/base.css`, `server/vite.js`, `api/` (empty dir placeholder via Task 2), `CLAUDE.md`
- Test: `scripts/test-router.mjs`

**Interfaces:**
- Produces: `createRouter(root, routes: Array<{ pattern: RegExp, screen }>) -> { go(path), start() }`; screens receive `(root, { go, params })` where `params` are the pattern's groups. `env.reducedMotion(): boolean`, `env.onReducedMotionChange(fn) -> off`, `env.webgl(): boolean`.
- Produces: handler contract `async handler({ method, query, body }, env) -> { status, body, headers? }`; `server/vite.js` exports `apiPlugin()` that mounts `server/handlers/<name>.js` at `/api/<name>`; `api/<name>.js` files are 5-line Vercel adapters onto the same handler.

- [ ] Step 1: `npm init`, add `three` (dep), `vite` + `playwright` (dev); scripts `dev`, `build`, `preview`, `test` (`node --test scripts/test-*.mjs`).
- [ ] Step 2: Write `scripts/test-router.mjs`: `matchRoute('#/at/43.65,-79.38/air')` → `{ name:'scene', params:{ lat:43.65, lon:-79.38, type:'air' } }`; `'#/'` → globe; unknown → globe.
- [ ] Step 3: Run `npm test` — FAIL.
- [ ] Step 4: Implement `src/core/router.js` (`matchRoute`, `createRouter`; destroy the old screen before mounting the new one).
- [ ] Step 5: Run `npm test` — PASS. `npm run dev` serves a blank page with no console errors.
- [ ] Step 6: `CLAUDE.md` skeleton (intent, run, conventions copied from the Global Constraints). Commit.

### Task 1: Reference teardown (makemepulse 2019)

**Files:**
- Create: `design-reference/makemepulse/frames/<section>/NNNN.png`, `design-reference/makemepulse/*.gif`, `design-reference/makemepulse/TEARDOWN.md`, `scripts/record-reference.mjs`

- [ ] Step 1: Open https://2019.makemepulse.com/ in Warren's Chrome (claude-in-chrome); walk every section; record a GIF per transition with `gif_creator`.
- [ ] Step 2: `scripts/record-reference.mjs` (Playwright, real GPU flags) screenshots every 100 ms through the loader, intro and each transition at 1440x900.
- [ ] Step 3: Measure from the frames: durations (first changed frame → last changed frame), easing shape (progress per frame fitted to the nearest cubic-bezier), palette (sampled pixels), type sizes; read their CSS / font-face names from the page for the closest OFL matches.
- [ ] Step 4: Write `TEARDOWN.md`: palette, type + OFL substitutes, grid, layer stack, cursor/hover, timings and easings table, WebGL/DOM split, loader, sound, and an **Art direction** paragraph that every ChatGPT prompt will quote. Commit.

### Task 2: TIFF reader + WorldCover terrain + `/api/terrain`

**Files:**
- Create: `server/lib/tiff.js`, `server/lib/worldcover.js`, `src/core/terrain.js`, `server/handlers/terrain.js`, `api/terrain.js`, `scripts/fixtures/wc-N42W081-head.bin`, `scripts/fixtures/wc-N42W081-tile.bin`
- Test: `scripts/test-terrain.mjs`

**Interfaces:**
- Produces: `parseTiff(bytes: Uint8Array) -> { width, height, tileWidth, tileHeight, tileOffsets: number[], tileByteCounts: number[], compression, predictor, bitsPerSample, sampleFormat, pixelScale:[sx,sy], tiepoint:[i,j,k,x,y,z], nodata }` (classic TIFF, little-endian; tags read from the first IFD; offsets beyond the first fetched bytes are an error that tells the caller how many bytes it needs).
- Produces: `decodeTile(info, compressed: Uint8Array) -> TypedArray` (compression 1, 5 LZW, 8/32946 DEFLATE via `zlib.inflateSync`; predictor 1 and 2).
- Produces: `readWindow(source: { read(offset, length) -> Promise<Uint8Array> }, info, x0, y0, w, h) -> { data: TypedArray, w, h, x0, y0 }` (clips to the image; fetches each internal tile once).
- Produces: `tileName(lat, lon) -> 'N42W081'`, `classifyPoint(lat, lon, { fetch }) -> { code, label, plate, agreement, pixels, source }`.
- Produces (`src/core/terrain.js`, browser + server): `WORLDCOVER = { 10:'Tree cover', 20:'Shrubland', 30:'Grassland', 40:'Cropland', 50:'Built-up', 60:'Bare / sparse vegetation', 70:'Snow and ice', 80:'Permanent water', 90:'Herbaceous wetland', 95:'Mangroves', 100:'Moss and lichen' }`; `plateFor(code) -> 'land'|'snow'|'water'` (70 → snow; 80, 90, 95 → water; else land).

- [ ] Step 1: Save fixtures with curl: first 64 KiB of `v200/2021/map/ESA_WorldCover_10m_2021_v200_N42W081_Map.tif` and one internal tile's bytes (offset/length from the header).
- [ ] Step 2: Write tests: `parseTiff` reads width 36000, tile 1024, compression 8, 1296 tiles; `decodeTile` → 1048576 bytes all in the class set ∪ {0}; `tileName(42.5,-79.9)==='N42W081'`, `tileName(-46.5,37.2)==='S48E036'`, `tileName(0,0)==='N00E000'`, `tileName(-0.1,-0.1)==='S03W003'`, `tileName(89.9,180)` and `(-90,-180)` valid; `classifyPoint` with a stub fetch serving the fixtures → code ∈ table, `agreement` ∈ (0,1]; stub 404 → `{ code:80, label:'Open ocean', plate:'water', agreement:null }`; a window at a tile's right edge clips (pixels < 441); handler: `lat=abc` → 400, upstream 500 → 502 `{ error, source:'ESA WorldCover' }`.
- [ ] Step 3: Run `node --test scripts/test-terrain.mjs` — FAIL.
- [ ] Step 4: Implement `tiff.js`, `worldcover.js` (21x21 window, majority class, agreement = majority/valid pixels; nodata 0 excluded; in-memory cache of headers per tile and results per point rounded to 4 dp), the handler and the Vercel adapter.
- [ ] Step 5: Run tests — PASS. `curl localhost:5173/api/terrain?lat=43.65&lon=-79.38` → Built-up.
- [ ] Step 6: Commit.

### Task 3: Bundled grids (population now, atlas when it arrives)

**Files:**
- Create: `scripts/build-grids.mjs`, `server/lib/grid.js`, `data/pop.bin.gz`, `data/pop.json`, `data/SOURCES.md`
- Test: `scripts/test-grid.mjs`

**Interfaces:**
- Consumes: `parseTiff`, `decodeTile`, `readWindow` (Task 2).
- Produces: grid file format: header JSON `{ name, w, h, west, north, step, encoding:'log1p-u16', scale, source, license }` + gzip'd little-endian `Uint16Array` (row-major, north to south); `value = expm1(u16 / scale)`.
- Produces: `loadGrid(name) -> { sample(lat, lon) -> number | null, meta }` (cached; null outside or at nodata).

- [ ] Step 1: `build-grids.mjs pop <GHS_POP_E2020_GLOBE_R2023A_4326_30ss_V1_0.tif>` — downloads nothing itself; downsample to 0.1° by summing population per cell and dividing by the cell's area (km²) → people/km².
- [ ] Step 2: Tests: round-trip a synthetic 4x2 grid through the encoder/decoder within 0.5%; `sample` at a cell centre, at lon 180, at lat -90; Toronto (43.65,-79.38) from the real `pop` grid > 1000/km²; mid-Pacific (0,-150) === 0.
- [ ] Step 3: Run — FAIL; implement; run — PASS.
- [ ] Step 4: `atlas` mode in the same script (Falchi GeoTIFF, mcd/m² → ratio to natural 0.174 mcd/m²); not run until Warren has the file. `data/SOURCES.md` records each source, URL, licence, date and the command. Commit.

### Task 4: Overpass + the two estimates + `/api/estimate`

**Files:**
- Create: `server/lib/overpass.js`, `src/core/estimate.js`, `server/handlers/estimate.js`, `api/estimate.js`
- Test: `scripts/test-estimate.mjs`

**Interfaces:**
- Produces: `fetchOsm(lat, lon, radiusM, { fetch, timeoutMs = 8000 }) -> { roadKm: { major, minor }, railKm, airportKm: number|null, coastKm: number|null, areaKm2 }` (one Overpass QL query, `out geom`; length by haversine).
- Produces: `litterEstimate(inp) -> Estimate`, `soundEstimate(inp) -> Estimate`, where `inp = { pop, roadDensity, majorRoadDensity, railDensity, airportKm, coastKm, terrainCode }` (any may be `null`) and `Estimate = { value, unit, inputs: [{ key, label, value, unit, effect }], missing: string[], confidence: 'high'|'medium'|'low' }`.
- Litter: a weighted log-index of pop, roadDensity, coast proximity (≤ 2 km), terrain (built-up, cropland up; snow, mangroves down) mapped to coverage % on [0, 40]. Sound: Lden ≈ 35 dB baseline + road term (10·log10 of major/minor road density) + rail + airport (< 5 km) + pop term, capped at [30, 80]. Every weight is a named constant with its reason in the header; `effect` is each input's share of the final value.
- Radii: litter 1000 m, sound 1500 m.

- [ ] Step 1: Tests: zero inputs → litter Good / sound Good; dense city inputs (pop 8000, roads 20 km/km², major 5) → litter ≥ Moderate, sound ≥ 60 dB; every input missing but pop → `confidence:'low'`, `missing` lists the OSM inputs; `effect`s sum to the value within 1%; handler with Overpass stub returning 429 → 200 with `missing` containing the OSM inputs (never 500); `kind=foo` → 400.
- [ ] Step 2: Run — FAIL; implement; run — PASS. Commit.

### Task 5: Grades, air, light

**Files:**
- Create: `src/core/grades.js`, `src/core/air.js`, `server/handlers/light.js`, `api/light.js`
- Test: `scripts/test-grades.mjs`

**Interfaces:**
- Produces: `GRADES = ['Good','Pretty good','Moderate','Mildly poor','Poor']`; `gradeFor(kind: 'air'|'light'|'litter'|'sound', value) -> { grade, index }` with the spec's bands: air ≤15/≤25/≤37.5/≤50; light ratio ≤0.01/≤0.08/≤0.5/≤3.95; litter <1/<3/<8/<15; sound <45/<53/<60/<68.
- Produces: `fetchAir(lat, lon, { fetch }) -> { pm25: number, pm10, no2, o3, hours, source:{ name:'Open-Meteo Air Quality (CAMS)', url } }` — `hourly=pm2_5,pm10,nitrogen_dioxide,ozone&past_days=1&forecast_days=1`, mean of the last 24 complete hours up to now; throws `SourceError` with the source name on failure or when < 12 of 24 hours are present.
- Produces: `/api/light` → 200 `{ ratio, grade, source }` or 503 `{ error:'not-available', source:'World Atlas of Artificial Night Sky Brightness' }` while `data/atlas.*` is absent.

- [ ] Step 1: Tests at every band edge for all four kinds; `fetchAir` with a stub response (24 values → mean; 5 values → throws); light handler without the grid → 503.
- [ ] Step 2: Run — FAIL; implement; run — PASS. Verify the Falchi levels against the paper (Science Advances 2016, Fig./Table of levels); correct the light bands in the spec and here if they differ. Commit.

### Task 6: Explain (Gemini)

**Files:**
- Create: `server/handlers/explain.js`, `api/explain.js`
- Test: `scripts/test-explain.mjs`

**Interfaces:**
- Produces: `POST /api/explain` body `{ type, value, unit, grade, tag, inputs, place: { lat, lon } }` → 200 `{ text, model }`; 404 `{ error:'off' }` with no `GEMINI_API_KEY`; 502 on Gemini failure. `GET /api/explain` → `{ enabled: boolean }` (the client shows the button only when true).
- Model `gemini-3.5-flash-lite` by default (BTTRURSLF found 2.5-flash-lite returns 404 "no longer available" on this key), `EXPLAIN_MODEL` overrides. Prompt: 2–3 plain sentences, must keep the tag's meaning ("estimate" stays an estimate), no new numbers.

- [ ] Step 1: Tests with a stub fetch: no key → 404; coordinates sent upstream are rounded to 2 dp; body over 8 KB → 413; upstream 500 → 502; the key never appears in the response. Run — FAIL; implement; run — PASS. Commit.

### Task 7: Art (ChatGPT) + cleanup pipeline

**Files:**
- Create: `art-src/PROMPTS.md`, `art-src/gen/*.png`, `art-src/tools/cutout.mjs`, `public/art/**/*.webp`

**Interfaces:**
- Produces: `public/art/plates/{land,snow,water,night-city}.webp`, `public/art/smog/smog-{1,2,3}.webp`, `public/art/trash/{bottle,bag,can,wrapper,...}-N.webp`, `public/art/fx/{oil,chemical}.webp`, plus `public/art/manifest.json` `{ file: { w, h, anchor:[x,y] } }` with anchors measured by `cutout.mjs` (bottom-centre of the alpha's bounding box for sprites).

- [ ] Step 1: In Warren's Chrome, chatgpt.com: generate each asset with the TEARDOWN's art-direction paragraph quoted; save originals to `art-src/gen/`; log each prompt verbatim with the file it made. Stop and report if ChatGPT refuses or limits.
- [ ] Step 2: `cutout.mjs <in> <out> [--plate]`: Playwright canvas; trim to alpha bbox, 1 px alpha erode, edge colour decontamination, WebP (q 85), manifest entry. Plates: no alpha work, resize to 2560 long side + 1280 variant.
- [ ] Step 3: Run it over `art-src/gen/`; render every output on white and black into `art-src/check/` and look at them. Commit.

### Task 8: Loader, globe, intro

**Files:**
- Create: `src/screens/globe/{index.js,globe.js,intro.js,panel.js,globe.css}`, `src/ui/loader.js`, `src/ui/loader.css`, `src/core/coords.js`, `public/data/land-110m.json` (Natural Earth, public domain)
- Test: `scripts/test-coords.mjs`

**Interfaces:**
- Produces: `parseAt(str) -> { lat, lon } | null` (accepts `43.65,-79.38`, `43.65 -79.38`, `43.65N 79.38W`; rejects out of range); `formatAt({lat,lon}) -> '43.6500,-79.3800'`.
- Produces: globe screen at `#/`; picking calls `go('#/at/' + formatAt(p))`.

- [ ] Step 1: Tests for `parseAt` (formats above; `abc,999` → null; `90.1,0` → null). Run — FAIL; implement; PASS.
- [ ] Step 2: Globe: sphere textured from `land-110m.json` drawn to a canvas in the TEARDOWN palette, atmosphere shader, drag with inertia, wheel/pinch zoom clamped, raycast click → lat/lon pin, camera fly-to with the TEARDOWN's easing. Static fallback: the same canvas texture as a flat map with click-to-pick.
- [ ] Step 3: Loader + intro timed from the TEARDOWN table; reduced motion skips to the idle globe. Panel: lat/lon inputs, "Use my location" (geolocation; denial → one line).
- [ ] Step 4: Verify in the browser at the three sizes (preview + screenshot). Commit.

### Task 9: Detect + picker

**Files:**
- Create: `src/screens/detect/{index.js,detect.css}`

**Interfaces:**
- Consumes: `/api/terrain`, `WORLDCOVER`, `plateFor`.
- Produces: `#/at/<lat>,<lon>` showing class, plate, agreement ("87% of the 10 m pixels within ~100 m") or the error, and five type buttons → `#/at/<lat>,<lon>/<type>` with type ∈ `litter|water|air|light|sound`. `water` is offered on any plate; the litter scene uses the detected plate.

- [ ] Step 1: Build; verify loading, success (land / snow / water / open ocean), and error states in the browser. Commit.

### Task 10: Scene shell + result card

**Files:**
- Create: `src/screens/scene/{index.js,shell.js,card.js,card.css}`, `src/ui/scene-gl.js`

**Interfaces:**
- Produces: `createSceneGL(canvas) -> { renderer, dispose() }` (one renderer per scene, `WEBGL_lose_context` on dispose).
- Produces: a scene module contract `{ load(ctx) -> Promise<Result>, mount(root, result, { reducedMotion, gl }) -> { play() -> Promise, destroy() } }` where `Result = { kind, value, unit, grade, tag, sources:[{name,url}], inputs?, missing?, confidence?, error?: { source, message } }`.
- Produces: `renderCard(root, result, { explainEnabled }) -> destroy`.

- [ ] Step 1: Shell loads the result first (showing the loader), mounts the scene, awaits `play()`, then shows the card. A `result.error` skips the animation and shows the card's failed state.
- [ ] Step 2: Card: number, unit, grade, tag chip, sources, estimate inputs table with effects, missing inputs, "Explain this" (calls `/api/explain`, shows the text or one error line). Verify each card state with fixture results in the browser. Commit.

### Task 11: Litter scenes (land, snow, water + slick)

**Files:**
- Create: `src/screens/scene/litter.js`, `src/screens/scene/litter-sim.js`
- Test: `scripts/test-litter-sim.mjs`

**Interfaces:**
- Produces: `planPile(coverage: number, plate: {w,h}, sprites: manifest, seed) -> Array<{ sprite, x, y, rot, scale, t }>` — deterministic; summed sprite alpha area / plate ground area within ±10% of `coverage`.

- [ ] Step 1: Test `planPile` coverage accuracy at 0.5%, 5%, 30% and determinism per seed. FAIL → implement → PASS.
- [ ] Step 2: Scene: plate layers with parallax, sprites fall (physics-lite, settle onto the ground band measured on the plate) and pile; water plate adds the oil/chemical shader spread (texture-driven, radius tied to coverage). Reduced motion: the final pile. Fallback: DOM sprites at final positions. Verify. Commit.

### Task 12: Air scene

**Files:** Create `src/screens/scene/air.js`

- [ ] Step 1: Smog layers' opacity and a particle count driven by PM2.5 (0 → clear, 75+ → dense), drifting with depth; the plate behind is the detected one. Fallback: layered stills at the final opacity. Verify at low (5) and high (80) via `?pm=` dev override. Commit.

### Task 13: Light scene

**Files:** Create `src/screens/scene/light.js`

- [ ] Step 1: Star field (magnitudes to 6.5) fading by limiting magnitude derived from the ratio; skyglow gradient over the night-city plate. While `/api/light` is 503, the card's not-available state (no scene number). Dev override `?ratio=` to verify the look. Commit.

### Task 14: Sound scene

**Files:** Create `src/screens/scene/sound.js`, `src/screens/scene/sound-synth.js`

**Interfaces:**
- Produces: `createSoundscape(ctx: AudioContext, { db, layers: { traffic, rail, air, people } }) -> { analyser, start(), stop(), setMuted(b) }` (noise + filters; level from `db`; no samples).

- [ ] Step 1: Visual from the analyser's frequency bins (rings/lines in the TEARDOWN style); sound off by default with a toggle; muted still drives the visual. Reduced motion: a static spectrum. Verify. Commit.

### Task 15: Shoot, audit, docs

**Files:** Create `scripts/shoot.mjs`; finish `CLAUDE.md`

- [ ] Step 1: `shoot.mjs [tag]` starts Vite (no watcher), stubs `/api/*` with fixtures for deterministic states, shoots: loader, intro mid, globe idle/dragged/pinned, detect (land, snow, water, ocean, error), every scene mid + end, every card state (incl. estimate inputs, failed source, light unavailable, explain on/off), reduced motion, no WebGL (`--disable-webgl`) — at 1440x900, 1920x1080, 390x844 → `design-reference/shots/<tag>/`; fails on console errors or horizontal scroll.
- [ ] Step 2: Run; look at every shot next to the makemepulse frames; fix; repeat.
- [ ] Step 3: web-design-guidelines audit; fix findings.
- [ ] Step 4: `CLAUDE.md`: structure, data sources (with licences), run, env vars, how to re-shoot, how to rebuild grids and art. `npm test` and `npm run build` pass. Commit.
