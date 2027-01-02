import { escapeHtml } from './html.ts'

/**
 * A directed "most confused with" edge between two categories: the arrow leaves
 * `from` and points at `to`, the category `from` is most often confused with.
 */
export interface ConfusionEdge {
  /** Display name of the category the arrow leaves. */
  from: string
  /** Display name of the category the arrow points at. */
  to: string
  /** Distinct players who made this confusion. */
  players: number
}

/** Minimum distinct players before a confusion arrow is drawn. */
export const MIN_CONFUSION_PLAYERS = 5

/** Label font size, in user units. */
const FONT_SIZE = 11
/** Advance width of one character in the monospace label font. */
const CHAR_WIDTH = 6.8
/** Radius of a category circle. */
const NODE_RADIUS = 5
/** Gap between a node and its label. */
const LABEL_GAP = 8
/** Extra radial gap applied to every other label near the top or bottom. */
const LABEL_STAGGER = 12
/** |cos(angle)| below which a label is centred rather than left- or right-aligned. */
const ANCHOR_THRESHOLD = 0.15
/** Gap between a node's edge and the start or end of an arrow. */
const EDGE_GAP = 3
/** Curvature of an arrow as a fraction of its chord length. */
const CURVATURE = 0.14
const MIN_CURVATURE = 5
const MAX_CURVATURE = 26
/** Extra curvature that separates the two arrows of a reciprocal pair. */
const PAIR_OFFSET = 9
/** Length and half-width of an arrowhead. */
const HEAD_LENGTH = 7
const HEAD_WIDTH = 3.2
/** Padding around the diagram. */
const PAD = 8
/** Half-width and half-height of the base ellipse the nodes sit on. */
const BASE_RADIUS_X = 400
const BASE_RADIUS_Y = 160
/** How much the ellipse grows when labels would otherwise overlap. */
const SCALE_STEP = 1.12
const MAX_SCALE_STEPS = 6

interface Point {
  x: number
  y: number
}

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

interface PlacedNode {
  name: string
  angle: number
  x: number
  y: number
}

interface PlacedLabel {
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
  box: Box
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Order the categories so that each connected group of confusions occupies a
 * contiguous arc of the circle. Within a group the two categories of the core
 * reciprocal pair sit next to each other, with each one's satellites fanned out
 * on its own side, so edges stay short and rarely cross.
 */
function orderNodes(edges: readonly ConfusionEdge[]): string[] {
  const adjacency = new Map<string, Set<string>>()
  const outEdge = new Map<string, string>()
  const children = new Map<string, string[]>()
  const connect = (a: string, b: string): void => {
    let set = adjacency.get(a)
    if (set === undefined) {
      set = new Set()
      adjacency.set(a, set)
    }
    set.add(b)
  }
  for (const edge of edges) {
    connect(edge.from, edge.to)
    connect(edge.to, edge.from)
    outEdge.set(edge.from, edge.to)
    const list = children.get(edge.to)
    if (list === undefined) children.set(edge.to, [edge.from])
    else list.push(edge.from)
  }

  const seen = new Set<string>()
  const components: string[][] = []
  for (const start of adjacency.keys()) {
    if (seen.has(start)) continue
    const component: string[] = []
    const queue = [start]
    seen.add(start)
    while (queue.length > 0) {
      const node = queue.shift()
      if (node === undefined) break
      component.push(node)
      for (const neighbour of adjacency.get(node) ?? []) {
        if (!seen.has(neighbour)) {
          seen.add(neighbour)
          queue.push(neighbour)
        }
      }
    }
    components.push(component)
  }

  components.sort(
    (a, b) => b.length - a.length || (a[0] ?? '').localeCompare(b[0] ?? ''),
  )

  const order: string[] = []
  for (const component of components) {
    order.push(...orderComponent(component, adjacency, outEdge, children))
  }
  return order
}

function orderComponent(
  component: readonly string[],
  adjacency: ReadonlyMap<string, Set<string>>,
  outEdge: ReadonlyMap<string, string>,
  children: ReadonlyMap<string, string[]>,
): string[] {
  const start = component.find((node) => outEdge.has(node)) ?? component[0] ?? ''
  const cycle = findCycle(start, outEdge)
  const first = cycle[0]
  const second = cycle[1]
  if (cycle.length === 2 && first !== undefined && second !== undefined) {
    return [
      ...postOrder(first, second, children),
      ...preOrder(second, first, children),
    ]
  }
  return breadthFirst(component, adjacency)
}

/** The cycle a node eventually reaches by following its most-confused arrows. */
function findCycle(
  start: string,
  outEdge: ReadonlyMap<string, string>,
): string[] {
  const index = new Map<string, number>()
  const path: string[] = []
  let node: string | undefined = start
  while (node !== undefined && !index.has(node)) {
    index.set(node, path.length)
    path.push(node)
    node = outEdge.get(node)
  }
  if (node === undefined) return []
  return path.slice(index.get(node) ?? 0)
}

function subtreeSize(
  node: string,
  parent: string,
  children: ReadonlyMap<string, string[]>,
): number {
  let size = 1
  for (const child of children.get(node) ?? []) {
    if (child !== parent) size += subtreeSize(child, node, children)
  }
  return size
}

/** A node's satellites, ending with the node itself, so it abuts its partner. */
function postOrder(
  node: string,
  parent: string,
  children: ReadonlyMap<string, string[]>,
): string[] {
  const kids = (children.get(node) ?? [])
    .filter((child) => child !== parent)
    .sort(
      (a, b) =>
        subtreeSize(b, node, children) - subtreeSize(a, node, children) ||
        a.localeCompare(b),
    )
  const result: string[] = []
  for (const child of kids) result.push(...postOrder(child, node, children))
  result.push(node)
  return result
}

/** A node followed by its satellites, so it abuts its partner. */
function preOrder(
  node: string,
  parent: string,
  children: ReadonlyMap<string, string[]>,
): string[] {
  const kids = (children.get(node) ?? [])
    .filter((child) => child !== parent)
    .sort(
      (a, b) =>
        subtreeSize(a, node, children) - subtreeSize(b, node, children) ||
        a.localeCompare(b),
    )
  const result: string[] = [node]
  for (const child of kids) result.push(...preOrder(child, node, children))
  return result
}

/** Fallback for groups whose core is a cycle longer than two categories. */
function breadthFirst(
  component: readonly string[],
  adjacency: ReadonlyMap<string, Set<string>>,
): string[] {
  const start = [...component].sort(
    (a, b) =>
      (adjacency.get(b)?.size ?? 0) - (adjacency.get(a)?.size ?? 0) ||
      a.localeCompare(b),
  )[0]
  if (start === undefined) return []
  const order: string[] = []
  const visited = new Set([start])
  const queue = [start]
  while (queue.length > 0) {
    const node = queue.shift()
    if (node === undefined) break
    order.push(node)
    for (const neighbour of [...(adjacency.get(node) ?? [])].sort()) {
      if (!visited.has(neighbour)) {
        visited.add(neighbour)
        queue.push(neighbour)
      }
    }
  }
  return order
}

function placeNodes(
  order: readonly string[],
  radiusX: number,
  radiusY: number,
): PlacedNode[] {
  const count = order.length
  return order.map((name, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count
    return {
      name,
      angle,
      x: radiusX * Math.cos(angle),
      y: radiusY * Math.sin(angle),
    }
  })
}

function placeLabel(node: PlacedNode, index: number): PlacedLabel {
  const cos = Math.cos(node.angle)
  const sin = Math.sin(node.angle)
  const stagger =
    Math.abs(cos) < ANCHOR_THRESHOLD && index % 2 === 1 ? LABEL_STAGGER : 0
  const gap = LABEL_GAP + stagger
  const x = node.x + cos * gap
  const y = node.y + sin * gap
  const width = node.name.length * CHAR_WIDTH
  let anchor: PlacedLabel['anchor']
  let x0: number
  if (cos > ANCHOR_THRESHOLD) {
    anchor = 'start'
    x0 = x
  } else if (cos < -ANCHOR_THRESHOLD) {
    anchor = 'end'
    x0 = x - width
  } else {
    anchor = 'middle'
    x0 = x - width / 2
  }
  return {
    x,
    y,
    anchor,
    box: { x0, y0: y - FONT_SIZE / 2, x1: x0 + width, y1: y + FONT_SIZE / 2 },
  }
}

function boxesOverlap(labels: readonly PlacedLabel[]): boolean {
  for (let i = 0; i < labels.length; i += 1) {
    for (let j = i + 1; j < labels.length; j += 1) {
      const a = labels[i]
      const b = labels[j]
      if (a === undefined || b === undefined) continue
      if (a.box.x0 < b.box.x1 && b.box.x0 < a.box.x1 && a.box.y0 < b.box.y1 && b.box.y0 < a.box.y1) {
        return true
      }
    }
  }
  return false
}

/**
 * A curved arrow from one node to another. The curve always bows towards the
 * centre of the circle, so it never crosses the labels on the outside, and
 * `offset` pushes the two arrows of a reciprocal pair apart so both are visible.
 */
function arrow(
  from: PlacedNode,
  to: PlacedNode,
  centre: Point,
  offset: number,
): { path: string; head: string } {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy) || 1
  const ux = dx / length
  const uy = dy / length
  const startX = from.x + ux * (NODE_RADIUS + EDGE_GAP)
  const startY = from.y + uy * (NODE_RADIUS + EDGE_GAP)
  const endX = to.x - ux * (NODE_RADIUS + EDGE_GAP)
  const endY = to.y - uy * (NODE_RADIUS + EDGE_GAP)
  const midX = (from.x + to.x) / 2
  const midY = (from.y + to.y) / 2
  let perpX = -uy
  let perpY = ux
  if (perpX * (centre.x - midX) + perpY * (centre.y - midY) < 0) {
    perpX = -perpX
    perpY = -perpY
  }
  const curvature =
    Math.min(MAX_CURVATURE, Math.max(MIN_CURVATURE, length * CURVATURE)) + offset
  const controlX = midX + perpX * curvature
  const controlY = midY + perpY * curvature
  const path = `M ${round(startX)} ${round(startY)} Q ${round(controlX)} ${round(controlY)} ${round(endX)} ${round(endY)}`

  const tangentX = endX - controlX
  const tangentY = endY - controlY
  const tangentLength = Math.hypot(tangentX, tangentY) || 1
  const nx = tangentX / tangentLength
  const ny = tangentY / tangentLength
  const baseX = endX - nx * HEAD_LENGTH
  const baseY = endY - ny * HEAD_LENGTH
  const head = `M ${round(endX)} ${round(endY)} L ${round(baseX - ny * HEAD_WIDTH)} ${round(baseY + nx * HEAD_WIDTH)} L ${round(baseX + ny * HEAD_WIDTH)} ${round(baseY - nx * HEAD_WIDTH)} Z`
  return { path, head }
}

/**
 * Render the category-confusion graph: one circle per category, one arrow from
 * each category to the category it is most often confused with. Reciprocal
 * pairs get an arrow in each direction.
 */
export function renderConfusionDiagram(edges: readonly ConfusionEdge[]): string {
  const order = orderNodes(edges)

  let radiusX = BASE_RADIUS_X
  let radiusY = BASE_RADIUS_Y
  let nodes = placeNodes(order, radiusX, radiusY)
  let labels = nodes.map(placeLabel)
  for (let step = 0; step < MAX_SCALE_STEPS && boxesOverlap(labels); step += 1) {
    radiusX *= SCALE_STEP
    radiusY *= SCALE_STEP
    nodes = placeNodes(order, radiusX, radiusY)
    labels = nodes.map(placeLabel)
  }

  const byName = new Map(nodes.map((node) => [node.name, node]))
  const centre: Point = { x: 0, y: 0 }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const include = (x: number, y: number): void => {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  for (const node of nodes) {
    include(node.x - NODE_RADIUS, node.y - NODE_RADIUS)
    include(node.x + NODE_RADIUS, node.y + NODE_RADIUS)
  }
  for (const label of labels) {
    include(label.box.x0, label.box.y0)
    include(label.box.x1, label.box.y1)
  }

  const width = maxX - minX + PAD * 2
  const height = maxY - minY + PAD * 2
  const translateX = -minX + PAD
  const translateY = -minY + PAD

  const arrows = edges.map((edge) => {
    const from = byName.get(edge.from)
    const to = byName.get(edge.to)
    if (from === undefined || to === undefined) return ''
    const offset = edge.from > edge.to ? PAIR_OFFSET : 0
    const { path, head } = arrow(from, to, centre, offset)
    const title = `${escapeHtml(edge.from)} → ${escapeHtml(edge.to)}: ${edge.players} players`
    return `<g class="confusion-arrow"><title>${title}</title><path class="confusion-edge" d="${path}" /><path class="confusion-head" d="${head}" /></g>`
  })

  const circles = nodes.map((node, index) => {
    const label = labels[index]
    if (label === undefined) return ''
    return `<g class="confusion-node-group"><title>${escapeHtml(node.name)}</title><circle class="confusion-node" cx="${round(node.x)}" cy="${round(node.y)}" r="${NODE_RADIUS}" /><text class="confusion-label" x="${round(label.x)}" y="${round(label.y)}" text-anchor="${label.anchor}" dominant-baseline="middle">${escapeHtml(node.name)}</text></g>`
  })

  return `<svg class="diagram confusion" viewBox="0 0 ${round(width)} ${round(height)}" role="img" aria-label="Category confusion: each arrow points from a category to the category it is most often confused with">
  <g transform="translate(${round(translateX)} ${round(translateY)})">
    ${arrows.join('\n    ')}
    ${circles.join('\n    ')}
  </g>
</svg>`
}
