import { WORDS_PER_CATEGORY } from '../game/constants.ts'
import type { Bubble, GameState } from '../game/types.ts'
import type { Bounds } from '../physics/bounds.ts'
import type { PhysicsWorld } from '../physics/world.ts'
import type { Camera } from './camera.ts'
import {
  DEFAULT_TEXT_LAYOUT,
  layoutBubbleText,
  type TextLayout,
  type TextLayoutOptions,
} from './textLayout.ts'

export interface RenderState {
  hoveredId: string | null
  draggedId: string | null
  hintIds: ReadonlySet<string>
  searchIds: ReadonlySet<string>
  overlapIds: ReadonlySet<string>
}

export interface RendererOptions {
  textLayout?: TextLayoutOptions
  backgroundColor?: string
  defaultFill?: string
}

interface CachedLayout {
  wordCount: number
  radius: number
  layout: TextLayout
}

/**
 * Canvas 2D renderer.
 *
 * Bubbles are drawn in world space; the camera transform is applied once per
 * frame. Text layouts are cached per bubble and only recomputed when the
 * bubble's word count or radius changes.
 */
export class Renderer {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly state: GameState
  private readonly camera: Camera
  private readonly world: PhysicsWorld
  private readonly textLayout: TextLayoutOptions
  private readonly backgroundColor: string
  private readonly defaultFill: string
  private readonly layouts = new Map<string, CachedLayout>()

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
    this.backgroundColor = options.backgroundColor ?? '#ffffff'
    this.defaultFill = options.defaultFill ?? '#e2e2e2'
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

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.fillStyle = this.backgroundColor
    ctx.fillRect(0, 0, width, height)

    ctx.save()
    ctx.translate(width / 2, height / 2)
    ctx.scale(camera.zoom, camera.zoom)
    ctx.translate(-camera.x, -camera.y)

    const viewBounds = camera.viewBounds(120)
    const dragged =
      view.draggedId === null ? null : this.findBubble(view.draggedId)

    for (const bubble of this.state.bubbles) {
      if (bubble.id === view.draggedId) continue
      if (!intersects(bubble, viewBounds)) continue
      this.drawBubble(bubble, now, view)
    }

    if (dragged !== null && intersects(dragged, viewBounds)) {
      this.drawBubble(dragged, now, view)
    }

    ctx.restore()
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

    ctx.save()

    if (isDragged) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.25)'
      ctx.shadowBlur = 14 / zoom
      ctx.shadowOffsetY = 5 / zoom
    }

    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fillStyle = this.fillFor(bubble)
    ctx.fill()

    ctx.shadowColor = 'transparent'
    ctx.lineWidth = (isHovered || isDragged ? 3.5 : 2.5) / zoom
    ctx.strokeStyle = '#000000'
    ctx.stroke()

    ctx.restore()

    if (isHovered && !isDragged) {
      this.drawRing(x, y, radius + 2 / zoom, 'rgba(0, 0, 0, 0.25)', 2 / zoom)
    }
    if (view.overlapIds.has(bubble.id)) {
      this.drawRing(x, y, radius + 5 / zoom, '#e11d48', 3 / zoom)
    }
    if (view.hintIds.has(bubble.id)) {
      this.drawRing(x, y, radius + 4 / zoom, '#f59e0b', 3 / zoom)
    }
    if (view.searchIds.has(bubble.id)) {
      this.drawRing(x, y, radius + 7 / zoom, '#2563eb', 3 / zoom)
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

    this.drawText(bubble, x, y, scale)
    this.drawLabel(bubble, x, y, radius)
  }

  private fillFor(bubble: Bubble): string {
    if (bubble.hue === null) return this.defaultFill

    const count = bubble.wordIds.length
    const saturation = 10 + 80 * (count / WORDS_PER_CATEGORY)
    return `hsl(${bubble.hue}, ${saturation}%, 78%)`
  }

  private drawText(bubble: Bubble, x: number, y: number, scale: number): void {
    const layout = this.layoutFor(bubble)
    if (layout.lines.length === 0) return

    const { ctx } = this
    const fontSize = layout.fontSize * scale
    const lineHeight = layout.lineHeight * scale
    const startY = y - (lineHeight * layout.lines.length) / 2 + lineHeight / 2

    ctx.fillStyle = '#000000'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `${fontSize}px ${this.textLayout.fontFamily}`

    for (let index = 0; index < layout.lines.length; index += 1) {
      ctx.fillText(layout.lines[index], x, startY + index * lineHeight)
    }
  }

  private drawLabel(
    bubble: Bubble,
    x: number,
    y: number,
    radius: number,
  ): void {
    const label = bubble.revealed
      ? this.categoryName(bubble.categoryId)
      : bubble.label
    if (label === null || label === '') return

    const { ctx, camera } = this
    const zoom = camera.zoom
    const fontSize = 11 / zoom
    const labelY = y - radius - 6 / zoom

    ctx.font = `700 ${fontSize}px ${this.textLayout.fontFamily}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.lineWidth = 3 / zoom
    ctx.strokeStyle = '#ffffff'
    ctx.strokeText(label, x, labelY)
    ctx.fillStyle = '#000000'
    ctx.fillText(label, x, labelY)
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

  private layoutFor(bubble: Bubble): TextLayout {
    const cached = this.layouts.get(bubble.id)
    if (
      cached !== undefined &&
      cached.wordCount === bubble.wordIds.length &&
      cached.radius === bubble.radius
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
      bubble.radius,
      this.textLayout,
    )
    this.layouts.set(bubble.id, {
      wordCount: bubble.wordIds.length,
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
