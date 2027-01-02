import { getProgress } from './progress.ts'
import type { GameState } from './types.ts'

/**
 * Mark the game as won once every enabled category is complete.
 *
 * Returns `true` only on the transition from `playing` to `won`, so callers
 * can show the win screen exactly once. Subsequent calls return `false`.
 *
 * A won board can become incomplete again when the configuration gains new
 * words, so a `won` status on an incomplete board falls back to `playing`; the
 * next completion then wins (and shows the win screen) a second time.
 */
export function checkWin(state: GameState): boolean {
  const complete = getProgress(state).complete

  if (state.status === 'won') {
    if (!complete) state.status = 'playing'
    return false
  }

  if (!complete) return false

  state.status = 'won'
  return true
}
