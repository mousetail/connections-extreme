/** Distance from the bubble edge to the state ring, in screen pixels. */
export const STATE_RING_OFFSET = 5

/** State ring stroke width, in screen pixels. */
export const STATE_RING_WIDTH = 3

export interface StateRingFlags {
  /** The bubble is in a merge zone. */
  overlap: boolean
  /** The bubble matches the current search. */
  search: boolean
  /** The bubble is part of a hint. */
  hint: boolean
}

/**
 * Colour for the single state ring around a bubble.
 *
 * A bubble can be in several states at once. The ring is drawn once, with
 * merge (red) taking precedence over search (blue), which takes precedence
 * over hint (amber).
 */
export function stateRingColor(flags: StateRingFlags): string | null {
  if (flags.overlap) return '#e11d48'
  if (flags.search) return '#2563eb'
  if (flags.hint) return '#f59e0b'
  return null
}
