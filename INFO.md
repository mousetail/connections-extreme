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

## Controls

- **Drag** a bubble onto another to try to merge them. A merge only happens
  when the dragged bubble's centre is near the target's centre; otherwise the
  board redistributes and the mistake counter goes up.
- **Double-click** a group (2+ words) to name it and choose its colour.
- **Double-click** a single word to look it up on DuckDuckGo or Wikipedia
  (both open in a new tab).
- **Scroll** to zoom, **drag the background** to pan.
- On touch devices, **drag the background** with one finger to pan, or use
  **two fingers** to pan and zoom together (pinch).
- **Center** (crosshair icon) pans back to the middle of the board without
  changing the zoom.
- **Shuffle** rearranges every bubble into a new random layout.
- **New game** asks for confirmation, then clears the save and starts over.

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

- `solverIterations` / `solverRelaxation` — how hard the solver works per pass.
- `solverPasses` — full solver passes per solve (default 3). Each pass rebuilds
  the neighbour graph, which clears overlaps a single pass can leave behind when
  a bubble is pushed into a new neighbourhood (notably after a rejected merge).
- `targetGapFactor` — the ideal surface gap between neighbours, in multiples of
  the default bubble radius (default 2.5, in the middle of the 2–3 band).
- `mergeCenterFactor` — how close a dragged bubble's centre must be to another
  bubble's centre to merge, as a fraction of the target's radius (default 0.5,
  the inner half). Brushing past another bubble never merges.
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

- Press `Ctrl+F` (or `Cmd+F` on macOS) to jump to the search box, or just
  start typing anywhere on the board. Typing starts a new query.
- Matching bubbles that are on screen get a blue ring.
- Off-screen matches get an arrow on the viewport edge. Click an arrow to pan to
  that bubble.
- Press Enter to pan to the next off-screen match; repeated Enter cycles.
- If a query is extended into a typo, Enter falls back to the last single match
  (for example, `savantt` still navigates to `savant`).
- More than 10 matches are hidden until you type more.
- The search border turns red when there are no matches.
- Only searches with a useful number of matches are saved to history. Too many
  matches and zero matches are ignored; a typo fallback saves the previous
  valid query instead.
- The last 3 committed searches are shown below the box, and the dropdown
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
