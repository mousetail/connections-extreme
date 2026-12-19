import { getProgress } from './progress.ts'
import type { GameState } from './types.ts'

/**
 * Mark the game as won once every enabled category is complete.
 *
 * Returns `true` only on the transition from `playing` to `won`, so callers
 * can show the win screen exactly once. Subsequent calls return `false`.
 */
export function checkWin(state: GameState): boolean {
  if (state.status === 'won') return false
  if (!getProgress(state).complete) return false

  state.status = 'won'
  return true
}
