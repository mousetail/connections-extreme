import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CIRCULAR_TEXT,
  layoutCircularText,
  type CircularTextOptions,
} from '../src/render/circularText.ts'
import { FakeContext } from './helpers/index.ts'
import { must } from './support.ts'

describe('layoutCircularText', () => {
  it('returns no glyphs for an empty bubble', () => {
    const layout = layoutCircularText(new FakeContext(), [], 40)

    expect(layout.glyphs).toEqual([])
  })

  it('places one glyph per non-space character', () => {
    const layout = layoutCircularText(new FakeContext(), ['Hello world'], 40)

    expect(layout.glyphs.map((glyph) => glyph.char).join('')).toBe('Helloworld')
  })

  it('curves the text around the ring', () => {
    const layout = layoutCircularText(new FakeContext(), ['ABC'], 40)

    const first = must(layout.glyphs[0])
    const last = must(layout.glyphs.at(-1))

    // Centred at the top, so the first glyph is left of centre and the last is
    // right of centre, both above the centre.
    expect(first.x).toBeLessThan(0)
    expect(last.x).toBeGreaterThan(0)
    expect(first.y).toBeLessThan(0)
    expect(last.y).toBeLessThan(0)
  })

  it('uses multiple concentric bands for many words', () => {
    const words = Array.from({ length: 20 }, (_, index) => `word${index}`)
    const layout = layoutCircularText(new FakeContext(), words, 98)

    const radii = new Set(
      layout.glyphs.map((glyph) => Math.round(Math.hypot(glyph.x, glyph.y))),
    )
    expect(radii.size).toBeGreaterThan(1)
  })

  it('keeps every glyph inside the ring band', () => {
    const words = Array.from({ length: 20 }, (_, index) => `word${index}`)
    const layout = layoutCircularText(new FakeContext(), words, 98)
    const innerRadius = 98 * (1 - DEFAULT_CIRCULAR_TEXT.ringWidthFactor)

    for (const glyph of layout.glyphs) {
      const distance = Math.hypot(glyph.x, glyph.y)
      expect(distance).toBeGreaterThanOrEqual(innerRadius - 0.001)
      expect(distance).toBeLessThanOrEqual(98 + 0.001)
    }
  })

  it('reports the arc span for a background pill', () => {
    const layout = layoutCircularText(new FakeContext(), ['Trees (14)'], 40)

    expect(layout.startAngle).toBeLessThan(layout.endAngle)
    expect(layout.radius).toBeLessThan(40)
  })

  it('falls back to "+N more" when the text cannot fit', () => {
    const options: CircularTextOptions = {
      ...DEFAULT_CIRCULAR_TEXT,
      maxBands: 1,
    }
    const words = Array.from({ length: 20 }, (_, index) => `word${index}`)
    const layout = layoutCircularText(new FakeContext(), words, 22, options)

    expect(layout.glyphs.map((glyph) => glyph.char).join('')).toContain('more')
  })
})
