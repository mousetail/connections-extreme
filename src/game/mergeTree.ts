import type { Bubble, GameState, MergeNode, Word } from './types.ts'

/**
 * Build a flat merge structure from a list of word ids.
 *
 * Used as a fallback for bubbles created before merge structures were stored,
 * and when restoring a save whose structure is missing or inconsistent.
 */
export function structureFromWordIds(
  wordIds: readonly string[],
  words: ReadonlyMap<string, Word>,
): MergeNode {
  const texts = wordIds.map((wordId) => words.get(wordId)?.text ?? wordId)
  const [only] = texts
  return only !== undefined && texts.length === 1 ? only : texts
}

/** The bubble's merge structure, falling back to a flat one when absent. */
export function structureForBubble(
  state: GameState,
  bubble: Bubble,
): MergeNode {
  return bubble.structure ?? structureFromWordIds(bubble.wordIds, state.words)
}

/**
 * Combine two merge structures.
 *
 * The larger group (by word count) becomes the base so the tree stays shallow
 * and readable; ties keep `a` on the left. The smaller structure is appended:
 * a single word is appended flat, while a group is appended as a nested list.
 *
 * This produces, for example:
 *
 * - `mergeStructures('dodgeball', 'hockey')` → `['dodgeball', 'hockey']`
 * - `mergeStructures('dodgeball', ['hockey', 'tennis'])` →
 *   `['hockey', 'tennis', 'dodgeball']`
 * - `mergeStructures(['dodgeball', 'hockey'], ['tennis', 'badminton'])` →
 *   `['dodgeball', 'hockey', ['tennis', 'badminton']]`
 */
export function mergeStructures(a: MergeNode, b: MergeNode): MergeNode[] {
  const [base, extra] = countLeaves(b) > countLeaves(a) ? [b, a] : [a, b]
  const list = typeof base === 'string' ? [base] : base
  return [...list, extra]
}

/**
 * Every group on the board (2+ words) as a nested list.
 *
 * Single-word bubbles are omitted, matching the analytics contract.
 */
export function currentMerges(state: GameState): MergeNode[][] {
  const groups: MergeNode[][] = []

  for (const bubble of state.bubbles) {
    if (bubble.wordIds.length < 2) continue

    const structure = structureForBubble(state, bubble)
    groups.push(typeof structure === 'string' ? [structure] : structure)
  }

  return groups
}

/** True when `value` is a valid merge structure. */
export function isMergeNode(value: unknown): value is MergeNode {
  if (typeof value === 'string') return true
  if (!Array.isArray(value)) return false
  return value.every(isMergeNode)
}

/** Number of word leaves in a merge structure. */
export function countLeaves(node: MergeNode): number {
  if (typeof node === 'string') return 1
  return node.reduce((sum, child) => sum + countLeaves(child), 0)
}

/** Flatten a merge structure into its word leaves, in order. */
export function structureLeaves(node: MergeNode): string[] {
  if (typeof node === 'string') return [node]
  return node.flatMap(structureLeaves)
}
