import { describe, expect, it } from 'vitest'
import type { CategoryConfig } from '../src/data/schema.ts'
import { BASE_BUBBLE_RADIUS } from '../src/game/constants.ts'
import { createGame } from '../src/game/createGame.ts'
import type { Bubble, GameState, Word } from '../src/game/types.ts'
import { PhysicsWorld } from '../src/physics/world.ts'
import { must } from './support.ts'

const MIN_GAP = 2 * BASE_BUBBLE_RADIUS
const MAX_GAP = 3 * BASE_BUBBLE_RADIUS

function makeBubble(
  id: string,
  categoryId: string,
  x: number,
  y: number,
  wordCount = 1,
): Bubble {
  return {
    id,
    categoryId,
    wordIds: Array.from(
      { length: wordCount },
      (_, index) => `${id}-word-${index}`,
    ),
    position: { x, y },
    radius: BASE_BUBBLE_RADIUS * Math.sqrt(wordCount),
    label: null,
    hue: null,
    hueManual: false,
    revealed: false,
  }
}

function makeState(bubbles: Bubble[]): GameState {
  const words = new Map<string, Word>()

  for (const bubble of bubbles) {
    for (const wordId of bubble.wordIds) {
      words.set(wordId, {
        id: wordId,
        text: wordId,
        categoryId: bubble.categoryId,
      })
    }
  }

  return {
    bubbles,
    words,
    mistakes: 0,
    enabledCategories: [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ],
    status: 'playing',
    startedAt: 0,
    categoryCompletionMerges: {},
  }
}

function distance(a: Bubble, b: Bubble): number {
  return Math.hypot(
    b.position.x - a.position.x,
    b.position.y - a.position.y,
  )
}

function gap(a: Bubble, b: Bubble): number {
  return distance(a, b) - a.radius - b.radius
}

describe('PhysicsWorld', () => {
  it('starts at rest and does not move without a change', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 200, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    const before = {
      ax: a.position.x,
      ay: a.position.y,
      bx: b.position.x,
      by: b.position.y,
    }

    for (let step = 0; step < 60; step += 1) {
      world.step(world.config.timestep)
    }

    expect(a.position.x).toBeCloseTo(before.ax)
    expect(a.position.y).toBeCloseTo(before.ay)
    expect(b.position.x).toBeCloseTo(before.bx)
    expect(b.position.y).toBeCloseTo(before.by)
  })

  it('separates overlapping bubbles at startup', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 10, 0)
    new PhysicsWorld(makeState([a, b]))

    expect(gap(a, b)).toBeGreaterThanOrEqual(MIN_GAP - 2)
    expect(gap(a, b)).toBeLessThanOrEqual(MAX_GAP + 2)
  })

  it('attracts bubbles that are farther apart than the preferred gap', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 150, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    a.position.x = -100
    b.position.x = 100
    const initial = distance(a, b)

    world.resolve()
    for (let step = 0; step < 120; step += 1) {
      world.step(world.config.timestep)
    }

    expect(distance(a, b)).toBeLessThan(initial)
    expect(gap(a, b)).toBeGreaterThanOrEqual(MIN_GAP - 2)
    expect(gap(a, b)).toBeLessThanOrEqual(MAX_GAP + 2)
  })

  it('leaves bubbles inside the preferred gap band untouched', () => {
    const rest = BASE_BUBBLE_RADIUS * 2 + 2.5 * BASE_BUBBLE_RADIUS
    const a = makeBubble('a', 'a', -rest / 2, 0)
    const b = makeBubble('b', 'a', rest / 2, 0)
    new PhysicsWorld(makeState([a, b]))

    expect(a.position.x).toBeCloseTo(-rest / 2)
    expect(b.position.x).toBeCloseTo(rest / 2)
  })

  it('separates perfectly overlapping bubbles without NaN', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 0, 0)
    new PhysicsWorld(makeState([a, b]))

    expect(Number.isFinite(a.position.x)).toBe(true)
    expect(Number.isFinite(b.position.x)).toBe(true)
    expect(distance(a, b)).toBeGreaterThan(0)
  })

  it('snaps the dragged bubble to the pointer and freezes the rest', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 200, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    const frozen = { x: b.position.x, y: b.position.y }

    world.startDrag(a.id, { x: 100, y: 0 })
    world.step(world.config.timestep)

    expect(a.position.x).toBeCloseTo(100)
    expect(b.position.x).toBeCloseTo(frozen.x)
    expect(b.position.y).toBeCloseTo(frozen.y)

    world.endDrag()
  })

  it('re-anchors the dragged bubble when the camera moves mid-drag', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 200, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    world.startDrag(a.id, { x: 100, y: 0 })
    world.setDragTarget({ x: 140, y: 20 })
    world.syncDrag()

    expect(a.position.x).toBeCloseTo(140)
    expect(a.position.y).toBeCloseTo(20)

    world.endDrag()
  })

  it('updates merge highlights when the drag is re-anchored', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 200, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    world.startDrag(a.id, { x: 0, y: 0 })
    expect(world.getOverlapIds()).toEqual(new Set())

    world.setDragTarget({ x: b.position.x, y: b.position.y })
    world.syncDrag()

    expect(world.getOverlapIds()).toEqual(new Set([a.id, b.id]))

    world.endDrag()
  })

  it('animates smoothly toward the solved target instead of teleporting', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 10, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    a.position.x = -300
    b.position.x = 300
    world.resolve()

    const start = distance(a, b)
    world.step(world.config.timestep)
    const afterOne = distance(a, b)
    const target = 2 * BASE_BUBBLE_RADIUS + 2.5 * BASE_BUBBLE_RADIUS

    expect(afterOne).toBeLessThan(start)
    expect(afterOne).toBeGreaterThan(target)
  })

  it('finds the closest bubble whose centre is in the merge zone', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 40, 0)
    const c = makeBubble('c', 'a', 60, 0)
    const world = new PhysicsWorld(makeState([a, b, c]))

    // Force positions after the startup solve: `b` is inside `a`'s merge
    // zone, while `c` overlaps `a`'s body but is too far from its centre.
    a.position = { x: 0, y: 0 }
    b.position = { x: 8, y: 0 }
    c.position = { x: 20, y: 0 }

    expect(world.findMergeTarget(a.id)).toBe(b.id)
  })

  it('returns no target when the drop is not near another centre', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 100, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    expect(world.findMergeTarget(a.id)).toBeNull()
  })

  it('does not merge when only the bodies overlap', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 40, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    // Bodies overlap (40 < 22 + 22) but the centres are far apart.
    a.position = { x: 0, y: 0 }
    b.position = { x: 40, y: 0 }

    expect(world.findMergeTarget(a.id)).toBeNull()

    world.startDrag(a.id, { x: 0, y: 0 })
    expect(world.getOverlapIds()).toEqual(new Set())
    world.endDrag()
  })

  it('tracks merge-zone bubbles for highlighting', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'a', 40, 0)
    const c = makeBubble('c', 'a', 200, 0)
    const world = new PhysicsWorld(makeState([a, b, c]))

    // Force positions after the startup solve.
    a.position = { x: 0, y: 0 }
    b.position = { x: 8, y: 0 }
    c.position = { x: 200, y: 0 }

    world.startDrag(a.id, { x: 0, y: 0 })

    expect(world.getOverlapIds()).toEqual(new Set([a.id, b.id]))
    world.endDrag()
  })

  it('vibrates and separates a rejected pair', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const b = makeBubble('b', 'b', 40, 0)
    const world = new PhysicsWorld(makeState([a, b]))

    // Force an overlap after the startup solve.
    b.position.x = a.position.x + 10
    world.onReject(a.id, b.id)

    expect(world.getEffect(a.id)?.vibration).toBeGreaterThan(0)
    expect(world.getEffect(b.id)?.vibration).toBeGreaterThan(0)

    for (let step = 0; step < 120; step += 1) {
      world.step(world.config.timestep)
    }

    expect(distance(a, b)).toBeGreaterThan(a.radius + b.radius)
  })

  it('pushes a rejected bubble clear of a large group without overlaps', () => {
    const small = makeBubble('small', 'b', 0, 0)
    const ring = Array.from({ length: 6 }, (_, index) => {
      const angle = (index / 6) * Math.PI * 2
      const distance = 80
      return makeBubble(
        `ring-${index}`,
        'b',
        Math.cos(angle) * distance,
        Math.sin(angle) * distance,
      )
    })
    const large = makeBubble('large', 'a', 500, 0, 10)
    const state = makeState([small, ...ring, large])
    const world = new PhysicsWorld(state)

    for (let step = 0; step < 300; step += 1) {
      world.step(world.config.timestep)
    }

    // Drop the large bubble onto the small one and reject the merge.
    large.position = { x: small.position.x, y: small.position.y }
    world.onReject(large.id, small.id)

    for (let step = 0; step < 600; step += 1) {
      world.step(world.config.timestep)
    }

    for (let i = 0; i < state.bubbles.length; i += 1) {
      for (let j = i + 1; j < state.bubbles.length; j += 1) {
        const a = must(state.bubbles[i])
        const b = must(state.bubbles[j])
        const d = Math.hypot(
          a.position.x - b.position.x,
          a.position.y - b.position.y,
        )
        expect(d).toBeGreaterThanOrEqual(a.radius + b.radius - 0.5)
      }
    }
  })

  it('sets a merge pulse effect', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const world = new PhysicsWorld(makeState([a]))

    world.onMerge(a.id)

    expect(world.getEffect(a.id)?.pulse).toBeGreaterThan(0)
  })

  it('keeps bubbles inside the world bounds', () => {
    const a = makeBubble('a', 'a', 0, 0)
    const world = new PhysicsWorld(makeState([a]))

    a.position.x = 10000
    world.resolve()

    for (let step = 0; step < 120; step += 1) {
      world.step(world.config.timestep)
    }

    expect(a.position.x).toBeLessThanOrEqual(
      world.bounds.maxX - a.radius + 0.001,
    )
  })

  it('solves a full 400-bubble board without NaN and within bounds', () => {
    const categories: CategoryConfig[] = Array.from(
      { length: 20 },
      (_, categoryIndex) => ({
        id: `category-${categoryIndex}`,
        name: `Category ${categoryIndex}`,
        enabled: true,
        items: Array.from(
          { length: 20 },
          (_, itemIndex) => `item-${categoryIndex}-${itemIndex}`,
        ),
      }),
    )

    const state = createGame({ categories, seed: 1 })
    const world = new PhysicsWorld(state)

    for (let step = 0; step < 60; step += 1) {
      world.step(world.config.timestep)
    }

    for (const bubble of state.bubbles) {
      expect(Number.isFinite(bubble.position.x)).toBe(true)
      expect(Number.isFinite(bubble.position.y)).toBe(true)
      expect(bubble.position.x).toBeGreaterThanOrEqual(
        world.bounds.minX + bubble.radius - 0.001,
      )
      expect(bubble.position.x).toBeLessThanOrEqual(
        world.bounds.maxX - bubble.radius + 0.001,
      )
      expect(bubble.position.y).toBeGreaterThanOrEqual(
        world.bounds.minY + bubble.radius - 0.001,
      )
      expect(bubble.position.y).toBeLessThanOrEqual(
        world.bounds.maxY - bubble.radius + 0.001,
      )
    }
  })

  it('produces the same solved board for the same input', () => {
    const categories: CategoryConfig[] = Array.from(
      { length: 4 },
      (_, categoryIndex) => ({
        id: `category-${categoryIndex}`,
        name: `Category ${categoryIndex}`,
        enabled: true,
        items: Array.from(
          { length: 4 },
          (_, itemIndex) => `item-${categoryIndex}-${itemIndex}`,
        ),
      }),
    )

    const first = createGame({ categories, seed: 9 })
    const second = createGame({ categories, seed: 9 })
    new PhysicsWorld(first)
    new PhysicsWorld(second)

    expect(first.bubbles.map((bubble) => bubble.position)).toEqual(
      second.bubbles.map((bubble) => bubble.position),
    )
  })
})
