import { describe, expect, it, vi } from 'vitest'
import {
  analyticsEndpoint,
  buildPayload,
  createAnalytics,
  LOCAL_BASE_URL,
  PARTIAL_MERGE_PING_CHANCE,
  PRODUCTION_BASE_URL,
  shouldPing,
  submitAnalytics,
} from '../src/analytics/analytics.ts'
import { generatePlayerId, loadPlayerId, PLAYER_ID_KEY } from '../src/analytics/playerId.ts'
import {
  decompressMerges,
  decompressPings,
} from '../src/analytics/mergeCompression.ts'
import {
  ANALYTICS_STATS_KEY,
  loadAnalyticsStats,
  MAX_RECENT_SEARCH_BYTES,
  RECENT_MISTAKE_LIMIT,
  RECENT_SEARCH_LIMIT,
  saveAnalyticsStats,
  truncateUtf8,
} from '../src/analytics/stats.ts'
import type { AnalyticsStats } from '../src/analytics/types.ts'
import { GIT_COMMIT } from '../src/analytics/version.ts'
import type { CategoryConfig } from '../src/data/schema.ts'
import { recordCategoryCompletions } from '../src/game/completion.ts'
import { createGame } from '../src/game/createGame.ts'
import {
  countLeaves,
  currentMerges,
  isMergeNode,
  mergeStructures,
} from '../src/game/mergeTree.ts'
import { tryMerge } from '../src/game/merge.ts'
import { loadGame, saveGame } from '../src/game/persistence.ts'
import type { GameState } from '../src/game/types.ts'
import { checkWin } from '../src/game/win.ts'
import {
  bubblesOf,
  makeCategory,
  MemoryStorage,
  mockFetch,
  type FetchLike,
} from './helpers/index.ts'
import { must, pair } from './support.ts'

function makeState(items: string[]): GameState {
  return createGame({ categories: [makeCategory(items)], seed: 1, now: 0 })
}

function makeTwoCategoryState(): GameState {
  return createGame({
    categories: [
      { id: 'travel', name: 'Travel', enabled: true, items: ['Permit', 'Visa'] },
      { id: 'food', name: 'Food', enabled: true, items: ['Apple', 'Bread'] },
    ],
    seed: 1,
    now: 0,
  })
}

function bubbleFor(state: GameState, text: string) {
  const bubble = state.bubbles.find((candidate) => {
    const word = state.words.get(must(candidate.wordIds[0]))
    return word?.text === text
  })
  if (bubble === undefined) throw new Error(`missing bubble for ${text}`)
  return bubble
}

function merge(state: GameState, aId: string, bId: string): void {
  const result = tryMerge(state, aId, bId)
  if (result.kind !== 'merged') throw new Error('expected a merge')
}

function stats(overrides: Partial<AnalyticsStats> = {}): AnalyticsStats {
  return {
    playerId: 'a'.repeat(32),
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
    ...overrides,
  }
}

describe('mergeStructures', () => {
  it('appends single words flat', () => {
    expect(mergeStructures('Permit', 'Visa')).toEqual(['Permit', 'Visa'])
    expect(mergeStructures(['Permit', 'Visa'], 'Passport')).toEqual([
      'Permit',
      'Visa',
      'Passport',
    ])
  })

  it('nests a group merged into a group', () => {
    expect(
      mergeStructures(['Permit', 'Visa'], ['Passport', 'Diploma']),
    ).toEqual(['Permit', 'Visa', ['Passport', 'Diploma']])
  })

  it('uses the larger group as the base', () => {
    // A single word merged into a group keeps the group on the left.
    expect(mergeStructures('dodgeball', ['hockey', 'tennis'])).toEqual([
      'hockey',
      'tennis',
      'dodgeball',
    ])

    // A single word merged into a nested group is appended flat.
    expect(
      mergeStructures(['dodgeball', ['hockey', 'tennis']], 'badminton'),
    ).toEqual(['dodgeball', ['hockey', 'tennis'], 'badminton'])
  })

  it('keeps ties left-to-right', () => {
    expect(
      mergeStructures(['dodgeball', 'hockey'], ['tennis', 'badminton']),
    ).toEqual(['dodgeball', 'hockey', ['tennis', 'badminton']])
  })
})

describe('currentMerges', () => {
  it('omits single words and nests groups', () => {
    const state = makeState(['Permit', 'Visa', 'Passport', 'Diploma', 'Lonely'])
    const permit = bubbleFor(state, 'Permit')
    const visa = bubbleFor(state, 'Visa')
    const passport = bubbleFor(state, 'Passport')
    const diploma = bubbleFor(state, 'Diploma')

    merge(state, permit.id, visa.id)
    merge(state, passport.id, diploma.id)
    merge(state, permit.id, passport.id)

    expect(currentMerges(state)).toEqual([
      ['Permit', 'Visa', ['Passport', 'Diploma']],
    ])
  })

  it('returns an empty list for an untouched board', () => {
    expect(currentMerges(makeState(['a', 'b']))).toEqual([])
  })
})

describe('merge structure validation', () => {
  it('recognises valid and invalid structures', () => {
    expect(isMergeNode('word')).toBe(true)
    expect(isMergeNode(['a', ['b', 'c']])).toBe(true)
    expect(isMergeNode(['a', 1])).toBe(false)
    expect(isMergeNode({})).toBe(false)
  })

  it('counts leaves', () => {
    expect(countLeaves('a')).toBe(1)
    expect(countLeaves(['a', ['b', 'c']])).toBe(3)
  })
})

describe('shouldPing', () => {
  it('always pings when two groups merge', () => {
    expect(shouldPing(2, 2, () => 0.99)).toBe(true)
    expect(shouldPing(5, 20, () => 0.99)).toBe(true)
  })

  it('pings one time in four for word/word and word/group merges', () => {
    expect(shouldPing(1, 1, () => 0)).toBe(true)
    expect(shouldPing(1, 1, () => PARTIAL_MERGE_PING_CHANCE - 0.001)).toBe(true)
    expect(shouldPing(1, 1, () => PARTIAL_MERGE_PING_CHANCE)).toBe(false)
    expect(shouldPing(1, 3, () => 0.1)).toBe(true)
    expect(shouldPing(3, 1, () => 0.9)).toBe(false)
  })

  it('always pings when a merge completes a category', () => {
    expect(shouldPing(1, 1, () => 0.99, true)).toBe(true)
    expect(shouldPing(1, 1, () => 0.99, false)).toBe(false)
  })
})

describe('buildPayload', () => {
  it('includes mistakes, counters, recent searches, and merges', () => {
    const state = makeState(['Permit', 'Visa', 'Lonely'])
    const permit = bubbleFor(state, 'Permit')
    const visa = bubbleFor(state, 'Visa')
    merge(state, permit.id, visa.id)
    state.mistakes = 3

    const payload = buildPayload(
      state,
      stats({ dragsWithoutMerge: 4, searches: 2, recentSearches: ['visa'] }),
    )

    expect(payload).toEqual({
      playerId: 'a'.repeat(32),
      mistakes: 3,
      dragsWithoutMerge: 4,
      searches: 2,
      partialSearches: 0,
      customCategoryNames: 0,
      centerUses: 0,
      shuffleUses: 0,
      duckduckgoLookups: 0,
      wikipediaLookups: 0,
      colorChanges: 0,
      categoryNames: {},
      recentSearches: ['visa'],
      recentMistakes: [],
      merges: [['Permit', 'Visa']],
      gitCommit: GIT_COMMIT,
    })
  })

  it('compresses merges against the given base', () => {
    const state = makeState(['a', 'b', 'c', 'd'])
    const a = bubbleFor(state, 'a')
    const b = bubbleFor(state, 'b')
    const c = bubbleFor(state, 'c')
    const d = bubbleFor(state, 'd')
    merge(state, a.id, b.id)
    merge(state, c.id, d.id)

    const payload = buildPayload(state, stats(), {
      merges: [
        ['a', 'b'],
        ['c', 'd'],
      ],
      cursor: '42',
    })

    expect(payload.merges).toEqual([[0], [1]])
    expect(payload.mergeBaseCursor).toBe('42')
  })
})

describe('analyticsEndpoint', () => {
  it('uses the local backend on localhost', () => {
    expect(analyticsEndpoint({ hostname: 'localhost' })).toBe(
      `${LOCAL_BASE_URL}/20x20-stats`,
    )
    expect(analyticsEndpoint({ hostname: '127.0.0.1' })).toBe(
      `${LOCAL_BASE_URL}/20x20-stats`,
    )
  })

  it('uses production elsewhere', () => {
    expect(analyticsEndpoint({ hostname: 'mousetail.github.io' })).toBe(
      `${PRODUCTION_BASE_URL}/20x20-stats`,
    )
  })
})

describe('submitAnalytics', () => {
  it('posts JSON and reports success', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }))
    const payload = buildPayload(makeState(['a']), stats())

    const result = await submitAnalytics(
      payload,
      mockFetch(fetchMock),
      'https://example.test/20x20-stats',
    )

    expect(result).toEqual({ outcome: 'ok', cursor: null })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = must(fetchMock.mock.calls[0])
    expect(url).toBe('https://example.test/20x20-stats')
    expect(init.method).toBe('POST')
    expect(init.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(init.body)).toEqual(payload)
  })

  it('reads the cursor the backend stored the ping at', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ cursor: '1234', receivedAt: 'x' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )

    const result = await submitAnalytics(
      buildPayload(makeState(['a']), stats()),
      mockFetch(fetchMock),
    )

    expect(result).toEqual({ outcome: 'ok', cursor: '1234' })
  })

  it('reports a 400 as rejected and other failures as errors', async () => {
    const payload = buildPayload(makeState(['a']), stats())

    const badRequest = vi.fn().mockResolvedValue(new Response(null, { status: 400 }))
    await expect(
      submitAnalytics(payload, mockFetch(badRequest)),
    ).resolves.toEqual({ outcome: 'rejected', cursor: null })

    const serverError = vi.fn().mockResolvedValue(new Response(null, { status: 500 }))
    await expect(
      submitAnalytics(payload, mockFetch(serverError)),
    ).resolves.toEqual({ outcome: 'error', cursor: null })

    const failing = vi.fn().mockRejectedValue(new Error('offline'))
    await expect(
      submitAnalytics(payload, mockFetch(failing)),
    ).resolves.toEqual({ outcome: 'error', cursor: null })
  })
})

describe('player id', () => {
  it('generates a 32-character hex id', () => {
    expect(generatePlayerId(() => 0.5)).toMatch(/^[0-9a-f]{32}$/)
  })

  it('reuses a valid stored id', () => {
    const storage = new MemoryStorage()
    storage.setItem(PLAYER_ID_KEY, 'b'.repeat(32))

    expect(loadPlayerId(storage, () => 0.5)).toBe('b'.repeat(32))
  })

  it('replaces an invalid stored id', () => {
    const storage = new MemoryStorage()
    storage.setItem(PLAYER_ID_KEY, 'not-an-id')

    const id = loadPlayerId(storage, () => 0.5)
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(storage.getItem(PLAYER_ID_KEY)).toBe(id)
  })
})

describe('truncateUtf8', () => {
  it('keeps short strings unchanged', () => {
    expect(truncateUtf8('savant', 200)).toBe('savant')
  })

  it('truncates to the byte limit without splitting a code point', () => {
    expect(truncateUtf8('abcdef', 3)).toBe('abc')
    // Each emoji is four UTF-8 bytes, so only two fit in nine bytes.
    expect(truncateUtf8('😀😀😀', 9)).toBe('😀😀')
  })
})

describe('analytics stats persistence', () => {
  it('round-trips counters and caps recent searches', () => {
    const storage = new MemoryStorage()
    saveAnalyticsStats(
      stats({
        dragsWithoutMerge: 2,
        searches: 5,
        recentSearches: ['a', 'b', 'c', 'd'],
      }),
      storage,
    )

    const loaded = loadAnalyticsStats('a'.repeat(32), storage)
    expect(loaded.dragsWithoutMerge).toBe(2)
    expect(loaded.searches).toBe(5)
    expect(loaded.recentSearches).toHaveLength(RECENT_SEARCH_LIMIT)
  })

  it('truncates oversized stored searches', () => {
    const storage = new MemoryStorage()
    saveAnalyticsStats(
      stats({ recentSearches: ['x'.repeat(MAX_RECENT_SEARCH_BYTES + 50)] }),
      storage,
    )

    const loaded = loadAnalyticsStats('a'.repeat(32), storage)
    expect(loaded.recentSearches[0]).toHaveLength(MAX_RECENT_SEARCH_BYTES)
  })

  it('falls back to zeroes for corrupt data', () => {
    const storage = new MemoryStorage()
    storage.setItem(ANALYTICS_STATS_KEY, '{not json')

    expect(loadAnalyticsStats('a'.repeat(32), storage)).toEqual(
      stats({ playerId: 'a'.repeat(32) }),
    )
  })
})

describe('createAnalytics', () => {
  it('counts drags and searches and keeps the last three', () => {
    const storage = new MemoryStorage()
    const analytics = createAnalytics({
      state: makeState(['a']),
      storage,
      playerStorage: storage,
      random: () => 0.5,
    })

    analytics.recordDragWithoutMerge()
    analytics.recordDragWithoutMerge()
    analytics.recordSearch('one')
    analytics.recordSearch('two')
    analytics.recordSearch('three')
    analytics.recordSearch('four')

    expect(analytics.stats()).toMatchObject({
      dragsWithoutMerge: 2,
      searches: 4,
      recentSearches: ['four', 'three', 'two'],
    })

    const reloaded = loadAnalyticsStats(analytics.stats().playerId, storage)
    expect(reloaded).toMatchObject({
      dragsWithoutMerge: 2,
      searches: 4,
      recentSearches: ['four', 'three', 'two'],
    })
  })

  it('truncates oversized searches to the backend cap', () => {
    const analytics = createAnalytics({
      state: makeState(['a']),
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
    })

    analytics.recordSearch('x'.repeat(MAX_RECENT_SEARCH_BYTES + 50))

    expect(analytics.stats().recentSearches[0]).toHaveLength(
      MAX_RECENT_SEARCH_BYTES,
    )
  })

  it('counts partial searches and persists them', () => {
    const storage = new MemoryStorage()
    const analytics = createAnalytics({
      state: makeState(['a']),
      storage,
      playerStorage: storage,
      random: () => 0.5,
    })

    analytics.recordPartialSearch()
    analytics.recordPartialSearch()

    expect(analytics.stats().partialSearches).toBe(2)
    expect(
      loadAnalyticsStats(analytics.stats().playerId, storage).partialSearches,
    ).toBe(2)
  })

  it('counts feature usage and persists it', () => {
    const storage = new MemoryStorage()
    const analytics = createAnalytics({
      state: makeState(['a']),
      storage,
      playerStorage: storage,
      random: () => 0.5,
    })

    analytics.recordCustomCategoryName()
    analytics.recordCenterUse()
    analytics.recordCenterUse()
    analytics.recordShuffleUse()
    analytics.recordDuckDuckGoLookup()
    analytics.recordWikipediaLookup()
    analytics.recordWikipediaLookup()
    analytics.recordColorChange()

    expect(analytics.stats()).toMatchObject({
      customCategoryNames: 1,
      centerUses: 2,
      shuffleUses: 1,
      duckduckgoLookups: 1,
      wikipediaLookups: 2,
      colorChanges: 1,
    })

    const reloaded = loadAnalyticsStats(analytics.stats().playerId, storage)
    expect(reloaded).toMatchObject({
      customCategoryNames: 1,
      centerUses: 2,
      shuffleUses: 1,
      duckduckgoLookups: 1,
      wikipediaLookups: 2,
      colorChanges: 1,
    })
  })

  it('deduplicates recent searches case-insensitively', () => {
    const analytics = createAnalytics({
      state: makeState(['a']),
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
    })

    analytics.recordSearch('Café')
    analytics.recordSearch('cafe')

    expect(analytics.stats().recentSearches).toEqual(['cafe'])
    expect(analytics.stats().searches).toBe(2)
  })

  it('resets counters but keeps the player id', () => {
    const storage = new MemoryStorage()
    const analytics = createAnalytics({
      state: makeState(['a']),
      storage,
      playerStorage: storage,
      random: () => 0.5,
    })

    analytics.recordDragWithoutMerge()
    analytics.recordSearch('keep me')
    const playerId = analytics.stats().playerId

    analytics.resetCounters()

    expect(analytics.stats()).toEqual({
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
    })
  })

  it('always pings when two groups merge', () => {
    const state = makeState(['a', 'b', 'c', 'd'])
    const a = bubbleFor(state, 'a')
    const b = bubbleFor(state, 'b')
    const c = bubbleFor(state, 'c')
    const d = bubbleFor(state, 'd')
    merge(state, a.id, b.id)
    merge(state, c.id, d.id)

    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.99,
      fetchImpl: mockFetch(fetchMock),
      endpoint: 'https://example.test/20x20-stats',
    })

    analytics.recordMerge(2, 2)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse(must(fetchMock.mock.calls[0])[1].body)
    const groups = (body.merges as unknown[][])
      .map((group) => JSON.stringify(group))
      .sort()
    expect(groups).toEqual(
      [JSON.stringify(['a', 'b']), JSON.stringify(['c', 'd'])].sort(),
    )
  })

  it('always pings when a merge completes a category', () => {
    const state = makeState(['a', 'b'])
    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.9,
      fetchImpl: mockFetch(fetchMock),
      endpoint: 'https://example.test/20x20-stats',
    })

    analytics.recordMerge(1, 1, true)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('only pings one time in four when a single word is involved', () => {
    const state = makeState(['a', 'b'])

    const never = vi.fn().mockResolvedValue(new Response(null))
    const quiet = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.9,
      fetchImpl: mockFetch(never),
    })
    quiet.recordMerge(1, 1)
    expect(never).not.toHaveBeenCalled()

    const always = vi.fn().mockResolvedValue(new Response(null))
    const loud = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.1,
      fetchImpl: mockFetch(always),
    })
    loud.recordMerge(1, 1)
    expect(always).toHaveBeenCalledTimes(1)
  })
})

describe('createAnalytics after a configuration change', () => {
  const before: CategoryConfig[] = [
    { id: 'travel', name: 'Travel', enabled: true, items: ['Permit', 'Visa'] },
  ]
  const after: CategoryConfig[] = [
    {
      id: 'travel',
      name: 'Travel',
      enabled: true,
      items: ['Permit', 'Visa', 'Passport'],
    },
  ]

  /** A won game saved before `Passport` was added to the configuration. */
  function savedWonGame(): MemoryStorage {
    const state = createGame({ categories: before, seed: 1, now: 0 })
    const [permit, visa] = pair(bubblesOf(state, 'travel'))
    merge(state, permit.id, visa.id)
    recordCategoryCompletions(state)
    checkWin(state)

    const storage = new MemoryStorage()
    saveGame(state, storage)
    return storage
  }

  it('pings when the new items complete a category again', () => {
    const state = loadGame(after, savedWonGame())
    expect(state).not.toBeNull()
    if (state === null) return

    const [group, added] = pair(bubblesOf(state, 'travel'))

    // A word merged into a group would normally only ping one time in four, so
    // a random value above the threshold proves the completion forced the ping.
    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.99,
      fetchImpl: mockFetch(fetchMock),
      endpoint: 'https://example.test/20x20-stats',
    })

    const aWords = group.wordIds.length
    const bWords = added.wordIds.length
    merge(state, group.id, added.id)
    const completed = recordCategoryCompletions(state)
    analytics.recordMerge(aWords, bWords, completed.length > 0)

    expect(completed).toEqual(['travel'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('recordMistake', () => {
  it('records the categories and words of a rejected merge', () => {
    const state = makeTwoCategoryState()
    const permit = bubbleFor(state, 'Permit')
    const apple = bubbleFor(state, 'Apple')

    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
    })

    analytics.recordMistake(permit.id, apple.id)

    expect(analytics.stats().recentMistakes).toEqual([
      {
        draggedCategory: 'Travel',
        targetCategory: 'Food',
        draggedWords: ['Permit'],
        targetWords: ['Apple'],
      },
    ])
  })

  it('lists the newest mistake first', () => {
    const state = makeTwoCategoryState()
    const permit = bubbleFor(state, 'Permit')
    const visa = bubbleFor(state, 'Visa')
    const apple = bubbleFor(state, 'Apple')
    const bread = bubbleFor(state, 'Bread')

    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
    })

    analytics.recordMistake(permit.id, apple.id)
    analytics.recordMistake(visa.id, bread.id)

    expect(
      analytics.stats().recentMistakes.map((pair) => pair.draggedWords),
    ).toEqual([['Visa'], ['Permit']])
  })

  it('keeps only the ten most recent mistakes', () => {
    const state = makeTwoCategoryState()
    const permit = bubbleFor(state, 'Permit')
    const apple = bubbleFor(state, 'Apple')

    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
    })

    for (let i = 0; i < RECENT_MISTAKE_LIMIT + 2; i += 1) {
      analytics.recordMistake(permit.id, apple.id)
    }

    expect(analytics.stats().recentMistakes).toHaveLength(RECENT_MISTAKE_LIMIT)
  })

  it('persists mistakes until the next ping', () => {
    const storage = new MemoryStorage()
    const state = makeTwoCategoryState()
    const permit = bubbleFor(state, 'Permit')
    const apple = bubbleFor(state, 'Apple')

    const analytics = createAnalytics({
      state,
      storage,
      playerStorage: storage,
      random: () => 0.5,
    })

    analytics.recordMistake(permit.id, apple.id)

    const reloaded = loadAnalyticsStats(analytics.stats().playerId, storage)
    expect(reloaded.recentMistakes).toEqual(analytics.stats().recentMistakes)
  })

  it('reports the mistakes in the next ping and then clears them', () => {
    const state = makeTwoCategoryState()
    const permit = bubbleFor(state, 'Permit')
    const apple = bubbleFor(state, 'Apple')

    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.1,
      fetchImpl: mockFetch(fetchMock),
      endpoint: 'https://example.test/20x20-stats',
    })

    analytics.recordMistake(permit.id, apple.id)
    analytics.recordMerge(1, 1)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse(must(fetchMock.mock.calls[0])[1].body)
    expect(body.recentMistakes).toHaveLength(1)
    expect(analytics.stats().recentMistakes).toEqual([])
  })

  it('keeps the mistakes when a merge does not ping', () => {
    const state = makeTwoCategoryState()
    const permit = bubbleFor(state, 'Permit')
    const apple = bubbleFor(state, 'Apple')

    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.9,
      fetchImpl: mockFetch(fetchMock),
    })

    analytics.recordMistake(permit.id, apple.id)
    analytics.recordMerge(1, 1)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(analytics.stats().recentMistakes).toHaveLength(1)
  })
})

describe('recordCategoryName', () => {
  it('reports the current name of a changed category', () => {
    const state = makeState(['Permit', 'Visa', 'Lonely'])
    const permit = bubbleFor(state, 'Permit')
    const visa = bubbleFor(state, 'Visa')
    merge(state, permit.id, visa.id)
    const group = state.bubbles.find((bubble) => bubble.wordIds.length === 2)
    if (group === undefined) throw new Error('expected a merged group')
    group.label = 'Travel docs'

    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
    })
    analytics.recordCategoryName(group.categoryId)

    expect(buildPayload(state, analytics.stats()).categoryNames).toEqual({
      [group.categoryId]: 'Travel docs',
    })
  })

  it('lists several names for a category with disjoint named groups', () => {
    const state = makeState(['a', 'b', 'c', 'd'])
    const a = bubbleFor(state, 'a')
    const b = bubbleFor(state, 'b')
    const c = bubbleFor(state, 'c')
    const d = bubbleFor(state, 'd')
    merge(state, a.id, b.id)
    merge(state, c.id, d.id)
    const groups = state.bubbles.filter((bubble) => bubble.wordIds.length === 2)
    must(groups[0]).label = 'First'
    must(groups[1]).label = 'Second'

    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
    })
    analytics.recordCategoryName('category')

    const names = buildPayload(state, analytics.stats()).categoryNames.category
    expect(Array.isArray(names)).toBe(true)
    expect(names).toEqual(expect.arrayContaining(['First', 'Second']))
  })

  it('reports a category with no current name as an empty list', () => {
    const state = makeState(['Permit', 'Visa', 'Lonely'])
    const permit = bubbleFor(state, 'Permit')
    const visa = bubbleFor(state, 'Visa')
    merge(state, permit.id, visa.id)

    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
    })
    analytics.recordCategoryName('category')

    expect(buildPayload(state, analytics.stats()).categoryNames).toEqual({
      category: [],
    })
  })

  it('reports the names in the next ping and then clears them', () => {
    const state = makeState(['a', 'b', 'c', 'd'])
    const a = bubbleFor(state, 'a')
    const b = bubbleFor(state, 'b')
    const c = bubbleFor(state, 'c')
    const d = bubbleFor(state, 'd')
    merge(state, a.id, b.id)
    merge(state, c.id, d.id)
    const groups = state.bubbles.filter((bubble) => bubble.wordIds.length === 2)
    must(groups[0]).label = 'First'

    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    const analytics = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.5,
      fetchImpl: mockFetch(fetchMock),
      endpoint: 'https://example.test/20x20-stats',
    })
    analytics.recordCategoryName('category')

    // Two groups merging always pings, which reports and clears the names.
    analytics.recordMerge(2, 2)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse(must(fetchMock.mock.calls[0])[1].body)
    expect(body.categoryNames).toEqual({ category: 'First' })
    expect(analytics.stats().changedCategoryIds).toEqual([])
  })
})

describe('merge compression', () => {
  function hasReference(node: unknown): boolean {
    if (typeof node === 'number') return true
    if (!Array.isArray(node)) return false
    return node.some(hasReference)
  }

  function okResponse(cursor: string): Response {
    return new Response(JSON.stringify({ cursor }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  function twoGroupState(): GameState {
    const state = makeState(['a', 'b', 'c', 'd'])
    const a = bubbleFor(state, 'a')
    const b = bubbleFor(state, 'b')
    const c = bubbleFor(state, 'c')
    const d = bubbleFor(state, 'd')
    merge(state, a.id, b.id)
    merge(state, c.id, d.id)
    return state
  }

  function mergeTheTwoGroups(state: GameState): void {
    const groups = state.bubbles.filter((bubble) => bubble.wordIds.length === 2)
    merge(state, must(groups[0]).id, must(groups[1]).id)
  }

  function recorder(state: GameState, fetchMock: FetchLike) {
    return createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.99,
      fetchImpl: mockFetch(fetchMock),
      endpoint: 'https://example.test/20x20-stats',
    })
  }

  it('compresses a ping against the previous one and names its cursor', async () => {
    const state = twoGroupState()
    const fetchMock = vi.fn().mockResolvedValue(okResponse('100'))
    const analytics = recorder(state, fetchMock)

    analytics.recordMerge(2, 2)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    mergeTheTwoGroups(state)
    analytics.recordMerge(2, 2)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))

    const first = JSON.parse(must(fetchMock.mock.calls[0])[1].body)
    const second = JSON.parse(must(fetchMock.mock.calls[1])[1].body)

    // The first ping has no base, so it is sent in full and names no base.
    expect(hasReference(first.merges)).toBe(false)
    expect(first.mergeBaseCursor).toBeUndefined()
    // The second refers back to the first, names its cursor, and expands to the
    // current board.
    expect(hasReference(second.merges)).toBe(true)
    expect(second.mergeBaseCursor).toBe('100')
    expect(decompressMerges(second.merges, first.merges)).toEqual(
      currentMerges(state),
    )
  })

  it('sends the next ping uncompressed after a failed send', async () => {
    const state = twoGroupState()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 400 }))
      .mockResolvedValue(okResponse('200'))
    const analytics = recorder(state, fetchMock)

    analytics.recordMerge(2, 2)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    mergeTheTwoGroups(state)
    analytics.recordMerge(2, 2)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))

    const second = JSON.parse(must(fetchMock.mock.calls[1])[1].body)
    expect(hasReference(second.merges)).toBe(false)
    expect(second.mergeBaseCursor).toBeUndefined()
    expect(second.merges).toEqual(currentMerges(state))
  })

  it('does not compress when the backend reports no cursor', async () => {
    const state = twoGroupState()
    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    const analytics = recorder(state, fetchMock)

    analytics.recordMerge(2, 2)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    mergeTheTwoGroups(state)
    analytics.recordMerge(2, 2)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))

    const second = JSON.parse(must(fetchMock.mock.calls[1])[1].body)
    expect(hasReference(second.merges)).toBe(false)
    expect(second.mergeBaseCursor).toBeUndefined()
  })

  it('numbers only top-level groups, so a sub-group cannot shift a later one', async () => {
    // A board with a group that has a sub-group plus a second top-level group.
    const state = makeState(['a', 'b', 'c', 'd', 'e', 'f'])
    merge(state, bubbleFor(state, 'a').id, bubbleFor(state, 'b').id)
    merge(state, bubbleFor(state, 'c').id, bubbleFor(state, 'd').id)
    merge(state, bubbleFor(state, 'a').id, bubbleFor(state, 'c').id)
    merge(state, bubbleFor(state, 'e').id, bubbleFor(state, 'f').id)

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse('100'))
      .mockResolvedValueOnce(okResponse('200'))
    const analytics = recorder(state, fetchMock)

    analytics.recordMerge(2, 2)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    merge(state, bubbleFor(state, 'a').id, bubbleFor(state, 'e').id)
    analytics.recordMerge(2, 2)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))

    const first = JSON.parse(must(fetchMock.mock.calls[0])[1].body)
    const second = JSON.parse(must(fetchMock.mock.calls[1])[1].body)

    expect(hasReference(second.merges)).toBe(true)
    // Decompressing through the real path must restore the exact board.
    const pings = [
      { playerId: first.playerId, cursor: '100', merges: first.merges },
      {
        playerId: second.playerId,
        cursor: '200',
        mergeBaseCursor: second.mergeBaseCursor,
        merges: second.merges,
      },
    ]
    expect(must(decompressPings(pings)[1]).merges).toEqual(currentMerges(state))
  })
})
