# Code Review — Connections Extreme (`20x20`)

A review of the whole project (~18.7k lines across `src/`, `scripts/`, `tests/`).
Findings are grouped by the review criteria, then by module where useful. Each
section ends with a checklist of concrete follow-ups.

Severity key: **H** = bug / likely user-visible, **M** = design or maintainability
problem worth fixing, **L** = nit / polish.

Line references are `path:line` and were accurate at review time.

---

## 0. Overall assessment

The codebase is in good shape for its size. It is strict-mode TypeScript with no
`any`, almost no `as`, and a clean layering (`game` → `physics`/`render`/`input`
→ `ui` → `main`). Comments are plentiful and mostly explain *why*, not *what*.
The main weaknesses were:

1. **A handful of real bugs** (the search shortcut was permanently disabled after
   "View board"; a dead Enter branch; a dialog that wrote state on open).
   **(all fixed)**
2. **Heavy duplication of small helpers** (`requireElement`, `focusableElements`,
   `defaultStorage`, a string hash, `clamp`-like functions) that should be shared
   modules. **(fixed — see §4)**
3. **Two oversized units** (`scripts/analytics/analyze.ts`'s `analyze()` and
   `src/ui/search.ts`) that mixed several concerns. **(both split)**
4. **A type hole** at the YAML boundary (`as unknown as CategoriesFile`).
   **(fixed — see §1)**

Everything in the priority table (§10) is now done except the few items marked
"accepted" in the section checklists. `tsc --noEmit`, `vitest run`, and
`vite build` all pass.

---

## 1. Type safety

Type safety is generally strong: `strict: true`, no `any`, no non-null
assertions in `src/`, and `unknown` from external sources is usually validated
before use. The issues below are the exceptions.

> **Update:** `noUncheckedIndexedAccess` is now enabled (see the checklist). The
> resulting ~458 errors were fixed with explicit guards (no `!`, no `as`); the
> `as Vec2[]` cast in `solver.ts` was also removed. `tsc --noEmit`, the full test
> suite (372 tests), and `vite build` all pass.

### Findings

- **M — `src/data/schema.ts:29` — double cast at the trust boundary. (FIXED)**
  `parseCategories` now returns a `RawCategoriesFile` (`categories: unknown[]`)
  and only checks the top-level shape. `validateCategories` is the sole producer
  of a validated `CategoriesFile`: it takes `unknown` and returns the normalized
  categories on `ValidationResult.categories`.

- **M — `src/data/validate.ts:48` — the type is immediately distrusted. (FIXED)**
  `validateCategories` now takes `unknown` and narrows with `isRecord`, so the
  `as { categories?: unknown }` cast is gone. `main.ts` and
  `analytics-dashboard.ts` consume `validation.categories` instead of the raw
  parse.

- **M — `src/physics/solver.ts:122-126` — unnecessary `as` cast. (FIXED)**
  `Delaunator.from(positions as Vec2[], …)` widened a `readonly Vec2[]`. The
  parameter is now typed `Vec2[]` and the cast is gone.

- **M — `scripts/_inspect.ts:7` — unvalidated JSON cast. (FIXED)**
  `(data.pings ?? data) as Ping[]` asserted a shape that was never checked. The
  file was leftover scratch code (see §8) and has been deleted.

- **L — `src/analytics/analytics.ts:233` — `(body as Record<string, unknown>).cursor`. (FIXED)**
  Now narrowed with the shared `isRecord` guard. The same pattern in
  `scripts/analytics/fetch.ts` (`parseCategoryNames`, `parseMistakePair`,
  `parsePing`, `parsePage`) was fixed too.

- **L — `src/game/types.ts:56,64` — optional `hueManual?` / `structure?`. (PARTLY FIXED)**
  `hueManual` is now required (`boolean`); the producers (`createGame`,
  `restoreBubble`, `addMissingWords`) and the test fixtures set it. It is a plain
  flag with an unambiguous default, so requiring it removes the `=== true`
  footgun at no real cost. `structure` stays optional: it is derived analytics
  data whose absence is handled by the single `structureForBubble` helper, and
  requiring it would force every fixture to fabricate a structure it never reads.

- **L — `src/ui/tuning.ts:7` — `key: keyof PhysicsConfig` is too broad. (FIXED)**
  Replaced with an explicit `TunableKey` union of the nine exposed numeric
  fields, so a non-numeric field added later cannot be wired to a slider.

- **L — `scripts/analytics/analyze.ts:299,349,363,413` — defensive
  `Array.isArray(ping.merges) ? … : []` on already-typed fields. (FIXED)**
  Removed; the fields are typed `MergeNode[][]` / `string[]` / `MistakePair[]`,
  and `fetch.ts` already coerces them at the boundary.

- **L — shared `isRecord` guard. (FIXED)** The `analytics.ts`/`fetch.ts` fixes
  needed an `isRecord`-style guard; rather than add a sixth copy, the five
  existing copies (`schema.ts`, `validate.ts`, `categoryMedians.ts`, `stats.ts`,
  `persistence.ts`) were consolidated into `src/util/guards.ts` (see §4).

- **L — `tsconfig.json` now enables `noUncheckedIndexedAccess`. (DONE)** This
  surfaced ~458 latent undefined-index risks, all now guarded. The codebase
  deliberately uses explicit `if (x === undefined)` guards rather than `!`
  assertions, matching its existing style.

### Checklist

- [x] Replace `as unknown as CategoriesFile` in `schema.ts` with a validated
      parse (or return `unknown` and make `validateCategories` the sole producer
      of `CategoriesFile`).
- [x] Change `validateCategories` to accept `unknown` and drop the internal
      `as { categories?: unknown }` cast.
- [x] Remove the `as Vec2[]` cast in `solver.ts` by typing the parameter.
- [x] Delete or rewrite `scripts/_inspect.ts` so it validates its JSON.
- [x] Enable `noUncheckedIndexedAccess` and fix the fallout (guards, no `!`).
- [x] Narrow `tuning.ts`'s `keyof PhysicsConfig`.
- [x] Decide whether `hueManual`/`structure` should stay optional in the model
      (`hueManual` required, `structure` stays optional).
- [x] Replace the `as Record<string, unknown>` casts in `analytics.ts` and
      `fetch.ts` with a shared `isRecord` guard.
- [x] Drop the redundant `Array.isArray` guards in `analyze.ts`.

---

## 2. Comments

Comments are a strength overall — most explain intent (e.g.
`src/game/merge.ts:87-91` on colour preference, `physics/solver.ts:27-48` on the
Gabriel graph). The issues are a few stale/incorrect ones and some prose that is
duplicated across files.

### Findings

- **M — `src/ui/wordDialog.ts:21-22` — misleading comment. (FIXED)** The doc
  said "Escape, Enter, or a click on the backdrop closes the dialog", but the
  Enter branch was dead (see §6). The branch is gone and the comment now says
  only Escape/backdrop close it.

- **M — `scripts/analytics/types.ts:284` — incorrect comment. (FIXED)** "Distinct
  client builds, newest activity first" contradicted the sort, which ordered by
  ping count. The sort now orders by newest activity (then ping count).

- **M — repeated physics prose. (FIXED)** The "position-based constraint
  relaxation over the Voronoi-neighbour graph" explanation appeared in
  `physics/config.ts`, `physics/world.ts`, and `physics/solver.ts`. The full
  explanation now lives only in `solver.ts`; the others reference it.

- **L — `src/game/types.ts:26-27` — malformed JSDoc. (FIXED)** The stray `/**`
  above the `MergeNode` doc is gone.

- **L — `src/ui/bubbleDialog.ts:233,239` — comments restated the names. (FIXED)**
  `defaultHue` was removed (see §5) and the `closestSwatch` comment is gone.

- **L — `src/render/renderer.ts:220` — unexplained magic scale. (FIXED)** Now the
  named `VIBRATION_PHASE_SCALE`.

- **L — `src/game/persistence.ts:23-42` — file doc duplicates `README.md`'s
  "Saving" section** almost point for point. Two copies will drift; keep the
  detailed version in one place. (Accepted: the file doc is the authoritative
  one; the README is the short human overview.)

- **L — `scripts/analytics/fetch.ts:28-35` — `RawPing` doc restates the
  compression contract** already documented in `mergeCompression.ts` and
  `types.ts:44-48`. (Accepted: it is the local entry point for that contract.)

- **L — `src/ui/search.ts:318-319` — magic `34` for the arrow's initial size.
  (FIXED)** Now `ARROW_INITIAL_SIZE` in `searchArrows.ts`.

### Checklist

- [x] Fix the misleading `wordDialog` comment (or remove the dead branch).
- [x] Correct the `versions` comment in `scripts/analytics/types.ts` (or the
      sort).
- [x] De-duplicate the physics explanation across `config.ts`/`world.ts`/`solver.ts`.
- [x] Remove the stray `/**` in `game/types.ts`.
- [x] Trim comments that merely restate names (`bubbleDialog.ts`, `renderer.ts`).
- [x] Decide on one home for the save-format prose: `persistence.ts` is the
      authoritative home (the README keeps only a short overview).

---

## 3. Module boundaries & file organization

The layering is mostly clean. The problems are a few oversized units, a couple
of misplaced types/helpers, and a muddled data-validation boundary.

### Findings

- **M — `src/ui/search.ts` (~530 lines) mixed five concerns. (FIXED)** Match
  orchestration (`refreshMatches`), arrow rendering/positioning, history UI,
  keyboard-shortcut dispatch, and DOM helpers. Arrows moved to
  `searchArrows.ts` and the history chips/dropdown to `searchHistoryUi.ts`,
  leaving `search.ts` as the coordinator. (`searchLayout.ts` was the precedent.)

- **M — `scripts/analytics/analyze.ts:213-767` — one ~555-line `analyze()`
  holding ~15 mutable accumulators. (FIXED)** The accumulators now live in one
  `AnalysisState` object, filled by `accumulatePings`/`accumulateBoards`/
  `accumulatePairs`, and the `Analysis` is assembled by one builder per output
  section (`buildOverview`, `buildCategoryStats`, `buildWordStats`,
  `buildSearchStats`, `buildMistakes`, `buildVersions`, `buildCategoryNames`).

- **M — `src/render/renderer.ts` reached into physics internals. (FIXED)**
  It called `this.world.getEffect(...)` and read
  `this.world.config.rejectVibrationDuration` / `mergePulseDuration`. Effects
  are now normalized to progress in `[0, 1]` by
  `PhysicsWorld.getEffectProgress()` and surfaced through `RenderState.effects`,
  so the renderer no longer takes a `PhysicsWorld` at all.

- **M — `src/physics/bounds.ts` — `Bounds` is a generic geometry type living in
  the physics layer** but imported by `render/camera.ts:3` and
  `render/renderer.ts:3`. Move it to a shared geometry module.

- **M — `src/input/pinch.ts:22-28` — `distance`/`midpoint` were generic vector
  helpers in the input layer. (FIXED)** Moved to `src/util/geometry.ts` (with
  `clamp`), so physics no longer reaches into `input/`.

- **M — `src/game/persistence.ts` (585 lines) mixed save/load, version
  migration, word-index resolution, and new-bubble placement. (FIXED)** The
  restore path (`restoreGame`/`restoreBubble`/`readSavedTexts`/`restoreStructure`/
  `addMissingWords`/`placeNewBubbles` and their helpers) now lives in
  `game/restore.ts`; `persistence.ts` keeps the save/load/tracker API and the
  save-format types.

- **L — `src/game/progress.ts:23-25` — `wordCount` was exported but never used.
  (FIXED)** Removed.

- **L — `src/main.ts:342-370` — the dev-only `win()` helper. (FIXED)** Moved to
  `src/dev/win.ts` (`winGame`), with the composition root passing the save,
  search-refresh, and completion hooks.

- **L — `src/ui/winScreen.ts` (421 lines)** bundles link rendering, timeline row
  rendering, and clipboard fallback. The pure model is already split into
  `winScreenModel.ts`; the DOM rendering could follow.

### Checklist

- [x] Split `src/ui/search.ts` into coordinator + arrows + history view
      (`searchArrows.ts`, `searchHistoryUi.ts`).
- [x] Split `scripts/analytics/analyze.ts`'s `analyze()` into per-concern builders.
- [x] Pass physics effects/durations to the renderer via `RenderState` instead
      of importing `PhysicsWorld` config (the renderer no longer takes a world).
- [x] Move the `distance`/`midpoint` helpers to a shared geometry module
      (`util/geometry.ts`). (`Bounds` still lives in `physics/bounds.ts`.)
- [x] Split `persistence.ts`'s restore path into `game/restore.ts`.
- [x] Remove `progress.ts`'s unused `wordCount`.
- [x] Move `main.ts`'s dev `win()` helper into `dev/win.ts`.

---

## 4. Redundancy & duplication

This is the largest category. Most items are small helpers copied between files;
unifying them is low-risk and high-value.

### Findings

- **M — `requireElement` is copy-pasted in 6 files. (FIXED)** It lived in
  `bubbleDialog.ts:211`, `confirmDialog.ts:118`, `hud.ts:184`, `search.ts:505`,
  `winScreen.ts:412`, and `wordDialog.ts:110`. All now import the single
  `src/ui/dom.ts` copy.

- **M — `focusableElements` is duplicated in 3 files with divergent behaviour.
  (FIXED)** `bubbleDialog`/`wordDialog` filtered `closest('[hidden]') === null`;
  `confirmDialog` did not; `wordDialog` also included `a[href]`. All three now
  use the unified `dom.ts` selector (the superset, with the `[hidden]` filter),
  fixing the latent `confirmDialog` focus-trap bug.

- **M — the focus-trap `Tab` block is copy-pasted in 3 files. (FIXED)** Now
  `trapFocus(root, event)` in `dom.ts`, called by `createModal`.

- **M — dialog scaffolding is duplicated. (FIXED)** The `previousFocus` capture,
  `close()`, backdrop `pointerdown`, and Escape handling now live in
  `createModal()` in `dom.ts`.

- **M — string-hash loop duplicated 3×. (FIXED)** `render/renderer.ts`
  `hashString`, `render/textLayout.ts` `hashUnit`, and `ui/bubbleDialog.ts`
  `defaultHue` now share `hashString` from `src/util/hash.ts` and reduce it
  themselves.

- **M — `defaultStorage()` duplicated 5×. (FIXED)** All five now call
  `getLocalStorage()` from `src/util/storage.ts` (`persistence.ts` keeps a thin
  `defaultStorage()` wrapper that falls back to its noop storage).

- **M — `isRecord` duplicated 5×. (FIXED)** It was defined in
  `data/schema.ts`, `data/validate.ts`, `analytics/stats.ts`,
  `analytics/categoryMedians.ts`, and `game/persistence.ts`, and open-coded
  inline in `scripts/analytics/fetch.ts`. All now import the single
  `src/util/guards.ts` copy.

- **M — `applyWalls` (`physics/world.ts:387-395`) duplicated `clampToBounds`
  (`physics/solver.ts:208-216`). (FIXED)** `clampToBounds` is now exported and
  `applyWalls` is gone.

- **M — `centerDistance` (`physics/world.ts:369-375`) duplicated `distance`
  (`input/pinch.ts:26-28`). (FIXED)** `distance`/`midpoint` moved to
  `src/util/geometry.ts`; `centerDistance` is gone.

- **M — `horizontalGap` vs `verticalGap` (`render/textLayout.ts:469-483`).
  (FIXED)** Collapsed into one `gapBetween`.

- **M — `findMergeTarget` (`world.ts:208-234`) and `updateOverlaps`
  (`world.ts:346-367`). (FIXED)** Both now call `forEachMergeCandidate`.

- **M — `normalizeWord` (`scripts/analytics/analyze.ts:32-34`) duplicated
  `normalizeItem` (`src/data/validate.ts:42-44`). (FIXED)** `analyze.ts` now
  imports `normalizeItem`. (Note: `game/search.ts:60` `normalizeSearchText` is
  deliberately different — NFD + diacritic stripping — and is *not* a duplicate.)

- **M — `collectLeaves` (`analyze.ts:37-44`) duplicated `structureLeaves`
  (`game/persistence.ts:472-475`). (FIXED)** `structureLeaves` moved to
  `game/mergeTree.ts`; both callers use it.

- **L — `toNumber` was defined twice. (FIXED)** Now `src/analytics/parse.ts`.

- **L — `parseMistakePair` ≈ `mistakePair`; `stringList` ≈ `stringArray`.
  (FIXED)** Consolidated into `src/analytics/parse.ts` (`toNumber`,
  `stringArray`, `mistakePair`).

- **L — `MIN_DISTANCE` (`input/pinch.ts:20`) duplicates `MIN_PINCH_DISTANCE`
  (`input/pointer.ts:23`).**

- **L — `isEditableTarget` (`ui/search.ts:516-520`) was re-implemented inline in
  `hud.ts:137-143`. (FIXED)** Both now use the shared `isEditableTarget` in
  `dom.ts` (so `hud` also handles `isContentEditable`).

- **L — `clamp`-like helpers:** `clamp` (`render/camera.ts:256`) moved to
  `src/util/geometry.ts`; `ramp` (`input/edgeScroll.ts:64`), `clampCenter`
  (`ui/searchLayout.ts:28`), and the two local `clamp`s in
  `scripts/analytics/render.ts:66,78` are deliberately different and stay.

- **L — `categoryName` lookup duplicated. (FIXED)** Now `categoryName(state, id)`
  in `src/game/lookup.ts`, used by `renderer`, `analytics`, and `progress`.

- **L — `findBubble` duplicated. (FIXED)** Now `findBubbleById(bubbles, id)` in
  `src/game/lookup.ts`, used by `merge`, `world`, `renderer`, `main`, and
  `analytics`.

- **L — backend constants duplicated. (FIXED)** Now `src/analytics/endpoint.ts`,
  shared by `analytics.ts` and `scripts/analytics/fetch.ts`.

- **L — test fixtures duplicated** (see §7): `makeCategories` ×4,
  `MemoryStorage` ×2, `bubblesOf` ×3, `makeBubble` ×4, `FakeContext` ×2,
  `makeResult`/`makeLastMatch` ×2.

### Checklist

- [x] Create `src/ui/dom.ts` with `requireElement`, `focusableElements`,
      `trapFocus`, and a `createModal` primitive; migrate all dialogs. Also moved
      `isEditableTarget`/`isButtonTarget` there and unified the focusable
      selector (fixing the `confirmDialog` divergence).
- [x] Create a shared `hashString` util; replace `hashString`/`hashUnit`/`defaultHue`.
- [x] Create a shared `getLocalStorage()`; replace all five `defaultStorage`s.
- [x] Create a shared `isRecord`; replace all five copies and the inline checks.
- [x] Export `clampToBounds` from `solver.ts` and delete `applyWalls`.
- [x] Move `distance`/`midpoint` to a shared module and delete `centerDistance`.
- [x] Collapse `horizontalGap`/`verticalGap` into one function.
- [x] Extract the shared merge-candidate loop in `world.ts`.
- [x] Import `normalizeItem` in `analyze.ts`; reuse `structureLeaves` (moved to
      `mergeTree.ts`).
- [x] Consolidate the JSON-coercion helpers (`toNumber`, `stringList`,
      `parseMistakePair`) into `src/analytics/parse.ts`.
- [x] Extract `categoryName(state, id)` and `findBubbleById(bubbles, id)` into
      `src/game/lookup.ts`.
- [x] Share the backend URL constants between client and scripts
      (`src/analytics/endpoint.ts`).

---

## 5. State management

The game uses a single mutable `GameState` plus a mutable `PhysicsWorld`. This is
pragmatic, but a few places mutate the same object from surprising directions.

### Findings

- **M — `PhysicsWorld` writes `bubble.position.x/y` on the shared `GameState`
  directly** (`world.ts:292-297` constructor, `327-333` `animate`, `341-342`
  `snapToTarget`, `393-394` `applyWalls`). The renderer and persistence read the
  same objects, so the mutation contract is implicit. Either document it
  explicitly or have the world own a position store keyed by id.

- **M — `GameState` is mutated from many places:** `tryMerge`
  (`game/merge.ts:78-108`) mutates bubbles/mistakes; `checkWin`
  (`game/win.ts:14`) sets `status`; `recordCategoryCompletions`
  (`game/completion.ts:32`) sets `categoryCompletionMerges`; `main.ts:200-204`
  mutates `bubble.label/hue/revealed`; `analytics` reads it. Acceptable for a
  game, but there is no single owner of "what changed".

- **M — `src/ui/bubbleDialog.ts:146` wrote state on open. (FIXED)**
  `if (bubble.hue === null && !isFull) emit()` fired `onChange` during
  construction, so merely *opening* the dialog ran `saves.markDirty()`,
  `saves.save(state)`, and `search?.refresh()` (`main.ts:199-211`). A read
  action had a write side effect. Applying the default hue "to the preview
  only" is not safe here: the 30s periodic autosave (`main.ts:473`) would
  persist any transient `bubble.hue` mutation anyway. The dialog now leaves an
  uncoloured group uncoloured and pre-selects no swatch, so opening it writes
  nothing.

- **M — `src/ui/winScreen.ts:85,187-195` captured stats once at construction.
  (FIXED)** `main.ts` creates the win screen once and reuses it via `show()`, so
  reopening "Results" after further play showed stale stats/timeline. The
  `stats` option is now a getter (`stats(): AnalyticsStats`) and a `render()`
  recomputes the stats and timeline on every `show()`.

- **L — `src/ui/search.ts:148-153` mirrors the DOM input value in a `query`
  variable**, then `commit()` passes both the trimmed `value` and the untrimmed
  `query` into `resolveSearchCommit` (`search.ts:246`). Two sources of truth for
  one string.

- **L — `src/ui/hud.ts:148-150` mirrors DOM text in `lastMistakes`/
  `lastCompleted`/`lastTotal`** to skip redundant writes. Deliberate, but the
  `-1` sentinels are load-bearing.

- **L — internal collections exposed by reference.** `PhysicsWorld.getOverlapIds`
  (`world.ts:102-104`) returns the internal `Set` typed `ReadonlySet`;
  `PointerController.getRenderState` (`pointer.ts:90-100`) returns the internal
  `hintIds`/`searchIds` sets. A caller could mutate them. Return copies or freeze.

- **L — `src/analytics/analytics.ts:268-271`** keeps `lastBase`/`lastOutcome`/
  `pendingPing`/`sending` as closure state. Reasonable, but the send loop
  (`flush`, `352-379`) is subtle; a short comment on the serialisation guarantee
  would help (there is one, but it is long).

### Checklist

- [x] Document or encapsulate `PhysicsWorld`'s mutation of `GameState` positions
      (documented on the class).
- [x] Stop `bubbleDialog` from writing state on open (the default hue is no
      longer applied; see the finding above).
- [x] Recompute win-screen stats in `show()` (the `stats` option is now a
      getter, and a `render()` runs on every `show()`).
- [x] Collapse `search.ts`'s `value`/`query` into one canonical value
      (`resolveSearchCommit` now takes a single query).
- [x] Return copies from `getOverlapIds`/`getRenderState`.

---

## 6. Correctness bugs & code smells

### Findings

- **H — `src/ui/search.ts:529-531` — search is permanently disabled after
  "View board". (FIXED)** `hasOpenModal()` returned
  `document.querySelector('[aria-modal="true"]') !== null`, which matched
  *hidden* elements. `winScreen.ts:237-239` `hide()` only sets
  `element.hidden = true` and never removes the node, so after the player clicked
  "View board" the win panel stayed in the DOM with `aria-modal="true"`, and
  `search.ts:447` (`if (hasOpenModal()) return`) disabled type-to-search and
  Ctrl/Cmd+F for the rest of the session. `hasOpenModal()` now skips any modal
  inside a `[hidden]` ancestor (`modal.closest('[hidden]') === null`), the same
  visibility idiom the dialogs' `focusableElements` already use. (No DOM test
  environment exists, so this is covered by inspection rather than a unit test.)

- **M — `src/ui/wordDialog.ts:77-81` — dead Enter branch. (FIXED)**
  `event.target === element` could never be true because `element` is the
  non-focusable backdrop `<div>`; keydown bubbles from the focused link. The
  branch was removed when the dialog moved onto `createModal`, and the comment
  now says only Escape/backdrop close the dialog.

- **M — `src/ui/confirmDialog.ts:30-32` — duplicate DOM ids. (FIXED)** The
  `id="confirm-dialog-title"`/`id="confirm-dialog-message"` were hard-coded, but
  two confirm dialogs can coexist (`main.ts:94` new-game and `main.ts:320`
  update-available), producing duplicate ids and a mis-resolved accessible name.
  `createConfirmDialog` now generates a unique id per instance via `uniqueId`.

- **M — `src/render/renderer.ts:213-215,332` — divide-by-zero → `"Infinity"`.**
  `vibration / this.world.config.rejectVibrationDuration` (and the pulse
  equivalent) yields `Infinity` if the duration is `0`, and
  `vibrationProgress.toFixed(3)` then renders `"Infinity"`. Guard `duration > 0`.

- **M — `src/render/renderer.ts:435,442-446` — layout cache can go stale.**
  `layoutFor` skips word ids missing from `state.words` but keys the cache on
  `bubble.wordIds.length`, so a layout built from fewer words is cached as if
  complete. Key on the resolved word list, or assert all ids resolve.

- **M — `scripts/analytics/fetch.ts:158` — `has_more === true` is too strict.**
  A backend sending `has_more: 1` is treated as `false`, silently truncating
  pagination. Coerce with `Boolean(...)` or accept `1`.

- **M — `scripts/analytics/fetch.ts:76-88` — `parseMistakePair` never returns
  `null`.** A malformed `recentMistakes` entry (`{}`) becomes an all-empty pair
  and is still counted, producing blank rows in the Mistakes table (keyed on
  `''\u0000''`). `parsePing` drops pings without a `playerId`, so the two
  parsers are inconsistent. Return `null` when both categories are empty.

- **M — `scripts/analytics/analyze.ts:691` — sort contradicts the documented
  contract.** `versions.sort((a, b) => b.pings - a.pings || …)` orders by ping
  count, but `types.ts:284` says "newest activity first". Fix one.

- **L — `scripts/analytics/analyze.ts:367-371` — mistake keys use raw category
  names** (case-sensitive) while category attribution (`382-383`) normalises.
  A config that changed a category's casing would split one confusion into two
  rows. Normalise before building the key.

- **L — `scripts/analytics/analyze.ts:154-165` — `isLaterPing`/`pingTime`
  fallbacks for unparseable dates. (FIXED)** The `orderedPings` sort now breaks
  ties (and unparseable dates, which all map to `0`) by arrival order, matching
  `isLaterPing`'s array-order fallback.

- **L — `scripts/analytics/render.ts:778-780` — dead `data-sort` read and a
  lossy sort regex.** No render path ever writes `data-sort`, so the branch
  always falls through; and `raw.replace(/[^0-9.\-]/g, '')` turns `"3 / 20"`
  into `320` and a date into its year. Emit `data-sort` for those columns.

- **L — `scripts/analytics/render.ts:254` — `categories[0]?.totalItems ?? 20`**
  uses the first category's item count as the representative "full group of N
  words". Use `REQUIRED_ITEMS_PER_CATEGORY`.

- **L — `src/input/pointer.ts:298-302` — dead drag branch in `onDoubleClick`.**
  `dblclick` fires after the second `pointerup`, which already ran
  `resetPointer` → `mode = 'idle'`, so the `if (this.mode === 'drag')` branch is
  unreachable. Remove or document.

- **L — `src/input/pointer.ts:178-182` — `hoveredId` is not cleared when a
  gesture begins**, so a stale hover ring can persist during a drag/pan/pinch.
  Clear it in `beginSinglePointer`/`beginPinch`.

- **L — `src/physics/world.ts:407-415` — `addEffect(bubbleId, pulse, vibration)`
  reverses the `BubbleEffect` field order** (`vibration`, `pulse`). Easy to
  mis-call; match the field order or take a partial `BubbleEffect`.

- **L — `src/ui/search.ts:411-419` — `partialTimer` is not cancelled on
  `commit()`/`clear()`**, so a debounced `onPartialSearch` can fire after the
  query was committed or cleared. `clearTimeout` in both.

- **L — `src/ui/winScreen.ts:237-239` — `hide()` leaves focus on a hidden
  button** and leaves the node (and its `aria-modal`) in the DOM. Return focus to
  the board and/or remove the node.

- **L — `src/ui/winScreen.ts:330` — `[yourText, medianText, completedText]
  .filter(i=>i!=='')`** uses an unspaced arrow inconsistent with the rest of the
  codebase.

- **L — `src/render/camera.ts:194` — zoom snap epsilon `0.001` is unnamed**
  while the position threshold is the named `FOCUS_SNAP_DISTANCE`.

- **L — `src/game/progress.ts:51-68` — `categoryProgress` recomputes
  `countWordsByCategory` and `largestBubbleByCategory` on every call**, and
  `recordCategoryCompletions` (`completion.ts:28-35`) calls it once per category
  in a loop. Compute the maps once and pass them in.

- **L — `src/render/renderer.ts:429` — `name !== null && name !== ''`** where
  `categoryName` never returns `null`; the `!== null` only ever guards the
  `bubble.label` branch. Branch on `bubble.revealed` explicitly.

- **L — `src/ui/winScreen.ts:268-270` — `isVisible()` is defined but never
  called** (dead API surface).

- **L — `src/render/circularText.ts:48-64,45` — unused layout fields.
  (FIXED)** `overflow`, `ringWidth`, `innerRadius`, and `CircularGlyph.fontSize`
  were never read by the renderer. The same applied to `TextLayout.width`,
  `height`, `overflow`, `fontSize` and `TextLine.itemIndex` in
  `render/textLayout.ts`. These were only kept alive by the layout tests, so the
  fields were removed and the tests rewritten to assert observable behaviour
  (glyph positions, line text/font size/position) instead.

- **L — scale notes.** `physics/solver.ts:193-206` `nudgeDuplicates` is O(n²)
  and `165-186` `isGabrielEdge` is O(n) per edge (O(n·e) overall). Fine at
  current board sizes; flag for growth.

### Checklist

- [x] Fix `hasOpenModal` so the hidden win screen no longer disables search (H).
- [x] Remove the dead Enter branch in `wordDialog` (and fix its comment).
- [x] Give `confirmDialog` unique element ids.
- [x] Guard the effect-duration divisions in `renderer.ts` (`ratio()` helper).
- [x] Fix the layout-cache key in `renderer.ts` (key on the resolved words).
- [x] Loosen `has_more` parsing (`Boolean(...)`) and make `mistakePair` reject
      empty pairs.
- [x] Reconcile the `versions` sort with its comment (now newest-activity first).
- [x] Normalise mistake keys in `analyze.ts`.
- [x] Add a date tiebreak for unparseable `receivedAt` in `analyze.ts` (ties and
      unparseable dates fall back to arrival order).
- [x] Fix the `data-sort`/sort-regex issues in `render.ts` (cells can now carry
      an explicit sort value, and the script uses it directly).
- [x] Remove the dead drag branch and clear `hoveredId` in `pointer.ts`.
- [x] Match `addEffect`'s parameter order to `BubbleEffect` (now a partial).
- [x] Cancel `partialTimer` on commit/clear; fix `winScreen.hide()` focus.
- [x] Cache the progress maps in `recordCategoryCompletions` (via
      `completedCategoryIds`).
- [x] Trim the unused layout fields in `circularText.ts`/`textLayout.ts`
      (removed; the tests now assert observable behaviour).
- [x] Remove dead API (`winScreen.isVisible`) and unused layout fields.

---

## 7. Tests

The suite is broad and uses no real timers, randomness, or network (good). The
issues are duplicated fixtures, a few weak assertions, and some `as` casts.

### Findings

- **M — duplicated fixtures across files.** `makeCategories` ×4
  (`game.test.ts:14`, `persistence.test.ts:33`, `physics.test.ts:350`,
  `analytics.test.ts:51`); `MemoryStorage`/`makeStorage` ×2
  (`analytics.test.ts:39`, `persistence.test.ts:17`); `bubblesOf` ×3
  (`game.test.ts:29`, `merge.test.ts:18`, `persistence.test.ts:48`);
  `makeBubble` ×4 (`colors.test.ts:6`, `camera.test.ts:14`, `physics.test.ts:11`,
  `layout.test.ts:6`); `FakeContext` ×2 (`textLayout.test.ts:12`,
  `circularText.test.ts:10`); `makeResult`/`makeLastMatch` ×2
  (`searchCommit.test.ts:7`, `searchFallback.test.ts:9`). Extract a
  `tests/helpers/` module.

- **M — weak assertions.**
  - `layout.test.ts:39-48` — "keeps every bubble and gives it a finite position"
    never asserts positions changed from the `{x:0,y:0}` seed, so a no-op
    `shuffleBubbles` would pass.
  - `pinch.test.ts:38-47` — "stays finite when the fingers touch" only checks
    `Number.isFinite`; the source clamps to `MIN_DISTANCE = 1`, so assert
    `toBeCloseTo(1)`.
  - `solver.test.ts:117-120` — `toBeCloseTo(…, 0)` (zero decimals) is too loose
    for a spacing test.
  - `data.test.ts:49-60` — asserts only the *types* of the result fields, which
    can only fail if the function returns the wrong type; effectively dead.
  - `colors.test.ts:44` — re-derives the expected value from the function under
    test (tautological); assert a literal.
  - `search.test.ts:116-118` — asserts `MAX_SEARCH_RESULTS === 10` (a
    change-detector), not that the limit is enforced.
  - `persistence.test.ts:218-247` — "mixes new items into the board" asserts the
    new bubble lies inside the existing bounding box, which is almost always
    true and would not catch clustering at the centre.

- **M — `as unknown as typeof fetch` double casts** in
  `categoryMedians.test.ts:71,87,94`, `updateCheck.test.ts:13,50`, and eight
  times in `analyticsDashboard.test.ts`. Confine to one typed `mockFetch` helper.

- **M — `persistence.test.ts` casts raw JSON repeatedly**
  (`saved.bubbles as Array<Record<string, unknown>>` at `:147,376,399,422,436,
  452,473,499,531`). Add one typed accessor.

- **L — non-null assertions after `toBeDefined()`** in `circularText.test.ts:48`
  and `textLayout.test.ts:112,125,151`; use explicit `if (x === undefined) throw`
  guards (as `persistence.test.ts` already does).

- **L — redundant tests.** `circularText.test.ts:72-81` repeats the inner loop of
  `:54-58`; `analyticsDashboard.test.ts:734-782` has two overlapping mistake
  tests; `game.test.ts:100-112` re-asserts seed determinism already covered in
  `layout.test.ts` and `physics.test.ts`.

- **L — `searchLayout.test.ts:68-69` hard-codes `ARROW_SPACING / 2`** (a private
  constant); assert the separation against a named value instead.

- **L — no `vitest.config.*`/setup file**, so the shared helpers above cannot be
  imported cleanly and `globals`/`environment` are unpinned.

- **L — `fatalError.test.ts:21-24` and `analytics.test.ts:253-258`** assert
  constants equal literals (change-detectors).

### Checklist

- [x] Add `tests/helpers/` with shared `makeCategories`, storage double,
      `bubblesOf`, `makeBubble`, `FakeContext`, and fetch mocks.
- [x] Strengthen the weak assertions listed above.
- [x] Replace `as unknown as typeof fetch` casts with one typed helper
      (`tests/helpers/fetch.ts`).
- [x] Add a typed `readSavedBubbles` accessor for `persistence.test.ts`.
- [x] Replace `!` assertions with explicit guards (via `must(...)`).
- [x] Merge the redundant tests; drop the change-detector tests.
- [x] Add a `vitest.config.ts`.

---

## 8. Scripts & analytics dashboard

### Findings

- **M — `scripts/_inspect.ts` was leftover scratch code. (FIXED)** It read a
  hardcoded `/tmp/pings.json`, was referenced by nothing (`package.json`, tests,
  imports), had no shebang, and cast unvalidated JSON to `Ping[]` (§1). It has
  been deleted. (Note: the claim that it was the only reason `collectLeaves` is
  exported was wrong — `tests/analyticsDashboard.test.ts` imports it too, so the
  export stays.)

- **M — `scripts/analytics/analyze.ts`'s `analyze()` mega-function** (see §3).

- **M — duplicated helpers across the client/script boundary** (see §4):
  `toNumber`, `normalizeWord`/`normalizeItem`, `collectLeaves`/`structureLeaves`,
  `parseMistakePair`/`mistakePair`, `stringList`/`stringArray`, and the backend
  URL constants.

- **M — `scripts/analytics/types.ts:284` comment vs `analyze.ts:691` sort**
  (see §6).

- **L — `scripts/analytics/render.ts:60-86` — `barRow` and `singleBarRow` each
  define an identical local `clamp`.** Hoist one `clampPercent`.

- **L — `scripts/validate-categories.ts:15,28,39` — `process.exit(1)`
  immediately after `console.error`** can truncate buffered output on some
  platforms. Use `process.exitCode = 1` and return, as
  `analytics-dashboard.ts:147` already does.

- **L — `scripts/validate-categories.ts:6-7,20` and
  `analytics-dashboard.ts:111-112` duplicate the categories.yaml read+parse.**
  Share a `loadCategories()` helper.

- **L — `fetch.ts:11,10` — `MAX_LIMIT` and `STATS_PATH` are exported but never
  imported.** Drop the `export` to shrink the API surface.

- **L — `fetch.ts:46-50` — `stringList` does not trim**, unlike the sibling
  `parseCategoryNames`/`stringArray`. Inconsistent normalisation.

- **L — `analyze.ts:17` — `PAIR_SEPARATOR` is reused for two key spaces** (word
  pairs and category-mistake keys). Rename to a neutral `KEY_SEPARATOR`.

- **L — `analyze.ts` hand-rolls get-or-create-then-`set` four times**
  (`playerAccum`, `playerTerms`, `versionAccum`, `mistakeAccum`). A small
  `getOrCreate(map, key, factory)` would remove it.

### Checklist

- [x] Delete or relocate `scripts/_inspect.ts`.
- [x] Split `analyze()` into per-concern builders (index/state, the three
      accumulation passes, and one builder per output section).
- [x] Share the parse/normalise helpers between `scripts/` and `src/`.
- [x] Reconcile the `versions` comment/sort.
- [x] Hoist the duplicated `clamp` in `render.ts` (`clampPercent`).
- [x] Use `process.exitCode` in `validate-categories.ts`.
- [x] Share the categories.yaml loader (`scripts/loadCategories.ts`); trim
      `fetch.ts`'s exports; trim `stringList` (now the shared `stringArray`).
- [x] Rename `PAIR_SEPARATOR` to the neutral `KEY_SEPARATOR`.
- [x] Add a `getOrCreate(map, key, factory)` helper for the four hand-rolled
      get-or-create-then-set sites.

---

## 9. Documentation & configuration

### Findings

- **Resolved (not an issue) — `README.md` vs `INFO.md`.** `README.md` is the
  short, human-written, authoritative doc; `INFO.md` is an intentional scratch
  file for AI agents. They serve different purposes, so the overlap is fine.
  (The README already flags `INFO.md` as AI-written and not fact-checked.)

- **M — `20X20_COMPRESSION_TASK.md` is stale.** It opens with "Status: not yet
  implemented", but `20x20_compression_task_answers.md` says "implemented" and
  supersedes it. A reader hitting the task doc first will be misled. Add a
  superseded banner or archive it.

- **L — `specs.md` has typos and an incomplete sentence.** "it's own",
  "cateogires" (×2), "natually", "they and being fully saturated", and the
  unfinished "If all 20 cateogires are filled, you". It also lists features
  (Sort, Hint, Give up) that `TASKS.md` marks unimplemented — fine for a spec,
  but the incomplete sentence is a real gap.

- **L — `.nvmrc` pins Node `26.8.2` but `.github/workflows/pages.yml:36` uses
  `node-version: lts/*`.** Local and CI can diverge. Pin the workflow to the
  `.nvmrc` value (or `node-version-file: .nvmrc`).

- **L — `vite.config.js:12-32` runs two `execSync` git commands on every build.**
  Fine, but the `-dirty` detection (`git status --porcelain`) means any
  uncommitted file (including generated ones) marks the build dirty. Acceptable;
  worth a note.

- **L — `package.json` pins unusually high tool versions** (`typescript ~7.0.2`,
  `@types/node ^26`, `vite ^8`, `vitest ^5`). Not a code issue, but verify these
  resolve in the target environment.

### Checklist

- [x] Add a superseded banner to `20X20_COMPRESSION_TASK.md`.
- [x] Fix `specs.md` typos and finish the incomplete sentence.
- [x] Align the CI Node version with `.nvmrc` (`node-version-file: '.nvmrc'`).

---

## 10. Priority summary

| Priority | Item | Where |
|---|---|---|
| **H** | Search permanently disabled after "View board" **(done)** | `ui/search.ts:529`, `ui/winScreen.ts:237` |
| M | Shared DOM helpers (`requireElement`, `focusableElements`, focus trap, modal) **(done)** | `ui/*` |
| M | Split `analyze()` mega-function **(done)** | `scripts/analytics/analyze.ts` |
| M | Split `search.ts` into coordinator + arrows + history **(done)** | `ui/search.ts` |
| M | Type hole at the YAML boundary **(done)** | `data/schema.ts:29`, `data/validate.ts:48` |
| M | Unify hash / `defaultStorage` / `clampToBounds` / `distance` **(done)** | multiple |
| M | `bubbleDialog` writes state on open **(done)** | `ui/bubbleDialog.ts:146` |
| M | Duplicate confirm-dialog ids; dead `wordDialog` Enter branch **(done)** | `ui/confirmDialog.ts`, `ui/wordDialog.ts` |
| M | `has_more` strictness; `parseMistakePair` empty pairs **(done)** | `scripts/analytics/fetch.ts` |
| M | Win-screen stats go stale on reuse **(done)** | `ui/winScreen.ts` |
| L | Weak test assertions; duplicated test fixtures **(done)** | `tests/*` |
| L | Stale/incorrect comments; `types.ts` stray `/**` **(done)** | multiple |
| L | `_inspect.ts` scratch file **(done)** | `scripts/` |

### Done

- [x] Enable `noUncheckedIndexedAccess` and fix all fallout (~458 errors) with
      explicit guards; remove the `as Vec2[]` cast in `solver.ts`. `tsc`, tests,
      and `vite build` all pass.
- [x] Close the YAML type hole: `parseCategories` returns a `RawCategoriesFile`,
      `validateCategories(unknown)` is the sole producer of validated categories,
      and `main.ts`/`analytics-dashboard.ts` consume `validation.categories`.
- [x] Replace the `as Record<string, unknown>` casts in `analytics.ts` and
      `fetch.ts` with a shared `isRecord`, consolidating the five existing copies
      into `src/util/guards.ts`.
- [x] Delete `scripts/_inspect.ts`.
- [x] Narrow `tuning.ts`'s slider key to a `TunableKey` union; make
      `Bubble.hueManual` required; drop the redundant `Array.isArray` guards in
      `analyze.ts`.
- [x] Fix the H bug: `hasOpenModal()` now ignores modals hidden by a `[hidden]`
      ancestor, so the win screen no longer disables search after "View board".
- [x] Extract `src/ui/dom.ts` (`requireElement`, `focusableElements`,
      `trapFocus`, `createModal`, `isEditableTarget`, `isButtonTarget`,
      `uniqueId`) and migrate the bubble/word/confirm dialogs plus `hud`,
      `search`, and `winScreen`. This unified the focusable selector (fixing the
      `confirmDialog` focus-trap divergence), gave confirm dialogs unique ids,
      and removed the dead `wordDialog` Enter branch.
- [x] Unify the small duplicated helpers: `hashString` (`util/hash.ts`),
      `getLocalStorage` (`util/storage.ts`), `distance`/`midpoint`/`clamp`
      (`util/geometry.ts`), `clampToBounds` (exported from `solver.ts`),
      `gapBetween` (`textLayout.ts`), the merge-candidate loop
      (`world.ts`), `normalizeItem`/`structureLeaves` reuse in `analyze.ts`,
      `categoryName`/`findBubbleById` (`game/lookup.ts`), the JSON-coercion
      helpers (`analytics/parse.ts`), and the backend constants
      (`analytics/endpoint.ts`).
- [x] Split `scripts/analytics/analyze.ts`'s ~555-line `analyze()` into a state
      object plus per-concern passes (`accumulatePings`, `accumulateBoards`,
      `accumulatePairs`) and one builder per output section.
- [x] Split `src/ui/search.ts` into a coordinator plus `searchArrows.ts`
      (edge arrows) and `searchHistoryUi.ts` (chips + dropdown).
- [x] Stop `bubbleDialog` writing state on open; recompute win-screen stats on
      every `show()`; collapse `search.ts`'s `value`/`query`; return snapshots
      from `getOverlapIds`/`getRenderState`.
- [x] Fix the remaining correctness items: `renderer` divide-by-zero and
      layout-cache key; `has_more`/empty mistake pairs; the `versions` sort;
      normalised mistake keys; `data-sort` in the dashboard; the dead
      `pointer` drag branch and stale `hoveredId`; `addEffect`'s parameter
      order; `partialTimer` cancellation; `winScreen.hide()` focus; and the
      `recordCategoryCompletions` map recomputation.
- [x] Improve the test suite: `tests/helpers/` fixtures, a typed `mockFetch`,
      `readSavedBubbles`, stronger assertions, merged/dropped redundant tests,
      and a `vitest.config.ts`.
- [x] Docs/config: superseded banner on `20X20_COMPRESSION_TASK.md`, `specs.md`
      typos and the unfinished sentence, and CI Node pinned to `.nvmrc`.
- [x] Remove the layout fields that only the tests read (`CircularTextLayout`
      `overflow`/`ringWidth`/`innerRadius`, `CircularGlyph.fontSize`,
      `TextLayout` `width`/`height`/`overflow`/`fontSize`, `TextLine.itemIndex`)
      and rewrite the layout tests to assert observable behaviour.
- [x] Surface physics effects through `RenderState.effects`
      (`PhysicsWorld.getEffectProgress`), so the renderer no longer depends on
      `PhysicsWorld`/`PhysicsConfig`.
- [x] Split `persistence.ts`'s restore path into `game/restore.ts`.
- [x] Move `main.ts`'s dev `win()` helper into `dev/win.ts`.
- [x] Add an explicit arrival-order tiebreak to `analyze.ts`'s ping ordering.
