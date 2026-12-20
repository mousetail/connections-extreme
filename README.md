# 20 by 20

A browser game where 400 word bubbles must be combined into 20 hidden categories of 20 words each.

- [Game specification](./specs.md)
- [Category source content](./categories.md)
- [Implementation plan](./TASKS.md)

## Requirements

- [nvm](https://github.com/nvm-sh/nvm)
- Node.js `26.8.2` (pinned in `.nvmrc`)

## Setup

```sh
nvm use
npm install
```

If `nvm use` cannot find the pinned version, install it first:

```sh
nvm install 26.8.2
nvm use
```

## Scripts

```sh
npm run dev                  # start the Vite dev server
npm run build                # type-check and build for production
npm run preview              # preview the production build
npm run typecheck            # TypeScript only
npm run test                 # run unit tests
npm run test:watch           # run unit tests in watch mode
npm run validate:categories  # validate the YAML category config
```

## Tuning physics

The board is solved with position-based constraint relaxation over the
Voronoi-neighbour graph, not a continuous force simulation. The solver runs only
when something changes (startup, drop, merge, rejection), then bubbles ease
smoothly to their solved positions. A resting board is completely inert and
never jitters.

Neighbours are the **Gabriel subgraph of the Delaunay triangulation** (the true
Voronoi adjacency, without degenerate sliver edges). Every neighbour pair is a
spring with rest length `r_i + r_j + targetGap`, so the packing tends toward a
uniform lattice and gaps inside the structure close. Neighbour detection uses
[`delaunator`](https://github.com/mapbox/delaunator).

All feel-related values live in `src/physics/config.ts`:

- `solverIterations` / `solverRelaxation` — how hard the solver works per solve.
- `targetGapFactor` — the ideal surface gap between neighbours, in multiples of
  the default bubble radius (default 2.5, in the middle of the 2–3 band).
- `animationSpeed` / `animationSnapDistance` — how quickly bubbles ease to their
  solved targets.

In development, open the app with `?tune` to show a live slider panel, or use
the `window.game20x20` handle from the browser console:

```js
game20x20.world.config.solverIterations = 16
game20x20.world.config.targetGapFactor = 2.5
game20x20.world.resolve()
```

The tuning panel re-solves automatically when a slider changes.

## Saving

Progress is saved to `localStorage` under `20by20.save` after merges, when the
tab is hidden or unloaded, and once when a fresh board is created. On reload the
saved board is restored; if the save is corrupt or no longer matches the enabled
categories it is ignored and a new game starts. Use **New game** in the HUD to
clear the save and start over.

The save format is versioned (`SAVE_VERSION` in `src/game/persistence.ts`).
Bump the version when the shape changes so old saves are discarded cleanly.

## Search

The search box matches words inside bubbles and the labels you give bubbles.
Matching is case-insensitive, diacritic-insensitive, and substring-based, so
`chichen` finds `Chichén Itzá`.

- Matching bubbles that are on screen get a blue ring.
- Off-screen matches get an arrow on the viewport edge. Click an arrow to pan to
  that bubble.
- Press Enter to pan to the next off-screen match; repeated Enter cycles.
- More than 10 matches are hidden until you type more.
- The last 3 committed searches are shown next to the box, and the dropdown
  lists the full history. History is stored in `localStorage` under
  `20by20.searches`.

## Project layout

```text
src/                     application source
src/data/categories.yaml game category configuration
src/data/                YAML schema, loader, and validation
src/game/                core game model (types, creation, merging, progress, win, search)
src/physics/             tunable config and Voronoi constraint solver
src/render/              camera, canvas renderer, text layout
src/input/               pointer, drag, pan, and zoom handling
src/ui/                  HUD, search, dialogs, and dev tuning panel
scripts/                 development scripts
public/                  static assets
specs.md                 product specification
categories.md            original category content
TASKS.md                 milestone and task breakdown
```
