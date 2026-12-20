import { WORDS_PER_CATEGORY } from '../game/constants.ts'
import type { Bubble } from '../game/types.ts'

/**
 * Border colour for a bubble.
 *
 * Uncoloured bubbles keep a black border. Once a bubble has a hue, the border
 * uses that hue and its saturation grows with the number of words in the group,
 * reaching full saturation at a complete category. The fill stays white; only
 * the border carries the colour.
 */
export function bubbleBorderColor(bubble: Bubble): string {
  return borderColor(bubble.hue, bubble.wordIds.length)
}

/** Border colour for a hue and word count. Exposed for the dialog preview. */
export function borderColor(hue: number | null, wordCount: number): string {
  if (hue === null) return '#000000'

  const progress = Math.min(1, Math.max(0, wordCount / WORDS_PER_CATEGORY))
  const saturation = 20 + 80 * progress
  return `hsl(${hue}, ${saturation}%, 45%)`
}

