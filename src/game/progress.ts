import type { Bubble, GameState } from './types.ts'

export interface CategoryProgress {
  categoryId: string
  name: string
  /** Words in the largest bubble of this category. */
  filled: number
  /** Total words belonging to this category. */
  total: number
  complete: boolean
}

export interface GameProgress {
  mistakes: number
  completedCategories: number
  totalCategories: number
  completedWords: number
  totalWords: number
  complete: boolean
}

/** Number of words in a bubble. */
export function wordCount(bubble: Bubble): number {
  return bubble.wordIds.length
}

/** Count the words belonging to each category. */
export function countWordsByCategory(state: GameState): Map<string, number> {
  const counts = new Map<string, number>()

  for (const word of state.words.values()) {
    counts.set(word.categoryId, (counts.get(word.categoryId) ?? 0) + 1)
  }

  return counts
}

/** Size of the largest bubble for each category. */
export function largestBubbleByCategory(state: GameState): Map<string, number> {
  const sizes = new Map<string, number>()

  for (const bubble of state.bubbles) {
    const current = sizes.get(bubble.categoryId) ?? 0
    sizes.set(bubble.categoryId, Math.max(current, bubble.wordIds.length))
  }

  return sizes
}

/** Progress for a single category. */
export function categoryProgress(
  state: GameState,
  categoryId: string,
): CategoryProgress {
  const category = state.enabledCategories.find(
    (candidate) => candidate.id === categoryId,
  )
  const total = countWordsByCategory(state).get(categoryId) ?? 0
  const filled = largestBubbleByCategory(state).get(categoryId) ?? 0

  return {
    categoryId,
    name: category?.name ?? categoryId,
    filled,
    total,
    complete: total > 0 && filled === total,
  }
}

/**
 * HUD-facing progress snapshot.
 *
 * A category counts as complete when a single bubble contains every word in
 * that category. `completedWords` counts words that belong to completed
 * categories, so it reaches `totalWords` when the game is won.
 */
export function getProgress(state: GameState): GameProgress {
  const totals = countWordsByCategory(state)
  const sizes = largestBubbleByCategory(state)

  let completedCategories = 0
  let completedWords = 0

  for (const category of state.enabledCategories) {
    const total = totals.get(category.id) ?? 0
    const filled = sizes.get(category.id) ?? 0

    if (total > 0 && filled === total) {
      completedCategories += 1
      completedWords += total
    }
  }

  const totalCategories = state.enabledCategories.length

  return {
    mistakes: state.mistakes,
    completedCategories,
    totalCategories,
    completedWords,
    totalWords: state.words.size,
    complete: totalCategories > 0 && completedCategories === totalCategories,
  }
}

/**
 * Ids of categories whose every word sits in a single bubble.
 *
 * A completed category is always exactly one bubble, so a category id in this
 * set identifies the bubble that holds it. Callers that need to test many
 * bubbles at once (the renderer, the physics overlap pass) should compute this
 * once rather than calling `categoryProgress` per bubble.
 */
export function completedCategoryIds(state: GameState): Set<string> {
  const totals = countWordsByCategory(state)
  const sizes = largestBubbleByCategory(state)
  const ids = new Set<string>()

  for (const category of state.enabledCategories) {
    const total = totals.get(category.id) ?? 0
    const filled = sizes.get(category.id) ?? 0
    if (total > 0 && filled === total) ids.add(category.id)
  }

  return ids
}
