import { normalizeSearchText } from './search.ts'

/** `localStorage` key for the search history. */
export const SEARCH_HISTORY_KEY = '20by20.searches'

/** Maximum number of searches kept in the dropdown. */
export const MAX_SEARCH_HISTORY = 20

/** Number of recent searches shown next to the search box. */
export const RECENT_SEARCH_COUNT = 3

/** Minimal storage surface, so history can be tested without a browser. */
export interface SearchHistoryStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/**
 * Add `query` to the front of the history, removing an earlier copy.
 *
 * Comparison ignores case and diacritics, so searching `Café` then `cafe`
 * keeps a single entry. The original spelling of the newest search is kept.
 */
export function addSearch(
  history: readonly string[],
  query: string,
  max = MAX_SEARCH_HISTORY,
): string[] {
  const trimmed = query.trim()
  if (trimmed === '') return [...history]

  const normalized = normalizeSearchText(trimmed)
  const next = [
    trimmed,
    ...history.filter((entry) => normalizeSearchText(entry) !== normalized),
  ]

  return next.slice(0, max)
}

/** Load the saved history, ignoring corrupt or unavailable storage. */
export function loadSearchHistory(
  storage: SearchHistoryStorage | null = defaultStorage(),
): string[] {
  if (storage === null) return []

  try {
    const raw = storage.getItem(SEARCH_HISTORY_KEY)
    if (raw === null) return []

    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    const entries: string[] = []
    const seen = new Set<string>()

    for (const entry of parsed) {
      if (typeof entry !== 'string') continue

      const trimmed = entry.trim()
      if (trimmed === '') continue

      const key = normalizeSearchText(trimmed)
      if (seen.has(key)) continue

      seen.add(key)
      entries.push(trimmed)

      if (entries.length >= MAX_SEARCH_HISTORY) break
    }

    return entries
  } catch {
    return []
  }
}

/** Persist the history. Storage failures are non-fatal. */
export function saveSearchHistory(
  history: readonly string[],
  storage: SearchHistoryStorage | null = defaultStorage(),
): void {
  if (storage === null) return

  try {
    storage.setItem(
      SEARCH_HISTORY_KEY,
      JSON.stringify(history.slice(0, MAX_SEARCH_HISTORY)),
    )
  } catch {
    // Search history is a convenience; private mode or a full quota is fine.
  }
}

function defaultStorage(): SearchHistoryStorage | null {
  try {
    return typeof globalThis.localStorage === 'undefined'
      ? null
      : globalThis.localStorage
  } catch {
    return null
  }
}
