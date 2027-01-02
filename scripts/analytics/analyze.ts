import type { CategoryConfig } from '../../src/data/schema.ts'
import { normalizeItem } from '../../src/data/validate.ts'
import { toNumber } from '../../src/analytics/parse.ts'
import type { CategoryMedians } from '../../src/analytics/categoryMedians.ts'
import { structureLeaves } from '../../src/game/mergeTree.ts'
import type { MergeNode } from '../../src/game/types.ts'
import type {
  Analysis,
  CategoryNameStat,
  CategoryStat,
  MistakeStat,
  Overview,
  PairStat,
  Ping,
  PlayerStat,
  SearchStat,
  VersionStat,
  WordStat,
} from './types.ts'

const KEY_SEPARATOR = '\u0000'

/**
 * Tolerance for counting a full group as a completed category when the config
 * has changed since the player solved it.
 *
 * Merges only ever succeed within a category, so a group of `totalItems` words
 * is one category's worth of words. If that group is at least
 * `totalItems - floor(totalItems * COMPLETION_TOLERANCE)` of a category, we
 * treat it as a completion even though a few words may since have been renamed
 * or replaced. For the 20-item categories this tolerates up to 3 changed words.
 */
const COMPLETION_TOLERANCE = 0.15

/**
 * Prior strength, in pseudo-observations, for shrinking a word's difficulty
 * signals toward its category's mean. A word with `n` engaged players keeps a
 * fraction `n / (n + DIFFICULTY_PRIOR_STRENGTH)` of its deviation from the
 * category mean, so a word seen by only a few players is pulled toward the mean
 * instead of topping the ranking on noise.
 */
export const DIFFICULTY_PRIOR_STRENGTH = 5

/**
 * Minimum engaged players for a word's difficulty score to count as reliable.
 * Words below this are still scored but flagged `lowSample` and ranked after
 * the reliable ones.
 */
export const MIN_DIFFICULTY_SAMPLE = 5

/**
 * Every independent merge in a group: a pair of words that merged while neither
 * was already part of a group.
 *
 * `mergeStructures` always keeps the larger group as the base and appends the
 * smaller one, so the structure is lossless and the tree can be reconstructed
 * exactly:
 *
 * - The first two elements of a list are the pair that started the base group
 *   (the base is the biggest group, so its own root pair sits at the front).
 * - Every nested list is a group that was merged in whole, and therefore has
 *   its own root pair.
 * - A single word appended flat was never part of a group, so it contributes no
 *   pair.
 *
 * A group of `n` words therefore yields one independent merge per sub-group
 * that was ever merged in as a unit (a group built purely by absorbing single
 * words yields exactly one).
 */
export function independentMergePairs(node: MergeNode): [string, string][] {
  if (typeof node === 'string') return []

  const pairs: [string, string][] = []
  const first = node[0]
  const second = node[1]
  if (typeof first === 'string' && typeof second === 'string') {
    pairs.push([first, second])
  }

  for (const child of node) {
    if (typeof child !== 'string') {
      pairs.push(...independentMergePairs(child))
    }
  }

  return pairs
}

function pairKey(a: string, b: string): string {
  const [x, y] = a <= b ? [a, b] : [b, a]
  return `${x}${KEY_SEPARATOR}${y}`
}

function addPair(
  map: Map<string, PairStat>,
  a: string,
  b: string,
): void {
  const key = pairKey(normalizeItem(a), normalizeItem(b))
  const entry = map.get(key)
  if (entry === undefined) {
    map.set(key, { a, b, players: 1 })
  } else {
    entry.players += 1
  }
}

function addToSet<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const set = map.get(key)
  if (set === undefined) {
    map.set(key, new Set([value]))
  } else {
    set.add(value)
  }
}

/** The value for `key`, creating and storing it with `create` when absent. */
function getOrCreate<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  const existing = map.get(key)
  if (existing !== undefined) return existing
  const value = create()
  map.set(key, value)
  return value
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0
  let sum = 0
  for (const value of values) sum += value
  return sum / values.length
}

function dateRange(values: readonly string[]): {
  first: string | null
  last: string | null
} {
  let firstTime = Number.POSITIVE_INFINITY
  let lastTime = Number.NEGATIVE_INFINITY
  let first: string | null = null
  let last: string | null = null

  for (const value of values) {
    const time = Date.parse(value)
    if (Number.isNaN(time)) continue
    if (time < firstTime) {
      firstTime = time
      first = value
    }
    if (time > lastTime) {
      lastTime = time
      last = value
    }
  }

  return { first, last }
}

/**
 * Whether `candidate` is at least as recent as `current`.
 *
 * Pings arrive oldest-first, so when timestamps are missing or unparseable we
 * fall back to array order (the later ping wins).
 */
function isLaterPing(candidate: Ping, current: Ping): boolean {
  const candidateTime = Date.parse(candidate.receivedAt)
  const currentTime = Date.parse(current.receivedAt)
  if (Number.isNaN(candidateTime) || Number.isNaN(currentTime)) return true
  return candidateTime >= currentTime
}

/** A ping's received time as a sortable number; unparseable dates sort first. */
function pingTime(receivedAt: string): number {
  const time = Date.parse(receivedAt)
  return Number.isNaN(time) ? 0 : time
}

interface WordAccum {
  /** Engaged players: merged a word of the category, or confused this word. */
  players: number
  mergeCount: number
  sumSize: number
  maxSize: number
  mergedSumSize: number
  mergedCount: number
  mistakePlayers: number
  mistakeDenominator: number
  leftOutCount: number
}

interface CategoryAccum {
  /** Engaged players: merged a word of the category, or confused it. */
  players: number
  mergedPlayers: number
  completions: number
  almostCompletions: number
  sumLargest: number
  maxLargest: number
  mistakePlayers: number
  mistakeDenominator: number
}

interface MistakeAccum {
  a: string
  b: string
  players: Set<string>
  occurrences: number
}

interface VersionAccum {
  pings: number
  players: Set<string>
  dates: string[]
}

/**
 * The mutable accumulators shared by the analysis passes.
 *
 * `analyze` builds this once, runs the passes over it, then reads the finished
 * aggregates out of it. Keeping them in one object avoids threading a dozen
 * maps through every pass.
 */
interface AnalysisState {
  enabled: readonly CategoryConfig[]
  wordToCategory: Map<string, string>
  wordDisplay: Map<string, string>
  categoryItems: Map<string, string[]>
  categoryIdToName: Map<string, string>
  wordAccum: Map<string, WordAccum>
  categoryAccum: Map<string, CategoryAccum>
  coOccurrence: Map<string, PairStat>
  independentMerges: Map<string, PairStat>
  mistakeAccum: Map<string, MistakeAccum>
  playerAccum: Map<string, PlayerStat>
  playerTerms: Map<string, Set<string>>
  termDisplay: Map<string, string>
  searchOccurrences: Map<string, number>
  versionAccum: Map<string, VersionAccum>
  mistakeReporters: Set<string>
  playerMistakeCategories: Map<string, Set<string>>
  playerMistakeWords: Map<string, Set<string>>
  latestPingByPlayer: Map<string, Ping>
  totalMerges: number
  totalMergedWords: number
  latestGroupTotal: number
}

export interface AnalyzeOptions {
  pings: readonly Ping[]
  categories: readonly CategoryConfig[]
  generatedAt: string
  /**
   * Median solve times from the backend's category-medians endpoint. `null` or
   * omitted when the endpoint could not be reached, in which case the dashboard
   * simply shows no solve times.
   */
  medians?: CategoryMedians | null
}

/**
 * Turn a list of raw pings into the aggregate statistics the dashboard shows.
 *
 * Board statistics (categories and words) are **per player**, using each
 * player's latest board. A player who pings many times would otherwise
 * dominate every average, and a player who gives up early would drag down
 * categories they never touched. To avoid the latter, a category is only
 * counted for a player who engaged with it (merged one of its words or made a
 * rejected merge involving it), and a word is only counted for a player who
 * merged a word of its category or confused that specific word.
 *
 * Mistake statistics come from the `recentMistakes` window newer clients send.
 * Because older pings omit the field, mistake rates are computed only over
 * players whose client reports mistakes.
 */
export function analyze({
  pings,
  categories,
  generatedAt,
  medians = null,
}: AnalyzeOptions): Analysis {
  const state = createAnalysisState(
    categories.filter((category) => category.enabled),
    pings,
  )

  accumulatePings(state, pings)
  accumulateBoards(state)
  accumulatePairs(state)

  const players = buildPlayers(state)

  return {
    generatedAt,
    overview: buildOverview(state, pings, players),
    categories: buildCategoryStats(state, medians),
    words: buildWordStats(state),
    pairs: {
      coOccurrence: sortPairs(state.coOccurrence),
      independentMerges: sortPairs(state.independentMerges),
    },
    searches: buildSearchStats(state),
    categoryNames: buildCategoryNames(pings, state.enabled),
    mistakes: buildMistakes(state),
    versions: buildVersions(state),
    players,
  }
}

/** Build the word/category index and the empty accumulators. */
function createAnalysisState(
  enabled: readonly CategoryConfig[],
  pings: readonly Ping[],
): AnalysisState {
  const wordToCategory = new Map<string, string>()
  const wordDisplay = new Map<string, string>()
  const categoryItems = new Map<string, string[]>()
  const categoryIdToName = new Map<string, string>()

  for (const category of enabled) {
    categoryItems.set(category.id, category.items)
    categoryIdToName.set(category.id, category.name)
    for (const item of category.items) {
      const key = normalizeItem(item)
      wordToCategory.set(key, category.id)
      wordDisplay.set(key, item)
    }
  }

  const wordAccum = new Map<string, WordAccum>()
  for (const key of wordToCategory.keys()) {
    wordAccum.set(key, {
      players: 0,
      mergeCount: 0,
      sumSize: 0,
      maxSize: 0,
      mergedSumSize: 0,
      mergedCount: 0,
      mistakePlayers: 0,
      mistakeDenominator: 0,
      leftOutCount: 0,
    })
  }

  const categoryAccum = new Map<string, CategoryAccum>()
  for (const category of enabled) {
    categoryAccum.set(category.id, {
      players: 0,
      mergedPlayers: 0,
      completions: 0,
      almostCompletions: 0,
      sumLargest: 0,
      maxLargest: 0,
      mistakePlayers: 0,
      mistakeDenominator: 0,
    })
  }

  return {
    enabled,
    wordToCategory,
    wordDisplay,
    categoryItems,
    categoryIdToName,
    wordAccum,
    categoryAccum,
    coOccurrence: new Map(),
    independentMerges: new Map(),
    mistakeAccum: new Map(),
    playerAccum: new Map(),
    playerTerms: new Map(),
    termDisplay: new Map(),
    searchOccurrences: new Map(),
    versionAccum: new Map(),
    mistakeReporters: new Set(),
    playerMistakeCategories: new Map(),
    playerMistakeWords: new Map(),
    latestPingByPlayer: latestPingsByPlayer(pings),
    totalMerges: 0,
    totalMergedWords: 0,
    latestGroupTotal: 0,
  }
}

/** Each player's most recent ping, which carries their current board. */
function latestPingsByPlayer(pings: readonly Ping[]): Map<string, Ping> {
  const latest = new Map<string, Ping>()
  for (const ping of pings) {
    const current = latest.get(ping.playerId)
    if (current === undefined || isLaterPing(ping, current)) {
      latest.set(ping.playerId, ping)
    }
  }
  return latest
}

/** Accumulate per-player counters, search terms, mistakes, and versions. */
function accumulatePings(state: AnalysisState, pings: readonly Ping[]): void {
  for (const ping of pings) {
    for (const group of ping.merges) {
      const leaves = structureLeaves(group)
      state.totalMerges += 1
      state.totalMergedWords += leaves.length
    }

    const player = getOrCreate(state.playerAccum, ping.playerId, () => ({
      playerId: ping.playerId,
      pings: 0,
      mistakes: 0,
      drags: 0,
      searches: 0,
      partialSearches: 0,
      customCategoryNames: 0,
      centerUses: 0,
      shuffleUses: 0,
      duckduckgoLookups: 0,
      wikipediaLookups: 0,
      colorChanges: 0,
    }))
    player.pings += 1
    player.mistakes = Math.max(player.mistakes, toNumber(ping.mistakes))
    player.drags = Math.max(player.drags, toNumber(ping.dragsWithoutMerge))
    player.searches = Math.max(player.searches, toNumber(ping.searches))
    player.partialSearches = Math.max(
      player.partialSearches,
      toNumber(ping.partialSearches),
    )
    player.customCategoryNames = Math.max(
      player.customCategoryNames,
      toNumber(ping.customCategoryNames),
    )
    player.centerUses = Math.max(player.centerUses, toNumber(ping.centerUses))
    player.shuffleUses = Math.max(player.shuffleUses, toNumber(ping.shuffleUses))
    player.duckduckgoLookups = Math.max(
      player.duckduckgoLookups,
      toNumber(ping.duckduckgoLookups),
    )
    player.wikipediaLookups = Math.max(
      player.wikipediaLookups,
      toNumber(ping.wikipediaLookups),
    )
    player.colorChanges = Math.max(
      player.colorChanges,
      toNumber(ping.colorChanges),
    )

    const terms = getOrCreate(state.playerTerms, ping.playerId, () => new Set<string>())
    for (const raw of ping.recentSearches) {
      const trimmed = raw.trim()
      if (trimmed === '') continue
      const key = normalizeItem(trimmed)
      if (!state.termDisplay.has(key)) state.termDisplay.set(key, trimmed)
      terms.add(key)
      state.searchOccurrences.set(key, (state.searchOccurrences.get(key) ?? 0) + 1)
    }

    if (ping.reportsMistakes) state.mistakeReporters.add(ping.playerId)

    for (const mistake of ping.recentMistakes) {
      // The client reports category ids, so the pair is already canonical; sort
      // it so a confusion counts the same whichever bubble was dragged.
      const draggedId = mistake.draggedCategory
      const targetId = mistake.targetCategory
      const [a, b] =
        draggedId <= targetId ? [draggedId, targetId] : [targetId, draggedId]
      const key = pairKey(draggedId, targetId)
      const entry = getOrCreate(state.mistakeAccum, key, () => ({
        a: state.categoryIdToName.get(a) ?? a,
        b: state.categoryIdToName.get(b) ?? b,
        players: new Set<string>(),
        occurrences: 0,
      }))
      entry.players.add(ping.playerId)
      entry.occurrences += 1

      if (state.categoryIdToName.has(draggedId)) {
        addToSet(state.playerMistakeCategories, ping.playerId, draggedId)
      }
      if (state.categoryIdToName.has(targetId)) {
        addToSet(state.playerMistakeCategories, ping.playerId, targetId)
      }
      for (const word of [...mistake.draggedWords, ...mistake.targetWords]) {
        const wordKey = normalizeItem(word)
        if (state.wordToCategory.has(wordKey)) {
          addToSet(state.playerMistakeWords, ping.playerId, wordKey)
        }
      }
    }

    const commit = ping.gitCommit ?? 'unknown'
    const version = getOrCreate(state.versionAccum, commit, () => ({
      pings: 0,
      players: new Set<string>(),
      dates: [],
    }))
    version.pings += 1
    version.players.add(ping.playerId)
    if (ping.receivedAt !== '') version.dates.push(ping.receivedAt)
  }
}

/**
 * Accumulate category and word statistics from each player's latest board.
 *
 * Per-player mistake attribution is accumulated across all of a player's pings
 * (each ping reports only the mistakes since the previous one).
 */
function accumulateBoards(state: AnalysisState): void {
  for (const ping of state.latestPingByPlayer.values()) {
    const playerId = ping.playerId
    const groups = ping.merges
    state.latestGroupTotal += groups.length

    const reports = state.mistakeReporters.has(playerId)
    const mistakeCategories = state.playerMistakeCategories.get(playerId) ?? new Set<string>()
    const mistakeWords = state.playerMistakeWords.get(playerId) ?? new Set<string>()

    const groupSizes = new Map<string, number>()
    const mergedCategories = new Set<string>()
    const largestByCategory = new Map<string, number>()
    const largestLeavesByCategory = new Map<string, Set<string>>()
    const fullOverlapByCategory = new Map<string, number>()

    for (const group of groups) {
      const leaves = structureLeaves(group)
      const size = leaves.length

      for (const leaf of leaves) {
        const key = normalizeItem(leaf)
        if (size > (groupSizes.get(key) ?? 0)) groupSizes.set(key, size)
      }

      const counts = new Map<string, number>()
      for (const leaf of leaves) {
        const categoryId = state.wordToCategory.get(normalizeItem(leaf))
        if (categoryId !== undefined) {
          counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1)
        }
      }

      for (const [categoryId, count] of counts) {
        if (count > (largestByCategory.get(categoryId) ?? 0)) {
          largestByCategory.set(categoryId, count)
          const leavesOfCategory = new Set<string>()
          for (const leaf of leaves) {
            const key = normalizeItem(leaf)
            if (state.wordToCategory.get(key) === categoryId) leavesOfCategory.add(key)
          }
          largestLeavesByCategory.set(categoryId, leavesOfCategory)
        }
        const total = state.categoryItems.get(categoryId)?.length ?? 0
        if (size >= total && count > (fullOverlapByCategory.get(categoryId) ?? 0)) {
          fullOverlapByCategory.set(categoryId, count)
        }
      }

      if (size >= 2) {
        for (const leaf of leaves) {
          const categoryId = state.wordToCategory.get(normalizeItem(leaf))
          if (categoryId !== undefined) mergedCategories.add(categoryId)
        }
      }
    }

    for (const category of state.enabled) {
      const categoryId = category.id
      const merged = mergedCategories.has(categoryId)
      const confused = mistakeCategories.has(categoryId)
      if (!merged && !confused) continue

      const accum = state.categoryAccum.get(categoryId)
      if (accum === undefined) continue

      accum.players += 1
      if (confused) accum.mistakePlayers += 1
      if (reports) accum.mistakeDenominator += 1

      if (!merged) continue

      accum.mergedPlayers += 1
      const largest = largestByCategory.get(categoryId) ?? 0
      accum.sumLargest += largest
      if (largest > accum.maxLargest) accum.maxLargest = largest

      const total = category.items.length
      if (total === 0) continue

      const slack = Math.floor(total * COMPLETION_TOLERANCE)
      const fullOverlap = fullOverlapByCategory.get(categoryId) ?? 0
      const completed = fullOverlap >= total - slack
      if (completed) accum.completions += 1
      if (completed || largest >= total - 1) accum.almostCompletions += 1

      // The single missing word when the player is one short of the category.
      if (largest === total - 1) {
        const leaves = largestLeavesByCategory.get(categoryId)
        if (leaves !== undefined) {
          const missing = category.items
            .map((item) => normalizeItem(item))
            .filter((key) => !leaves.has(key))
          const missingKey = missing.length === 1 ? missing[0] : undefined
          // Only a word the player left unmerged counts as "left out"; a
          // word merged into a different group is not the last one unsolved.
          if (missingKey !== undefined && (groupSizes.get(missingKey) ?? 1) < 2) {
            const word = state.wordAccum.get(missingKey)
            if (word !== undefined) word.leftOutCount += 1
          }
        }
      }
    }

    for (const [key, accum] of state.wordAccum) {
      const categoryId = state.wordToCategory.get(key)
      if (categoryId === undefined) continue
      const merged = mergedCategories.has(categoryId)
      const confused = mistakeWords.has(key)
      if (!merged && !confused) continue

      accum.players += 1
      if (confused) accum.mistakePlayers += 1
      if (reports) accum.mistakeDenominator += 1

      if (!merged) continue

      const size = groupSizes.get(key) ?? 1
      accum.sumSize += size
      if (size > accum.maxSize) accum.maxSize = size
      if (size >= 2) {
        accum.mergeCount += 1
        accum.mergedSumSize += size
        accum.mergedCount += 1
      }
    }
  }
}

/** Count co-occurring and independent word pairs once per player. */
function accumulatePairs(state: AnalysisState): void {
  for (const ping of state.latestPingByPlayer.values()) {
    const groups = Array.isArray(ping.merges) ? ping.merges : []
    for (const group of groups) {
      const leaves = structureLeaves(group)
      for (let i = 0; i < leaves.length; i += 1) {
        const a = leaves[i]
        if (a === undefined) continue
        for (let j = i + 1; j < leaves.length; j += 1) {
          const b = leaves[j]
          if (b === undefined) continue
          addPair(state.coOccurrence, a, b)
        }
      }
      for (const [a, b] of independentMergePairs(group)) {
        addPair(state.independentMerges, a, b)
      }
    }
  }
}

function buildPlayers(state: AnalysisState): PlayerStat[] {
  const players = [...state.playerAccum.values()]
  players.sort((a, b) => b.pings - a.pings || b.mistakes - a.mistakes)
  return players
}

function buildOverview(
  state: AnalysisState,
  pings: readonly Ping[],
  players: readonly PlayerStat[],
): Overview {
  const range = dateRange(pings.map((ping) => ping.receivedAt))
  const totalPings = pings.length

  return {
    totalPings,
    uniquePlayers: state.playerAccum.size,
    firstPing: range.first,
    lastPing: range.last,
    avgMistakes: mean(players.map((player) => player.mistakes)),
    avgDrags: mean(players.map((player) => player.drags)),
    avgSearches: mean(players.map((player) => player.searches)),
    avgPartialSearches: mean(players.map((player) => player.partialSearches)),
    avgCustomCategoryNames: mean(
      players.map((player) => player.customCategoryNames),
    ),
    avgCenterUses: mean(players.map((player) => player.centerUses)),
    avgShuffleUses: mean(players.map((player) => player.shuffleUses)),
    avgDuckDuckGoLookups: mean(
      players.map((player) => player.duckduckgoLookups),
    ),
    avgWikipediaLookups: mean(
      players.map((player) => player.wikipediaLookups),
    ),
    avgColorChanges: mean(players.map((player) => player.colorChanges)),
    avgMergesPerPing: totalPings > 0 ? state.totalMerges / totalPings : 0,
    avgMergesPerPlayer:
      state.latestPingByPlayer.size > 0
        ? state.latestGroupTotal / state.latestPingByPlayer.size
        : 0,
    avgPingsPerPlayer:
      state.playerAccum.size > 0 ? totalPings / state.playerAccum.size : 0,
    totalMerges: state.totalMerges,
    totalMergedWords: state.totalMergedWords,
  }
}

function buildCategoryStats(
  state: AnalysisState,
  medians: CategoryMedians | null,
): CategoryStat[] {
  const stats: CategoryStat[] = state.enabled.map((category) => {
    const accum = state.categoryAccum.get(category.id)
    const engagedPlayers = accum?.players ?? 0
    const mergedPlayers = accum?.mergedPlayers ?? 0
    const completions = accum?.completions ?? 0
    const almostCompletions = accum?.almostCompletions ?? 0
    const sumLargest = accum?.sumLargest ?? 0
    const mistakePlayers = accum?.mistakePlayers ?? 0
    const mistakeDenominator = accum?.mistakeDenominator ?? 0
    const solveTime = medians?.[category.id] ?? null
    return {
      id: category.id,
      name: category.name,
      totalItems: category.items.length,
      players: engagedPlayers,
      mergedPlayers,
      completions,
      completionRate: mergedPlayers > 0 ? completions / mergedPlayers : 0,
      almostCompletions,
      almostRate: mergedPlayers > 0 ? almostCompletions / mergedPlayers : 0,
      mergeRate: engagedPlayers > 0 ? mergedPlayers / engagedPlayers : 0,
      avgLargestGroup: mergedPlayers > 0 ? sumLargest / mergedPlayers : 0,
      maxLargestGroup: accum?.maxLargest ?? 0,
      mistakePlayers,
      mistakeDenominator,
      mistakeRate:
        mistakeDenominator > 0 ? mistakePlayers / mistakeDenominator : 0,
      solveTime,
    }
  })
  // Hardest first: the median solve time is the difficulty measure, so it leads.
  // Categories the backend has no median for sort last.
  stats.sort(
    (a, b) =>
      (b.solveTime?.medianMerges ?? -1) - (a.solveTime?.medianMerges ?? -1) ||
      b.completionRate - a.completionRate ||
      b.almostRate - a.almostRate ||
      b.avgLargestGroup - a.avgLargestGroup ||
      a.name.localeCompare(b.name),
  )
  return stats
}

/**
 * Standardize one signal across a category's words, shrinking each word's
 * deviation toward the category mean by its sample size.
 *
 * Returns a z-score per word. The z-score is `(value - mean) / std`, scaled by
 * `n / (n + DIFFICULTY_PRIOR_STRENGTH)` so a word seen by few players is pulled
 * toward the mean. When every word has the same value there is no spread to
 * compare against, so every z-score is 0.
 */
function standardizeSignal(
  words: readonly WordStat[],
  value: (word: WordStat) => number,
  sample: (word: WordStat) => number,
): Map<WordStat, number> {
  const raw = words.map(value)
  const mean = raw.reduce((sum, v) => sum + v, 0) / raw.length
  const variance = raw.reduce((sum, v) => sum + (v - mean) ** 2, 0) / raw.length
  const std = Math.sqrt(variance)

  const scores = new Map<WordStat, number>()
  for (const word of words) {
    if (std === 0) {
      scores.set(word, 0)
      continue
    }
    const n = sample(word)
    scores.set(
      word,
      ((value(word) - mean) / std) * (n / (n + DIFFICULTY_PRIOR_STRENGTH)),
    )
  }
  return scores
}

/**
 * Score every word's difficulty as the sum of three category-standardized,
 * sample-shrunk signals: left-out rate, mistake rate, and the inverse merge
 * rate. Higher is harder.
 *
 * Each signal is z-scored within the word's category, so a word is judged
 * against its own category's peers and the category's overall difficulty
 * cancels out. Each z-score is then shrunk toward the category mean by the
 * word's sample size, so a word seen by only a few players cannot top the
 * ranking on noise. Words no player engaged with carry no signal and stay 0.
 */
function applyDifficultyScores(stats: WordStat[]): void {
  const byCategory = new Map<string, WordStat[]>()
  for (const word of stats) {
    const group = byCategory.get(word.categoryId)
    if (group === undefined) byCategory.set(word.categoryId, [word])
    else group.push(word)
  }

  for (const group of byCategory.values()) {
    // Only words with data define the category baseline; a word nobody engaged
    // with must not skew the mean.
    const scored = group.filter((word) => word.players > 0)
    if (scored.length < 2) continue

    const leftOut = standardizeSignal(scored, (w) => w.leftOutRate, (w) => w.players)
    const mistake = standardizeSignal(
      scored,
      (w) => w.mistakeRate,
      (w) => w.mistakeDenominator,
    )
    const inverseMerge = standardizeSignal(
      scored,
      (w) => 1 - w.mergeRate,
      (w) => w.players,
    )
    for (const word of scored) {
      word.difficulty =
        (leftOut.get(word) ?? 0) +
        (mistake.get(word) ?? 0) +
        (inverseMerge.get(word) ?? 0)
    }
  }
}

function buildWordStats(state: AnalysisState): WordStat[] {
  const stats: WordStat[] = [...state.wordAccum.entries()].map(([key, accum]) => ({
    text: state.wordDisplay.get(key) ?? key,
    categoryId: state.wordToCategory.get(key) ?? '',
    players: accum.players,
    mergeCount: accum.mergeCount,
    mergeRate: accum.players > 0 ? accum.mergeCount / accum.players : 0,
    avgGroupSize: accum.players > 0 ? accum.sumSize / accum.players : 0,
    avgGroupSizeWhenMerged:
      accum.mergedCount > 0 ? accum.mergedSumSize / accum.mergedCount : 0,
    maxGroupSize: accum.maxSize,
    mistakePlayers: accum.mistakePlayers,
    mistakeDenominator: accum.mistakeDenominator,
    mistakeRate:
      accum.mistakeDenominator > 0
        ? accum.mistakePlayers / accum.mistakeDenominator
        : 0,
    leftOutCount: accum.leftOutCount,
    leftOutRate: accum.players > 0 ? accum.leftOutCount / accum.players : 0,
    difficulty: 0,
    lowSample: accum.players < MIN_DIFFICULTY_SAMPLE,
  }))
  applyDifficultyScores(stats)
  // Easiest first. Words no player engaged with carry no difficulty signal, so
  // they sort after every scored word rather than to the top on a score of 0.
  stats.sort(
    (a, b) =>
      Number(a.players === 0) - Number(b.players === 0) ||
      a.difficulty - b.difficulty ||
      b.mergeRate - a.mergeRate ||
      a.text.localeCompare(b.text),
  )
  return stats
}

function buildSearchStats(state: AnalysisState): SearchStat[] {
  const stats: SearchStat[] = [...state.termDisplay.entries()].map(([key, term]) => {
    let playersCount = 0
    for (const terms of state.playerTerms.values()) {
      if (terms.has(key)) playersCount += 1
    }
    return {
      term,
      players: playersCount,
      occurrences: state.searchOccurrences.get(key) ?? 0,
    }
  })
  stats.sort(
    (a, b) =>
      b.players - a.players ||
      b.occurrences - a.occurrences ||
      a.term.localeCompare(b.term),
  )
  return stats
}

function buildMistakes(state: AnalysisState): MistakeStat[] {
  const mistakes: MistakeStat[] = [...state.mistakeAccum.values()].map((entry) => ({
    a: entry.a,
    b: entry.b,
    players: entry.players.size,
    occurrences: entry.occurrences,
  }))
  mistakes.sort(
    (a, b) =>
      b.players - a.players ||
      b.occurrences - a.occurrences ||
      a.a.localeCompare(b.a) ||
      a.b.localeCompare(b.b),
  )
  return mistakes
}

function buildVersions(state: AnalysisState): VersionStat[] {
  const versions: VersionStat[] = [...state.versionAccum.entries()].map(
    ([commit, accum]) => {
      const range = dateRange(accum.dates)
      return {
        commit,
        pings: accum.pings,
        players: accum.players.size,
        firstPing: range.first,
        lastPing: range.last,
      }
    },
  )
  versions.sort(
    (a, b) =>
      pingTime(b.lastPing ?? '') - pingTime(a.lastPing ?? '') ||
      b.pings - a.pings ||
      a.commit.localeCompare(b.commit),
  )
  return versions
}

/**
 * Reconstruct each player's current custom category names.
 *
 * Custom names are reported only when they change, so merge each player's pings
 * in receivedAt order (a later ping overrides an earlier one).
 */
function buildCategoryNames(
  pings: readonly Ping[],
  enabled: readonly CategoryConfig[],
): CategoryNameStat[] {
  const playerCategoryNames = new Map<string, Map<string, string[]>>()
  // Sort by received time, breaking ties (and unparseable dates, which all map
  // to 0) by arrival order, since pings arrive oldest-first.
  const orderedPings = pings
    .map((ping, index) => ({ ping, index }))
    .sort(
      (a, b) =>
        pingTime(a.ping.receivedAt) - pingTime(b.ping.receivedAt) ||
        a.index - b.index,
    )
    .map((entry) => entry.ping)
  for (const ping of orderedPings) {
    const entries = Object.entries(ping.categoryNames)
    if (entries.length === 0) continue

    let perPlayer = playerCategoryNames.get(ping.playerId)
    if (perPlayer === undefined) {
      perPlayer = new Map()
      playerCategoryNames.set(ping.playerId, perPlayer)
    }
    for (const [categoryId, value] of entries) {
      perPlayer.set(categoryId, typeof value === 'string' ? [value] : value)
    }
  }

  // categoryId -> custom name -> distinct players who chose it.
  const categoryNamePlayers = new Map<string, Map<string, Set<string>>>()
  for (const [playerId, perPlayer] of playerCategoryNames) {
    for (const [categoryId, names] of perPlayer) {
      for (const name of names) {
        let nameMap = categoryNamePlayers.get(categoryId)
        if (nameMap === undefined) {
          nameMap = new Map()
          categoryNamePlayers.set(categoryId, nameMap)
        }
        addToSet(nameMap, name, playerId)
      }
    }
  }

  const stats: CategoryNameStat[] = []
  for (const category of enabled) {
    const nameMap = categoryNamePlayers.get(category.id)
    if (nameMap === undefined) continue

    const names = [...nameMap.entries()]
      .map(([name, players]) => ({ name, players: players.size }))
      .sort((a, b) => b.players - a.players || a.name.localeCompare(b.name))
    if (names.length === 0) continue

    stats.push({ id: category.id, name: category.name, names })
  }
  const namedPlayers = (stat: CategoryNameStat): number =>
    stat.names.reduce((sum, entry) => sum + entry.players, 0)
  stats.sort(
    (a, b) => namedPlayers(b) - namedPlayers(a) || a.name.localeCompare(b.name),
  )
  return stats
}

function sortPairs(map: Map<string, PairStat>): PairStat[] {
  return [...map.values()].sort(
    (a, b) =>
      b.players - a.players ||
      a.a.localeCompare(b.a) ||
      a.b.localeCompare(b.b),
  )
}
