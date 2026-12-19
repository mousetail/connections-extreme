/**
 * Shared game constants.
 *
 * Bubble area is proportional to the number of words it contains, so a bubble
 * with `n` words has radius `BASE_BUBBLE_RADIUS * sqrt(n)`. Merging two
 * bubbles therefore preserves their combined area.
 */

/** Number of categories in a complete game. */
export const CATEGORY_COUNT = 20

/** Number of words in each category. */
export const WORDS_PER_CATEGORY = 20

/** Total words (and starting bubbles) in a complete game. */
export const TOTAL_WORDS = CATEGORY_COUNT * WORDS_PER_CATEGORY

/** Radius of a bubble containing a single word, in world units. */
export const BASE_BUBBLE_RADIUS = 22

/** Initial centre-to-centre spacing, as a multiple of the base radius.
 *
 * The preferred surface gap is 2–3 base radii, so a spacing of 4.5 radii puts
 * single-word bubbles at a 2.5-radius gap in the middle of that range.
 */
export const INITIAL_SPACING_FACTOR = 4.5

/** Camera zoom limits. */
export const MIN_ZOOM = 0.15
export const MAX_ZOOM = 4

/** Initial zoom, high enough to read the text on single-word bubbles. */
export const INITIAL_ZOOM = 1.6

/** Radius of a bubble containing `wordCount` words. */
export function radiusForWordCount(wordCount: number): number {
  return BASE_BUBBLE_RADIUS * Math.sqrt(Math.max(1, wordCount))
}
