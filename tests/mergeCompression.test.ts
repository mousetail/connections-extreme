import { describe, expect, it } from 'vitest'
import {
  compressMerges,
  decompressMerges,
  decompressPings,
  isCompressedMergeNode,
} from '../src/analytics/mergeCompression.ts'
import type { MergeNode } from '../src/game/types.ts'
import { must } from './support.ts'

/** Compress `next` against `previous`, the way a ping would. */
function compress(previous: MergeNode[][], next: MergeNode[][]) {
  return compressMerges(next, previous)
}

/** Compress then expand, the way the backend/dashboard would. */
function roundTrip(previous: MergeNode[][], next: MergeNode[][]): MergeNode[][] {
  return decompressMerges(compress(previous, next), previous)
}

describe('reference numbering', () => {
  it('numbers only the top-level groups of the previous ping', () => {
    // `Delta` is the second top-level group, so it is reference 1. The
    // sub-group `['Alpha', 'Gamma']` is not numbered, so it cannot shift it.
    expect(
      compressMerges(
        [['Beta', ['Alpha', 'Gamma'], ['Delta']]],
        [['Beta', ['Alpha', 'Gamma']], ['Delta']],
      ),
    ).toEqual([[0, [1]]])
  })

  it('round-trips through the real decompressor when a group has a sub-group', () => {
    const previous = [['Beta', ['Alpha', 'Gamma']], ['Delta']]
    const next = [['Beta', ['Alpha', 'Gamma'], ['Delta']]]
    const pings = [
      { playerId: 'a', cursor: '0', merges: previous },
      {
        playerId: 'a',
        cursor: '100',
        mergeBaseCursor: '0',
        merges: compressMerges(next, previous),
      },
    ]
    expect(must(decompressPings(pings)[1]).merges).toEqual(next)
  })
})

describe('compressMerges', () => {
  it('refers to an unchanged group', () => {
    expect(compress([['Alpha']], [['Alpha']])).toEqual([[0]])
  })

  it('refers to a group that absorbed a word', () => {
    expect(compress([['Alpha']], [['Alpha', 'Beta']])).toEqual([[0, 'Beta']])
  })

  it('refers to a group nested inside a new group', () => {
    expect(compress([['Alpha', 'Gamma']], [['Beta', ['Alpha', 'Gamma']]])).toEqual([
      ['Beta', [0]],
    ])
  })

  it('refers to each of two groups that merged', () => {
    expect(compress([['Alpha'], ['Beta']], [['Alpha', 'Beta']])).toEqual([[0, 1]])
  })

  it('refers to a whole run that became the base of a merge', () => {
    expect(
      compress(
        [
          ['Alpha', 'Beta'],
          ['Gamma', 'Delta'],
        ],
        [['Alpha', 'Beta', ['Gamma', 'Delta']]],
      ),
    ).toEqual([[0, [1]]])
  })

  it('keeps words that were never grouped', () => {
    expect(compress([], [['Alpha', 'Beta']])).toEqual([['Alpha', 'Beta']])
  })
})

describe('decompressMerges', () => {
  it('splats a reference back into the surrounding group', () => {
    expect(decompressMerges([[0, 1]], [['Alpha'], ['Beta']])).toEqual([
      ['Alpha', 'Beta'],
    ])
  })

  it('expands a nested reference into a sub-group', () => {
    expect(decompressMerges([['Beta', [0]]], [['Alpha', 'Gamma']])).toEqual([
      ['Beta', ['Alpha', 'Gamma']],
    ])
  })

  it('throws on a reference outside the base', () => {
    expect(() => decompressMerges([[0, 'Beta']], [])).toThrow()
  })
})

describe('compress/decompress round trip', () => {
  const cases: { previous: MergeNode[][]; next: MergeNode[][] }[] = [
    { previous: [['Alpha']], next: [['Alpha']] },
    { previous: [['Alpha']], next: [['Alpha', 'Beta']] },
    { previous: [['Alpha', 'Gamma']], next: [['Beta', ['Alpha', 'Gamma']]] },
    { previous: [['Alpha'], ['Beta']], next: [['Alpha', 'Beta']] },
    {
      previous: [
        ['Alpha', 'Beta'],
        ['Gamma', 'Delta'],
      ],
      next: [['Alpha', 'Beta', ['Gamma', 'Delta']]],
    },
    {
      previous: [['Beta', ['Alpha', 'Gamma']]],
      next: [['Beta', ['Alpha', 'Gamma']]],
    },
    {
      previous: [['Beta', ['Alpha', 'Gamma']], ['Delta']],
      next: [['Beta', ['Alpha', 'Gamma'], ['Delta']]],
    },
    {
      previous: [["Alpha", "Beta"]],
      next: [["Alpha"]]
    },
    { previous: [], next: [['Alpha', 'Beta', ['Gamma', 'Delta']]] },
  ]

  for (const { previous, next } of cases) {
    it(`restores ${JSON.stringify(next)}`, () => {
      expect(roundTrip(previous, next)).toEqual(next)
    })
  }
})

describe('decompressPings', () => {
  it('resolves each ping against the base it names', () => {
    const pings = [
      { playerId: 'a', cursor: '0', merges: [['Alpha']] },
      { playerId: 'b', cursor: '100', merges: [['Beta']] },
      {
        playerId: 'a',
        cursor: '200',
        mergeBaseCursor: '0',
        merges: [[0, 'Gamma']],
      },
    ]

    expect(decompressPings(pings).map((ping) => ping.merges)).toEqual([
      [['Alpha']],
      [['Beta']],
      [['Alpha', 'Gamma']],
    ])
  })

  it('resolves the base by cursor, not by player id', () => {
    const pings = [
      { playerId: 'a', cursor: '0', merges: [['Alpha']] },
      { playerId: 'a', cursor: '100', merges: [['Beta']] },
      {
        playerId: 'a',
        cursor: '200',
        mergeBaseCursor: '0',
        merges: [[0, 'Gamma']],
      },
    ]

    // The third ping names cursor 0 (its own previous ping), not the previous
    // ping by player id (cursor 100), so the two tabs do not corrupt it.
    expect(must(decompressPings(pings)[2]).merges).toEqual([['Alpha', 'Gamma']])
  })

  it('throws when a mergeBaseCursor names a ping that is not present', () => {
    const pings = [
      { playerId: 'a', cursor: '0', merges: [['Alpha']] },
      {
        playerId: 'a',
        cursor: '100',
        mergeBaseCursor: '999',
        merges: [[0, 'Gamma']],
      },
    ]

    expect(() => decompressPings(pings)).toThrow(/999/)
  })

  it('throws when a reference is outside the base', () => {
    const pings = [
      { playerId: 'a', cursor: '0', merges: [['Alpha']] },
      {
        playerId: 'a',
        cursor: '100',
        mergeBaseCursor: '0',
        merges: [[1, 'Gamma']],
      },
    ]

    expect(() => decompressPings(pings)).toThrow()
  })
})

describe('isCompressedMergeNode', () => {
  it('accepts strings, numbers, and nested lists', () => {
    expect(isCompressedMergeNode('Alpha')).toBe(true)
    expect(isCompressedMergeNode(3)).toBe(true)
    expect(isCompressedMergeNode(['Alpha', 0, ['Beta', 1]])).toBe(true)
  })

  it('rejects other values', () => {
    expect(isCompressedMergeNode(null)).toBe(false)
    expect(isCompressedMergeNode({})).toBe(false)
    expect(isCompressedMergeNode(['Alpha', true])).toBe(false)
  })
})
