import { currentMerges } from '../game/mergeTree.ts'
import { normalizeSearchText } from '../game/search.ts'
import type { Bubble, GameState } from '../game/types.ts'
import { loadPlayerId, type PlayerIdStorage } from './playerId.ts'
import {
  defaultAnalyticsStats,
  loadAnalyticsStats,
  MAX_RECENT_SEARCH_BYTES,
  RECENT_MISTAKE_LIMIT,
  RECENT_SEARCH_LIMIT,
  saveAnalyticsStats,
  truncateUtf8,
  type AnalyticsStorage,
} from './stats.ts'
import type { AnalyticsPayload, AnalyticsStats, MistakePair } from './types.ts'
import { GIT_COMMIT } from './version.ts'

/** Path of the analytics endpoint on the shared backend. */
export const ANALYTICS_PATH = '/20x20-stats'

/** Production backend origin. */
export const PRODUCTION_BASE_URL = 'https://fractal-hash-backend.mousetail.nl'

/** Local backend origin used during development. */
export const LOCAL_BASE_URL = 'http://localhost:8080'

/**
 * Chance of pinging when a merge does not combine two groups.
 *
 * Merging two groups always pings, because that is the most informative event.
 */
export const PARTIAL_MERGE_PING_CHANCE = 0.25

export interface AnalyticsOptions {
  state: GameState
  /** Reset the per-game counters while keeping the player id. */
  reset?: boolean
  storage?: AnalyticsStorage | null
  playerStorage?: PlayerIdStorage | null
  random?: () => number
  fetchImpl?: typeof fetch
  endpoint?: string
}

export interface Analytics {
  /** Count a drag that ended without a successful merge. */
  recordDragWithoutMerge(): void
  /**
   * Record a rejected merge between two bubbles of different categories, so the
   * next ping can report which categories the player confused.
   */
  recordMistake(aId: string, bId: string): void
  /** Count a committed search and remember it. */
  recordSearch(query: string): void
  /**
   * Count a debounced query typed in the search box, whether or not it was
   * later committed.
   */
  recordPartialSearch(): void
  /** Count a group the player named or renamed in the edit dialog. */
  recordCustomCategoryName(): void
  /**
   * Mark a category's custom names as changed, so the next ping reports the
   * names currently applied to its groups.
   */
  recordCategoryName(categoryId: string): void
  /** Count a use of the "center" view control. */
  recordCenterUse(): void
  /** Count a use of the "shuffle" view control. */
  recordShuffleUse(): void
  /** Count an external DuckDuckGo lookup for a word. */
  recordDuckDuckGoLookup(): void
  /** Count an external Wikipedia lookup for a word. */
  recordWikipediaLookup(): void
  /** Count a change of a group's colour. */
  recordColorChange(): void
  /** Decide whether to ping after a merge and send the payload. */
  recordMerge(aWords: number, bWords: number): void
  /** A snapshot of the current counters. */
  stats(): AnalyticsStats
  /** Reset the counters, keeping the player id. */
  resetCounters(): void
}

/**
 * Whether a merge should send an analytics ping.
 *
 * Group + group always pings; every other combination pings one time in four.
 */
export function shouldPing(
  aWords: number,
  bWords: number,
  random: () => number = Math.random,
): boolean {
  if (aWords >= 2 && bWords >= 2) return true
  return random() < PARTIAL_MERGE_PING_CHANCE
}

/** The analytics endpoint for the current host. */
export function analyticsEndpoint(
  location: { hostname: string } | undefined = globalThis.location,
): string {
  const hostname = location?.hostname ?? ''
  const base =
    hostname === 'localhost' || hostname === '127.0.0.1'
      ? LOCAL_BASE_URL
      : PRODUCTION_BASE_URL
  return `${base}${ANALYTICS_PATH}`
}

/** Build the ping body from the current game and counters. */
export function buildPayload(
  state: GameState,
  stats: AnalyticsStats,
): AnalyticsPayload {
  return {
    playerId: stats.playerId,
    mistakes: state.mistakes,
    dragsWithoutMerge: stats.dragsWithoutMerge,
    searches: stats.searches,
    partialSearches: stats.partialSearches,
    customCategoryNames: stats.customCategoryNames,
    centerUses: stats.centerUses,
    shuffleUses: stats.shuffleUses,
    duckduckgoLookups: stats.duckduckgoLookups,
    wikipediaLookups: stats.wikipediaLookups,
    colorChanges: stats.colorChanges,
    categoryNames: categoryNamesFor(state, stats.changedCategoryIds),
    recentSearches: [...stats.recentSearches],
    recentMistakes: stats.recentMistakes.map(cloneMistakePair),
    merges: currentMerges(state),
    gitCommit: GIT_COMMIT,
  }
}

/**
 * How a ping ended.
 *
 * - `ok`: the backend accepted it.
 * - `rejected`: the backend answered 400, which usually means it now requires a
 *   field this build does not send.
 * - `error`: offline, blocked, a server error, or any other failure.
 */
export type AnalyticsOutcome = 'ok' | 'rejected' | 'error'

/** Send a ping. Analytics are best-effort and never throw. */
export async function submitAnalytics(
  payload: AnalyticsPayload,
  fetchImpl: typeof fetch = globalThis.fetch,
  endpoint: string = analyticsEndpoint(),
): Promise<AnalyticsOutcome> {
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    })
    if (response.ok) return 'ok'
    return response.status === 400 ? 'rejected' : 'error'
  } catch {
    // Offline, blocked by an extension, or the backend is down: ignore.
    return 'error'
  }
}

/** Create the analytics recorder for a game. */
export function createAnalytics(options: AnalyticsOptions): Analytics {
  const {
    state,
    reset = false,
    storage = defaultStorage(),
    playerStorage = defaultPlayerStorage(),
    random = Math.random,
    fetchImpl = globalThis.fetch,
    endpoint = analyticsEndpoint(),
  } = options

  const playerId = loadPlayerId(playerStorage, random)
  let stats = reset
    ? defaultAnalyticsStats(playerId)
    : loadAnalyticsStats(playerId, storage)

  const persist = (): void => saveAnalyticsStats(stats, storage)

  const recordDragWithoutMerge = (): void => {
    stats = { ...stats, dragsWithoutMerge: stats.dragsWithoutMerge + 1 }
    persist()
  }

  const recordMistake = (aId: string, bId: string): void => {
    const pair = mistakePairFor(state, aId, bId)
    if (pair === null) return

    stats = {
      ...stats,
      recentMistakes: [pair, ...stats.recentMistakes].slice(
        0,
        RECENT_MISTAKE_LIMIT,
      ),
    }
    persist()
  }

  const recordSearch = (query: string): void => {
    const trimmed = truncateUtf8(query.trim(), MAX_RECENT_SEARCH_BYTES)
    if (trimmed === '') return

    const normalized = normalizeSearchText(trimmed)
    const recent = [
      trimmed,
      ...stats.recentSearches.filter(
        (entry) => normalizeSearchText(entry) !== normalized,
      ),
    ].slice(0, RECENT_SEARCH_LIMIT)

    stats = { ...stats, searches: stats.searches + 1, recentSearches: recent }
    persist()
  }

  const recordPartialSearch = (): void => {
    stats = { ...stats, partialSearches: stats.partialSearches + 1 }
    persist()
  }

  const recordCustomCategoryName = (): void => {
    stats = { ...stats, customCategoryNames: stats.customCategoryNames + 1 }
    persist()
  }

  const recordCenterUse = (): void => {
    stats = { ...stats, centerUses: stats.centerUses + 1 }
    persist()
  }

  const recordShuffleUse = (): void => {
    stats = { ...stats, shuffleUses: stats.shuffleUses + 1 }
    persist()
  }

  const recordDuckDuckGoLookup = (): void => {
    stats = { ...stats, duckduckgoLookups: stats.duckduckgoLookups + 1 }
    persist()
  }

  const recordWikipediaLookup = (): void => {
    stats = { ...stats, wikipediaLookups: stats.wikipediaLookups + 1 }
    persist()
  }

  const recordColorChange = (): void => {
    stats = { ...stats, colorChanges: stats.colorChanges + 1 }
    persist()
  }

  const recordCategoryName = (categoryId: string): void => {
    if (stats.changedCategoryIds.includes(categoryId)) return
    stats = {
      ...stats,
      changedCategoryIds: [...stats.changedCategoryIds, categoryId],
    }
    persist()
  }

  const recordMerge = (aWords: number, bWords: number): void => {
    if (!shouldPing(aWords, bWords, random)) return
    const payload = buildPayload(state, stats)
    // The mistakes just reported are cleared so the next ping starts fresh, and
    // the changed category names are cleared so only later changes are re-sent.
    stats = { ...stats, recentMistakes: [], changedCategoryIds: [] }
    persist()
    void submitAnalytics(payload, fetchImpl, endpoint)
  }

  const resetCounters = (): void => {
    stats = defaultAnalyticsStats(playerId)
    persist()
  }

  return {
    recordDragWithoutMerge,
    recordMistake,
    recordSearch,
    recordPartialSearch,
    recordCustomCategoryName,
    recordCenterUse,
    recordShuffleUse,
    recordDuckDuckGoLookup,
    recordWikipediaLookup,
    recordColorChange,
    recordCategoryName,
    recordMerge,
    stats: () => ({
      ...stats,
      recentSearches: [...stats.recentSearches],
      recentMistakes: stats.recentMistakes.map(cloneMistakePair),
    }),
    resetCounters,
  }
}

/** Build the mistake record for two bubbles, or `null` when either is gone. */
function mistakePairFor(
  state: GameState,
  aId: string,
  bId: string,
): MistakePair | null {
  const dragged = state.bubbles.find((bubble) => bubble.id === aId)
  const target = state.bubbles.find((bubble) => bubble.id === bId)
  if (dragged === undefined || target === undefined) return null

  return {
    draggedCategory: categoryName(state, dragged.categoryId),
    targetCategory: categoryName(state, target.categoryId),
    draggedWords: bubbleWords(state, dragged),
    targetWords: bubbleWords(state, target),
  }
}

/** The display name of a category, falling back to its id when unknown. */
function categoryName(state: GameState, categoryId: string): string {
  return (
    state.enabledCategories.find((category) => category.id === categoryId)
      ?.name ?? categoryId
  )
}

/** The texts of a bubble's words, in merge order. */
function bubbleWords(state: GameState, bubble: Bubble): string[] {
  return bubble.wordIds.map((wordId) => state.words.get(wordId)?.text ?? wordId)
}

function cloneMistakePair(pair: MistakePair): MistakePair {
  return {
    ...pair,
    draggedWords: [...pair.draggedWords],
    targetWords: [...pair.targetWords],
  }
}

/**
 * The custom names currently applied to the groups of each of `categoryIds`,
 * keyed by category id. A category with one named group maps to a string;
 * several disjoint groups of the same category map to an array of names. A
 * category with no named groups maps to an empty array, so a cleared name is
 * reported too.
 */
function categoryNamesFor(
  state: GameState,
  categoryIds: readonly string[],
): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {}

  for (const categoryId of categoryIds) {
    const names: string[] = []
    for (const bubble of state.bubbles) {
      if (bubble.categoryId !== categoryId) continue
      if (bubble.label === null) continue
      if (!names.includes(bubble.label)) names.push(bubble.label)
    }
    result[categoryId] = names.length === 1 ? names[0] : names
  }

  return result
}

function defaultStorage(): AnalyticsStorage | null {
  try {
    return typeof globalThis.localStorage === 'undefined'
      ? null
      : globalThis.localStorage
  } catch {
    return null
  }
}

function defaultPlayerStorage(): PlayerIdStorage | null {
  try {
    return typeof globalThis.localStorage === 'undefined'
      ? null
      : globalThis.localStorage
  } catch {
    return null
  }
}
