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
  ANALYTICS_STATS_KEY,
  loadAnalyticsStats,
  MAX_RECENT_SEARCH_BYTES,
  RECENT_SEARCH_LIMIT,
  saveAnalyticsStats,
  truncateUtf8,
} from '../src/analytics/stats.ts'
import type { AnalyticsStats } from '../src/analytics/types.ts'
import { GIT_COMMIT } from '../src/analytics/version.ts'
import type { CategoryConfig } from '../src/data/schema.ts'
import { createGame } from '../src/game/createGame.ts'
import {
  countLeaves,
  currentMerges,
  isMergeNode,
  mergeStructures,
} from '../src/game/mergeTree.ts'
import { tryMerge } from '../src/game/merge.ts'
import type { GameState } from '../src/game/types.ts'

class MemoryStorage {
  private readonly data = new Map<string, string>()

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
}

function makeCategories(items: string[]): CategoryConfig[] {
  return [{ id: 'category', name: 'Category', enabled: true, items }]
}

function makeState(items: string[]): GameState {
  return createGame({ categories: makeCategories(items), seed: 1, now: 0 })
}

function bubbleFor(state: GameState, text: string) {
  const bubble = state.bubbles.find((candidate) => {
    const word = state.words.get(candidate.wordIds[0])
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
    recentSearches: [],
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
      recentSearches: ['visa'],
      merges: [['Permit', 'Visa']],
      gitCommit: GIT_COMMIT,
    })
  })
})

describe('GIT_COMMIT', () => {
  it('is a non-empty string', () => {
    expect(typeof GIT_COMMIT).toBe('string')
    expect(GIT_COMMIT.length).toBeGreaterThan(0)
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
  it('posts JSON and never throws on failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }))
    const payload = buildPayload(makeState(['a']), stats())

    await submitAnalytics(
      payload,
      fetchMock as unknown as typeof fetch,
      'https://example.test/20x20-stats',
    )

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://example.test/20x20-stats')
    expect(init.method).toBe('POST')
    expect(init.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(init.body)).toEqual(payload)

    const failing = vi.fn().mockRejectedValue(new Error('offline'))
    await expect(
      submitAnalytics(payload, failing as unknown as typeof fetch),
    ).resolves.toBeUndefined()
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
      recentSearches: [],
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
      fetchImpl: fetchMock as unknown as typeof fetch,
      endpoint: 'https://example.test/20x20-stats',
    })

    analytics.recordMerge(2, 2)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    const groups = (body.merges as unknown[][])
      .map((group) => JSON.stringify(group))
      .sort()
    expect(groups).toEqual(
      [JSON.stringify(['a', 'b']), JSON.stringify(['c', 'd'])].sort(),
    )
  })

  it('only pings one time in four when a single word is involved', () => {
    const state = makeState(['a', 'b'])

    const never = vi.fn().mockResolvedValue(new Response(null))
    const quiet = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.9,
      fetchImpl: never as unknown as typeof fetch,
    })
    quiet.recordMerge(1, 1)
    expect(never).not.toHaveBeenCalled()

    const always = vi.fn().mockResolvedValue(new Response(null))
    const loud = createAnalytics({
      state,
      storage: new MemoryStorage(),
      playerStorage: new MemoryStorage(),
      random: () => 0.1,
      fetchImpl: always as unknown as typeof fetch,
    })
    loud.recordMerge(1, 1)
    expect(always).toHaveBeenCalledTimes(1)
  })
})
