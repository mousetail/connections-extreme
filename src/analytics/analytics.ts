import { currentMerges } from '../game/mergeTree.ts'
import { normalizeSearchText } from '../game/search.ts'
import type { Bubble, GameState, MergeNode } from '../game/types.ts'
import { isRecord } from '../util/guards.ts'
import { compressMerges } from './mergeCompression.ts'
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
  /**
   * Decide whether to ping after a merge and send the payload.
   *
   * Pass `categoryCompleted = true` when this merge completed a category; that
   * always pings so the backend can infer when each category was finished.
   */
  recordMerge(
    aWords: number,
    bWords: number,
    categoryCompleted?: boolean,
  ): void
  /** A snapshot of the current counters. */
  stats(): AnalyticsStats
  /** Reset the counters, keeping the player id. */
  resetCounters(): void
}

/**
 * Whether a merge should send an analytics ping.
 *
 * A merge that completes a category always pings so the backend can infer the
 * completion point; group + group always pings; every other combination pings
 * one time in four.
 */
export function shouldPing(
  aWords: number,
  bWords: number,
  random: () => number = Math.random,
  categoryCompleted = false,
): boolean {
  if (categoryCompleted) return true
  if (aWords >= 2 && bWords >= 2) return true
  if (aWords + bWords >= 19) return true
  return random() < PARTIAL_MERGE_PING_CHANCE
}

/** The backend origin for the current host. */
export function analyticsBaseUrl(
  location: { hostname: string } | undefined = globalThis.location,
): string {
  const hostname = location?.hostname ?? ''
  return hostname === 'localhost' || hostname === '127.0.0.1'
    ? LOCAL_BASE_URL
    : PRODUCTION_BASE_URL
}

/** The analytics endpoint for the current host. */
export function analyticsEndpoint(
  location: { hostname: string } | undefined = globalThis.location,
): string {
  return `${analyticsBaseUrl(location)}${ANALYTICS_PATH}`
}

/**
 * The previous ping a compressed payload refers back to.
 *
 * `cursor` is the position the backend stored that ping at. Reporting it lets
 * the dashboard resolve the references against the exact ping, not merely the
 * latest ping from the same player id (which may belong to another tab).
 */
export interface MergeBase {
  /** The groups of the previous ping. */
  merges: MergeNode[][]
  /** The cursor the backend stored that ping at. */
  cursor: string
}

/**
 * Build the ping body from the current game and counters.
 *
 * When `base` is given, the merges are compressed against it (the groups of the
 * player's previous ping) so repeated boards do not resend every word, and the
 * payload carries `mergeBaseCursor` so the backend can identify that ping. Pass
 * `null` to send the full merges, which is what a ping after a failed send must
 * do so the backend can rebuild the reference table.
 */
export function buildPayload(
  state: GameState,
  stats: AnalyticsStats,
  base: MergeBase | null = null,
): AnalyticsPayload {
  const merges = currentMerges(state)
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
    merges:
      base === null ? merges : compressMerges(merges, base.merges),
    ...(base === null ? {} : { mergeBaseCursor: base.cursor }),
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

/** The result of a ping: how it ended, and where the backend stored it. */
export interface AnalyticsResult {
  outcome: AnalyticsOutcome
  /**
   * The cursor the backend stored the ping at, when it reported one. `null`
   * when the ping failed or the backend did not return a cursor.
   */
  cursor: string | null
}

/** Send a ping. Analytics are best-effort and never throw. */
export async function submitAnalytics(
  payload: AnalyticsPayload,
  fetchImpl: typeof fetch = globalThis.fetch,
  endpoint: string = analyticsEndpoint(),
): Promise<AnalyticsResult> {
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    })
    if (!response.ok) {
      return {
        outcome: response.status === 400 ? 'rejected' : 'error',
        cursor: null,
      }
    }
    return { outcome: 'ok', cursor: await readCursor(response) }
  } catch {
    // Offline, blocked by an extension, or the backend is down: ignore.
    return { outcome: 'error', cursor: null }
  }
}

/** The `cursor` field of a submit response, or `null` when it is absent. */
async function readCursor(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json()
    if (isRecord(body)) {
      const cursor = body.cursor
      if (typeof cursor === 'string' && cursor !== '') return cursor
    }
  } catch {
    // A missing or non-JSON body simply means no cursor was reported.
  }
  return null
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

  // Merge compression state. `lastBase` is the previous ping the next one may
  // refer back to (its full board plus the cursor the backend stored it at),
  // and `lastOutcome` records whether the backend accepted it. A ping is only
  // compressed against a base the backend is known to hold *and* whose cursor
  // is known, so a failed send — or a backend that does not report a cursor —
  // forces the next ping to be sent uncompressed. Sends are serialised so the
  // outcome of one ping is known before the next is built.
  let lastBase: MergeBase | null = null
  let lastOutcome: AnalyticsOutcome | null = null
  let pendingPing = false
  let sending = false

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

  const flush = async (): Promise<void> => {
    if (sending) return
    sending = true
    try {
      while (pendingPing) {
        pendingPing = false
        const merges = currentMerges(state)
        const base = lastOutcome === 'ok' ? lastBase : null
        const payload = buildPayload(state, stats, base)
        // The mistakes just reported are cleared so the next ping starts fresh,
        // and the changed category names are cleared so only later changes are
        // re-sent.
        stats = { ...stats, recentMistakes: [], changedCategoryIds: [] }
        persist()
        const result = await submitAnalytics(payload, fetchImpl, endpoint)
        lastOutcome = result.outcome
        // Only a ping the backend accepted *and* located can be a base: without
        // its cursor the next ping could not name it, and another tab might
        // have written in between.
        lastBase =
          result.outcome === 'ok' && result.cursor !== null
            ? { merges, cursor: result.cursor }
            : null
      }
    } finally {
      sending = false
    }
  }

  const recordMerge = (
    aWords: number,
    bWords: number,
    categoryCompleted = false,
  ): void => {
    if (!shouldPing(aWords, bWords, random, categoryCompleted)) return
    pendingPing = true
    void flush()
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
    const only = names[0]
    result[categoryId] =
      names.length === 1 && only !== undefined ? only : names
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
