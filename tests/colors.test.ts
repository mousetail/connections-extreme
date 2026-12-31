import { describe, expect, it } from 'vitest'
import { WORDS_PER_CATEGORY } from '../src/game/constants.ts'
import type { Bubble } from '../src/game/types.ts'
import { borderColor, bubbleBorderColor } from '../src/render/colors.ts'
import { must } from './support.ts'

function makeBubble(hue: number | null, wordCount: number): Bubble {
  return {
    id: 'bubble',
    categoryId: 'category',
    wordIds: Array.from({ length: wordCount }, (_, index) => `word-${index}`),
    position: { x: 0, y: 0 },
    radius: 22,
    label: null,
    hue,
    hueManual: false,
    revealed: false,
  }
}

function saturationOf(color: string): number {
  const match = /hsl\(\d+, ([\d.]+)%/.exec(color)
  if (match === null) throw new Error(`unexpected colour: ${color}`)
  return Number.parseFloat(must(match[1]))
}

describe('borderColor', () => {
  it('is black when the bubble has no hue', () => {
    expect(borderColor(null, 5)).toBe('#000000')
  })

  it('uses the hue and grows saturation with the word count', () => {
    const low = borderColor(120, 2)
    const high = borderColor(120, WORDS_PER_CATEGORY)

    expect(low).toMatch(/^hsl\(120, [\d.]+%, 45%\)$/)
    expect(high).toBe('hsl(120, 100%, 45%)')
    expect(saturationOf(low)).toBeLessThan(saturationOf(high))
  })

  it('clamps saturation at 100% for oversized groups', () => {
    expect(borderColor(10, WORDS_PER_CATEGORY * 2)).toBe('hsl(10, 100%, 45%)')
  })

  it('reads the hue and word count from a bubble', () => {
    expect(bubbleBorderColor(makeBubble(200, 10))).toBe(borderColor(200, 10))
    expect(bubbleBorderColor(makeBubble(null, 10))).toBe('#000000')
  })
})
