import { describe, expect, it } from 'vitest'
import { renderLineDiagram } from '../scripts/analytics/diagram.ts'

/** The `d` attribute of every leader line in the diagram. */
function leaderPaths(svg: string): string[] {
  return [...svg.matchAll(/class="diagram-leader" d="([^"]+)"/g)].map(
    (match) => match[1] ?? '',
  )
}

/** Split a path into the displacement of each segment after the first move. */
function segments(path: string): { dx: number; dy: number }[] {
  const tokens = path.match(/[MVLH]|-?\d+(?:\.\d+)?/g) ?? []
  const result: { dx: number; dy: number }[] = []
  let x = 0
  let y = 0
  let index = 0

  while (index < tokens.length) {
    const command = tokens[index]
    index += 1
    if (command === 'M' || command === 'L') {
      const nx = Number(tokens[index])
      const ny = Number(tokens[index + 1])
      index += 2
      result.push({ dx: nx - x, dy: ny - y })
      x = nx
      y = ny
    } else if (command === 'V') {
      const ny = Number(tokens[index])
      index += 1
      result.push({ dx: 0, dy: ny - y })
      y = ny
    } else if (command === 'H') {
      const nx = Number(tokens[index])
      index += 1
      result.push({ dx: nx - x, dy: 0 })
      x = nx
    }
  }

  return result
}

/**
 * Count the places where one leader's vertical cuts another leader's horizontal
 * run. Corners where a leader's own vertical meets its own run are excluded by
 * the strict comparisons.
 */
function crossings(svg: string): number {
  const verticals: { x: number; y1: number; y2: number }[] = []
  const horizontals: { y: number; x1: number; x2: number }[] = []

  for (const path of leaderPaths(svg)) {
    const tokens = path.match(/[MVLH]|-?\d+(?:\.\d+)?/g) ?? []
    let x = 0
    let y = 0
    let index = 0
    while (index < tokens.length) {
      const command = tokens[index]
      index += 1
      if (command === 'M' || command === 'L') {
        x = Number(tokens[index])
        y = Number(tokens[index + 1])
        index += 2
      } else if (command === 'V') {
        const next = Number(tokens[index])
        index += 1
        verticals.push({ x, y1: Math.min(y, next), y2: Math.max(y, next) })
        y = next
      } else if (command === 'H') {
        const next = Number(tokens[index])
        index += 1
        horizontals.push({ y, x1: Math.min(x, next), x2: Math.max(x, next) })
        x = next
      }
    }
  }

  let total = 0
  for (const vertical of verticals) {
    for (const horizontal of horizontals) {
      if (
        vertical.x > horizontal.x1 &&
        vertical.x < horizontal.x2 &&
        horizontal.y > vertical.y1 &&
        horizontal.y < vertical.y2
      ) {
        total += 1
      }
    }
  }
  return total
}

describe('renderLineDiagram', () => {
  it('returns nothing for an empty list', () => {
    expect(renderLineDiagram([])).toBe('')
  })

  it('renders one dot and one label per point', () => {
    const svg = renderLineDiagram([
      { value: 1, label: 'one' },
      { value: 2, label: 'two' },
    ])

    expect(svg.match(/class="diagram-dot"/g)).toHaveLength(2)
    expect(svg.match(/class="diagram-label"/g)).toHaveLength(2)
    expect(svg).toContain('one')
    expect(svg).toContain('two')
  })

  it('draws a single axis with ticks and a caption', () => {
    const svg = renderLineDiagram([{ value: 10, label: 'ten' }], {
      caption: 'merge attempts',
      description: 'Test diagram',
    })

    expect(svg.match(/class="diagram-axis"/g)).toHaveLength(1)
    expect(svg).toContain('class="diagram-tick"')
    expect(svg).toContain('merge attempts')
    expect(svg).toContain('aria-label="Test diagram"')
  })

  it('uses only horizontal, vertical, and 45 degree leader segments', () => {
    const points = Array.from({ length: 40 }, (_, index) => ({
      value: index % 5,
      label: `label ${index}`,
    }))

    const paths = leaderPaths(renderLineDiagram(points))
    expect(paths).toHaveLength(points.length)

    for (const path of paths) {
      // The first segment is the move to the dot, which has no slope to check.
      for (const { dx, dy } of segments(path).slice(1)) {
        const horizontal = dy === 0
        const vertical = dx === 0
        const diagonal = Math.abs(Math.abs(dx) - Math.abs(dy)) < 1e-6
        expect(horizontal || vertical || diagonal).toBe(true)
      }
    }
  })

  it('gives every leader its own horizontal track so runs never overlap', () => {
    // Regression: every horizontal run used to sit at the same height as its
    // label, so runs in one row were collinear and impossible to tell apart.
    const points = Array.from({ length: 30 }, (_, index) => ({
      value: index % 3,
      label: `word-${index}`,
    }))
    const svg = renderLineDiagram(points)

    const runs: { y: number; x1: number; x2: number }[] = []
    for (const path of leaderPaths(svg)) {
      const tokens = path.match(/[MVLH]|-?\d+(?:\.\d+)?/g) ?? []
      let x = 0
      let y = 0
      let index = 0
      while (index < tokens.length) {
        const command = tokens[index]
        index += 1
        if (command === 'M' || command === 'L') {
          x = Number(tokens[index])
          y = Number(tokens[index + 1])
          index += 2
        } else if (command === 'V') {
          y = Number(tokens[index])
          index += 1
        } else if (command === 'H') {
          const next = Number(tokens[index])
          index += 1
          runs.push({ y, x1: Math.min(x, next), x2: Math.max(x, next) })
          x = next
        }
      }
    }

    expect(runs.length).toBeGreaterThan(0)
    for (let i = 0; i < runs.length; i += 1) {
      for (let j = i + 1; j < runs.length; j += 1) {
        const a = runs[i]
        const b = runs[j]
        if (a === undefined || b === undefined) continue
        if (Math.abs(a.y - b.y) > 0.05) continue
        expect(Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)).toBeLessThanOrEqual(
          0.05,
        )
      }
    }
  })

  it('meets the centre of the word with a 45 degree final segment', () => {
    const points = Array.from({ length: 12 }, (_, index) => ({
      value: index,
      label: `word-${index}`,
      note: `${index}`,
    }))
    const svg = renderLineDiagram(points)

    const labels = [
      ...svg.matchAll(/class="diagram-label" x="([^"]+)"/g),
    ].map((match) => Number(match[1]))
    const paths = leaderPaths(svg)
    expect(paths).toHaveLength(labels.length)

    for (let i = 0; i < paths.length; i += 1) {
      const segs = segments(paths[i] ?? '')
      const last = segs[segs.length - 1]
      if (last === undefined) continue

      // The final segment is either a plain vertical (the label sits over its
      // dot) or a 45 degree diagonal into the middle of the word.
      const vertical = last.dx === 0
      const diagonal = Math.abs(Math.abs(last.dx) - Math.abs(last.dy)) < 1e-6
      expect(vertical || diagonal).toBe(true)

      // It ends inside the label, left of centre because the note follows the
      // word, rather than at the nearest edge.
      const endX = segs.reduce((sum, seg) => sum + seg.dx, 0)
      const cx = labels[i] ?? 0
      expect(endX).toBeLessThan(cx)
      expect(endX).toBeGreaterThan(cx - 20)
    }
  })

  it('reserves a margin at each end of the axis for long labels at the extremes', () => {
    const svg = renderLineDiagram([
      { value: 0, label: 'A Good Snowman is Hard to Build', note: '1.3' },
      { value: 1, label: 'short', note: '2.0' },
    ])

    // The axis stops well short of the viewBox edges.
    const axis = svg.match(/class="diagram-axis" x1="([^"]+)"[^>]*x2="([^"]+)"/)
    expect(axis).not.toBeNull()
    expect(Number(axis?.[1])).toBeGreaterThan(50)
    expect(Number(axis?.[2])).toBeLessThan(1080 - 50)

    // The long label on the lowest value is centred on its dot instead of
    // being pushed inwards by the edge of the diagram.
    const labels = [
      ...svg.matchAll(/class="diagram-label" x="([^"]+)"/g),
    ].map((match) => Number(match[1]))
    const dots = [...svg.matchAll(/class="diagram-dot" cx="([^"]+)"/g)].map(
      (match) => Number(match[1]),
    )
    expect(labels[0]).toBeCloseTo(dots[0] ?? 0, 0)
  })

  it('orders tracks so leaders do not cut across each other', () => {
    // Regression: values clustered at one end with wide labels. A short run used
    // to take the track nearest the axis just because it fitted there, and the
    // longer runs then cut straight through it.
    const svg = renderLineDiagram(
      [
        { value: 1385, label: 'Monuments', note: '1,385' },
        { value: 1389, label: 'Non-Human Body Parts', note: '1,389' },
        { value: 1394, label: 'Tools', note: '1,394' },
        { value: 1396, label: 'Musical Instruments', note: '1,396' },
        { value: 1399, label: 'Brightest Stars', note: '1,399' },
        { value: 1402, label: 'Esoteric Punctuation', note: '1,402' },
        { value: 1405, label: 'Dwarf Planets', note: '1,405' },
      ],
      { min: 0, max: 1475 },
    )

    expect(crossings(svg)).toBe(0)
  })

  it('spreads dense labels across rows so they do not overlap', () => {
    const points = Array.from({ length: 30 }, (_, index) => ({
      value: 1,
      label: `word-${index}`,
    }))
    const svg = renderLineDiagram(points)

    const labels = [
      ...svg.matchAll(/class="diagram-label" x="([^"]+)" y="([^"]+)"/g),
    ].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }))
    expect(labels).toHaveLength(points.length)

    const rows = new Map<number, number[]>()
    for (const label of labels) {
      const row = rows.get(label.y) ?? []
      row.push(label.x)
      rows.set(label.y, row)
    }

    // Dense values must use several rows, and each row is packed left to right.
    expect(rows.size).toBeGreaterThan(1)
    for (const xs of rows.values()) {
      for (let i = 1; i < xs.length; i += 1) {
        expect(xs[i]).toBeGreaterThan(xs[i - 1] ?? 0)
      }
    }
  })

  it('places a label that sits exactly on the axis minimum', () => {
    // Regression: the clamped centre used to land a rounding error short of the
    // left edge, so no row ever accepted the label and the layout never ended.
    const svg = renderLineDiagram(
      [
        { value: 0, label: 'Dodgeball', note: '14.2' },
        { value: 1, label: 'Jeopardy', note: '14.3' },
      ],
      { min: 0, max: 1 },
    )

    expect(svg).toContain('Dodgeball')
    expect(svg).toContain('Jeopardy')
  })

  it('keeps every label inside the viewBox', () => {
    const svg = renderLineDiagram(
      Array.from({ length: 20 }, (_, index) => ({
        value: index,
        label: `a rather long label ${index}`,
      })),
      { width: 400 },
    )

    for (const match of svg.matchAll(/class="diagram-label" x="([^"]+)"/g)) {
      const x = Number(match[1])
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(400)
    }
  })

  it('escapes labels and notes', () => {
    const svg = renderLineDiagram([
      { value: 1, label: '<script>', note: '"x"' },
    ])

    expect(svg).not.toContain('<script>')
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).toContain('&quot;x&quot;')
  })
})
