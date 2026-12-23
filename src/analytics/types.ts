import type { MergeNode } from '../game/types.ts'

/** Per-player, per-game counters kept in `localStorage`. */
export interface AnalyticsStats {
  /** Randomly generated id that identifies this browser. */
  playerId: string
  /** Drag gestures that ended without a successful merge. */
  dragsWithoutMerge: number
  /** Committed searches (Enter or a history chip). */
  searches: number
  /** The three most recent committed searches, newest first. */
  recentSearches: string[]
}

/** The body sent to the analytics endpoint. */
export interface AnalyticsPayload {
  playerId: string
  mistakes: number
  dragsWithoutMerge: number
  searches: number
  recentSearches: string[]
  /** Every group of 2+ words, as nested merge lists. */
  merges: MergeNode[][]
  /** Git commit the client was built from, to correlate config versions. */
  gitCommit: string
}
