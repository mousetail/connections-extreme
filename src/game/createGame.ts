import type { CategoryConfig } from '../data/schema.ts'
import { radiusForWordCount } from './constants.ts'
import { shuffleBubbles } from './layout.ts'
import { mulberry32 } from './random.ts'
import type { Bubble, Category, GameState, Word } from './types.ts'

export interface CreateGameOptions {
  /** Category configuration; disabled categories are ignored. */
  categories: readonly CategoryConfig[]
  /** Seed for a reproducible layout. Omit for a random layout. */
  seed?: number
  /** Clock value for `startedAt`; defaults to `Date.now()`. */
  now?: number
}

/**
 * Build the initial game: one bubble per word in every enabled category.
 *
 * Word and bubble ids are stable (`word-<categoryId>-<index>` and
 * `bubble-<wordId>`), so tests and saved games can refer to them reliably.
 *
 * Bubbles are shuffled before positions are assigned so words from the same
 * category are not clustered together and give the answer away.
 */
export function createGame(options: CreateGameOptions): GameState {
  const enabled = options.categories.filter((category) => category.enabled)
  const random =
    options.seed === undefined ? Math.random : mulberry32(options.seed)

  const enabledCategories: Category[] = enabled.map(({ id, name }) => ({
    id,
    name,
  }))
  const words = buildWords(options.categories)
  const bubbles: Bubble[] = []

  for (const word of words.values()) {
    bubbles.push({
      id: `bubble-${word.id}`,
      categoryId: word.categoryId,
      wordIds: [word.id],
      position: { x: 0, y: 0 },
      radius: radiusForWordCount(1),
      label: null,
      hue: null,
      hueManual: false,
      revealed: false,
      structure: word.text,
    })
  }

  shuffleBubbles(bubbles, random)

  return {
    bubbles,
    words,
    mistakes: 0,
    enabledCategories,
    status: 'playing',
    startedAt: options.now ?? Date.now(),
    categoryCompletionMerges: {},
  }
}

/**
 * Build the word map for every enabled category.
 *
 * Word ids are stable (`word-<categoryId>-<index>`), so a saved game can be
 * validated against the current configuration by rebuilding this map.
 */
export function buildWords(
  categories: readonly CategoryConfig[],
): Map<string, Word> {
  const words = new Map<string, Word>()

  for (const category of categories) {
    if (!category.enabled) continue

    category.items.forEach((text, itemIndex) => {
      const wordId = `word-${category.id}-${itemIndex}`
      words.set(wordId, { id: wordId, text, categoryId: category.id })
    })
  }

  return words
}


