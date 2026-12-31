import { describe, expect, it } from 'vitest'
import { BASE_BUBBLE_RADIUS } from '../src/game/constants.ts'
import type { Vec2 } from '../src/game/types.ts'
import type { Bounds } from '../src/physics/bounds.ts'
import {
  solvePositions,
  type SolverBody,
  type SolverOptions,
} from '../src/physics/solver.ts'
import { must } from './support.ts'

const MIN_GAP = 2 * BASE_BUBBLE_RADIUS
const MAX_GAP = 3 * BASE_BUBBLE_RADIUS
const TARGET_GAP = 2.5 * BASE_BUBBLE_RADIUS

const bounds: Bounds = {
  minX: -2000,
  minY: -2000,
  maxX: 2000,
  maxY: 2000,
}

const options: SolverOptions = {
  iterations: 12,
  relaxation: 0.6,
  targetGap: TARGET_GAP,
}

function body(x: number, y: number, radius = BASE_BUBBLE_RADIUS): SolverBody {
  return { position: { x, y }, radius }
}

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function pairGap(a: Vec2, b: Vec2): number {
  return distance(a, b) - 2 * BASE_BUBBLE_RADIUS
}

describe('solvePositions', () => {
  it('returns the input positions for fewer than two bodies', () => {
    expect(solvePositions([], bounds, options)).toEqual([])

    const single = solvePositions([body(5, 7)], bounds, options)
    expect(single).toEqual([{ x: 5, y: 7 }])
  })

  it('pushes overlapping bubbles apart to the ideal gap', () => {
    const solved = solvePositions([body(0, 0), body(10, 0)], bounds, options)

    expect(pairGap(must(solved[0]), must(solved[1]))).toBeGreaterThanOrEqual(MIN_GAP)
    expect(pairGap(must(solved[0]), must(solved[1]))).toBeLessThanOrEqual(MAX_GAP)
  })

  it('pulls bubbles that are farther apart than the ideal gap', () => {
    const solved = solvePositions([body(0, 0), body(300, 0)], bounds, options)

    expect(distance(must(solved[0]), must(solved[1]))).toBeLessThan(300)
    expect(pairGap(must(solved[0]), must(solved[1]))).toBeGreaterThanOrEqual(MIN_GAP)
    expect(pairGap(must(solved[0]), must(solved[1]))).toBeLessThanOrEqual(MAX_GAP)
  })

  it('leaves bubbles at the ideal gap untouched', () => {
    const rest = 2 * BASE_BUBBLE_RADIUS + TARGET_GAP
    const solved = solvePositions(
      [body(-rest / 2, 0), body(rest / 2, 0)],
      bounds,
      options,
    )

    expect(must(solved[0]).x).toBeCloseTo(-rest / 2)
    expect(must(solved[1]).x).toBeCloseTo(rest / 2)
  })

  it('separates perfectly overlapping bubbles deterministically', () => {
    const bodies = [body(0, 0), body(0, 0)]

    const first = solvePositions(bodies, bounds, options)
    const second = solvePositions(bodies, bounds, options)

    expect(first).toEqual(second)
    expect(distance(must(first[0]), must(first[1]))).toBeGreaterThan(0)
    expect(Number.isFinite(must(first[0]).x)).toBe(true)
    expect(Number.isFinite(must(first[0]).y)).toBe(true)
  })

  it('contracts a sparse cluster with an interior point', () => {
    const bodies = [
      body(0, 0),
      body(300, 0),
      body(150, 260),
      body(150, 87),
    ]
    const solved = solvePositions(bodies, bounds, options)

    const initialSpan = span(bodies.map((item) => item.position))
    const solvedSpan = span(solved)

    expect(solvedSpan).toBeLessThan(initialSpan)
  })

  it('keeps a hex grid at its spacing', () => {
    const spacing = 2 * BASE_BUBBLE_RADIUS + TARGET_GAP
    const rowHeight = spacing * (Math.sqrt(3) / 2)
    const bodies: SolverBody[] = []

    for (let row = 0; row < 4; row += 1) {
      for (let column = 0; column < 4; column += 1) {
        bodies.push(
          body(column * spacing + (row % 2) * (spacing / 2), row * rowHeight),
        )
      }
    }

    const solved = solvePositions(bodies, bounds, options)

    for (let index = 0; index < bodies.length; index += 1) {
      expect(must(solved[index]).x).toBeCloseTo(must(bodies[index]).position.x, 3)
      expect(must(solved[index]).y).toBeCloseTo(must(bodies[index]).position.y, 3)
    }
  })

  it('fills a hole in the middle of a hex grid', () => {
    const spacing = 2 * BASE_BUBBLE_RADIUS + TARGET_GAP
    const rowHeight = spacing * (Math.sqrt(3) / 2)
    const bodies: SolverBody[] = []

    // A 5x5 hex grid with the centre bubble missing.
    for (let row = 0; row < 5; row += 1) {
      for (let column = 0; column < 5; column += 1) {
        if (row === 2 && column === 2) continue
        bodies.push(
          body(column * spacing + (row % 2) * (spacing / 2), row * rowHeight),
        )
      }
    }

    const center = { x: 2 * spacing, y: 2 * rowHeight }
    const before = nearestAverageDistance(
      bodies.map((item) => item.position),
      center,
      6,
    )

    const solved = solvePositions(bodies, bounds, options)
    const after = nearestAverageDistance(solved, center, 6)

    // The bubbles around the hole move inward, so the hole shrinks.
    expect(after).toBeLessThan(before)
  })

  it('clamps solved positions to the world bounds', () => {
    const solved = solvePositions([body(5000, 5000)], bounds, options)

    expect(must(solved[0]).x).toBeLessThanOrEqual(bounds.maxX - BASE_BUBBLE_RADIUS)
    expect(must(solved[0]).y).toBeLessThanOrEqual(bounds.maxY - BASE_BUBBLE_RADIUS)
  })

  it('does not mutate the input bodies', () => {
    const bodies = [body(0, 0), body(10, 0)]
    solvePositions(bodies, bounds, options)

    expect(must(bodies[0]).position).toEqual({ x: 0, y: 0 })
    expect(must(bodies[1]).position).toEqual({ x: 10, y: 0 })
  })
})

function span(points: readonly Vec2[]): number {
  let min = Infinity
  let max = -Infinity

  for (const point of points) {
    min = Math.min(min, point.x)
    max = Math.max(max, point.x)
  }

  return max - min
}

function nearestAverageDistance(
  points: readonly Vec2[],
  center: Vec2,
  count: number,
): number {
  const distances = points
    .map((point) => distance(point, center))
    .sort((a, b) => a - b)
    .slice(0, count)

  return distances.reduce((sum, value) => sum + value, 0) / distances.length
}
