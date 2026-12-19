import { MAX_ZOOM, MIN_ZOOM } from '../game/constants.ts'
import type { Bubble, Vec2 } from '../game/types.ts'
import type { Bounds } from '../physics/bounds.ts'

/**
 * World ↔ screen transform with pan, zoom, and clamping to the world bounds.
 *
 * `x`/`y` are the world coordinates at the centre of the viewport. `zoom` is
 * screen pixels per world unit.
 */
export class Camera {
  x = 0
  y = 0
  zoom = 1
  viewportWidth = 1
  viewportHeight = 1

  private bounds: Bounds

  constructor(bounds: Bounds) {
    this.bounds = bounds
  }

  setBounds(bounds: Bounds): void {
    this.bounds = bounds
    this.clamp()
  }

  setViewport(width: number, height: number): void {
    this.viewportWidth = Math.max(1, width)
    this.viewportHeight = Math.max(1, height)
    this.clamp()
  }

  worldToScreen(point: Vec2): Vec2 {
    return {
      x: (point.x - this.x) * this.zoom + this.viewportWidth / 2,
      y: (point.y - this.y) * this.zoom + this.viewportHeight / 2,
    }
  }

  screenToWorld(point: Vec2): Vec2 {
    return {
      x: (point.x - this.viewportWidth / 2) / this.zoom + this.x,
      y: (point.y - this.viewportHeight / 2) / this.zoom + this.y,
    }
  }

  panByScreenDelta(dx: number, dy: number): void {
    this.x -= dx / this.zoom
    this.y -= dy / this.zoom
    this.clamp()
  }

  /** Zoom by `factor`, keeping the world point under the cursor fixed. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const before = this.screenToWorld({ x: screenX, y: screenY })
    this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM)
    const after = this.screenToWorld({ x: screenX, y: screenY })

    this.x += before.x - after.x
    this.y += before.y - after.y
    this.clamp()
  }

  /** Frame all bubbles with `padding` world units of breathing room. */
  fitToBubbles(
    bubbles: readonly Bubble[],
    padding: number,
    minZoom = MIN_ZOOM,
  ): void {
    if (bubbles.length === 0) {
      this.x = (this.bounds.minX + this.bounds.maxX) / 2
      this.y = (this.bounds.minY + this.bounds.maxY) / 2
      this.zoom = 1
      this.clamp()
      return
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

    const width = Math.max(1, maxX - minX + padding * 2)
    const height = Math.max(1, maxY - minY + padding * 2)
    const zoom = Math.min(
      this.viewportWidth / width,
      this.viewportHeight / height,
    )

    this.zoom = clamp(Math.max(zoom, minZoom), MIN_ZOOM, MAX_ZOOM)
    this.x = (minX + maxX) / 2
    this.y = (minY + maxY) / 2
    this.clamp()
  }

  /** World-space rectangle currently visible, plus an optional margin. */
  viewBounds(margin = 0): Bounds {
    const halfWidth = this.viewportWidth / (2 * this.zoom) + margin
    const halfHeight = this.viewportHeight / (2 * this.zoom) + margin

    return {
      minX: this.x - halfWidth,
      minY: this.y - halfHeight,
      maxX: this.x + halfWidth,
      maxY: this.y + halfHeight,
    }
  }

  private clamp(): void {
    const halfWidth = this.viewportWidth / (2 * this.zoom)
    const halfHeight = this.viewportHeight / (2 * this.zoom)
    const worldWidth = this.bounds.maxX - this.bounds.minX
    const worldHeight = this.bounds.maxY - this.bounds.minY

    if (worldWidth <= halfWidth * 2) {
      this.x = (this.bounds.minX + this.bounds.maxX) / 2
    } else {
      this.x = clamp(
        this.x,
        this.bounds.minX + halfWidth,
        this.bounds.maxX - halfWidth,
      )
    }

    if (worldHeight <= halfHeight * 2) {
      this.y = (this.bounds.minY + this.bounds.maxY) / 2
    } else {
      this.y = clamp(
        this.y,
        this.bounds.minY + halfHeight,
        this.bounds.maxY - halfHeight,
      )
    }
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
