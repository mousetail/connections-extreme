import type { Bubble, GameState } from '../game/types.ts'
import { completedCategoryIds } from '../game/progress.ts'
import type { Bounds } from '../physics/bounds.ts'
import type { PhysicsWorld } from '../physics/world.ts'
import { backgroundTransform } from './background.ts'
import type { Camera } from './camera.ts'
import { bubbleBorderColor } from './colors.ts'
import {
  DEFAULT_CIRCULAR_TEXT,
  layoutCircularText,
  type CircularTextLayout,
  type CircularTextOptions,
} from './circularText.ts'
import {
  STATE_RING_OFFSET,
  STATE_RING_WIDTH,
  stateRingColor,
} from './stateRing.ts'
import {
  DEFAULT_TEXT_LAYOUT,
  layoutBubbleText,
  type TextLayout,
  type TextLayoutOptions,
} from './textLayout.ts'

export interface DialogRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface RenderState {
  hoveredId: string | null
  draggedId: string | null
  /** Bubble whose editor is open; drawn with the search ring. */
  editingId: string | null
  /** Screen rectangle of the canvas-drawn half of the open dialog. */
  dialogRect: DialogRect | null
  hintIds: ReadonlySet<string>
  searchIds: ReadonlySet<string>
  overlapIds: ReadonlySet<string>
}

export interface RendererOptions {
  textLayout?: TextLayoutOptions
  circularText?: CircularTextOptions
}

/**
 * Width of each black ring in a completed category's double border, as a
 * fraction of the coloured rim width it replaces.
 */
const COMPLETE_BORDER_FACTOR = 0.1

interface CachedLayout {
  wordCount: number
  radius: number
  layout: TextLayout
}

interface CachedLabelLayout {
  text: string
  radius: number
  layout: CircularTextLayout
}

/**
 * Canvas 2D renderer.
 *
 * Bubbles are drawn in world space; the camera transform is applied once per
 * frame. The words sit inside the circle using the rectangular flow layout,
 * while the title and count are written along the rim. Layouts are cached per
 * bubble and only recomputed when their inputs change.
 */
export class Renderer {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly state: GameState
  private readonly camera: Camera
  private readonly world: PhysicsWorld
  private readonly textLayout: TextLayoutOptions
  private readonly circularText: CircularTextOptions
  private readonly layouts = new Map<string, CachedLayout>()
  private readonly labelLayouts = new Map<string, CachedLabelLayout>()

  /** Categories whose every word sits in one bubble, refreshed each frame. */
  private completedCategories: ReadonlySet<string> = new Set()

  private dpr = 1

  constructor(
    canvas: HTMLCanvasElement,
    state: GameState,
    camera: Camera,
    world: PhysicsWorld,
    options: RendererOptions = {},
  ) {
    const ctx = canvas.getContext('2d')
    if (ctx === null) {
      throw new Error('Could not create a 2D canvas context.')
    }

    this.canvas = canvas
    this.ctx = ctx
    this.state = state
    this.camera = camera
    this.world = world
    this.textLayout = options.textLayout ?? DEFAULT_TEXT_LAYOUT
    this.circularText = options.circularText ?? DEFAULT_CIRCULAR_TEXT
  }

  /** Match the backing store to the CSS size and device pixel ratio. */
  resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    const width = Math.max(1, rect.width)
    const height = Math.max(1, rect.height)

    this.dpr = window.devicePixelRatio || 1
    this.canvas.width = Math.round(width * this.dpr)
    this.canvas.height = Math.round(height * this.dpr)
    this.camera.setViewport(width, height)
  }

  render(now: number, view: RenderState): void {
    const { ctx, camera } = this
    const width = camera.viewportWidth
    const height = camera.viewportHeight

    this.updateBackground()
    this.completedCategories = completedCategoryIds(this.state)

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    // Keep the canvas transparent so the repeating page background shows
    // through. Bubbles paint their own white fill.
    ctx.clearRect(0, 0, width, height)

    const viewBounds = camera.viewBounds(120)
    const dragged =
      view.draggedId === null ? null : this.findBubble(view.draggedId)
    const editing =
      view.editingId === null ? null : this.findBubble(view.editingId)
    const dialogRect = view.dialogRect

    ctx.save()
    ctx.translate(width / 2, height / 2)
    ctx.scale(camera.zoom, camera.zoom)
    ctx.translate(-camera.x, -camera.y)

    for (const bubble of this.state.bubbles) {
      if (bubble.id === view.draggedId) continue
      if (dialogRect !== null && bubble.id === view.editingId) continue
      if (!intersects(bubble, viewBounds)) continue
      this.drawBubble(bubble, now, view)
    }

    if (dragged !== null && intersects(dragged, viewBounds)) {
      this.drawBubble(dragged, now, view)
    }

    ctx.restore()

    // Dialog effect: dim the board, draw the canvas half of the modal, then
    // redraw the selected bubble on top so it appears to sit on the modal.
    if (dialogRect !== null && editing !== null) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)'
      ctx.fillRect(0, 0, width, height)

      this.drawDialogPanel(dialogRect)

      ctx.save()
      ctx.translate(width / 2, height / 2)
      ctx.scale(camera.zoom, camera.zoom)
      ctx.translate(-camera.x, -camera.y)
      this.drawBubble(editing, now, view)
      ctx.restore()
    }
  }

  /**
   * Draw the canvas half of the modal: a white panel with a black border on
   * the left, top, and bottom. The right side is open so it joins the DOM
   * dialog seamlessly.
   */
  private drawDialogPanel(rect: DialogRect): void {
    const { ctx } = this
    const border = 2
    const width = rect.right - rect.left
    const height = rect.bottom - rect.top

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(rect.left, rect.top, width, height)

    ctx.fillStyle = '#000000'
    ctx.fillRect(rect.left, rect.top, border, height)
    ctx.fillRect(rect.left, rect.top, width, border)
    ctx.fillRect(rect.left, rect.bottom - border, width, border)
  }

  /** Keep the CSS background tile anchored to world space. */
  private updateBackground(): void {
    const transform = backgroundTransform(this.camera)
    this.canvas.style.backgroundSize = `${transform.size}px ${transform.size}px`
    this.canvas.style.backgroundPosition = `${transform.offsetX}px ${transform.offsetY}px`
  }

  private drawBubble(bubble: Bubble, now: number, view: RenderState): void {
    const { ctx, camera } = this
    const zoom = camera.zoom
    const effect = this.world.getEffect(bubble.id)
    const vibration = effect?.vibration ?? 0
    const pulse = effect?.pulse ?? 0
    const vibrationProgress =
      vibration / this.world.config.rejectVibrationDuration
    const pulseProgress = pulse / this.world.config.mergePulseDuration

    let offsetX = 0
    let offsetY = 0
    if (vibration > 0) {
      const phase = hashString(bubble.id) * 0.001
      const amplitude = 3 * vibrationProgress
      offsetX = Math.sin(now * 0.05 + phase) * amplitude
      offsetY = Math.cos(now * 0.06 + phase) * amplitude
    }

    const scale = 1 + 0.08 * Math.sin(Math.PI * (1 - pulseProgress))
    const x = bubble.position.x + offsetX
    const y = bubble.position.y + offsetY
    const radius = bubble.radius * scale
    const isHovered = view.hoveredId === bubble.id
    const isDragged = view.draggedId === bubble.id

    const isGroup = bubble.wordIds.length >= 2
    const isComplete =
      isGroup && this.completedCategories.has(bubble.categoryId)
    const ringWidth = isGroup
      ? bubble.radius * this.circularText.ringWidthFactor
      : 0
    const innerRadius = bubble.radius - ringWidth
    const scaledRingWidth = ringWidth * scale
    const scaledInnerRadius = innerRadius * scale

    const wordLayout = this.layoutFor(bubble, innerRadius)
    const labelText = this.labelText(bubble)
    const labelLayout =
      labelText === null ? null : this.labelLayoutFor(bubble, labelText)

    ctx.save()

    if (isDragged) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.25)'
      ctx.shadowBlur = 14 / zoom
      ctx.shadowOffsetY = 5 / zoom
    }

    if (isGroup) {
      if (isComplete) {
        // A completed category drops the coloured rim: the whole bubble is
        // white, with a double black border where the rim used to be.
        ctx.beginPath()
        ctx.arc(x, y, radius, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
      } else {
        // Thick rim around the bubble.
        ctx.beginPath()
        ctx.arc(x, y, radius - scaledRingWidth / 2, 0, Math.PI * 2)
        ctx.lineWidth = scaledRingWidth
        ctx.strokeStyle = bubbleBorderColor(bubble)
        ctx.stroke()
      }
    } else {
      // Normal thin ring for a single word.
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.lineWidth = (isHovered || isDragged ? 3.5 : 2.5) / zoom
      ctx.strokeStyle = bubbleBorderColor(bubble)
      ctx.stroke()
    }

    ctx.restore()

    if (isGroup && !isComplete) {
      // White interior inside the rim.
      ctx.beginPath()
      ctx.arc(x, y, scaledInnerRadius, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
    }

    if (isComplete) {
      // Double black border at the inner and outer edges of where the coloured
      // rim used to be.
      const blackWidth = scaledRingWidth * COMPLETE_BORDER_FACTOR
      this.drawRing(x, y, radius - blackWidth / 2, '#000000', blackWidth)
      this.drawRing(
        x,
        y,
        scaledInnerRadius + blackWidth / 2,
        '#000000',
        blackWidth,
      )
    }

    if (isHovered && !isDragged) {
      this.drawRing(x, y, radius + 2 / zoom, 'rgba(0, 0, 0, 0.25)', 2 / zoom)
    }

    const stateRing = stateRingColor({
      overlap: view.overlapIds.has(bubble.id),
      search:
        view.searchIds.has(bubble.id) || view.editingId === bubble.id,
      hint: view.hintIds.has(bubble.id),
    })
    if (stateRing !== null) {
      this.drawRing(
        x,
        y,
        radius + STATE_RING_OFFSET / zoom,
        stateRing,
        STATE_RING_WIDTH / zoom,
      )
    }

    if (vibration > 0) {
      this.drawRing(
        x,
        y,
        radius + 2 / zoom,
        `rgba(220, 38, 38, ${vibrationProgress.toFixed(3)})`,
        3 / zoom,
      )
    }

    this.drawText(wordLayout, x, y, scale)
    if (labelLayout !== null) {
      this.drawLabelPill(labelLayout, x, y, scale)
      this.drawCircularText(labelLayout, x, y, scale, '#000000')
    }
  }

  /** White pill-shaped cut-out behind the rim text. */
  private drawLabelPill(
    layout: CircularTextLayout,
    x: number,
    y: number,
    scale: number,
  ): void {
    if (layout.glyphs.length === 0) return

    const { ctx } = this
    ctx.save()
    ctx.beginPath()
    ctx.arc(x, y, layout.radius * scale, layout.startAngle, layout.endAngle)
    ctx.lineWidth = layout.fontSize * 1.5 * scale
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
    ctx.restore()
  }

  private drawText(
    layout: TextLayout,
    x: number,
    y: number,
    scale: number,
  ): void {
    if (layout.lines.length === 0) return

    const { ctx } = this
    ctx.fillStyle = '#000000'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    for (const line of layout.lines) {
      ctx.font = `${line.fontSize * scale}px ${this.textLayout.fontFamily}`
      ctx.fillText(line.text, x + line.x * scale, y + line.offset * scale)
    }
  }

  private drawCircularText(
    layout: CircularTextLayout,
    x: number,
    y: number,
    scale: number,
    color: string,
  ): void {
    if (layout.glyphs.length === 0) return

    const { ctx } = this
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `${layout.fontSize * scale}px ${this.circularText.fontFamily}`

    for (const glyph of layout.glyphs) {
      ctx.save()
      ctx.translate(x + glyph.x * scale, y + glyph.y * scale)
      ctx.rotate(glyph.angle)
      ctx.fillText(glyph.char, 0, 0)
      ctx.restore()
    }
  }

  private drawRing(
    x: number,
    y: number,
    radius: number,
    color: string,
    width: number,
  ): void {
    const { ctx } = this
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke()
  }

  private labelText(bubble: Bubble): string | null {
    if (bubble.wordIds.length < 2) return null

    const name = bubble.revealed
      ? this.categoryName(bubble.categoryId)
      : bubble.label
    const count = bubble.wordIds.length
    return name !== null && name !== '' ? `${name} (${count})` : `(${count})`
  }

  private layoutFor(bubble: Bubble, innerRadius: number): TextLayout {
    const cached = this.layouts.get(bubble.id)
    if (
      cached !== undefined &&
      cached.wordCount === bubble.wordIds.length &&
      cached.radius === innerRadius
    ) {
      return cached.layout
    }

    const words: string[] = []
    for (const wordId of bubble.wordIds) {
      const word = this.state.words.get(wordId)
      if (word !== undefined) words.push(word.text)
    }

    const layout = layoutBubbleText(
      this.ctx,
      words,
      innerRadius,
      this.textLayout,
    )
    this.layouts.set(bubble.id, {
      wordCount: bubble.wordIds.length,
      radius: innerRadius,
      layout,
    })
    return layout
  }

  private labelLayoutFor(bubble: Bubble, text: string): CircularTextLayout {
    const cached = this.labelLayouts.get(bubble.id)
    if (
      cached !== undefined &&
      cached.text === text &&
      cached.radius === bubble.radius
    ) {
      return cached.layout
    }

    const layout = layoutCircularText(this.ctx, [text], bubble.radius, {
      ...this.circularText,
      maxBands: 1,
      // Labels may be long; let them shrink below the normal floor rather
      // than being replaced by the overflow text.
      minFontSize: 1,
    })
    this.labelLayouts.set(bubble.id, {
      text,
      radius: bubble.radius,
      layout,
    })
    return layout
  }

  private categoryName(categoryId: string): string {
    const category = this.state.enabledCategories.find(
      (candidate) => candidate.id === categoryId,
    )
    return category?.name ?? categoryId
  }

  private findBubble(id: string): Bubble | null {
    return this.state.bubbles.find((bubble) => bubble.id === id) ?? null
  }
}

function intersects(bubble: Bubble, bounds: Bounds): boolean {
  return (
    bubble.position.x + bubble.radius >= bounds.minX &&
    bubble.position.x - bubble.radius <= bounds.maxX &&
    bubble.position.y + bubble.radius >= bounds.minY &&
    bubble.position.y - bubble.radius <= bounds.maxY
  )
}

function hashString(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0
  }
  return Math.abs(hash)
}
