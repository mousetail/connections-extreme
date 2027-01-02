import { completedCategoryIds } from './progress.ts'
import type { GameState } from './types.ts'

/**
 * Total merge attempts made so far, counting both successful merges and
 * rejected pairs (mistakes).
 *
 * Every successful merge removes exactly one bubble, so the successful count
 * is `words - bubbles` and does not need its own counter. The win screen uses
 * this as the game's time axis.
 */
export function totalMergeCount(state: GameState): number {
  const successfulMerges = Math.max(0, state.words.size - state.bubbles.length)
  return successfulMerges + state.mistakes
}

/**
 * Forget recorded completions for categories that are no longer complete.
 *
 * Adding words to the configuration can break a completed category apart
 * again. Its recorded completion then describes a board that no longer exists,
 * so it is dropped: finishing the category a second time counts as a new
 * completion, which keeps the win screen timeline honest and guarantees the
 * analytics ping that reports it. Returns the ids that were forgotten.
 */
export function pruneStaleCompletions(state: GameState): string[] {
  const completed = completedCategoryIds(state)
  const forgotten: string[] = []

  for (const categoryId of Object.keys(state.categoryCompletionMerges)) {
    if (completed.has(categoryId)) continue
    delete state.categoryCompletionMerges[categoryId]
    forgotten.push(categoryId)
  }

  return forgotten
}

/**
 * Record the merge count for every category that is complete but has no
 * recorded completion time yet.
 *
 * Call after each successful merge so the first moment a category becomes
 * complete is captured. Completions that the board has since invalidated are
 * forgotten first, so a category that was split apart by new words is recorded
 * again when it is finished a second time. Returns the ids that were recorded
 * by this call.
 */
export function recordCategoryCompletions(state: GameState): string[] {
  pruneStaleCompletions(state)

  const merges = totalMergeCount(state)
  const completed = completedCategoryIds(state)
  const recorded: string[] = []

  for (const category of state.enabledCategories) {
    if (state.categoryCompletionMerges[category.id] !== undefined) continue
    if (!completed.has(category.id)) continue

    state.categoryCompletionMerges[category.id] = merges
    recorded.push(category.id)
  }

  return recorded
}

/** The latest recorded completion merge count, or `null` when none exist. */
export function latestCompletionMerges(state: GameState): number | null {
  let latest: number | null = null

  for (const value of Object.values(state.categoryCompletionMerges)) {
    if (!Number.isFinite(value) || value < 0) continue
    if (latest === null || value > latest) latest = value
  }

  return latest
}
