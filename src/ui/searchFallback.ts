import { normalizeSearchText, type SearchResult } from '../game/search.ts'

export interface LastMatch {
  result: SearchResult
  query: string
}

/**
 * Fall back to the last single match when a query has been extended into a
 * typo, for example `savant` → `savantt`.
 *
 * The fallback only applies while the new query still starts with the query
 * that produced the match, so an unrelated query does not jump to stale
 * results.
 */
export function lastMatchFallback(
  query: string,
  results: readonly SearchResult[],
  lastMatch: LastMatch | null,
): SearchResult[] | null {
  if (results.length > 0 || lastMatch === null) return null

  const current = normalizeSearchText(query)
  const previous = normalizeSearchText(lastMatch.query)

  if (current === '' || previous === '' || !current.startsWith(previous)) {
    return null
  }

  return [lastMatch.result]
}
