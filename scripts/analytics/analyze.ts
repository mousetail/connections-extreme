import type { CategoryConfig } from '../../src/data/schema.ts'
import type { MergeNode } from '../../src/game/types.ts'
import type {
  Analysis,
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

const PAIR_SEPARATOR = '\u0000'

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

/** Normalize a word for matching between the config and the pings. */
export function normalizeWord(text: string): string {
  return text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Flatten a merge structure into its word leaves, in order. */
export function collectLeaves(node: MergeNode, out: string[] = []): string[] {
  if (typeof node === 'string') {
    out.push(node)
  } else {
    for (const child of node) collectLeaves(child, out)
  }
  return out
}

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
  return `${x}${PAIR_SEPARATOR}${y}`
}

function addPair(
  map: Map<string, PairStat>,
  a: string,
  b: string,
): void {
  const key = pairKey(normalizeWord(a), normalizeWord(b))
  const entry = map.get(key)
  if (entry === undefined) {
    map.set(key, { a, b, players: 1 })
  } else {
    entry.players += 1
  }
}

function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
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

interface WordAccum {
  mergeCount: number
  sumSize: number
  maxSize: number
  mergedSumSize: number
  mergedCount: number
}

interface CategoryAccum {
  completions: number
  almostCompletions: number
  mergePings: number
  sumLargest: number
  maxLargest: number
}

export interface AnalyzeOptions {
  pings: readonly Ping[]
  categories: readonly CategoryConfig[]
  generatedAt: string
}

/**
 * Turn a list of raw pings into the aggregate statistics the dashboard shows.
 *
 * Every ping is a snapshot of a board, so the analysis treats each ping as one
 * observation: a word is "merged" in a ping when it appears inside a group of
 * 2+, and a category is "complete" in a ping when all of its words sit in a
 * single group.
 */
export function analyze({ pings, categories, generatedAt }: AnalyzeOptions): Analysis {
  const enabled = categories.filter((category) => category.enabled)
  const totalPings = pings.length

  const wordToCategory = new Map<string, string>()
  const wordDisplay = new Map<string, string>()
  const categoryItems = new Map<string, string[]>()

  for (const category of enabled) {
    categoryItems.set(category.id, category.items)
    for (const item of category.items) {
      const key = normalizeWord(item)
      wordToCategory.set(key, category.id)
      wordDisplay.set(key, item)
    }
  }

  const wordAccum = new Map<string, WordAccum>()
  for (const key of wordToCategory.keys()) {
    wordAccum.set(key, {
      mergeCount: 0,
      sumSize: 0,
      maxSize: 0,
      mergedSumSize: 0,
      mergedCount: 0,
    })
  }

  const categoryAccum = new Map<string, CategoryAccum>()
  for (const category of enabled) {
    categoryAccum.set(category.id, {
      completions: 0,
      almostCompletions: 0,
      mergePings: 0,
      sumLargest: 0,
      maxLargest: 0,
    })
  }

  const coOccurrence = new Map<string, PairStat>()
  const independentMerges = new Map<string, PairStat>()

  const mistakeAccum = new Map<
    string,
    { a: string; b: string; players: Set<string>; occurrences: number }
  >()

  const playerAccum = new Map<string, PlayerStat>()
  const playerTerms = new Map<string, Set<string>>()
  const termDisplay = new Map<string, string>()
  const searchOccurrences = new Map<string, number>()
  const versionAccum = new Map<
    string,
    { pings: number; players: Set<string>; dates: string[] }
  >()

  let totalMerges = 0
  let totalMergedWords = 0

  // Pair counts are per player, not per ping: a player who pings many times
  // would otherwise dominate every pair they have ever made. Each player
  // contributes only their latest board.
  const latestPingByPlayer = new Map<string, Ping>()
  for (const ping of pings) {
    const current = latestPingByPlayer.get(ping.playerId)
    if (current === undefined || isLaterPing(ping, current)) {
      latestPingByPlayer.set(ping.playerId, ping)
    }
  }

  for (const ping of pings) {
    const groups = Array.isArray(ping.merges) ? ping.merges : []

    const groupSizes = new Map<string, number>()
    for (const group of groups) {
      const leaves = collectLeaves(group)
      totalMerges += 1
      totalMergedWords += leaves.length
      const size = leaves.length
      for (const leaf of leaves) {
        const key = normalizeWord(leaf)
        if (size > (groupSizes.get(key) ?? 0)) groupSizes.set(key, size)
      }
    }

    for (const [key, accum] of wordAccum) {
      const size = groupSizes.get(key) ?? 1
      accum.sumSize += size
      if (size > accum.maxSize) accum.maxSize = size
      if (size >= 2) {
        accum.mergeCount += 1
        accum.mergedSumSize += size
        accum.mergedCount += 1
      }
    }

    const largestByCategory = new Map<string, number>()
    const fullOverlapByCategory = new Map<string, number>()
    for (const group of groups) {
      const leaves = collectLeaves(group)
      const size = leaves.length
      const counts = new Map<string, number>()
      for (const leaf of leaves) {
        const categoryId = wordToCategory.get(normalizeWord(leaf))
        if (categoryId !== undefined) {
          counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1)
        }
      }
      for (const [categoryId, count] of counts) {
        if (count > (largestByCategory.get(categoryId) ?? 0)) {
          largestByCategory.set(categoryId, count)
        }
        const total = categoryItems.get(categoryId)?.length ?? 0
        if (size >= total && count > (fullOverlapByCategory.get(categoryId) ?? 0)) {
          fullOverlapByCategory.set(categoryId, count)
        }
      }
    }

    for (const [categoryId, accum] of categoryAccum) {
      const largest = largestByCategory.get(categoryId) ?? 0
      accum.sumLargest += largest
      if (largest > accum.maxLargest) accum.maxLargest = largest
      if (largest >= 1) accum.mergePings += 1

      const total = categoryItems.get(categoryId)?.length ?? 0
      if (total === 0) continue

      const slack = Math.floor(total * COMPLETION_TOLERANCE)
      const fullOverlap = fullOverlapByCategory.get(categoryId) ?? 0
      const completed = fullOverlap >= total - slack
      if (completed) accum.completions += 1
      if (completed || largest >= total - 1) accum.almostCompletions += 1
    }

    const player = playerAccum.get(ping.playerId) ?? {
      playerId: ping.playerId,
      pings: 0,
      mistakes: 0,
      drags: 0,
      searches: 0,
    }
    player.pings += 1
    player.mistakes = Math.max(player.mistakes, toNumber(ping.mistakes))
    player.drags = Math.max(player.drags, toNumber(ping.dragsWithoutMerge))
    player.searches = Math.max(player.searches, toNumber(ping.searches))
    playerAccum.set(ping.playerId, player)

    const terms = playerTerms.get(ping.playerId) ?? new Set<string>()
    const recent = Array.isArray(ping.recentSearches) ? ping.recentSearches : []
    for (const raw of recent) {
      if (typeof raw !== 'string') continue
      const trimmed = raw.trim()
      if (trimmed === '') continue
      const key = normalizeWord(trimmed)
      if (!termDisplay.has(key)) termDisplay.set(key, trimmed)
      terms.add(key)
      searchOccurrences.set(key, (searchOccurrences.get(key) ?? 0) + 1)
    }
    playerTerms.set(ping.playerId, terms)

    const recentMistakes = Array.isArray(ping.recentMistakes)
      ? ping.recentMistakes
      : []
    for (const mistake of recentMistakes) {
      const [a, b] =
        mistake.draggedCategory <= mistake.targetCategory
          ? [mistake.draggedCategory, mistake.targetCategory]
          : [mistake.targetCategory, mistake.draggedCategory]
      const key = `${a}${PAIR_SEPARATOR}${b}`
      const entry = mistakeAccum.get(key) ?? {
        a,
        b,
        players: new Set<string>(),
        occurrences: 0,
      }
      entry.players.add(ping.playerId)
      entry.occurrences += 1
      mistakeAccum.set(key, entry)
    }

    const commit = ping.gitCommit ?? 'unknown'
    const version = versionAccum.get(commit) ?? {
      pings: 0,
      players: new Set<string>(),
      dates: [],
    }
    version.pings += 1
    version.players.add(ping.playerId)
    if (ping.receivedAt !== '') version.dates.push(ping.receivedAt)
    versionAccum.set(commit, version)
  }

  // Count pairs once per player, using each player's latest board.
  for (const ping of latestPingByPlayer.values()) {
    const groups = Array.isArray(ping.merges) ? ping.merges : []
    for (const group of groups) {
      const leaves = collectLeaves(group)
      for (let i = 0; i < leaves.length; i += 1) {
        for (let j = i + 1; j < leaves.length; j += 1) {
          addPair(coOccurrence, leaves[i], leaves[j])
        }
      }
      for (const [a, b] of independentMergePairs(group)) {
        addPair(independentMerges, a, b)
      }
    }
  }

  const players: PlayerStat[] = [...playerAccum.values()]
  players.sort((a, b) => b.pings - a.pings || b.mistakes - a.mistakes)

  const range = dateRange(pings.map((ping) => ping.receivedAt))

  const overview: Overview = {
    totalPings,
    uniquePlayers: playerAccum.size,
    firstPing: range.first,
    lastPing: range.last,
    avgMistakes: mean(players.map((player) => player.mistakes)),
    avgDrags: mean(players.map((player) => player.drags)),
    avgSearches: mean(players.map((player) => player.searches)),
    avgMergesPerPing: totalPings > 0 ? totalMerges / totalPings : 0,
    avgPingsPerPlayer: playerAccum.size > 0 ? totalPings / playerAccum.size : 0,
    totalMerges,
    totalMergedWords,
  }

  const categoryStats: CategoryStat[] = enabled.map((category) => {
    const accum = categoryAccum.get(category.id)
    const completions = accum?.completions ?? 0
    const almostCompletions = accum?.almostCompletions ?? 0
    const mergePings = accum?.mergePings ?? 0
    const sumLargest = accum?.sumLargest ?? 0
    return {
      id: category.id,
      name: category.name,
      totalItems: category.items.length,
      completions,
      completionRate: totalPings > 0 ? completions / totalPings : 0,
      almostCompletions,
      almostRate: totalPings > 0 ? almostCompletions / totalPings : 0,
      mergeRate: totalPings > 0 ? mergePings / totalPings : 0,
      avgLargestGroup: totalPings > 0 ? sumLargest / totalPings : 0,
      maxLargestGroup: accum?.maxLargest ?? 0,
    }
  })
  categoryStats.sort(
    (a, b) =>
      b.completionRate - a.completionRate ||
      b.almostRate - a.almostRate ||
      b.avgLargestGroup - a.avgLargestGroup ||
      a.name.localeCompare(b.name),
  )

  const wordStats: WordStat[] = [...wordAccum.entries()].map(([key, accum]) => ({
    text: wordDisplay.get(key) ?? key,
    categoryId: wordToCategory.get(key) ?? '',
    mergeCount: accum.mergeCount,
    mergeRate: totalPings > 0 ? accum.mergeCount / totalPings : 0,
    avgGroupSize: totalPings > 0 ? accum.sumSize / totalPings : 0,
    avgGroupSizeWhenMerged:
      accum.mergedCount > 0 ? accum.mergedSumSize / accum.mergedCount : 0,
    maxGroupSize: accum.maxSize,
  }))
  wordStats.sort(
    (a, b) =>
      b.avgGroupSize - a.avgGroupSize ||
      b.mergeRate - a.mergeRate ||
      a.text.localeCompare(b.text),
  )

  const searchStats: SearchStat[] = [...termDisplay.entries()].map(([key, term]) => {
    let playersCount = 0
    for (const terms of playerTerms.values()) {
      if (terms.has(key)) playersCount += 1
    }
    return {
      term,
      players: playersCount,
      occurrences: searchOccurrences.get(key) ?? 0,
    }
  })
  searchStats.sort(
    (a, b) => b.players - a.players || b.occurrences - a.occurrences || a.term.localeCompare(b.term),
  )

  const mistakes: MistakeStat[] = [...mistakeAccum.values()].map((entry) => ({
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

  const versions: VersionStat[] = [...versionAccum.entries()].map(([commit, accum]) => {
    const range = dateRange(accum.dates)
    return {
      commit,
      pings: accum.pings,
      players: accum.players.size,
      firstPing: range.first,
      lastPing: range.last,
    }
  })
  versions.sort((a, b) => b.pings - a.pings || a.commit.localeCompare(b.commit))

  const sortPairs = (map: Map<string, PairStat>): PairStat[] =>
    [...map.values()].sort(
      (a, b) => b.players - a.players || a.a.localeCompare(b.a) || a.b.localeCompare(b.b),
    )

  return {
    generatedAt,
    overview,
    categories: categoryStats,
    words: wordStats,
    pairs: {
      coOccurrence: sortPairs(coOccurrence),
      independentMerges: sortPairs(independentMerges),
    },
    searches: searchStats,
    mistakes,
    players,
    versions,
  }
}
