import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TEXT_LAYOUT,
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

function lineTexts(layout: ReturnType<typeof layoutBubbleText>): string[] {
  return layout.lines.map((line) => line.text)
}

describe('layoutBubbleText', () => {
  it('fits a single word and uses a readable font size', () => {
    const layout = layoutBubbleText(new FakeContext(), ['Elephant'], 22)

    expect(lineTexts(layout)).toEqual(['Elephant'])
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
    expect(layout.lines.at(-1)?.text).toMatch(/^\+\d+ more$/)
  })

  it('wraps a multi-word item across lines instead of shrinking it', () => {
    const phrase = 'Ciudad de las Artes y las sciencias'
    const layout = layoutBubbleText(new FakeContext(), [phrase], 22)

    expect(layout.overflow).toBe(0)
    expect(layout.lines.length).toBeGreaterThan(1)
    // Every token is preserved, in order, across the wrapped lines.
    expect(lineTexts(layout).join(' ')).toBe(phrase)
    // Wrapping keeps the font larger than fitting the whole phrase on a
    // single line at the same width (which would force it below the minimum).
    const innerWidth = 22 * 2 * DEFAULT_TEXT_LAYOUT.widthFactor
    const oneLineFont = innerWidth / (phrase.length * 0.55)
    expect(layout.fontSize).toBeGreaterThan(oneLineFont)
    expect(layout.fontSize).toBeGreaterThan(DEFAULT_TEXT_LAYOUT.minFontSize)
  })

  it('keeps whole items when falling back to "+N more"', () => {
    const words = [
      'Alpha one two three four',
      'Bravo five six seven eight',
      'Charlie nine ten eleven twelve',
      'Delta thirteen fourteen fifteen',
    ]
    const layout = layoutBubbleText(new FakeContext(), words, 22)

    expect(layout.overflow).toBeGreaterThan(0)
    const shownText = lineTexts(layout).slice(0, -1).join(' ')
    // The shown text is a prefix of the full text that stops on an item
    // boundary, so no phrase is cut in half.
    expect(words.join(' ').startsWith(shownText)).toBe(true)
    expect(
      shownText === '' || words.some((word) => shownText.endsWith(word)),
    ).toBe(true)
  })

  it('shrinks below the minimum size for a very long word', () => {
    const layout = layoutBubbleText(
      new FakeContext(),
      ['ExtraordinarilyLongWord'],
      22,
    )

    expect(lineTexts(layout)).toEqual(['ExtraordinarilyLongWord'])
    expect(layout.fontSize).toBeLessThan(4)
    expect(layout.width).toBeLessThanOrEqual(22 * 2 * 0.78 + 0.001)
  })

  it('gives each phrase an independent font size', () => {
    const layout = layoutBubbleText(
      new FakeContext(),
      ['Cat', 'A very long phrase that wraps across several lines'],
      60,
    )

    const short = layout.lines.find((line) => line.text === 'Cat')
    const long = layout.lines.at(-1)
    expect(short).toBeDefined()
    expect(long).toBeDefined()
    // The short phrase keeps a larger font than the long, wrapping phrase.
    expect(short!.fontSize).toBeGreaterThan(long!.fontSize)
    expect(short!.itemIndex).toBe(0)
    expect(long!.itemIndex).toBe(1)
  })

  it('places short phrases on the same line when they fit', () => {
    const layout = layoutBubbleText(new FakeContext(), ['A', 'B'], 100)

    const a = layout.lines.find((line) => line.text === 'A')
    const b = layout.lines.find((line) => line.text === 'B')
    expect(a).toBeDefined()
    expect(b).toBeDefined()
    // Both phrases share a row, so their vertical centres line up...
    expect(a!.offset).toBeCloseTo(b!.offset)
    // ...but they sit side by side horizontally.
    expect(b!.x).toBeGreaterThan(a!.x)
    expect(a!.itemIndex).toBe(0)
    expect(b!.itemIndex).toBe(1)
  })

  it('varies the font size slightly between phrases', () => {
    const layout = layoutBubbleText(
      new FakeContext(),
      ['Alpha', 'Bravo', 'Charlie', 'Delta'],
      100,
    )

    const sizes = layout.lines.map((line) => line.fontSize.toFixed(3))
    expect(new Set(sizes).size).toBeGreaterThan(1)
  })

  it('separates phrases with a visible gap', () => {
    const layout = layoutBubbleText(new FakeContext(), ['Cat', 'Dog'], 60)

    const cat = layout.lines.find((line) => line.text === 'Cat')
    const dog = layout.lines.find((line) => line.text === 'Dog')
    expect(cat).toBeDefined()
    expect(dog).toBeDefined()

    const lineHeight = cat!.fontSize * DEFAULT_TEXT_LAYOUT.lineHeightFactor
    // The distance between the two phrases is larger than a normal line step.
    expect(dog!.offset - cat!.offset).toBeGreaterThan(lineHeight)
  })
})
