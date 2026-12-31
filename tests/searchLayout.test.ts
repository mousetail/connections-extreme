import { describe, expect, it } from 'vitest'
import {
  clampCenter,
  edgePoint,
  spreadArrows,
  type SearchArrow,
} from '../src/ui/searchLayout.ts'
import { must } from './support.ts'

/** Spacing between arrows that share a direction (private to searchLayout). */
const ARROW_SPACING = 34

describe('edgePoint', () => {
  it('intersects the right edge', () => {
    expect(edgePoint(400, 300, 1000, 0, 350, 250)).toEqual({
      x: 750,
      y: 300,
    })
  })

  it('intersects the top edge', () => {
    expect(edgePoint(400, 300, 0, -1000, 350, 250)).toEqual({
      x: 400,
      y: 50,
    })
  })

  it('intersects the nearest edge on a diagonal', () => {
    expect(edgePoint(400, 300, 1000, 1000, 350, 250)).toEqual({
      x: 650,
      y: 550,
    })
  })

  it('returns the centre for a zero direction', () => {
    expect(edgePoint(400, 300, 0, 0, 350, 250)).toEqual({ x: 400, y: 300 })
  })
})

describe('clampCenter', () => {
  it('keeps a pill inside the viewport', () => {
    expect(clampCenter(10, 20, 800, 48)).toBe(68)
    expect(clampCenter(790, 20, 800, 48)).toBe(732)
  })

  it('leaves a value that already fits unchanged', () => {
    expect(clampCenter(400, 20, 800, 48)).toBe(400)
  })

  it('centres when the viewport is too small', () => {
    expect(clampCenter(10, 100, 100, 48)).toBe(50)
  })
})

describe('spreadArrows', () => {
  it('leaves a single arrow untouched', () => {
    const arrow = makeArrow('a', 0, 100, 100)
    expect(spreadArrows([arrow])).toEqual([arrow])
  })

  it('fans out arrows that share a direction', () => {
    const arrows = [
      makeArrow('a', 0, 100, 100),
      makeArrow('b', 0, 100, 100),
    ]

    const spread = spreadArrows(arrows)

    expect(spread).toHaveLength(2)
    expect(must(spread[0]).x).toBeCloseTo(100)
    expect(must(spread[1]).x).toBeCloseTo(100)
    // The two arrows are pushed apart by one arrow spacing, centred on 100.
    expect(must(spread[1]).y - must(spread[0]).y).toBeCloseTo(ARROW_SPACING)
    expect(must(spread[0]).y).toBeCloseTo(100 - ARROW_SPACING / 2)
    expect(must(spread[1]).y).toBeCloseTo(100 + ARROW_SPACING / 2)
  })

  it('does not move arrows pointing in different directions', () => {
    const arrows = [
      makeArrow('a', 0, 100, 100),
      makeArrow('b', Math.PI / 2, 200, 200),
    ]

    expect(spreadArrows(arrows)).toEqual(arrows)
  })
})

function makeArrow(
  bubbleId: string,
  angle: number,
  x: number,
  y: number,
): SearchArrow {
  return { bubbleId, angle, x, y, label: bubbleId }
}
