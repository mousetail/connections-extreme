import type { MergeNode } from '../game/types.ts'

/**
 * A rejected merge: the player tried to combine two bubbles from different
 * categories. Recorded so the dashboard can see which categories get confused.
 */
export interface MistakePair {
  /** Category name of the dragged bubble. */
  draggedCategory: string
  /** Category name of the target bubble. */
  targetCategory: string
  /** Words in the dragged bubble, in merge order. */
  draggedWords: string[]
  /** Words in the target bubble, in merge order. */
  targetWords: string[]
}

/** Per-player, per-game counters kept in `localStorage`. */
export interface AnalyticsStats {
  /** Randomly generated id that identifies this browser. */
  playerId: string
  /** Drag gestures that ended without a successful merge. */
  dragsWithoutMerge: number
  /** Committed searches (Enter or a history chip). */
  searches: number
  /**
   * Debounced queries typed in the search box, whether or not they were later
   * committed. Counts a pause in typing, not every keystroke.
   */
  partialSearches: number
  /** The three most recent committed searches, newest first. */
  recentSearches: string[]
  /**
   * Rejected merges since the last ping, newest first and capped. Cleared once
   * a ping is sent, so each ping carries only the mistakes it has not reported.
   */
  recentMistakes: MistakePair[]
}

/** The body sent to the analytics endpoint. */
export interface AnalyticsPayload {
  playerId: string
  mistakes: number
  dragsWithoutMerge: number
  searches: number
  /** Debounced queries typed in the search box, whether or not committed. */
  partialSearches: number
  recentSearches: string[]
  /** Rejected merges since the last ping, newest first and capped. */
  recentMistakes: MistakePair[]
  /** Every group of 2+ words, as nested merge lists. */
  merges: MergeNode[][]
  /** Git commit the client was built from, to correlate config versions. */
  gitCommit: string
}
