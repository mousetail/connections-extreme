import { describe, expect, it } from 'vitest'
import { shuffleBubbles } from '../src/game/layout.ts'
import { mulberry32 } from '../src/game/random.ts'
import type { Bubble } from '../src/game/types.ts'
import { makeBubble } from './helpers/index.ts'

function makeBubbles(count: number, radius = 22): Bubble[] {
  return Array.from({ length: count }, (_, index) =>
    makeBubble({ id: `bubble-${index}`, radius }),
  )
}

function boundsOf(bubbles: readonly Bubble[]): {
  width: number
  height: number
} {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const bubble of bubbles) {
    minX = Math.min(minX, bubble.position.x)
    minY = Math.min(minY, bubble.position.y)
    maxX = Math.max(maxX, bubble.position.x)
    maxY = Math.max(maxY, bubble.position.y)
  }

  return { width: maxX - minX, height: maxY - minY }
}

describe('shuffleBubbles', () => {
  it('keeps every bubble and gives it a finite position', () => {
    const bubbles = makeBubbles(50)
    shuffleBubbles(bubbles, mulberry32(1))

    expect(bubbles).toHaveLength(50)
    for (const bubble of bubbles) {
      expect(Number.isFinite(bubble.position.x)).toBe(true)
      expect(Number.isFinite(bubble.position.y)).toBe(true)
    }

    // Every bubble moved off the `{x:0,y:0}` seed, so a no-op `shuffleBubbles`
    // would fail here.
    expect(
      bubbles.every(
        (bubble) => bubble.position.x !== 0 || bubble.position.y !== 0,
      ),
    ).toBe(true)
  })

  it('produces a different arrangement for a different seed', () => {
    const first = makeBubbles(50)
    const second = makeBubbles(50)
    shuffleBubbles(first, mulberry32(1))
    shuffleBubbles(second, mulberry32(2))

    expect(first.map((bubble) => bubble.position)).not.toEqual(
      second.map((bubble) => bubble.position),
    )
  })

  it('arranges bubbles in a roughly circular cluster', () => {
    const bubbles = makeBubbles(200)
    shuffleBubbles(bubbles, mulberry32(3))

    const { width, height } = boundsOf(bubbles)
    const aspect = width / height

    expect(aspect).toBeGreaterThan(0.75)
    expect(aspect).toBeLessThan(1.33)
  })

  it('spreads larger bubbles further apart', () => {
    const small = makeBubbles(100, 22)
    const large = makeBubbles(100, 40)
    shuffleBubbles(small, mulberry32(4))
    shuffleBubbles(large, mulberry32(4))

    expect(boundsOf(large).width).toBeGreaterThan(boundsOf(small).width)
  })

  it('places completed categories on the outer rim', () => {
    const bubbles = makeBubbles(60)
    const completed = new Set(
      bubbles.slice(0, 12).map((bubble) => bubble.id),
    )

    shuffleBubbles(bubbles, mulberry32(5), (bubble) =>
      completed.has(bubble.id),
    )

    const distance = (bubble: Bubble): number =>
      Math.hypot(bubble.position.x, bubble.position.y)
    const mean = (values: number[]): number =>
      values.reduce((sum, value) => sum + value, 0) / values.length

    const completedMean = mean(
      bubbles.filter((bubble) => completed.has(bubble.id)).map(distance),
    )
    const otherMean = mean(
      bubbles.filter((bubble) => !completed.has(bubble.id)).map(distance),
    )

    expect(completedMean).toBeGreaterThan(otherMean)
  })
})
