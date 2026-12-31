import type { CategoryConfig } from '../data/schema.ts'
import { getLocalStorage } from '../util/storage.ts'
import { restoreGame } from './restore.ts'
import type { GameState, GameStatus, MergeNode } from './types.ts'

/**
 * Versioned `localStorage` persistence for the current game.
 *
 * Only player-visible state is stored: bubble membership (as item text),
 * positions, labels, colours, mistakes, status, and the start time. Words and
 * categories are rebuilt from the bundled configuration on load.
 *
 * Saves are migrated rather than rejected when the configuration changes:
 *
 * - items are matched by text, so reordering a category is harmless;
 * - removed or renamed items drop out of their groups;
 * - new items appear as fresh single bubbles mixed into the existing board.
 *
 * Renamed items are deliberately not mapped onto their replacement: the new
 * item may be a completely different thing, so the player should solve it
 * themselves.
 *
 * Only structurally corrupt saves (bad types, non-finite positions, duplicate
 * bubble ids) are rejected. The migration itself lives in `restore.ts`.
 */

export const SAVE_VERSION = 2
export const SAVE_KEY = '20by20.save'

/** Minimal storage surface, so tests can supply an in-memory implementation. */
export interface SaveStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

interface SavedBubble {
  id: string
  categoryId: string
  /** Item texts, in merge order. Version 2+. */
  words?: string[]
  /** Word ids. Version 1 only. */
  wordIds?: string[]
  x: number
  y: number
  label: string | null
  hue: number | null
  /** Whether `hue` was picked by the player. Optional; missing means false. */
  hueManual?: boolean
  revealed: boolean
  structure?: MergeNode
}

interface SavedGame {
  version: number
  savedAt: number
  mistakes: number
  status: GameStatus
  startedAt: number
  categoryCompletionMerges?: Record<string, number>
  bubbles: SavedBubble[]
}

const noopStorage: SaveStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
}

/** How often the game retries an unsaved change. */
export const SAVE_INTERVAL_MS = 30_000

/** Persist the current game. Returns `false` when storage rejects the write. */
export function saveGame(
  state: GameState,
  storage: SaveStorage = defaultStorage(),
): boolean {
  const saved: SavedGame = {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    mistakes: state.mistakes,
    status: state.status,
    startedAt: state.startedAt,
    categoryCompletionMerges: { ...state.categoryCompletionMerges },
    bubbles: state.bubbles.map((bubble) => ({
      id: bubble.id,
      categoryId: bubble.categoryId,
      words: bubble.wordIds.map(
        (wordId) => state.words.get(wordId)?.text ?? wordId,
      ),
      x: bubble.position.x,
      y: bubble.position.y,
      label: bubble.label,
      hue: bubble.hue,
      hueManual: bubble.hueManual,
      revealed: bubble.revealed,
      structure: bubble.structure,
    })),
  }

  try {
    storage.setItem(SAVE_KEY, JSON.stringify(saved))
    return true
  } catch {
    // Private mode, quota, or a disabled store: keep playing without saving.
    return false
  }
}

/**
 * Restore a saved game, or return `null` when there is no usable save.
 *
 * The save is migrated to the current configuration: words are matched by
 * text, removed or renamed items are dropped, and new items are added as
 * single bubbles. A structurally corrupt save is rejected and the caller
 * should start a new game.
 */
export function loadGame(
  categories: readonly CategoryConfig[],
  storage: SaveStorage = defaultStorage(),
): GameState | null {
  let raw: string | null
  try {
    raw = storage.getItem(SAVE_KEY)
  } catch {
    return null
  }

  if (raw === null) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }

  return restoreGame(parsed, categories)
}

/** Remove the saved game. Best-effort: storage errors are ignored. */
export function clearSave(storage: SaveStorage = defaultStorage()): void {
  try {
    storage.removeItem(SAVE_KEY)
  } catch {
    // Ignore: there is nothing else we can do.
  }
}

export interface SaveTracker {
  /** Mark the game as changed since the last successful save. */
  markDirty(): void
  /** Whether there are unsaved changes. */
  isDirty(): boolean
  /**
   * Save when dirty, or always when `force` is set.
   *
   * Returns `true` when the save was written. A failed write keeps the tracker
   * dirty so a later save can retry.
   */
  save(state: GameState, options?: { force?: boolean }): boolean
}

/**
 * Track whether the game has changed since the last save.
 *
 * Only merges mark the game dirty. Incidental movement (dragging a bubble
 * without merging) must not trigger a write, otherwise two tabs could race to
 * overwrite each other just because one was clicked.
 */
export function createSaveTracker(
  storage: SaveStorage = defaultStorage(),
): SaveTracker {
  let dirty = false

  return {
    markDirty() {
      dirty = true
    },
    isDirty() {
      return dirty
    },
    save(state, options = {}) {
      if (!dirty && options.force !== true) return false

      const written = saveGame(state, storage)
      dirty = !written
      return written
    },
  }
}

function defaultStorage(): SaveStorage {
  return getLocalStorage() ?? noopStorage
}
