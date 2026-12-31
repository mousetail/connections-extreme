import { describe, expect, it } from 'vitest'
import { createGame } from '../src/game/createGame.ts'
import { tryMerge } from '../src/game/merge.ts'
import {
  MAX_SEARCH_RESULTS,
  normalizeSearchText,
  searchBubbles,
} from '../src/game/search.ts'
import {
  addSearch,
  loadSearchHistory,
  MAX_SEARCH_HISTORY,
  saveSearchHistory,
  SEARCH_HISTORY_KEY,
  type SearchHistoryStorage,
} from '../src/game/searchHistory.ts'
import type { GameState } from '../src/game/types.ts'
import { resolveSearchCommit } from '../src/ui/searchCommit.ts'
import { must, pair } from './support.ts'

function makeState(): GameState {
  return createGame({
    categories: [
      {
        id: 'animals',
        name: 'Animals',
        enabled: true,
        items: ['Cat', 'Dog', 'Chameleon', 'Caiman'],
      },
      {
        id: 'food',
        name: 'Food',
        enabled: true,
        items: ['Cake', 'Bread', 'Café', 'Cinnamon'],
      },
    ],
    seed: 1,
    now: 0,
  })
}

function matchedTexts(state: GameState, query: string): string[] {
  return searchBubbles(state, query).map((result) => result.matchedText)
}

describe('searchBubbles', () => {
  it('returns nothing for an empty or whitespace query', () => {
    const state = makeState()
    expect(searchBubbles(state, '')).toEqual([])
    expect(searchBubbles(state, '   ')).toEqual([])
  })

  it('matches words case-insensitively', () => {
    const state = makeState()
    expect(matchedTexts(state, 'cat')).toEqual(['Cat'])
    expect(matchedTexts(state, 'CAT')).toEqual(['Cat'])
  })

  it('matches substrings', () => {
    const state = makeState()
    expect(matchedTexts(state, 'cham')).toEqual(['Chameleon'])
  })

  it('ignores diacritics', () => {
    const state = makeState()
    expect(matchedTexts(state, 'cafe')).toEqual(['Café'])
    expect(matchedTexts(state, 'café')).toEqual(['Café'])
  })

  it('matches player-chosen bubble labels', () => {
    const state = makeState()
    const bubble = must(state.bubbles[0])
    bubble.label = 'My Group'

    const results = searchBubbles(state, 'group')
    expect(results).toHaveLength(1)
    expect(must(results[0]).bubble).toBe(bubble)
    expect(must(results[0]).matchedText).toBe('My Group')
    expect(must(results[0]).labelMatch).toBe(true)
  })

  it('returns a merged bubble once when several of its words match', () => {
    const state = makeState()
    const animals = state.bubbles.filter(
      (bubble) => bubble.categoryId === 'animals',
    )
    const [first, second] = pair(animals)

    tryMerge(state, first.id, second.id)

    const results = searchBubbles(state, 'a')
    const merged = results.filter((result) => result.bubble === first)
    expect(merged).toHaveLength(1)
  })

  it('finds words inside a merged bubble', () => {
    const state = makeState()
    const animals = state.bubbles.filter(
      (bubble) => bubble.categoryId === 'animals',
    )
    const [first, second] = pair(animals)
    const absorbedWord = state.words.get(must(second.wordIds[0]))

    if (absorbedWord === undefined) throw new Error('missing word')

    tryMerge(state, first.id, second.id)

    const results = searchBubbles(state, absorbedWord.text)
    expect(results).toHaveLength(1)
    expect(must(results[0]).bubble).toBe(first)
  })

  it('returns no results when nothing matches', () => {
    const state = makeState()
    expect(searchBubbles(state, 'zzzz')).toEqual([])
  })

  it('enforces the result limit when committing a search', () => {
    const state = createGame({
      categories: [
        {
          id: 'big',
          name: 'Big',
          enabled: true,
          items: Array.from({ length: 20 }, (_, index) => `word-${index}`),
        },
      ],
      seed: 1,
      now: 0,
    })
    const results = searchBubbles(state, 'word')

    // The raw search is unbounded; the limit is applied when the search is
    // committed, so a too-broad query is refused rather than shown.
    expect(results.length).toBeGreaterThan(MAX_SEARCH_RESULTS)
    expect(resolveSearchCommit('word', results, null)).toEqual({
      matches: null,
      historyEntry: null,
    })
  })
})

describe('normalizeSearchText', () => {
  it('strips diacritics, lower-cases, and trims', () => {
    expect(normalizeSearchText('  Chichén Itzá  ')).toBe('chichen itza')
  })
})

describe('search history', () => {
  it('adds a search to the front', () => {
    expect(addSearch(['Dog'], 'Cat')).toEqual(['Cat', 'Dog'])
  })

  it('deduplicates case-insensitively and keeps the newest spelling', () => {
    expect(addSearch(['Cat', 'Dog'], 'cat')).toEqual(['cat', 'Dog'])
  })

  it('caps the history length', () => {
    const history = Array.from({ length: MAX_SEARCH_HISTORY }, (_, index) =>
      `query-${index}`,
    )
    const next = addSearch(history, 'new')
    expect(next).toHaveLength(MAX_SEARCH_HISTORY)
    expect(next[0]).toBe('new')
  })

  it('round-trips through storage', () => {
    const storage = makeStorage()
    saveSearchHistory(['Cat', 'Dog'], storage)
    expect(loadSearchHistory(storage)).toEqual(['Cat', 'Dog'])
  })

  it('ignores corrupt storage', () => {
    const storage = makeStorage()
    storage.setItem(SEARCH_HISTORY_KEY, 'not json')
    expect(loadSearchHistory(storage)).toEqual([])
  })

  it('ignores non-array storage', () => {
    const storage = makeStorage()
    storage.setItem(SEARCH_HISTORY_KEY, JSON.stringify({ nope: true }))
    expect(loadSearchHistory(storage)).toEqual([])
  })

  it('filters non-string and empty entries', () => {
    const storage = makeStorage()
    storage.setItem(
      SEARCH_HISTORY_KEY,
      JSON.stringify(['Cat', 42, '', '  ', 'Dog']),
    )
    expect(loadSearchHistory(storage)).toEqual(['Cat', 'Dog'])
  })

  it('deduplicates entries loaded from storage', () => {
    const storage = makeStorage()
    storage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(['Cat', 'cat', 'Dog']))
    expect(loadSearchHistory(storage)).toEqual(['Cat', 'Dog'])
  })
})

function makeStorage(): SearchHistoryStorage & {
  data: Map<string, string>
} {
  const data = new Map<string, string>()
  return {
    data,
    getItem(key: string): string | null {
      return data.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      data.set(key, value)
    },
  }
}
