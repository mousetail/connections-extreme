import type { Vec2 } from '../game/types.ts'
import type { PhysicsWorld } from '../physics/world.ts'
import type { Camera } from '../render/camera.ts'
import type { RenderState, DialogRect } from '../render/renderer.ts'

export interface PointerCallbacks {
  /** Called on drop when the dragged bubble is within reach of another. */
  onMergeAttempt(draggedId: string, targetId: string): void
  /** Called when a bubble is double-clicked (label/color dialog in M4). */
  onBubbleDoubleClick(bubbleId: string): void
}

type Mode = 'idle' | 'pending' | 'drag' | 'pan'

/** Pixels the pointer must move before a click becomes a drag. */
const DRAG_THRESHOLD = 4

/**
 * Pointer, wheel, and double-click handling.
 *
 * A pointer-down on a bubble becomes a drag only after a small movement
 * threshold, which keeps double-clicks from nudging bubbles. Pointer-down on
 * empty space pans the camera.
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
    const bubble = this.world.findBubbleAt(this.camera.screenToWorld(screen))

    this.pointerId = event.pointerId
    this.startScreen = screen
    this.lastScreen = screen
    this.canvas.setPointerCapture(event.pointerId)

    if (bubble !== null) {
      this.mode = 'pending'
      this.pendingBubbleId = bubble.id
    } else {
      this.mode = 'pan'
      this.canvas.classList.add('panning')
    }
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const screen = this.screenPoint(event)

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
    } else {
      const bubble = this.world.findBubbleAt(this.camera.screenToWorld(screen))
      this.hoveredId = bubble?.id ?? null
    }

    this.lastScreen = screen
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.pointerId !== event.pointerId) return

    const screen = this.screenPoint(event)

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
          this.world.resolve()
        }
      }
    } else if (this.mode === 'pan') {
      this.canvas.classList.remove('panning')
    }

    this.resetPointer(event.pointerId)
  }

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (this.pointerId !== event.pointerId) return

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

  private resetPointer(pointerId: number): void {
    this.mode = 'idle'
    this.pendingBubbleId = null
    this.pointerId = null

    if (this.canvas.hasPointerCapture(pointerId)) {
      this.canvas.releasePointerCapture(pointerId)
    }
  }

  private screenPoint(event: MouseEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect()
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    }
  }
}
