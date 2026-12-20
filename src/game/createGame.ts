import type { CategoryConfig } from '../data/schema.ts'
import {
  BASE_BUBBLE_RADIUS,
  INITIAL_SPACING_FACTOR,
  radiusForWordCount,
} from './constants.ts'
import { mulberry32 } from './random.ts'
import type { Bubble, Category, GameState, Word } from './types.ts'

export interface CreateGameOptions {
  /** Category configuration; disabled categories are ignored. */
  categories: readonly CategoryConfig[]
  /** Seed for a reproducible layout. Omit for a random layout. */
  seed?: number
  /** Clock value for `startedAt`; defaults to `Date.now()`. */
  now?: number
}

/**
 * Build the initial game: one bubble per word in every enabled category.
 *
 * Word and bubble ids are stable (`word-<categoryId>-<index>` and
 * `bubble-<wordId>`), so tests and saved games can refer to them reliably.
 *
 * Bubbles are shuffled before positions are assigned so words from the same
 * category are not clustered together and give the answer away.
 */
export function createGame(options: CreateGameOptions): GameState {
  const enabled = options.categories.filter((category) => category.enabled)
  const random =
    options.seed === undefined ? Math.random : mulberry32(options.seed)

  const enabledCategories: Category[] = enabled.map(({ id, name }) => ({
    id,
    name,
  }))
  const words = buildWords(options.categories)
  const bubbles: Bubble[] = []

  for (const word of words.values()) {
    bubbles.push({
      id: `bubble-${word.id}`,
      categoryId: word.categoryId,
      wordIds: [word.id],
      position: { x: 0, y: 0 },
      radius: radiusForWordCount(1),
      label: null,
      hue: null,
      revealed: false,
    })
  }

  shuffle(bubbles, random)
  layoutBubbles(bubbles, random)

  return {
    bubbles,
    words,
    mistakes: 0,
    enabledCategories,
    status: 'playing',
    startedAt: options.now ?? Date.now(),
  }
}

/**
 * Build the word map for every enabled category.
 *
 * Word ids are stable (`word-<categoryId>-<index>`), so a saved game can be
 * validated against the current configuration by rebuilding this map.
 */
export function buildWords(
  categories: readonly CategoryConfig[],
): Map<string, Word> {
  const words = new Map<string, Word>()

  for (const category of categories) {
    if (!category.enabled) continue

    category.items.forEach((text, itemIndex) => {
      const wordId = `word-${category.id}-${itemIndex}`
      words.set(wordId, { id: wordId, text, categoryId: category.id })
    })
  }

  return words
}

/** Fisher-Yates shuffle using the supplied random source. */
function shuffle<T>(items: T[], random: () => number): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const swap = items[i]
    items[i] = items[j]
    items[j] = swap
  }
}

/**
 * Arrange bubbles on a hexagonal grid clipped to a disc.
 *
 * A hex grid keeps the spacing uniform, and keeping only the points closest to
 * the centre makes the board read as a roughly circular cluster instead of a
 * square. The solver relaxes the exact spacing afterwards.
 */
function layoutBubbles(bubbles: Bubble[], random: () => number): void {
  if (bubbles.length === 0) return

  const spacing = BASE_BUBBLE_RADIUS * INITIAL_SPACING_FACTOR
  const stepX = spacing
  const stepY = spacing * (Math.sqrt(3) / 2)
  const jitter = spacing * 0.04

  // Generate a grid large enough to hold every bubble, then keep the points
  // nearest the centre.
  const side = Math.ceil(Math.sqrt(bubbles.length * 1.5)) + 2
  const points: { x: number; y: number; distanceSq: number }[] = []

  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const x = (column - side / 2) * stepX + (row % 2) * (stepX / 2)
      const y = (row - side / 2) * stepY
      points.push({ x, y, distanceSq: x * x + y * y })
    }
  }

  points.sort((a, b) => a.distanceSq - b.distanceSq)

  bubbles.forEach((bubble, index) => {
    const point = points[index]
    bubble.position = {
      x: point.x + (random() - 0.5) * jitter,
      y: point.y + (random() - 0.5) * jitter,
    }
  })
}
