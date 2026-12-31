import { describe, expect, it } from 'vitest'
import { pinchUpdate } from '../src/input/pinch.ts'
import { distance, midpoint } from '../src/util/geometry.ts'

describe('pinch helpers', () => {
  it('computes the midpoint of two points', () => {
    expect(midpoint({ x: 0, y: 0 }, { x: 10, y: 20 })).toEqual({
      x: 5,
      y: 10,
    })
  })

  it('computes the distance between two points', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBeCloseTo(5)
  })

  it('scales zoom by the change in finger separation', () => {
    const update = pinchUpdate(
      { distance: 100, zoom: 1 },
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    )

    expect(update.zoom).toBeCloseTo(2)
    expect(update.screenPoint).toEqual({ x: 100, y: 0 })
  })

  it('tracks the midpoint while both fingers move together', () => {
    const update = pinchUpdate(
      { distance: 100, zoom: 1 },
      { x: 50, y: 50 },
      { x: 150, y: 50 },
    )

    expect(update.zoom).toBeCloseTo(1)
    expect(update.screenPoint).toEqual({ x: 100, y: 50 })
  })

  it('clamps the zoom when the fingers touch', () => {
    const update = pinchUpdate(
      { distance: 0, zoom: 1 },
      { x: 10, y: 10 },
      { x: 10, y: 10 },
    )

    // Both finger distances clamp to MIN_DISTANCE = 1, so the zoom is unchanged.
    expect(update.zoom).toBeCloseTo(1)
  })
})
