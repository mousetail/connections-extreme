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
  return texts.length === 1 ? texts[0] : texts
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
 * The survivor's list is extended with the absorbed structure. A single word is
 * appended flat; a group is appended as a nested list. This is what produces
 * `["Permit", "Visa", ["Passport", "Diploma"]]` when a group is merged into a
 * group that already contains single words.
 */
export function mergeStructures(a: MergeNode, b: MergeNode): MergeNode[] {
  const list = typeof a === 'string' ? [a] : a
  return [...list, b]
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
