# HowPolluted

Pick any point on Earth on a spinning globe, see what the ground there is
(real land cover), choose a pollution type - land litter, water, air, light,
sound - and watch a layered, animated scene end on a result card: the
number, a grade, and where the data came from. A portfolio piece: the craft
target is https://2019.makemepulse.com/ (its feel, never its brand), the
honesty rules below are non-negotiable.

Design: `docs/superpowers/specs/2026-10-10-howpolluted-design.md`.
Plan: `docs/PLAN.md`.

## Run

```bash
npm install
npm run dev      # http://localhost:5173 (honours $PORT); /api runs as Vite middleware
npm test         # node --test scripts/test-*.mjs
npm run build
```

## Honesty rules

- Every number is tagged **Measured**, **Modelled** or **Estimate**. Litter
  and Sound have no global per-point dataset: they are always Estimate, with
  the inputs that drove them and how much each moved the result.
- A source that fails is named on the card with no number. Never a filler.
- Grades are exactly: Poor, Mildly poor, Moderate, Pretty good, Good.

## Conventions

- Vite + vanilla ES modules + three.js. No framework, no TypeScript, no
  CSS-in-JS. Adding a dependency is a question for Warren first.
- A screen is `(root, { go, params }) => { destroy() }` (lazy-loaded in
  `src/main.js`), destroyed on leave; every WebGL context is released
  (`WEBGL_lose_context`). Screens never import each other.
- Every WebGL scene has a static fallback and logs why it used it.
- Reduced motion and WebGL support come only from `src/core/env.js`
  (`?motion=reduce`, `?gl=0` force them for testing).
- An `/api/<name>` route is a pure handler in `server/handlers/<name>.js`
  (`({ method, query, body }, env) -> { status, body }`), mounted by
  `server/vite.js` in dev and by `api/<name>.js` on Vercel.
- `GEMINI_API_KEY` is server-only, never `VITE_`.
- A screen's CSS classes start with its prefix. Cursor is the browser default.
- File headers explain why, not what.
- Art comes from ChatGPT (prompts in `art-src/PROMPTS.md`), cleaned by
  `art-src/tools/cutout.mjs`; positions are measured on the art, never eyeballed.
