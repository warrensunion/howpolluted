# makemepulse 2019 ("Nomadic Tribe") - teardown

The craft reference for HowPolluted. We copy the **feel and the craft**
(layering, timing, the inked-storybook look, how WebGL and DOM share the
screen) and **nothing of the brand**: no logo, name, copy, title art, sounds,
textures, button images or 3D assets of theirs are used anywhere.

How this was made: `node scripts/record-reference.mjs` walked the site in
headless Chromium on the real GPU (ANGLE D3D11, RTX 3060), every painted frame
via CDP screencast, resampled to 100 ms (`frames/`, git-ignored, ~500 MB),
contact sheets in `sheets/`, a GIF per segment in `gifs/`, key stills in
`stills/`. `node scripts/measure-reference.mjs` turned the frames into
`measurements.json` (per-frame change, and the paper circle's width along one
scanline). The flow and the hidden-button logic were read from their
production bundle (`main.js`, Vue + TweenLite + their own WebGL engine).

Segments: 01 loader, 02 circle hover, 03 enter / frame reveal, 04 START
hover, 05 START -> chapter 1, 06 chapter 1 cursor, 08/10/12/14 chapter play
(the gesture), 09/11/13/15 NEXT -> next chapter.

## The experience in one paragraph

A paper page. A slate wash. One wobbly ink line draws itself up the middle
while everything loads (that line is the progress bar). A paper disc pops out
with the title in a fat expanded face. Hover it: it swells and the cursor
becomes a disc that says "Enter". Click: the disc floods the screen and an Art
Nouveau triptych slides together round a painted vignette (crystals in a
lake); the START button arrives 10 s later, after a narrator. START dives the
camera into a full-screen hand-inked 3D world. Each chapter teaches one
gesture with the cursor disc ("Drag", "Click", "Hold"), a title label letters
itself in at top-left, narration subtitles type into a paper box, and when the
gesture is done a NEXT sign drops down on a string. NEXT: foliage sweeps across
the lens and the next world is there.

## Palette (sampled from stills, 7x7 px means)

| Role | Hex | Where |
|---|---|---|
| Paper | `#f1ede5` | page, disc, frames, subtitle box |
| Paper shade | `#e6dfd3` | grain, sky near horizon `#dfd8ca` |
| Slate | `#60657c` | loader wash, title type, button plate |
| Slate light | `#767d95` | water |
| Ink | `#2b2d3a` (lines are ink, never black) | every outline |
| Blush | `#f3e2dc` | skies |
| Mint | `#c0e4c8` | grass |
| Leaf | `#78b69b` | foliage |
| Teal | `#6eacb2` | bushes |
| Rose rock | `#986869`-`#a86a6a` | rocks |
| Crystal | `#c0d5e9` | crystals, highlights |
| Night blue | `#3f5f86` (chapter 3 river) | dusk scenes |

Flat fills, no gradients except skies; every shape has an ink outline of
roughly 2 px at 1440 px; shading is ink hatching and stipple, not airbrush.
Everything sits on a visible paper grain (a multiplied noise texture).

## Type

- Display: a heavy, **expanded** geometric sans in all caps (title, chapter
  labels). Closest OFL: **Archivo, width 125, weight 800-900** (self-hosted
  as `public/fonts/archivo-expanded-latin.woff2`).
- UI / body: Gotham Book / Bold (their files). Closest OFL: **Montserrat
  400/700**.
- Buttons: 14 px bold caps, ~0.06 em tracking, paper on slate.
- Subtitles: ~15 px Gotham Book in a paper box with an ink rule.

## Layout

- Landing: a centred triptych (left panel, round central vignette, right
  panel, two small bottom tiles) ~78% of the width, the title as one wide line
  under the vignette, START centred below. Lots of paper round it.
- Chapters: full-bleed 3D, UI in the corners only: title label top-left
  (~40 px in), subtitles box bottom-right, NEXT hanging top-centre from a
  string, sound toggle bottom-right (a disc with equaliser bars).
- Phone: same structure, panels drop away, the vignette alone.

## Layers (back to front)

1. Paper background canvas (2D, patterned with a paper and a slate texture;
   it also draws the loader wash and the disc flood).
2. The WebGL canvas: the world. Each chapter is a scene of flat-shaded meshes
   with hand-painted textures (DDS), arranged in depth: sky plate, far
   mountains/clouds, mid ground, near rocks, and **big foreground foliage
   that frames the edges**. The mouse moves the camera a few degrees, so the
   depth shows as parallax.
3. Particles: spores/dust drifting in front of the mid ground.
4. DOM UI: title label, subtitles, NEXT, sound toggle.
5. The cursor disc (its own 150 px canvas).

## Cursor and hover

- They hide the system cursor and draw a paper disc (~76 px, ink ring) with a
  word and sometimes an arrow ("Enter", "Drag" with an up arrow, "Click",
  "Hold"). It trails the pointer with lag.
- **HowPolluted keeps the system cursor** (Warren's rule: the cursor is the
  browser default) and adds the disc beside it (`src/ui/hint.js`).
- Buttons: hover raises a darker fill inside the plate; a soft UI click.
- The disc on the landing swells on hover (0.458 -> 0.542 of the width,
  +18%).

## Timings (measured from the 100 ms frames)

| Moment | Measured | Easing |
|---|---|---|
| Paper page before anything | 0 -> 7.4 s (asset load) | - |
| Slate wash in | 7.4 -> 7.5 s (a cut) | - |
| Ink loader line | draws upward with progress, ~8.6 -> 16.9 s here | linear with load |
| Disc pop | 0.6 s (0 -> 0.125 -> 0.275 -> 0.358 -> 0.408 -> 0.40 -> 0.45 -> 0.458) | back-out, one small dip (overshoot then settle) |
| Disc hover swell | 0.5 s, +18% | Power2.easeOut (bundle: 0.9 s tween, visibly done by 0.5 s) |
| Click -> flood | disc grows 0.3 -> 0.7 s to fill, frame visible at 0.8 s | ease-in |
| Triptych assembles | 0.8 -> 1.8 s, panels slide in from the sides, staggered | Power3.easeOut-like |
| START appears | 10 s after the reveal (bundle: `delayedCall(10, show)`) | fade + rise |
| START -> chapter | frame slides up off screen 1.2 -> 1.8 s, world at 2.0 s | ease-in-out |
| Chapter: cursor hint | 3 s after entering (bundle) | scale-in |
| Chapter title label | letters in at ~4.4 -> 5.2 s, out at ~11.2 -> 12.2 s | per-letter stagger |
| Gesture -> NEXT | NEXT drops in on its string once done (4-6 s of play) | back-out |
| NEXT -> next chapter | foliage sweeps across 0.6 -> 2.0 s, new world settled by 2.2 s | ease-in then ease-out |

Implementation note from the bundle: everything is TweenLite timelines and
`delayedCall`s; for HowPolluted the same curves are CSS custom properties in
`src/styles/tokens.css` (`--ease-out`, `--ease-back`, `--ease-in-out`) and
WAAPI / rAF in the scenes - the timings did not need gsap.

## WebGL and DOM together

- WebGL draws only the world; every word is DOM (crisp, accessible,
  translatable). The two never fight for the same pixels: UI lives in the
  corners and in paper boxes.
- Transitions are owned by one side at a time: the landing flood is the 2D
  canvas, the chapter change is the 3D camera moving through foliage, and the
  DOM fades around them.
- The scene is not interactive until the hint appears (3 s), so the reveal is
  watched, not skipped.

## Loader

Assets are counted (images, the glb, textures, audio stems); the ink line's
length is the fraction loaded; when full, the disc pops. It is a moment, not a
bar: nothing else is on screen except "Best experienced with sound".

## Sound design

- Music in four stems (`UI_MUSIC_STEM-1..4`); each chapter adds a stem
  (`soundtrack.setStep(n)`), so the score thickens as you travel.
- A narrator per chapter, with subtitles.
- UI: one hover and one click sound for every button and the disc.
- Per chapter a background loop (`SCENE_1/BG-Loop`).
- A sound toggle bottom-right; "Best experienced with sound" on the loader.
- HowPolluted: only the Sound scene has audio (generated with WebAudio, off
  until turned on); no music, no voice - see the spec.

## Art direction (quoted in every ChatGPT prompt, art-src/PROMPTS.md)

> Flat hand-inked illustration in the style of a 1970s French bande
> dessinée / Moebius-like storybook: clean even-weight dark ink outlines
> (#2b2d3a, never pure black), flat pastel fills with no gradients except a
> soft sky, shading done only with ink hatching and stipple, a visible warm
> paper grain. Palette limited to paper #f1ede5, slate #60657c, blush
> #f3e2dc, mint #c0e4c8, leaf #78b69b, teal #6eacb2, rose rock #a86a6a,
> crystal blue #c0d5e9. Calm, quiet, slightly melancholic, no people's faces,
> no text, no logos.
