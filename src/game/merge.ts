import { mergeStructures, structureForBubble } from './mergeTree.ts'
import { completedCategoryIds } from './progress.ts'
import type { Bubble, GameState, Vec2 } from './types.ts'

export type MergeResult =
  | { kind: 'merged'; bubble: Bubble; absorbedId: string }
  | { kind: 'rejected'; reason: 'different-category'; mistakes: number }
  | {
      kind: 'ignored'
      reason: 'same-bubble' | 'missing-bubble' | 'completed-category'
    }

/**
 * Attempt to merge two bubbles.
 *
 * The first bubble (`aId`) survives and absorbs the second (`bId`), which lets
 * the input layer keep the dragged bubble under the pointer. Merging is
 * area-preserving:
 *
 * - radius: `sqrt(a.radius² + b.radius²)`
 * - position: area-weighted centroid
 *
 * Merging bubbles from different categories is rejected and increments the
 * mistake counter. A merge that involves a completed category is ignored
 * instead, so a finished group can never be combined with anything else. The
 * caller is responsible for the vibration/separate feedback; this function only
 * updates the model.
 */
export function tryMerge(
  state: GameState,
  aId: string,
  bId: string,
  random: () => number = Math.random,
): MergeResult {
  if (aId === bId) {
    return { kind: 'ignored', reason: 'same-bubble' }
  }

  const a = findBubble(state, aId)
  const b = findBubble(state, bId)

  if (a === undefined || b === undefined) {
    return { kind: 'ignored', reason: 'missing-bubble' }
  }

  // A completed category is locked: it can neither absorb another bubble nor be
  // absorbed. This is checked before the category test so dropping a finished
  // group onto a different category is ignored rather than counted as a mistake.
  const completed = completedCategoryIds(state)
  if (completed.has(a.categoryId) || completed.has(b.categoryId)) {
    return { kind: 'ignored', reason: 'completed-category' }
  }

  if (a.categoryId !== b.categoryId) {
    state.mistakes += 1
    return {
      kind: 'rejected',
      reason: 'different-category',
      mistakes: state.mistakes,
    }
  }

  const areaA = a.radius * a.radius
  const areaB = b.radius * b.radius
  const totalArea = areaA + areaB
  const safeTotal = totalArea > 0 ? totalArea : 1

  // Capture the merge tree before the word lists change.
  const structure = mergeStructures(
    structureForBubble(state, a),
    structureForBubble(state, b),
  )

  a.position = weightedAverage(a.position, areaA, b.position, areaB, safeTotal)
  a.wordIds = [...a.wordIds, ...b.wordIds]
  a.radius = Math.sqrt(totalArea)
  a.structure = structure

  // Keep player-facing metadata when the survivor has none of its own.
  if (a.label === null && b.label !== null) a.label = b.label
  if (a.hue === null && b.hue !== null) a.hue = b.hue
  a.revealed = a.revealed || b.revealed

  // A newly formed group gets a random colour; later merges keep it so the
  // player can use colour to track a group.
  if (a.hue === null) a.hue = Math.floor(random() * 360)

  state.bubbles.splice(state.bubbles.indexOf(b), 1)

  return { kind: 'merged', bubble: a, absorbedId: b.id }
}

function findBubble(state: GameState, id: string): Bubble | undefined {
  return state.bubbles.find((bubble) => bubble.id === id)
}

function weightedAverage(
  a: Vec2,
  weightA: number,
  b: Vec2,
  weightB: number,
  total: number,
): Vec2 {
  return {
    x: (a.x * weightA + b.x * weightB) / total,
    y: (a.y * weightA + b.y * weightB) / total,
  }
}
