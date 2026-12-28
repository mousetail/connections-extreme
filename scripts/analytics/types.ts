import type { MistakePair } from '../../src/analytics/types.ts'
import type { MergeNode } from '../../src/game/types.ts'

/**
 * A single gameplay ping as returned by `GET /20x20-stats`.
 *
 * The counters (`mistakes`, `dragsWithoutMerge`, `searches`) are cumulative for
 * the player at the moment the ping was sent, so the latest ping from a player
 * carries their highest values.
 */
export interface Ping {
  playerId: string
  mistakes: number
  dragsWithoutMerge: number
  searches: number
  recentSearches: string[]
  /**
   * Rejected merges the client had not reported yet when it sent this ping,
   * newest first and capped by the client. Unlike the counters, this is a
   * window since the player's previous ping, not a cumulative total.
   */
  recentMistakes: MistakePair[]
  /** Every group of 2+ words on the board when the ping was sent. */
  merges: MergeNode[][]
  receivedAt: string
  /** Git commit the client was built from, when it reported one. */
  gitCommit?: string
}

export interface Overview {
  totalPings: number
  uniquePlayers: number
  firstPing: string | null
  lastPing: string | null
  /** Mean, across players, of their highest mistake count. */
  avgMistakes: number
  /** Mean, across players, of their highest drag-without-merge count. */
  avgDrags: number
  /** Mean, across players, of their highest search count. */
  avgSearches: number
  /** Mean number of merged groups visible per ping. */
  avgMergesPerPing: number
  avgPingsPerPlayer: number
  /** Total number of merged groups observed across all pings. */
  totalMerges: number
  /** Total number of words that appeared inside a merged group. */
  totalMergedWords: number
}

export interface CategoryStat {
  id: string
  name: string
  /** Number of items in the category (always 20 for a valid config). */
  totalItems: number
  /**
   * Pings where the category was completed: either all of its current words sat
   * in a single group, or a full group of `totalItems` words was overwhelmingly
   * this category (so a solve survives words being renamed or replaced).
   */
  completions: number
  completionRate: number
  /**
   * Pings where the category was completed or reached one word short of the
   * current config. A tiebreaker when few players finish a category outright.
   */
  almostCompletions: number
  almostRate: number
  /** Pings where at least one of the category's words was merged. */
  mergeRate: number
  /** Mean size of the largest group containing this category's words. */
  avgLargestGroup: number
  /** Largest number of this category's words ever seen in a single group. */
  maxLargestGroup: number
}

export interface WordStat {
  text: string
  categoryId: string
  /** Pings where the word appeared inside a group of 2+. */
  mergeCount: number
  mergeRate: number
  /** Mean group size across all pings; an unmerged word counts as size 1. */
  avgGroupSize: number
  /** Mean group size across only the pings where the word was merged. */
  avgGroupSizeWhenMerged: number
  maxGroupSize: number
}

export interface PairStat {
  a: string
  b: string
  /**
   * Number of distinct players who produced this pair, counted once per player
   * (from their latest board) so a player who pings many times does not inflate
   * the count.
   */
  players: number
}

export interface SearchStat {
  term: string
  /** Number of distinct players who searched this term. */
  players: number
  /** Raw occurrences across all pings (inflated by repeat pings). */
  occurrences: number
}

/**
 * A pair of categories that players tried to merge. The two categories are
 * unordered: a mistake is the same confusion whichever bubble was dragged.
 */
export interface MistakeStat {
  /** One of the two confused categories. */
  a: string
  /** The other confused category. */
  b: string
  /** Number of distinct players who made this mistake. */
  players: number
  /** Raw occurrences across all pings (inflated by repeat pings). */
  occurrences: number
}

export interface PlayerStat {
  playerId: string
  pings: number
  mistakes: number
  drags: number
  searches: number
}

/** A distinct client build seen in the pings. */
export interface VersionStat {
  /** Git commit the client was built from, or `"unknown"` when not reported. */
  commit: string
  pings: number
  /** Number of distinct players who reported this build. */
  players: number
  firstPing: string | null
  lastPing: string | null
}

export interface Analysis {
  generatedAt: string
  overview: Overview
  categories: CategoryStat[]
  words: WordStat[]
  pairs: {
    /** Pairs of words that appear together in the same group. */
    coOccurrence: PairStat[]
    /**
     * Pairs of words that merged while neither was already part of a group.
     * Reconstructed exactly from the merge tree (one per sub-group merged in
     * whole), so this is not a best-effort approximation.
     */
    independentMerges: PairStat[]
  }
  searches: SearchStat[]
  /** Category pairs that players tried to merge, most confused first. */
  mistakes: MistakeStat[]
  players: PlayerStat[]
  /** Distinct client builds, newest activity first. */
  versions: VersionStat[]
}
