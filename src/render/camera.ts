import { MAX_ZOOM, MIN_ZOOM } from '../game/constants.ts'
import type { Bubble, Vec2 } from '../game/types.ts'
import type { Bounds } from '../physics/bounds.ts'
import { clamp } from '../util/geometry.ts'

/** Exponential easing rate for `focusOn`, in inverse seconds. */
const FOCUS_SPEED = 10

/** Distance at which a focus animation snaps to its target, in world units. */
const FOCUS_SNAP_DISTANCE = 0.5

/** Zoom difference at which a focus animation snaps to its target. */
const FOCUS_SNAP_ZOOM = 0.001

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
  private focusTarget: Vec2 | null = null
  private focusZoom: number | null = null
  private focusClamp = true

  constructor(bounds: Bounds) {
    this.bounds = bounds
  }

  setBounds(bounds: Bounds): void {
    this.bounds = bounds
    this.focusTarget = null
    this.focusZoom = null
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
    this.focusTarget = null
    this.focusZoom = null
    this.x -= dx / this.zoom
    this.y -= dy / this.zoom
    this.clamp()
  }

  /** Zoom by `factor`, keeping the world point under the cursor fixed. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    this.focusTarget = null
    this.focusZoom = null
    const before = this.screenToWorld({ x: screenX, y: screenY })
    this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM)
    const after = this.screenToWorld({ x: screenX, y: screenY })

    this.x += before.x - after.x
    this.y += before.y - after.y
    this.clamp()
  }

  /**
   * Set the zoom and centre so `anchorWorld` appears at `screenPoint`.
   *
   * Two-finger pinch gestures need pan and zoom in one step: the world point
   * under the fingers' midpoint should stay under that midpoint while the
   * distance between the fingers scales the zoom.
   */
  pinchTo(anchorWorld: Vec2, screenPoint: Vec2, zoom: number): void {
    this.focusTarget = null
    this.focusZoom = null
    this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
    this.x =
      anchorWorld.x - (screenPoint.x - this.viewportWidth / 2) / this.zoom
    this.y =
      anchorWorld.y - (screenPoint.y - this.viewportHeight / 2) / this.zoom
    this.clamp()
  }

  /** Frame all bubbles with `padding` world units of breathing room. */
  fitToBubbles(
    bubbles: readonly Bubble[],
    padding: number,
    minZoom = MIN_ZOOM,
  ): void {
    this.focusTarget = null
    this.focusZoom = null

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

  /** Smoothly move the camera so `point` is centred. */
  focusOn(point: Vec2): void {
    this.focusTarget = { x: point.x, y: point.y }
    this.focusZoom = null
    this.focusClamp = true
  }

  /**
   * Smoothly move and zoom so `point` is centred at `zoom`.
   *
   * When `clampToBounds` is false the camera may leave the world bounds. The
   * dialog effect uses this to place a bubble at an exact screen position.
   */
  focusOnWithZoom(point: Vec2, zoom: number, clampToBounds = true): void {
    this.focusTarget = { x: point.x, y: point.y }
    this.focusZoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
    this.focusClamp = clampToBounds
  }

  /**
   * Smoothly pan to the centre of the world without changing the zoom.
   *
   * Unlike `fitToBubbles`, this never zooms out, so it is a pure "recentre"
   * action. The world bounds are centred on the initial board, which makes this
   * a stable reference even after bubbles have been merged or shuffled.
   */
  focusOnCenter(): void {
    this.focusOn({
      x: (this.bounds.minX + this.bounds.maxX) / 2,
      y: (this.bounds.minY + this.bounds.maxY) / 2,
    })
  }

  /** Advance the focus animation. Call once per frame with elapsed seconds. */
  update(dt: number): void {
    if (this.focusTarget === null) return

    const target = this.focusClamp
      ? this.clampPoint(this.focusTarget)
      : this.focusTarget
    const easing = 1 - Math.exp(-FOCUS_SPEED * dt)

    this.x += (target.x - this.x) * easing
    this.y += (target.y - this.y) * easing

    if (this.focusZoom !== null) {
      this.zoom += (this.focusZoom - this.zoom) * easing
    }

    const positionClose =
      Math.hypot(target.x - this.x, target.y - this.y) < FOCUS_SNAP_DISTANCE
    const zoomClose =
      this.focusZoom === null ||
      Math.abs(this.focusZoom - this.zoom) < FOCUS_SNAP_ZOOM

    if (positionClose && zoomClose) {
      this.x = target.x
      this.y = target.y
      if (this.focusZoom !== null) this.zoom = this.focusZoom
      this.focusTarget = null
      this.focusZoom = null
    }

    if (this.focusClamp) this.clamp()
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
    const point = this.clampPoint({ x: this.x, y: this.y })
    this.x = point.x
    this.y = point.y
  }

  /** Clamp a world point to the range the camera centre may occupy. */
  private clampPoint(point: Vec2): Vec2 {
    const halfWidth = this.viewportWidth / (2 * this.zoom)
    const halfHeight = this.viewportHeight / (2 * this.zoom)
    const worldWidth = this.bounds.maxX - this.bounds.minX
    const worldHeight = this.bounds.maxY - this.bounds.minY

    let x = point.x
    let y = point.y

    if (worldWidth <= halfWidth * 2) {
      x = (this.bounds.minX + this.bounds.maxX) / 2
    } else {
      x = clamp(x, this.bounds.minX + halfWidth, this.bounds.maxX - halfWidth)
    }

    if (worldHeight <= halfHeight * 2) {
      y = (this.bounds.minY + this.bounds.maxY) / 2
    } else {
      y = clamp(
        y,
        this.bounds.minY + halfHeight,
        this.bounds.maxY - halfHeight,
      )
    }

    return { x, y }
  }
}
