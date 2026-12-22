import type { Vec2 } from '../game/types.ts'

/** How edge scrolling behaves. */
export interface EdgeScrollOptions {
  /** Distance from the viewport edge, in pixels, where scrolling starts. */
  margin: number
  /** Maximum pan speed, in screen pixels per second. */
  maxSpeed: number
}

export const DEFAULT_EDGE_SCROLL: EdgeScrollOptions = {
  margin: 64,
  maxSpeed: 900,
}

/**
 * Camera pan velocity, in screen pixels per second, for a pointer at `point`.
 *
 * While a bubble is dragged near the edge of the viewport the camera should
 * follow, so bubbles that are currently off screen can be reached without
 * letting go. The velocity ramps up as the pointer moves deeper into the
 * margin and is clamped at `maxSpeed`, so dragging far outside the window does
 * not accelerate without bound.
 *
 * A positive component means "move the camera right/down", which reveals
 * content in that direction. The centre of the viewport produces zero.
 */
export function edgeScrollVelocity(
  point: Vec2,
  viewportWidth: number,
  viewportHeight: number,
  options: EdgeScrollOptions = DEFAULT_EDGE_SCROLL,
): Vec2 {
  return {
    x: axisVelocity(point.x, viewportWidth, options),
    y: axisVelocity(point.y, viewportHeight, options),
  }
}

function axisVelocity(
  value: number,
  size: number,
  options: EdgeScrollOptions,
): number {
  if (!Number.isFinite(value) || !Number.isFinite(size) || size <= 0) return 0

  // On a very small viewport the two margins would overlap, so cap the margin
  // at half the viewport and let the zones meet in the middle.
  const margin = Math.max(1, Math.min(options.margin, size / 2))
  const maxSpeed = Math.max(0, options.maxSpeed)

  if (value < margin) {
    return -ramp((margin - value) / margin) * maxSpeed
  }

  if (value > size - margin) {
    return ramp((value - (size - margin)) / margin) * maxSpeed
  }

  return 0
}

/** Clamp a 0–1 depth ratio so points outside the viewport stay at full speed. */
function ramp(ratio: number): number {
  return Math.min(1, Math.max(0, ratio))
}
