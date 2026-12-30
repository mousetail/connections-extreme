import type { AnalyticsStats, MistakePair } from './types.ts'

/** `localStorage` key for the per-game analytics counters. */
export const ANALYTICS_STATS_KEY = '20by20.analytics'

/** Number of recent searches included in a ping. */
export const RECENT_SEARCH_LIMIT = 3

/** Maximum number of mistakes reported in a single ping. */
export const RECENT_MISTAKE_LIMIT = 10

/** Maximum UTF-8 byte length of a recent search, matching the backend cap. */
export const MAX_RECENT_SEARCH_BYTES = 200

/** Minimal storage surface, so stats can be tested without a browser. */
export interface AnalyticsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** A fresh set of counters for `playerId`. */
export function defaultAnalyticsStats(playerId: string): AnalyticsStats {
  return {
    playerId,
    dragsWithoutMerge: 0,
    searches: 0,
    partialSearches: 0,
    customCategoryNames: 0,
    centerUses: 0,
    shuffleUses: 0,
    duckduckgoLookups: 0,
    wikipediaLookups: 0,
    colorChanges: 0,
    changedCategoryIds: [],
    recentSearches: [],
    recentMistakes: [],
  }
}

/** Load the saved counters, falling back to zeroes for missing/corrupt data. */
export function loadAnalyticsStats(
  playerId: string,
  storage: AnalyticsStorage | null = defaultStorage(),
): AnalyticsStats {
  if (storage === null) return defaultAnalyticsStats(playerId)

  try {
    const raw = storage.getItem(ANALYTICS_STATS_KEY)
    if (raw === null) return defaultAnalyticsStats(playerId)

    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return defaultAnalyticsStats(playerId)

    return {
      playerId,
      dragsWithoutMerge: nonNegativeInteger(parsed.dragsWithoutMerge),
      searches: nonNegativeInteger(parsed.searches),
      partialSearches: nonNegativeInteger(parsed.partialSearches),
      customCategoryNames: nonNegativeInteger(parsed.customCategoryNames),
      centerUses: nonNegativeInteger(parsed.centerUses),
      shuffleUses: nonNegativeInteger(parsed.shuffleUses),
      duckduckgoLookups: nonNegativeInteger(parsed.duckduckgoLookups),
      wikipediaLookups: nonNegativeInteger(parsed.wikipediaLookups),
      colorChanges: nonNegativeInteger(parsed.colorChanges),
      changedCategoryIds: stringArray(parsed.changedCategoryIds),
      recentSearches: stringArray(parsed.recentSearches)
        .map((entry) => truncateUtf8(entry, MAX_RECENT_SEARCH_BYTES))
        .filter((entry) => entry !== '')
        .slice(0, RECENT_SEARCH_LIMIT),
      recentMistakes: mistakePairs(parsed.recentMistakes),
    }
  } catch {
    return defaultAnalyticsStats(playerId)
  }
}

/** Persist the counters. Storage failures are non-fatal. */
export function saveAnalyticsStats(
  stats: AnalyticsStats,
  storage: AnalyticsStorage | null = defaultStorage(),
): void {
  if (storage === null) return

  try {
    storage.setItem(ANALYTICS_STATS_KEY, JSON.stringify(stats))
  } catch {
    // Analytics are best-effort; private mode or a full quota is fine.
  }
}

/**
 * Truncate `value` to at most `maxBytes` UTF-8 bytes without splitting a code
 * point. The backend rejects recent searches longer than 200 bytes.
 */
export function truncateUtf8(value: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''

  let bytes = 0
  let result = ''

  for (const character of value) {
    const size = utf8Length(character)
    if (bytes + size > maxBytes) break
    bytes += size
    result += character
  }

  return result
}

function utf8Length(character: string): number {
  const code = character.codePointAt(0) ?? 0
  if (code <= 0x7f) return 1
  if (code <= 0x7ff) return 2
  if (code <= 0xffff) return 3
  return 4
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : 0
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []

  const entries: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const trimmed = entry.trim()
    if (trimmed !== '') entries.push(trimmed)
  }
  return entries
}

function mistakePairs(value: unknown): MistakePair[] {
  if (!Array.isArray(value)) return []

  const pairs: MistakePair[] = []
  for (const entry of value) {
    const pair = mistakePair(entry)
    if (pair !== null) pairs.push(pair)
  }
  return pairs.slice(0, RECENT_MISTAKE_LIMIT)
}

function mistakePair(value: unknown): MistakePair | null {
  if (!isRecord(value)) return null

  return {
    draggedCategory: stringOrEmpty(value.draggedCategory),
    targetCategory: stringOrEmpty(value.targetCategory),
    draggedWords: stringArray(value.draggedWords),
    targetWords: stringArray(value.targetWords),
  }
}

function stringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
