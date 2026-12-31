import type { Vec2 } from '../game/types.ts'
import type { PhysicsWorld } from '../physics/world.ts'
import type { Camera } from '../render/camera.ts'
import type { RenderState, DialogRect } from '../render/renderer.ts'
import { distance, midpoint } from '../util/geometry.ts'
import { edgeScrollVelocity } from './edgeScroll.ts'
import { pinchUpdate } from './pinch.ts'

export interface PointerCallbacks {
  /** Called on drop when the dragged bubble is within reach of another. */
  onMergeAttempt(draggedId: string, targetId: string): void
  /** Called when a drag ends without a merge target (analytics). */
  onDragWithoutMerge(draggedId: string): void
  /** Called when a bubble is double-clicked (label/color dialog in M4). */
  onBubbleDoubleClick(bubbleId: string): void
}

type Mode = 'idle' | 'pending' | 'drag' | 'pan' | 'pinch'

/** Pixels the pointer must move before a click becomes a drag. */
const DRAG_THRESHOLD = 4

/** Minimum finger separation, in pixels, used to avoid divide-by-zero. */
const MIN_PINCH_DISTANCE = 1

/**
 * Pointer, wheel, and double-click handling.
 *
 * A pointer-down on a bubble becomes a drag only after a small movement
 * threshold, which keeps double-clicks from nudging bubbles. Pointer-down on
 * empty space pans the camera. A second simultaneous pointer switches to a
 * pinch gesture that pans and zooms together, which is how touch devices move
 * the camera.
 */
export class PointerController {
  private readonly canvas: HTMLCanvasElement
  private readonly camera: Camera
  private readonly world: PhysicsWorld
  private readonly callbacks: PointerCallbacks

  private mode: Mode = 'idle'
  private pointerId: number | null = null
  private pendingBubbleId: string | null = null
  private startScreen: Vec2 = { x: 0, y: 0 }
  private lastScreen: Vec2 = { x: 0, y: 0 }
  private hoveredId: string | null = null
  private editingId: string | null = null
  private dialogRect: DialogRect | null = null

  /** Every pointer currently down on the canvas, keyed by pointer id. */
  private readonly pointers = new Map<number, Vec2>()
  /** The two pointers driving the current pinch, in insertion order. */
  private pinchIds: [number, number] | null = null
  private pinchStartDistance = MIN_PINCH_DISTANCE
  private pinchStartZoom = 1
  private pinchAnchorWorld: Vec2 = { x: 0, y: 0 }

  private readonly hintIds = new Set<string>()
  private readonly searchIds = new Set<string>()

  constructor(
    canvas: HTMLCanvasElement,
    camera: Camera,
    world: PhysicsWorld,
    callbacks: PointerCallbacks,
  ) {
    this.canvas = canvas
    this.camera = camera
    this.world = world
    this.callbacks = callbacks

    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerCancel)
    canvas.addEventListener('pointerleave', this.onPointerLeave)
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
    canvas.addEventListener('dblclick', this.onDoubleClick)
  }

  destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel)
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave)
    this.canvas.removeEventListener('wheel', this.onWheel)
    this.canvas.removeEventListener('dblclick', this.onDoubleClick)
  }

  getRenderState(): RenderState {
    return {
      hoveredId: this.hoveredId,
      draggedId: this.world.draggedId,
      editingId: this.editingId,
      dialogRect: this.dialogRect,
      hintIds: this.hintIds,
      searchIds: this.searchIds,
      overlapIds: this.world.getOverlapIds(),
    }
  }

  /**
   * Advance time-based gestures. Call once per frame with elapsed seconds.
   *
   * While a bubble is dragged near the edge of the viewport the camera pans in
   * that direction, so bubbles that are currently off screen can be reached
   * without letting go. The drag target is recomputed afterwards so the bubble
   * stays under the pointer.
   */
  update(dt: number): void {
    if (this.mode !== 'drag' || dt <= 0) return

    const scroll = edgeScrollVelocity(
      this.lastScreen,
      this.camera.viewportWidth,
      this.camera.viewportHeight,
    )

    if (scroll.x === 0 && scroll.y === 0) return

    // `panByScreenDelta` moves the camera opposite to the delta, so negate the
    // scroll velocity to move the camera toward the edge the pointer is on.
    this.camera.panByScreenDelta(-scroll.x * dt, -scroll.y * dt)
    this.world.setDragTarget(this.camera.screenToWorld(this.lastScreen))
    this.world.syncDrag()
  }

  /** Highlight the bubble whose editor is open with the search ring. */
  setEditingId(id: string | null): void {
    this.editingId = id
  }

  /** Screen rectangle for the canvas-drawn half of the open dialog. */
  setDialogRect(rect: DialogRect | null): void {
    this.dialogRect = rect
  }

  setHintIds(ids: Iterable<string>): void {
    this.hintIds.clear()
    for (const id of ids) this.hintIds.add(id)
  }

  setSearchIds(ids: Iterable<string>): void {
    this.searchIds.clear()
    for (const id of ids) this.searchIds.add(id)
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return

    const screen = this.screenPoint(event)
    this.pointers.set(event.pointerId, screen)
    this.canvas.setPointerCapture(event.pointerId)

    if (this.pointers.size === 1) {
      this.beginSinglePointer(event.pointerId, screen)
      return
    }

    if (this.pointers.size === 2) {
      this.cancelSinglePointerGesture()
      this.beginPinch()
    }
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const screen = this.screenPoint(event)

    if (this.pointers.has(event.pointerId)) {
      this.pointers.set(event.pointerId, screen)
    }

    if (this.mode === 'pinch') {
      this.updatePinch()
      return
    }

    if (this.mode === 'idle') {
      const bubble = this.world.findBubbleAt(this.camera.screenToWorld(screen))
      this.hoveredId = bubble?.id ?? null
      return
    }

    if (this.pointerId !== event.pointerId) return

    if (this.mode === 'pending') {
      const dx = screen.x - this.startScreen.x
      const dy = screen.y - this.startScreen.y

      if (dx * dx + dy * dy >= DRAG_THRESHOLD * DRAG_THRESHOLD) {
        if (this.pendingBubbleId !== null) {
          this.world.startDrag(
            this.pendingBubbleId,
            this.camera.screenToWorld(screen),
          )
        }
        this.mode = 'drag'
        this.canvas.classList.add('dragging')
      }
    }

    if (this.mode === 'drag') {
      this.world.setDragTarget(this.camera.screenToWorld(screen))
    } else if (this.mode === 'pan') {
      this.camera.panByScreenDelta(
        screen.x - this.lastScreen.x,
        screen.y - this.lastScreen.y,
      )
    }

    this.lastScreen = screen
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return

    const screen = this.screenPoint(event)
    this.pointers.set(event.pointerId, screen)

    if (this.mode === 'pinch') {
      this.endPinchPointer(event.pointerId)
      return
    }

    if (this.pointerId !== event.pointerId) {
      this.removePointer(event.pointerId)
      return
    }

    if (this.mode === 'drag') {
      this.world.setDragTarget(this.camera.screenToWorld(screen))
      const draggedId = this.world.endDrag()
      this.canvas.classList.remove('dragging')

      if (draggedId !== null) {
        const targetId = this.world.findMergeTarget(draggedId)
        if (targetId !== null) {
          this.callbacks.onMergeAttempt(draggedId, targetId)
        } else {
          // No merge: just let the board redistribute around the drop.
          this.callbacks.onDragWithoutMerge(draggedId)
          this.world.resolve()
        }
      }
    } else if (this.mode === 'pan') {
      this.canvas.classList.remove('panning')
    }

    this.resetPointer(event.pointerId)
  }

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return

    if (this.mode === 'pinch') {
      this.endPinchPointer(event.pointerId)
      return
    }

    if (this.pointerId !== event.pointerId) {
      this.removePointer(event.pointerId)
      return
    }

    if (this.mode === 'drag') {
      const draggedId = this.world.endDrag()
      this.canvas.classList.remove('dragging')
      if (draggedId !== null) this.world.resolve()
    } else if (this.mode === 'pan') {
      this.canvas.classList.remove('panning')
    }

    this.resetPointer(event.pointerId)
  }

  private readonly onPointerLeave = (): void => {
    if (this.mode === 'idle') this.hoveredId = null
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault()

    const screen = this.screenPoint(event)
    const unit =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1
    const delta = Math.max(-200, Math.min(200, event.deltaY * unit))
    const factor = Math.exp(-delta * 0.0015)
    this.camera.zoomAt(screen.x, screen.y, factor)
  }

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (this.mode === 'pinch') return

    const screen = this.screenPoint(event)
    const bubble = this.world.findBubbleAt(this.camera.screenToWorld(screen))
    if (bubble === null) return

    if (this.mode === 'drag') {
      const draggedId = this.world.endDrag()
      this.canvas.classList.remove('dragging')
      if (draggedId !== null) this.world.resolve()
    }

    this.mode = 'idle'
    this.pendingBubbleId = null
    this.callbacks.onBubbleDoubleClick(bubble.id)
  }

  private beginSinglePointer(pointerId: number, screen: Vec2): void {
    const bubble = this.world.findBubbleAt(this.camera.screenToWorld(screen))
    this.pointerId = pointerId
    this.startScreen = screen
    this.lastScreen = screen

    if (bubble !== null) {
      this.mode = 'pending'
      this.pendingBubbleId = bubble.id
    } else {
      this.mode = 'pan'
      this.canvas.classList.add('panning')
    }
  }

  /**
   * Abandon a one-finger drag or pan when a second finger arrives.
   *
   * A drag is ended at its current position and the board is re-solved, so the
   * bubble is not left floating while the camera moves.
   */
  private cancelSinglePointerGesture(): void {
    if (this.mode === 'drag') {
      const draggedId = this.world.endDrag()
      this.canvas.classList.remove('dragging')
      if (draggedId !== null) this.world.resolve()
    } else if (this.mode === 'pan') {
      this.canvas.classList.remove('panning')
    }

    this.pendingBubbleId = null
    this.pointerId = null
  }

  private beginPinch(): void {
    const entries = [...this.pointers.entries()]
    const first = entries[0]
    const second = entries[1]
    if (first === undefined || second === undefined) return

    const [firstId, firstPoint] = first
    const [secondId, secondPoint] = second

    this.pinchIds = [firstId, secondId]
    this.pinchStartDistance = Math.max(
      MIN_PINCH_DISTANCE,
      distance(firstPoint, secondPoint),
    )
    this.pinchStartZoom = this.camera.zoom
    this.pinchAnchorWorld = this.camera.screenToWorld(
      midpoint(firstPoint, secondPoint),
    )
    this.mode = 'pinch'
    this.pointerId = null
    this.pendingBubbleId = null
  }

  private updatePinch(): void {
    if (this.pinchIds === null) return

    const first = this.pointers.get(this.pinchIds[0])
    const second = this.pointers.get(this.pinchIds[1])
    if (first === undefined || second === undefined) return

    const update = pinchUpdate(
      {
        distance: this.pinchStartDistance,
        zoom: this.pinchStartZoom,
      },
      first,
      second,
    )

    this.camera.pinchTo(this.pinchAnchorWorld, update.screenPoint, update.zoom)
  }

  /**
   * Handle one finger leaving a pinch.
   *
   * With two or more fingers still down the pinch re-baselines so it does not
   * jump. With one finger left the gesture becomes a pan, which lets the user
   * keep moving the camera after lifting a finger.
   */
  private endPinchPointer(pointerId: number): void {
    this.removePointer(pointerId)

    if (this.pinchIds === null || !this.pinchIds.includes(pointerId)) return

    this.pinchIds = null

    if (this.pointers.size >= 2) {
      this.beginPinch()
      return
    }

    if (this.pointers.size === 1) {
      const remaining = [...this.pointers.entries()][0]
      if (remaining === undefined) return
      const [remainingId, remainingPoint] = remaining
      this.mode = 'pan'
      this.pointerId = remainingId
      this.startScreen = remainingPoint
      this.lastScreen = remainingPoint
      this.canvas.classList.add('panning')
      return
    }

    this.mode = 'idle'
    this.pointerId = null
  }

  private removePointer(pointerId: number): void {
    this.pointers.delete(pointerId)
    if (this.canvas.hasPointerCapture(pointerId)) {
      this.canvas.releasePointerCapture(pointerId)
    }
  }

  private resetPointer(pointerId: number): void {
    this.mode = 'idle'
    this.pendingBubbleId = null
    this.pointerId = null
    this.pinchIds = null
    this.removePointer(pointerId)
  }

  private screenPoint(event: MouseEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect()
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    }
  }
}
