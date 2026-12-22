import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EDGE_SCROLL,
  edgeScrollVelocity,
} from '../src/input/edgeScroll.ts'

const WIDTH = 1000
const HEIGHT = 800

describe('edgeScrollVelocity', () => {
  it('does not scroll in the middle of the viewport', () => {
    expect(edgeScrollVelocity({ x: WIDTH / 2, y: HEIGHT / 2 }, WIDTH, HEIGHT))
      .toEqual({ x: 0, y: 0 })
  })

  it('scrolls toward the left edge at full speed', () => {
    const velocity = edgeScrollVelocity({ x: 0, y: HEIGHT / 2 }, WIDTH, HEIGHT)

    expect(velocity.x).toBeCloseTo(-DEFAULT_EDGE_SCROLL.maxSpeed)
    expect(velocity.y).toBe(0)
  })

  it('scrolls toward the right edge at full speed', () => {
    const velocity = edgeScrollVelocity(
      { x: WIDTH, y: HEIGHT / 2 },
      WIDTH,
      HEIGHT,
    )

    expect(velocity.x).toBeCloseTo(DEFAULT_EDGE_SCROLL.maxSpeed)
  })

  it('scrolls toward the top and bottom edges', () => {
    expect(
      edgeScrollVelocity({ x: WIDTH / 2, y: 0 }, WIDTH, HEIGHT).y,
    ).toBeCloseTo(-DEFAULT_EDGE_SCROLL.maxSpeed)
    expect(
      edgeScrollVelocity({ x: WIDTH / 2, y: HEIGHT }, WIDTH, HEIGHT).y,
    ).toBeCloseTo(DEFAULT_EDGE_SCROLL.maxSpeed)
  })

  it('ramps the speed up as the pointer moves deeper into the margin', () => {
    const margin = DEFAULT_EDGE_SCROLL.margin
    const halfway = edgeScrollVelocity(
      { x: margin / 2, y: HEIGHT / 2 },
      WIDTH,
      HEIGHT,
    )
    const atEdge = edgeScrollVelocity(
      { x: 0, y: HEIGHT / 2 },
      WIDTH,
      HEIGHT,
    )

    expect(Math.abs(halfway.x)).toBeLessThan(Math.abs(atEdge.x))
    expect(Math.abs(halfway.x)).toBeCloseTo(DEFAULT_EDGE_SCROLL.maxSpeed / 2)
  })

  it('stays at full speed when the pointer is outside the viewport', () => {
    const velocity = edgeScrollVelocity(
      { x: -500, y: HEIGHT + 500 },
      WIDTH,
      HEIGHT,
    )

    expect(velocity.x).toBeCloseTo(-DEFAULT_EDGE_SCROLL.maxSpeed)
    expect(velocity.y).toBeCloseTo(DEFAULT_EDGE_SCROLL.maxSpeed)
  })

  it('caps the margin on a viewport smaller than two margins', () => {
    const size = 40
    const velocity = edgeScrollVelocity({ x: 0, y: 0 }, size, size)

    expect(velocity.x).toBeCloseTo(-DEFAULT_EDGE_SCROLL.maxSpeed)
    expect(velocity.y).toBeCloseTo(-DEFAULT_EDGE_SCROLL.maxSpeed)
  })

  it('honours custom options', () => {
    const velocity = edgeScrollVelocity({ x: 10, y: 50 }, 200, 200, {
      margin: 20,
      maxSpeed: 100,
    })

    expect(velocity.x).toBeCloseTo(-50)
    expect(velocity.y).toBe(0)
  })

  it('ignores a degenerate viewport', () => {
    expect(edgeScrollVelocity({ x: 0, y: 0 }, 0, 0)).toEqual({ x: 0, y: 0 })
  })
})
