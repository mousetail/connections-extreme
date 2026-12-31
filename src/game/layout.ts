import { BASE_BUBBLE_RADIUS, INITIAL_SPACING_FACTOR } from './constants.ts'
import type { Bubble } from './types.ts'

/**
 * Preferred surface gap between bubbles, as a multiple of the base radius.
 *
 * `INITIAL_SPACING_FACTOR` is the ideal centre distance in base radii, so it
 * equals the bubble diameter (2) plus this gap.
 */
const PREFERRED_GAP_FACTOR = INITIAL_SPACING_FACTOR - 2

/** Fisher-Yates shuffle using the supplied random source. */
function shuffle<T>(items: T[], random: () => number): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const swap = items[i]
    const other = items[j]
    if (swap === undefined || other === undefined) continue
    items[i] = other
    items[j] = swap
  }
}

/**
 * Randomly rearrange `bubbles` on a hex grid clipped to a disc.
 *
 * The bubble order is shuffled first, so the same set of positions produces a
 * different arrangement each time. The grid spacing grows with the average
 * bubble radius, which gives merged groups room without spreading a board of
 * single words any wider than the initial layout.
 */
export function shuffleBubbles(
  bubbles: Bubble[],
  random: () => number = Math.random,
  isComplete: (bubble: Bubble) => boolean = () => false,
): void {
  shuffle(bubbles, random)
  layoutBubbles(bubbles, random, isComplete)
}

/**
 * Arrange bubbles on a hexagonal grid clipped to a disc.
 *
 * A hex grid keeps the spacing uniform, and keeping only the points closest to
 * the centre makes the board read as a roughly circular cluster instead of a
 * square. The solver relaxes the exact spacing afterwards.
 *
 * Bubbles for which `isComplete` returns true are pushed to the outer rim, so
 * finished categories frame the board instead of crowding the middle.
 */
function layoutBubbles(
  bubbles: Bubble[],
  random: () => number,
  isComplete: (bubble: Bubble) => boolean,
): void {
  if (bubbles.length === 0) return

  const averageRadius =
    bubbles.reduce((sum, bubble) => sum + bubble.radius, 0) / bubbles.length
  const spacing = Math.max(
    BASE_BUBBLE_RADIUS * INITIAL_SPACING_FACTOR,
    2 * averageRadius + BASE_BUBBLE_RADIUS * PREFERRED_GAP_FACTOR,
  )
  const stepX = spacing
  const stepY = spacing * (Math.sqrt(3) / 2)
  const jitter = spacing * 0.04

  // Generate a grid large enough to hold every bubble, then keep the points
  // nearest the centre.
  const side = Math.ceil(Math.sqrt(bubbles.length * 1.5)) + 2
  const points: { x: number; y: number; distanceSq: number }[] = []

  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const x = (column - side / 2) * stepX + (row % 2) * (stepX / 2)
      const y = (row - side / 2) * stepY
      points.push({ x, y, distanceSq: x * x + y * y })
    }
  }

  points.sort((a, b) => a.distanceSq - b.distanceSq)

  // Points are ordered from the centre outwards, so placing the completed
  // categories last puts them on the outer rim.
  const ordered = [
    ...bubbles.filter((bubble) => !isComplete(bubble)),
    ...bubbles.filter((bubble) => isComplete(bubble)),
  ]

  ordered.forEach((bubble, index) => {
    const point = points[index]
    if (point === undefined) return
    bubble.position = {
      x: point.x + (random() - 0.5) * jitter,
      y: point.y + (random() - 0.5) * jitter,
    }
  })
}
