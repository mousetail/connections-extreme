import type { CategoryConfig } from '../../src/data/schema.ts'
import { radiusForWordCount } from '../../src/game/constants.ts'
import { SAVE_KEY, type SaveStorage } from '../../src/game/persistence.ts'
import type { SearchResult } from '../../src/game/search.ts'
import type { Bubble, GameState } from '../../src/game/types.ts'
import type { TextMeasureContext } from '../../src/render/textLayout.ts'
import type { LastMatch } from '../../src/ui/searchFallback.ts'
import { savedBubbles } from '../support.ts'

/**
 * Build `categoryCount` enabled categories of `itemsPerCategory` generated
 * items each, named `category-N` / `item-N-M`.
 */
export function makeCategories(
  categoryCount: number,
  itemsPerCategory: number,
): CategoryConfig[] {
  return Array.from({ length: categoryCount }, (_, categoryIndex) => ({
    id: `category-${categoryIndex}`,
    name: `Category ${categoryIndex}`,
    enabled: true,
    items: Array.from(
      { length: itemsPerCategory },
      (_, itemIndex) => `item-${categoryIndex}-${itemIndex}`,
    ),
  }))
}

/** Build a single enabled category with the given items. */
export function makeCategory(items: string[]): CategoryConfig {
  return { id: 'category', name: 'Category', enabled: true, items }
}

/** Every bubble in `state` that belongs to `categoryId`. */
export function bubblesOf(state: GameState, categoryId: string): Bubble[] {
  return state.bubbles.filter((bubble) => bubble.categoryId === categoryId)
}

export interface BubbleOptions {
  id?: string
  categoryId?: string
  wordCount?: number
  wordIds?: string[]
  x?: number
  y?: number
  radius?: number
  label?: string | null
  hue?: number | null
  hueManual?: boolean
  revealed?: boolean
}

/**
 * Build a `Bubble` with sensible defaults.
 *
 * The radius defaults to the area-preserving radius for `wordCount`, and the
 * generated word ids are `${id}-word-N` so a bubble's words stay traceable.
 */
export function makeBubble(options: BubbleOptions = {}): Bubble {
  const wordCount = options.wordCount ?? 1
  const id = options.id ?? 'bubble'
  return {
    id,
    categoryId: options.categoryId ?? 'category',
    wordIds:
      options.wordIds ??
      Array.from({ length: wordCount }, (_, index) => `${id}-word-${index}`),
    position: { x: options.x ?? 0, y: options.y ?? 0 },
    radius: options.radius ?? radiusForWordCount(wordCount),
    label: options.label ?? null,
    hue: options.hue ?? null,
    hueManual: options.hueManual ?? false,
    revealed: options.revealed ?? false,
  }
}

/** A `SearchResult` whose bubble id and matched text are both `text`. */
export function makeResult(text: string): SearchResult {
  return {
    bubble: makeBubble({ id: text, wordIds: ['word'] }),
    matchedText: text,
    labelMatch: false,
  }
}

/** A `LastMatch` pairing a single result with the query that produced it. */
export function makeLastMatch(text: string, query: string): LastMatch {
  return { result: makeResult(text), query }
}

/**
 * Deterministic stand-in for a canvas context. Width scales with font size and
 * text length, which is enough to exercise the fitting logic.
 */
export class FakeContext implements TextMeasureContext {
  font = ''

  measureText(text: string): { width: number } {
    const size = Number.parseFloat(this.font) || 10
    return { width: text.length * size * 0.55 }
  }
}

/** In-memory `Storage`-like double for save, analytics, and history tests. */
export class MemoryStorage implements SaveStorage {
  private readonly data = new Map<string, string>()

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }
}

/**
 * Read the raw save object and its bubble records out of `storage`.
 *
 * The bubble records are mutable so tests can corrupt a save before reloading
 * it; `saved` is returned alongside so the whole object can be re-serialised.
 */
export function readSavedBubbles(storage: SaveStorage): {
  saved: Record<string, unknown>
  bubbles: Array<Record<string, unknown>>
} {
  const raw = storage.getItem(SAVE_KEY)
  if (raw === null) throw new Error('expected a saved game')
  const saved: Record<string, unknown> = JSON.parse(raw)
  return { saved, bubbles: savedBubbles(saved) }
}
