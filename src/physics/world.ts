import { BASE_BUBBLE_RADIUS } from '../game/constants.ts'
import { findBubbleById } from '../game/lookup.ts'
import { completedCategoryIds } from '../game/progress.ts'
import type { Bubble, GameState, Vec2 } from '../game/types.ts'
import { distance } from '../util/geometry.ts'
import { computeBounds, type Bounds } from './bounds.ts'
import { createPhysicsConfig, type PhysicsConfig } from './config.ts'
import { clampToBounds, solvePositions, type SolverOptions } from './solver.ts'

export interface DragState {
  bubbleId: string
  target: Vec2
}

export interface BubbleEffect {
  /** Remaining vibration time in seconds (rejected merge). */
  vibration: number
  /** Remaining pulse time in seconds (successful merge). */
  pulse: number
}

/** Normalized progress of a bubble's merge/reject animation, in `[0, 1]`. */
export interface BubbleEffectProgress {
  /** Vibration progress; `0` when the bubble is not vibrating. */
  vibration: number
  /** Pulse progress; `0` when the bubble is not pulsing. */
  pulse: number
}

/**
 * Mutable physics layer around a `GameState`.
 *
 * The solver (`solver.ts`) runs only when something changes (startup, drop,
 * merge, rejection), so a resting board is completely inert and never jitters.
 * Bubbles then ease smoothly toward their solved targets.
 *
 * Bubbles keep a preferred surface gap of 2–3 default radii. The gap is based
 * on the default radius, so it does not grow when a bubble merges and the board
 * keeps a consistent density.
 *
 * While a bubble is being dragged the rest of the board is frozen. The dragged
 * bubble follows the pointer directly, so the bubble you are aiming at cannot
 * drift away. The solver redistributes only after the drop.
 *
 * The world writes `bubble.position` on the shared `GameState` bubbles in
 * place; the renderer and persistence read those same objects, so there is no
 * separate position store to keep in sync.
 */
export class PhysicsWorld {
  readonly state: GameState
  readonly config: PhysicsConfig
  readonly bounds: Bounds

  private readonly effects = new Map<string, BubbleEffect>()
  private readonly overlapIds = new Set<string>()
  private readonly targets = new Map<string, Vec2>()
  private drag: DragState | null = null
  private animating = false

  constructor(
    state: GameState,
    config: PhysicsConfig = createPhysicsConfig(),
  ) {
    this.state = state
    this.config = config
    this.bounds = computeBounds(state.bubbles, config.worldPadding)

    // Solve immediately so the initial board is already at rest. A restored
    // board can contain randomly placed new bubbles, so repeat until the
    // positions stop changing instead of animating the correction.
    this.settle()
  }

  /**
   * Solve immediately, repeating until the board stops moving.
   *
   * A single solve can leave a few overlaps when the starting positions are
   * far from equilibrium (for example new bubbles mixed into a restored
   * board). Repeating converges without animating, so the first frame is
   * already at rest.
   */
  private settle(): void {
    const maxRounds = 16
    const epsilon = 0.01

    for (let round = 0; round < maxRounds; round += 1) {
      const before = this.state.bubbles.map((bubble) => ({
        x: bubble.position.x,
        y: bubble.position.y,
      }))

      this.solve(true)

      const moved = this.state.bubbles.some((bubble, index) => {
        const previous = before[index]
        if (previous === undefined) return false
        const dx = bubble.position.x - previous.x
        const dy = bubble.position.y - previous.y
        return dx * dx + dy * dy > epsilon * epsilon
      })

      if (!moved) break
    }
  }

  get draggedId(): string | null {
    return this.drag?.bubbleId ?? null
  }

  /**
   * Bubbles that would merge if the drag were released now.
   *
   * The dragged bubble is included only when at least one other bubble is in
   * its merge zone, so its own red ring appears exactly when a merge is
   * possible (useful when the target is smaller than the dragged bubble).
   */
  getOverlapIds(): ReadonlySet<string> {
    return new Set(this.overlapIds)
  }

  startDrag(bubbleId: string, target: Vec2): void {
    this.drag = { bubbleId, target: { x: target.x, y: target.y } }

    const bubble = findBubbleById(this.state.bubbles, bubbleId)
    if (bubble !== undefined) {
      this.snapToTarget(bubble, target)
    }

    this.updateOverlaps()
  }

  setDragTarget(target: Vec2): void {
    if (this.drag === null) return
    this.drag.target.x = target.x
    this.drag.target.y = target.y
  }

  /**
   * Move the dragged bubble to the current drag target immediately.
   *
   * Edge scrolling pans the camera between physics steps, so the bubble has to
   * be re-anchored to the pointer straight away or it would drift away from it
   * for a frame.
   */
  syncDrag(): void {
    if (this.drag === null) return

    const bubble = findBubbleById(this.state.bubbles, this.drag.bubbleId)
    if (bubble === undefined) return

    this.snapToTarget(bubble, this.drag.target)
    this.updateOverlaps()
  }

  /**
   * End the current drag and snap the bubble to the final pointer position.
   *
   * Returns the dragged bubble id. The caller decides whether to solve
   * immediately (after a merge attempt) or to call `resolve()`.
   */
  endDrag(): string | null {
    const bubbleId = this.drag?.bubbleId ?? null

    if (this.drag !== null && bubbleId !== null) {
      const bubble = findBubbleById(this.state.bubbles, bubbleId)
      if (bubble !== undefined) {
        this.snapToTarget(bubble, this.drag.target)
      }
    }

    this.drag = null
    this.overlapIds.clear()
    return bubbleId
  }

  /** Recompute targets from the current positions and animate to them. */
  resolve(): void {
    if (this.drag !== null) return
    this.solve(false)
  }

  /**
   * Vibration and pulse progress in `[0, 1]` for every bubble with an active
   * effect, keyed by bubble id. The renderer reads this from `RenderState` so it
   * does not need the physics config.
   */
  getEffectProgress(): ReadonlyMap<string, BubbleEffectProgress> {
    const progress = new Map<string, BubbleEffectProgress>()
    for (const [id, effect] of this.effects) {
      progress.set(id, {
        vibration: fraction(effect.vibration, this.config.rejectVibrationDuration),
        pulse: fraction(effect.pulse, this.config.mergePulseDuration),
      })
    }
    return progress
  }

  /** Start the pulse animation for a successful merge and redistribute. */
  onMerge(bubbleId: string): void {
    this.addEffect(bubbleId, { pulse: this.config.mergePulseDuration })
    this.solve(false)
  }

  /**
   * Vibrate both bubbles and run the same solver used for drops, so the
   * dragged bubble is pushed clear of the target and its neighbours.
   */
  onReject(aId: string, bId: string): void {
    this.addEffect(aId, { vibration: this.config.rejectVibrationDuration })
    this.addEffect(bId, { vibration: this.config.rejectVibrationDuration })
    this.solve(false)
  }

  /** Topmost bubble containing `point`, or `null`. */
  findBubbleAt(point: Vec2): Bubble | null {
    for (let index = this.state.bubbles.length - 1; index >= 0; index -= 1) {
      const bubble = this.state.bubbles[index]
      if (bubble === undefined) continue
      const dx = point.x - bubble.position.x
      const dy = point.y - bubble.position.y
      if (dx * dx + dy * dy <= bubble.radius * bubble.radius) {
        return bubble
      }
    }
    return null
  }

  /**
   * Closest bubble whose centre is inside the dragged bubble's merge zone.
   *
   * The merge zone is the inner part of the target bubble (see
   * `mergeCenterFactor`). A drop only attempts a merge when this returns a
   * bubble, so brushing past another bubble or overlapping its edge never
   * counts as a mistake.
   */
  findMergeTarget(draggedId: string): string | null {
    const dragged = findBubbleById(this.state.bubbles, draggedId)
    if (dragged === undefined) return null

    let bestId: string | null = null
    let bestDistance = Infinity

    this.forEachMergeCandidate(dragged, (other, separation) => {
      if (separation < bestDistance) {
        bestDistance = separation
        bestId = other.id
      }
    })

    return bestId
  }

  /** Advance animations and effects by one fixed timestep. */
  step(dt: number): void {
    if (this.drag !== null) {
      this.stepDrag(dt)
      return
    }

    this.animate(dt)
    this.updateEffects(dt)
  }

  private stepDrag(dt: number): void {
    const dragged =
      this.drag === null
        ? undefined
        : findBubbleById(this.state.bubbles, this.drag.bubbleId)

    if (this.drag !== null && dragged !== undefined) {
      this.snapToTarget(dragged, this.drag.target)
    }

    this.updateOverlaps()
    this.updateEffects(dt)
  }

  /**
   * Run the solver from the current positions.
   *
   * `immediate` writes the solved positions straight back (used once at
   * startup so the board begins inert). Otherwise the solved positions become
   * animation targets.
   */
  private solve(immediate: boolean): void {
    const radii = this.state.bubbles.map((bubble) => bubble.radius)
    let positions = this.state.bubbles.map((bubble) => ({
      x: bubble.position.x,
      y: bubble.position.y,
    }))

    // Each pass rebuilds the neighbour graph from the previous result. A single
    // pass can leave a bubble overlapping neighbours it was pushed into (for
    // example after a rejected merge), so run a few passes by default.
    for (let pass = 0; pass < this.config.solverPasses; pass += 1) {
      positions = solvePositions(
        positions.map((position, index) => ({
          position,
          radius: radii[index] ?? 0,
        })),
        this.bounds,
        this.solverOptions(),
      )
    }

    this.targets.clear()

    this.state.bubbles.forEach((bubble, index) => {
      const target = positions[index]
      if (target === undefined) return

      if (immediate) {
        bubble.position.x = target.x
        bubble.position.y = target.y
      } else {
        this.targets.set(bubble.id, target)
      }
    })

    this.animating = !immediate
  }

  private solverOptions(): SolverOptions {
    return {
      iterations: this.config.solverIterations,
      relaxation: this.config.solverRelaxation,
      targetGap: this.config.targetGapFactor * BASE_BUBBLE_RADIUS,
    }
  }

  private animate(dt: number): void {
    if (!this.animating) return

    const easing = 1 - Math.exp(-this.config.animationSpeed * dt)
    const snapDistance = this.config.animationSnapDistance
    let moving = false

    for (const bubble of this.state.bubbles) {
      const target = this.targets.get(bubble.id)
      if (target === undefined) continue

      const dx = target.x - bubble.position.x
      const dy = target.y - bubble.position.y
      const distance = Math.hypot(dx, dy)

      if (distance <= snapDistance) {
        bubble.position.x = target.x
        bubble.position.y = target.y
        continue
      }

      bubble.position.x += dx * easing
      bubble.position.y += dy * easing
      moving = true
    }

    if (!moving) this.animating = false
  }

  private snapToTarget(bubble: Bubble, target: Vec2): void {
    bubble.position.x = target.x
    bubble.position.y = target.y
    clampToBounds(bubble.position, bubble.radius, this.bounds)
  }

  private updateOverlaps(): void {
    this.overlapIds.clear()
    if (this.drag === null) return

    const dragged = findBubbleById(this.state.bubbles, this.drag.bubbleId)
    if (dragged === undefined) return

    this.forEachMergeCandidate(dragged, (other) => {
      this.overlapIds.add(other.id)
      this.overlapIds.add(dragged.id)
    })
  }

  /**
   * Visit every bubble that could merge with `dragged`: not itself, not in a
   * completed category, and within its merge zone. The callback receives the
   * candidate and the centre distance.
   */
  private forEachMergeCandidate(
    dragged: Bubble,
    visit: (other: Bubble, separation: number) => void,
  ): void {
    const completed = completedCategoryIds(this.state)
    if (completed.has(dragged.categoryId)) return

    for (const other of this.state.bubbles) {
      if (other.id === dragged.id) continue
      if (completed.has(other.categoryId)) continue

      const separation = distance(dragged.position, other.position)
      if (!this.isInMergeZone(other, separation)) continue

      visit(other, separation)
    }
  }

  /**
   * True when the dragged bubble's centre is close enough to `other`'s centre
   * to merge on drop. The threshold scales with the target's radius, so larger
   * groups are easier to hit while still requiring a deliberate drop into
   * their middle.
   */
  private isInMergeZone(other: Bubble, distance: number): boolean {
    return distance <= other.radius * this.config.mergeCenterFactor
  }

  private updateEffects(dt: number): void {
    for (const [id, effect] of this.effects) {
      effect.vibration = Math.max(0, effect.vibration - dt)
      effect.pulse = Math.max(0, effect.pulse - dt)
      if (effect.vibration === 0 && effect.pulse === 0) {
        this.effects.delete(id)
      }
    }
  }

  private addEffect(bubbleId: string, effect: Partial<BubbleEffect>): void {
    const pulse = effect.pulse ?? 0
    const vibration = effect.vibration ?? 0
    const current = this.effects.get(bubbleId)
    if (current === undefined) {
      this.effects.set(bubbleId, { pulse, vibration })
      return
    }
    current.pulse = Math.max(current.pulse, pulse)
    current.vibration = Math.max(current.vibration, vibration)
  }
}

/** `value / total`, or `0` when `total` is `0` (avoids `Infinity`/`NaN`). */
function fraction(value: number, total: number): number {
  return total > 0 ? value / total : 0
}