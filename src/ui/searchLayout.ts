/** An off-screen search match, positioned on the viewport edge. */
export interface SearchArrow {
  bubbleId: string
  /** Screen-space position of the arrow centre. */
  x: number
  y: number
  /** Direction from the viewport centre to the bubble, in radians. */
  angle: number
  /** Matched word or label, used for the tooltip. */
  label: string
}

/** Distance from the viewport edge to the arrow centre, in pixels. */
export const ARROW_MARGIN = 48

/** Spacing between arrows that point in roughly the same direction. */
const ARROW_SPACING = 34

/** Arrows within this angle (radians) are treated as the same direction. */
const ANGLE_GROUP_THRESHOLD = 0.25

/**
 * Clamp an arrow centre so a pill of `halfSize` stays inside the viewport.
 *
 * If the viewport is too small to fit the pill plus margins, the arrow is
 * centred instead of being pushed off screen.
 */
export function clampCenter(
  value: number,
  halfSize: number,
  viewportSize: number,
  margin: number,
): number {
  const min = halfSize + margin
  const max = viewportSize - halfSize - margin

  if (min > max) return viewportSize / 2

  return Math.min(max, Math.max(min, value))
}

/**
 * Intersect the ray from `(cx, cy)` through `(cx + dx, cy + dy)` with the
 * rectangle of half-extents `halfWidth`/`halfHeight`.
 *
 * Used to place an arrow on the viewport edge in the direction of an
 * off-screen bubble. A zero direction returns the centre.
 */
export function edgePoint(
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  halfWidth: number,
  halfHeight: number,
): { x: number; y: number } {
  if (dx === 0 && dy === 0) return { x: cx, y: cy }

  const scaleX = dx === 0 ? Infinity : halfWidth / Math.abs(dx)
  const scaleY = dy === 0 ? Infinity : halfHeight / Math.abs(dy)
  const scale = Math.min(scaleX, scaleY)

  return { x: cx + dx * scale, y: cy + dy * scale }
}

/**
 * Fan out arrows that share a direction so each one stays clickable.
 *
 * Arrows are grouped by angle and offset along the edge tangent, centred on
 * the original position. Arrows pointing in different directions are left
 * untouched.
 */
export function spreadArrows(
  arrows: readonly SearchArrow[],
): SearchArrow[] {
  if (arrows.length <= 1) return [...arrows]

  const sorted = [...arrows].sort((a, b) => a.angle - b.angle)
  const groups: SearchArrow[][] = []

  for (const arrow of sorted) {
    const group = groups[groups.length - 1]
    const first = group === undefined ? undefined : group[0]

    if (
      group !== undefined &&
      first !== undefined &&
      Math.abs(angleDelta(first.angle, arrow.angle)) < ANGLE_GROUP_THRESHOLD
    ) {
      group.push(arrow)
    } else {
      groups.push([arrow])
    }
  }

  const result: SearchArrow[] = []

  for (const group of groups) {
    group.forEach((arrow, index) => {
      const offset = (index - (group.length - 1) / 2) * ARROW_SPACING
      const tangentX = -Math.sin(arrow.angle)
      const tangentY = Math.cos(arrow.angle)

      result.push({
        ...arrow,
        x: arrow.x + tangentX * offset,
        y: arrow.y + tangentY * offset,
      })
    })
  }

  return result
}

function angleDelta(a: number, b: number): number {
  let delta = a - b
  while (delta > Math.PI) delta -= Math.PI * 2
  while (delta < -Math.PI) delta += Math.PI * 2
  return delta
}
