# Game Progress — Cinzas de Valdris

Updated: 2026-12-27

## Intent and constraints
- Dark-fantasy open-world action RPG; original Valdris identity.
- React + TypeScript + Vite + Three.js, deployed on GitHub Pages.
- Keep the simulation authoritative in engine.ts and world data in world.ts.
- Mobile landscape remains a first-class target; keep a lower-cost renderer tier.

## Adopted workflow
- Added project-level agent guidance based on the MIT Three.js Game Skills pack.
- Specialists selected: game director, gameplay systems, AAA graphics, AAA VFX, game UI, debug profiler, QA/release.

## Completed in this pass
- Replaced the default 8-bit composer target with a HalfFloat HDR target on WebGL2.
- Enabled 4x composer MSAA only on the highest quality tier and WebGL2.
- Raised bloom threshold to a selective HDR threshold on WebGL2 and tightened its radius.
- Kept a lower-cost non-HDR fallback for WebGL1 and reduced-quality devices.
- Added aggregated per-frame renderer diagnostics (draw calls, triangles, points, lines, geometry/texture counts, DPR, quality, shadow and post-processing settings).
- Exposed diagnostics in the browser as `window.__THREE_GAME_DIAGNOSTICS__`.
- Preserved the existing closer third-person camera and full-world minimap work.

## Validation
- Pending GitHub Actions typecheck and production build for this revision.
- Browser playtest, active-play captures, motion evidence and device profiling have not been run in this environment.

## Next technical risks
- Verify HDR bloom appearance on actual WebGL2 devices; the WebGL1 fallback intentionally uses a lower threshold.
- Capture active-play desktop and mobile-landscape views, check camera clipping/occlusion and HUD safe areas.
- Measure render budgets in a production browser session before changing geometry density or shadow budgets.
- Review gameplay randomness and effect pooling in a dedicated deterministic-testing pass.


## Applied specialist implementation pass — 2026-12-27
- Gameplay systems: simulation now advances in fixed 1/60-second steps with a five-step catch-up cap, avoiding render-refresh-rate-dependent movement and limiting tab-resume spirals.
- Debug/profiler + QA: game randomness now uses a per-save seeded Mulberry32 stream instead of global Math.random, making enemy setup, patrol choices, drops and combat rolls reproducible from the same starting save.
- Runtime performance: transient impacts, particles, floaters, dash trails, projectiles and drops are compacted in place instead of allocating replacement arrays with filter() every frame.
- Validation: first CI pass caught a strict TypeScript undefined-index guard in the in-place compactor; added the guard before rerunning CI. Browser gameplay, visual regression and device FPS measurements remain unverified in this environment.


## Ground material and specialist skill pass — 2026-12-27
- AAA graphics: rebuilt the ground atlas with distinct per-biome mineral/organic palettes, finer deterministic surface breakup, road-edge ruts and gravel, and cracks limited to rocky/ruined regions instead of random marks across the entire map.
- World dressing: grass tint and blade scale now follow the actual region data; grass is excluded from settlement plazas and puddles as well as paths and structures.
- Gameplay/VFX: footstep dust now inherits a subtle biome tint; camera shake is deterministic instead of using random values every render frame.
- Debug/profiler: renderer diagnostics now expose render CPU time, instantaneous and smoothed FPS, and quality-tier transitions.
- QA/release: this revision still requires CI build and browser visual validation. Runtime shader appearance, device FPS and actual gameplay have not been certified here.
