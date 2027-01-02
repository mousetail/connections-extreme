/**
 * Domain types for the core game model.
 *
 * These types describe game rules only. Rendering and physics-specific state
 * (camera, animation timers, spatial indexes) belongs in the layers above.
 */

/** A single word that can be placed in a bubble. */
export interface Word {
  id: string
  text: string
  categoryId: string
}

export interface Vec2 {
  x: number
  y: number
}

/** A category that is active in the current game. */
export interface Category {
  id: string
  name: string
}

/**
 * A nested record of how a bubble's words were merged.
 *
 * A string is a single word; an array is a group. Merging appends the absorbed
 * bubble's structure to the survivor's list, so merging two groups nests the
 * absorbed group: `["Permit", "Visa", ["Passport", "Diploma"]]`.
 */
export type MergeNode = string | MergeNode[]

/**
 * A draggable group of one or more words.
 *
 * `categoryId` is part of the model but must never be shown to the player
 * until the bubble is complete and `revealed` is set.
 */
export interface Bubble {
  id: string
  categoryId: string
  wordIds: string[]
  position: Vec2
  radius: number
  /** Player-chosen label, or `null` when the bubble is unlabelled. */
  label: string | null
  /** Player-chosen hue in degrees, or `null` for the uncoloured border. */
  hue: number | null
  /**
   * Whether `hue` was chosen by the player rather than assigned automatically
   * when the group first formed.
   */
  hueManual: boolean
  /** Whether the category name has been revealed. */
  revealed: boolean
  /**
   * How this bubble's words were merged, used for analytics. Optional so older
   * saves and test fixtures stay valid; derive it with `structureForBubble`
   * when absent.
   */
  structure?: MergeNode
}

export type GameStatus = 'playing' | 'won'

export interface GameState {
  bubbles: Bubble[]
  words: Map<string, Word>
  mistakes: number
  enabledCategories: Category[]
  status: GameStatus
  /** Epoch milliseconds when the game started. */
  startedAt: number
  /**
   * Total merge attempts (successful merges plus mistakes) made when each
   * category was last completed, keyed by category id. Categories that
   * completed before this field existed, or that are still incomplete, are
   * absent. A category that new words split apart again loses its entry, so
   * finishing it a second time records a fresh completion.
   */
  categoryCompletionMerges: Record<string, number>
}
