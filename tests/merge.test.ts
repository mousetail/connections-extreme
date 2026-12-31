import { describe, expect, it } from 'vitest'
import { BASE_BUBBLE_RADIUS } from '../src/game/constants.ts'
import { createGame } from '../src/game/createGame.ts'
import { tryMerge } from '../src/game/merge.ts'
import type { Bubble, GameState } from '../src/game/types.ts'
import { must, pair, quad, triple } from './support.ts'

function makeState(): GameState {
  return createGame({
    categories: [
      { id: 'a', name: 'A', enabled: true, items: ['a1', 'a2', 'a3'] },
      { id: 'b', name: 'B', enabled: true, items: ['b1', 'b2'] },
    ],
    seed: 1,
    now: 0,
  })
}

function bubblesOf(state: GameState, categoryId: string): Bubble[] {
  return state.bubbles.filter((bubble) => bubble.categoryId === categoryId)
}

describe('tryMerge', () => {
  it('merges same-category bubbles, preserving area and combining words', () => {
    const state = makeState()
    const [a1, a2] = pair(bubblesOf(state, 'a'))

    a1.position = { x: 0, y: 0 }
    a2.position = { x: 10, y: 0 }

    const areaBefore = a1.radius ** 2 + a2.radius ** 2
    const result = tryMerge(state, a1.id, a2.id)

    expect(result.kind).toBe('merged')
    if (result.kind !== 'merged') throw new Error('expected a merge')
    expect(result.bubble).toBe(a1)
    expect(result.absorbedId).toBe(a2.id)

    expect(state.bubbles).toHaveLength(4)
    expect(state.bubbles).not.toContain(a2)
    expect([...a1.wordIds].sort()).toEqual(['word-a-1', 'word-a-2'])
    expect(a1.radius ** 2).toBeCloseTo(areaBefore)
    expect(a1.position.x).toBeCloseTo(5)
    expect(a1.position.y).toBeCloseTo(0)
    expect(state.mistakes).toBe(0)
  })

  it('uses an area-weighted centroid when the bubbles differ in size', () => {
    const state = makeState()
    const [a1, a2, a3] = triple(bubblesOf(state, 'a'))

    tryMerge(state, a1.id, a2.id)

    a1.position = { x: 0, y: 0 }
    a3.position = { x: 30, y: 0 }

    tryMerge(state, a1.id, a3.id)

    // a1 now has twice the area of a3, so the centroid is one third of the way.
    expect(a1.position.x).toBeCloseTo(10)
    expect(a1.position.y).toBeCloseTo(0)
  })

  it('grows the radius by sqrt(word count) across a merge chain', () => {
    const state = makeState()
    const [a1, a2, a3] = triple(bubblesOf(state, 'a'))

    tryMerge(state, a1.id, a2.id)
    expect(a1.radius).toBeCloseTo(BASE_BUBBLE_RADIUS * Math.sqrt(2))

    tryMerge(state, a1.id, a3.id)
    expect(a1.wordIds).toHaveLength(3)
    expect(a1.radius).toBeCloseTo(BASE_BUBBLE_RADIUS * Math.sqrt(3))
  })

  it('appends a single word to the larger group', () => {
    const state = makeState()
    const [first, second, third] = triple(bubblesOf(state, 'a'))
    const text = (bubble: Bubble): string =>
      state.words.get(must(bubble.wordIds[0]))?.text ?? ''

    tryMerge(state, second.id, third.id)
    tryMerge(state, first.id, second.id)

    // The group is the larger side, so it stays on the left and the single
    // word is appended flat.
    expect(first.structure).toEqual([
      text(second),
      text(third),
      text(first),
    ])
  })

  it('nests a group merged into a group', () => {
    const state = createGame({
      categories: [
        { id: 'a', name: 'A', enabled: true, items: ['a1', 'a2', 'a3', 'a4'] },
      ],
      seed: 1,
      now: 0,
    })
    const [a1, a2, a3, a4] = quad(bubblesOf(state, 'a'))
    const text = (bubble: Bubble): string =>
      state.words.get(must(bubble.wordIds[0]))?.text ?? ''

    tryMerge(state, a1.id, a2.id)
    tryMerge(state, a3.id, a4.id)
    tryMerge(state, a1.id, a3.id)

    expect(a1.structure).toEqual([
      text(a1),
      text(a2),
      [text(a3), text(a4)],
    ])
  })

  it('rejects different-category bubbles and counts a mistake', () => {
    const state = makeState()
    const a1 = must(bubblesOf(state, 'a')[0])
    const b1 = must(bubblesOf(state, 'b')[0])

    const result = tryMerge(state, a1.id, b1.id)

    expect(result).toEqual({
      kind: 'rejected',
      reason: 'different-category',
      mistakes: 1,
    })
    expect(state.mistakes).toBe(1)
    expect(state.bubbles).toHaveLength(5)
    expect(a1.wordIds).toHaveLength(1)
    expect(b1.wordIds).toHaveLength(1)
  })

  it('counts one mistake per rejected attempt', () => {
    const state = makeState()
    const a1 = must(bubblesOf(state, 'a')[0])
    const b1 = must(bubblesOf(state, 'b')[0])

    tryMerge(state, a1.id, b1.id)
    tryMerge(state, a1.id, b1.id)

    expect(state.mistakes).toBe(2)
  })

  it('refuses to merge a completed category into another bubble', () => {
    const state = createGame({
      categories: [
        { id: 'a', name: 'A', enabled: true, items: ['a1', 'a2'] },
        { id: 'b', name: 'B', enabled: true, items: ['b1', 'b2'] },
      ],
      seed: 1,
      now: 0,
    })
    const [a1, a2] = pair(bubblesOf(state, 'a'))
    const b1 = must(bubblesOf(state, 'b')[0])

    tryMerge(state, a1.id, a2.id)
    expect(a1.wordIds).toHaveLength(2)

    const result = tryMerge(state, a1.id, b1.id)

    expect(result).toEqual({ kind: 'ignored', reason: 'completed-category' })
    expect(state.mistakes).toBe(0)
    expect(a1.wordIds).toHaveLength(2)
    expect(b1.wordIds).toHaveLength(1)
  })

  it('refuses to absorb a completed category into another bubble', () => {
    const state = createGame({
      categories: [
        { id: 'a', name: 'A', enabled: true, items: ['a1', 'a2'] },
        { id: 'b', name: 'B', enabled: true, items: ['b1', 'b2'] },
      ],
      seed: 1,
      now: 0,
    })
    const [a1, a2] = pair(bubblesOf(state, 'a'))
    const b1 = must(bubblesOf(state, 'b')[0])

    tryMerge(state, a1.id, a2.id)

    const result = tryMerge(state, b1.id, a1.id)

    expect(result).toEqual({ kind: 'ignored', reason: 'completed-category' })
    expect(state.mistakes).toBe(0)
    expect(b1.wordIds).toHaveLength(1)
  })

  it('ignores a bubble merged with itself', () => {
    const state = makeState()
    const a1 = must(bubblesOf(state, 'a')[0])

    expect(tryMerge(state, a1.id, a1.id)).toEqual({
      kind: 'ignored',
      reason: 'same-bubble',
    })
    expect(state.mistakes).toBe(0)
  })

  it('ignores unknown bubble ids', () => {
    const state = makeState()
    const a1 = must(bubblesOf(state, 'a')[0])

    expect(tryMerge(state, a1.id, 'missing')).toEqual({
      kind: 'ignored',
      reason: 'missing-bubble',
    })
    expect(state.mistakes).toBe(0)
  })

  it('cannot merge an already-absorbed bubble', () => {
    const state = makeState()
    const [a1, a2, a3] = triple(bubblesOf(state, 'a'))

    tryMerge(state, a1.id, a2.id)

    expect(tryMerge(state, a2.id, a3.id)).toEqual({
      kind: 'ignored',
      reason: 'missing-bubble',
    })
  })

  it('inherits label, hue, and reveal state when the survivor has none', () => {
    const state = makeState()
    const [a1, a2] = pair(bubblesOf(state, 'a'))

    a2.label = 'Mine'
    a2.hue = 120
    a2.revealed = true

    tryMerge(state, a1.id, a2.id)

    expect(a1.label).toBe('Mine')
    expect(a1.hue).toBe(120)
    expect(a1.revealed).toBe(true)
  })

  it('keeps the survivor label when both bubbles have one', () => {
    const state = makeState()
    const [a1, a2] = pair(bubblesOf(state, 'a'))

    a1.label = 'Keep'
    a2.label = 'Other'

    tryMerge(state, a1.id, a2.id)

    expect(a1.label).toBe('Keep')
  })

  it('prefers a hand-picked hue over an automatic one', () => {
    const state = makeState()
    const [a1, a2] = pair(bubblesOf(state, 'a'))

    a1.hue = 10
    a2.hue = 200
    a2.hueManual = true

    tryMerge(state, a1.id, a2.id)

    expect(a1.hue).toBe(200)
    expect(a1.hueManual).toBe(true)
  })

  it('keeps the survivor hand-picked hue over an automatic one', () => {
    const state = makeState()
    const [a1, a2] = pair(bubblesOf(state, 'a'))

    a1.hue = 10
    a1.hueManual = true
    a2.hue = 200

    tryMerge(state, a1.id, a2.id)

    expect(a1.hue).toBe(10)
    expect(a1.hueManual).toBe(true)
  })

  it('keeps the absorbed hue when both sides are automatic', () => {
    const state = makeState()
    const [a1, a2] = pair(bubblesOf(state, 'a'))

    a1.hue = 10
    a2.hue = 200

    tryMerge(state, a1.id, a2.id)

    expect(a1.hue).toBe(200)
    expect(a1.hueManual).toBe(false)
  })

  it('keeps the absorbed hue when both sides are hand-picked', () => {
    const state = makeState()
    const [a1, a2] = pair(bubblesOf(state, 'a'))

    a1.hue = 10
    a1.hueManual = true
    a2.hue = 200
    a2.hueManual = true

    tryMerge(state, a1.id, a2.id)

    expect(a1.hue).toBe(200)
    expect(a1.hueManual).toBe(true)
  })

  it('keeps the larger survivor hue when both sides are automatic', () => {
    const state = makeState()
    const [a1, a2, a3] = triple(bubblesOf(state, 'a'))

    // Grow a1 to two words so it is the larger group.
    tryMerge(state, a1.id, a2.id, () => 0.5)
    a1.hue = 10
    a1.hueManual = false
    a3.hue = 200
    a3.hueManual = false

    tryMerge(state, a1.id, a3.id)

    expect(a1.hue).toBe(10)
    expect(a1.hueManual).toBe(false)
  })

  it('keeps the larger absorbed hue when both sides are automatic', () => {
    const state = makeState()
    const [a1, a2, a3] = triple(bubblesOf(state, 'a'))

    // Grow a2 to two words so the absorbed group is the larger one.
    tryMerge(state, a2.id, a3.id, () => 0.5)
    a1.hue = 10
    a1.hueManual = false
    a2.hue = 200
    a2.hueManual = false

    tryMerge(state, a1.id, a2.id)

    expect(a1.hue).toBe(200)
    expect(a1.hueManual).toBe(false)
  })

  it('prefers a hand-picked hue even when the automatic group is larger', () => {
    const state = makeState()
    const [a1, a2, a3] = triple(bubblesOf(state, 'a'))

    // a1 is the larger group, but its hue was assigned automatically.
    tryMerge(state, a1.id, a2.id, () => 0.5)
    a1.hue = 10
    a1.hueManual = false
    a3.hue = 200
    a3.hueManual = true

    tryMerge(state, a1.id, a3.id)

    expect(a1.hue).toBe(200)
    expect(a1.hueManual).toBe(true)
  })

  it('assigns a random hue when a merge creates an uncoloured group', () => {
    const state = makeState()
    const [a1, a2] = pair(bubblesOf(state, 'a'))

    tryMerge(state, a1.id, a2.id, () => 0.5)

    expect(a1.hue).toBe(180)
  })

  it('keeps an existing hue across further merges', () => {
    const state = makeState()
    const [a1, a2, a3] = triple(bubblesOf(state, 'a'))

    tryMerge(state, a1.id, a2.id, () => 0.25)
    expect(a1.hue).toBe(90)

    tryMerge(state, a1.id, a3.id, () => 0.75)
    expect(a1.hue).toBe(90)
  })
})
