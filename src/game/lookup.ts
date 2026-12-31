import type { Bubble, GameState } from './types.ts'

/** The bubble with `id`, or `undefined` when it is not on the board. */
export function findBubbleById(
  bubbles: readonly Bubble[],
  id: string,
): Bubble | undefined {
  return bubbles.find((bubble) => bubble.id === id)
}

/** The display name of a category, falling back to its id when unknown. */
export function categoryName(state: GameState, categoryId: string): string {
  return (
    state.enabledCategories.find((category) => category.id === categoryId)
      ?.name ?? categoryId
  )
}
