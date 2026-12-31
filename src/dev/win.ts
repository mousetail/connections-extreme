import { recordCategoryCompletions } from '../game/completion.ts'
import { tryMerge } from '../game/merge.ts'
import { getProgress } from '../game/progress.ts'
import type { GameState } from '../game/types.ts'
import { checkWin } from '../game/win.ts'
import type { PhysicsWorld } from '../physics/world.ts'

export interface DevWinHooks {
  /** Persist the board after the forced merges. */
  save(): void
  /** Refresh the search index after the board changes. */
  refreshSearch(): void
  /** Called when the forced merges complete the game. */
  onComplete(): void
}

/**
 * Complete every category so the victory screen appears during testing.
 *
 * Merges the bubbles in each category using the normal merge rules, then
 * resolves physics, refreshes the search index, and saves the board. Returns
 * `true` when this call triggered the win transition.
 */
export function winGame(
  state: GameState,
  world: PhysicsWorld,
  hooks: DevWinHooks,
): boolean {
  let changed = false

  for (const category of state.enabledCategories) {
    const bubbles = state.bubbles.filter(
      (bubble) => bubble.categoryId === category.id,
    )
    const [target, ...rest] = bubbles
    if (target === undefined) continue

    for (const other of rest) {
      if (tryMerge(state, target.id, other.id).kind === 'merged') {
        changed = true
      }
    }
    recordCategoryCompletions(state)
  }

  const won = checkWin(state)

  if (changed) {
    world.resolve()
    hooks.refreshSearch()
  }

  hooks.save()
  if (getProgress(state).complete) hooks.onComplete()
  return won
}
