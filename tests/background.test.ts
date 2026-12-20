import { describe, expect, it } from 'vitest'
import { backgroundTransform } from '../src/render/background.ts'

function camera(overrides: Partial<Parameters<typeof backgroundTransform>[0]> = {}) {
  return {
    x: 0,
    y: 0,
    zoom: 1,
    viewportWidth: 800,
    viewportHeight: 600,
    ...overrides,
  }
}

describe('backgroundTransform', () => {
  it('anchors the tile pattern to the world origin', () => {
    const transform = backgroundTransform(camera())

    expect(transform.size).toBe(64)
    expect(transform.offsetX).toBe(16)
    expect(transform.offsetY).toBe(44)
  })

  it('moves the pattern opposite to the camera', () => {
    const transform = backgroundTransform(camera({ x: 10, y: 20 }))

    expect(transform.offsetX).toBe(6)
    expect(transform.offsetY).toBe(24)
  })

  it('wraps a whole-tile pan without changing the pattern', () => {
    const base = backgroundTransform(camera())
    const shifted = backgroundTransform(camera({ x: 64, y: 128 }))

    expect(shifted.offsetX).toBe(base.offsetX)
    expect(shifted.offsetY).toBe(base.offsetY)
  })

  it('scales the tile and offset with zoom', () => {
    const transform = backgroundTransform(camera({ zoom: 2 }))

    expect(transform.size).toBe(128)
    expect(transform.offsetX).toBe(16)
    expect(transform.offsetY).toBe(44)
  })

  it('keeps offsets positive when the camera is negative', () => {
    const transform = backgroundTransform(camera({ x: -10, y: -20 }))

    expect(transform.offsetX).toBe(26)
    expect(transform.offsetY).toBe(0)
  })
})
