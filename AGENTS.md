# Cinzas de Valdris — Agent Guide

This project is a dark-fantasy, open-world action RPG built with React, TypeScript, Vite and Three.js. Preserve its established identity, current gameplay, save compatibility, mobile landscape support, and static GitHub Pages deployment.

## Adopted game-development workflow

The project adopts the specialist workflow from the MIT-licensed [Three.js Game Skills](https://github.com/majidmanzarpour/threejs-game-skills) pack. The selected specialists are mirrored by role, not by copying another game's assets or design:

1. **threejs-game-director**: own scope, integration, continuity and release evidence.
2. **threejs-gameplay-systems**: camera, movement, collision, combat, encounter design and game feel.
3. **threejs-aaa-graphics-builder**: authored world forms, materials, lighting, shadows, LOD and render budgets.
4. **threejs-aaa-vfx-builder**: event-driven combat, ability and environmental effects with readable timing.
5. **threejs-game-ui-designer**: RPG HUD, inventory, menus, safe areas and touch UI.
6. **threejs-debug-profiler**: reproduce defects and measure renderer/runtime bottlenecks.
7. **threejs-qa-release**: typecheck, production build, browser QA, mobile checks and release evidence.

Read the current specialist instructions from the upstream skill pack when starting a matching phase. Use the narrowest relevant skill for small fixes; use the director for broad upgrades. The user-approved art direction and project architecture take precedence over generic examples.

## Project rules

- Keep gameplay simulation in `jogo/src/game/engine.ts` and world data in `jogo/src/game/world.ts`; `renderer3d.ts` presents state and must not become a second gameplay authority.
- Keep Three.js objects/materials shared or instanced where practical. Pool transient effects and avoid per-frame allocations.
- Effects must improve combat or exploration readability, not obscure threats, hitboxes, the player, or objectives.
- Preserve a quality fallback for mobile and weaker GPUs. Record actual renderer diagnostics before claiming performance improvements.
- Never claim browser playtesting, screenshots, or visual-scorecard results unless they were produced on the current revision.
- Run `npm run build` from `jogo/` for TypeScript and production validation. Check the GitHub Actions Pages workflow before claiming deployment.
- Keep `artifacts/game-progress.md` current for substantial work and add release evidence only for checks actually run.
