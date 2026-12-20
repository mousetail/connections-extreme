/** Size of one background tile in world units. */
export const BACKGROUND_TILE_SIZE = 64

export interface BackgroundCamera {
  x: number
  y: number
  zoom: number
  viewportWidth: number
  viewportHeight: number
}

export interface BackgroundTransform {
  /** Tile size in screen pixels. */
  size: number
  /** Horizontal offset of the repeating tile pattern, in screen pixels. */
  offsetX: number
  /** Vertical offset of the repeating tile pattern, in screen pixels. */
  offsetY: number
}

/**
 * Convert the camera transform into CSS background size and position.
 *
 * The pattern is anchored to world space: panning moves it and zooming scales
 * it. The offset is wrapped to one tile so the values stay small; wrapping by a
 * whole tile is invisible because the background repeats.
 */
export function backgroundTransform(
  camera: BackgroundCamera,
  tileSize = BACKGROUND_TILE_SIZE,
): BackgroundTransform {
  const size = tileSize * camera.zoom
  const originX = camera.viewportWidth / 2 - camera.x * camera.zoom
  const originY = camera.viewportHeight / 2 - camera.y * camera.zoom

  return {
    size,
    offsetX: wrap(originX, size),
    offsetY: wrap(originY, size),
  }
}

function wrap(value: number, size: number): number {
  if (size <= 0) return 0
  return ((value % size) + size) % size
}
