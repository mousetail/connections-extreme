/**
 * Circular text layout for bubble contents.
 *
 * The bubble is drawn as a thick ring. Words are placed inside that ring in one
 * or more concentric bands, with each character rotated so the text follows the
 * curve of the circle. The number of bands is chosen to maximise the font size
 * while still fitting every word.
 *
 * All measurements are done at a 1px font so widths can be scaled linearly to
 * the chosen font size.
 */

import type { TextMeasureContext } from './textLayout.ts'

export interface CircularTextOptions {
  /** Ring width as a fraction of the bubble radius. */
  ringWidthFactor: number
  /** Maximum font size as a fraction of the band height. */
  fontFitFactor: number
  /** Minimum font size in world units. */
  minFontSize: number
  /** Gap between items as a fraction of the font size. */
  itemGapFactor: number
  /** Maximum number of concentric text bands. */
  maxBands: number
  fontFamily: string
}

export const DEFAULT_CIRCULAR_TEXT: CircularTextOptions = {
  ringWidthFactor: 0.3,
  fontFitFactor: 0.55,
  minFontSize: 3,
  itemGapFactor: 0.6,
  maxBands: 4,
  fontFamily: 'system-ui, "Segoe UI", Roboto, sans-serif',
}

export interface CircularGlyph {
  char: string
  /** Position relative to the bubble centre, in world units. */
  x: number
  y: number
  /** Rotation in radians. */
  angle: number
  fontSize: number
}

export interface CircularTextLayout {
  glyphs: CircularGlyph[]
  /** Number of items hidden behind the `+N more` text. */
  overflow: number
  /** Font size used for the glyphs, in world units. */
  fontSize: number
  /** Ring width in world units. */
  ringWidth: number
  /** Inner radius of the ring (the white interior). */
  innerRadius: number
  /** Start angle of the text, for drawing a background pill. */
  startAngle: number
  /** End angle of the text, for drawing a background pill. */
  endAngle: number
  /** Centreline radius of the text. */
  radius: number
}

interface PlacedItem {
  word: string
  /** Arc length from the start of the band to the first character. */
  startWidth: number
  /** Width of the item in arc-length units. */
  width: number
}

interface BandPlacement {
  items: PlacedItem[]
  /** Total arc length used by the band, including gaps. */
  totalWidth: number
  /** Centreline radius of the band. */
  radius: number
}

export function layoutCircularText(
  ctx: TextMeasureContext,
  words: readonly string[],
  radius: number,
  options: CircularTextOptions = DEFAULT_CIRCULAR_TEXT,
): CircularTextLayout {
  const ringWidth = radius * options.ringWidthFactor
  const innerRadius = radius - ringWidth

  if (words.length === 0) {
    return {
      glyphs: [],
      overflow: 0,
      fontSize: options.minFontSize,
      ringWidth,
      innerRadius,
      startAngle: 0,
      endAngle: 0,
      radius: radius - ringWidth / 2,
    }
  }

  // Measure every item at a 1px font so widths scale linearly.
  ctx.font = fontFor(1, options)
  const unitWidths = words.map((word) => ctx.measureText(word).width)

  let bestBands = 1
  let bestFont = 0
  for (let bands = 1; bands <= options.maxBands; bands += 1) {
    const font = findFontSize(
      words,
      unitWidths,
      bands,
      radius,
      ringWidth,
      options,
    )
    if (font !== null && font > bestFont) {
      bestFont = font
      bestBands = bands
    }
  }

  if (bestFont === 0) {
    // Even the minimum font cannot fit every item; drop items and show
    // "+N more" instead.
    const bands = options.maxBands
    const fontSize = options.minFontSize
    const overflowResult = layoutWithOverflow(
      ctx,
      words,
      unitWidths,
      bands,
      fontSize,
      radius,
      ringWidth,
      options,
    )
    return buildLayout(
      generateGlyphs(ctx, overflowResult.placements, fontSize, options),
      overflowResult.placements,
      overflowResult.overflow,
      fontSize,
      ringWidth,
      innerRadius,
      radius,
    )
  }

  const placements =
    placeItems(
      words,
      unitWidths,
      bestBands,
      bestFont,
      radius,
      ringWidth,
      options,
    ) ?? []

  return buildLayout(
    generateGlyphs(ctx, placements, bestFont, options),
    placements,
    0,
    bestFont,
    ringWidth,
    innerRadius,
    radius,
  )
}

function buildLayout(
  glyphs: CircularGlyph[],
  placements: readonly BandPlacement[],
  overflow: number,
  fontSize: number,
  ringWidth: number,
  innerRadius: number,
  radius: number,
): CircularTextLayout {
  const first = placements[0]
  const totalAngle = first === undefined ? 0 : first.totalWidth / first.radius

  return {
    glyphs,
    overflow,
    fontSize,
    ringWidth,
    innerRadius,
    startAngle: -Math.PI / 2 - totalAngle / 2,
    endAngle: -Math.PI / 2 + totalAngle / 2,
    radius: first === undefined ? radius - ringWidth / 2 : first.radius,
  }
}

/** Largest font size that fits every item in the given number of bands. */
function findFontSize(
  words: readonly string[],
  unitWidths: readonly number[],
  bands: number,
  radius: number,
  ringWidth: number,
  options: CircularTextOptions,
): number | null {
  const bandHeight = ringWidth / bands
  const maxFont = bandHeight * options.fontFitFactor
  if (maxFont < options.minFontSize) return null

  if (
    placeItems(
      words,
      unitWidths,
      bands,
      options.minFontSize,
      radius,
      ringWidth,
      options,
    ) === null
  ) {
    return null
  }

  let low = options.minFontSize
  let high = maxFont
  for (let iteration = 0; iteration < 8; iteration += 1) {
    const mid = (low + high) / 2
    if (
      placeItems(words, unitWidths, bands, mid, radius, ringWidth, options) !==
      null
    ) {
      low = mid
    } else {
      high = mid
    }
  }
  return low
}

/**
 * Fill bands from the outside in. Returns `null` when the items do not fit in
 * the available bands.
 */
function placeItems(
  words: readonly string[],
  unitWidths: readonly number[],
  bands: number,
  fontSize: number,
  radius: number,
  ringWidth: number,
  options: CircularTextOptions,
): BandPlacement[] | null {
  const bandHeight = ringWidth / bands
  const gap = fontSize * options.itemGapFactor
  const placements: BandPlacement[] = []

  let bandIndex = 0
  let bandRadius = radius - bandHeight * (bandIndex + 0.5)
  // Leave a gap at the seam so the first and last items do not touch when the
  // text wraps all the way around.
  let capacity = 2 * Math.PI * bandRadius - gap
  let items: PlacedItem[] = []
  let cursor = 0

  const flush = (): boolean => {
    if (items.length === 0) return true
    placements.push({ items, totalWidth: cursor, radius: bandRadius })
    bandIndex += 1
    if (bandIndex >= bands) {
      items = []
      return false
    }
    items = []
    cursor = 0
    bandRadius = radius - bandHeight * (bandIndex + 0.5)
    capacity = 2 * Math.PI * bandRadius - gap
    return true
  }

  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]
    const unitWidth = unitWidths[index]
    if (word === undefined || unitWidth === undefined) continue
    const width = unitWidth * fontSize
    const gapWidth = items.length === 0 ? 0 : gap

    if (items.length > 0 && cursor + gapWidth + width > capacity) {
      if (!flush()) return null
    }

    if (width > capacity) {
      return null
    }

    if (items.length > 0) {
      cursor += gap
    }
    items.push({ word, startWidth: cursor, width })
    cursor += width
  }

  if (items.length > 0) {
    placements.push({ items, totalWidth: cursor, radius: bandRadius })
  }

  return placements
}

/** Drop items until the remaining text plus `+N more` fits. */
function layoutWithOverflow(
  ctx: TextMeasureContext,
  words: readonly string[],
  unitWidths: readonly number[],
  bands: number,
  fontSize: number,
  radius: number,
  ringWidth: number,
  options: CircularTextOptions,
): { placements: BandPlacement[]; overflow: number } {
  ctx.font = fontFor(1, options)
  const total = words.length

  for (let shown = total - 1; shown >= 0; shown -= 1) {
    const overflow = total - shown
    const moreText = `+${overflow} more`
    const moreUnitWidth = ctx.measureText(moreText).width
    const candidateWords = [...words.slice(0, shown), moreText]
    const candidateUnitWidths = [...unitWidths.slice(0, shown), moreUnitWidth]

    const placements = placeItems(
      candidateWords,
      candidateUnitWidths,
      bands,
      fontSize,
      radius,
      ringWidth,
      options,
    )
    if (placements !== null) {
      return { placements, overflow }
    }
  }

  return { placements: [], overflow: total }
}

/** Turn band placements into positioned, rotated glyphs. */
function generateGlyphs(
  ctx: TextMeasureContext,
  placements: readonly BandPlacement[],
  fontSize: number,
  options: CircularTextOptions,
): CircularGlyph[] {
  ctx.font = fontFor(1, options)
  const glyphs: CircularGlyph[] = []

  for (const band of placements) {
    const totalAngle = band.totalWidth / band.radius
    const startAngle = -Math.PI / 2 - totalAngle / 2

    for (const item of band.items) {
      let angle = startAngle + item.startWidth / band.radius

      for (const char of item.word) {
        const charUnitWidth = ctx.measureText(char).width
        const charWidth = charUnitWidth * fontSize
        const charAngle = charWidth / band.radius
        const centerAngle = angle + charAngle / 2

        if (char !== ' ') {
          glyphs.push({
            char,
            x: band.radius * Math.cos(centerAngle),
            y: band.radius * Math.sin(centerAngle),
            angle: centerAngle + Math.PI / 2,
            fontSize,
          })
        }

        angle += charAngle
      }
    }
  }

  return glyphs
}

function fontFor(fontSize: number, options: CircularTextOptions): string {
  return `${fontSize}px ${options.fontFamily}`
}
