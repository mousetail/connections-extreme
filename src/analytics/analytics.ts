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

/**
 * Number of pings in a row that must be rejected with a 400 before the client
 * suggests reloading. A lone 400 can be a transient backend hiccup; several in a
 * row usually mean the backend now requires a field this build does not send.
 */
export const OUTDATED_PING_THRESHOLD = 3

export interface AnalyticsOptions {
  state: GameState
  /** Reset the per-game counters while keeping the player id. */
  reset?: boolean
  storage?: AnalyticsStorage | null
  playerStorage?: PlayerIdStorage | null
  random?: () => number
  fetchImpl?: typeof fetch
  endpoint?: string
  /**
   * Called once when several pings in a row are rejected with a 400, which
   * usually means the backend now expects a field this build does not send.
   */
  onOutdated?: () => void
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
    onOutdated,
  } = options

  const playerId = loadPlayerId(playerStorage, random)
  let stats = reset
    ? defaultAnalyticsStats(playerId)
    : loadAnalyticsStats(playerId, storage)

  const persist = (): void => saveAnalyticsStats(stats, storage)

  // Consecutive 400s, to spot a backend that now rejects this build's payload.
  let rejectedPings = 0
  let reportedOutdated = false

  const handleOutcome = (outcome: AnalyticsOutcome): void => {
    if (outcome !== 'rejected') {
      rejectedPings = 0
      return
    }

    rejectedPings += 1
    if (rejectedPings >= OUTDATED_PING_THRESHOLD && !reportedOutdated) {
      reportedOutdated = true
      onOutdated?.()
    }
  }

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

  const recordMerge = (aWords: number, bWords: number): void => {
    if (!shouldPing(aWords, bWords, random)) return
    const payload = buildPayload(state, stats)
    // The mistakes just reported are cleared so the next ping starts fresh.
    stats = { ...stats, recentMistakes: [] }
    persist()
    void submitAnalytics(payload, fetchImpl, endpoint).then(handleOutcome)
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
