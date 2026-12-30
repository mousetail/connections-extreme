import type { CategoryConfig } from '../../src/data/schema.ts'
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

function addToSet<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const set = map.get(key)
  if (set === undefined) {
    map.set(key, new Set([value]))
  } else {
    set.add(value)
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

export interface AnalyzeOptions {
  pings: readonly Ping[]
  categories: readonly CategoryConfig[]
  generatedAt: string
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
export function analyze({ pings, categories, generatedAt }: AnalyzeOptions): Analysis {
  const enabled = categories.filter((category) => category.enabled)
  const totalPings = pings.length

  const wordToCategory = new Map<string, string>()
  const wordDisplay = new Map<string, string>()
  const categoryItems = new Map<string, string[]>()
  const categoryNameToId = new Map<string, string>()

  for (const category of enabled) {
    categoryItems.set(category.id, category.items)
    categoryNameToId.set(normalizeWord(category.name), category.id)
    for (const item of category.items) {
      const key = normalizeWord(item)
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

  // Per-player mistake attribution, accumulated across all of a player's pings
  // (each ping reports only the mistakes since the previous one).
  const mistakeReporters = new Set<string>()
  const playerMistakeCategories = new Map<string, Set<string>>()
  const playerMistakeWords = new Map<string, Set<string>>()

  let totalMerges = 0
  let totalMergedWords = 0

  // Board statistics are per player, not per ping: a player who pings many
  // times would otherwise dominate every category and word. Each player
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
    for (const group of groups) {
      const leaves = collectLeaves(group)
      totalMerges += 1
      totalMergedWords += leaves.length
    }

    const player = playerAccum.get(ping.playerId) ?? {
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
    }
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

    if (ping.reportsMistakes) mistakeReporters.add(ping.playerId)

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

      const draggedId = categoryNameToId.get(normalizeWord(mistake.draggedCategory))
      const targetId = categoryNameToId.get(normalizeWord(mistake.targetCategory))
      if (draggedId !== undefined) {
        addToSet(playerMistakeCategories, ping.playerId, draggedId)
      }
      if (targetId !== undefined) {
        addToSet(playerMistakeCategories, ping.playerId, targetId)
      }
      for (const word of [...mistake.draggedWords, ...mistake.targetWords]) {
        const wordKey = normalizeWord(word)
        if (wordToCategory.has(wordKey)) {
          addToSet(playerMistakeWords, ping.playerId, wordKey)
        }
      }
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

  let latestGroupTotal = 0
  for (const ping of latestPingByPlayer.values()) {
    const playerId = ping.playerId
    const groups = Array.isArray(ping.merges) ? ping.merges : []
    latestGroupTotal += groups.length

    const reports = mistakeReporters.has(playerId)
    const mistakeCategories = playerMistakeCategories.get(playerId) ?? new Set<string>()
    const mistakeWords = playerMistakeWords.get(playerId) ?? new Set<string>()

    const groupSizes = new Map<string, number>()
    const mergedCategories = new Set<string>()
    const largestByCategory = new Map<string, number>()
    const largestLeavesByCategory = new Map<string, Set<string>>()
    const fullOverlapByCategory = new Map<string, number>()

    for (const group of groups) {
      const leaves = collectLeaves(group)
      const size = leaves.length

      for (const leaf of leaves) {
        const key = normalizeWord(leaf)
        if (size > (groupSizes.get(key) ?? 0)) groupSizes.set(key, size)
      }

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
          const leavesOfCategory = new Set<string>()
          for (const leaf of leaves) {
            const key = normalizeWord(leaf)
            if (wordToCategory.get(key) === categoryId) leavesOfCategory.add(key)
          }
          largestLeavesByCategory.set(categoryId, leavesOfCategory)
        }
        const total = categoryItems.get(categoryId)?.length ?? 0
        if (size >= total && count > (fullOverlapByCategory.get(categoryId) ?? 0)) {
          fullOverlapByCategory.set(categoryId, count)
        }
      }

      if (size >= 2) {
        for (const leaf of leaves) {
          const categoryId = wordToCategory.get(normalizeWord(leaf))
          if (categoryId !== undefined) mergedCategories.add(categoryId)
        }
      }
    }

    for (const category of enabled) {
      const categoryId = category.id
      const merged = mergedCategories.has(categoryId)
      const confused = mistakeCategories.has(categoryId)
      if (!merged && !confused) continue

      const accum = categoryAccum.get(categoryId)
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
            .map((item) => normalizeWord(item))
            .filter((key) => !leaves.has(key))
          if (missing.length === 1) {
            const missingKey = missing[0]
            // Only a word the player left unmerged counts as "left out"; a
            // word merged into a different group is not the last one unsolved.
            if ((groupSizes.get(missingKey) ?? 1) < 2) {
              const word = wordAccum.get(missingKey)
              if (word !== undefined) word.leftOutCount += 1
            }
          }
        }
      }
    }

    for (const [key, accum] of wordAccum) {
      const categoryId = wordToCategory.get(key)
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
    avgMergesPerPing: totalPings > 0 ? totalMerges / totalPings : 0,
    avgMergesPerPlayer:
      latestPingByPlayer.size > 0 ? latestGroupTotal / latestPingByPlayer.size : 0,
    avgPingsPerPlayer: playerAccum.size > 0 ? totalPings / playerAccum.size : 0,
    totalMerges,
    totalMergedWords,
  }

  const categoryStats: CategoryStat[] = enabled.map((category) => {
    const accum = categoryAccum.get(category.id)
    const engagedPlayers = accum?.players ?? 0
    const mergedPlayers = accum?.mergedPlayers ?? 0
    const completions = accum?.completions ?? 0
    const almostCompletions = accum?.almostCompletions ?? 0
    const sumLargest = accum?.sumLargest ?? 0
    const mistakePlayers = accum?.mistakePlayers ?? 0
    const mistakeDenominator = accum?.mistakeDenominator ?? 0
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

  // Custom names are reported only when they change, so reconstruct each
  // player's current names per category by merging their pings in receivedAt
  // order (a later ping overrides an earlier one).
  const playerCategoryNames = new Map<string, Map<string, string[]>>()
  const orderedPings = [...pings].sort(
    (a, b) => pingTime(a.receivedAt) - pingTime(b.receivedAt),
  )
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

  const categoryNameStats: CategoryNameStat[] = []
  for (const category of enabled) {
    const nameMap = categoryNamePlayers.get(category.id)
    if (nameMap === undefined) continue

    const names = [...nameMap.entries()]
      .map(([name, players]) => ({ name, players: players.size }))
      .sort((a, b) => b.players - a.players || a.name.localeCompare(b.name))
    if (names.length === 0) continue

    categoryNameStats.push({ id: category.id, name: category.name, names })
  }
  const namedPlayers = (stat: CategoryNameStat): number =>
    stat.names.reduce((sum, entry) => sum + entry.players, 0)
  categoryNameStats.sort(
    (a, b) => namedPlayers(b) - namedPlayers(a) || a.name.localeCompare(b.name),
  )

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
    categoryNames: categoryNameStats,
    mistakes,
    players,
    versions,
  }
}
