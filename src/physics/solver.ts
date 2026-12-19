import Delaunator from 'delaunator'
import type { Vec2 } from '../game/types.ts'
import type { Bounds } from './bounds.ts'

/** A body the solver can move: a centre position and a radius. */
export interface SolverBody {
  position: Vec2
  radius: number
}

export interface SolverOptions {
  /** Relaxation iterations. More iterations propagate changes further. */
  iterations: number
  /** Fraction of each violation corrected per iteration, in `(0, 1]`. */
  relaxation: number
  /** Ideal surface gap between Voronoi neighbours. */
  targetGap: number
}

interface Edge {
  a: number
  b: number
}

const GOLDEN_ANGLE = 2.399963229728653

/**
 * Position-based constraint relaxation over the Voronoi-neighbour graph.
 *
 * Two bubbles are Voronoi neighbours when their Voronoi cells share an edge.
 * The Delaunay triangulation is the dual of the Voronoi diagram, but it also
 * contains degenerate "sliver" edges (for example between collinear points or
 * across the diagonal of a square) that are not real Voronoi neighbours. We
 * therefore keep only the **Gabriel** edges: an edge is kept when the circle
 * with the edge as diameter contains no other bubble. This is a subset of the
 * Delaunay graph that matches the true Voronoi adjacency and ignores slivers.
 *
 * Every kept edge is treated as a spring with rest length
 * `r_i + r_j + targetGap`, so each iteration moves both bubbles toward the
 * ideal gap. Using this graph instead of the k nearest neighbours matters for
 * holes: a gap in the packing is spanned by Gabriel edges, so the surrounding
 * bubbles are pulled together and the hole closes.
 *
 * The solver works on copies of the positions and returns the solved targets,
 * so it never mutates the input. It is deterministic: coincident bubbles are
 * nudged apart along a deterministic golden-angle direction before
 * triangulation.
 */
export function solvePositions(
  bodies: readonly SolverBody[],
  bounds: Bounds,
  options: SolverOptions,
): Vec2[] {
  const count = bodies.length
  const positions: Vec2[] = bodies.map((body) => ({
    x: body.position.x,
    y: body.position.y,
  }))

  if (count === 0) return positions

  const radii = bodies.map((body) => body.radius)

  if (count === 1) {
    clampToBounds(positions[0], radii[0], bounds)
    return positions
  }

  // Delaunator skips coincident points, so nudge exact duplicates apart.
  nudgeDuplicates(positions)

  const edges = neighbourEdges(positions)
  const displacements: Vec2[] = positions.map(() => ({ x: 0, y: 0 }))

  for (let iteration = 0; iteration < options.iterations; iteration += 1) {
    for (const displacement of displacements) {
      displacement.x = 0
      displacement.y = 0
    }

    for (const edge of edges) {
      const a = positions[edge.a]
      const b = positions[edge.b]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const distance = Math.sqrt(dx * dx + dy * dy)
      if (distance < 1e-6) continue

      const target = radii[edge.a] + radii[edge.b] + options.targetGap
      const correction = (target - distance) * 0.5 * options.relaxation
      const nx = dx / distance
      const ny = dy / distance

      // Positive correction pushes the pair apart; negative pulls it together.
      displacements[edge.a].x -= nx * correction
      displacements[edge.a].y -= ny * correction
      displacements[edge.b].x += nx * correction
      displacements[edge.b].y += ny * correction
    }

    for (let index = 0; index < count; index += 1) {
      positions[index].x += displacements[index].x
      positions[index].y += displacements[index].y
      clampToBounds(positions[index], radii[index], bounds)
    }
  }

  return positions
}

/**
 * Voronoi-neighbour edges: the Gabriel subgraph of the Delaunay triangulation.
 *
 * Degenerate inputs (fewer than three points, or collinear points that produce
 * no triangles) fall back to a simple chain so the solver always has
 * constraints to work with.
 */
function neighbourEdges(positions: readonly Vec2[]): Edge[] {
  const count = positions.length
  if (count === 2) return [{ a: 0, b: 1 }]

  const delaunay = Delaunator.from(
    positions as Vec2[],
    (point) => point.x,
    (point) => point.y,
  )
  const { triangles, halfedges } = delaunay
  const edges: Edge[] = []

  for (let halfedge = 0; halfedge < triangles.length; halfedge += 1) {
    const opposite = halfedges[halfedge]
    // Interior edges appear twice; keep only one half-edge. Hull edges have no
    // opposite and are kept once.
    if (opposite !== -1 && opposite < halfedge) continue

    edges.push({
      a: triangles[halfedge],
      b: triangles[nextHalfedge(halfedge)],
    })
  }

  if (edges.length === 0) {
    const order = positions
      .map((_, index) => index)
      .sort(
        (a, b) =>
          positions[a].x - positions[b].x || positions[a].y - positions[b].y,
      )

    for (let index = 1; index < order.length; index += 1) {
      edges.push({ a: order[index - 1], b: order[index] })
    }
  }

  const gabriel = edges.filter((edge) => isGabrielEdge(edge, positions))
  return gabriel.length > 0 ? gabriel : edges
}

/**
 * True when no other point lies inside the circle with `edge` as diameter.
 *
 * This is the Gabriel-graph condition. It removes Delaunay slivers (collinear
 * points, square diagonals) that are not true Voronoi neighbours.
 */
function isGabrielEdge(edge: Edge, positions: readonly Vec2[]): boolean {
  const a = positions[edge.a]
  const b = positions[edge.b]
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq < 1e-12) return false

  const midX = (a.x + b.x) / 2
  const midY = (a.y + b.y) / 2
  const radiusSq = lengthSq / 4

  for (let index = 0; index < positions.length; index += 1) {
    if (index === edge.a || index === edge.b) continue

    const px = positions[index].x - midX
    const py = positions[index].y - midY
    if (px * px + py * py < radiusSq) return false
  }

  return true
}

function nextHalfedge(halfedge: number): number {
  return halfedge % 3 === 2 ? halfedge - 2 : halfedge + 1
}

/** Separate exactly coincident points so Delaunator does not drop them. */
function nudgeDuplicates(positions: Vec2[]): void {
  for (let i = 0; i < positions.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      const dx = positions[i].x - positions[j].x
      const dy = positions[i].y - positions[j].y
      if (dx * dx + dy * dy < 1e-8) {
        const angle = i * GOLDEN_ANGLE
        positions[i].x += Math.cos(angle) * 0.01
        positions[i].y += Math.sin(angle) * 0.01
        break
      }
    }
  }
}

function clampToBounds(position: Vec2, radius: number, bounds: Bounds): void {
  const left = bounds.minX + radius
  const right = bounds.maxX - radius
  const top = bounds.minY + radius
  const bottom = bounds.maxY - radius

  position.x = Math.min(right, Math.max(left, position.x))
  position.y = Math.min(bottom, Math.max(top, position.y))
}
