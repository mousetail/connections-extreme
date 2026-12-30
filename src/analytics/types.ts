import type { CompressedMergeNode } from './mergeCompression.ts'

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
  /** Groups the player gave a custom name (or renamed) in the edit dialog. */
  customCategoryNames: number
  /** Times the player used the "center" view control. */
  centerUses: number
  /** Times the player used the "shuffle" view control. */
  shuffleUses: number
  /** Times the player opened a DuckDuckGo lookup for a word. */
  duckduckgoLookups: number
  /** Times the player opened a Wikipedia lookup for a word. */
  wikipediaLookups: number
  /** Times the player changed a group's colour. */
  colorChanges: number
  /**
   * Category ids whose custom names changed since the last ping. Only these are
   * reported, so the payload stays small.
   */
  changedCategoryIds: string[]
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
  /** Groups the player gave a custom name (or renamed). */
  customCategoryNames: number
  /** Times the player used the "center" view control. */
  centerUses: number
  /** Times the player used the "shuffle" view control. */
  shuffleUses: number
  /** Times the player opened a DuckDuckGo lookup for a word. */
  duckduckgoLookups: number
  /** Times the player opened a Wikipedia lookup for a word. */
  wikipediaLookups: number
  /** Times the player changed a group's colour. */
  colorChanges: number
  /**
   * Custom names currently applied to the groups of each changed category,
   * keyed by category id. A single named group maps to a string; several
   * disjoint groups of the same category map to an array. A category whose name
   * was cleared maps to an empty array.
   */
  categoryNames: Record<string, string | string[]>
  recentSearches: string[]
  /** Rejected merges since the last ping, newest first and capped. */
  recentMistakes: MistakePair[]
  /**
   * Every group of 2+ words, as nested merge lists. Compressed against the
   * player's previous ping when possible: a number refers to a group of that
   * ping and is splatted back on read (see `mergeCompression.ts`). Sent
   * uncompressed after a failed ping so the backend can rebuild the table.
   */
  merges: CompressedMergeNode[][]
  /**
   * The cursor the backend stored the ping these merges are compressed against
   * at, when known. Lets the dashboard pick the exact base ping even when the
   * same player id is active in several tabs, where "the previous ping by
   * player id" could belong to another tab. Absent when the merges are sent
   * uncompressed.
   */
  mergeBaseCursor?: string
  /** Git commit the client was built from, to correlate config versions. */
  gitCommit: string
}
