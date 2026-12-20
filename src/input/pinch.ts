import type { Vec2 } from '../game/types.ts'

/** State captured when a two-finger pinch begins. */
export interface PinchStart {
  /** Distance between the fingers at gesture start, in screen pixels. */
  distance: number
  /** Camera zoom at gesture start. */
  zoom: number
}

/** Where the camera should put the pinch anchor after the fingers move. */
export interface PinchUpdate {
  /** Zoom implied by the change in finger separation. */
  zoom: number
  /** Screen point the anchor should stay under. */
  screenPoint: Vec2
}

/** Minimum separation used to keep the zoom factor finite. */
const MIN_DISTANCE = 1

export function midpoint(a: Vec2, b: Vec2): Vec2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * Resolve a pinch gesture into a zoom and a screen anchor.
 *
 * The world point under the fingers' midpoint stays under that midpoint while
 * the distance between the fingers scales the zoom. Moving both fingers
 * together therefore pans, and moving them apart or together zooms.
 */
export function pinchUpdate(
  start: PinchStart,
  a: Vec2,
  b: Vec2,
): PinchUpdate {
  const currentDistance = Math.max(MIN_DISTANCE, distance(a, b))
  const startDistance = Math.max(MIN_DISTANCE, start.distance)

  return {
    zoom: start.zoom * (currentDistance / startDistance),
    screenPoint: midpoint(a, b),
  }
}
