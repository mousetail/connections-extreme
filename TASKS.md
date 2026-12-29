# Connections Extreme — Implementation Plan

Source specification: [specs.md](./specs.md)  
Content source: [categories.md](./categories.md)

This document breaks the specification into small, independently verifiable tasks. Tasks are grouped into milestones; each task lists its dependencies, the files it is expected to touch, and acceptance criteria. Checkboxes track progress.

---

## 1. Product summary

A single-page browser game. The player starts with 400 word bubbles and must combine them into 20 hidden categories of 20 words each.

Core loop:

1. Drag a bubble onto another bubble.
2. If both bubbles belong to the same category, they merge into one larger bubble.
3. If they belong to different categories, the bubbles vibrate, separate, and the mistake counter increases by 1.
4. Double-click a bubble to give it a label and a color.
5. Fill all 20 categories to win.

The category identity is hidden from the player until they either deduce it or reveal it from a full bubble's menu.

---

## 2. Technical decisions

| Area | Decision | Rationale |
| --- | --- | --- |
| Build tool | Vite + TypeScript (`vanilla-ts`) | Already scaffolded; no UI framework needed for a canvas game. |
| Rendering | Canvas 2D | 400 animated bubbles are cheaper to draw on a canvas than as DOM nodes. |
| Physics | Position-based constraint solver over the Voronoi graph | No force integration, so a resting board is inert and never jitters; runs only when something changes. |
| Neighbour graph | Gabriel subgraph of the Delaunay triangulation (`delaunator`) | True Voronoi adjacency without degenerate sliver edges; fills interior holes. |
| Config format | YAML parsed with the `yaml` package | Requested by the spec; easy to edit and review. |
| Validation | Shared TypeScript module + CLI + unit tests | Same rules at startup, in CI, and in tests. |
| Tests | Vitest | Fast unit tests for pure game/data logic. |
| State | Plain TypeScript modules | No framework or global store required. |
| Styling | Plain CSS with CSS variables | HUD is intentionally minimal: black/white, 2px black borders. |

### Proposed source layout

```text
src/
  main.ts                 # bootstrap, game loop, wiring
  style.css               # global + HUD styles
  data/
    categories.yaml       # game content
    schema.ts             # YAML types + parser
    validate.ts           # validation rules
    load.ts               # load + validate at startup
  game/
    types.ts              # Category, Word, Bubble, GameState
    constants.ts          # shared tuning values + radius rule
    random.ts             # seeded PRNG (mulberry32)
    createGame.ts         # initial 400-bubble state
    merge.ts              # merge / reject logic
    progress.ts           # pure HUD-facing selectors
    win.ts                # completion detection
  physics/
    config.ts             # tunable physics values + defaults
    bounds.ts             # world bounds from the initial board
    solver.ts             # Voronoi/Gabriel constraint solver
    world.ts              # solver targets, drag, merge feedback
  render/
    camera.ts             # pan / zoom / center
    renderer.ts           # canvas draw loop
    textLayout.ts         # wrap + fit text inside bubbles
  input/
    pointer.ts            # drag, double-click, background pan, wheel zoom
  ui/
    hud.ts                # top bar, counters, buttons
    tuning.ts             # dev-only live physics sliders (?tune)
    modal.ts              # label/color dialog
    confirm.ts            # confirmation dialog
    winScreen.ts          # completion overlay
  tools/
    center.ts
    shuffle.ts
    sort.ts
    hint.ts
    search.ts
    giveUp.ts
scripts/
  validate-categories.ts  # CLI wrapper around data/validate.ts
tests/
  data.test.ts
  merge.test.ts
  tools.test.ts
```

---

## 3. Milestones

| Milestone | Goal | Tasks |
| --- | --- | --- |
| M0 | Project foundation | T0.1–T0.5 |
| M1 | Data model and validation | T1.1–T1.7 |
| M2 | Core game rules | T2.1–T2.6 |
| M3 | Physics, rendering, dragging | T3.1–T3.7 |
| M4 | HUD and dialogs | T4.1–T4.6 |
| M5 | Player tools | T5.1–T5.7 |
| M6 | Polish, testing, release | T6.1–T6.6 |

Suggested critical path: **M0 → M1 → M2 → M3 → M4 → M5 → M6**. M1 and M2 can overlap once the YAML schema is fixed. M4 can start once the game state API is stable. M5 depends on M3 (camera) and M4 (dialogs).

---

## M0 — Project foundation

### T0.1 Initialize Vite + TypeScript — done
- [x] Scaffold with `npm create vite@latest . -- --template vanilla-ts`.
- [x] Use Node/npm from nvm (`.nvmrc` pins `26.8.2`).
- [x] Remove the demo counter/assets and replace with a minimal app shell.
- [x] Set `package.json` name to `20x20` and the page title to `Connections Extreme`.
- [x] Verify `npm run build` succeeds.

### T0.2 Add development tooling — done
- [x] Add `yaml` as a runtime dependency.
- [x] Add `vitest`, `tsx`, and `@types/node` as dev dependencies.
- [x] Add scripts:
  - `npm run test` → `vitest run`
  - `npm run test:watch` → `vitest`
  - `npm run validate:categories` → `tsx scripts/validate-categories.ts`
  - `npm run typecheck` → `tsc --noEmit`
  - `npm run prebuild` → runs category validation before every build
- [x] No `vitest.config.ts` needed; Vitest uses the Vite defaults.
- **Acceptance:** `npm run test`, `npm run typecheck`, and `npm run build` all pass.

### T0.3 Create the module skeleton
- [ ] Create the folders and placeholder modules from the proposed layout.
- [ ] Keep `main.ts` as the only entry point; no game logic in it beyond wiring.
- **Acceptance:** `npm run build` still passes; imports resolve.

### T0.4 Document the developer workflow
- [ ] Add a short `README.md`: prerequisites, `nvm use`, `npm install`, `npm run dev`, `npm run build`, `npm run test`, `npm run validate:categories`.
- [ ] Link to `specs.md`, `categories.md`, and this plan.
- **Acceptance:** A new contributor can start the dev server using only the README.

### T0.5 Decide and document the game constants — done
- [x] Define constants in one module (`src/game/constants.ts`): base bubble radius, max words per category (20), category count (20), physics timestep, damping, zoom limits, merge overlap threshold.
- [x] Document the radius rule: area proportional to word count (`r = baseRadius * sqrt(count)`), so merging preserves total area.
- **Acceptance:** No magic numbers scattered through the code; constants are imported.
- Note: physics/zoom values are initial defaults and may be tuned in M3.

---

## M1 — Data model and validation

### T1.1 Define the YAML schema — done
- [x] Create `src/data/categories.yaml` with this shape:

```yaml
categories:
  - id: monuments          # unique, kebab-case
    name: Monuments        # display name
    enabled: true          # at least 20 enabled categories
    items:                 # exactly 20 items when enabled
      - Taj Mahal
      - Mount Rushmore
```

- [x] Document the schema in a comment at the top of the file.
- **Acceptance:** The file parses with the `yaml` package and matches the TypeScript types.

### T1.2 Convert `categories.md` to YAML — done
- [x] Transcribe every category and item from [categories.md](./categories.md).
- [x] Preserve the original spelling for now; content cleanup is T1.7.
- [x] Keep incomplete categories in the file with `enabled: false`.
- **Acceptance:** The YAML contains all 26 source categories; no items are silently dropped.

### T1.3 Implement the loader — done
- [x] `src/data/schema.ts`: TypeScript types for `CategoryConfig` and `CategoriesFile`.
- [x] `src/data/load.ts`: import the YAML with Vite's `?raw` suffix and parse it with `yaml`.
- [x] Throw a readable error if parsing fails.
- **Acceptance:** A unit test can load the real YAML and get 26 categories.

### T1.4 Implement validation — done
- [x] `src/data/validate.ts` exports `validateCategories(file): ValidationResult`.
- [x] Rules for **enabled** categories:
  - At least 20 enabled categories (more are allowed).
  - Each enabled category has exactly 20 items.
  - No item appears in more than one enabled category.
- [x] Additional integrity rules:
  - Category `id` values are unique and non-empty.
  - Category `name` values are unique and non-empty.
  - Items are non-empty strings.
  - No duplicate items within a category.
- [x] Normalize before comparing: trim, collapse internal whitespace, Unicode `NFKC`, case-insensitive.
- [x] Return structured errors with category id and item where relevant; do not throw for ordinary validation failures.
- **Acceptance:** Valid fixtures pass; each rule has at least one failing fixture.

### T1.5 Add the validation CLI and tests — done
- [x] `scripts/validate-categories.ts` reads `src/data/categories.yaml`, validates it, prints a summary, and exits non-zero on failure.
- [x] `tests/data.test.ts` covers every validation rule.
- [x] Run validation automatically before `build` (`"prebuild": "npm run validate:categories"`).
- **Acceptance:** `npm run validate:categories` fails with a clear message when the enabled set is wrong; `npm run build` runs it first.

### T1.6 Curate the enabled set — done (initial set)
- [x] Choose at least 20 enabled categories.
- [x] Current complete categories (20 items each): Monuments, Games, Blood on the Clocktower Characters, Holidays, Minerals, Organs, Important Documents, Trees, Toolbox Contents, Architectural Elements, Shapes, Geographic Elements, Emotions, Sports, Trades, Parts of a Ship, Obra Dinn Characters, 2026 Heads of State, Non-Human Body Parts, Roller Coaster Tycoon 2 Rides, Linux Distributions.
- [x] Incomplete categories: Train Companies (17), Classic Puzzles (19), Reptiles (18), D&D Ability Scores (18), Kitchen Appliances (17).
- [x] Initial set: enable the 20 complete categories except `heads-of-state-2026` (time-sensitive); keep the five incomplete categories disabled.
- [x] Resolve the known overlap: `Maze` only appears in the disabled Classic Puzzles category, so it does not conflict with Roller Coaster Tycoon 2 Rides. Linux `Arch` was renamed to `Arch Linux` to avoid overlapping with the architectural `Arch`.
- **Acceptance:** `npm run validate:categories` passes with at least 20 enabled categories.

### T1.7 Content QA (can run in parallel with M2)
- [ ] Fix obvious spelling errors in enabled categories (examples: `Colloseum` → `Colosseum`, `Partheon` → `Parthenon`, `Arc de Triompth` → `Arc de Triomphe`, `Buckingham Palice` → `Buckingham Palace`, `Machu Pichu` → `Machu Picchu`, `Chicken Itza` → `Chichén Itzá`, `Chrismas` → `Christmas`, `Divali` → `Diwali`, `Pentacost` → `Pentecost`, `Gipsum` → `Gypsum`, `Gall Blader` → `Gall Bladder`, `Residancy` → `Residency`, `Plataea` → `Plateau`, `Atol` → `Atoll`, `Kabardi` → `Kabaddi`, `Annaconda` → `Anaconda`, `Chamelon` → `Chameleon`, `Caymon` → `Caiman`).
- [ ] Verify factual accuracy of time-sensitive categories (heads of state, Linux distributions, game titles).
- [ ] Decide whether to keep or replace questionable entries (e.g. `Plasma` and `Flatpak` are not Linux distributions; `Andy Burnham` is not a head of state).
- **Acceptance:** Enabled categories read cleanly and contain no duplicates or factual howlers.

---

## M2 — Core game rules

### T2.1 Define domain types — done
- [x] `src/game/types.ts`:
  - `Word` (id, text, categoryId)
  - `Bubble` (id, categoryId, wordIds, position, velocity, radius, label, hue, revealed)
  - `GameState` (bubbles, words, mistakes, enabledCategories, status, startedAt)
- [x] Keep rendering-only fields out of the domain types where practical.
- **Acceptance:** Types compile under `strict` settings; no `any` in the domain layer.
- Note: `GameState.words` is a `Map<string, Word>` so bubbles can store ids only.

### T2.2 Create the initial game state — done
- [x] `src/game/createGame.ts` builds one single-word bubble per enabled item.
- [x] Assign each bubble a stable id (`bubble-word-<categoryId>-<index>`) and a golden-angle spiral position with seeded jitter.
- [x] Keep category ids on bubbles but never render them until revealed.
- [x] Support an optional seed for reproducible tests (`mulberry32`).
- **Acceptance:** A test asserts one bubble per enabled item, one word per bubble, and no shared word ids.

### T2.3 Implement merge logic — done
- [x] `src/game/merge.ts` exports `tryMerge(state, aId, bId)`.
- [x] Same category:
  - Combine word ids (survivor's first, then absorbed).
  - New radius = `sqrt(a.radius² + b.radius²)` (area preserved).
  - New position = area-weighted centroid.
  - New velocity = momentum-weighted average (mass ∝ area).
  - Remove the absorbed bubble.
- [x] Different category:
  - Do not merge.
  - Increment `mistakes` by 1.
  - Return a rejection result so the physics layer can vibrate/separate the bubbles.
- [x] Guard against merging a bubble with itself or with an already-removed bubble.
- **Acceptance:** Unit tests cover same-category merge, different-category rejection, radius/area preservation, and mistake counting.
- Decisions: the first argument survives (so the dragged bubble stays under the pointer); the survivor inherits the absorbed bubble's label/hue/reveal state only when it has none of its own.

### T2.4 Track progress and mistakes — done
- [x] Derive completed categories from a single bubble containing every word in the category.
- [x] Expose `mistakes`, `completedCategories`, and `totalCategories` (plus word counts) via `getProgress` in `src/game/progress.ts`.
- [x] Mistakes count once per rejected `tryMerge` call. The input layer must call it once per failed drop, not once per overlapping pair.
- **Acceptance:** HUD-facing selectors are pure and unit-tested.

### T2.5 Implement win detection — done (detection)
- [x] `src/game/win.ts` returns true when all enabled categories have a full bubble.
- [x] Set `GameState.status` to `won` exactly once; `checkWin` returns true only on the transition.
- [ ] Define the win screen content (moved to T4.6).
- **Acceptance:** A test builds a nearly-complete state and asserts the transition; a second call does not re-trigger.

### T2.6 Add core unit tests — done
- [x] `tests/merge.test.ts` and `tests/game.test.ts`.
- [x] Cover: initial state, seeded determinism, merge chains, rejection, mistakes, completion, win.
- **Acceptance:** `npm run test` passes (34 tests across 3 files).

---

## M3 — Physics, rendering, and dragging

### T3.1 Canvas and camera — done
- [x] Add a full-viewport `<canvas>` behind the HUD.
- [x] Handle device pixel ratio and window resize.
- [x] `src/render/camera.ts`: world ↔ screen transforms, pan, zoom, clamp.
- [x] Background drag pans the camera; mouse wheel zooms around the cursor.
- [x] `Center` snaps the camera to the bounds of all bubbles (minimal HUD button; full HUD in M4).
- **Acceptance:** Panning and zooming feel smooth; resizing does not distort bubbles.

### T3.2 Bubble rendering — done
- [x] Draw each bubble as a circle with a thick black border (screen-space 2.5px).
- [x] Fill: neutral grey by default; if the player chose a hue, use that hue.
- [x] Saturation increases with word count: `saturation = 10% + 80% * (count / 20)`.
- [x] Text is black.
- [x] Draw hover, drag, hint, search, and invalid-merge states distinctly (hint/search sets are ready for M5; invalid uses the vibration ring).
- [x] Only draw bubbles intersecting the viewport.
- **Acceptance:** A single-word bubble is grey; a full bubble is strongly saturated; text remains readable.

### T3.3 Text layout inside bubbles — done
- [x] `src/render/textLayout.ts`: wrap words to the circle's inner width, shrink font to fit, center vertically.
- [x] Cache layout per bubble; invalidate on merge (word count/radius change). Labels are drawn separately, so they do not invalidate the word layout.
- [x] Decide the fallback for many words. **Default: show as many words as fit at the minimum font size, then `+N more`.**
- **Acceptance:** 1-word, 2-word, and 20-word bubbles all render without clipping.

### T3.4 Physics simulation — done (Voronoi constraint solver)
- [x] `src/physics/solver.ts`: position-based relaxation over the Voronoi-neighbour graph. Neighbours are the Gabriel subgraph of the Delaunay triangulation, which removes degenerate sliver edges.
- [x] Every neighbour pair is a spring with rest length `r_i + r_j + targetGap`, so the packing tends toward a uniform lattice and interior holes close.
- [x] The solver runs only when something changes (startup, drop, merge, rejection); a resting board is inert and never jitters.
- [x] Solved positions are animated with exponential easing (`animationSpeed`), so movement is smooth rather than teleporting.
- [x] Bubbles stay within a generous world bound.
- [x] All feel-related values live in `src/physics/config.ts`; `?tune` opens live sliders and re-solves on change.
- **Acceptance:** 400 bubbles solve with no overlaps and gaps inside the 2r–3r band; merging or dropping a bubble redistributes the board without jitter; interior holes shrink.

### T3.5 Drag interaction — done
- [x] Pointer down on a bubble starts a drag after a 4px threshold; pointer move sets a target position.
- [x] The dragged bubble follows the pointer directly; the rest of the board is frozen so the target cannot drift away.
- [x] Pointer up ends the drag, checks for an actual overlap, and either attempts a merge or redistributes the board.
- [x] Both bubbles are highlighted while the dragged bubble overlaps another, so accidental merges are easy to avoid.
- [x] Background drag pans; wheel zooms; touch uses pointer events.
- [x] Double-click is detected without starting a drag; the dialog itself is wired in M4.
- **Acceptance:** Dragging is responsive; dropping on a same-category bubble merges; dropping on a different category rejects; dropping near (but not on) a bubble does nothing.

### T3.6 Merge and rejection feedback — done
- [x] On a successful merge, pulse the new bubble briefly (scale) and re-solve the board.
- [x] On rejection, vibrate both bubbles, let the solver push them apart, and flash the mistake counter.
- [x] Ensure the mistake counter updates exactly once per failed drop.
- **Acceptance:** The feedback is visible and does not interfere with solver stability.

### T3.7 Performance pass
- [ ] Profile with 400 bubbles at 60fps.
- [x] Avoid per-frame allocations in the hot loop (reused solver buffers, cached text layouts).
- [x] Reuse text-layout results; skip off-screen work.
- [x] Consider `requestAnimationFrame` throttling when the tab is hidden (rAF pauses; clock resets on visibility change).
- [x] The solver runs only on change; a 400-bubble solve takes a few milliseconds.
- **Acceptance:** Steady 60fps on a mid-range laptop; no memory growth over a few minutes. **Not yet profiled in a browser.**

---

## M4 — HUD and dialogs

### T4.1 HUD shell
- [ ] Top bar with the game title and controls.
- [ ] Black-and-white styling; 2px black borders around every HUD element.
- [ ] Buttons: Center, Shuffle, Sort, Hint, Give up, Search.
- [ ] HUD must not block canvas pointer events outside its own bounds.
- **Acceptance:** HUD matches the spec's visual language and works at common viewport sizes.

### T4.2 Counters and progress
- [ ] Show the mistakes counter.
- [ ] Show completed categories out of 20 (e.g. `3 / 20`).
- [ ] Update immediately after merges and rejections.
- **Acceptance:** Counters are correct after a scripted sequence of merges and failures.

### T4.3 Bubble label/color dialog — done
- [x] Double-click a bubble to open a modal.
- [x] Fields: label text input, color picker/swatches, Save, Cancel.
- [x] Saving updates the bubble's label and hue; saturation still scales with word count.
- [x] Keyboard: Enter saves, Escape cancels; focus is trapped in the modal.
- **Acceptance:** Label and color persist on the bubble and survive merges.
- **Notes:** `src/ui/bubbleDialog.ts`. A merge assigns a random hue when the resulting group has none; later merges keep it. The dialog always keeps a hue (there is no "no colour" option); an uncoloured bubble opens with a stable default hue. The bubble fill is white and the hue colours only the border (`src/render/colors.ts`), with saturation growing from 20% toward 100% as the group fills.

### T4.4 Reveal category name when full — done
- [x] When a bubble has 20 words, show a "Reveal category name" button in its dialog.
- [x] Revealing sets `revealed = true` and displays the category name on/near the bubble.
- [x] Decide whether revealing is permanent and whether it affects the win condition. **Default: permanent, cosmetic only.**
- **Acceptance:** The button is absent below 20 words and present at 20; revealing shows the correct name.

### T4.5 Confirmation dialog — done
- [x] Reusable `createConfirmDialog({ title, message, onConfirm, onCancel })` component.
- [x] Used by New game; ready for Give up (T5.6) and Restart.
- [x] Black/white styling with 2px borders, matching the bubble dialog.
- [x] Focus starts on Cancel; Escape, backdrop, and Cancel all dismiss.
- **Acceptance:** Confirm and cancel paths both work; Escape cancels.

### T4.6 Win screen
- [ ] Overlay when all 20 categories are complete.
- [ ] Show mistakes count and elapsed time (if tracked).
- [ ] Provide a Restart button.
- [ ] The spec's sentence about the win state is incomplete; confirm the desired content with the user.
- **Acceptance:** Completing the last category shows the overlay once; Restart resets the game.

---

## M5 — Player tools

### T5.1 Center — done
- [x] Pan the camera to the centre of the board.
- [x] Keep the current zoom (do **not** zoom out).
- [x] Use the crosshair icon for the button.
- [x] If there are no bubbles, centre on the world origin.
- **Acceptance:** After panning away, Center brings the board centre back into view at the current zoom.

### T5.2 Shuffle — done
- [x] Assign every bubble a new random position on a hex grid clipped to a disc.
- [x] Scale the grid spacing with the average bubble radius so merged groups get room.
- [x] Let the solver settle the result (no heavy initial overlaps).
- [x] Keep the camera where it is.
- **Acceptance:** Shuffle visibly rearranges all bubbles without losing any.

### T5.3 Sort
- [ ] Shuffle positions, but keep bubbles whose first word starts with the same letter close together.
- [ ] Algorithm: group by first letter, shuffle group order, place groups in a grid/spiral, add jitter within each group.
- [ ] Decide how merged bubbles are keyed (first word alphabetically vs. label). **Default: first word alphabetically.**
- **Acceptance:** Same-initial bubbles end up in the same neighbourhood; the arrangement is still shuffled.

### T5.4 Hint
- [ ] Highlight 2 pairs of 2 words currently visible on screen (4 bubbles total).
- [ ] Choose 2 categories that each have at least 2 visible single-word bubbles; pick 2 from each.
- [ ] The player must deduce the pairing; do not reveal category names.
- [ ] If there are not enough visible candidates, show a message instead of a broken hint.
- [ ] The spec says "there are only 3 combinations": with 4 bubbles there are 3 ways to pair them, so the hint should make the correct pairing discoverable but not explicit.
- **Acceptance:** Exactly 4 bubbles are highlighted, 2 per category, all currently visible; no names are revealed.

### T5.5 Search — done
- [x] Search input for words and player-chosen bubble labels.
- [x] Case-insensitive, diacritic-insensitive substring matching.
- [x] Highlight matching bubbles that are on screen.
- [x] Show edge arrows for off-screen matches; clicking an arrow pans to the bubble.
- [x] Enter pans to the next off-screen match; repeated Enter cycles through them.
- [x] Hide results when more than 10 bubbles match.
- [x] Turn the search border red when there are no matches.
- [x] Enter falls back to the last single match when a query is extended into a typo.
- [x] Do not save zero-match or too-many-match searches to history; typo fallbacks save the previous valid query.
- [x] Recent searches: 3 chips below the box plus a dropdown with the full history.
- [x] Persist search history in `localStorage` under `20by20.searches`.
- [x] Ctrl/Cmd+F or typing anywhere focuses the search box.
- **Acceptance:** Searching a known word highlights it or points to it; searching garbage turns the search border red.

### T5.6 Give up
- [ ] Show a confirmation dialog first.
- [ ] On confirm, reveal the solution: category names/colors for all bubbles, and optionally auto-merge each category.
- [ ] Disable further merging or mark the game as `given-up`.
- [ ] Provide a Restart action.
- **Acceptance:** Cancel leaves the game untouched; confirm reveals the solution and prevents further scoring.

### T5.7 Edge scrolling — done
- [x] While a bubble is dragged near the edge of the viewport, pan the camera in that direction.
- [x] Ramp the pan speed with how deep the pointer is into the edge margin, capped at a maximum.
- [x] Keep the dragged bubble under the pointer while the camera moves.
- [x] Do not scroll while panning the background or during a pinch.
- **Acceptance:** Dragging a bubble to the edge of the screen scrolls the board so off-screen bubbles can be reached without letting go.

---

## M6 — Polish, testing, and release

### T6.1 Responsive layout and touch
- [ ] HUD wraps or collapses on narrow screens.
- [x] Two-finger pan and pinch-to-zoom on touch devices.
- [ ] Touch drag, tap, and double-tap work.
- **Acceptance:** Playable on a phone-sized viewport and on desktop.

### T6.2 Accessibility
- [ ] Buttons are keyboard-focusable with visible focus rings.
- [ ] Modals trap focus and restore it on close.
- [ ] Canvas has an accessible label; provide a text summary of controls.
- [ ] Do not rely on color alone for state (use borders/labels).
- [ ] Respect `prefers-reduced-motion` for vibration/pulse animations.
- **Acceptance:** Core actions are reachable without a mouse.

### T6.3 Persistence — done
- [x] Save game state to `localStorage` (bubbles, labels, colors, mistakes, status).
- [x] Restore on reload; offer "New game".
- [x] Version the save format.
- **Acceptance:** Reloading mid-game restores the board; a corrupt save falls back to a new game.
- **Notes:** `src/game/persistence.ts` (`SAVE_KEY = '20by20.save'`, `SAVE_VERSION = 2`). Saves store item text, so they survive category edits: items are matched by text, removed or renamed items drop out of groups, and new items appear as fresh bubbles. Version 1 saves (word ids) are still read and upgraded on the next save. A `SaveTracker` marks the game dirty only on merges (and label/colour changes); hide/close and the periodic retry only write when dirty, so an unplayed tab cannot overwrite another tab's progress. Incidental movement is saved with the next merge. Saves happen after merges, on `visibilitychange`/`pagehide` when dirty, on a periodic timer, and once when a board is loaded or created. "New game" clears the save and reloads.

### T6.4 End-to-end smoke test
- [ ] Optional Playwright test: load the page, drag two same-category bubbles together, assert the bubble count drops and the mistake counter stays at 0.
- [ ] Drag two different-category bubbles together, assert the mistake counter increments.
- [ ] Double-click a bubble, save a label, assert it appears.
- **Acceptance:** The smoke test passes in CI or locally.

### T6.5 Release check
- [ ] `npm run typecheck`, `npm run test`, `npm run validate:categories`, and `npm run build` all pass.
- [ ] Verify the production build with `npm run preview`.
- [ ] Confirm no console errors on load.
- [ ] Document how to deploy the `dist/` folder.
- **Acceptance:** A clean checkout can be built and previewed using the README.

### T6.6 Analytics — done
- [x] Generate and persist a random player id.
- [x] Count mistakes, drags without a merge, and committed searches.
- [x] Keep the last three searches.
- [x] Record the current merge tree as nested lists (groups of 2+ only).
- [x] Ping on merge: always for group + group, one time in four otherwise.
- [x] Send best-effort pings to `POST /20x20-stats` on the shared backend.
- **Acceptance:** Merges produce the expected pings without affecting play; the payload matches the backend contract.
- **Notes:** `src/analytics/` (player id, counters, ping logic) and `src/game/mergeTree.ts` (nested merge structure). The backend endpoint is implemented and confirmed; the contract is documented in `~/fractal-hash-scores/20X20_ANALYTICS_TASK.md`.

---

## 4. Assumptions

These defaults are used unless the user says otherwise:

1. **Hidden categories.** Category names are not shown until revealed from a full bubble.
2. **Merge on drop.** Merging happens when the dragged bubble is released overlapping another bubble, not continuously during the drag.
3. **One mistake per failed drop.** Dropping onto multiple wrong bubbles still counts as one mistake.
4. **Area-preserving merges.** A merged bubble's radius is `sqrt(r1² + r2²)`.
5. **Color is a hue.** The player chooses a hue; saturation is driven by word count, so a full bubble is vivid.
6. **Infinite-ish board.** The world is large but bounded; the camera can pan and zoom.
7. **No timer or score.** Only mistakes and category progress are tracked, unless requested.
8. **No persistence in the MVP.** `localStorage` saving is optional (T6.3).
9. **Desktop-first.** Touch support is required for polish but not for the first playable build.
10. **Content is curated, not generated.** The YAML file is the single source of truth.

---

## 5. Open questions / spec gaps

1. **Win state.** The spec ends with "If all 20 categories are filled, you" — what should happen? (Win screen, score, animation, restart?)
2. **Saturation wording.** "Bubbles get more saturated the more words are in it, starting they and being fully saturated when they have the full 20 words." Confirm the intended starting saturation and whether uncolored bubbles are grey.
3. **Hint semantics.** Confirm the intended hint: 4 highlighted bubbles from 2 categories, with the player deducing the pairing. Should hints cost anything or be limited?
4. **Give up behavior.** Should it auto-merge all categories, reveal names only, or both? Should the game remain interactive?
5. **Search behavior.** Should search reveal the category, or only locate the word? Should it cycle through duplicates?
6. **Sort key for merged bubbles.** First word alphabetically, the bubble's label, or its hidden category name?
7. **Bubble text at 20 words.** Show all 20 words (tiny), a subset plus a count, or just the label/count?
8. **Category data.** Which 20 categories should be enabled for the first release? Should incomplete categories be completed or disabled? Should typos and questionable facts be fixed?
9. **Camera controls.** The spec only mentions "Center"; confirm that background-drag panning and wheel zoom are desired.
10. **Persistence and sharing.** Should a game survive a reload? Should there be a seed/share link?
11. **Audio.** No sound is mentioned; confirm whether sound effects are wanted.
12. **Mobile.** Is touch/pinch support required for the first release?

---

## 6. Definition of done (MVP)

- [ ] At least 20 enabled categories, each with 20 unique items, validated at build time.
- [ ] All bubbles render and simulate at 60fps.
- [ ] Dragging, merging, rejection, and the mistake counter work.
- [ ] Double-click label/color dialog works; saturation scales with word count.
- [ ] Full bubbles can reveal their category name.
- [ ] Center, Shuffle, Sort, Hint, Give up, and Search work.
- [ ] Win state is reachable and restartable.
- [ ] HUD matches the black/white, 2px-border visual style.
- [ ] `npm run typecheck`, `npm run test`, `npm run validate:categories`, and `npm run build` pass.
