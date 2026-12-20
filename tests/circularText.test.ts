import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CIRCULAR_TEXT,
  layoutCircularText,
  type CircularTextOptions,
} from '../src/render/circularText.ts'
import type { TextMeasureContext } from '../src/render/textLayout.ts'

/** Deterministic stand-in for a canvas context. */
class FakeContext implements TextMeasureContext {
  font = ''

  measureText(text: string): { width: number } {
    const size = Number.parseFloat(this.font) || 10
    return { width: text.length * size * 0.55 }
  }
}

describe('layoutCircularText', () => {
  it('returns ring geometry and no glyphs for an empty bubble', () => {
    const layout = layoutCircularText(new FakeContext(), [], 40)

    expect(layout.glyphs).toEqual([])
    expect(layout.overflow).toBe(0)
    expect(layout.ringWidth).toBeCloseTo(
      40 * DEFAULT_CIRCULAR_TEXT.ringWidthFactor,
    )
    expect(layout.innerRadius).toBeCloseTo(40 - layout.ringWidth)
  })

  it('places one glyph per non-space character', () => {
    const layout = layoutCircularText(new FakeContext(), ['Hello world'], 40)

    expect(layout.overflow).toBe(0)
    expect(layout.glyphs.map((glyph) => glyph.char).join('')).toBe('Helloworld')
  })

  it('curves the text around the ring', () => {
    const layout = layoutCircularText(new FakeContext(), ['ABC'], 40)

    const first = layout.glyphs[0]
    const last = layout.glyphs.at(-1)
    expect(first).toBeDefined()
    expect(last).toBeDefined()

    // Centred at the top, so the first glyph is left of centre and the last is
    // right of centre, both above the centre.
    expect(first!.x).toBeLessThan(0)
    expect(last!.x).toBeGreaterThan(0)
    expect(first!.y).toBeLessThan(0)
    expect(last!.y).toBeLessThan(0)

    // Every glyph sits inside the ring band.
    for (const glyph of layout.glyphs) {
      const distance = Math.hypot(glyph.x, glyph.y)
      expect(distance).toBeGreaterThanOrEqual(layout.innerRadius - 0.001)
      expect(distance).toBeLessThanOrEqual(40 + 0.001)
    }
  })

  it('uses multiple concentric bands for many words', () => {
    const words = Array.from({ length: 20 }, (_, index) => `word${index}`)
    const layout = layoutCircularText(new FakeContext(), words, 98)

    expect(layout.overflow).toBe(0)
    const radii = new Set(
      layout.glyphs.map((glyph) => Math.round(Math.hypot(glyph.x, glyph.y))),
    )
    expect(radii.size).toBeGreaterThan(1)
  })

  it('keeps every glyph inside the ring band', () => {
    const words = Array.from({ length: 20 }, (_, index) => `word${index}`)
    const layout = layoutCircularText(new FakeContext(), words, 98)

    for (const glyph of layout.glyphs) {
      const distance = Math.hypot(glyph.x, glyph.y)
      expect(distance).toBeGreaterThanOrEqual(layout.innerRadius - 0.001)
      expect(distance).toBeLessThanOrEqual(98 + 0.001)
    }
  })

  it('reports the arc span for a background pill', () => {
    const layout = layoutCircularText(new FakeContext(), ['Trees (14)'], 40)

    expect(layout.startAngle).toBeLessThan(layout.endAngle)
    expect(layout.radius).toBeGreaterThan(layout.innerRadius)
    expect(layout.radius).toBeLessThan(40)
  })

  it('falls back to "+N more" when the text cannot fit', () => {
    const options: CircularTextOptions = {
      ...DEFAULT_CIRCULAR_TEXT,
      maxBands: 1,
    }
    const words = Array.from({ length: 20 }, (_, index) => `word${index}`)
    const layout = layoutCircularText(new FakeContext(), words, 22, options)

    expect(layout.overflow).toBeGreaterThan(0)
    expect(layout.glyphs.map((glyph) => glyph.char).join('')).toContain('more')
  })
})
