import { escapeHtml } from './html.ts'

/**
 * A one-dimensional dot plot: a single horizontal axis with one dot per value
 * and a label for every dot.
 *
 * Labels are packed into rows above and below the axis so they never overlap,
 * which means a label can end up far from its dot when values are dense. Each
 * label is joined to its dot by a leader that leaves the dot, runs along a
 * track, and then meets the centre of the label at 45 degrees. Every leader
 * gets its own track height, so the horizontal runs never sit on top of each
 * other and it stays obvious which label belongs to which dot.
 */
export interface DiagramPoint {
  /** Position on the axis. */
  value: number
  /** Primary label, shown next to the dot. */
  label: string
  /** Secondary text shown after the label, usually the formatted value. */
  note?: string
  /** Tooltip text; defaults to the label and note. */
  title?: string
}

export interface DiagramOptions {
  /** Width of the SVG viewBox in user units. Defaults to 1080. */
  width?: number
  /** Axis minimum. Defaults to the smallest value, padded. */
  min?: number
  /** Axis maximum. Defaults to the largest value, padded. */
  max?: number
  /** Roughly how many ticks to draw. Defaults to 8. */
  tickCount?: number
  /** Format a tick value. Defaults to enough decimals for the tick step. */
  format?: (value: number) => string
  /** Caption drawn under the axis. */
  caption?: string
  /** Accessible description of the diagram. */
  description?: string
}

/** Font size of the labels, in user units. */
const FONT_SIZE = 11
/**
 * Advance width of one character in the monospace label font. Slightly wider
 * than the true 0.6em so labels are never under-measured and overlap.
 */
const CHAR_WIDTH = 6.8
/**
 * Horizontal padding inside the viewBox, so a label that reaches the edge of
 * the diagram still has a little breathing room.
 */
const LABEL_PAD = 6
/**
 * Margin reserved at each end of the axis.
 *
 * Labels may spill into this margin, which lets a long label sitting on the
 * lowest or highest value stay centred over its dot instead of being shoved
 * inwards. Half the width of the longest word we expect to plot is enough.
 */
const SIDE_MARGIN = Math.round(
  ('A Good Snowman is Hard to Build'.length * CHAR_WIDTH) / 2,
)
/** Vertical padding above the topmost label. */
const PAD_TOP = 12
/** Vertical padding below the lowest content. */
const PAD_BOTTOM = 10
/** Distance from the axis to the nearest leader track above it. */
const ABOVE_BASE = 18
/** Distance from the axis to the nearest leader track below it, clearing the ticks. */
const BELOW_BASE = 34
/** Minimum horizontal gap between two labels in the same row. */
const LABEL_GAP = 8
/** Vertical distance between two leader tracks in the same row. */
const TRACK_GAP = 7
/** Minimum horizontal gap between two leader runs sharing a track. */
const TRACK_SPAN_GAP = 6
/** Gap between a label and its note, in user units. */
const NOTE_GAP = 4
/** Distance from a label's edge to the nearest leader track. */
const TRACK_BASE = 12
/** Gap between one row's label and the next row's tracks. */
const ROW_GAP = 5
/** Height reserved for the tick labels under the axis. */
const TICK_LABEL_HEIGHT = 20
const DOT_RADIUS = 3.5

/** A point that has been given a dot position, a label position, and a track. */
interface Placed {
  point: DiagramPoint
  /** Dot position on the axis. */
  x: number
  /** Label centre the point would like, before the row is packed. */
  desired: number
  /** Label centre after the row is packed. */
  cx: number
  halfWidth: number
  above: boolean
  row: number
  /** Track index within the row; 0 is the track nearest the label. */
  track: number
  /** y of the leader's horizontal run, relative to the axis. */
  trackY: number
  /** Baseline of the label, relative to the axis. */
  labelY: number
  /** y of the label edge nearest the axis, relative to the axis. */
  edgeY: number
  /** x where the leader meets the label, at the centre of the word itself. */
  attachX: number
}

/** Render the diagram as a self-contained SVG element. */
export function renderLineDiagram(
  points: readonly DiagramPoint[],
  options: DiagramOptions = {},
): string {
  if (points.length === 0) return ''

  const width = options.width ?? 1080
  const domain = axisDomain(points, options)
  const scale = axisScale(
    domain.min,
    domain.max,
    SIDE_MARGIN,
    width - SIDE_MARGIN,
  )
  const { placed, aboveExtent, belowExtent } = layoutPoints(points, scale, width)
  const { ticks: tickValues, step } = niceTicks(
    domain.min,
    domain.max,
    options.tickCount ?? 8,
  )
  const format = options.format ?? defaultFormat(step)

  const axisY = PAD_TOP + aboveExtent
  const captionHeight = options.caption === undefined ? 0 : 16
  const height = axisY + belowExtent + PAD_BOTTOM + captionHeight

  const ticks = tickValues
    .map((tick) => {
      const x = round(scale(tick))
      return `<line class="diagram-tick" x1="${x}" y1="${axisY}" x2="${x}" y2="${axisY + 4}" />
  <text class="diagram-tick-label" x="${x}" y="${axisY + 15}" text-anchor="middle">${escapeHtml(format(tick))}</text>`
    })
    .join('\n  ')

  const leaders: string[] = []
  const dots: string[] = []
  const labels: string[] = []

  for (const item of placed) {
    const edgeY = round(axisY + item.edgeY)
    const distance = Math.abs(item.attachX - item.x)
    let path: string

    if (distance < 0.5) {
      // The label sits straight over its dot, so the leader is a plain vertical.
      path = `M ${round(item.x)} ${axisY} V ${edgeY}`
    } else {
      // Run along the track, then meet the centre of the word at 45 degrees.
      const trackDistance = Math.abs(item.trackY - item.edgeY)
      const diagonal = Math.min(distance, trackDistance)
      const direction = Math.sign(item.attachX - item.x)
      const bendX = round(item.attachX - direction * diagonal)
      const bendY = round(axisY + item.edgeY + (item.above ? diagonal : -diagonal))
      const run = Math.abs(bendX - item.x) < 0.05 ? '' : ` H ${bendX}`
      path = `M ${round(item.x)} ${axisY} V ${bendY}${run} L ${round(item.attachX)} ${edgeY}`
    }

    leaders.push(`<path class="diagram-leader" d="${path}" />`)

    const title =
      item.point.title ??
      (item.point.note === undefined
        ? item.point.label
        : `${item.point.label} ${item.point.note}`)
    dots.push(
      `<circle class="diagram-dot" cx="${round(item.x)}" cy="${axisY}" r="${DOT_RADIUS}"><title>${escapeHtml(title)}</title></circle>`,
    )

    const note =
      item.point.note === undefined
        ? ''
        : `<tspan class="diagram-note" dx="${NOTE_GAP}">${escapeHtml(item.point.note)}</tspan>`
    labels.push(
      `<text class="diagram-label" x="${round(item.cx)}" y="${round(axisY + item.labelY)}" text-anchor="middle">${escapeHtml(item.point.label)}${note}</text>`,
    )
  }

  const caption =
    options.caption === undefined
      ? ''
      : `\n  <text class="diagram-caption" x="${SIDE_MARGIN}" y="${round(height - 4)}">${escapeHtml(options.caption)}</text>`

  return `<svg class="diagram" viewBox="0 0 ${width} ${round(height)}" role="img" aria-label="${escapeHtml(options.description ?? 'Diagram')}" preserveAspectRatio="xMidYMid meet">
  <line class="diagram-axis" x1="${SIDE_MARGIN}" y1="${axisY}" x2="${width - SIDE_MARGIN}" y2="${axisY}" />
  ${ticks}
  ${leaders.join('\n  ')}
  ${dots.join('\n  ')}
  ${labels.join('\n  ')}${caption}
</svg>`
}

/** The axis range, padded when the caller did not pin an end. */
function axisDomain(
  points: readonly DiagramPoint[],
  options: DiagramOptions,
): { min: number; max: number } {
  const values = points.map((point) => point.value)
  let min = options.min ?? Math.min(...values)
  let max = options.max ?? Math.max(...values)
  const span = max - min
  const pad = span === 0 ? 1 : span * 0.05
  if (options.min === undefined) min -= pad
  if (options.max === undefined) max += pad
  if (max <= min) max = min + 1
  return { min, max }
}

/** Map a value onto the horizontal axis. */
function axisScale(
  min: number,
  max: number,
  left: number,
  right: number,
): (value: number) => number {
  const span = max - min
  if (span <= 0) return () => (left + right) / 2
  return (value) => left + ((value - min) / span) * (right - left)
}

/**
 * Give every point a dot position, a non-overlapping label position, and a
 * leader track.
 *
 * Points are visited left to right and each label takes the first row (tried
 * alternately above and below the axis) whose packed labels still fit. Packing
 * keeps labels in order and as close to their dots as possible, sliding them
 * along the row when they would overlap, so a dense cluster spreads across rows
 * and its labels drift away from their dots.
 *
 * Each row then stacks its leaders on separate tracks, and the rows themselves
 * are stacked away from the axis, so the diagram grows vertically as labels
 * crowd together.
 */
function layoutPoints(
  points: readonly DiagramPoint[],
  scale: (value: number) => number,
  width: number,
): { placed: Placed[]; aboveExtent: number; belowExtent: number } {
  // Labels may spill past the ends of the axis into the reserved margin, so
  // only the viewBox limits them.
  const left = LABEL_PAD
  const right = width - LABEL_PAD
  const above: Placed[][] = []
  const below: Placed[][] = []
  const placed: Placed[] = []

  const sorted = [...points].sort(
    (a, b) => a.value - b.value || a.label.localeCompare(b.label),
  )

  for (const point of sorted) {
    const x = scale(point.value)
    const halfWidth = labelWidth(point) / 2
    const desired = clamp(x, left + halfWidth, right - halfWidth)

    // A label wider than the whole diagram cannot be packed; centre it.
    if (halfWidth * 2 > right - left) {
      const item = place(point, x, desired, (left + right) / 2, halfWidth, true, above.length)
      above.push([item])
      placed.push(item)
      continue
    }

    let item: Placed | null = null
    for (let attempt = 0; item === null; attempt += 1) {
      const isAbove = attempt % 2 === 0
      const row = Math.floor(attempt / 2)
      const rows = isAbove ? above : below
      const existing = rows[row] ?? []
      const candidate = place(point, x, desired, desired, halfWidth, isAbove, row)

      existing.push(candidate)
      if (packRow(existing, left, right)) {
        rows[row] = existing
        item = candidate
      } else {
        existing.pop()
        packRow(existing, left, right)
      }
    }
    placed.push(item)
  }

  let aboveExtent = 0
  let cursor = -ABOVE_BASE
  for (const row of above) {
    const tracks = assignTracks(row)
    const track0Y = cursor - (tracks - 1) * TRACK_GAP
    const edgeY = track0Y - TRACK_BASE
    const labelY = edgeY - 3
    for (const item of row) {
      item.trackY = cursor - (tracks - 1 - item.track) * TRACK_GAP
      item.edgeY = edgeY
      item.labelY = labelY
    }
    aboveExtent = Math.max(aboveExtent, -(labelY - 11))
    cursor = labelY - 11 - ROW_GAP
  }

  let belowExtent = TICK_LABEL_HEIGHT
  cursor = BELOW_BASE
  for (const row of below) {
    const tracks = assignTracks(row)
    const track0Y = cursor + (tracks - 1) * TRACK_GAP
    const edgeY = track0Y + TRACK_BASE
    const labelY = edgeY + 9
    for (const item of row) {
      item.trackY = cursor + (tracks - 1 - item.track) * TRACK_GAP
      item.edgeY = edgeY
      item.labelY = labelY
    }
    belowExtent = Math.max(belowExtent, labelY + 3)
    cursor = labelY + 3 + ROW_GAP
  }

  return { placed, aboveExtent, belowExtent }
}

function place(
  point: DiagramPoint,
  x: number,
  desired: number,
  cx: number,
  halfWidth: number,
  above: boolean,
  row: number,
): Placed {
  return {
    point,
    x,
    desired,
    cx,
    halfWidth,
    above,
    row,
    track: 0,
    trackY: 0,
    labelY: 0,
    edgeY: 0,
    attachX: cx,
  }
}

/**
 * Stack a row's leaders on as few tracks as possible.
 *
 * Two leaders may share a track when their horizontal runs do not overlap, so
 * labels that sit over their own dot (the common case) all share the track
 * nearest the labels.
 *
 * The order matters for crossings. A leader's vertical leaves its dot and runs
 * out to its track, so it cuts through the horizontal run of every leader whose
 * track sits further from the axis *and* whose run covers that dot. Dots cluster
 * together, so a long run usually covers most of the row's dots. Each leader is
 * therefore ranked so that it sits nearer the axis than every leader whose run
 * covers its dot, and tracks are handed out from the axis outwards in that
 * order. Rank 0 is the track nearest the axis.
 */
function assignTracks(row: Placed[]): number {
  for (const item of row) {
    item.attachX = wordCentre(item.point, item.cx)
  }

  // Runs are measured at the base track distance, which is the longest they can
  // be, so a layout that fits here also fits once the real track distance is
  // known.
  const runs = row.map((item) => runSpan(item, TRACK_BASE))

  // Relax the ranks until every leader sits nearer the axis than the leaders
  // whose runs cover its dot. Cycles (two labels each covering the other's dot)
  // cannot be satisfied; the pass limit stops them from spinning forever.
  const ranks = row.map(() => 0)
  for (let pass = 0; pass < row.length; pass += 1) {
    let changed = false
    for (let i = 0; i < row.length; i += 1) {
      const run = runs[i]
      if (run === undefined) continue
      let needed = 0
      for (let j = 0; j < row.length; j += 1) {
        if (i === j) continue
        const other = row[j]
        if (other === undefined) continue
        if (other.x > run.start && other.x < run.end) {
          needed = Math.max(needed, (ranks[j] ?? 0) + 1)
        }
      }
      if (needed > (ranks[i] ?? 0)) {
        ranks[i] = needed
        changed = true
      }
    }
    if (!changed) break
  }

  const order = row
    .map((item, index) => ({ item, rank: ranks[index] ?? 0 }))
    .sort((a, b) => a.rank - b.rank || a.item.x - b.item.x)

  const tracks: { start: number; end: number }[][] = []
  for (const { item, rank } of order) {
    const run = runSpan(item, TRACK_BASE)
    let index = rank
    for (; index < tracks.length; index += 1) {
      const spans = tracks[index]
      if (spans === undefined) continue
      const free = spans.every(
        (span) =>
          run.end + TRACK_SPAN_GAP <= span.start ||
          run.start >= span.end + TRACK_SPAN_GAP,
      )
      if (free) break
    }

    while (tracks.length <= index) tracks.push([])
    tracks[index]?.push(run)
    item.track = index
  }

  // Drop any ranks that ended up empty so the diagram does not grow needlessly.
  const used = tracks.filter((spans) => spans.length > 0)
  const remap = new Map<number, number>()
  let next = 0
  for (let index = 0; index < tracks.length; index += 1) {
    if ((tracks[index]?.length ?? 0) > 0) {
      remap.set(index, next)
      next += 1
    }
  }

  for (const item of row) {
    item.track = used.length - 1 - (remap.get(item.track) ?? 0)
  }

  return used.length
}

/**
 * The horizontal stretch a leader covers on a track, given how far that track
 * sits from the label edge.
 *
 * The leader runs from the dot to within `trackDistance` of the label centre
 * and then meets the centre at 45 degrees, so a track further from the label
 * leaves a shorter run. When the dot is already that close to the centre there
 * is no run at all.
 */
function runSpan(
  item: Placed,
  trackDistance: number,
): { start: number; end: number } {
  const distance = Math.abs(item.attachX - item.x)
  const diagonal = Math.min(distance, trackDistance)
  const bendX = item.attachX - Math.sign(item.attachX - item.x) * diagonal
  return { start: Math.min(item.x, bendX), end: Math.max(item.x, bendX) }
}

/**
 * The x of the middle of the word, ignoring the note that follows it.
 *
 * The whole label is centred on `cx`, so the word sits left of centre by half
 * the note's width plus the gap between them.
 */
function wordCentre(point: DiagramPoint, cx: number): number {
  if (point.note === undefined) return cx
  return cx - (NOTE_GAP + point.note.length * CHAR_WIDTH) / 2
}

/**
 * Slide a row's labels along the axis so they do not overlap, keeping their
 * order and staying as close to their desired centres as possible.
 *
 * Returns whether the packed row fits between `left` and `right`.
 */
function packRow(row: Placed[], left: number, right: number): boolean {
  for (const item of row) item.cx = item.desired

  for (let i = 1; i < row.length; i += 1) {
    const previous = row[i - 1]
    const current = row[i]
    if (previous === undefined || current === undefined) continue
    const minimum =
      previous.cx + previous.halfWidth + LABEL_GAP + current.halfWidth
    if (current.cx < minimum) current.cx = minimum
  }

  const last = row[row.length - 1]
  if (last !== undefined && last.cx + last.halfWidth > right) {
    last.cx = right - last.halfWidth
    for (let i = row.length - 2; i >= 0; i -= 1) {
      const next = row[i + 1]
      const current = row[i]
      if (next === undefined || current === undefined) continue
      const maximum =
        next.cx - next.halfWidth - LABEL_GAP - current.halfWidth
      if (current.cx > maximum) current.cx = maximum
    }
  }

  const first = row[0]
  // A tiny tolerance keeps floating-point rounding from rejecting a row that
  // fits exactly, which would otherwise make the row search never terminate.
  return first === undefined || first.cx - first.halfWidth >= left - 1e-6
}

/** Estimated width of a label, including its note and the gap between them. */
function labelWidth(point: DiagramPoint): number {
  const note =
    point.note === undefined ? 0 : NOTE_GAP + point.note.length * CHAR_WIDTH
  return point.label.length * CHAR_WIDTH + note + 6
}

function clamp(value: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2
  return Math.min(Math.max(value, min), max)
}

/** Round to one decimal so the generated markup stays compact. */
function round(value: number): number {
  return Math.round(value * 10) / 10
}

/** Format a tick with just enough decimals for the tick step. */
function defaultFormat(step: number): (value: number) => string {
  if (step >= 1) return (value) => String(Math.round(value))
  const decimals = Math.min(3, Math.ceil(-Math.log10(step)))
  return (value) => value.toFixed(decimals)
}

/** Round tick values at a 1, 2, or 5 multiple of a power of ten. */
function niceTicks(
  min: number,
  max: number,
  count: number,
): { ticks: number[]; step: number } {
  const span = max - min
  if (!(span > 0)) return { ticks: [min], step: 1 }

  const raw = span / Math.max(1, count)
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalized = raw / magnitude
  const step =
    (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) *
    magnitude
  if (!Number.isFinite(step) || step <= 0) return { ticks: [min], step: 1 }

  const first = Math.ceil(min / step) * step
  const total = Math.min(1000, Math.floor((max - first) / step) + 1)
  const ticks: number[] = []
  for (let i = 0; i < total; i += 1) {
    ticks.push(Number((first + i * step).toFixed(6)))
  }
  return { ticks, step }
}

/** The label font size, exported so callers can match it in their own styles. */
export const DIAGRAM_FONT_SIZE = FONT_SIZE
