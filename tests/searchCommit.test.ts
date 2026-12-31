import { describe, expect, it } from 'vitest'
import { MAX_SEARCH_RESULTS, type SearchResult } from '../src/game/search.ts'
import type { Bubble } from '../src/game/types.ts'
import { resolveSearchCommit } from '../src/ui/searchCommit.ts'
import type { LastMatch } from '../src/ui/searchFallback.ts'

function makeResult(text: string): SearchResult {
  const bubble: Bubble = {
    id: text,
    categoryId: 'category',
    wordIds: ['word'],
    position: { x: 0, y: 0 },
    radius: 22,
    label: null,
    hue: null,
    hueManual: false,
    revealed: false,
  }

  return { bubble, matchedText: text, labelMatch: false }
}

function makeLastMatch(text: string, query: string): LastMatch {
  return { result: makeResult(text), query }
}

describe('resolveSearchCommit', () => {
  it('records a normal search with a useful number of matches', () => {
    const results = [makeResult('Cat'), makeResult('Caterpillar')]

    expect(resolveSearchCommit('cat', 'cat', results, null)).toEqual({
      matches: results,
      historyEntry: 'cat',
    })
  })

  it('does not record a search with too many matches', () => {
    const results = Array.from(
      { length: MAX_SEARCH_RESULTS + 1 },
      (_, index) => makeResult(`word-${index}`),
    )

    expect(resolveSearchCommit('a', 'a', results, null)).toEqual({
      matches: null,
      historyEntry: null,
    })
  })

  it('does not record a search with no matches and no fallback', () => {
    expect(resolveSearchCommit('zzz', 'zzz', [], null)).toEqual({
      matches: null,
      historyEntry: null,
    })
  })

  it('records the previous valid query when the typo fallback fires', () => {
    const lastMatch = makeLastMatch('Savant', 'savant')

    expect(resolveSearchCommit('savantt', 'savantt', [], lastMatch)).toEqual({
      matches: [lastMatch.result],
      historyEntry: 'savant',
    })
  })
})
