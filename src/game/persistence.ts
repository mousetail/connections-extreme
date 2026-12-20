import type { CategoryConfig } from '../data/schema.ts'
import { buildWords } from './createGame.ts'
import { radiusForWordCount } from './constants.ts'
import type {
  Bubble,
  Category,
  GameState,
  GameStatus,
  Word,
} from './types.ts'

/**
 * Versioned `localStorage` persistence for the current game.
 *
 * Only player-visible state is stored: bubble membership, positions, labels,
 * colours, mistakes, status, and the start time. Words and categories are
 * rebuilt from the bundled configuration on load, so item text stays in sync
 * with the config and a save that no longer matches the enabled categories is
 * rejected. Any corrupt or incompatible save falls back to a new game.
 */

export const SAVE_VERSION = 1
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
  wordIds: string[]
  x: number
  y: number
  label: string | null
  hue: number | null
  revealed: boolean
}

interface SavedGame {
  version: number
  savedAt: number
  mistakes: number
  status: GameStatus
  startedAt: number
  bubbles: SavedBubble[]
}

const noopStorage: SaveStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
}

/** Persist the current game. Best-effort: storage errors are ignored. */
export function saveGame(
  state: GameState,
  storage: SaveStorage = defaultStorage(),
): void {
  const saved: SavedGame = {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    mistakes: state.mistakes,
    status: state.status,
    startedAt: state.startedAt,
    bubbles: state.bubbles.map((bubble) => ({
      id: bubble.id,
      categoryId: bubble.categoryId,
      wordIds: [...bubble.wordIds],
      x: bubble.position.x,
      y: bubble.position.y,
      label: bubble.label,
      hue: bubble.hue,
      revealed: bubble.revealed,
    })),
  }

  try {
    storage.setItem(SAVE_KEY, JSON.stringify(saved))
  } catch {
    // Private mode, quota, or a disabled store: keep playing without saving.
  }
}

/**
 * Restore a saved game, or return `null` when there is no valid save.
 *
 * A save is valid only when it matches the current enabled categories: every
 * word must exist exactly once, each bubble's words must share its category,
 * and positions must be finite. Radius is recomputed from the word count.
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

function restoreGame(
  parsed: unknown,
  categories: readonly CategoryConfig[],
): GameState | null {
  if (!isRecord(parsed)) return null
  if (parsed.version !== SAVE_VERSION) return null
  if (!isFiniteNumber(parsed.savedAt)) return null
  if (!isNonNegativeInteger(parsed.mistakes)) return null
  if (parsed.status !== 'playing' && parsed.status !== 'won') return null
  if (!isFiniteNumber(parsed.startedAt)) return null
  if (!Array.isArray(parsed.bubbles)) return null

  const words = buildWords(categories)
  const enabledCategories: Category[] = categories
    .filter((category) => category.enabled)
    .map(({ id, name }) => ({ id, name }))

  const seenWords = new Set<string>()
  const seenBubbles = new Set<string>()
  const bubbles: Bubble[] = []

  for (const rawBubble of parsed.bubbles) {
    const bubble = restoreBubble(rawBubble, words, seenWords, seenBubbles)
    if (bubble === null) return null
    bubbles.push(bubble)
  }

  // Every configured word must appear exactly once across the bubbles.
  if (seenWords.size !== words.size) return null
  for (const wordId of words.keys()) {
    if (!seenWords.has(wordId)) return null
  }

  return {
    bubbles,
    words,
    mistakes: parsed.mistakes,
    enabledCategories,
    status: parsed.status,
    startedAt: parsed.startedAt,
  }
}

function restoreBubble(
  raw: unknown,
  words: Map<string, Word>,
  seenWords: Set<string>,
  seenBubbles: Set<string>,
): Bubble | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || raw.id === '') return null
  if (seenBubbles.has(raw.id)) return null
  if (typeof raw.categoryId !== 'string') return null
  if (!Array.isArray(raw.wordIds) || raw.wordIds.length === 0) return null
  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) return null
  if (raw.label !== null && typeof raw.label !== 'string') return null
  if (raw.hue !== null && !isFiniteNumber(raw.hue)) return null
  if (typeof raw.revealed !== 'boolean') return null

  const wordIds: string[] = []

  for (const wordId of raw.wordIds) {
    if (typeof wordId !== 'string') return null

    const word = words.get(wordId)
    if (word === undefined) return null
    if (word.categoryId !== raw.categoryId) return null
    if (seenWords.has(wordId)) return null

    seenWords.add(wordId)
    wordIds.push(wordId)
  }

  seenBubbles.add(raw.id)

  // Names and colours only apply to groups. Older saves may contain them on a
  // single word, so drop them here to keep the invariant.
  const isGroup = wordIds.length >= 2

  return {
    id: raw.id,
    categoryId: raw.categoryId,
    wordIds,
    position: { x: raw.x, y: raw.y },
    radius: radiusForWordCount(wordIds.length),
    label: isGroup ? raw.label : null,
    hue: isGroup ? raw.hue : null,
    revealed: raw.revealed,
  }
}

function defaultStorage(): SaveStorage {
  return typeof localStorage === 'undefined' ? noopStorage : localStorage
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}
