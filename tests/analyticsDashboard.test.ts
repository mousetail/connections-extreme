import { describe, expect, it } from 'vitest'
import type { CategoryConfig } from '../src/data/schema.ts'
import { normalizeItem } from '../src/data/validate.ts'
import { structureLeaves } from '../src/game/mergeTree.ts'
import { analyze, independentMergePairs } from '../scripts/analytics/analyze.ts'
import { fetchAllPings } from '../scripts/analytics/fetch.ts'
import { renderDashboard } from '../scripts/analytics/render.ts'
import type { Ping } from '../scripts/analytics/types.ts'
import { mockFetch } from './helpers/index.ts'
import { must } from './support.ts'

function ping(overrides: Partial<Ping> & { playerId: string }): Ping {
  return {
    mistakes: 0,
    dragsWithoutMerge: 0,
    searches: 0,
    partialSearches: 0,
    customCategoryNames: 0,
    centerUses: 0,
    shuffleUses: 0,
    duckduckgoLookups: 0,
    wikipediaLookups: 0,
    colorChanges: 0,
    categoryNames: {},
    recentSearches: [],
    recentMistakes: [],
    merges: [],
    reportsMistakes: true,
    receivedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

const categories: CategoryConfig[] = [
  { id: 'a', name: 'Alpha', enabled: true, items: ['a1', 'a2', 'a3'] },
  { id: 'b', name: 'Beta', enabled: true, items: ['b1', 'b2', 'b3'] },
  { id: 'off', name: 'Disabled', enabled: false, items: ['x1'] },
]

describe('structureLeaves', () => {
  it('flattens nested merge structures in order', () => {
    expect(structureLeaves(['a', ['b', 'c'], ['d', ['e']]])).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('returns a single word for a leaf', () => {
    expect(structureLeaves('solo')).toEqual(['solo'])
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

describe('normalizeItem', () => {
  it('lowercases, trims and collapses whitespace', () => {
    expect(normalizeItem('  Taj   Mahal ')).toBe('taj mahal')
  })
})

describe('analyze', () => {
  const pings: Ping[] = [
    ping({
      playerId: 'p1',
      mistakes: 1,
      dragsWithoutMerge: 2,
      searches: 1,
      partialSearches: 4,
      customCategoryNames: 1,
      centerUses: 2,
      shuffleUses: 0,
      duckduckgoLookups: 1,
      wikipediaLookups: 0,
      colorChanges: 3,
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
      partialSearches: 5,
      customCategoryNames: 2,
      centerUses: 3,
      shuffleUses: 1,
      duckduckgoLookups: 1,
      wikipediaLookups: 2,
      colorChanges: 4,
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
    expect(analysis.overview.avgPartialSearches).toBe(2.5)
    expect(analysis.overview.avgCustomCategoryNames).toBe(1)
    expect(analysis.overview.avgCenterUses).toBe(1.5)
    expect(analysis.overview.avgShuffleUses).toBe(0.5)
    expect(analysis.overview.avgDuckDuckGoLookups).toBe(0.5)
    expect(analysis.overview.avgWikipediaLookups).toBe(1)
    expect(analysis.overview.avgColorChanges).toBe(2)
    expect(analysis.overview.avgMergesPerPing).toBe(1)
    expect(analysis.overview.avgMergesPerPlayer).toBe(0.5)
    expect(analysis.overview.totalMerges).toBe(3)
    expect(analysis.overview.totalMergedWords).toBe(8)
    expect(analysis.overview.avgPingsPerPlayer).toBe(1.5)
  })

  it('only includes enabled categories', () => {
    expect(analysis.categories.map((category) => category.id).sort()).toEqual(['a', 'b'])
  })

  it('computes category completion and merge rates per player', () => {
    // Only p1's latest board counts, and it holds the completed a-group.
    const alpha = analysis.categories.find((category) => category.id === 'a')
    expect(alpha?.totalItems).toBe(3)
    expect(alpha?.players).toBe(1)
    expect(alpha?.mergedPlayers).toBe(1)
    expect(alpha?.completions).toBe(1)
    expect(alpha?.completionRate).toBe(1)
    expect(alpha?.almostCompletions).toBe(1)
    expect(alpha?.almostRate).toBe(1)
    expect(alpha?.mergeRate).toBe(1)
    expect(alpha?.avgLargestGroup).toBe(3)
    expect(alpha?.maxLargestGroup).toBe(3)

    // p2 never engaged with beta, so it is not counted at all.
    const beta = analysis.categories.find((category) => category.id === 'b')
    expect(beta?.players).toBe(0)
    expect(beta?.completions).toBe(0)
    expect(beta?.almostCompletions).toBe(0)
    expect(beta?.mergeRate).toBe(0)
  })

  it('computes word group sizes with unmerged words counting as size 1', () => {
    const a1 = analysis.words.find((word) => word.text === 'a1')
    expect(a1?.players).toBe(1)
    expect(a1?.mergeCount).toBe(1)
    expect(a1?.mergeRate).toBe(1)
    expect(a1?.avgGroupSize).toBe(3)
    expect(a1?.avgGroupSizeWhenMerged).toBe(3)
    expect(a1?.maxGroupSize).toBe(3)

    const a3 = analysis.words.find((word) => word.text === 'a3')
    expect(a3?.mergeCount).toBe(1)
    expect(a3?.avgGroupSize).toBe(3)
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
    expect(p1).toEqual({
      playerId: 'p1',
      pings: 2,
      mistakes: 2,
      drags: 3,
      searches: 2,
      partialSearches: 5,
      customCategoryNames: 2,
      centerUses: 3,
      shuffleUses: 1,
      duckduckgoLookups: 1,
      wikipediaLookups: 2,
      colorChanges: 4,
    })
  })

  it('aggregates custom category names per player', () => {
    const named = analyze({
      pings: [
        ping({ playerId: 'p1', categoryNames: { a: 'Foo' } }),
        ping({ playerId: 'p2', categoryNames: { a: ['Foo', 'Bar'] } }),
      ],
      categories,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const a = named.categoryNames.find((entry) => entry.id === 'a')
    expect(a?.name).toBe('Alpha')
    expect(a?.names).toEqual([
      { name: 'Foo', players: 2 },
      { name: 'Bar', players: 1 },
    ])
  })

  it("uses each player's latest reported names", () => {
    const named = analyze({
      pings: [
        ping({
          playerId: 'p1',
          receivedAt: '2026-01-01T00:00:00Z',
          categoryNames: { a: 'Old' },
        }),
        ping({
          playerId: 'p1',
          receivedAt: '2026-01-02T00:00:00Z',
          categoryNames: { a: 'New' },
        }),
      ],
      categories,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const a = named.categoryNames.find((entry) => entry.id === 'a')
    expect(a?.names).toEqual([{ name: 'New', players: 1 }])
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

describe('analyze (per-player board stats)', () => {
  it('counts a category once per player, using the latest board', () => {
    const pings: Ping[] = [
      ping({ playerId: 'p1', receivedAt: '2026-01-01T00:00:00Z', merges: [['a1', 'a2']] }),
      ping({ playerId: 'p1', receivedAt: '2026-01-02T00:00:00Z', merges: [['a1', 'a2', 'a3']] }),
      ping({ playerId: 'p2', receivedAt: '2026-01-01T00:00:00Z', merges: [['a1', 'a2']] }),
    ]
    const analysis = analyze({ pings, categories, generatedAt: '2026-02-01T00:00:00Z' })
    const alpha = analysis.categories.find((category) => category.id === 'a')
    expect(alpha?.players).toBe(2)
    expect(alpha?.mergedPlayers).toBe(2)
    // Only p1's latest board is complete; p2 is one word short.
    expect(alpha?.completions).toBe(1)
    expect(alpha?.completionRate).toBe(0.5)
    expect(alpha?.almostCompletions).toBe(2)
  })

  it('does not count a category a player never engaged with', () => {
    const pings: Ping[] = [
      ping({ playerId: 'p1', merges: [['a1', 'a2']] }),
      ping({ playerId: 'p2', merges: [] }),
    ]
    const analysis = analyze({ pings, categories, generatedAt: '2026-02-01T00:00:00Z' })
    expect(analysis.categories.find((category) => category.id === 'a')?.players).toBe(1)
    expect(analysis.categories.find((category) => category.id === 'b')?.players).toBe(0)
  })
})

describe('analyze (mistake attribution)', () => {
  it('attributes a rejected merge to both categories and their words', () => {
    const pings: Ping[] = [
      ping({
        playerId: 'p1',
        reportsMistakes: true,
        merges: [['a1', 'a2']],
        recentMistakes: [
          {
            draggedCategory: 'a',
            targetCategory: 'b',
            draggedWords: ['a1'],
            targetWords: ['b1'],
          },
        ],
      }),
    ]
    const analysis = analyze({ pings, categories, generatedAt: '2026-02-01T00:00:00Z' })

    const alpha = analysis.categories.find((category) => category.id === 'a')
    expect(alpha?.mistakePlayers).toBe(1)
    expect(alpha?.mistakeRate).toBe(1)

    // Beta was never merged, but the mistake still counts as engagement.
    const beta = analysis.categories.find((category) => category.id === 'b')
    expect(beta?.players).toBe(1)
    expect(beta?.mergedPlayers).toBe(0)
    expect(beta?.mistakePlayers).toBe(1)
    expect(beta?.mistakeRate).toBe(1)

    expect(analysis.words.find((word) => word.text === 'a1')?.mistakePlayers).toBe(1)
    expect(analysis.words.find((word) => word.text === 'b1')?.mistakePlayers).toBe(1)
    expect(analysis.words.find((word) => word.text === 'b1')?.players).toBe(1)
  })

  it('only counts mistake-reporting players in the denominator', () => {
    const pings: Ping[] = [
      ping({
        playerId: 'p1',
        reportsMistakes: true,
        merges: [['a1', 'a2']],
        recentMistakes: [
          {
            draggedCategory: 'a',
            targetCategory: 'b',
            draggedWords: ['a1'],
            targetWords: ['b1'],
          },
        ],
      }),
      ping({ playerId: 'p2', reportsMistakes: false, merges: [['a1', 'a2']] }),
    ]
    const analysis = analyze({ pings, categories, generatedAt: '2026-02-01T00:00:00Z' })
    const alpha = analysis.categories.find((category) => category.id === 'a')
    expect(alpha?.players).toBe(2)
    expect(alpha?.mistakePlayers).toBe(1)
    // p2 cannot report mistakes, so it is not in the denominator.
    expect(alpha?.mistakeRate).toBe(1)
  })
})

describe('analyze (left-out word)', () => {
  const big: CategoryConfig[] = [
    { id: 'big', name: 'Big', enabled: true, items: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7'] },
  ]

  it('marks the single missing word when a player is one short', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['w1', 'w2', 'w3', 'w4', 'w5', 'w6']] })],
      categories: big,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const w7 = analysis.words.find((word) => word.text === 'w7')
    const w1 = analysis.words.find((word) => word.text === 'w1')
    expect(w7?.leftOutCount).toBe(1)
    expect(w7?.leftOutRate).toBe(1)
    expect(w1?.leftOutCount).toBe(0)
  })

  it('does not mark a left-out word when the category is complete', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7']] })],
      categories: big,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    expect(analysis.words.every((word) => word.leftOutCount === 0)).toBe(true)
  })
})

describe('analyze (word difficulty)', () => {
  const difficultyCategories: CategoryConfig[] = [
    { id: 'c', name: 'Charlie', enabled: true, items: ['e1', 'e2', 'e3', 'h1'] },
    { id: 'd', name: 'Delta', enabled: true, items: ['z1', 'z2'] },
  ]

  // Four players merge the three easy words but leave h1 out; two more merge the
  // whole category. h1 is therefore rarely merged and often left out.
  const difficultyPings: Ping[] = [
    ...['p1', 'p2', 'p3', 'p4'].map((playerId) =>
      ping({ playerId, merges: [['e1', 'e2', 'e3']] }),
    ),
    ...['p5', 'p6'].map((playerId) =>
      ping({ playerId, merges: [['e1', 'e2', 'e3', 'h1']] }),
    ),
  ]

  const analysis = analyze({
    pings: difficultyPings,
    categories: difficultyCategories,
    generatedAt: '2026-02-01T00:00:00Z',
  })

  it('scores a rarely merged, often left-out word as harder than its peers', () => {
    const hard = must(analysis.words.find((word) => word.text === 'h1'))
    const easy = must(analysis.words.find((word) => word.text === 'e1'))
    expect(hard.difficulty).toBeGreaterThan(easy.difficulty)
    expect(hard.difficulty).toBeGreaterThan(0)
    expect(easy.difficulty).toBeLessThan(0)
  })

  it('does not flag a word with enough engaged players as low sample', () => {
    const hard = must(analysis.words.find((word) => word.text === 'h1'))
    expect(hard.players).toBe(6)
    expect(hard.lowSample).toBe(false)
  })

  it('flags a word seen by fewer than the minimum players', () => {
    const small = analyze({
      pings: [
        ping({ playerId: 'p1', merges: [['e1', 'e2']] }),
        ping({ playerId: 'p2', merges: [['e1', 'e2']] }),
      ],
      categories: difficultyCategories,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const e1 = must(small.words.find((word) => word.text === 'e1'))
    expect(e1.players).toBe(2)
    expect(e1.lowSample).toBe(true)
  })

  it('leaves words no player engaged with unscored', () => {
    const lonely = analyze({
      pings: [ping({ playerId: 'p1', merges: [['e1', 'e2']] })],
      categories: difficultyCategories,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const z1 = must(lonely.words.find((word) => word.text === 'z1'))
    expect(z1.players).toBe(0)
    expect(z1.difficulty).toBe(0)
    expect(z1.lowSample).toBe(true)
  })
})

describe('analyze (mistakes)', () => {
  it('aggregates confused category pairs per player, ignoring direction', () => {
    const pings: Ping[] = [
      ping({
        playerId: 'p1',
        recentMistakes: [
          {
            draggedCategory: 'travel',
            targetCategory: 'food',
            draggedWords: ['Permit'],
            targetWords: ['Apple'],
          },
        ],
      }),
      ping({
        playerId: 'p1',
        recentMistakes: [
          {
            draggedCategory: 'food',
            targetCategory: 'travel',
            draggedWords: ['Bread'],
            targetWords: ['Visa'],
          },
        ],
      }),
      ping({
        playerId: 'p2',
        recentMistakes: [
          {
            draggedCategory: 'travel',
            targetCategory: 'food',
            draggedWords: ['Permit'],
            targetWords: ['Apple'],
          },
        ],
      }),
    ]

    const analysis = analyze({ pings, categories, generatedAt: '2026-02-01T00:00:00Z' })
    expect(analysis.mistakes).toEqual([
      { a: 'food', b: 'travel', players: 2, occurrences: 3 },
    ])
  })

  it('reports no mistakes for an empty ping list', () => {
    const analysis = analyze({ pings: [], categories, generatedAt: '2026-02-01T00:00:00Z' })
    expect(analysis.mistakes).toEqual([])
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
    const category = must(analysis.categories[0])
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
    const category = must(analysis.categories[0])
    expect(category.completions).toBe(0)
    expect(category.almostCompletions).toBe(1)
  })

  it('does not count a group that is two words short of the current config', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['w1', 'w2', 'w3', 'w4', 'w5']] })],
      categories: big,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const category = must(analysis.categories[0])
    expect(category.completions).toBe(0)
    expect(category.almostCompletions).toBe(0)
  })
})

describe('analyze (solve times)', () => {
  function category(id: string, items: string[]): CategoryConfig {
    return { id, name: id.toUpperCase(), enabled: true, items }
  }

  const solveCategories: CategoryConfig[] = [
    category('a', ['a1', 'a2', 'a3']),
    category('b', ['b1', 'b2', 'b3']),
    category('c', ['c1', 'c2', 'c3']),
  ]

  function solveTime(analysis: ReturnType<typeof analyze>, id: string) {
    return must(analysis.categories.find((entry) => entry.id === id))
  }

  it('attaches the backend medians to the matching categories', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['a1', 'a2', 'a3']] })],
      categories: solveCategories,
      generatedAt: '2026-02-01T00:00:00Z',
      medians: {
        a: { medianMerges: 42, completedPlayers: 3, sampleSize: 5 },
      },
    })

    expect(solveTime(analysis, 'a').solveTime).toEqual({
      medianMerges: 42,
      completedPlayers: 3,
      sampleSize: 5,
    })
    // The endpoint omits categories nobody completed.
    expect(solveTime(analysis, 'b').solveTime).toBeNull()
  })

  it('leaves every solve time empty when the endpoint is unavailable', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['a1', 'a2', 'a3']] })],
      categories: solveCategories,
      generatedAt: '2026-02-01T00:00:00Z',
      medians: null,
    })

    expect(analysis.categories.every((entry) => entry.solveTime === null)).toBe(
      true,
    )
  })

  it('sorts categories by median solve time, hardest first', () => {
    const analysis = analyze({
      pings: [ping({ playerId: 'p1', merges: [['a1', 'a2', 'a3']] })],
      categories: solveCategories,
      generatedAt: '2026-02-01T00:00:00Z',
      medians: {
        a: { medianMerges: 10, completedPlayers: 1, sampleSize: 1 },
        b: { medianMerges: 90, completedPlayers: 1, sampleSize: 1 },
      },
    })

    expect(analysis.categories.map((entry) => entry.id)).toEqual(['b', 'a', 'c'])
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

    const fetchImpl = mockFetch(async (input) => {
      urls.push(String(input))
      const page = pages[urls.length - 1]
      return jsonResponse(page)
    })

    const pings = await fetchAllPings({ token: 't', baseUrl: 'https://example.test', fetchImpl })
    expect(pings.map((p) => p.playerId)).toEqual(['p1', 'p2'])
    expect(urls).toHaveLength(2)
    expect(urls[0]).toContain('limit=500')
    expect(urls[0]).not.toContain('cursor=')
    expect(urls[1]).toContain('cursor=2')
  })

  it('drops malformed pings and coerces missing fields', async () => {
    const fetchImpl = mockFetch(async () =>
      jsonResponse({
        pings: [
          { playerId: 'ok', merges: [['a', 'b'], 'not-a-group', ['c']] },
          { mistakes: 5 },
          'nonsense',
        ],
        has_more: false,
      }))

    const pings = await fetchAllPings({ token: 't', fetchImpl })
    expect(pings).toHaveLength(1)
    expect(must(pings[0]).playerId).toBe('ok')
    expect(must(pings[0]).mistakes).toBe(0)
    expect(must(pings[0]).merges).toEqual([['a', 'b'], ['c']])
  })

  it('marks pings that report the recentMistakes field', async () => {
    const fetchImpl = mockFetch(async () =>
      jsonResponse({
        pings: [
          { playerId: 'old', merges: [] },
          { playerId: 'new', merges: [], recentMistakes: [] },
        ],
        has_more: false,
      }))

    const pings = await fetchAllPings({ token: 't', fetchImpl })
    expect(pings.find((p) => p.playerId === 'old')?.reportsMistakes).toBe(false)
    expect(pings.find((p) => p.playerId === 'new')?.reportsMistakes).toBe(true)
  })

  it('preserves the reported git commit', async () => {
    const fetchImpl = mockFetch(async () =>
      jsonResponse({
        pings: [{ playerId: 'p', gitCommit: 'abc123', merges: [] }],
        has_more: false,
      }))

    const pings = await fetchAllPings({ token: 't', fetchImpl })
    expect(must(pings[0]).gitCommit).toBe('abc123')
  })

  it('decompresses merges against the ping named by mergeBaseCursor', async () => {
    const fetchImpl = mockFetch(async () =>
      jsonResponse({
        pings: [
          { playerId: 'p', cursor: '0', merges: [['Alpha'], ['Beta']] },
          { playerId: 'p', cursor: '100', mergeBaseCursor: '0', merges: [[0, 1]] },
        ],
        has_more: false,
      }))

    const pings = await fetchAllPings({ token: 't', fetchImpl })
    expect(must(pings[0]).merges).toEqual([['Alpha'], ['Beta']])
    expect(must(pings[1]).merges).toEqual([['Alpha', 'Beta']])
  })

  it('resolves the base by cursor, not by player id, when tabs share an id', async () => {
    const fetchImpl = mockFetch(async () =>
      jsonResponse({
        pings: [
          // Tab A's first ping.
          { playerId: 'p', cursor: '0', merges: [['Alpha']] },
          // Tab B's ping, interleaved under the same player id.
          { playerId: 'p', cursor: '100', merges: [['Beta']] },
          // Tab A again, compressed against its own previous ping (cursor 0),
          // not against tab B's ping (the previous ping by player id).
          {
            playerId: 'p',
            cursor: '200',
            mergeBaseCursor: '0',
            merges: [[0, 'Gamma']],
          },
        ],
        has_more: false,
      }))

    const pings = await fetchAllPings({ token: 't', fetchImpl })
    expect(must(pings[2]).merges).toEqual([['Alpha', 'Gamma']])
  })

  it('preserves the ping cursor and mergeBaseCursor', async () => {
    const fetchImpl = mockFetch(async () =>
      jsonResponse({
        pings: [
          { playerId: 'p', cursor: '7', merges: [['Alpha']] },
          { playerId: 'p', cursor: '42', mergeBaseCursor: '7', merges: [[0]] },
        ],
        has_more: false,
      }))

    const pings = await fetchAllPings({ token: 't', fetchImpl })
    expect(must(pings[1]).cursor).toBe('42')
    expect(must(pings[1]).mergeBaseCursor).toBe('7')
  })

  it('throws a descriptive error on a failed request', async () => {
    const fetchImpl = mockFetch(async () => new Response('Unauthorized', { status: 401 }))
    await expect(fetchAllPings({ token: 'bad', fetchImpl })).rejects.toThrow(/401/)
  })
})

describe('fetchAllPings (page cache)', () => {
  function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }

  /** A page of `count` pings, each with a distinct player id. */
  function page(count: number, nextCursor: string | null, hasMore: boolean) {
    return {
      pings: Array.from({ length: count }, (_, index) => ({
        playerId: `p${index}`,
        merges: [],
      })),
      next_cursor: nextCursor,
      has_more: hasMore,
    }
  }

  function memoryCache() {
    const entries = new Map<string, string>()
    return {
      entries,
      read: (key: string) => entries.get(key) ?? null,
      write: (key: string, body: string) => {
        entries.set(key, body)
      },
    }
  }

  it('caches full pages and reuses them on the next run', async () => {
    const cache = memoryCache()
    const urls: string[] = []
    const fetchImpl = mockFetch(async (url) => {
      urls.push(String(url))
      return String(url).includes('cursor=')
        ? jsonResponse(page(10, null, false))
        : jsonResponse(page(500, '500', true))
    })

    const first = await fetchAllPings({ token: 't', fetchImpl, cache })
    expect(first).toHaveLength(510)
    expect(urls).toHaveLength(2)
    // Only the full page is stored; the tail page will grow.
    expect(cache.entries.size).toBe(1)

    urls.length = 0
    const second = await fetchAllPings({ token: 't', fetchImpl, cache })
    expect(second).toHaveLength(510)
    // The first page came from the cache, so only the tail is fetched again.
    expect(urls).toHaveLength(1)
    expect(urls[0]).toContain('cursor=500')
  })

  it('does not cache a page that is not full', async () => {
    const cache = memoryCache()
    const fetchImpl = mockFetch(async () => jsonResponse(page(10, null, false)))

    await fetchAllPings({ token: 't', fetchImpl, cache })
    expect(cache.entries.size).toBe(0)
  })

  it('does not cache the last page even when it is full', async () => {
    // A full page with `has_more: false` is the tail of the log: it gains pings
    // later, so caching it would hide them.
    const cache = memoryCache()
    const fetchImpl = mockFetch(async () => jsonResponse(page(500, null, false)))

    await fetchAllPings({ token: 't', fetchImpl, cache })
    expect(cache.entries.size).toBe(0)
  })

  it('picks up pings appended after a cached run', async () => {
    const cache = memoryCache()
    let pages = [page(500, '500', true), page(10, null, false)]
    const fetchImpl = mockFetch(async (url) => {
      const cursor = new URL(String(url)).searchParams.get('cursor')
      return jsonResponse(cursor === null ? must(pages[0]) : must(pages[1]))
    })

    await fetchAllPings({ token: 't', fetchImpl, cache })
    // New pings arrive, so the tail page grows.
    pages = [page(500, '500', true), page(110, null, false)]

    const pings = await fetchAllPings({ token: 't', fetchImpl, cache })
    expect(pings).toHaveLength(610)
  })

  it('ignores a corrupt cache entry and refetches the page', async () => {
    const cache = memoryCache()
    const fetchImpl = mockFetch(async (url) => {
      const cursor = new URL(String(url)).searchParams.get('cursor')
      return jsonResponse(
        cursor === null ? page(500, '500', true) : page(10, null, false),
      )
    })

    await fetchAllPings({ token: 't', fetchImpl, cache })
    const key = must([...cache.entries.keys()][0])
    cache.entries.set(key, 'not json')

    const pings = await fetchAllPings({ token: 't', fetchImpl, cache })
    expect(pings).toHaveLength(510)
    expect(cache.entries.get(key)).not.toBe('not json')
  })

  it('keys pages by page size so different limits do not collide', async () => {
    const cache = memoryCache()
    const fetchImpl = mockFetch(async (url) => {
      const parsed = new URL(String(url))
      const limit = Number(parsed.searchParams.get('limit'))
      return jsonResponse(
        parsed.searchParams.get('cursor') === null
          ? page(limit, 'next', true)
          : page(1, null, false),
      )
    })

    await fetchAllPings({ token: 't', fetchImpl, cache, limit: 2 })
    await fetchAllPings({ token: 't', fetchImpl, cache, limit: 3 })

    expect(cache.entries.size).toBe(2)
  })

  it('reports whether each page came from the cache', async () => {
    const cache = memoryCache()
    const fetchImpl = mockFetch(async (url) => {
      const cursor = new URL(String(url)).searchParams.get('cursor')
      return jsonResponse(
        cursor === null ? page(500, '500', true) : page(10, null, false),
      )
    })
    const seen: boolean[] = []

    await fetchAllPings({ token: 't', fetchImpl, cache })
    await fetchAllPings({
      token: 't',
      fetchImpl,
      cache,
      onPage: ({ cached }) => seen.push(cached),
    })

    // The full page is replayed from the cache; the tail is fetched again.
    expect(seen).toEqual([true, false])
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

  it('renders the category difficulty diagram', () => {
    expect(html).toContain('median solve time')
    expect(html).toContain('Median solve')
    expect(html).toContain('Full category table')
  })

  it('plots the backend medians on the category difficulty diagram', () => {
    const withMedians = analyze({
      pings: [ping({ playerId: 'p1', merges: [['a1', 'a2', 'a3']] })],
      categories,
      generatedAt: '2026-02-01T00:00:00Z',
      medians: {
        a: { medianMerges: 12, completedPlayers: 2, sampleSize: 3 },
        b: { medianMerges: 30, completedPlayers: 1, sampleSize: 3 },
      },
    })
    const output = renderDashboard(withMedians)

    expect(output).toContain('median merge attempts to complete the category')
    expect(output).toContain('Alpha')
    expect(output).toContain('Beta')
    expect(output).toContain('12')
    expect(output).toContain('30')
  })

  it('renders the word difficulty diagrams and a single word table', () => {
    expect(html).toContain('Easiest words')
    expect(html).toContain('Hardest words')
    expect(html).toContain('class="diagram"')
    expect(html).toContain('All 6 words')
    expect(html).not.toContain('Show table')
  })

  it('renders the composite difficulty column and low-sample note', () => {
    expect(html).toContain('Difficulty')
    expect(html).toContain('difficulty score')
    expect(html).toContain('engaged players are marked')
  })

  it('renders the config versions section last', () => {
    expect(html).toContain('Config versions')
    expect(html.indexOf('Config versions')).toBeGreaterThan(
      html.indexOf('<h2>Players</h2>'),
    )
    expect(html.indexOf('Config versions')).toBeLessThan(
      html.indexOf('<h2>Methodology</h2>'),
    )
  })

  it('renders the feature usage section', () => {
    expect(html).toContain('Feature usage')
    expect(html).toContain('Custom names / player')
    expect(html).toContain('DuckDuckGo / player')
    expect(html).toContain('Wikipedia / player')
    expect(html).toContain('Colour changes / player')
  })

  it('renders the category names section', () => {
    const named = analyze({
      pings: [ping({ playerId: 'p1', categoryNames: { a: 'Foo' } })],
      categories,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const output = renderDashboard(named)
    expect(output).toContain('Category names')
    expect(output).toContain('Foo')
  })

  it('renders the category confusion and left-out word sections', () => {
    const withMistakes = analyze({
      pings: [
        ping({
          playerId: 'p1',
          reportsMistakes: true,
          merges: [['a1', 'a2']],
          recentMistakes: [
            {
              draggedCategory: 'a',
              targetCategory: 'b',
              draggedWords: ['a1'],
              targetWords: ['b1'],
            },
          ],
        }),
      ],
      categories,
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const output = renderDashboard(withMistakes)
    expect(output).toContain('Category confusion')
    // A single player is below the threshold, so no arrow is drawn.
    expect(output).toContain('No two categories were confused by 5 or more players.')
    // Alpha is one word short, so a3 is the left-out word.
    expect(output).toContain('Last word left')
  })

  it('draws an arrow from each category to its most confused partner', () => {
    const confused = analyze({
      pings: [
        ...['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((playerId) =>
          ping({
            playerId,
            reportsMistakes: true,
            recentMistakes: [
              {
                draggedCategory: 'a',
                targetCategory: 'b',
                draggedWords: ['a1'],
                targetWords: ['b1'],
              },
            ],
          }),
        ),
        ping({
          playerId: 'p7',
          reportsMistakes: true,
          recentMistakes: [
            {
              draggedCategory: 'a',
              targetCategory: 'c',
              draggedWords: ['a1'],
              targetWords: ['c1'],
            },
          ],
        }),
      ],
      categories: [
        { id: 'a', name: 'Alpha', enabled: true, items: ['a1', 'a2'] },
        { id: 'b', name: 'Beta', enabled: true, items: ['b1', 'b2'] },
        { id: 'c', name: 'Gamma', enabled: true, items: ['c1', 'c2'] },
      ],
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const output = renderDashboard(confused)
    // Alpha is confused with Beta by six players and Gamma by one, so Beta is
    // its top partner and the only arrow drawn.
    expect(output).toContain('Alpha → Beta')
    expect(output).not.toContain('Alpha → Gamma')
    // Beta's own top partner is Alpha, so the pair is reciprocal.
    expect(output).toContain('Beta → Alpha')
    expect(output).toContain('confusion-node')
  })

  it('omits confusion arrows below the player threshold', () => {
    const confused = analyze({
      pings: ['p1', 'p2', 'p3', 'p4'].map((playerId) =>
        ping({
          playerId,
          reportsMistakes: true,
          recentMistakes: [
            {
              draggedCategory: 'a',
              targetCategory: 'b',
              draggedWords: ['a1'],
              targetWords: ['b1'],
            },
          ],
        }),
      ),
      categories: [
        { id: 'a', name: 'Alpha', enabled: true, items: ['a1', 'a2'] },
        { id: 'b', name: 'Beta', enabled: true, items: ['b1', 'b2'] },
      ],
      generatedAt: '2026-02-01T00:00:00Z',
    })
    const output = renderDashboard(confused)
    expect(output).toContain('No two categories were confused by 5 or more players.')
    expect(output).not.toContain('Alpha → Beta')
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
