# Connections Extreme

A browser game where word bubbles must be combined into at least 20 hidden categories of 20 words each.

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
npm run analytics            # fetch pings and build the analytics dashboard
```

## Controls

- **Drag** a bubble onto another to try to merge them. A merge only happens
  when the dragged bubble's centre is near the target's centre; otherwise the
  board redistributes and the mistake counter goes up.
- **Drag a bubble to the edge of the screen** to scroll the board in that
  direction, so bubbles that are off screen can be reached without letting go.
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

To jump to the victory screen, complete every category with:

```js
game20x20.win()
```

The tuning panel re-solves automatically when a slider changes.

## Saving

Progress is saved to `localStorage` under `20by20.save` after a merge
(successful or rejected) and after a label/colour change, and once when a board
is loaded or created. Hiding or closing the tab only writes when there are
unsaved changes, so a tab that was never played cannot overwrite another tab's
progress. A periodic timer retries an unsaved change if the immediate write
failed. Incidental movement (dragging or shuffling without merging) is not saved
on its own; those positions are persisted with the next merge. On reload the
saved board is restored. Use **New game** in the HUD to clear the save and start
over.

Saves are migrated when the category configuration changes instead of being
discarded:

- items are matched by text, so reordering a category is harmless;
- removed or renamed items drop out of their groups;
- new items appear as fresh single bubbles;
- a won save whose board is no longer complete drops back to playing, so
  finishing the new items wins (and shows the win screen) again;
- the completions the new items invalidated are forgotten, so those categories
  are timed and reported again when they are finished a second time.

Renamed items are deliberately not mapped onto their replacement: the new item
may be a completely different thing, so the player should solve it themselves.

Only structurally corrupt saves (bad types, non-finite positions, duplicate
bubble ids) are ignored.

The save format is versioned (`SAVE_VERSION` in `src/game/persistence.ts`).
Version 1 stored word ids; version 2 stores item text. Version 1 saves are still
read and are upgraded to version 2 on the next save.

## Analytics

The game sends anonymous usage statistics to the shared backend at
`https://fractal-hash-backend.mousetail.nl/20x20-stats` (or
`http://localhost:8080/20x20-stats` when running on localhost). Pings are
best-effort: a failed request never affects play.

Each ping contains:

- a random 32-character player id, stored in `localStorage` under
  `20by20.playerId`;
- the current mistake count;
- how many drags ended without a merge;
- how many searches were committed;
- how many partial searches were typed: a debounced (~500 ms) count of
  non-empty queries in the search box, whether or not they were committed with
  Enter, so a burst of keystrokes counts once;
- how many groups the player gave a custom name (or renamed) in the edit dialog;
- how many times the "center" and "shuffle" view controls were used;
- how many times the DuckDuckGo and Wikipedia word lookups were opened;
- how many times a group's colour was changed;
- the last three committed searches;
- the actual mistakes since the last ping (up to ten), each a pair of categories
  with the words on each side, so the dashboard can see which categories players
  confuse. The list is cleared once a ping is sent, so each ping reports only the
  mistakes it has not sent before;
- the custom names currently applied to each category's groups, keyed by category
  id, but only for categories whose names changed since the last ping. A category
  with a single named group maps to a string; several disjoint groups of the same
  category map to an array of names; a category whose name was cleared maps to an
  empty array. Like the mistakes, this is cleared once a ping is sent, so only
  later changes are re-sent and no intermediate names are ever reported;
- every group of 2+ words, as nested merge lists such as
  `["Permit", "Visa", ["Passport", "Diploma"]]`. When two groups merge, the
  larger group (by word count) becomes the base and the smaller one is appended
  as a nested list; a single word is appended flat. Ties keep the surviving
  bubble's group on the left. The lists are compressed against the player's
  previous ping (see below).
- the git commit the client was built from (`gitCommit`), so a ping can be traced
  back to the exact categories in that revision. Vite injects it at build time
  (`define` in `vite.config.js`); it is `<commit>-dirty` for an uncommitted build
  and `unknown` outside a git checkout.

A player who pings often resends almost the same board, so the merge lists are
compressed against the player's previous ping. Every *top-level* group of that
ping is numbered (`0` is the first group, `1` the second, and so on), and a
number in the new ping refers to one of those groups and is *splatted*: its
elements are inserted in place. Sub-groups are never numbered, because groups
only ever grow by merging, so a previous group always still appears as a
contiguous block — a reference to its top-level group covers it. An unchanged
group therefore becomes `[0]`, a group that absorbed a word becomes
`[0, "Beta"]`, and a group nested inside a new one becomes `[0]` inside a list,
as in `["Beta", [0]]`. A ping is only compressed against a base the backend is
known to hold: if a send fails (a 400 or any other error), the next ping is sent
uncompressed so the backend can rebuild the table. A compressed ping names its
base with `mergeBaseCursor` (the cursor the backend stored that ping at), so the
dashboard decompresses each ping against the exact ping it names — two tabs
sharing a player id cannot corrupt the board.

A ping is sent when two groups merge (always), when a merge completes a
category (always, so the backend can infer when each category was finished), or
when any other merge happens (one time in four). The per-game counters are
stored under `20by20.analytics` and reset when a new game starts; the player id
is kept.

The endpoint is implemented and confirmed. The backend caps each recent search
at 200 UTF-8 bytes, so the client truncates longer queries before storing them.
It also caps the whole request at 2 MB and the merge tree at 400 word leaves
with a nesting depth of 20, all of which the game stays well within.

The merge structure is part of the game model (`Bubble.structure`) and is saved
with the game. Older saves without it are restored with a flat structure.

For analysis, the backend also exposes a token-protected
`GET /20x20-stats` list endpoint; the game client does not use it.

### Analytics dashboard

`npm run analytics` (`scripts/analytics-dashboard.ts`) reads every ping from
`GET /20x20-stats`, analyses it, and writes a self-contained HTML dashboard to
`analytics/dashboard.html` (plus the raw analysis as `analytics/analysis.json`).
The `analytics/` directory is git-ignored.

It reports the overview (pings, players, average
mistakes/drags/searches/partial searches), a feature-usage summary (custom
names, center/shuffle controls, DuckDuckGo/Wikipedia lookups, colour changes),
config versions, category and word difficulty, the most common independent
merges and co-occurring word pairs, the category pairs players confuse, common
search terms, the custom names players give each category, and per-player
counters.

Board statistics (categories and words) are **per player**, using each player's
latest board. A player who pings many times therefore does not dominate the
averages. To keep early quitters from dragging down categories they never
touched, a category is only counted for a player who *engaged* with it (merged
one of its words or made a rejected merge involving it), and a word is only
counted for a player who merged a word of its category or confused that specific
word. A word is "merged" when it sits in a group of 2+.

An *independent merge* is a pair of words that merged while neither was already
part of a group. Because `mergeStructures` always keeps the larger group as the
base and appends the smaller one, the merge tree is reconstructed exactly: the
first two elements of a list are the pair that started the base group, and every
nested list is a group merged in whole (so it contributes its own pair).

Word-pair counts are **per player, not per ping**: each player contributes only
their latest board, so a player who pings many times does not inflate every pair
they have ever made. The count is therefore the number of distinct players who
produced the pair.

The config-versions section lists the distinct git commits seen in the pings
with their ping and player counts, so a group that looks incomplete can be
matched against the categories in the exact revision the player was using.

Category difficulty shows two bars per category. The solid bar is the
*completion* rate: a player's latest board where all of a category's words share
one group, or where a full group of 20 words is overwhelmingly that category
(tolerating up to 3 words renamed or replaced since the solve, so config churn
does not erase it). The striped bar behind it is the *almost-completion* rate:
completed, or one word short of the current config. The almost rate is the
tiebreaker when few players finish a category outright. Both rates are over
players who merged at least one of the category's words.

Mistake statistics come from the `recentMistakes` window newer clients send
(older pings omit the field entirely). Each rejected merge is attributed to both
categories and to every word on either side. A category's or word's *mistake
rate* is the share of mistake-reporting engaged players who confused it; only
clients that report mistakes are in the denominator, so old pings do not dilute
the rate. The dashboard ranks "most confused" by the number of players first, so
a one-player sample does not outrank a category several players confused.

A word's *left out* count is the number of times it was the single missing word
when a player had all but one of a category's words in one group. It is the most
direct signal for the hardest word in a category.

The token is read from `TWENTY_BY_TWENTY_TOKEN` and falls back to a read-only
default baked into the script. Options: `--out`, `--json`/`--no-json`,
`--base-url`, `--token`, `--limit` (page size, 1–500).

## Updates

A tab can stay open across a deployment, so it may be running an older build
than the one now served. To catch that, the GitHub Pages workflow writes the
deployed commit to `dist/.commit-hash`, published at
`https://mousetail.github.io/connections-extreme/.commit-hash`.

Every ten minutes the client fetches `./.commit-hash` and compares it with the
commit it was built from (`GIT_COMMIT`). When they differ, it offers to reload
the page so the player picks up the new version. The check is skipped when the
build has no known commit (no git checkout) or the marker cannot be read, so a
missing file never triggers a spurious prompt, and the player is asked at most
once per session. A `-dirty` suffix on a local build is ignored when comparing.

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
src/analytics/           player id, counters, and analytics pings
src/update/              deployed-commit check and reload prompt
src/physics/             tunable config and Voronoi constraint solver
src/render/              camera, canvas renderer, text layout
src/input/               pointer, drag, pan, and zoom handling
src/ui/                  HUD, search, dialogs, and dev tuning panel
scripts/                 development scripts
scripts/analytics/       analytics fetch, analysis, and dashboard rendering
public/                  static assets
specs.md                 product specification
categories.md            original category content
TASKS.md                 milestone and task breakdown
```
