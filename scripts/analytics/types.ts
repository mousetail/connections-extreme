import type { CategoryMedian } from '../../src/analytics/categoryMedians.ts'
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
   * Custom names currently applied to each changed category's groups, keyed by
   * category id. A single named group is a string; several disjoint groups of
   * the same category are an array. Only categories changed since the player's
   * previous ping are present.
   */
  categoryNames: Record<string, string | string[]>
  recentSearches: string[]
  /**
   * Rejected merges the client had not reported yet when it sent this ping,
   * newest first and capped by the client. Unlike the counters, this is a
   * window since the player's previous ping, not a cumulative total.
   */
  recentMistakes: MistakePair[]
  /**
   * Every group of 2+ words on the board when the ping was sent. The client may
   * have compressed these against its previous ping; `fetchAllPings` expands
   * them again before analysis, so this is always the full board.
   */
  merges: MergeNode[][]
  /**
   * Whether the client reported the `recentMistakes` field at all. Newer
   * clients always send it (even when empty); older pings omit it entirely.
   * Used to keep mistake rates from being diluted by clients that cannot
   * report mistakes.
   */
  reportsMistakes: boolean
  receivedAt: string
  /** Git commit the client was built from, when it reported one. */
  gitCommit?: string
  /**
   * The cursor the backend stored this ping at: the start byte offset of its
   * line. Used to resolve another ping's `mergeBaseCursor`. Absent on pings
   * stored before the backend reported cursors.
   */
  cursor?: string
  /**
   * The cursor of the ping this ping's `merges` were compressed against, when
   * the client compressed them. Resolved against `cursor` so two tabs sharing a
   * player id do not corrupt the board. Absent when the merges were sent in
   * full.
   */
  mergeBaseCursor?: string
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
  /** Mean, across players, of their highest partial-search count. */
  avgPartialSearches: number
  /** Mean, across players, of their highest custom-name count. */
  avgCustomCategoryNames: number
  /** Mean, across players, of their highest center-control count. */
  avgCenterUses: number
  /** Mean, across players, of their highest shuffle-control count. */
  avgShuffleUses: number
  /** Mean, across players, of their highest DuckDuckGo lookup count. */
  avgDuckDuckGoLookups: number
  /** Mean, across players, of their highest Wikipedia lookup count. */
  avgWikipediaLookups: number
  /** Mean, across players, of their highest colour-change count. */
  avgColorChanges: number
  /** Mean number of merged groups visible per ping. */
  avgMergesPerPing: number
  /**
   * Mean number of merged groups on each player's latest board. Unlike
   * `avgMergesPerPing`, this is not inflated by players who ping often.
   */
  avgMergesPerPlayer: number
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
   * Players who engaged with the category: merged at least one of its words, or
   * made a rejected merge involving it. Players who gave up before touching the
   * category are excluded, so they do not drag its rates down.
   */
  players: number
  /** Players who merged at least one of the category's words. */
  mergedPlayers: number
  /**
   * Players whose latest board completed the category: either all of its
   * current words sat in a single group, or a full group of `totalItems` words
   * was overwhelmingly this category (so a solve survives words being renamed
   * or replaced).
   */
  completions: number
  /** `completions / mergedPlayers`. */
  completionRate: number
  /**
   * Players whose latest board completed the category or reached one word
   * short of the current config. A tiebreaker when few players finish a
   * category outright.
   */
  almostCompletions: number
  /** `almostCompletions / mergedPlayers`. */
  almostRate: number
  /** `mergedPlayers / players`: share of engaged players who merged a word. */
  mergeRate: number
  /** Mean size of the largest group containing this category's words. */
  avgLargestGroup: number
  /** Largest number of this category's words ever seen in a single group. */
  maxLargestGroup: number
  /** Players who made a rejected merge involving this category. */
  mistakePlayers: number
  /**
   * Engaged players whose client reports mistakes. The denominator of
   * `mistakeRate`; exposed so small samples are visible.
   */
  mistakeDenominator: number
  /** `mistakePlayers / mistakeDenominator`. */
  mistakeRate: number
  /**
   * Median solve time reported by the backend's
   * `GET /20x20-stats/category-medians` endpoint, or `null` when the endpoint
   * was unavailable or nobody has completed the category.
   */
  solveTime: CategoryMedian | null
}

export interface WordStat {
  text: string
  categoryId: string
  /**
   * Players who engaged with the word: merged at least one word of its
   * category, or confused this specific word. Players who never touched the
   * category are excluded.
   */
  players: number
  /** Players who merged this word into a group of 2+. */
  mergeCount: number
  /** `mergeCount / players`. */
  mergeRate: number
  /** Mean group size across engaged players; an unmerged word counts as 1. */
  avgGroupSize: number
  /** Mean group size across only the players who merged the word. */
  avgGroupSizeWhenMerged: number
  maxGroupSize: number
  /** Players who had this word in a rejected merge. */
  mistakePlayers: number
  /** Engaged players whose client reports mistakes (the rate's denominator). */
  mistakeDenominator: number
  /** `mistakePlayers / mistakeDenominator`. */
  mistakeRate: number
  /**
   * Times this word was the single missing word when a player had all but one
   * of its category's words in one group. A direct signal for the hardest word
   * in a category.
   */
  leftOutCount: number
  /** `leftOutCount / players`. */
  leftOutRate: number
  /**
   * Composite difficulty score: the sum of three category-standardized,
   * sample-shrunk signals — left-out rate, mistake rate, and the inverse merge
   * rate. Higher is harder. Each signal is z-scored within the word's category,
   * so a word is judged against its own category's peers and the category's
   * overall difficulty cancels out, then shrunk toward the category mean by
   * sample size, so a word seen by few players cannot top the ranking on noise.
   * `0` when the word has no data or its category has no spread to compare
   * against.
   */
  difficulty: number
  /**
   * Whether the word has fewer than the minimum engaged players for its
   * difficulty score to be reliable. Low-sample words still carry a score but
   * rank after the reliable ones.
   */
  lowSample: boolean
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

/** A custom name players gave a category's groups. */
export interface CategoryNameStat {
  id: string
  name: string
  /** Distinct custom names players gave this category, most popular first. */
  names: { name: string; players: number }[]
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
  partialSearches: number
  customCategoryNames: number
  centerUses: number
  shuffleUses: number
  duckduckgoLookups: number
  wikipediaLookups: number
  colorChanges: number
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
  /** Custom names players gave each category, most named first. */
  categoryNames: CategoryNameStat[]
  /** Category pairs that players tried to merge, most confused first. */
  mistakes: MistakeStat[]
  players: PlayerStat[]
  /** Distinct client builds, newest activity first. */
  versions: VersionStat[]
}
