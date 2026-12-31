import { describe, expect, it } from 'vitest'
import { MAX_SEARCH_RESULTS } from '../src/game/search.ts'
import { resolveSearchCommit } from '../src/ui/searchCommit.ts'
import { makeLastMatch, makeResult } from './helpers/index.ts'

describe('resolveSearchCommit', () => {
  it('records a normal search with a useful number of matches', () => {
    const results = [makeResult('Cat'), makeResult('Caterpillar')]

    expect(resolveSearchCommit('cat', results, null)).toEqual({
      matches: results,
      historyEntry: 'cat',
    })
  })

  it('does not record a search with too many matches', () => {
    const results = Array.from(
      { length: MAX_SEARCH_RESULTS + 1 },
      (_, index) => makeResult(`word-${index}`),
    )

    expect(resolveSearchCommit('a', results, null)).toEqual({
      matches: null,
      historyEntry: null,
    })
  })

  it('does not record a search with no matches and no fallback', () => {
    expect(resolveSearchCommit('zzz', [], null)).toEqual({
      matches: null,
      historyEntry: null,
    })
  })

  it('records the previous valid query when the typo fallback fires', () => {
    const lastMatch = makeLastMatch('Savant', 'savant')

    expect(resolveSearchCommit('savantt', [], lastMatch)).toEqual({
      matches: [lastMatch.result],
      historyEntry: 'savant',
    })
  })
})
