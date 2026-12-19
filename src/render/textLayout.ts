/**
 * Text layout for bubble contents.
 *
 * The layout is computed in world units and cached by the renderer. It wraps
 * words to a rectangular inset of the circle, shrinks the font until the text
 * fits, and falls back to `+N more` when even the minimum size is too small.
 */

export interface TextMeasureContext {
  font: string
  measureText(text: string): { width: number }
}

export interface TextLayoutOptions {
  /** Largest font size as a fraction of the bubble radius. */
  maxFontSizeFactor: number
  /** Smallest font size in world units. */
  minFontSize: number
  /** Usable width as a fraction of the diameter. */
  widthFactor: number
  /** Usable height as a fraction of the diameter. */
  heightFactor: number
  /** Line height as a multiple of the font size. */
  lineHeightFactor: number
  fontFamily: string
}

export const DEFAULT_TEXT_LAYOUT: TextLayoutOptions = {
  maxFontSizeFactor: 0.5,
  minFontSize: 4,
  widthFactor: 0.78,
  heightFactor: 0.78,
  lineHeightFactor: 1.15,
  fontFamily: 'system-ui, "Segoe UI", Roboto, sans-serif',
}

export interface TextLayout {
  fontSize: number
  lineHeight: number
  lines: string[]
  /** Number of words hidden behind the `+N more` line. */
  overflow: number
  width: number
  height: number
}

interface WrappedLine {
  text: string
  words: number
}

interface FitResult {
  lines: WrappedLine[]
  lineHeight: number
  width: number
  height: number
  ok: boolean
}

export function layoutBubbleText(
  ctx: TextMeasureContext,
  words: readonly string[],
  radius: number,
  options: TextLayoutOptions = DEFAULT_TEXT_LAYOUT,
): TextLayout {
  const innerWidth = Math.max(1, radius * 2 * options.widthFactor)
  const innerHeight = Math.max(1, radius * 2 * options.heightFactor)
  const maxFont = Math.max(
    options.minFontSize,
    radius * options.maxFontSizeFactor,
  )
  let minFont = Math.min(options.minFontSize, maxFont)

  if (words.length === 0) {
    return {
      fontSize: minFont,
      lineHeight: minFont * options.lineHeightFactor,
      lines: [],
      overflow: 0,
      width: 0,
      height: 0,
    }
  }

  // Make sure the longest single word can fit horizontally at the minimum
  // size; otherwise the binary search below can never succeed.
  ctx.font = fontFor(minFont, options)
  let longestWord = 0
  for (const word of words) {
    longestWord = Math.max(longestWord, ctx.measureText(word).width)
  }
  if (longestWord > innerWidth) {
    minFont = Math.max(2, minFont * (innerWidth / longestWord))
  }

  const tryFit = (fontSize: number): FitResult => {
    ctx.font = fontFor(fontSize, options)
    const lineHeight = fontSize * options.lineHeightFactor
    const lines = wrapWords(ctx, words, innerWidth)
    let width = 0
    for (const line of lines) {
      width = Math.max(width, ctx.measureText(line.text).width)
    }
    const height = lines.length * lineHeight

    return {
      lines,
      lineHeight,
      width,
      height,
      ok: height <= innerHeight && width <= innerWidth,
    }
  }

  let best: (FitResult & { fontSize: number }) | null = null
  let low = minFont
  let high = maxFont

  for (let iteration = 0; iteration < 10; iteration += 1) {
    const mid = (low + high) / 2
    const result = tryFit(mid)

    if (result.ok) {
      best = { ...result, fontSize: mid }
      low = mid
    } else {
      high = mid
    }
  }

  if (best !== null) {
    return {
      fontSize: best.fontSize,
      lineHeight: best.lineHeight,
      lines: best.lines.map((line) => line.text),
      overflow: 0,
      width: best.width,
      height: best.height,
    }
  }

  // Fallback: minimum size, as many words as fit, then a "+N more" line.
  ctx.font = fontFor(minFont, options)
  const lineHeight = minFont * options.lineHeightFactor
  const all = wrapWords(ctx, words, innerWidth)
  const maxLines = Math.max(1, Math.floor(innerHeight / lineHeight))

  let lines: WrappedLine[]
  let overflow = 0

  if (all.length <= maxLines) {
    lines = all
  } else {
    const keep = Math.max(0, maxLines - 1)
    lines = all.slice(0, keep)
    const used = lines.reduce((sum, line) => sum + line.words, 0)
    overflow = words.length - used
    lines.push({ text: `+${overflow} more`, words: overflow })
  }

  let width = 0
  for (const line of lines) {
    width = Math.max(width, ctx.measureText(line.text).width)
  }

  return {
    fontSize: minFont,
    lineHeight,
    lines: lines.map((line) => line.text),
    overflow,
    width,
    height: lines.length * lineHeight,
  }
}

function wrapWords(
  ctx: TextMeasureContext,
  words: readonly string[],
  maxWidth: number,
): WrappedLine[] {
  const lines: WrappedLine[] = []
  let current = ''
  let count = 0

  for (const word of words) {
    const candidate = current === '' ? word : `${current} ${word}`

    if (current === '' || ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
      count += 1
    } else {
      lines.push({ text: current, words: count })
      current = word
      count = 1
    }
  }

  if (current !== '') {
    lines.push({ text: current, words: count })
  }

  return lines
}

function fontFor(fontSize: number, options: TextLayoutOptions): string {
  return `${fontSize}px ${options.fontFamily}`
}
