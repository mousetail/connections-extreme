import { describe, expect, it } from 'vitest'
import {
  layoutBubbleText,
  type TextMeasureContext,
} from '../src/render/textLayout.ts'

/**
 * Deterministic stand-in for a canvas context. Width scales with font size and
 * text length, which is enough to exercise the fitting logic.
 */
class FakeContext implements TextMeasureContext {
  font = ''

  measureText(text: string): { width: number } {
    const size = Number.parseFloat(this.font) || 10
    return { width: text.length * size * 0.55 }
  }
}

describe('layoutBubbleText', () => {
  it('fits a single word and uses a readable font size', () => {
    const layout = layoutBubbleText(new FakeContext(), ['Elephant'], 22)

    expect(layout.lines).toEqual(['Elephant'])
    expect(layout.overflow).toBe(0)
    expect(layout.fontSize).toBeGreaterThan(4)
    expect(layout.width).toBeLessThanOrEqual(22 * 2 * 0.78 + 0.001)
  })

  it('fits twenty words in a full-size bubble without overflow', () => {
    const words = Array.from({ length: 20 }, (_, index) => `word${index}`)
    const radius = 22 * Math.sqrt(20)
    const layout = layoutBubbleText(new FakeContext(), words, radius)

    expect(layout.lines.length).toBeGreaterThan(0)
    expect(layout.overflow).toBe(0)
    expect(layout.height).toBeLessThanOrEqual(radius * 2 * 0.78 + 0.001)
  })

  it('falls back to "+N more" when the text cannot fit', () => {
    const words = Array.from({ length: 20 }, (_, index) => `word${index}`)
    const layout = layoutBubbleText(new FakeContext(), words, 22)

    expect(layout.overflow).toBeGreaterThan(0)
    expect(layout.lines.at(-1)).toMatch(/^\+\d+ more$/)
  })

  it('shrinks below the minimum size for a very long word', () => {
    const layout = layoutBubbleText(
      new FakeContext(),
      ['ExtraordinarilyLongWord'],
      22,
    )

    expect(layout.lines).toEqual(['ExtraordinarilyLongWord'])
    expect(layout.fontSize).toBeLessThan(4)
    expect(layout.width).toBeLessThanOrEqual(22 * 2 * 0.78 + 0.001)
  })
})
