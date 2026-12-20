import { MAX_SEARCH_RESULTS, type SearchResult } from '../game/search.ts'
import { lastMatchFallback, type LastMatch } from './searchFallback.ts'

export interface SearchCommit {
  /** Results Enter should navigate to, or null when it should do nothing. */
  matches: readonly SearchResult[] | null
  /** Query to add to history, or null when it should not be recorded. */
  historyEntry: string | null
}

/**
 * Decide what Enter should navigate to and whether the query belongs in
 * history.
 *
 * Zero matches and too many matches are not useful history entries. When a
 * zero-match query falls back to the last single match, the previous valid
 * query is recorded instead of the typo.
 */
export function resolveSearchCommit(
  value: string,
  query: string,
  results: readonly SearchResult[],
  lastMatch: LastMatch | null,
): SearchCommit {
  const fallback = lastMatchFallback(query, results, lastMatch)
  const matches =
    results.length > 0 && results.length <= MAX_SEARCH_RESULTS
      ? results
      : fallback

  if (matches === null) {
    return { matches: null, historyEntry: null }
  }

  return {
    matches,
    historyEntry:
      fallback !== null && lastMatch !== null ? lastMatch.query : value,
  }
}
