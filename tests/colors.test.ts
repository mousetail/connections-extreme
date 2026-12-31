import { describe, expect, it } from 'vitest'
import { WORDS_PER_CATEGORY } from '../src/game/constants.ts'
import { borderColor, bubbleBorderColor } from '../src/render/colors.ts'
import { makeBubble } from './helpers/index.ts'
import { must } from './support.ts'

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
    // 10 of 20 words is half progress, so saturation is 20 + 80 * 0.5 = 60%.
    expect(bubbleBorderColor(makeBubble({ hue: 200, wordCount: 10 }))).toBe(
      'hsl(200, 60%, 45%)',
    )
    expect(bubbleBorderColor(makeBubble({ hue: null, wordCount: 10 }))).toBe(
      '#000000',
    )
  })
})
