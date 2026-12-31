import { describe, expect, it } from 'vitest'
import type { SearchResult } from '../src/game/search.ts'
import type { Bubble } from '../src/game/types.ts'
import {
  lastMatchFallback,
  type LastMatch,
} from '../src/ui/searchFallback.ts'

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

describe('lastMatchFallback', () => {
  it('uses the last match when the query is extended into a typo', () => {
    const lastMatch = makeLastMatch('Savant', 'savant')

    expect(lastMatchFallback('savantt', [], lastMatch)).toEqual([
      lastMatch.result,
    ])
  })

  it('does not fall back when the current query has matches', () => {
    const lastMatch = makeLastMatch('Savant', 'savant')
    const current = makeResult('Savant')

    expect(lastMatchFallback('savantt', [current], lastMatch)).toBeNull()
  })

  it('does not fall back to an unrelated query', () => {
    const lastMatch = makeLastMatch('Savant', 'savant')

    expect(lastMatchFallback('zzz', [], lastMatch)).toBeNull()
  })

  it('does not fall back without a previous single match', () => {
    expect(lastMatchFallback('savantt', [], null)).toBeNull()
  })

  it('does not fall back for an empty query', () => {
    const lastMatch = makeLastMatch('Savant', 'savant')

    expect(lastMatchFallback('   ', [], lastMatch)).toBeNull()
  })

  it('compares queries case- and diacritic-insensitively', () => {
    const lastMatch = makeLastMatch('Savant', 'savánt')

    expect(lastMatchFallback('SAVÁNTT', [], lastMatch)).toEqual([
      lastMatch.result,
    ])
  })
})
