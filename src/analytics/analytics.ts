import { currentMerges } from '../game/mergeTree.ts'
import { normalizeSearchText } from '../game/search.ts'
import type { GameState } from '../game/types.ts'
import { loadPlayerId, type PlayerIdStorage } from './playerId.ts'
import {
  defaultAnalyticsStats,
  loadAnalyticsStats,
  MAX_RECENT_SEARCH_BYTES,
  RECENT_SEARCH_LIMIT,
  saveAnalyticsStats,
  truncateUtf8,
  type AnalyticsStorage,
} from './stats.ts'
import type { AnalyticsPayload, AnalyticsStats } from './types.ts'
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
  /** Count a committed search and remember it. */
  recordSearch(query: string): void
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
    recentSearches: [...stats.recentSearches],
    merges: currentMerges(state),
    gitCommit: GIT_COMMIT,
  }
}

/** Send a ping. Analytics are best-effort and never throw. */
export async function submitAnalytics(
  payload: AnalyticsPayload,
  fetchImpl: typeof fetch = globalThis.fetch,
  endpoint: string = analyticsEndpoint(),
): Promise<void> {
  try {
    await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    })
  } catch {
    // Offline, blocked by an extension, or the backend is down: ignore.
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

  const recordMerge = (aWords: number, bWords: number): void => {
    if (!shouldPing(aWords, bWords, random)) return
    void submitAnalytics(buildPayload(state, stats), fetchImpl, endpoint)
  }

  const resetCounters = (): void => {
    stats = defaultAnalyticsStats(playerId)
    persist()
  }

  return {
    recordDragWithoutMerge,
    recordSearch,
    recordMerge,
    stats: () => ({
      ...stats,
      recentSearches: [...stats.recentSearches],
    }),
    resetCounters,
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
