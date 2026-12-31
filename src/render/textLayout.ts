/**
 * Text layout for bubble contents.
 *
 * Each item (a word or multi-word phrase) is laid out as its own block with an
 * independent font size. Blocks flow left to right and share a line when there
 * is room, wrapping to the next line when they do not. A long phrase can still
 * wrap internally across several lines, and blocks are separated by a small gap
 * so phrase boundaries stay visible.
 *
 * The layout is computed in world units and cached by the renderer. When even
 * the smallest usable fonts cannot fit every item, the layout falls back to
 * whole items plus a `+N more` line.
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
  /** Gap between blocks and rows, as a fraction of the line height. */
  itemGapFactor: number
  fontFamily: string
}

export const DEFAULT_TEXT_LAYOUT: TextLayoutOptions = {
  maxFontSizeFactor: 0.5,
  minFontSize: 4,
  widthFactor: 0.78,
  heightFactor: 0.78,
  lineHeightFactor: 1.15,
  itemGapFactor: 0.35,
  fontFamily: 'system-ui, "Segoe UI", Roboto, sans-serif',
}

export interface TextLine {
  text: string
  fontSize: number
  /** Horizontal center of the line relative to the text block center. */
  x: number
  /** Vertical center of the line relative to the text block center. */
  offset: number
  /** Index of the item (phrase) this line belongs to. */
  itemIndex: number
}

export interface TextLayout {
  /** Largest font size used by any line. */
  fontSize: number
  lines: TextLine[]
  /** Number of items hidden behind the `+N more` line. */
  overflow: number
  width: number
  height: number
}

interface ItemMetrics {
  tokens: string[]
  /** Largest font size at which the longest token fits the usable width. */
  widthFont: number
  /** Smallest font size this item may use. */
  minFont: number
  /** Small deterministic variation so adjacent phrases differ in size. */
  fontScale: number
}

interface ItemBlock {
  lines: string[]
  fontSize: number
  lineHeight: number
  width: number
  height: number
}

interface FlowItem {
  block: ItemBlock
  itemIndex: number
}

interface FlowResult {
  lines: TextLine[]
  total: number
  width: number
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
  const baseMinFont = Math.min(options.minFontSize, maxFont)

  if (words.length === 0) {
    return {
      fontSize: baseMinFont,
      lines: [],
      overflow: 0,
      width: 0,
      height: 0,
    }
  }

  const items = words.map((word, index) =>
    measureItem(ctx, word, index, innerWidth, maxFont, baseMinFont, options),
  )

  // First try giving every item as much height as it wants. If the flowed
  // blocks still fit, each item keeps its own natural font size.
  let result = buildFlow(ctx, items, innerHeight, innerWidth, options)

  if (result.total > innerHeight) {
    const minimum = buildFlow(ctx, items, 0, innerWidth, options)
    if (minimum.total > innerHeight) {
      return layoutOverflow(
        ctx,
        items,
        innerWidth,
        innerHeight,
        baseMinFont,
        options,
      )
    }

    // Shrink every item by the same height budget. Items that wrap to more
    // lines end up with a smaller font, while short items stay large.
    let low = 0
    let high = innerHeight
    let best = minimum
    for (let iteration = 0; iteration < 12; iteration += 1) {
      const mid = (low + high) / 2
      const candidate = buildFlow(ctx, items, mid, innerWidth, options)
      if (candidate.total <= innerHeight) {
        low = mid
        best = candidate
      } else {
        high = mid
      }
    }
    result = best
  }

  return {
    fontSize: maxFontSize(result.lines),
    lines: result.lines,
    overflow: 0,
    width: result.width,
    height: result.total,
  }
}

/** Measure an item's tokens and the font size its longest token allows. */
function measureItem(
  ctx: TextMeasureContext,
  word: string,
  index: number,
  innerWidth: number,
  maxFont: number,
  baseMinFont: number,
  options: TextLayoutOptions,
): ItemMetrics {
  const tokens = tokenize([word])

  ctx.font = fontFor(maxFont, options)
  let longest = 0
  for (const token of tokens) {
    longest = Math.max(longest, ctx.measureText(token).width)
  }

  let widthFont = maxFont
  if (longest > innerWidth) {
    widthFont = Math.max(1, (maxFont * innerWidth) / longest)
  }

  return {
    tokens,
    widthFont,
    minFont: Math.min(baseMinFont, widthFont),
    fontScale: 0.9 + 0.1 * hashUnit(`${index}:${word}`),
  }
}

/**
 * Lay out every item with a per-item height budget, then flow the resulting
 * blocks into rows. Larger budgets let items grow, but each item is capped by
 * its own width-limited font size.
 */
function buildFlow(
  ctx: TextMeasureContext,
  items: readonly ItemMetrics[],
  budget: number,
  innerWidth: number,
  options: TextLayoutOptions,
): FlowResult {
  const flowItems = items.map((item, index) => {
    const fontSize =
      fontForBudget(ctx, item, budget, innerWidth, options) * item.fontScale
    return {
      block: layoutItem(ctx, item, fontSize, innerWidth, options),
      itemIndex: index,
    }
  })

  return flowLayout(flowItems, innerWidth, options)
}

/** Largest font size in the item's range whose block fits the budget. */
function fontForBudget(
  ctx: TextMeasureContext,
  item: ItemMetrics,
  budget: number,
  innerWidth: number,
  options: TextLayoutOptions,
): number {
  const atMax = layoutItem(ctx, item, item.widthFont, innerWidth, options)
  if (atMax.height <= budget) return item.widthFont

  const atMin = layoutItem(ctx, item, item.minFont, innerWidth, options)
  if (atMin.height > budget) return item.minFont

  let low = item.minFont
  let high = item.widthFont
  for (let iteration = 0; iteration < 6; iteration += 1) {
    const mid = (low + high) / 2
    const block = layoutItem(ctx, item, mid, innerWidth, options)
    if (block.height <= budget) {
      low = mid
    } else {
      high = mid
    }
  }
  return low
}

function layoutItem(
  ctx: TextMeasureContext,
  item: ItemMetrics,
  fontSize: number,
  innerWidth: number,
  options: TextLayoutOptions,
): ItemBlock {
  ctx.font = fontFor(fontSize, options)
  const lines = wrapTokens(ctx, item.tokens, innerWidth)

  let width = 0
  for (const line of lines) {
    width = Math.max(width, ctx.measureText(line).width)
  }

  const lineHeight = fontSize * options.lineHeightFactor
  return {
    lines,
    fontSize,
    lineHeight,
    width,
    height: lines.length * lineHeight,
  }
}

/**
 * Flow blocks left to right, starting a new row when the next block would not
 * fit. Blocks in a row are vertically centred against the tallest block.
 */
function flowLayout(
  items: readonly FlowItem[],
  innerWidth: number,
  options: TextLayoutOptions,
): FlowResult {
  if (items.length === 0) {
    return { lines: [], total: 0, width: 0 }
  }

  interface Row {
    items: FlowItem[]
    width: number
    height: number
    lineHeight: number
  }

  const rows: Row[] = []
  let current: FlowItem[] = []
  let currentWidth = 0
  let currentHeight = 0
  let currentLineHeight = 0

  const flush = (): void => {
    if (current.length === 0) return
    rows.push({
      items: current,
      width: currentWidth,
      height: currentHeight,
      lineHeight: currentLineHeight,
    })
    current = []
    currentWidth = 0
    currentHeight = 0
    currentLineHeight = 0
  }

  for (const item of items) {
    const previous = current[current.length - 1]
    const gap =
      previous === undefined
        ? 0
        : horizontalGap(previous.block, item.block, options)

    if (
      previous !== undefined &&
      currentWidth + gap + item.block.width > innerWidth
    ) {
      flush()
    }

    // After a flush the row is empty, so the gap is dropped.
    const nextGap = current.length === 0 ? 0 : gap

    currentWidth += nextGap + item.block.width
    currentHeight = Math.max(currentHeight, item.block.height)
    currentLineHeight = Math.max(currentLineHeight, item.block.lineHeight)
    current.push(item)
  }
  flush()

  let total = 0
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (row === undefined) continue
    total += row.height
    const next = rows[index + 1]
    if (next !== undefined) {
      total += verticalGap(row, next, options)
    }
  }

  const lines: TextLine[] = []
  let cursorY = -total / 2
  let maxWidth = 0

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]
    if (row === undefined) continue
    maxWidth = Math.max(maxWidth, row.width)
    let cursorX = -row.width / 2

    for (let itemIndex = 0; itemIndex < row.items.length; itemIndex += 1) {
      const item = row.items[itemIndex]
      if (item === undefined) continue
      if (itemIndex > 0) {
        const previousItem = row.items[itemIndex - 1]
        if (previousItem !== undefined) {
          cursorX += horizontalGap(previousItem.block, item.block, options)
        }
      }

      const blockTop = cursorY + (row.height - item.block.height) / 2
      const blockCenterX = cursorX + item.block.width / 2
      for (
        let lineIndex = 0;
        lineIndex < item.block.lines.length;
        lineIndex += 1
      ) {
        const text = item.block.lines[lineIndex]
        if (text === undefined) continue
        lines.push({
          text,
          fontSize: item.block.fontSize,
          x: blockCenterX,
          offset:
            blockTop +
            lineIndex * item.block.lineHeight +
            item.block.lineHeight / 2,
          itemIndex: item.itemIndex,
        })
      }

      cursorX += item.block.width
    }

    cursorY += row.height
    const nextRow = rows[rowIndex + 1]
    if (nextRow !== undefined) {
      cursorY += verticalGap(row, nextRow, options)
    }
  }

  return { lines, total, width: maxWidth }
}

/**
 * Fallback for bubbles that cannot fit every item even at the minimum font:
 * show as many whole items as fit, then a `+N more` line.
 */
function layoutOverflow(
  ctx: TextMeasureContext,
  items: readonly ItemMetrics[],
  innerWidth: number,
  innerHeight: number,
  baseMinFont: number,
  options: TextLayoutOptions,
): TextLayout {
  const minItems: FlowItem[] = items.map((item, index) => ({
    block: layoutItem(ctx, item, item.minFont, innerWidth, options),
    itemIndex: index,
  }))

  for (let shown = items.length - 1; shown >= 0; shown -= 1) {
    const overflow = items.length - shown
    const more = makeMoreBlock(ctx, overflow, innerWidth, baseMinFont, options)
    const result = flowLayout(
      [...minItems.slice(0, shown), { block: more, itemIndex: -1 }],
      innerWidth,
      options,
    )

    if (result.total <= innerHeight || shown === 0) {
      return {
        fontSize: maxFontSize(result.lines),
        lines: result.lines,
        overflow,
        width: result.width,
        height: result.total,
      }
    }
  }

  return {
    fontSize: baseMinFont,
    lines: [],
    overflow: items.length,
    width: 0,
    height: 0,
  }
}

function makeMoreBlock(
  ctx: TextMeasureContext,
  overflow: number,
  innerWidth: number,
  baseMinFont: number,
  options: TextLayoutOptions,
): ItemBlock {
  const text = `+${overflow} more`
  let font = baseMinFont
  ctx.font = fontFor(font, options)
  const measured = ctx.measureText(text).width
  if (measured > innerWidth) {
    font = Math.max(1, (font * innerWidth) / measured)
  }
  const lineHeight = font * options.lineHeightFactor
  return {
    lines: [text],
    fontSize: font,
    lineHeight,
    width: Math.min(measured, innerWidth),
    height: lineHeight,
  }
}

function horizontalGap(
  a: ItemBlock,
  b: ItemBlock,
  options: TextLayoutOptions,
): number {
  return Math.max(a.lineHeight, b.lineHeight) * options.itemGapFactor
}

function verticalGap(
  a: { lineHeight: number },
  b: { lineHeight: number },
  options: TextLayoutOptions,
): number {
  return Math.max(a.lineHeight, b.lineHeight) * options.itemGapFactor
}

function maxFontSize(lines: readonly TextLine[]): number {
  let fontSize = 0
  for (const line of lines) {
    fontSize = Math.max(fontSize, line.fontSize)
  }
  return fontSize
}

/** Split every item into whitespace-separated tokens. */
function tokenize(items: readonly string[]): string[] {
  const tokens: string[] = []
  for (const item of items) {
    for (const text of item.split(/\s+/)) {
      if (text !== '') tokens.push(text)
    }
  }
  return tokens
}

function wrapTokens(
  ctx: TextMeasureContext,
  tokens: readonly string[],
  maxWidth: number,
): string[] {
  const lines: string[] = []
  let current = ''

  for (const token of tokens) {
    const candidate = current === '' ? token : `${current} ${token}`

    if (current === '' || ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = token
    }
  }

  if (current !== '') {
    lines.push(current)
  }

  return lines
}

function fontFor(fontSize: number, options: TextLayoutOptions): string {
  return `${fontSize}px ${options.fontFamily}`
}

/** Deterministic value in [0, 1) derived from a string. */
function hashUnit(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0
  }
  return (hash >>> 0) / 4294967296
}
