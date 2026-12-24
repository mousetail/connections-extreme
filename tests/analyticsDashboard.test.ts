import { describe, expect, it } from 'vitest'
import type { CategoryConfig } from '../src/data/schema.ts'
import { analyze, collectLeaves, independentMergePairs, normalizeWord } from '../scripts/analytics/analyze.ts'
import { fetchAllPings } from '../scripts/analytics/fetch.ts'
import { renderDashboard } from '../scripts/analytics/render.ts'
import type { Ping } from '../scripts/analytics/types.ts'

function ping(overrides: Partial<Ping> & { playerId: string }): Ping {
  return {
    mistakes: 0,
    dragsWithoutMerge: 0,
    searches: 0,
    recentSearches: [],
    merges: [],
    receivedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

const categories: CategoryConfig[] = [
  { id: 'a', name: 'Alpha', enabled: true, items: ['a1', 'a2', 'a3'] },
  { id: 'b', name: 'Beta', enabled: true, items: ['b1', 'b2', 'b3'] },
  { id: 'off', name: 'Disabled', enabled: false, items: ['x1'] },
]

describe('collectLeaves', () => {
  it('flattens nested merge structures in order', () => {
    expect(collectLeaves(['a', ['b', 'c'], ['d', ['e']]])).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('returns a single word for a leaf', () => {
    expect(collectLeaves('solo')).toEqual(['solo'])
  })
})

describe('independentMergePairs', () => {
  it('returns no pairs for a single word', () => {
    expect(independentMergePairs('a')).toEqual([])
  })

  it('returns the first two leaves of a flat list', () => {
    expect(independentMergePairs(['a', 'b', 'c'])).toEqual([['a', 'b']])
  })

  it('descends into a nested group', () => {
    expect(independentMergePairs(['a', ['b', 'c']])).toEqual([['b', 'c']])
    expect(independentMergePairs(['a', ['b', ['c', 'd']]])).toEqual([['c', 'd']])
  })

  it('descends into a leading nested group', () => {
    expect(independentMergePairs([['a', 'b'], 'c'])).toEqual([['a', 'b']])
  })

  it('returns every sub-group that was merged in whole', () => {
    expect(independentMergePairs(['a', 'b', ['c', 'd'], ['e', 'f']])).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e', 'f'],
    ])
  })

  it('does not pair a word that was already in a group', () => {
    // gamma and alpha merged first, so alpha+beta is not an independent merge.
    expect(independentMergePairs(['gamma', 'alpha', 'beta'])).toEqual([['gamma', 'alpha']])
    expect(independentMergePairs(['alpha', 'gamma', 'beta'])).toEqual([['alpha', 'gamma']])
  })
})

describe('normalizeWord', () => {
  it('lowercases, trims and collapses whitespace', () => {
    expect(normalizeWord('  Taj   Mahal ')).toBe('taj mahal')
  })
})

describe('analyze', () => {
  const pings: Ping[] = [
    ping({
      playerId: 'p1',
      mistakes: 1,
      dragsWithoutMerge: 2,
      searches: 1,
      recentSearches: ['a1'],
      merges: [
        ['a1', 'a2'],
        ['b1', 'b2', 'b3'],
      ],
    }),
    ping({
      playerId: 'p1',
      mistakes: 2,
      dragsWithoutMerge: 3,
      searches: 2,
      recentSearches: ['a1', 'b1'],
      merges: [['a1', 'a2', 'a3']],
    }),
    ping({ playerId: 'p2' }),
  ]

  const analysis = analyze({ pings, categories, generatedAt: '2026-02-01T00:00:00Z' })

  it('summarises the overview', () => {
    expect(analysis.overview.totalPings).toBe(3)
    expect(analysis.overview.uniquePlayers).toBe(2)
    expect(analysis.overview.avgMistakes).toBe(1)
    expect(analysis.overview.avgDrags).toBe(1.5)
    expect(analysis.overview.avgSearches).toBe(1)
    expect(analysis.overview.avgMergesPerPing).toBe(1)
    expect(analysis.overview.totalMerges).toBe(3)
    expect(analysis.overview.totalMergedWords).toBe(8)
    expect(analysis.overview.avgPingsPerPlayer).toBe(1.5)
  })

  it('only includes enabled categories', () => {
    expect(analysis.categories.map((category) => category.id).sort()).toEqual(['a', 'b'])
  })

  it('computes category completion and merge rates', () => {
    const alpha = analysis.categories.find((category) => category.id === 'a')
    expect(alpha?.totalItems).toBe(3)
    expect(alpha?.completions).toBe(1)
    expect(alpha?.completionRate).toBeCloseTo(1 / 3)
    expect(alpha?.almostCompletions).toBe(2)
    expect(alpha?.almostRate).toBeCloseTo(2 / 3)
    expect(alpha?.mergeRate).toBeCloseTo(2 / 3)
    expect(alpha?.avgLargestGroup).toBeCloseTo(5 / 3)
    expect(alpha?.maxLargestGroup).toBe(3)

    const beta = analysis.categories.find((category) => category.id === 'b')
    expect(beta?.completions).toBe(1)
    expect(beta?.almostCompletions).toBe(1)
    expect(beta?.mergeRate).toBeCloseTo(1 / 3)
  })

  it('computes word group sizes with unmerged words counting as size 1', () => {
    const a1 = analysis.words.find((word) => word.text === 'a1')
    expect(a1?.mergeCount).toBe(2)
    expect(a1?.mergeRate).toBeCloseTo(2 / 3)
    expect(a1?.avgGroupSize).toBeCloseTo(2)
    expect(a1?.avgGroupSizeWhenMerged).toBeCloseTo(2.5)
    expect(a1?.maxGroupSize).toBe(3)

    const a3 = analysis.words.find((word) => word.text === 'a3')
    expect(a3?.mergeCount).toBe(1)
    expect(a3?.avgGroupSize).toBeCloseTo(5 / 3)
  })

  it('ranks the most common independent merges', () => {
    // Only p1's latest board counts, which holds the a-group.
    expect(analysis.pairs.independentMerges).toEqual([{ a: 'a1', b: 'a2', players: 1 }])
  })

  it('counts co-occurring pairs', () => {
    expect(analysis.pairs.coOccurrence).toEqual([
      { a: 'a1', b: 'a2', players: 1 },
      { a: 'a1', b: 'a3', players: 1 },
      { a: 'a2', b: 'a3', players: 1 },
    ])
  })

  it('aggregates search terms per player', () => {
    const a1 = analysis.searches.find((search) => search.term === 'a1')
    expect(a1).toEqual({ term: 'a1', players: 1, occurrences: 2 })
    const b1 = analysis.searches.find((search) => search.term === 'b1')
    expect(b1).toEqual({ term: 'b1', players: 1, occurrences: 1 })
  })

  it('records the highest counter per player', () => {
    const p1 = analysis.players.find((player) => player.playerId === 'p1')
    expect(p1).toEqual({ playerId: 'p1', pings: 2, mistakes: 2, drags: 3, searches: 2 })
  })

  it('groups pings by client build', () => {
    const versioned = analyze({
      pings: [
        ping({ playerId: 'p1', gitCommit: 'abc' }),
        ping({ playerId: 'p2', gitCommit: 'abc' }),
        ping({ playerId: 'p1', gitCommit: 'def' }),
        ping({ playerId: 'p3' }),
      ],
      categories,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    expect(versioned.versions).toEqual([
      {
        commit: 'abc',
        pings: 2,
        players: 2,
        firstPing: '2026-01-01T00:00:00Z',
        lastPing: '2026-01-01T00:00:00Z',
      },
      {
        commit: 'def',
        pings: 1,
        players: 1,
        firstPing: '2026-01-01T00:00:00Z',
        lastPing: '2026-01-01T00:00:00Z',
      },
      {
        commit: 'unknown',
        pings: 1,
        players: 1,
        firstPing: '2026-01-01T00:00:00Z',
        lastPing: '2026-01-01T00:00:00Z',
      },
    ])
  })

  it('handles an empty ping list', () => {
    const empty = analyze({ pings: [], categories, generatedAt: '2026-02-01T00:00:00Z' })
    expect(empty.overview.totalPings).toBe(0)
    expect(empty.overview.avgMergesPerPing).toBe(0)
    expect(empty.categories.every((category) => category.completionRate === 0)).toBe(true)
    expect(empty.categories.every((category) => category.almostRate === 0)).toBe(true)
  })
})

describe('analyze (per-player pair counting)', () => {
  it('counts a pair once per player, not once per ping', () => {
    const pings: Ping[] = [
      ping({ playerId: 'p1', receivedAt: '2026-01-01T00:00:00Z', merges: [['a1', 'a2']] }),
      ping({ playerId: 'p1', receivedAt: '2026-01-02T00:00:00Z', merges: [['a1', 'a2']] }),
      ping({ playerId: 'p1', receivedAt: '2026-01-03T00:00:00Z', merges: [['a1', 'a2']] }),
      ping({ playerId: 'p2', receivedAt: '2026-01-01T00:00:00Z', merges: [['a1', 'a2']] }),
    ]
    const analysis = analyze({ pings, categories, generatedAt: '2026-02-01T00:00:00Z' })
    expect(analysis.pairs.independentMerges).toEqual([{ a: 'a1', b: 'a2', players: 2 }])
    expect(analysis.pairs.coOccurrence).toEqual([{ a: 'a1', b: 'a2', players: 2 }])
  })

  it("uses each player's latest board", () => {
    // A restart: only the most recent board should count.
    const pings: Ping[] = [
      ping({ playerId: 'p1', receivedAt: '2026-01-01T00:00:00Z', merges: [['a1', 'a2']] }),
      ping({ playerId: 'p1', receivedAt: '2026-01-02T00:00:00Z', merges: [['b1', 'b2']] }),
    ]
    const analysis = analyze({ pings, categories, generatedAt: '2026-02-01T00:00:00Z' })
    expect(analysis.pairs.independentMerges).toEqual([{ a: 'b1', b: 'b2', players: 1 }])
  })
})

describe('analyze (completion tolerance)', () => {
  // 7 items so the tolerance is a whole word: floor(7 * 0.15) = 1.
  const big: CategoryConfig[] = [
    { id: 'big', name: 'Big', enabled: true, items: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7'] },
  ]

  it('counts a full group of old words as a completion', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'old']] })],
      categories: big,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const category = analysis.categories[0]
    expect(category.totalItems).toBe(7)
    expect(category.completions).toBe(1)
    expect(category.almostCompletions).toBe(1)
  })

  it('does not count a group that is one word short of the current config', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['w1', 'w2', 'w3', 'w4', 'w5', 'w6']] })],
      categories: big,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const category = analysis.categories[0]
    expect(category.completions).toBe(0)
    expect(category.almostCompletions).toBe(1)
  })

  it('does not count a group that is two words short of the current config', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['w1', 'w2', 'w3', 'w4', 'w5']] })],
      categories: big,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const category = analysis.categories[0]
    expect(category.completions).toBe(0)
    expect(category.almostCompletions).toBe(0)
  })
})

describe('fetchAllPings', () => {
  function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }

  it('follows the cursor until has_more is false', async () => {
    const urls: string[] = []
    const pages = [
      {
        pings: [{ playerId: 'p1', mistakes: 0, dragsWithoutMerge: 0, searches: 0, recentSearches: [], merges: [], receivedAt: 'x' }],
        next_cursor: '2',
        has_more: true,
      },
      {
        pings: [{ playerId: 'p2', mistakes: 0, dragsWithoutMerge: 0, searches: 0, recentSearches: [], merges: [], receivedAt: 'y' }],
        next_cursor: '3',
        has_more: false,
      },
    ]

    const fetchImpl = (async (input: string | URL) => {
      urls.push(String(input))
      const page = pages[urls.length - 1]
      return jsonResponse(page)
    }) as typeof fetch

    const pings = await fetchAllPings({ token: 't', baseUrl: 'https://example.test', fetchImpl })
    expect(pings.map((p) => p.playerId)).toEqual(['p1', 'p2'])
    expect(urls).toHaveLength(2)
    expect(urls[0]).toContain('limit=500')
    expect(urls[0]).not.toContain('cursor=')
    expect(urls[1]).toContain('cursor=2')
  })

  it('drops malformed pings and coerces missing fields', async () => {
    const fetchImpl = (async () =>
      jsonResponse({
        pings: [
          { playerId: 'ok', merges: [['a', 'b'], 'not-a-group', ['c']] },
          { mistakes: 5 },
          'nonsense',
        ],
        has_more: false,
      })) as typeof fetch

    const pings = await fetchAllPings({ token: 't', fetchImpl })
    expect(pings).toHaveLength(1)
    expect(pings[0].playerId).toBe('ok')
    expect(pings[0].mistakes).toBe(0)
    expect(pings[0].merges).toEqual([['a', 'b'], ['c']])
  })

  it('preserves the reported git commit', async () => {
    const fetchImpl = (async () =>
      jsonResponse({
        pings: [{ playerId: 'p', gitCommit: 'abc123', merges: [] }],
        has_more: false,
      })) as typeof fetch

    const pings = await fetchAllPings({ token: 't', fetchImpl })
    expect(pings[0].gitCommit).toBe('abc123')
  })

  it('throws a descriptive error on a failed request', async () => {
    const fetchImpl = (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch
    await expect(fetchAllPings({ token: 'bad', fetchImpl })).rejects.toThrow(/401/)
  })
})

describe('renderDashboard', () => {
  const analysis = analyze({
    pings: [
      ping({
        playerId: 'p1',
        merges: [['a1', 'a2']],
        recentSearches: ['a1'],
      }),
    ],
    categories,
    generatedAt: '2026-02-01T00:00:00Z',
  })

  const html = renderDashboard(analysis)

  it('produces a complete HTML document', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('</html>')
    expect(html).toContain('<style>')
  })

  it('includes the category names and search terms', () => {
    expect(html).toContain('Alpha')
    expect(html).toContain('Beta')
    expect(html).toContain('a1')
  })

  it('renders the almost-completion bar and legend', () => {
    expect(html).toContain('bar-fill-almost')
    expect(html).toContain('almost completed')
  })

  it('renders the config versions section', () => {
    expect(html).toContain('Config versions')
  })

  it('escapes HTML in user content', () => {
    const evil = analyze({
      pings: [ping({ playerId: 'p1', recentSearches: ['<script>alert(1)</script>'] })],
      categories,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const output = renderDashboard(evil)
    expect(output).not.toContain('<script>alert(1)</script>')
    expect(output).toContain('&lt;script&gt;')
  })
})
