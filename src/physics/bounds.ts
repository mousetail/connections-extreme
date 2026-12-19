import type { Bubble } from '../game/types.ts'

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/**
 * Bounding box of all bubbles, expanded by `padding`.
 *
 * The bounds become the hard walls of the physics world. They are computed
 * once at startup so the board has generous room to spread out.
 */
export function computeBounds(
  bubbles: readonly Bubble[],
  padding: number,
): Bounds {
  if (bubbles.length === 0) {
    return { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 }
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const bubble of bubbles) {
    minX = Math.min(minX, bubble.position.x - bubble.radius)
    minY = Math.min(minY, bubble.position.y - bubble.radius)
    maxX = Math.max(maxX, bubble.position.x + bubble.radius)
    maxY = Math.max(maxY, bubble.position.y + bubble.radius)
  }

  return {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
  }
}
